import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getSchema } from '@tiptap/core';
import { createExtensions } from '../editor/extensions';
import { letterCases } from '../editor/formatting';
import { defaultSettings, normalizeSettings } from './document';
import { toLatexProject } from './latex';
import { numberDocument } from './numbering';
import { buildBibliography, emptySource, parseBibtex, type Source } from './sources';

const source = (id: string, values: Partial<Source>): Source => ({ ...emptySource(), id, ...values });
const plain = (sources: Source[], style: 'author-year' | 'numeric' = 'author-year') => buildBibliography(sources, sources.map(item => item.id), style).entries.map(entry => entry.segments.map(segment => segment.text).join(''));
const text = (value: string) => ({ type: 'text', text: value });
const paragraph = (...content: object[]) => ({ type: 'paragraph', content });

describe('Fuentes y citas', () => {
  const book = source('a', { authors: 'García Pérez, Ana María; Iglesias, Luis', year: '2020', title: 'Un libro', publisher: 'Editorial' });
  const article = source('b', { type: 'article', authors: 'Núñez, Eva', year: '2021', title: '¿Un artículo?', container: 'Revista', volume: '3', issue: '2', pages: '10-20', url: 'https://doi.org/10.1/x' });
  it('da formato a las referencias en los dos estilos', () => {
    assert.deepEqual(plain([book, article]), ['García Pérez, A. M., e Iglesias, L. (2020). Un libro. Editorial.', 'Núñez, E. (2021). ¿Un artículo? Revista, 3(2), 10–20. https://doi.org/10.1/x']);
    assert.deepEqual(plain([article, book], 'numeric'), ['[1] E. Núñez, «¿Un artículo?», Revista, vol. 3, n.º 2, pp. 10–20, 2021. https://doi.org/10.1/x', '[2] A. M. García Pérez e L. Iglesias, Un libro, Editorial, 2020.'.replace(' e L.', ' y L.')]);
  });
  it('cita con apellidos, número o letra cuando coinciden', () => {
    const twin = { ...book, id: 'c', title: 'Zeta' }, many = source('d', { authors: 'Uno, A; Dos, B; Tres, C', title: 'X' });
    const list = buildBibliography([twin, book, article, many], ['c', 'b', 'a', 'd'], 'author-year');
    assert.equal(list.cite(['a', 'b'], 'p. 5'), '(García Pérez e Iglesias, 2020a; Núñez, 2021, p. 5)');
    assert.equal(list.cite(['c']), '(García Pérez e Iglesias, 2020b)');
    assert.equal(list.cite(['d']), '(Uno et al., s.\u00a0f.)');
    assert.equal(list.cite(['zz']), '[fuente eliminada]');
    assert.equal(buildBibliography([book, article], ['b', 'a'], 'numeric').cite(['a', 'b']), '[1, 2]');
  });
  it('importa BibTeX con acentos, grupos y autores en cualquier orden', () => {
    const [first, second, third, ...rest] = parseBibtex(String.raw`@comment{x} @article{k, title={{El} caf{\'e} y la ni\~na}, author="Jos{\'e} Garc{\'\i}a and van Dyke, Ann and {Grupo de Trabajo, S.A.}", journal = {Rev. \& Co.}, year=2019, number = {4}, pages={1--9}, doi={10.1/a\_b}}
      @book{ b, author = {Ludwig van Beethoven and others}, title = "Uno" # " dos", publisher={P}, year = 1800 }
      @misc{c, title={Web}, url={https://e.com/~x}, date={2024-05-01}} @book{roto, title={sin cerrar`);
    assert.deepEqual([first.title, first.authors, first.container, first.issue, first.pages, first.url, first.type], ['El café y la niña', 'García, José; van Dyke, Ann; Grupo de Trabajo  S.A.'.replace('  ', ' '), 'Rev. & Co.', '4', '1–9', 'https://doi.org/10.1/a_b', 'article']);
    assert.deepEqual([second.title, second.authors, second.year], ['Uno dos', 'van Beethoven, Ludwig', '1800']);
    assert.deepEqual([third.type, third.url, third.year], ['web', 'https://e.com/~x', '2024']);
    assert.ok(rest.length <= 1);
  });
  it('descarta fuentes no válidas de los archivos', () => {
    assert.deepEqual(normalizeSettings({ sources: [null, { id: '}\\input' }, { id: 'ok', type: 'toString', title: 5 }, { id: 'ok' }] }).sources, [source('ok', { type: 'other' })]);
  });
});

describe('Numeración y referencias', () => {
  const heading = (level: number, value: string, refId?: string) => ({ type: 'heading', attrs: { level, refId }, content: [text(value)] });
  const content = { type: 'doc', content: [
    heading(1, 'Uno'), heading(2, 'Dos'), heading(1, 'Tres'), heading(2, 'Cuatro', 'h'),
    { type: 'blockMath', attrs: { latex: 'a' } }, { type: 'blockMath', attrs: { latex: 'b', numbered: true, refId: 'e' } }, { type: 'blockMath', attrs: { latex: 'c\\tag{z}', numbered: true } },
    { type: 'theorem', attrs: { kind: 'lemma' }, content: [paragraph(text('L'))] }, { type: 'theorem', attrs: { kind: 'definition', refId: 'd' }, content: [paragraph(text('D'))] },
    paragraph(...['h', 'e', 'd', 'zz'].map(target => ({ type: 'crossRef', attrs: { target } }))),
  ] };
  const doc = getSchema(createExtensions(() => {}, () => {}, () => {})).nodeFromJSON(content);
  it('numera igual que LaTeX', () => {
    const { byId } = numberDocument(doc, { ...defaultSettings, numberedHeadings: true });
    assert.deepEqual(['h', 'e', 'd'].map(id => byId.get(id)?.label), ['2.1', '(1)', 'Definición 1']);
    assert.equal(numberDocument(doc, defaultSettings).byId.get('h')?.label, 'Cuatro');
  });
  it('exporta referencias enlazadas y avisa de las rotas', () => {
    const { latex, warnings } = toLatexProject(content, { numberedHeadings: true });
    for (const part of ['\\hyperref[h]{\\ref*{h}}', '\\hyperref[e]{(\\ref*{e})}', '\\hyperref[d]{Definición~\\ref*{d}}', '\\begin{equation}\\label{e}b\\end{equation}', '\\[c\\tag{z}\\]']) assert.ok(latex.includes(part), part);
    assert.equal(warnings.length, 1);
    assert.ok(toLatexProject(content).latex.includes('\\phantomsection\\label{h}'));
  });
  it('repite el encabezado de la tabla sin repetir su título', () => {
    const row = (type: string, ...content: object[]) => ({ type: 'tableRow', content: [{ type, content }] });
    const { latex } = toLatexProject({ type: 'doc', content: [{ type: 'table', attrs: { caption: 'T', refId: 't' }, content: [row('tableHeader', paragraph(text('H'), { type: 'footnote', attrs: { text: 'n' } })), row('tableCell', paragraph(text('c')))] }] });
    assert.equal(latex.split('\\caption{T}\\label{t}').length, 2);
    assert.equal(latex.split('\\footnotemark').length, 2);
    assert.ok(latex.indexOf('\\endfirsthead') < latex.indexOf('\\endhead'));
  });
  it('avisa de citas sin bibliografía', () => {
    const cited = { type: 'doc', content: [paragraph({ type: 'citation', attrs: { sources: ['a'] } })] }, sources = [source('a', { authors: 'Ruiz, A', year: '2000', title: 'T' })];
    assert.equal(toLatexProject(cited, { sources }).warnings.length, 1);
    const complete = toLatexProject({ ...cited, content: [...cited.content, { type: 'bibliography' }] }, { sources });
    assert.deepEqual(complete.warnings, []);
    assert.ok(complete.latex.includes('\\hyperlink{cite-a}{(Ruiz, 2000)}') && complete.latex.includes('\\hypertarget{cite-a}{}Ruiz, A. (2000). \\textit{T.}'));
  });
  it('cambia mayúsculas en español', () => assert.equal(letterCases.title.convert("ÁRBOL ñu l'aigua"), "Árbol Ñu L'aigua"));
});
