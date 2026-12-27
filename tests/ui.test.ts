// Drives the built interface in Chromium with a simulated native side. Run `npm run build` first.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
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
    await page.locator('input[type=file]').setInputFiles({ name: 'foto.webp', mimeType: 'image/webp', buffer: Buffer.from(data, 'base64') });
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
