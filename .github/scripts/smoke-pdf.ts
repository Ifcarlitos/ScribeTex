import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { toLatexProject } from '../../src/lib/latex';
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
  { type: 'pageBreak' },
  { type: 'heading', attrs: { level: 2, textAlign: 'center' }, content: [text('Segunda página')] },
  { type: 'image', attrs: { src: `data:image/png;base64,${image.toString('base64')}`, widthPercent: 20, align: 'center', caption: 'Icono de ScribeTex' } },
] }, { title: 'Prueba de ScribeTex', toc: true, numberedHeadings: true, header: 'Prueba', footer: 'ScribeTex & Tectonic' });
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
const pdf = await readFile(path.join(output, 'sample.pdf'));
assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
assert.ok(pdf.length > 1000, 'Expected a real rendered PDF');
console.log(`Bundled Tectonic smoke passed: ${pdf.length} bytes; title, Spanish, text marks, equation, table and PNG.`);
