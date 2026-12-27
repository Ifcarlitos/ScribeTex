import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { toLatexProject } from '../../src/lib/latex';
import { emptySource } from '../../src/lib/sources';
import { formulaTemplates, templateDefaults } from '../../src/lib/math';

const output = path.resolve('src-tauri/target/pdf-smoke');
await mkdir(output, { recursive: true });
const image = await readFile('src-tauri/icons/32x32.png');
const text = (value: string) => ({ type: 'text', text: value });
const paragraph = (value: string) => ({ type: 'paragraph', content: [text(value)] });
const project = toLatexProject({ type: 'doc', content: [
  { type: 'heading', attrs: { level: 1 }, content: [text('ScribeTex: prueba de PDF')] },
  paragraph('¿Caracteres? ¡Sí! “Comillas” — 25 € … α → β.'),
  paragraph('Documento generado sin instalar TeX Live. Español: diseño, ecuación, información. 50% & precio $12.'),
  { type: 'paragraph', content: [{ type: 'text', text: 'Negrita, cursiva y subrayado', marks: [{ type: 'bold' }, { type: 'italic' }, { type: 'underline' }] }] },
  { type: 'blockMath', attrs: { latex: '\\frac{1}{2} + x^2 = 4' } },
  ...formulaTemplates.filter(template=>['integral','sum','limit','matrix','system','cases','quadratic'].includes(template.id)).flatMap(template=>[
    paragraph(template.name),
    {type:'blockMath',attrs:{latex:template.build(templateDefaults(template))}},
  ]),
  { type: 'table', content: [
    { type: 'tableRow', content: [{ type: 'tableHeader', content: [paragraph('Elemento')] }, { type: 'tableHeader', content: [paragraph('Valor')] }] },
    { type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph('A & B')] }, { type: 'tableCell', content: [paragraph('42')] }] },
    { type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 2 }, content: [paragraph('Celdas combinadas')] }] },
  ] },
  { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('[x] Lista con corchetes')] }] },
  { type: 'paragraph', content: [{ type: 'text', text: 'Enlace', marks: [{ type: 'link', attrs: { href: 'https://example.com/a_b?x=1&y=2' } }] }, text(' y H'), { type: 'text', text: '2', marks: [{ type: 'subscript' }] }, text('O')] },
  { type: 'codeBlock', content: [text('if x:\n    return "y"')] },
  { type: 'paragraph', content: [text('Con nota'), { type: 'footnote', attrs: { text: 'Texto de la nota: 50% y α.' } }] },
  { type: 'paragraph', attrs: { indent: 2 }, content: [{ type: 'text', text: 'Resaltado y subrayado', marks: [{ type: 'highlight', attrs: { color: '#fff176' } }, { type: 'underline' }] }, text(' según '), { type: 'citation', attrs: { sources: ['s1', 's2'], locator: 'p. 7' } }, text('; véanse '), ...['f1', 't1', 'e1', 'th1', 'h1'].flatMap(target => [{ type: 'crossRef', attrs: { target } }, text(' ')])] },
  { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [paragraph('Hecho')] }, { type: 'taskItem', content: [paragraph('Pendiente')] }] },
  { type: 'blockMath', attrs: { latex: 'E = mc^2', numbered: true, refId: 'e1' } },
  { type: 'theorem', attrs: { kind: 'theorem', title: 'Pitágoras', refId: 'th1' }, content: [paragraph('En un triángulo rectángulo se cumple que…')] },
  { type: 'theorem', attrs: { kind: 'proof' }, content: [paragraph('Evidente.')] },
  { type: 'table', attrs: { caption: 'Datos & más', refId: 't1' }, content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [paragraph('A')] }] }, { type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph('1')] }] }] },
  { type: 'pageBreak' },
  { type: 'heading', attrs: { level: 2, textAlign: 'center', refId: 'h1' }, content: [text('Segunda página')] },
  { type: 'image', attrs: { src: `data:image/png;base64,${image.toString('base64')}`, widthPercent: 20, align: 'center', caption: 'Icono de ScribeTex', refId: 'f1' } },
  { type: 'bibliography' },
] }, { title: 'Prueba de ScribeTex', toc: true, numberedHeadings: true, header: 'Prueba', footer: 'ScribeTex & Tectonic', listOfFigures: true, listOfTables: true, cover: true, subtitle: 'Todas las funciones', author: 'Equipo', coverDate: '2026', watermark: 'PRUEBA', sources: [
  { ...emptySource(), id: 's1', authors: 'García, Ana; Iglesias, Luis', year: '2020', title: 'Un libro', publisher: 'Editorial' },
  { ...emptySource(), id: 's2', type: 'article', authors: 'Núñez, Eva', year: '2021', title: 'Un artículo', container: 'Revista', volume: '3', issue: '2', pages: '10-20', url: 'https://doi.org/10.1000/a_b' },
] });
assert.deepEqual(project.warnings, []);
await writeFile(path.join(output, 'sample.tex'), project.latex);
for (const asset of project.assets) await writeFile(path.join(output, asset.name), Buffer.from(asset.data, 'base64'));
const engine = path.resolve(`src-tauri/engines/tectonic${process.platform === 'win32' ? '.exe' : ''}`);
try {
  const log = execFileSync(engine, ['--untrusted', '--keep-logs', '--outdir', output, 'sample.tex'], {
    cwd: output, timeout: 300000, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, TECTONIC_CACHE_DIR: path.resolve('src-tauri/target/tectonic-cache') },
  });
  await writeFile(path.join(output, 'engine-output.txt'), log);
} catch (error) {
  await writeFile(path.join(output, 'engine-error.txt'), String(error));
  throw error;
}
// XeTeX only reports characters without a glyph in the log; for a reader they are lost text.
const texLog = await readFile(path.join(output, 'sample.log'), 'utf8');
const missing = texLog.split('\n').filter(line => line.startsWith('Missing character') && !line.includes('nullfont'));
assert.deepEqual(missing, [], 'The PDF is missing characters');
assert.doesNotMatch(texLog, /undefined references|multiply defined|Reference `[^']*' on page/, 'The PDF has broken references');
const pdf = await readFile(path.join(output, 'sample.pdf'));
assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
assert.ok(pdf.length > 1000, 'Expected a real rendered PDF');
console.log(`Bundled Tectonic smoke passed: ${pdf.length} bytes; title, Spanish, text marks, equation, table, references, bibliography, theorem, cover and PNG.`);
