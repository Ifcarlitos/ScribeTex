import { useEffect, useRef, useState } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { clearSearch, moveSearch, replaceAll, replaceCurrent, search, searchState } from '../editor/search';

export function FindBar({ editor, onClose, onMessage }: { editor: Editor; onClose: () => void; onMessage: (message: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(() => { const { from, to } = editor.state.selection; return editor.state.doc.textBetween(from, to, ' ').slice(0, 100); });
  const [replacement, setReplacement] = useState('');
  const state = useEditorState({ editor, selector: ({ editor: e }) => { const { matches, current } = searchState(e); return { count: matches.length, current }; } });
  useEffect(() => { input.current?.select(); return () => { if (!editor.isDestroyed) clearSearch(editor); }; }, [editor]);
  useEffect(() => { search(editor, query); }, [editor, query]);
  // Buttons are disabled without results and would drop the focus, and Escape with it.
  useEffect(() => { if (!state.count && document.activeElement === document.body) input.current?.focus(); }, [state.count]);
  return <div className="find-bar" role="search" aria-label="Buscar y reemplazar" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}>
    <input ref={input} autoFocus aria-label="Buscar" placeholder="Buscar" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); moveSearch(editor, event.shiftKey ? -1 : 1); } }}/>
    <span className="find-count" role="status">{query ? state.count ? `${state.current + 1} de ${state.count}` : 'Sin resultados' : ''}</span>
    <button aria-label="Resultado anterior" disabled={!state.count} onClick={() => moveSearch(editor, -1)}>‹</button>
    <button aria-label="Resultado siguiente" disabled={!state.count} onClick={() => moveSearch(editor, 1)}>›</button>
    <input aria-label="Reemplazar con" placeholder="Reemplazar con" value={replacement} onChange={event => setReplacement(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); replaceCurrent(editor, replacement); } }}/>
    <button disabled={!state.count} onClick={() => replaceCurrent(editor, replacement)}>Reemplazar</button>
    <button disabled={!state.count} onClick={() => { const count = replaceAll(editor, replacement); onMessage(count === 1 ? '1 reemplazo.' : `${count} reemplazos.`); input.current?.focus(); }}>Reemplazar todo</button>
    <button aria-label="Cerrar búsqueda" onClick={onClose}>×</button>
  </div>;
}
