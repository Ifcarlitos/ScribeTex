import type { CSSProperties } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { pageAt, type PageBox } from '../editor/pages';
import { getNumbering } from '../editor/references';
import { pageSize, type DocumentSettings } from '../lib/document';
import type { Target } from '../lib/numbering';

const Header = ({ settings }: { settings: DocumentSettings }) => settings.header ? <span className="page-header">{settings.header}</span> : null;
const Footer = ({ settings, number }: { settings: DocumentSettings; number: number }) => <span className={`page-footer ${settings.footer && settings.pageNumbers ? 'split' : ''}`}>{settings.footer && <span>{settings.footer}</span>}{settings.pageNumbers && <span className="page-number">{number}</span>}</span>;

/** Covers the space between two pages with their margins, footnotes and running text. */
export function Sheets({ pages, settings, firstPage }: { pages: PageBox[]; settings: DocumentSettings; firstPage: number }) {
  const margin = `${settings.margin}mm`;
  return <div className="sheets" aria-hidden="true" style={{ '--margin': margin } as CSSProperties}>{pages.map((page, index) => <div key={index}>
    <div className="page-edge" style={{ top: `calc(${page.top}px - ${margin})` }}><Header settings={settings}/></div>
    <div className="page-edge" style={{ top: page.top + page.height }}>
      {page.notes.length > 0 && <div className="page-notes">{page.notes.map(note => <p key={note.number}><sup>{note.number}</sup> {note.text}</p>)}</div>}
      <Footer settings={settings} number={firstPage + index}/>
    </div>
    {index < pages.length - 1 && <div className="page-gap" style={{ top: `calc(${page.top + page.height}px + ${margin})` }}/>}
  </div>)}</div>;
}

type Row = { text: string; label: string; level: number; pos: number };
function lists(editor: Editor, settings: DocumentSettings): { title: string; rows: Row[] }[] {
  if (!settings.toc && !settings.listOfFigures && !settings.listOfTables) return [];
  const { targets } = getNumbering(editor);
  const pick = (kind: Target['kind']) => targets.filter(target => target.kind === kind);
  const caption = (target: Target) => ({ text: target.text, label: target.label.replace(/^\D+/, ''), level: 1, pos: target.pos });
  return [
    settings.toc && { title: 'Índice', rows: pick('heading').map(target => ({ text: target.text, label: settings.numberedHeadings && target.label !== target.text.trim() ? target.label : '', level: Number(editor.state.doc.nodeAt(target.pos)?.attrs.level) || 1, pos: target.pos })).filter(row => row.level <= 3) },
    settings.listOfFigures && { title: 'Índice de figuras', rows: pick('figure').map(caption) },
    settings.listOfTables && { title: 'Índice de tablas', rows: pick('table').map(caption) },
  ].filter(list => !!list);
}
/** Pages that the indexes take in the PDF, estimated from their number of lines. */
export function listPages(editor: Editor, settings: DocumentSettings): number {
  const shown = lists(editor, settings);
  if (!shown.length) return 0;
  const height = (pageSize(settings).height - 2 * settings.margin) * 96 / 25.4;
  const used = shown.reduce((sum, { title, rows }) => sum + 64 + rows.reduce((total, row) => total + (title === 'Índice' && row.level === 1 ? 36 : 29) * settings.lineSpacing, 0), 0);
  return Math.max(1, Math.ceil(used / height));
}

/** The cover and the indexes, which LaTeX places before the text. */
export function FrontSheets({ editor, settings, title, firstPage, onCover }: { editor: Editor; settings: DocumentSettings; title: string; firstPage: number; onCover: () => void }) {
  const shown = useEditorState({ editor, selector: ({ editor: e }) => lists(e, settings).map(list => ({ ...list, rows: list.rows.map(row => ({ ...row, page: pageAt(e.state, row.pos) })) })) });
  const { width, height } = pageSize(settings);
  const style = { width: `${width}mm`, minHeight: `${height}mm`, padding: `${settings.margin}mm`, '--margin': `${settings.margin}mm`, '--text-height': `${height - 2 * settings.margin}mm`, '--line-spacing': settings.lineSpacing } as CSSProperties;
  return <>
    {settings.cover && <button className="paper front-sheet cover-sheet" style={style} title="Editar la portada" onClick={onCover}>
      <strong>{title}</strong>{settings.subtitle && <span className="cover-subtitle">{settings.subtitle}</span>}<span className="cover-space"/>
      {settings.author && <span className="cover-author">{settings.author}</span>}{settings.institution && <span>{settings.institution}</span>}{settings.coverDate && <span>{settings.coverDate}</span>}</button>}
    {shown.length > 0 && <div className="paper front-sheet list-sheet" style={style}><Header settings={settings}/>
      {shown.map(list => <section key={list.title}><h2>{list.title}</h2>{list.rows.map(row => <button key={row.pos} className={`list-row level-${list.title === 'Índice' ? row.level : 0}`} onClick={() => editor.chain().focus().setTextSelection(row.pos + 1).scrollIntoView().run()}><span>{row.label && `${row.label}\u2002`}{row.text}</span><i/><span>{firstPage - 1 + row.page}</span></button>)}</section>)}
      <Footer settings={settings} number={1}/></div>}
  </>;
}
