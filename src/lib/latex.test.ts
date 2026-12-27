import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escapeLatex, fontCategory, fontPoints, safeLink, toLatexProject } from './latex';

const toLatex = (document: Parameters<typeof toLatexProject>[0], options?: Parameters<typeof toLatexProject>[1]) => toLatexProject(document, options).latex;
const body = (...content: NonNullable<Parameters<typeof toLatexProject>[0]['content']>) => toLatex({ type: 'doc', content }).split('\\begin{document}\n')[1].replace('\\end{document}\n', '').trim();
const text = (value: string, ...marks: { type: string; attrs?: Record<string, unknown> }[]) => ({ type: 'text', text: value, marks });
const paragraph = (...content: ReturnType<typeof text>[]) => ({ type: 'paragraph', content });
const cell = (value: string, attrs = {}) => ({ type: 'tableCell', attrs, content: [paragraph(text(value))] });
const row = (...content: object[]) => ({ type: 'tableRow', content });

describe('Exportación LaTeX', () => {
  it('escapa texto reservado sin convertirlo en comandos', () => {
    assert.equal(escapeLatex('50% & $x_1$ \\input{secret}'), '50\\% \\& \\$x\\_1\\$ \\textbackslash{}input\\{secret\\}');
  });
  it('conserva marcas, títulos y caracteres españoles', () => {
    const tex = toLatex({ type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Diseño', marks: [{ type: 'bold' }] }] }] });
    assert.ok(tex.includes('\\subsection[{Diseño}]{\\textbf{Diseño}}'));
    assert.ok(tex.includes('\\end{document}'));
  });
  it('separa filas y escapa el contenido de tablas', () => {
    const tex = toLatex({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A&B' }] }] }] }] }] });
    assert.ok(tex.includes('A\\&B \\\\\n\\hline'));
  });
  it('avisa de imágenes sin omitirlas silenciosamente', () => {
    assert.throws(() => toLatex({ type: 'doc', content: [{ type: 'image' }] }), /imagen/);
  });
  it('genera recursos de imagen con rutas controladas para PDF', () => {
    const result = toLatexProject({type:'doc',content:[{type:'image',attrs:{src:'data:image/png;base64,iVBORw0KGgo='}}]});
    assert.equal(result.assets[0].name,'image-0.png');
    assert.deepEqual(result.assets[0].data,'iVBORw0KGgo=');
    assert.ok(result.latex.includes('{image-0.png}'));
  });
  it('conserva margen, fuente, tamaño, color y alineación', () => {
    const tex = toLatex({type:'doc',content:[{type:'paragraph',attrs:{textAlign:'center'},content:[{type:'text',text:'Hola',marks:[{type:'textStyle',attrs:{fontFamily:'sans-serif',fontSize:'18pt',color:'#123456'}}]}]}]},{margin:15});
    for(const snippet of ['margin=15mm','\\centering','\\sffamily','\\fontsize{18}','\\textcolor[HTML]{123456}']) assert.ok(tex.includes(snippet),snippet);
  });
  it('exporta ecuaciones visuales y rechaza comandos externos', () => {
    assert.ok(toLatex({type:'doc',content:[{type:'inlineMath',attrs:{latex:'\\frac{a}{b}'}}]}).includes('\\(\\frac{a}{b}\\)'));
    assert.throws(()=>toLatex({type:'doc',content:[{type:'inlineMath',attrs:{latex:'\\input{secret}'}}]}),/ecuación/);
  });
  it('no pierde signos tipográficos ni símbolos sin glifo', () => {
    assert.equal(body(paragraph(text('¿Qué? “sí” — 5 € α→β'))), '¿Qué? “sí” — 5 € \\ensuremath{\\alpha}\\ensuremath{\\to}\\ensuremath{\\beta}');
    const project = toLatexProject({ type: 'doc', content: [paragraph(text('漢'))] });
    assert.ok(project.latex.includes('[?]'));
    assert.match(project.warnings.join(), /漢/);
    assert.ok(!project.latex.includes('\\usepackage[T1]{fontenc}\n\\usepackage'));
  });
  it('impide las ligaduras que cambian lo escrito', () => {
    assert.equal(body(paragraph(text('a -- "b" <<c>>'))), 'a -{}- \\textquotedbl{}b\\textquotedbl{} <{}<c>{}>');
  });
  it('protege los corchetes al empezar un elemento de lista', () => {
    assert.ok(body({ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('[x] tarea'))] }] }).includes('\\item\\relax [x]'));
  });
  it('conserva los párrafos vacíos intermedios y descarta los finales', () => {
    assert.equal(body(paragraph(text('a')), { type: 'paragraph' }, paragraph(text('b')), { type: 'paragraph' }), 'a\n\n\\leavevmode\\par\n\nb');
    assert.ok(body({ type: 'paragraph' }).includes('\\mbox{}'));
  });
  it('adapta el formato pegado de otros programas sin bloquear la exportación', () => {
    assert.equal(fontCategory('Calibri, "Segoe UI"'), 'sans-serif');
    assert.equal(fontCategory('Courier New'), 'monospace');
    assert.equal(fontPoints('16px'), 12);
    assert.equal(fontPoints('1.2em'), null);
    const project = toLatexProject({ type: 'doc', content: [paragraph(text('x', { type: 'textStyle', attrs: { fontFamily: 'Aptos', fontSize: '1em', color: 'rebeccapurple' } }))] });
    assert.ok(project.latex.includes('\\sffamily'));
    assert.equal(project.warnings.length, 2);
  });
  it('exporta enlaces web y nunca otros protocolos', () => {
    const link = (href: string) => body(paragraph(text('ver', { type: 'link', attrs: { href } })));
    assert.equal(link('https://example.com/a_b?x=1&y=50%25#z'), '\\href{https://example.com/a\\_b?x=1\\&y=50\\%25\\#z}{ver}');
    assert.equal(link('javascript:alert(1)'), 'ver');
    assert.ok(!link('https://example.com/}\\input{x').includes('\\input'));
    assert.equal(safeLink('file:///etc/passwd'), null);
  });
  it('exporta celdas combinadas en ambas direcciones', () => {
    const tex = body({ type: 'table', content: [row(cell('alta', { rowspan: 2 }), cell('ancha', { colspan: 2 })), row(cell('b'), cell('c'))] });
    assert.match(tex, /\\multirow\[t\]\{2\}/);
    assert.match(tex, /\\multicolumn\{2\}/);
    assert.ok(tex.includes('\\cline{2-3}'));
    assert.ok(tex.includes(' & b & c \\\\'));
  });
  it('respeta el ancho de las columnas y completa filas cortas', () => {
    const tex = body({ type: 'table', content: [row(cell('a', { colwidth: [100] }), cell('b', { colwidth: [300] })), row(cell('c'))] });
    assert.ok(tex.includes('0.2500\\linewidth') && tex.includes('0.7500\\linewidth'));
    assert.ok(tex.includes('c &  \\\\'));
  });
  it('aplica las opciones de página', () => {
    const tex = toLatex({ type: 'doc', content: [] }, { paper: 'letter', landscape: true, lineSpacing: 1.5, pageNumbers: false, numberedHeadings: true, toc: true, title: '50% & más' });
    for (const snippet of ['letterpaper', ',landscape', '\\setstretch{1.5}', '\\pagestyle{empty}', '{secnumdepth}{3}', '\\tableofcontents', 'pdftitle={50\\% \\& más}']) assert.ok(tex.includes(snippet), snippet);
  });
  it('reutiliza la misma imagen y respeta su ancho y posición', () => {
    const src = 'data:image/png;base64,iVBORw0KGgo=';
    const project = toLatexProject({ type: 'doc', content: [{ type: 'image', attrs: { src, widthPercent: 40, align: 'center' } }, { type: 'image', attrs: { src } }] });
    assert.equal(project.assets.length, 1);
    assert.ok(project.latex.includes('\\centering\\includegraphics[width=0.4\\linewidth'));
  });
  it('exporta notas al pie, también desde tablas', () => {
    const note = (value: string) => ({ type: 'footnote', attrs: { text: value } });
    assert.equal(body({ type: 'paragraph', content: [text('a'), note('50%\n más')] }), 'a\\footnote{50\\% más}');
    const tex = body({ type: 'table', content: [row({ type: 'tableCell', content: [{ type: 'paragraph', content: [note('x'), note('y')] }] })] });
    assert.ok(tex.endsWith('\\addtocounter{footnote}{-2}\n\\stepcounter{footnote}\\footnotetext{x}\n\\stepcounter{footnote}\\footnotetext{y}'));
    assert.ok(body({ type: 'heading', attrs: { level: 1 }, content: [text('T'), note('n')] }).startsWith('\\section[{T}]{T\\footnote{n}}'));
  });
  it('exporta pies de figura, encabezado y pie de página', () => {
    const tex = toLatex({ type: 'doc', content: [{ type: 'image', attrs: { src: 'data:image/png;base64,iVBORw0KGgo=', caption: 'A & B' } }] }, { header: 'Curso_1', footer: 'Ana' });
    for (const snippet of ['\\captionof{figure}{A \\& B}', '\\fancyhead[C]{Curso\\_1}', '\\fancyfoot[L]{Ana}\\fancyfoot[R]{\\thepage}']) assert.ok(tex.includes(snippet), snippet);
  });
});
