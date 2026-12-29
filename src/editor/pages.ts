import { Extension, type Editor } from '@tiptap/react';
import type { Node as DocumentNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { paginate, type Block, type Line } from '../lib/pagination';

/** Sizes in CSS pixels; `gap` is the space between two sheets. */
export type PageOptions = { width: number; height: number; margin: number; gap: number };
/** `top` is where the text of the page starts, measured from the edge of the first sheet. */
export type PageBox = { top: number; height: number; notes: { number: number; text: string }[] };
/** `extra` is the space added by the break; `size` also replaces the margin (`gap`) the element had. */
type Break = { from: number; to: number; kind: 'node' | 'row' | 'line'; extra: number; gap: number; size: number; columns: number };
type State = { breaks: Break[]; decorations: DecorationSet };
type Leaf = { node: DocumentNode; pos: number; dom: HTMLElement; kind: 'node' | 'row'; start: number; startNode: DocumentNode; startDom: HTMLElement; bottomDom: HTMLElement; force: boolean; keepNext: boolean; skip: boolean; columns: number };

const key = new PluginKey<State>('pages');
const none: State = { breaks: [], decorations: DecorationSet.empty };
const containers = ['bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'blockquote', 'theorem'];
const round = (value: number) => Math.round(value * 100) / 100;

function spacer({ kind, size, extra, columns }: Break): HTMLElement {
  const element = document.createElement(kind === 'row' ? 'tr' : 'span');
  element.className = 'page-spacer';
  element.dataset.pageExtra = String(extra);
  if (kind === 'row') {
    const cell = element.appendChild(document.createElement('td'));
    cell.colSpan = columns; cell.style.height = `${size}px`;
  } else element.style.height = `${size}px`;
  return element;
}
function build(doc: DocumentNode, breaks: Break[]): State {
  return { breaks, decorations: DecorationSet.create(doc, breaks.map(item => item.kind === 'node'
    ? Decoration.node(item.from, item.to, { style: `margin-top:${item.size}px`, 'data-page-extra': String(item.extra), 'data-page-gap': String(item.gap) }, item)
    : Decoration.widget(item.from, () => spacer(item), { ...item, side: -1, marks: [], ignoreSelection: true, key: `${item.kind}-${item.size}-${item.columns}` }))) };
}

/** The page of the text, from 1, that contains a position. */
export const pageAt = (state: EditorState, pos: number): number => 1 + (key.getState(state)?.breaks.filter(item => item.from <= pos).length ?? 0);

function childElements(node: DocumentNode, dom: HTMLElement, view: EditorView, start: number): HTMLElement[] {
  const content = node.type.name === 'table' ? dom.querySelector('tbody') : node.type.name === 'taskItem' ? dom.querySelector(':scope > div') : dom;
  const children = [...content?.children ?? []].filter(child => !/page-spacer|ProseMirror-(widget|separator|trailingBreak)/.test(child.className)) as HTMLElement[];
  if (children.length === node.childCount) return children;
  const found: HTMLElement[] = [];
  node.forEach((_child, offset) => { const element = view.nodeDOM(start + offset); found.push(element instanceof HTMLElement ? element : dom); });
  return found;
}

/** The pieces that a page break can separate, in order. */
function collect(view: EditorView): Leaf[] {
  const leaves: Leaf[] = [];
  let force = false;
  const visit = (parent: DocumentNode, parentDom: HTMLElement, start: number, outer: Pick<Leaf, 'start' | 'startNode' | 'startDom'> | null) => {
    const elements = childElements(parent, parentDom, view, start);
    parent.forEach((node, offset, index) => {
      const pos = start + offset, dom = elements[index], name = node.type.name;
      const origin = index === 0 && outer ? outer : { start: pos, startNode: node, startDom: dom };
      if (containers.includes(name) && node.childCount) { visit(node, dom, pos + 1, origin); return; }
      const leaf: Leaf = { ...origin, node, pos, dom, bottomDom: dom, kind: 'node', force, keepNext: name === 'heading', skip: name === 'pageBreak', columns: 1 };
      force = leaf.skip;
      if (name !== 'table') { leaves.push(leaf); return; }
      const rows = childElements(node, dom, view, pos + 1);
      let columns = 0, spanned = 0, current: Leaf | undefined;
      node.firstChild?.forEach(cell => { columns += Number(cell.attrs.colspan) || 1; });
      node.forEach((row, rowOffset, rowIndex) => {
        // Rows joined by a merged cell stay together.
        if (current && spanned > 0) current.bottomDom = rows[rowIndex];
        else {
          const rowPos = pos + 1 + rowOffset;
          let header = rowIndex === 0 && node.childCount > 1;
          row.forEach(cell => { header &&= cell.type.name === 'tableHeader'; });
          current = { ...leaf, ...(rowIndex ? { start: rowPos, startNode: row, startDom: rows[rowIndex], kind: 'row', force: false } : {}), node: row, pos: rowPos, dom: rows[rowIndex], bottomDom: rows[rowIndex], keepNext: header, columns };
          leaves.push(current);
        }
        spanned--;
        row.forEach(cell => { spanned = Math.max(spanned, (Number(cell.attrs.rowspan) || 1) - 1); });
      });
    });
  };
  visit(view.state.doc, view.dom, 0, null);
  return leaves;
}

type TextLine = Line & { source: Text | HTMLElement };
/** Lines of a paragraph as the browser wrapped them. */
function readLines(dom: HTMLElement, natural: (y: number) => number, scale: number): TextLine[] {
  const lines: TextLine[] = [];
  const add = (rect: DOMRect, source: Text | HTMLElement) => {
    if (!rect.height) return;
    const top = natural(rect.top), bottom = top + rect.height / scale, last = lines.at(-1);
    if (last && (top + bottom) / 2 < last.bottom - 1) { last.top = Math.min(last.top, top); last.bottom = Math.max(last.bottom, bottom); }
    else lines.push({ top, bottom, notes: 0, source });
  };
  const range = document.createRange();
  const visit = (parent: Node) => parent.childNodes.forEach(child => {
    if (child instanceof Text) { range.selectNodeContents(child); for (const rect of range.getClientRects()) add(rect, child); }
    else if (child instanceof HTMLElement && !child.classList.contains('page-spacer')) {
      if (child.tagName === 'BR' || child.contentEditable === 'false' || child.matches('.footnote,.reference')) add(child.getBoundingClientRect(), child);
      else visit(child);
    }
  });
  visit(dom);
  return lines;
}
/** The position of the first character of a line. */
function lineStart(view: EditorView, line: TextLine, natural: (y: number) => number): number {
  const { source } = line;
  if (!(source instanceof Text)) return view.posAtDOM(source.parentNode!, [...source.parentNode!.childNodes].indexOf(source));
  const range = document.createRange(), middle = (line.top + line.bottom) / 2, before = line.top + (line.bottom - line.top) * .2;
  let low = 0, high = source.length - 1;
  while (low < high) {
    const offset = (low + high) >> 1;
    range.setStart(source, offset); range.setEnd(source, offset + 1);
    // WebKit adds an empty box at the end of the previous line, so only the last one counts.
    const rect = [...range.getClientRects()].at(-1), y = rect ? natural((rect.top + rect.bottom) / 2) : 0;
    if (rect?.height && y >= Math.min(before, middle)) high = offset; else low = offset + 1;
  }
  while (low < source.length - 1 && source.data[low] === ' ') low++;
  if (/[\uDC00-\uDFFF]/.test(source.data[low])) low--;
  return view.posAtDOM(source, low);
}

/** Browsers lose the caret when an arrow key crosses the space inside a paragraph, so that step is done here. */
function crossBreak(view: EditorView, event: KeyboardEvent): boolean {
  const up = event.key === 'ArrowUp';
  if ((!up && event.key !== 'ArrowDown') || event.ctrlKey || event.metaKey || event.altKey) return false;
  const { selection, doc } = view.state;
  if (!(selection instanceof TextSelection) || (!event.shiftKey && !selection.empty)) return false;
  const { head } = selection, block = doc.resolve(head);
  const lines = key.getState(view.state)!.breaks.filter(item => item.kind === 'line' && item.from >= block.start() && item.from <= block.end());
  const next = up ? lines.filter(item => item.from <= head).at(-1) : lines.find(item => item.from > head);
  if (!next) return false;
  const middle = (pos: number, side: number) => { const rect = view.coordsAtPos(pos, side); return (rect.top + rect.bottom) / 2; };
  const here = view.coordsAtPos(head), edge = middle(up ? next.from : next.from - 1, 1), sameLine = (y: number, other: number) => Math.abs(y - other) < (here.bottom - here.top) * .6;
  if (!sameLine((here.top + here.bottom) / 2, edge)) return false;
  // Walk along the line at the other side of the space and stop under the caret.
  const step = up ? -1 : 1, target = middle(next.from + (up ? -1 : 0), 1);
  let best = next.from + (up ? -1 : 0), distance = Infinity;
  for (let pos = best; pos >= block.start() && pos <= block.end(); pos += step) {
    if (!sameLine(middle(pos, 1), target)) break;
    const away = Math.abs(view.coordsAtPos(pos, 1).left - here.left);
    if (away < distance) { best = pos; distance = away; }
  }
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, event.shiftKey ? selection.anchor : best, best)).scrollIntoView());
  return true;
}

let pen: CanvasRenderingContext2D | null | undefined;
const noteHeights = new Map<string, number>();
/** Height of a footnote at the size LaTeX gives it. */
function noteHeight(text: string, width: number): number {
  const id = `${width} ${text}`;
  let height = noteHeights.get(id);
  if (height === undefined) {
    if (pen === undefined) pen = document.createElement('canvas').getContext('2d');
    if (pen) pen.font = "13.33px 'Latin Modern Roman','CMU Serif','Times New Roman',serif";
    height = Math.ceil(((pen?.measureText(text).width ?? text.length * 6) + 16) * 1.03 / width) * 16;
    if (noteHeights.size > 2000) noteHeights.clear();
    noteHeights.set(id, height);
  }
  return height;
}

class PageView {
  private options: PageOptions | null = null;
  private onLayout: (pages: PageBox[] | null) => void = () => {};
  private frame = 0;
  private follow = false;
  private last = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private waiting = 0;
  private cost = 0;
  /** Short documents follow every key; in long ones the pages catch up at the first pause. */
  private readonly schedule = () => {
    if (this.frame) return;
    const start = () => { this.timer = undefined; this.frame = requestAnimationFrame(() => {
      this.frame = 0; this.waiting = 0;
      const before = performance.now();
      this.run();
      this.cost = performance.now() - before;
    }); };
    clearTimeout(this.timer);
    this.waiting ||= performance.now();
    if (this.cost < 12 || performance.now() - this.waiting > 1000) start(); else this.timer = setTimeout(start, 200);
  };

  constructor(private view: EditorView) {
    // Pictures and fonts change the height of the text when they arrive.
    view.dom.addEventListener('load', this.schedule, true);
    view.dom.addEventListener('compositionend', this.schedule);
    document.fonts?.addEventListener?.('loadingdone', this.schedule);
  }
  destroy() {
    cancelAnimationFrame(this.frame); clearTimeout(this.timer);
    this.view.dom.removeEventListener('load', this.schedule, true);
    this.view.dom.removeEventListener('compositionend', this.schedule);
    document.fonts?.removeEventListener?.('loadingdone', this.schedule);
  }
  configure(options: PageOptions | null, onLayout: (pages: PageBox[] | null) => void) { this.options = options; this.onLayout = onLayout; this.last = ''; this.schedule(); }
  update(view: EditorView, before: EditorState) {
    if (view.state.doc === before.doc) return;
    this.follow ||= view.hasFocus();
    this.schedule();
  }

  private apply(breaks: Break[]) { this.view.dispatch(this.view.state.tr.setMeta(key, breaks).setMeta('addToHistory', false)); }
  private report(pages: PageBox[] | null) {
    const text = JSON.stringify(pages);
    if (text !== this.last) { this.last = text; this.onLayout(pages); }
  }

  private run() {
    const { view, options } = this;
    // Changing the text during a composition would interrupt accents and other input methods.
    if (view.isDestroyed || view.composing) return;
    const old = key.getState(view.state)!.breaks;
    if (!options) { if (old.length) this.apply([]); this.report(null); return; }
    const paper = view.dom.closest<HTMLElement>('.paper');
    if (!paper?.offsetWidth) return;
    // An earlier break inside a paragraph would keep its line short, so the lines are read without it.
    const scrolled: [Element, number][] = [];
    const hide = old.some(item => item.kind === 'line');
    if (hide) {
      for (let parent = paper.parentElement; parent; parent = parent.parentElement) if (parent.scrollTop) scrolled.push([parent, parent.scrollTop]);
      paper.classList.add('measuring');
    }
    const sheet = paper.getBoundingClientRect();
    // The zoom of the page also scales what the browser measures.
    const scale = sheet.width / options.width, y = (value: number) => (value - sheet.top) / scale;
    const shifts = [...view.dom.querySelectorAll<HTMLElement>('[data-page-extra]:not(span)')].map(element => ({ top: element.getBoundingClientRect().top - .5, extra: Number(element.dataset.pageExtra) }));
    /** Where something would be without page breaks. */
    const natural = (value: number) => { let result = y(value); for (const shift of shifts) { if (shift.top > value) break; result -= shift.extra; } return result; };

    const all = collect(view), rects = all.map(leaf => ({ top: natural(leaf.startDom.getBoundingClientRect().top), bottom: natural(leaf.bottomDom.getBoundingClientRect().bottom - 1) + 1 }));
    const leaves = all.map((leaf, index) => ({ leaf, index })).filter(({ leaf }) => !leaf.skip);
    const owners = new Map(leaves.map(({ leaf }, index) => [leaf.dom, index]));
    const textWidth = options.width - 2 * options.margin;
    const notes = [...view.dom.querySelectorAll<HTMLElement>('.footnote')].map((element, index) => {
      let owner: HTMLElement | null = element;
      while (owner && !owners.has(owner)) owner = owner.parentElement;
      const text = element.dataset.footnote ?? '';
      return { number: index + 1, text, element, height: noteHeight(text, textWidth), block: owner ? owners.get(owner)! : 0 };
    });
    const notesOf = new Map<number, typeof notes>();
    for (const note of notes) notesOf.set(note.block, [...notesOf.get(note.block) ?? [], note]);
    const lines = new Map<number, TextLine[]>();
    const middle = (element: HTMLElement) => { const rect = element.getBoundingClientRect(); return natural((rect.top + rect.bottom) / 2); };
    const lineOf = (block: number, element: HTMLElement) => { const found = lines.get(block), at = middle(element); return found ? Math.max(0, found.filter(line => line.top <= at).length - 1) : 0; };
    const blocks: Block[] = leaves.map(({ leaf, index }, block) => ({
      ...rects[index], force: leaf.force, keepNext: leaf.keepNext,
      notes: (notesOf.get(block) ?? []).reduce((sum, note) => sum + note.height, 0),
      lines: ['paragraph', 'codeBlock'].includes(leaf.node.type.name) ? () => {
        let found = lines.get(block);
        if (!found) {
          lines.set(block, found = readLines(leaf.dom, natural, scale));
          for (const note of notesOf.get(block) ?? []) if (found.length) found[lineOf(block, note.element)].notes += note.height;
        }
        return found;
      } : undefined,
    }));

    const textHeight = options.height - 2 * options.margin;
    const pages = paginate(blocks, textHeight, options.margin);
    const boxes: PageBox[] = [], breaks: Break[] = [];
    let top = options.margin, shift = 0;
    pages.forEach((page, index) => {
      if (index) {
        const { leaf, index: place } = leaves[page.block];
        // A row leaves room for its upper line, which would fall under the margin.
        const extra = round(top - page.start - shift + (leaf.kind === 'row' && !page.line ? 2 : 0));
        shift += extra;
        if (page.line) {
          const from = lineStart(view, lines.get(page.block)![page.line], natural);
          breaks.push({ from, to: from, kind: 'line', extra, gap: 0, size: extra, columns: 1 });
        } else if (leaf.kind === 'row') breaks.push({ from: leaf.start, to: leaf.start, kind: 'row', extra, gap: 0, size: extra, columns: leaf.columns });
        else {
          const known = leaf.startDom.dataset.pageGap;
          const gap = known === undefined ? round(rects[place].top - (place ? rects[place - 1].bottom : options.margin)) : Number(known);
          breaks.push({ from: leaf.start, to: leaf.start + leaf.startNode.nodeSize, kind: 'node', extra, gap, size: round(gap + extra), columns: 1 });
        }
      }
      const height = Math.max(textHeight, page.end - page.start + page.notes);
      boxes.push({ top: round(top), height: round(height), notes: [] });
      top += height + 2 * options.margin + options.gap;
    });
    for (const { number, text, block, element } of notes) {
      const line = lineOf(block, element);
      boxes[Math.max(0, pages.filter(page => page.block < block || (page.block === block && page.line <= line)).length - 1)].notes.push({ number, text });
    }

    if (hide) { paper.classList.remove('measuring'); for (const [element, position] of scrolled) element.scrollTop = position; }
    const same = old.length === breaks.length && breaks.every((item, index) => { const other = old[index]; return item.from === other.from && item.kind === other.kind && item.columns === other.columns && Math.abs(item.extra - other.extra) < 1; });
    let placed = same ? old : breaks;
    if (!same) this.apply(breaks);
    const edge = paper.getBoundingClientRect().top;
    // Margins and padding combine in ways only the browser knows, so the result is measured and adjusted once.
    let corrected = 0, adjusted = false;
    const elements = [...view.dom.querySelectorAll<HTMLElement>('[data-page-extra]')];
    if (elements.length === placed.length) placed = placed.map((item, index) => {
      if (item.kind !== 'node') return item;
      const error = (elements[index].getBoundingClientRect().top - edge) / scale - boxes[index + 1].top - corrected;
      if (Math.abs(error) <= 1) return item;
      corrected += error; adjusted = true;
      return { ...item, size: round(item.size - error) };
    });
    if (adjusted) this.apply(placed);
    // Text pushed to the next page takes the caret with it.
    if (this.follow && (!same || adjusted) && view.hasFocus()) view.dispatch(view.state.tr.scrollIntoView().setMeta('addToHistory', false));
    this.follow = false;
    this.report(boxes);
  }
}

const views = new WeakMap<EditorView, PageView>();
/** Starts showing pages, or a single continuous sheet without options. */
export function updatePages(editor: Editor, options: PageOptions | null, onLayout: (pages: PageBox[] | null) => void) {
  views.get(editor.view)?.configure(options, onLayout);
}

/** Shows separate pages without touching the document: the breaks are only decorations. */
export const Pages = Extension.create({
  name: 'pages',
  addProseMirrorPlugins() {
    return [new Plugin<State>({
      key,
      state: {
        init: () => none,
        apply: (tr, value) => {
          const breaks = tr.getMeta(key) as Break[] | undefined;
          if (breaks) return build(tr.doc, breaks);
          if (!tr.docChanged || !value.breaks.length) return value;
          const decorations = value.decorations.map(tr.mapping, tr.doc);
          return { decorations, breaks: decorations.find().map(item => ({ ...item.spec as Break, from: item.from, to: item.to })).sort((a, b) => a.from - b.from) };
        },
      },
      props: { decorations: state => key.getState(state)?.decorations, handleKeyDown: crossBreak },
      view: view => { const pages = new PageView(view); views.set(view, pages); return pages; },
    })];
  },
});
