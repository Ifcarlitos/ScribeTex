// Drives the built interface in Chromium with a simulated native side. Run `npm run build` first.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium, type Browser, type Locator, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';

const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF';
const formulaFile = JSON.stringify({ version: 1, title: 'Fórmula', content: { type: 'doc', content: [{ type: 'blockMath', attrs: { latex: 'x^2' } }] } });

type Native = { calls: { command: string; args: Record<string, unknown> }[]; reply: Record<string, unknown>; held: Record<string, (value: unknown) => void>; hold: string[] };
declare global { interface Window { native: Native } }

let server: PreviewServer, browser: Browser, url: string;
before(async () => {
  server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  url = server.resolvedUrls!.local[0];
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await server?.close(); });

type App = { page: Page; editor: Locator; button: (name: string) => Locator; type: (text: string) => Promise<void>; calls: (command: string) => Promise<Record<string, unknown>[]>; reply: (command: string, value: unknown) => Promise<void>; saved: () => Promise<string> };
function test(name: string, run: (app: App) => Promise<void>) {
  it(name, { timeout: 40_000 }, async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(String(error)));
      await page.addInitScript(`{
        const native = window.native = { calls: [], held: {}, hold: JSON.parse(sessionStorage.hold ?? '[]'), reply: { save_document: 'archivo.scribetex', export_file: 'archivo' } };
        window.isTauri = true;
        window.__TAURI_INTERNALS__ = { transformCallback: () => 1, unregisterCallback() {}, invoke: (command, args) => {
          native.calls.push({ command, args: JSON.parse(JSON.stringify(args ?? {})) });
          if (native.hold.includes(command)) return new Promise(resolve => { native.held[command] = resolve; });
          const value = native.reply[command];
          if (value?.error) return Promise.reject(value.error);
          return Promise.resolve(command === 'compile_pdf' ? new TextEncoder().encode(${JSON.stringify(pdf)}).buffer : value ?? null);
        } };
      }`);
      await page.goto(url);
      const editor = page.locator('.tiptap');
      await page.locator('.word-app:not([inert])').waitFor();
      await run({
        page, editor, button: name => page.getByRole('button', { name, exact: true }),
        type: async text => { await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.type(text); },
        calls: command => page.evaluate(name => window.native.calls.filter(call => call.command === name).map(call => call.args), command),
        reply: (command, value) => page.evaluate(([name, result]) => { window.native.reply[name as string] = result; }, [command, value]),
        saved: () => page.locator('.save-state').innerText(),
      });
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}
const text = async (editor: Locator) => (await editor.innerText()).trim();

describe('Documentos', () => {
  test('recupera un borrador antiguo sin poder deshacerlo', async ({ page, editor }) => {
    await page.evaluate(() => localStorage.setItem('scribetex-draft-v1', JSON.stringify({ version: 1, title: 'Viejo', margin: 30, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'recuperado' }] }] } })));
    await page.reload();
    await editor.getByText('recuperado').click();
    await page.keyboard.press('Control+z');
    assert.equal(await text(editor), 'recuperado');
  });
  test('conserva un borrador ilegible hasta que se escribe', async ({ page, editor }) => {
    await page.evaluate(() => localStorage.setItem('scribetex-draft-v1', '{roto'));
    await page.reload();
    await page.getByText('No se pudo recuperar el borrador').waitFor();
    await page.waitForTimeout(1000);
    assert.equal(await page.evaluate(() => localStorage.getItem('scribetex-draft-v1')), '{roto');
    assert.equal(await text(editor), '');
  });
  test('avisa antes de descartar cambios', async ({ page, editor, button, type, saved }) => {
    await type('importante');
    await page.keyboard.press('Control+n');
    await button('Cancelar').click();
    assert.equal(await text(editor), 'importante');
    await page.keyboard.press('Control+n');
    await button('No guardar').click();
    await page.waitForTimeout(100);
    assert.equal(await text(editor), '');
    assert.equal(await saved(), '');
  });
  test('no pierde lo escrito mientras se guarda', async ({ page, editor, type, saved }) => {
    await type('uno');
    await page.evaluate(() => { window.native.hold = ['save_document']; });
    await page.keyboard.press('Control+n');
    await page.getByRole('dialog').getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.waitForFunction(() => window.native.held.save_document);
    await type(' dos');
    await page.evaluate(() => window.native.held.save_document('a.scribetex'));
    await page.getByText('Hay cambios posteriores').waitFor();
    assert.equal(await text(editor), 'uno dos');
    assert.equal(await saved(), 'Sin guardar');
  });
  test('pregunta si se edita con el selector de archivos abierto', async ({ page, editor, button, type }) => {
    await page.evaluate(() => { window.native.hold = ['open_document']; });
    await page.keyboard.press('Control+o');
    await page.waitForFunction(() => window.native.held.open_document);
    await type('nuevo');
    await page.evaluate(contents => window.native.held.open_document({ name: 'f.scribetex', contents }), formulaFile);
    await button('No guardar').click();
    await editor.locator('.katex').first().waitFor();
  });
  test('un archivo dañado no cambia nada', async ({ page, editor, button, calls, reply, type }) => {
    await type('actual');
    await page.keyboard.press('Control+s');
    await page.getByText('Guardado:').waitFor();
    await reply('open_document', { name: 'x', contents: '{"version":1,"content":{"type":"doc","content":[{"type":"raro"}]}}' });
    await page.keyboard.press('Control+o');
    await button('Entendido').click();
    assert.equal(await text(editor), 'actual');
    assert.equal((await calls('accept_opened_document')).length, 0);
  });
  test('abre un documento sin texto y lo recuerda al reiniciar', async ({ page, editor, reply }) => {
    await reply('open_document', { name: 'f.scribetex', contents: formulaFile });
    await page.keyboard.press('Control+o');
    await editor.locator('.katex').first().waitFor();
    await page.waitForTimeout(1000);
    await page.reload();
    await editor.locator('.katex').first().waitFor();
  });
  test('empieza con una plantilla', async ({ page, editor, button, saved }) => {
    await page.getByRole('tab', { name: 'Archivo' }).click();
    await button('Plantillas').click();
    await page.getByRole('button', { name: /^Informe/ }).click();
    await editor.getByText('Conclusiones').waitFor();
    assert.equal(await saved(), '');
    assert.equal(await page.getByLabel('Nombre del documento').inputValue(), 'Informe');
  });
});

describe('Edición', () => {
  test('busca y reemplaza sin distinguir acentos', async ({ page, editor, button, type }) => {
    await type('canción y CANCION');
    await page.keyboard.press('Control+f');
    await page.getByLabel('Buscar', { exact: true }).last().fill('cancion');
    await page.getByText('1 de 2').waitFor();
    await page.getByLabel('Reemplazar con').fill('tema');
    await button('Reemplazar todo').click();
    assert.equal(await text(editor), 'tema y tema');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.find-bar').count(), 0);
  });
  test('inserta enlaces web y rechaza otros', async ({ page, editor, type }) => {
    await type('ver ');
    await page.keyboard.press('Control+k');
    await page.getByLabel('Dirección').fill('javascript:alert(1)');
    await page.keyboard.press('Enter');
    await page.getByRole('alert').waitFor();
    await page.getByLabel('Dirección').fill('ejemplo.com');
    await page.keyboard.press('Enter');
    assert.equal(await editor.locator('a').getAttribute('href'), 'https://ejemplo.com');
  });
  test('inserta, edita y elimina notas al pie', async ({ page, editor, button, type }) => {
    await type('dato');
    await page.getByRole('tab', { name: 'Insertar' }).click();
    await button('Nota al pie').click();
    await page.getByLabel('Texto de la nota').fill('Fuente: 50% & más');
    await button('Aceptar').click();
    const note = editor.locator('.footnote');
    assert.equal(await note.getAttribute('data-footnote'), 'Fuente: 50% & más');
    await note.click();
    await page.getByLabel('Texto de la nota').fill('Otra');
    await button('Aceptar').click();
    assert.equal(await note.getAttribute('data-footnote'), 'Otra');
    await page.waitForTimeout(600); // otherwise it counts as a double click
    await note.click();
    await button('Eliminar nota').click();
    assert.equal(await note.count(), 0);
    assert.equal(await text(editor), 'dato');
  });
  test('deja escribir después de un salto de página', async ({ page, editor, type }) => {
    await type('uno');
    await page.keyboard.press('Control+Enter');
    await page.keyboard.type('dos');
    assert.equal(await editor.locator('.page-break').count(), 1);
    assert.match(await text(editor), /uno[\s\S]*dos/);
  });
  test('ajusta imágenes y les pone pie sin perderlo al copiar', async ({ page, editor, button }) => {
    const data = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 300; canvas.height = 150; canvas.getContext('2d')!.fillRect(0, 0, 300, 150); return canvas.toDataURL('image/webp').split(',')[1]; });
    await page.locator('input[type=file][multiple]').setInputFiles({ name: 'foto.webp', mimeType: 'image/webp', buffer: Buffer.from(data, 'base64') });
    const image = editor.locator('img[src]');
    assert.match(await image.getAttribute('src') ?? '', /^data:image\/png/);
    await image.click();
    await button('Imagen: centrar').click();
    await page.getByLabel('Pie de la imagen').click();
    await page.keyboard.type('Un gato');
    assert.equal(await editor.locator('figcaption').innerText(), 'Un gato');
    await image.click();
    await page.waitForTimeout(100);
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Control+v');
    assert.equal(await editor.locator('figure[data-align=center][data-caption="Un gato"] img[src]').count(), 2);
  });
  test('limpia las imágenes remotas del contenido pegado', async ({ page, editor }) => {
    await editor.click();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/html', '<p style="font-family:Calibri">Pegado <img src="https://example.com/a.png"></p>'); data.setData('text/plain', 'Pegado');
      document.querySelector('.tiptap')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    assert.equal(await text(editor), 'Pegado');
    assert.equal(await editor.locator('img[src]').count(), 0);
  });
});

describe('Diálogos', () => {
  test('se cierran con Escape aunque el foco esté fuera', async ({ page, editor, button }) => {
    const dialog = page.getByRole('dialog');
    await editor.click();
    await page.keyboard.press('Alt+=');
    await dialog.waitFor();
    await page.locator('.modal-backdrop').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await page.getByRole('tab', { name: 'Referencias' }).click();
    await button('Referencia cruzada').click();
    await dialog.waitFor();
    await page.locator('.modal-backdrop').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
  });
});

describe('Páginas', () => {
  const long = (settings = {}, content?: unknown[]) => JSON.stringify({ version: 1, title: 'Largo', settings, content: { type: 'doc', content: content ?? Array.from({ length: 12 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `Párrafo ${i + 1}. ${'Una frase que llena la hoja con palabras normales. '.repeat(14)}` }] })) } });
  const load = async (page: Page, document: string) => {
    await page.evaluate(value => localStorage.setItem('scribetex-draft-v1', value), document);
    await page.reload();
    await page.locator('.word-app:not([inert]) .page-edge').first().waitFor();
    await page.waitForTimeout(400);
  };
  /** Text that falls on the margins, the footnotes or the space between two pages. */
  const outside = (page: Page) => page.evaluate(() => {
    const bands = [...document.querySelectorAll('.page-edge,.page-notes')].map(element => element.getBoundingClientRect()), found: string[] = [];
    const walker = document.createTreeWalker(document.querySelector('.tiptap')!, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement!.closest('.katex,.page-break')) continue;
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) { const middle = (rect.top + rect.bottom) / 2; if (rect.width && bands.some(band => middle > band.top && middle < band.bottom)) found.push(node.textContent!.slice(0, 40)); }
    }
    return found;
  });

  test('reparte el texto en hojas sin cambiar el documento', async ({ page, editor, button, saved }) => {
    await load(page, long({ header: 'Cabecera', footer: 'Pie' }));
    const pages = await page.locator('.page-number').allTextContents();
    assert.ok(pages.length >= 3);
    assert.deepEqual(pages, pages.map((_, index) => String(index + 1)));
    assert.equal(await page.locator('.page-header').count(), pages.length);
    assert.deepEqual(await outside(page), []);
    const state = await saved();
    await page.getByText(`Página 1 de ${pages.length}`).waitFor();
    await editor.focus();
    await page.keyboard.press('Control+End');
    await page.getByText(`Página ${pages.length} de ${pages.length}`).waitFor();
    assert.equal(await saved(), state);
    await page.getByRole('tab', { name: 'Vista' }).click();
    await button('Vista continua').click();
    await page.locator('.page-edge').first().waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-page-extra]').count(), 0);
    await page.reload();
    await page.locator('.word-app:not([inert])').waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.sheets').count(), 0);
  });
  test('mueve el texto a la hoja siguiente al escribir y al cambiar el papel', async ({ page, editor }) => {
    await load(page, long());
    const starts = () => page.evaluate(() => [...document.querySelectorAll('[data-page-extra]')].map(element => element.getAttribute('data-page-extra')).join());
    const before = await starts();
    await editor.getByText('Párrafo 1.').click({ position: { x: 5, y: 5 } });
    for (let i = 0; i < 6; i++) await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    assert.notEqual(await starts(), before);
    assert.deepEqual(await outside(page), []);
    const portrait = await starts();
    await page.getByRole('tab', { name: 'Disposición' }).click();
    await page.getByLabel('Orientación').selectOption('landscape');
    await page.waitForTimeout(400);
    assert.notEqual(await starts(), portrait);
    assert.deepEqual(await outside(page), []);
    // Earlier breaks leave no trace: opening the document again gives the same pages.
    const edited = await starts();
    await page.waitForTimeout(700);
    await page.reload();
    await page.locator('.word-app:not([inert]) .page-edge').first().waitFor();
    await page.waitForTimeout(400);
    const sizes = (value: string) => value.split(',').map(Number), reopened = sizes(await starts());
    assert.equal(reopened.length, sizes(edited).length);
    reopened.forEach((size, index) => assert.ok(Math.abs(size - sizes(edited)[index]) < 1, `${reopened} ${edited}`));
  });
  test('coloca notas, títulos, tablas y saltos como en el PDF', async ({ page }) => {
    const text = (value: string) => ({ type: 'text', text: value }), paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
    const row = (value: string, type = 'tableCell') => ({ type: 'tableRow', content: [{ type, content: [paragraph(text(value))] }, { type, content: [paragraph(text('dato'))] }] });
    await load(page, long({ toc: true, cover: true }, [
      paragraph(text('Con nota'), { type: 'footnote', attrs: { text: 'Texto de la nota' } }), { type: 'pageBreak' },
      ...Array.from({ length: 31 }, (_, i) => paragraph(text(`Línea ${i}`))), { type: 'heading', attrs: { level: 1 }, content: [text('Título al borde')] },
      { type: 'table', content: [row('Cabecera', 'tableHeader'), ...Array.from({ length: 45 }, (_, i) => row(`Fila ${i}`))] },
      { type: 'pageBreak' }, paragraph(text('Final')),
    ]));
    assert.equal(await page.locator('.page-notes').first().innerText(), '1 Texto de la nota');
    assert.deepEqual(await outside(page), []);
    const starts = await page.evaluate(() => [...document.querySelectorAll('[data-page-extra]')].map(element => (element.matches('tr') ? element.nextElementSibling! : element).textContent!.slice(0, 15)));
    assert.equal(starts[0], 'Línea 0');
    assert.equal(starts[1], 'Título al borde');
    assert.match(starts[2], /^Fila \d+dato/);
    assert.equal(starts.at(-1), 'Final');
    assert.match(await page.locator('.list-row').innerText(), /Título al borde\s+4/);
    await page.locator('.cover-sheet').click();
    await page.getByRole('dialog').waitFor();
  });
  test('cruza de una hoja a otra con las flechas', async ({ page }) => {
    await load(page, long({}, [{ type: 'paragraph', content: [{ type: 'text', text: 'Un solo párrafo que ocupa más de una hoja. '.repeat(150) }] }]));
    const caret = () => page.evaluate(() => getSelection()!.getRangeAt(0).getBoundingClientRect().top - document.querySelector('.tiptap')!.getBoundingClientRect().top);
    await page.locator('span.page-spacer').first().evaluate(element => {
      element.scrollIntoView({ block: 'center' });
      (document.querySelector('.tiptap') as HTMLElement).focus();
      getSelection()!.collapse(element.nextSibling, 3);
    });
    await page.waitForTimeout(100);
    const below = await caret();
    await page.keyboard.press('ArrowUp');
    const above = await caret();
    assert.ok(below - above > 100 && below - above < 700, `${below} ${above}`);
    await page.keyboard.press('ArrowDown');
    assert.ok(Math.abs(await caret() - below) < 3);
  });
});

describe('Referencias y Word', () => {
  test('cita fuentes, crea la bibliografía y cambia de estilo', async ({ page, editor, button, type }) => {
    await type('Según ');
    await page.getByRole('tab', { name: 'Referencias' }).click();
    await button('Insertar cita').first().click();
    await button('Nueva fuente').click();
    await page.getByLabel('Autores').fill('García, Ana');
    await page.getByLabel('Año').fill('2020');
    await page.getByRole('textbox', { name: 'Título' }).fill('Un libro');
    await button('Guardar fuente').click();
    await page.getByLabel('Página o detalle').fill('p. 3');
    await page.getByRole('dialog').getByRole('button', { name: 'Insertar cita' }).click();
    const citation = editor.locator('.citation');
    assert.equal(await citation.getAttribute('data-label'), '(García, 2020, p. 3)');
    await button('Bibliografía').click();
    await button('Bibliografía').click();
    assert.equal(await editor.locator('[data-bibliography]').count(), 1);
    await page.getByLabel('Estilo de cita').selectOption('numeric');
    assert.equal(await editor.locator('[data-bibliography]').getAttribute('data-label'), '[1] A. García, Un libro, 2020.');
    await button('Fuentes').click();
    await button('Importar BibTeX').click();
    await page.getByLabel('Entradas BibTeX').fill('@article{a, title={Otro}, author={Luis Ruiz}, year=2021}');
    await button('Importar').click();
    await page.getByText('1 fuente importada.').waitFor();
    await page.getByText('Ruiz, L. (2021). Otro.').waitFor();
  });
  test('mantiene las referencias cruzadas al mover y copiar', async ({ page, editor, button, type }) => {
    await type('Ver ');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Alt+=');
    await page.getByLabel('En una línea aparte').check();
    await button('Insertar fórmula').click();
    await editor.locator('[data-type=block-math]').click();
    await page.keyboard.press('Escape');
    await page.getByLabel('Numerar ecuación').check();
    await editor.getByText('Ver').click();
    await page.keyboard.press('End');
    await page.getByRole('tab', { name: 'Referencias' }).click();
    await button('Referencia cruzada').click();
    await page.getByRole('button', { name: /^\(1\)/ }).click();
    const reference = editor.locator('.reference');
    assert.equal(await reference.getAttribute('data-label'), '(1)');
    const ids = () => editor.locator('[data-type=block-math]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-label')));
    assert.deepEqual(await ids(), ['(1)']);
    // ProseMirror undoes a jump to the start in the 200 ms after the dialog returns the focus.
    await page.waitForTimeout(250);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+Home');
    await page.waitForTimeout(100);
    await page.keyboard.press('Control+v');
    await editor.locator('[data-type=block-math]').nth(1).waitFor();
    assert.deepEqual(await ids(), ['(1)', '(2)']);
    assert.deepEqual(await reference.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-label'))), ['(2)', '(2)']);
  });
  test('importa un documento de Word con ecuaciones, tablas e imágenes', async ({ page, editor, button, calls, saved }) => {
    await page.getByLabel('Documento de Word').setInputFiles('tests/fixtures/word.docx');
    await editor.getByText('Introducción').waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await saved(), 'Sin guardar');
    assert.equal(await editor.locator('.katex-error').count(), 0);
    for (const [selector, count] of [['[data-type=block-math]', 6], ['[data-type=inline-math]', 1], ['ul li', 2], ['ol li', 2], ['td[colspan="2"]', 1], ['img[src^="data:image/png"]', 1], ['mark', 1], ['.page-break', 1], ['p:has(> br.ProseMirror-trailingBreak:only-child)', 1]] as const) assert.equal(await editor.locator(selector).count(), count, selector);
    await button('Vista previa PDF').click();
    await page.getByText('1 / 1').waitFor();
    const { latex } = (await calls('compile_pdf'))[0];
    if (process.env.SAVE_WORD_LATEX) await writeFile(process.env.SAVE_WORD_LATEX, String(latex));
    for (const part of ['\\sqrt{b^{2}-4ac}', '\\sum_{i=1}^{n} x_{i}', '\\begin{bmatrix}1 & \\alpha', '\\lim_{x\\to 0}', '\\begin{cases}x, &x\\geq 0', '\\vec{v}']) assert.ok(String(latex).includes(part), `${part}\n${latex}`);
  });
  test('rechaza archivos que no son de Word', async ({ page, editor, button, type }) => {
    await type('actual');
    await page.getByLabel('Documento de Word').setInputFiles({ name: 'x.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('nada') });
    await button('Entendido').click();
    assert.equal(await text(editor), 'actual');
  });
});

describe('Herramientas', () => {
  test('teoremas, tareas, sangría, resaltado y mayúsculas', async ({ page, editor, button, type }) => {
    await type('hola mundo');
    await page.keyboard.press('Control+a');
    await page.getByLabel('Resaltado').selectOption('#b9f6ca');
    await page.getByLabel('Cambiar mayúsculas').selectOption('upper');
    assert.equal(await editor.locator('mark').innerText(), 'HOLA MUNDO');
    await button('Aumentar sangría').click();
    assert.equal(await editor.locator('p[data-indent="1"]').count(), 1);
    await page.getByRole('tab', { name: 'Insertar' }).click();
    await page.getByLabel('Insertar bloque').selectOption('definition');
    await page.getByLabel('Nombre del bloque').fill('Saludo');
    assert.equal(await editor.locator('[data-theorem]').getAttribute('data-label'), 'Definición 1 (Saludo).');
    await page.getByLabel('Tipo de bloque').selectOption('');
    assert.equal(await editor.locator('[data-theorem]').count(), 0);
    await page.getByRole('tab', { name: 'Inicio' }).click();
    await button('Lista de tareas').click();
    await editor.locator('input[type=checkbox]').check();
    assert.equal(await editor.locator('li[data-checked=true]').count(), 1);
  });
  test('título de tabla, portada, símbolos y estadísticas', async ({ page, editor, button }) => {
    await editor.click();
    await page.getByRole('tab', { name: 'Insertar' }).click();
    await button('Símbolo').click();
    await button('Insertar €').click();
    await button('Cerrar').click();
    assert.equal(await text(editor), '€');
    await button('Insertar tabla').click();
    await page.getByLabel('Título de la tabla').click();
    await page.keyboard.type('Gastos');
    assert.equal(await editor.locator('.tableWrapper').getAttribute('data-label'), 'Tabla 1: Gastos');
    await page.getByRole('tab', { name: 'Disposición' }).click();
    await button('Portada').click();
    await page.getByLabel('Autor o autores').fill('Ana');
    await button('Aceptar').click();
    await page.locator('.cover-sheet').waitFor();
    await page.getByTitle('Estadísticas del documento').click();
    await page.getByRole('row', { name: 'Tablas 1' }).waitFor();
  });
  test('copia el formato y reutiliza el PDF si nada cambia', async ({ page, editor, button, calls, type }) => {
    await type('uno');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+b');
    await page.keyboard.press('End');
    await page.waitForTimeout(100); // the editor reads the caret after the key
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+b');
    await page.keyboard.type('dos');
    await editor.getByText('uno').click();
    await button('Copiar formato').click();
    await editor.getByText('dos').dblclick({ position: { x: 8, y: 8 } });
    await page.waitForTimeout(200);
    assert.equal(await editor.locator('strong').count(), 2);
    for (let i = 0; i < 2; i++) { await button('Vista previa PDF').click(); await page.getByText('1 / 1').waitFor(); await page.keyboard.press('Escape'); }
    assert.equal((await calls('compile_pdf')).length, 1);
  });
});

describe('Exportación', () => {
  test('envía el documento al motor y guarda el PDF', async ({ page, button, calls, type }) => {
    await type('Hola “mundo”');
    await page.getByRole('tab', { name: 'Disposición' }).click();
    await page.getByRole('textbox', { name: 'Encabezado' }).fill('Curso 1');
    await page.getByLabel('Numerar títulos').check();
    await button('Vista previa PDF').click();
    await page.getByText('1 / 1').waitFor();
    const [{ latex }] = await calls('compile_pdf');
    for (const part of ['Hola “mundo”', '\\fancyhead[C]{Curso 1}', '{secnumdepth}{3}']) assert.ok(String(latex).includes(part), part);
    await button('Guardar PDF').click();
    await page.getByText('PDF guardado').waitFor();
    assert.equal(Buffer.from(String((await calls('export_file'))[0].data), 'base64').toString(), pdf);
  });
  test('explica los errores del motor', async ({ page, button, reply, type }) => {
    await type('x');
    await reply('compile_pdf', { error: 'No se pudo convertir el documento.\nerror: línea 3' });
    await button('Vista previa PDF').click();
    await page.getByText('Detalles técnicos').click();
    await page.getByText('error: línea 3').waitFor();
  });
});
