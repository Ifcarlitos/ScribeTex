/** Bibliographic sources. The same text is shown in the editor and written to the PDF. */
export const sourceTypes = { book: 'Libro', article: 'Artículo de revista', chapter: 'Capítulo de libro', web: 'Página web', thesis: 'Tesis o trabajo académico', other: 'Otro' } as const;
export type SourceType = keyof typeof sourceTypes;
export type CitationStyle = 'author-year' | 'numeric';
export type Source = {
  id: string; type: SourceType;
  /** "Apellidos, Nombre; Apellidos, Nombre". A name without a comma is an organization. */
  authors: string; year: string; title: string;
  /** Journal, book of a chapter, or website. */
  container: string; publisher: string; volume: string; issue: string; pages: string; url: string;
};
export type Segment = { text: string; italic?: boolean; url?: string };
export const maxSources = 500;
const textFields = ['authors', 'year', 'title', 'container', 'publisher', 'volume', 'issue', 'pages', 'url'] as const;

export const newId = () => `r${Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => (byte % 36).toString(36)).join('')}`;
export const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9]{1,40}$/.test(value);
export const emptySource = (): Source => ({ id: newId(), type: 'book', authors: '', year: '', title: '', container: '', publisher: '', volume: '', issue: '', pages: '', url: '' });

export function normalizeSources(value: unknown): Source[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, maxSources).flatMap(item => {
    if (!item || typeof item !== 'object' || !validId(item.id) || seen.has(item.id)) return [];
    seen.add(item.id);
    const source: Source = { ...emptySource(), id: item.id, type: Object.hasOwn(sourceTypes, item.type) ? item.type : 'other' };
    for (const key of textFields) if (typeof item[key] === 'string') source[key] = item[key].replace(/\s+/g, ' ').trim().slice(0, 1000);
    return [source];
  });
}

type Name = { last: string; first: string };
const names = (source: Source): Name[] => source.authors.split(';').map(name => name.trim()).filter(Boolean).map(name => {
  const comma = name.indexOf(',');
  return comma < 0 ? { last: name, first: '' } : { last: name.slice(0, comma).trim(), first: name.slice(comma + 1).trim() };
});
const initials = (first: string) => first.split(/\s+/).filter(Boolean).map(part => part.split('-').filter(Boolean).map(piece => `${Array.from(piece)[0].toUpperCase()}.`).join('-')).join(' ');
/** Spanish uses "e" instead of "y" before the sound "i". */
const and = (next: string) => /^h?[ií](?![aeou])/i.test(next) ? 'e' : 'y';
function joinNames(list: string[], comma: boolean): string {
  if (list.length < 2) return list[0] ?? '';
  const last = list[list.length - 1];
  return `${list.slice(0, -1).join(', ')}${comma ? ',' : ''} ${and(last)} ${last}`;
}
const shortTitle = (source: Source) => { const words = source.title.split(' '); return `«${words.slice(0, 5).join(' ')}${words.length > 5 ? '…' : ''}»`; };
const shortAuthors = (source: Source) => {
  const list = names(source).map(name => name.last);
  return !list.length ? shortTitle(source) : list.length > 2 ? `${list[0]} et al.` : joinNames(list, false);
};
const sortKey = (source: Source) => `${source.authors || source.title}\u0000${source.year || '9999'}\u0000${source.title}`;

export type Bibliography = {
  /** Cited sources in the order of the list. */
  entries: { source: Source; segments: Segment[] }[];
  cite: (ids: string[], locator?: string) => string;
};

/** `cited` holds the identifiers in the order they appear in the text. */
export function buildBibliography(sources: Source[], cited: string[], style: CitationStyle): Bibliography {
  const byId = new Map(sources.map(source => [source.id, source]));
  const used = [...new Set(cited)].flatMap(id => byId.get(id) ?? []);
  if (style === 'author-year') used.sort((a, b) => sortKey(a).localeCompare(sortKey(b), 'es', { sensitivity: 'base' }));
  const number = new Map(used.map((source, index) => [source.id, index + 1]));
  const groups = new Map<string, Source[]>();
  for (const source of used) { const key = `${shortAuthors(source)}\u0000${source.year}`; groups.set(key, [...groups.get(key) ?? [], source]); }
  const year = (source: Source) => {
    const group = groups.get(`${shortAuthors(source)}\u0000${source.year}`) ?? [];
    const suffix = group.length > 1 ? String.fromCharCode(97 + group.indexOf(source) % 26) : '';
    return source.year ? `${source.year}${suffix}` : `s.\u00a0f.${suffix ? `-${suffix}` : ''}`;
  };
  return {
    entries: used.map(source => ({ source, segments: style === 'numeric' ? [{ text: `[${number.get(source.id)}] ` }, ...numericReference(source)] : authorYearReference(source, year(source)) })),
    cite: (ids, locator = '') => {
      const extra = locator.trim() ? `, ${locator.trim()}` : '';
      const known = ids.flatMap(id => byId.get(id) ?? []);
      if (!known.length) return '[fuente eliminada]';
      if (style === 'numeric') return `[${known.map(source => number.get(source.id) ?? 0).sort((a, b) => a - b).map(value => value || '?').join(', ')}${extra}]`;
      return `(${known.map(source => `${shortAuthors(source)}, ${year(source)}`).join('; ')}${extra})`;
    },
  };
}

const sentence = (text: string) => !text || /[.!?…]$/.test(text) ? text : `${text}.`;
const range = (pages: string) => pages.replace(/(\d)\s*-+\s*(\d)/g, '$1–$2');
const link = (source: Source): Segment[] => source.url ? [{ text: ' ' }, { text: source.url, url: source.url }] : [];

function authorYearReference(source: Source, year: string): Segment[] {
  const authors = joinNames(names(source).map(name => name.first ? `${name.last}, ${initials(name.first)}` : name.last), true);
  const { container, volume, issue, publisher } = source, pages = range(source.pages);
  const result: Segment[] = authors ? [{ text: `${sentence(authors)} (${year}). ` }] : [];
  const title = authors ? sentence(source.title) : `${sentence(source.title)} (${year}).`;
  if (source.type === 'article' || (source.type === 'chapter' && container)) {
    result.push({ text: `${title}${source.type === 'chapter' ? ' En' : ''}` });
    if (container) result.push({ text: ' ' }, { text: container, italic: true });
    if (volume) result.push({ text: ', ' }, { text: volume, italic: true });
    if (issue) result.push({ text: volume ? `(${issue})` : `, (${issue})` });
    if (pages) result.push({ text: source.type === 'chapter' ? ` (pp. ${pages})` : `, ${pages}` });
    result.push({ text: '.' });
  } else {
    result.push({ text: title, italic: true });
    if (source.type === 'thesis') result.push({ text: ` [Trabajo académico].` });
    if (container) result.push({ text: ` ${sentence(container)}` });
  }
  if (publisher) result.push({ text: ` ${sentence(publisher)}` });
  return [...result, ...link(source)];
}

function numericReference(source: Source): Segment[] {
  const authors = joinNames(names(source).map(name => name.first ? `${initials(name.first)} ${name.last}` : name.last), false);
  const part = source.type === 'article' || source.type === 'chapter', pages = range(source.pages);
  const result: Segment[] = authors ? [{ text: `${authors}, ` }] : [];
  result.push(part ? { text: `«${source.title}»` } : { text: source.title, italic: true });
  if (source.container) result.push({ text: source.type === 'chapter' ? ', en ' : ', ' }, { text: source.container, italic: part });
  const rest = [source.volume && `vol. ${source.volume}`, source.issue && `n.º ${source.issue}`, source.publisher, pages && `${/\D/.test(pages) ? 'pp.' : 'p.'} ${pages}`, source.year].filter(Boolean);
  result.push({ text: `${rest.map(value => `, ${value}`).join('')}.` });
  return [...result, ...link(source)];
}

const accents: Record<string, string> = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', c: '\u0327', v: '\u030c', '=': '\u0304', '.': '\u0307', u: '\u0306', H: '\u030b', k: '\u0328', r: '\u030a' };
const letters: Record<string, string> = { i: 'i', j: 'j', ss: 'ß', o: 'ø', O: 'Ø', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł' };
function decodeTex(value: string): string {
  return value
    .replace(/\\(ss|ae|AE|oe|OE|aa|AA|[oOlLij])(?![A-Za-z])\s*(\{\})?/g, (_, name: string) => letters[name])
    .replace(/\\(?:(['`^"~=.])|([cvuHkr])(?=[\s{]))\s*(?:\{\s*(\p{L})\s*\}|(\p{L}))/gu, (_, symbol, name, braced, plain) => `${braced ?? plain}${accents[symbol ?? name]}`)
    .replace(/\\(?:emph|textit|textbf|url|textsc|mathrm)\s*(?=\{)/g, '')
    .replace(/\\([&%$#_{}])/g, (_, char: string) => char === '{' || char === '}' ? '' : char)
    .replace(/---?/g, '–').replace(/(?<!\\)~/g, ' ').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim().normalize('NFC');
}
/** Splits on a word outside braces, so "{Barnes and Noble}" stays whole. */
function splitAuthors(value: string): string[] {
  const parts: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '{') depth++; else if (value[i] === '}') depth--;
    const match = !depth && /^\s+and\s+/i.exec(value.slice(i, i + 40));
    if (match) { parts.push(value.slice(start, i)); i += match[0].length - 1; start = i + 1; }
  }
  return [...parts, value.slice(start)].map(name => name.trim()).filter(name => name && name.toLowerCase() !== 'others');
}
function authorName(raw: string): string {
  if (/^\{.*\}$/.test(raw)) return decodeTex(raw).replace(/[;,]/g, ' ');
  const name = decodeTex(raw).replace(/;/g, ' ');
  if (name.includes(',')) return name;
  const words = name.split(' ');
  // Lowercase particles belong to the surname: "Ludwig van Beethoven".
  let index = words.findIndex((word, i) => i > 0 && i < words.length - 1 && /^\p{Ll}/u.test(word));
  if (index < 0) index = words.length - 1;
  return index > 0 ? `${words.slice(index).join(' ')}, ${words.slice(0, index).join(' ')}` : name;
}

/** Reads the format exported by Google Scholar, Zotero, Mendeley and most journals. */
export function parseBibtex(input: string): Source[] {
  const result: Source[] = [];
  const header = /@([A-Za-z]+)\s*\{\s*([^,\s{}]*)\s*,/g;
  for (let entry = header.exec(input); entry && result.length < maxSources; entry = header.exec(input)) {
    const fields: Record<string, string> = {};
    let position = header.lastIndex;
    while (position < input.length) {
      const name = /^[\s,]*([A-Za-z][\w-]*)\s*=\s*/.exec(input.slice(position, position + 300));
      if (!name) break;
      position += name[0].length;
      let value = '';
      do {
        const open = input[position], start = position;
        if (open === '{' || open === '"') {
          let depth = 0;
          for (; position < input.length; position++) {
            const char = input[position];
            if (char === '\\') { position++; continue; }
            if (char === '{') depth++;
            else if (char === '}') { depth--; if (open === '{' && !depth) break; }
            else if (char === '"' && open === '"' && !depth && position > start) break;
          }
          value += input.slice(start + 1, position++);
        } else {
          const plain = /^[^\s,}#]*/.exec(input.slice(position, position + 200))![0];
          value += plain; position += plain.length;
        }
        const join = /^\s*#\s*/.exec(input.slice(position, position + 50));
        if (!join) break;
        position += join[0].length;
      } while (position < input.length);
      fields[name[1].toLowerCase()] ??= value;
    }
    header.lastIndex = position;
    const type = entry[1].toLowerCase();
    if (['comment', 'string', 'preamble'].includes(type)) continue;
    const field = (...keys: string[]) => decodeTex(keys.map(key => fields[key]).find(Boolean) ?? '');
    const title = field('title');
    if (!title) continue;
    const doi = (fields.doi ?? '').replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:)/i, '').replace(/\\([_%&#])/g, '$1').trim();
    const kind: SourceType = type === 'article' ? 'article' : ['inproceedings', 'conference', 'incollection', 'inbook'].includes(type) ? 'chapter' : /thesis/.test(type) ? 'thesis' : ['book', 'booklet', 'proceedings', 'manual', 'techreport'].includes(type) ? 'book' : ['online', 'www', 'electronic'].includes(type) || (type === 'misc' && fields.url) ? 'web' : 'other';
    result.push({
      ...emptySource(), type: kind, title, authors: splitAuthors(fields.author ?? fields.editor ?? '').map(authorName).join('; '),
      year: field('year') || (/\d{4}/.exec(fields.date ?? '')?.[0] ?? ''), container: field('journal', 'journaltitle', 'booktitle'),
      publisher: field('publisher', 'school', 'institution', 'organization'), volume: field('volume'), issue: field('number', 'issue'), pages: field('pages'),
      url: doi ? `https://doi.org/${doi}` : (fields.url ?? '').replace(/^\{|\}$/g, '').replace(/\\([_%&#~])/g, '$1').trim(),
    });
  }
  return normalizeSources(result);
}
