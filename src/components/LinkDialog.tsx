import { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { safeLink } from '../lib/latex';
import { Dialog } from './Dialog';

export function LinkDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [current] = useState(() => String(editor.getAttributes('link').href ?? ''));
  const [href, setHref] = useState(current);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const needsText = editor.state.selection.empty && !current;
  function save() {
    const raw = href.trim();
    const value = safeLink(raw) ?? safeLink(/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(raw) ? `mailto:${raw}` : /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(raw) ? '' : `https://${raw}`);
    if (!raw || !value) { setError('Escribe una dirección web o de correo válida.'); return; }
    const chain = editor.chain().focus();
    if (needsText) chain.insertContent({ type: 'text', text: text.trim() || raw, marks: [{ type: 'link', attrs: { href: value } }] }).run();
    else chain.extendMarkRange('link').setLink({ href: value }).run();
    onClose();
  }
  return <Dialog label="Enlace" onClose={onClose}><form onSubmit={event => { event.preventDefault(); save(); }}>
    <header><h2>{current ? 'Editar enlace' : 'Insertar enlace'}</h2></header>
    <div className="dialog-body">
      <label>Dirección<input data-autofocus value={href} onChange={event => { setHref(event.target.value); setError(''); }} placeholder="https://ejemplo.com"/></label>
      {needsText && <label>Texto visible<input value={text} onChange={event => setText(event.target.value)} placeholder="Opcional"/></label>}
      {error && <p role="alert" className="dialog-error">{error}</p>}
    </div>
    <footer className="dialog-actions">{current && <button type="button" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose(); }}>Quitar enlace</button>}<span/><button type="button" onClick={onClose}>Cancelar</button><button className="primary-button">Aceptar</button></footer>
  </form></Dialog>;
}
