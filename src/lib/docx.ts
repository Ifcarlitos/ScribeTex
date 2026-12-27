import type { JSONContent } from '@tiptap/react';
import { DOMParser as ContentParser, type Schema } from '@tiptap/pm/model';
import { defaultSettings, type DocumentSettings } from './document';
import { prepareImage } from './images';
import { validateMath } from './math';
import { ommlToLatex } from './omml';

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const mathNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const maxSize = 60 * 1024 * 1024;
/** Private characters mark each formula while the rest of the text is converted. */
const marker = /\ue000(\d+)\ue001/;
const styles = [
  "p[style-name='Title'] => p.title:fresh", "p[style-name='Subtitle'] => p.subtitle:fresh",
  ...['ScribeCenter', 'ScribeRight'].map(name => `p[style-name='${name}'] => p.${name.slice(6).toLowerCase()}:fresh`),
  "p[style-name='Quote'] => blockquote > p:fresh", "p[style-name='Intense Quote'] => blockquote > p:fresh",
  ...[1, 2, 3, 4, 5].map(level => `p[style-name='toc ${level}'] => p.toc:fresh`), "p[style-name='TOC Heading'] => p.toc:fresh",
  "br[type='page'] => br.page-break", 'u => u', 'strike => s', 'highlight => mark',
];

export type ImportedDocument = { content: JSONContent; settings: DocumentSettings; warnings: string[] };

/** Converts a Word document. Runs in the interface, so the file never leaves the computer. */
export async function importDocx(file: File, schema: Schema): Promise<ImportedDocument> {
  if (file.size > maxSize) throw Error('El documento de Word supera 60 MB.');
  const [{ default: JSZip }, { default: mammoth }] = await Promise.all([import('jszip'), import('mammoth')]);
  const zip = await JSZip.loadAsync(await file.arrayBuffer()).catch(() => { throw Error('El archivo no es un documento .docx válido. Los .doc antiguos hay que guardarlos antes como .docx desde Word.'); });
  const main = zip.file('word/document.xml');
  if (!main) throw Error('El archivo no contiene un documento de Word.');

  const warnings = new Set<string>(), formulas: { latex: string; block: boolean }[] = [];
  const xml = new DOMParser().parseFromString(await main.async('string'), 'application/xml');
  if (xml.querySelector('parsererror')) throw Error('El contenido del documento de Word está dañado.');
  for (const element of [...xml.getElementsByTagNameNS(mathNamespace, 'oMathPara'), ...xml.getElementsByTagNameNS(mathNamespace, 'oMath')]) {
    if (!xml.contains(element)) continue;
    const block = element.localName === 'oMathPara';
    const parts = block ? [...element.getElementsByTagNameNS(mathNamespace, 'oMath')] : [element];
    const run = xml.createElementNS(wordNamespace, 'w:r'), text = xml.createElementNS(wordNamespace, 'w:t');
    text.textContent = parts.map(part => { formulas.push({ latex: ommlToLatex(part), block }); return `\ue000${formulas.length - 1}\ue001`; }).join('');
    run.append(text); element.replaceWith(run);
  }
  zip.file('word/document.xml', new XMLSerializer().serializeToString(xml));

  type Paragraph = { alignment?: string | null; styleId?: string | null; styleName?: string | null; numbering?: unknown };
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await zip.generateAsync({ type: 'arraybuffer' }) }, {
    styleMap: styles,
    transformDocument: (mammoth as unknown as { transforms: { paragraph: (transform: (paragraph: Paragraph) => Paragraph) => (element: unknown) => unknown } }).transforms.paragraph(paragraph => {
      const name = paragraph.alignment === 'center' ? 'ScribeCenter' : paragraph.alignment === 'right' ? 'ScribeRight' : '';
      return name && !paragraph.numbering && (!paragraph.styleName || /^normal$/i.test(paragraph.styleName)) ? { ...paragraph, styleId: name, styleName: name } : paragraph;
    }),
  });

  const page = new DOMParser().parseFromString(value, 'text/html'), { body } = page;
  const settings: DocumentSettings = { ...defaultSettings, toc: !!body.querySelector('p.toc') };
  body.querySelectorAll('p.toc').forEach(element => element.remove());
  body.querySelectorAll('br.page-break').forEach(element => { const mark = page.createElement('div'); mark.setAttribute('data-page-break', ''); element.replaceWith(mark); });
  const styled = (selector: string, align: string, size = '', color = '') => body.querySelectorAll<HTMLElement>(selector).forEach(element => {
    element.style.textAlign = align;
    if (size) element.innerHTML = `<span style="font-size:${size}${color && `;color:${color}`}">${element.innerHTML}</span>`;
  });
  styled('p.title', 'center', '28pt', '#235a86'); styled('p.subtitle', 'center', '16pt'); styled('p.center', 'center'); styled('p.right', 'right');

  // Mammoth writes the notes as a final list with links in both directions.
  body.querySelectorAll('sup > a[href^="#footnote-"], sup > a[href^="#endnote-"]').forEach(anchor => {
    const note = page.getElementById(anchor.getAttribute('href')!.slice(1));
    if (!note) return;
    note.querySelectorAll('a[href*="note-ref-"]').forEach(back => back.remove());
    const mark = page.createElement('sup');
    mark.setAttribute('data-footnote', (note.textContent ?? '').replace(marker, '').replace(/\s+/g, ' ').trim());
    anchor.parentElement!.replaceWith(mark);
  });
  body.querySelectorAll('li[id^="footnote-"], li[id^="endnote-"]').forEach(note => { const list = note.parentElement; note.remove(); if (!list?.childElementCount) list?.remove(); });
  body.querySelectorAll('a:not([href^="http"]):not([href^="mailto:"])').forEach(anchor => anchor.replaceWith(...anchor.childNodes));

  for (const image of body.querySelectorAll('img')) {
    try {
      const blob = await (async () => {
        const [, type, data] = /^data:([^;]+);base64,(.*)$/s.exec(image.src) ?? [];
        return new File([Uint8Array.from(atob(data), char => char.charCodeAt(0))], image.alt || 'imagen', { type });
      })();
      const { src, widthPercent } = await prepareImage(blob, settings);
      image.src = src; image.setAttribute('data-width-percent', String(widthPercent));
    } catch { image.remove(); warnings.add('Algunas imágenes tienen un formato no compatible (por ejemplo, EMF) y no se han importado.'); }
  }

  const texts = page.createTreeWalker(body, NodeFilter.SHOW_TEXT), marked: Text[] = [];
  while (texts.nextNode()) if (marker.test(texts.currentNode.textContent ?? '')) marked.push(texts.currentNode as Text);
  for (const text of marked) text.replaceWith(...text.data.split(/(\ue000\d+\ue001)/).map(part => {
    const formula = formulas[Number(marker.exec(part)?.[1] ?? NaN)];
    if (!formula) return page.createTextNode(part);
    try {
      const { latex } = validateMath(formula.latex, formula.block);
      const element = page.createElement(formula.block ? 'div' : 'span');
      element.setAttribute('data-type', formula.block ? 'block-math' : 'inline-math'); element.setAttribute('data-latex', latex);
      return element;
    } catch {
      warnings.add('Alguna ecuación no se ha podido convertir y aparece como texto LaTeX. Revísala.');
      return page.createTextNode(formula.latex);
    }
  }));
  // Word puts pictures, formulas and page breaks inside paragraphs, which would leave empty lines around them.
  body.querySelectorAll('p').forEach(paragraph => {
    if (!paragraph.textContent?.trim() && paragraph.childElementCount && [...paragraph.children].every(child => child.matches('img,[data-page-break],[data-type=block-math]'))) paragraph.replaceWith(...paragraph.children);
  });
  if (/<w:(ins|del) /.test(new XMLSerializer().serializeToString(xml))) warnings.add('El documento tenía control de cambios: se ha importado con los cambios aceptados.');
  if (zip.file('word/comments.xml')) warnings.add('Los comentarios de Word no se importan.');
  if (Object.keys(zip.files).some(name => /^word\/(charts|diagrams)\//.test(name))) warnings.add('Los gráficos y diagramas de Word no se importan. Cópialos como imagen.');
  return { content: ContentParser.fromSchema(schema).parse(body).toJSON(), settings, warnings: [...warnings] };
}
