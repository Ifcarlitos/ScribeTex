import { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { Dialog } from './Dialog';

export type FootnoteTarget = { pos: number; text: string };

export function FootnoteDialog({ editor, target, onClose }: { editor: Editor; target?: FootnoteTarget; onClose: () => void }) {
  const [text, setText] = useState(target?.text ?? '');
  const [error, setError] = useState('');
  function save() {
    const value = text.replace(/\s+/g, ' ').trim();
    if (!value) { setError('Escribe el texto de la nota.'); return; }
    if (!target) {
      // Notes go after the selected word instead of replacing it.
      editor.chain().focus().insertContentAt(editor.state.selection.to, { type: 'footnote', attrs: { text: value } }).run();
    } else if (editor.state.doc.nodeAt(target.pos)?.type.name === 'footnote') {
      editor.chain().focus().command(({ tr }) => { tr.setNodeAttribute(target.pos, 'text', value); return true; }).run();
    }
    onClose();
  }
  return <Dialog label="Nota al pie" onClose={onClose}><form onSubmit={event => { event.preventDefault(); save(); }}>
    <header><h2>{target ? 'Editar nota al pie' : 'Insertar nota al pie'}</h2></header>
    <div className="dialog-body"><label>Texto de la nota<textarea data-autofocus maxLength={3000} value={text} onChange={event => { setText(event.target.value); setError(''); }} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); save(); } }}/></label>
      {error && <p role="alert" className="dialog-error">{error}</p>}</div>
    <footer className="dialog-actions">{target && <button type="button" onClick={() => { editor.chain().focus().deleteRange({ from: target.pos, to: target.pos + 1 }).run(); onClose(); }}>Eliminar nota</button>}<span/><button type="button" onClick={onClose}>Cancelar</button><button className="primary-button">Aceptar</button></footer>
  </form></Dialog>;
}
