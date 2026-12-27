import type { JSONContent } from '@tiptap/react';
import { normalizeSettings, papers, type DocumentSettings } from './document';
import { normalizeMath, validateMath } from './math';
import { buildBibliography, validId, type Bibliography } from './sources';
import { theoremKind, theoremKinds } from './theorems';

const reserved: Record<string, string> = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '$': '\\$', '&': '\\&', '#': '\\#', '%': '\\%', '_': '\\_',
  '~': '\\textasciitilde{}', '^': '\\textasciicircum{}', '"': '\\textquotedbl{}', '`': '\\textasciigrave{}',
};

/** Escapes reserved characters and breaks the TeX ligatures that would change the typed text. */
export function escapeLatex(text: string): string {
  return text.replace(/[\\{}$&#%_~^"`]/g, char => reserved[char]).replace(/-(?=-)|<(?=<)|>(?=>)|,(?=,)|[?!](?=\\textasciigrave)/g, '$&{}');
}

// Characters without a glyph in Latin Modern text fonts that have an equivalent symbol.
const symbols: Record<string, string> = {
  '←': '\\leftarrow', '↔': '\\leftrightarrow', '⇐': '\\Leftarrow', '⇔': '\\Leftrightarrow', '↑': '\\uparrow', '↓': '\\downarrow', '↦': '\\mapsto',
  '∀': '\\forall', '∃': '\\exists', '∅': '\\emptyset', '∩': '\\cap', '∪': '\\cup', '⊂': '\\subset', '⊆': '\\subseteq', '⊃': '\\supset', '⊇': '\\supseteq',
  '∧': '\\wedge', '∨': '\\vee', '∴': '\\therefore', '∝': '\\propto', '≡': '\\equiv', '≅': '\\cong', '∼': '\\sim', '⊥': '\\perp', '∠': '\\angle', '∘': '\\circ', '⋅': '\\cdot',
  '✓': '\\checkmark', '✔': '\\checkmark', '✗': '\\times', '✘': '\\times', '■': '\\blacksquare', '▪': '\\blacksquare', '□': '\\square', '☐': '\\square', '★': '\\bigstar', '●': '\\bullet', '○': '\\circ', '◦': '\\circ', '▶': '\\blacktriangleright', '►': '\\blacktriangleright',
  'ς': '\\varsigma', 'ϕ': '\\phi', 'ϑ': '\\vartheta', 'ϵ': '\\epsilon', 'ℓ': '\\ell',
};
const supported = /^[\t\n\r\u0020-\u007e\u00a1-\u0137\u0139-\u0148\u014a-\u0165\u0168-\u017f\u0218-\u021b\u1e80-\u1e85\u1ea0-\u1ef9\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2116\u2122]$/;
const superscripts = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const subscripts = '₀₁₂₃₄₅₆₇₈₉';

export type Asset = { name: string; /** Base64 without the data: prefix. */ data: string };
export type LatexProject = { latex: string; assets: Asset[]; warnings: string[] };
type Context = { assets: Map<string, Asset>; warnings: Set<string>; missing: Set<string>; settings: DocumentSettings; inTable: boolean; centered: boolean; /** Notes waiting for the end of the current table. */ footnotes: string[] | null; /** A table header printed again on later pages must not count or define anything twice. */ repeated?: boolean; targets: Map<string, RefTarget>; bibliography: Bibliography; hasBibliography: boolean };
/** `name` precedes the number; an element without a number is referred to by its title. */
type RefTarget = { name: string; numbered: boolean; title: string };

function renderText(source: string, context: Context, code = false): string {
  const text = Array.from(source.normalize('NFC'), char => {
    if (/[\u00a0\u2007]/.test(char)) return '~';
    if (/[\u2000-\u2006\u2008-\u200a\u202f\u205f]/.test(char)) return '\\,';
    if (char === '\u00ad') return '\\-';
    if (/[\u200b-\u200f\u2060\ufeff\ufe0e\ufe0f\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(char)) return '';
    if (/[\u2028\u2029]/.test(char)) return ' ';
    if (char === '\u2010' || char === '\u2011') return '-';
    if (char === '\u2015') return '—';
    if (code && char === "'") return '\\textquotesingle{}';
    if (supported.test(char)) return char === '¹' ? '\\textsuperscript{1}' : reserved[char] ?? char;
    if (superscripts.includes(char)) return `\\textsuperscript{${superscripts.indexOf(char)}}`;
    if (subscripts.includes(char)) return `\\textsubscript{${subscripts.indexOf(char)}}`;
    const symbol = symbols[char] ?? normalizeMath(char);
    if (symbol !== char) return `\\ensuremath{${symbol}}`;
    context.missing.add(char);
    return '[?]';
  }).join('');
  return text.replace(/-(?=-)|<(?=<)|>(?=>)|,(?=,)|[?!](?=\\textasciigrave)/g, '$&{}');
}

const families: Record<string, string> = { serif: 'rmfamily', 'sans-serif': 'sffamily', monospace: 'ttfamily' };
/** Text pasted from other programs carries arbitrary fonts; use the closest LaTeX family. */
export function fontCategory(value: unknown): 'serif' | 'sans-serif' | 'monospace' {
  const name = String(value ?? '').toLowerCase();
  if (/mono|courier|consol|menlo|code/.test(name)) return 'monospace';
  if (/sans|arial|helvetica|calibri|aptos|verdana|tahoma|segoe|roboto|inter|trebuchet|system-ui|lato|carlito/.test(name)) return 'sans-serif';
  return 'serif';
}
export function fontPoints(value: unknown): number | null {
  const match = /^(\d+(?:\.\d+)?)(pt|px)$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const points = Number(match[1]) * (match[2] === 'px' ? 0.75 : 1);
  return Math.round(Math.min(72, Math.max(5, points)) * 2) / 2;
}
function hexColor(value: unknown): string | null {
  const text = String(value).trim();
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(text);
  if (rgb) return rgb.slice(1, 4).map(n => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)?.[1];
  return hex ? (hex.length === 3 ? hex.replace(/./g, '$&$&') : hex) : null;
}

/** Only web and mail links are exported; anything else keeps its text. */
export function safeLink(value: unknown): string | null {
  const href = String(value ?? '').trim();
  return /^(https?:\/\/|mailto:)[^\s]+$/i.test(href) ? href : null;
}
function escapeUrl(url: string): string {
  return url.replace(/[^\x21-\x7e]|[\\{}^`"<>]/gu, char => encodeURIComponent(char)).replace(/[%#&_~]/g, '\\$&');
}

// Applied from the inside out: ulem can only break lines when nothing else boxes its text.
const markOrder = ['highlight', 'underline', 'strike', 'code', 'italic', 'bold', 'subscript', 'superscript', 'textStyle', 'link'];
const markCommands: Record<string, string> = { bold: 'textbf', italic: 'textit', underline: 'uline', strike: 'sout', code: 'texttt', superscript: 'textsuperscript', subscript: 'textsubscript' };

function renderMarkedText(node: JSONContent, context: Context): string {
  const marks = [...node.marks ?? []].sort((a, b) => markOrder.indexOf(a.type) - markOrder.indexOf(b.type));
  let text = renderText(node.text ?? '', context, marks.some(mark => mark.type === 'code'));
  const under = marks.some(mark => mark.type === 'underline'), strike = marks.some(mark => mark.type === 'strike'), highlight = marks.find(mark => mark.type === 'highlight');
  // One command draws all the lines: nested ones would keep the text from breaking.
  const combined = !!highlight || (under && strike);
  if (highlight) text = `\\scribehighlight{${(hexColor(highlight.attrs?.color) ?? 'fff176').toUpperCase()}}{${under ? '\\scribeunder' : ''}${strike ? '\\scribestrike' : ''}}{${text}}`;
  else if (combined) text = `\\scribeulinesout{${text}}`;
  for (const mark of marks) {
    if (mark.type === 'highlight' || (combined && (mark.type === 'underline' || mark.type === 'strike'))) continue;
    const attrs = mark.attrs ?? {};
    if (mark.type === 'textStyle') {
      if (attrs.fontFamily) text = `{\\${families[fontCategory(attrs.fontFamily)]} ${text}}`;
      const size = attrs.fontSize ? fontPoints(attrs.fontSize) : null;
      if (size) text = `{\\fontsize{${size}}{${Number((size * 1.2 * context.settings.lineSpacing).toFixed(1))}}\\selectfont ${text}}`;
      else if (attrs.fontSize) context.warnings.add('Se ha ignorado algún tamaño de letra no compatible.');
      const color = attrs.color ? hexColor(attrs.color) : null;
      if (color) text = `\\textcolor[HTML]{${color.toUpperCase()}}{${text}}`;
      else if (attrs.color && !/^(windowtext|inherit|initial|currentcolor|black|auto)$/i.test(attrs.color)) context.warnings.add('Se ha ignorado algún color de texto no compatible.');
    } else if (mark.type === 'link') {
      const href = safeLink(attrs.href);
      if (href) text = `\\href{${escapeUrl(href)}}{${text}}`;
      else context.warnings.add('Algún enlace no es una dirección web o de correo y se ha exportado como texto.');
    } else {
      if (!markCommands[mark.type]) throw Error(`Formato todavía no exportable: ${mark.type}`);
      text = `\\${markCommands[mark.type]}{${text}}`;
    }
  }
  return text;
}

/** Paragraph indentation in the editor and the PDF. */
export const indentStep = 10;
export const maxIndent = 8;

const isEmptyParagraph = (node: JSONContent) => node.type === 'paragraph' && !node.content?.length;
const plainText = (node: JSONContent): string => node.type === 'text' ? node.text ?? '' : node.type === 'hardBreak' ? ' ' : (node.content ?? []).map(plainText).join('');

/** Text used by the table of contents and PDF bookmarks, where formatting is not safe. */
function headingLabel(node: JSONContent, context: Context): string {
  return (node.content ?? []).map(child => {
    if (child.type === 'text') return renderText(child.text ?? '', context);
    if (child.type === 'inlineMath') return `\\texorpdfstring{${render(child, context)}}{${renderText(String(child.attrs?.latex ?? '').replace(/[\\{}]/g, ''), context)}}`;
    if (child.type === 'citation') return renderText(citationText(child, context), context);
    if (child.type === 'crossRef') return referenceText(child, context);
    return child.type === 'footnote' ? '' : ' ';
  }).join('').trim();
}

const label = (node: JSONContent, context: Context) => validId(node.attrs?.refId) && !context.repeated ? `\\label{${node.attrs.refId}}` : '';
const captionOf = (node: JSONContent) => String(node.attrs?.caption ?? '').trim();
/** A formula with its own \tag keeps it instead of being counted. */
const isNumbered = (node: JSONContent) => !!node.attrs?.numbered && !/\\tag/.test(String(node.attrs.latex));
const citationText = (node: JSONContent, context: Context) => context.bibliography.cite(citedSources(node), String(node.attrs?.locator ?? ''));
const citedSources = (node: JSONContent): string[] => Array.isArray(node.attrs?.sources) ? node.attrs.sources.filter(validId) : [];

function referenceText(node: JSONContent, context: Context): string {
  const id = node.attrs?.target, target = validId(id) ? context.targets.get(id) : undefined;
  if (!target) { context.warnings.add('Hay una referencia a un elemento que ya no existe. Aparece como [?].'); return '[?]'; }
  if (!target.numbered) return renderText(target.title, context);
  return target.name === '()' ? `(\\ref*{${id}})` : `${target.name ? `${target.name}~` : ''}\\ref*{${id}}`;
}

/** References can point forward, so everything they need is read before rendering. */
function collect(document: JSONContent, settings: DocumentSettings) {
  const targets = new Map<string, RefTarget>(), cited: string[] = [];
  let hasBibliography = false;
  const visit = (node: JSONContent, inTable: boolean) => {
    const id = node.attrs?.refId, add = (name: string, numbered = true, title = '') => { if (validId(id)) targets.set(id, { name, numbered, title }); };
    if (node.type === 'heading' && node.content?.length && !inTable) add('', settings.numberedHeadings && Number(node.attrs?.level) <= 3, plainText(node).trim() || 'Título');
    else if (node.type === 'image' && captionOf(node)) add('Figura');
    else if (node.type === 'table' && captionOf(node)) add('Tabla');
    else if (node.type === 'blockMath' && isNumbered(node)) add('()');
    else if (node.type === 'theorem' && theoremKinds[theoremKind(node.attrs?.kind)].numbered) add(theoremKinds[theoremKind(node.attrs?.kind)].name);
    else if (node.type === 'citation') cited.push(...citedSources(node));
    else if (node.type === 'bibliography') hasBibliography = true;
    node.content?.forEach(child => visit(child, inTable || node.type === 'table'));
  };
  visit(document, false);
  return { targets, hasBibliography, bibliography: buildBibliography(settings.sources, cited, settings.citationStyle), cites: cited.length > 0 };
}

const alignments: Record<string, string> = { left: 'raggedright', center: 'centering', right: 'raggedleft', justify: 'justifying' };

type Slot = { cell: JSONContent | null; row: number; col: number; rowspan: number; colspan: number };
function renderTable(node: JSONContent, context: Context): string {
  if (context.inTable) throw Error('Hay una tabla dentro de otra tabla. Sácala de la celda para poder exportar el documento.');
  const rows = node.content ?? [];
  if (!rows.length) return '';
  const grid: Slot[][] = rows.map(() => []);
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of row.content ?? []) {
      while (grid[r][c]) c++;
      const colspan = Math.min(100, Math.max(1, Number(cell.attrs?.colspan) || 1));
      const rowspan = Math.min(rows.length - r, Math.max(1, Number(cell.attrs?.rowspan) || 1));
      const slot = { cell, row: r, col: c, rowspan, colspan };
      for (let y = r; y < r + rowspan; y++) for (let x = c; x < c + colspan; x++) {
        if (grid[y][x]) throw Error('Una tabla tiene celdas combinadas que se solapan. Divide esas celdas antes de exportar.');
        grid[y][x] = slot;
      }
      c += colspan;
    }
  });
  const cols = Math.max(1, ...grid.map(row => row.length));
  grid.forEach((row, r) => { for (let c = 0; c < cols; c++) row[c] ??= { cell: null, row: r, col: c, rowspan: 1, colspan: 1 }; });

  const pixels = Array<number>(cols).fill(0);
  for (const slot of grid.flat()) (slot.cell?.attrs?.colwidth as number[] | null | undefined)?.forEach?.((width, index) => { if (width > 0 && slot.col + index < cols) pixels[slot.col + index] = width; });
  const known = pixels.filter(Boolean);
  const fallback = known.length ? known.reduce((sum, width) => sum + width, 0) / known.length : 1;
  const resolved = pixels.map(width => width || fallback);
  const total = resolved.reduce((sum, width) => sum + width, 0);
  const ratios = resolved.map(width => width / total);
  const ratioOf = (slot: Slot) => ratios.slice(slot.col, slot.col + slot.colspan).reduce((sum, ratio) => sum + ratio, 0);
  const widthOf = (ratio: number) => `\\dimexpr ${ratio.toFixed(4)}\\linewidth-2\\tabcolsep-2\\arrayrulewidth\\relax`;
  const column = (ratio: number) => `>{\\raggedright\\arraybackslash}p{${widthOf(ratio)}}|`;

  const notes: string[] = [];
  const inner = { ...context, inTable: true, footnotes: notes };
  const isHeader = (slot: Slot) => slot.cell?.type === 'tableHeader';
  let headerRows = 0;
  while (headerRows < rows.length && grid[headerRows].every(slot => isHeader(slot) && slot.rowspan === 1)) headerRows++;

  const renderRows = (rows: Slot[][], inner: Context) => rows.map((row, r) => {
    const cells: string[] = [];
    let extraLines = 0;
    for (let c = 0; c < cols; c += row[c].colspan) {
      const slot = row[c];
      let value = '';
      if (slot.row === r && slot.cell) {
        value = (slot.cell.content ?? []).map(child => render(child, inner)).join('').trim();
        if (isHeader(slot)) value = `\\bfseries ${value}`;
        if (slot.rowspan > 1 && value) value = `\\multirow[t]{${slot.rowspan}}{\\linewidth}{\\raggedright ${value}}`;
      }
      if (slot.rowspan > 1 && r === slot.row + slot.rowspan - 1) {
        // multirow does not make its rows taller, so reserve room for long merged cells.
        const perLine = Math.max(1, ratioOf(slot) * 70);
        const lines = (slot.cell?.content ?? []).reduce((sum, child) => sum + Math.ceil(Math.max(1, plainText(child).length) / perLine), 0);
        extraLines = Math.max(extraLines, lines - slot.rowspan);
      }
      if (slot.colspan > 1) value = `\\multicolumn{${slot.colspan}}{${c === 0 ? '|' : ''}${column(ratioOf(slot))}}{${value}}`;
      cells.push(value);
    }
    const next = grid[r + 1];
    const continues = (c: number) => !!next && next[c].row <= r;
    let rule = '\\hline';
    if (next?.some((_, c) => continues(c))) {
      const parts: string[] = [];
      for (let c = 0; c < cols; c++) {
        if (continues(c)) continue;
        const start = c;
        while (c + 1 < cols && !continues(c + 1)) c++;
        parts.push(`\\cline{${start + 1}-${c + 1}}`);
      }
      rule = parts.join('');
    }
    const end = `\\\\${rule === '\\hline' ? '' : '*'}${extraLines > 0 ? `[${extraLines}\\normalbaselineskip]` : ''}`;
    return `${cells.join(' & ')} ${end}\n${rule}\n`;
  });
  const lines = renderRows(grid, inner);
  const caption = captionOf(node);
  // The caption belongs to the first page only; the header row is printed on all of them.
  const title = caption ? `\\caption{${renderText(caption, context)}}${label(node, context)}\\\\*\n` : '';
  if (headerRows && headerRows < rows.length) {
    const again = caption ? `\\endfirsthead\n\\hline\n${renderRows(grid.slice(0, headerRows), { ...context, inTable: true, repeated: true }).join('')}` : '';
    lines[headerRows - 1] += `${again}\\endhead\n`;
  }
  // Merged and repeated cells swallow \footnote, so the notes are written after the table.
  const after = notes.length ? `\\addtocounter{footnote}{-${notes.length}}\n${notes.map(note => `\\stepcounter{footnote}\\footnotetext{${note}}\n`).join('')}` : '';
  return `\\begin{longtable}{|${ratios.map(column).join('')}}\n${title}\\hline\n${lines.join('')}\\end{longtable}\n${caption ? '' : '\\addtocounter{table}{-1}\n'}${after}`;
}

function render(node: JSONContent, context: Context): string {
  const children = (scope = context) => (node.content ?? []).map(child => render(child, scope)).join('');
  switch (node.type) {
    case 'doc': {
      const blocks = [...node.content ?? []];
      while (blocks.length && isEmptyParagraph(blocks[blocks.length - 1])) blocks.pop();
      // TeX ignores a page break on an empty page, so give deliberately blank pages some content.
      return blocks.map((child, index) => `${child.type === 'pageBreak' && (!index || blocks[index - 1].type === 'pageBreak') ? '\\mbox{}' : ''}${render(child, context)}`).join('');
    }
    case 'text': return renderMarkedText(node, context);
    case 'paragraph': {
      const align = alignments[node.attrs?.textAlign];
      // An empty paragraph is a visible blank line in the editor, except as filler in a cell.
      if (isEmptyParagraph(node)) return context.inTable ? '' : '\\leavevmode\\par\n\n';
      const value = children({ ...context, centered: align === 'centering' || align === 'raggedleft' });
      const indent = Math.min(maxIndent, Math.max(0, Math.trunc(Number(node.attrs?.indent) || 0)));
      if (indent && !context.inTable) return `{${align ? `\\${align}` : ''}\\advance\\leftskip by ${indent * indentStep}mm\\relax ${value}\\par}\n\n`;
      return align ? `{\\${align} ${value}\\par}\n\n` : `${value}\n\n`;
    }
    case 'heading': {
      if (!node.content?.length) return '';
      const align = alignments[node.attrs?.textAlign];
      const title = children({ ...context, centered: align === 'centering' || align === 'raggedleft' });
      if (context.inTable) return `{${align ? `\\${align}` : ''}\\bfseries\\large ${title}\\par}\n\n`;
      const commands = ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'subparagraph'];
      const command = commands[Math.min(6, Math.max(1, Number(node.attrs?.level) || 1)) - 1];
      const section = `\\${command}[{${headingLabel(node, context)}}]{${title}}`;
      // Without a number there is no anchor to link to.
      const anchor = label(node, context) && `${context.settings.numberedHeadings && Number(node.attrs?.level) <= 3 ? '' : '\\phantomsection'}${label(node, context)}`;
      return align ? `\\gdef\\scribealign{\\${align}}${section}${anchor}\\gdef\\scribealign{}\n\n` : `${section}${anchor}\n\n`;
    }
    case 'bulletList': return `\\begin{itemize}\n${children()}\\end{itemize}\n`;
    case 'orderedList': {
      const start = Math.trunc(Number(node.attrs?.start ?? 1)) || 1;
      return `\\begin{enumerate}[start=${start}]\n${children()}\\end{enumerate}\n`;
    }
    case 'taskList': return `\\begin{itemize}\n${children()}\\end{itemize}\n`;
    case 'taskItem': return `\\item[\\ensuremath{${node.attrs?.checked ? '\\boxtimes' : '\\square'}}]\\relax ${children()}\n`;
    // \relax keeps a leading "[" in the text from being read as an optional argument.
    case 'listItem': return `\\item\\relax ${children()}\n`;
    case 'hardBreak': return context.centered ? '\\leavevmode\\\\{}\n' : '\\leavevmode\\newline{}\n';
    case 'horizontalRule': return '\\par\\noindent\\rule{\\linewidth}{0.4pt}\\par\n';
    case 'pageBreak':
      if (context.inTable) { context.warnings.add('Se ha ignorado un salto de página dentro de una tabla.'); return ''; }
      return '\\newpage\n';
    case 'blockquote': return `\\begin{quote}\n${children()}\\end{quote}\n`;
    case 'codeBlock': {
      const lines = plainText(node).replace(/\t/g, '    ').split('\n');
      const code = lines.map(line => renderText(line, context, true).replace(/^ +| {2,}/g, spaces => `\\mbox{}${'~'.repeat(spaces.length)}`) || '\\mbox{}').join('\\newline{}\n');
      return `\\begin{quote}\\raggedright\\ttfamily\n\\leavevmode{}${code}\n\\end{quote}\n`;
    }
    case 'table': return renderTable(node, context);
    case 'image': {
      const src = String(node.attrs?.src);
      const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(src);
      if (!match) throw Error('Hay una imagen que no se puede exportar. Elimínala y vuelve a insertarla desde un archivo del equipo.');
      let asset = context.assets.get(src);
      if (!asset) {
        asset = { name: `image-${context.assets.size}.${match[1] === 'png' ? 'png' : 'jpg'}`, data: match[2] };
        context.assets.set(src, asset);
      }
      const width = Math.min(100, Math.max(5, Number(node.attrs?.widthPercent) || 90)) / 100;
      const align = alignments[node.attrs?.align] ?? 'raggedright';
      const caption = context.repeated ? '' : renderText(captionOf(node), context);
      const picture = `\\includegraphics[width=${width}\\linewidth,height=${caption ? 0.8 : 0.9}\\textheight,keepaspectratio]{${asset.name}}`;
      if (!caption) return `{\\${align}${picture}\\par}\n\n`;
      // The box keeps the caption on the same page as its picture.
      return `{\\captionsetup{justification=${align},singlelinecheck=false}\\noindent\\begin{minipage}{\\linewidth}\\${align}${picture}\\par\\captionof{figure}{${caption}}${label(node, context)}\\end{minipage}\\par}\n\n`;
    }
    case 'footnote': {
      const note = renderText(String(node.attrs?.text ?? '').replace(/\s+/g, ' ').trim(), context);
      if (!note || context.repeated) return '';
      if (!context.footnotes) return `\\footnote{${note}}`;
      context.footnotes.push(note);
      return '\\footnotemark{}';
    }
    case 'inlineMath': case 'blockMath': {
      let latex: string;
      try { latex = validateMath(String(node.attrs?.latex ?? ''), node.type === 'blockMath').latex; }
      catch (error) { throw Error(`Revisa la ecuación «${String(node.attrs?.latex ?? '').slice(0, 60)}» antes de exportar. ${error instanceof Error ? error.message : String(error)}`); }
      if (node.type === 'blockMath' && isNumbered(node) && !context.repeated) return `\\begin{equation}${label(node, context)}${latex}\\end{equation}\n`;
      return node.type === 'inlineMath' ? `\\(${latex}\\)` : `\\[${latex}\\]\n`;
    }
    case 'crossRef': {
      const text = referenceText(node, context);
      return text === '[?]' ? text : `\\hyperref[${node.attrs?.target}]{${text}}`;
    }
    case 'citation': {
      const text = renderText(citationText(node, context), context);
      const known = context.bibliography.entries.find(entry => citedSources(node).includes(entry.source.id));
      if (!known) context.warnings.add('Hay una cita cuya fuente se ha eliminado.');
      return known && context.hasBibliography ? `\\hyperlink{cite-${known.source.id}}{${text}}` : text;
    }
    case 'bibliography': return `${context.bibliography.entries.map(({ source, segments }) => {
      const text = segments.map(segment => {
        const href = segment.url && safeLink(segment.url);
        // Long addresses may break after their separators.
        const value = segment.url ? segment.text.split(/(?<=[/._?&=-])/).map(part => renderText(part, context)).join('\\allowbreak{}') : renderText(segment.text, context);
        return href ? `\\href{${escapeUrl(href)}}{${value}}` : segment.italic ? `\\textit{${value}}` : value;
      }).join('');
      return `{\\raggedright\\hangindent=10mm\\hangafter=1\\relax\\hypertarget{cite-${source.id}}{}${text}\\par}\n`;
    }).join('')}\n`;
    case 'theorem': {
      const kind = theoremKind(node.attrs?.kind), title = renderText(String(node.attrs?.title ?? '').trim(), context);
      return `\\begin{scribe${kind}}${title ? `[{${title}}]` : ''}${label(node, context)}\\relax\n${children().trimEnd()}\\end{scribe${kind}}\n\n`;
    }
    default: throw Error(`Contenido todavía no exportable: ${node.type}`);
  }
}

function pageStyle(settings: DocumentSettings, header: string, footer: string): string {
  if (!header && !footer) return `\\pagestyle{${settings.pageNumbers ? 'plain' : 'empty'}}`;
  const number = settings.pageNumbers ? `\\fancyfoot[${footer ? 'R' : 'C'}]{\\thepage}` : '';
  return `\\usepackage{fancyhdr}\n\\pagestyle{fancy}\n\\fancyhf{}\n\\renewcommand{\\headrulewidth}{0pt}\n\\fancyhead[C]{${header}}\n\\fancyfoot[${settings.pageNumbers ? 'L' : 'C'}]{${footer}}${number}`;
}

const theoremSetup = `\\newtheoremstyle{scribeupright}{}{}{\\normalfont}{}{\\bfseries}{.}{0.5em}{}
\\newtheoremstyle{scribeitalic}{}{}{\\itshape}{}{\\bfseries}{.}{0.5em}{}
${Object.entries(theoremKinds).filter(([kind]) => kind !== 'proof').map(([kind, { name, numbered, italic }]) => `\\theoremstyle{scribe${italic ? 'italic' : 'upright'}}\\newtheorem${numbered ? '' : '*'}{scribe${kind}}{${name}}`).join('\n')}
\\newenvironment{scribeproof}[1][]{\\begin{proof}[${theoremKinds.proof.name}\\if\\relax\\detokenize{#1}\\relax\\else\\ (#1)\\fi]}{\\end{proof}}`;

function coverPage(settings: DocumentSettings, title: string, context: Context): string {
  if (!settings.cover) return '';
  const line = (key: 'subtitle' | 'author' | 'institution' | 'coverDate', size: string) => settings[key].trim() ? `{\\${size} ${renderText(settings[key].trim(), context)}\\par}\\vspace{3mm}\n` : '';
  return `\\hypersetup{pageanchor=false}\n\\begin{titlepage}\n\\centering\n\\vspace*{0.2\\textheight}\n{\\color{scribeheading}\\fontsize{30}{37}\\selectfont ${title || '\\mbox{}'}\\par}\n\\vspace{8mm}\n${line('subtitle', 'Large')}\\vfill\n${line('author', 'large')}${line('institution', 'normalsize')}${line('coverDate', 'normalsize')}\\end{titlepage}\n\\hypersetup{pageanchor=true}\n`;
}

function preamble(settings: DocumentSettings, title: string, header: string, footer: string, context: Context): string {
  const lists = [settings.toc && '\\tableofcontents\n', settings.listOfFigures && '\\listoffigures\n', settings.listOfTables && '\\listoftables\n'].filter(Boolean).join('');
  const author = renderText(settings.author.trim(), context), watermark = renderText(settings.watermark.trim(), context);
  return `\\documentclass[12pt,${papers[settings.paper].option}]{article}
\\usepackage{iftex}
% Tectonic, XeTeX and LuaTeX read Unicode directly; legacy encodings would corrupt characters such as ¿.
\\ifPDFTeX
  \\usepackage[utf8]{inputenc}
  \\usepackage[T1]{fontenc}
\\fi
\\usepackage{lmodern}
\\usepackage[spanish,es-noshorthands,es-nodecimaldot,es-tabla]{babel}
\\usepackage[margin=${settings.margin}mm,headheight=15pt,headsep=12pt${settings.landscape ? ',landscape' : ''}]{geometry}
\\usepackage[normalem]{ulem}
\\usepackage{array,longtable,multirow}
\\usepackage{enumitem}
\\usepackage{graphicx}
\\usepackage{caption}
\\usepackage{xcolor}
\\usepackage{ragged2e}
\\usepackage{amsmath,amssymb,amsthm}
\\usepackage{parskip}
\\usepackage{setspace}
\\usepackage{titlesec}
\\usepackage[unicode]{hyperref}
\\definecolor{scribeheading}{HTML}{235A86}
\\definecolor{scribelink}{HTML}{235AA2}
\\hypersetup{colorlinks=true,linkcolor=black,urlcolor=scribelink,pdftitle={${title}}${author ? `,pdfauthor={${author}}` : ''}}
\\newcommand{\\scribealign}{}
\\setlength{\\JustifyingParindent}{0pt}
\\titleformat{\\section}{\\scribealign\\color{scribeheading}\\fontsize{24}{29}\\selectfont}{\\thesection}{0.6em}{}
\\titleformat{\\subsection}{\\scribealign\\color{scribeheading}\\fontsize{18}{23}\\selectfont}{\\thesubsection}{0.6em}{}
\\titleformat{\\subsubsection}{\\scribealign\\fontsize{16}{20}\\selectfont\\bfseries}{\\thesubsubsection}{0.6em}{}
\\titleformat{\\paragraph}{\\scribealign\\bfseries}{}{0pt}{}
\\titleformat{\\subparagraph}{\\scribealign\\itshape}{}{0pt}{}
\\titlespacing*{\\paragraph}{0pt}{2ex}{0.5ex}
\\titlespacing*{\\subparagraph}{0pt}{2ex}{0.5ex}
\\newcommand{\\scribeulinesout}{\\bgroup\\markoverwith{\\rlap{\\rule[-0.5ex]{2pt}{0.4pt}}\\rule[0.55ex]{2pt}{0.4pt}}\\ULon}
\\newcommand{\\scribeunder}{\\rlap{\\rule[-0.5ex]{2pt}{0.4pt}}}
\\newcommand{\\scribestrike}{\\rlap{\\rule[0.55ex]{2pt}{0.4pt}}}
\\newcommand{\\scribehighlight}[2]{\\bgroup\\markoverwith{\\rlap{\\textcolor[HTML]{#1}{\\rule[-0.65ex]{2.2pt}{2.7ex}}}#2\\rule{2pt}{0pt}}\\ULon}
${theoremSetup}
\\setlength{\\LTcapwidth}{\\linewidth}
% Tables without a caption are not counted, but every link needs its own destination.
\\makeatletter\\renewcommand{\\theHtable}{\\arabic{LT@tables}}\\makeatother
\\setcounter{secnumdepth}{${settings.numberedHeadings ? 3 : 0}}
\\setcounter{tocdepth}{3}
\\setlistdepth{20}
\\renewlist{itemize}{itemize}{20}
\\setlist[itemize]{label=\\textbullet}
\\renewlist{enumerate}{enumerate}{20}
\\setlist[enumerate]{label=\\arabic*.}
\\renewcommand{\\arraystretch}{1.25}
\\setstretch{${settings.lineSpacing}}
${pageStyle(settings, header, footer)}${watermark ? `\n\\AddToHook{shipout/background}{\\put(0.5\\paperwidth,-0.5\\paperheight){\\makebox(0,0){\\rotatebox{50}{\\textcolor[gray]{0.88}{\\normalfont\\sffamily\\fontsize{70}{70}\\selectfont ${watermark}}}}}}` : ''}
\\begin{document}
${coverPage(settings, title, context)}${lists && `${lists}\\newpage\n`}`;
}

export function toLatexProject(document: JSONContent, options: Partial<DocumentSettings> & { title?: string } = {}): LatexProject {
  const settings = normalizeSettings(options);
  const { cites, ...references } = collect(document, settings);
  const context: Context = { ...references, assets: new Map(), warnings: new Set(), missing: new Set(), settings, inTable: false, centered: false, footnotes: null };
  const body = render(document, context);
  if (cites && !references.hasBibliography) context.warnings.add('El documento tiene citas, pero no la lista de fuentes. Añádela en Referencias → Bibliografía.');
  const header = renderText(settings.header, context), footer = renderText(settings.footer, context);
  const title = renderText(options.title ?? '', { ...context, missing: new Set() });
  if (context.missing.size) context.warnings.add(`La fuente del PDF no incluye estos caracteres y se muestran como [?]: ${[...context.missing].slice(0, 20).join(' ')}`);
  // An empty document still needs one page for the engine to produce a PDF.
  return { latex: `${preamble(settings, title, header, footer, context)}${body || '\\mbox{}\n'}\\end{document}\n`, assets: [...context.assets.values()], warnings: [...context.warnings] };
}
