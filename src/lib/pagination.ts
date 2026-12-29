/** Distances are in CSS pixels, as if the text were one continuous sheet. */
export type Line = { top: number; bottom: number; notes: number };
export type Block = {
  top: number; bottom: number;
  /** Height of the footnotes called from the block. */
  notes: number;
  /** A heading, which never stays alone at the end of a page. */
  keepNext?: boolean;
  /** The block follows a manual page break. */
  force?: boolean;
  /** Only for text, which can continue on the next page. */
  lines?: () => Line[];
};
/** `block` and `line` are the first ones on the page; `notes` includes the rule above the footnotes. */
export type Page = { block: number; line: number; start: number; end: number; notes: number };

export const noteRule = 14;
const minLines = 2;

/** Chooses where pages end with the rules LaTeX prefers: no lonely lines or headings, and footnotes on the page of their call. */
export function paginate(blocks: Block[], height: number, origin: number): Page[] {
  const pages: Page[] = [];
  let page: Page = { block: 0, line: 0, start: origin, end: origin, notes: 0 };
  const total = (notes: number) => notes ? notes + noteRule : 0;
  const fits = (bottom: number, notes: number) => bottom - page.start + total(page.notes + notes) <= height + 1;
  const open = (block: number, line: number, start: number) => { pages.push(page); page = { block, line, start, end: start, notes: 0 }; };

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.force && page.block < i) open(i, 0, block.top);
    if (fits(block.bottom, block.notes)) { page.end = block.bottom; page.notes += block.notes; continue; }
    const lines = block.lines?.() ?? [];
    for (let from = 0; ;) {
      const first = page.block === i;
      let next = from, notes = 0;
      while (next < lines.length && fits(lines[next].bottom, notes + lines[next].notes)) notes += lines[next++].notes;
      if (lines.length && next === lines.length) { page.end = block.bottom; page.notes += notes; break; }
      // At least two lines stay on each side, unless a page has room for nothing else.
      const balanced = Math.min(next, lines.length - minLines);
      const cut = balanced - from >= minLines ? balanced : first && next > from ? next : 0;
      if (cut) {
        page.end = lines[cut - 1].bottom;
        for (const line of lines.slice(from, cut)) page.notes += line.notes;
        open(i, cut, lines[cut].top); from = cut;
        continue;
      }
      if (first) {
        // Taller than a page: it is shown whole.
        page.end = block.bottom; page.notes += lines.length ? lines.slice(from).reduce((sum, line) => sum + line.notes, 0) : block.notes;
        break;
      }
      let start = i;
      while (start - 1 > page.block && blocks[start - 1].keepNext) start--;
      // A page with nothing but headings is as full as it can be.
      if (start - 1 === page.block && blocks[page.block].keepNext) start = i;
      for (const moved of blocks.slice(start, i)) page.notes -= moved.notes;
      page.end = blocks[start - 1].bottom;
      open(start, 0, blocks[start].top);
      i = start - 1;
      break;
    }
  }
  pages.push(page);
  return pages.map(item => ({ ...item, notes: total(item.notes) }));
}
