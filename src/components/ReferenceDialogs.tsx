import { useState } from 'react';
import type { Editor } from '@tiptap/react';
import type { DocumentSettings } from '../lib/document';
import { getNumbering, insertReference } from '../editor/references';
import { targetKinds, type TargetKind } from '../lib/numbering';
import { buildBibliography, emptySource, maxSources, parseBibtex, sourceTypes, type Source, type SourceType } from '../lib/sources';
import { safeLink } from '../lib/latex';
import { Dialog } from './Dialog';

type Close = { onClose: () => void };
type Settings = { settings: DocumentSettings; onSettings: (change: Partial<DocumentSettings>) => void };
const describe = (source: Source) => buildBibliography([source], [source.id], 'author-year').entries[0].segments.map(segment => segment.text).join('');
const matches = (text: string, query: string) => { const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return plain(text).includes(plain(query.trim())); };

export function CrossRefDialog({ editor, onClose }: { editor: Editor } & Close) {
  const [targets] = useState(() => getNumbering(editor).targets);
  const kinds = (Object.keys(targetKinds) as TargetKind[]).filter(kind => targets.some(target => target.kind === kind));
  const [kind, setKind] = useState<TargetKind | undefined>(kinds[0]);
  return <Dialog label="Referencia cruzada" className="dialog wide-dialog" onClose={onClose}>
    <header><h2>Insertar referencia cruzada</h2></header>
    <div className="dialog-body">{kind ? <>
      <label>Tipo de elemento<select data-autofocus value={kind} onChange={event => setKind(event.target.value as TargetKind)}>{kinds.map(value => <option key={value} value={value}>{targetKinds[value]}</option>)}</select></label>
      <div className="choice-list">{targets.filter(target => target.kind === kind).map(target => <button key={target.pos} onClick={() => { insertReference(editor, target); onClose(); }}><strong>{target.label}</strong> {target.text !== target.label && target.text}</button>)}</div>
      <p>El número se actualiza solo si mueves o añades elementos.</p></> : <p data-autofocus tabIndex={-1}>Todavía no hay nada a lo que referirse. Añade un título, un pie a una imagen o una tabla, numera una ecuación o inserta un teorema.</p>}</div>
    <footer className="dialog-actions"><span/><button onClick={onClose}>Cancelar</button></footer>
  </Dialog>;
}

const fieldLabels: Record<Exclude<keyof Source, 'id' | 'type'>, string> = { authors: 'Autores', year: 'Año', title: 'Título', container: 'Revista, libro o sitio web', publisher: 'Editorial o institución', volume: 'Volumen', issue: 'Número', pages: 'Páginas', url: 'Enlace o DOI' };
const fieldsByType: Record<SourceType, (keyof typeof fieldLabels)[]> = {
  book: ['authors', 'year', 'title', 'publisher', 'url'], article: ['authors', 'year', 'title', 'container', 'volume', 'issue', 'pages', 'url'],
  chapter: ['authors', 'year', 'title', 'container', 'pages', 'publisher', 'url'], web: ['authors', 'year', 'title', 'container', 'url'],
  thesis: ['authors', 'year', 'title', 'publisher', 'url'], other: ['authors', 'year', 'title', 'container', 'publisher', 'pages', 'url'],
};

function SourceForm({ source, onSave, onCancel }: { source: Source; onSave: (source: Source) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(source);
  const [error, setError] = useState('');
  function save() {
    if (!draft.title.trim()) { setError('Escribe el título de la fuente.'); return; }
    const raw = draft.url.trim(), url = !raw ? '' : /^(doi:\s*)?10\.\d+\//i.test(raw) ? `https://doi.org/${raw.replace(/^doi:\s*/i, '')}` : /^[a-z]+:/i.test(raw) ? raw : `https://${raw}`;
    if (url && !safeLink(url)) { setError('El enlace no es una dirección web válida.'); return; }
    onSave({ ...draft, url });
  }
  return <form onSubmit={event => { event.preventDefault(); save(); }}>
    <div className="dialog-body source-form"><label>Tipo<select value={draft.type} onChange={event => setDraft({ ...draft, type: event.target.value as SourceType })}>{Object.entries(sourceTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      {fieldsByType[draft.type].map(key => <label key={key} className={['authors', 'title', 'url', 'container'].includes(key) ? 'full' : ''}>{fieldLabels[key]}<input autoFocus={key === 'authors'} value={draft[key]} maxLength={1000} placeholder={key === 'authors' ? 'García Pérez, Ana; López, Luis' : ''} onChange={event => { setDraft({ ...draft, [key]: event.target.value }); setError(''); }}/></label>)}
      {error && <p role="alert" className="dialog-error">{error}</p>}</div>
    <footer className="dialog-actions"><span/><button type="button" onClick={onCancel}>Volver</button><button className="primary-button">Guardar fuente</button></footer>
  </form>;
}

/** Chooses the sources of a citation, or only manages the list when `target` is null. */
export function SourcesDialog({ editor, target, manage, settings, onSettings, onClose }: { editor: Editor; target?: { pos: number; sources: string[]; locator: string }; manage: boolean } & Settings & Close) {
  const { sources } = settings;
  const [view, setView] = useState<'list' | 'bibtex' | Source>('list');
  const [selected, setSelected] = useState<string[]>(target?.sources ?? []);
  const [locator, setLocator] = useState(target?.locator ?? '');
  const [query, setQuery] = useState('');
  const [bibtex, setBibtex] = useState('');
  const [message, setMessage] = useState('');
  const title = typeof view === 'object' ? 'Datos de la fuente' : view === 'bibtex' ? 'Importar BibTeX' : manage ? 'Fuentes del documento' : target ? 'Editar cita' : 'Insertar cita';

  function store(source: Source) {
    const exists = sources.some(item => item.id === source.id);
    if (!exists && sources.length >= maxSources) { setMessage(`El límite es de ${maxSources} fuentes.`); setView('list'); return; }
    onSettings({ sources: exists ? sources.map(item => item.id === source.id ? source : item) : [...sources, source] });
    if (!exists && !manage) setSelected([...selected, source.id]);
    setView('list');
  }
  function importBibtex(text: string) {
    const known = new Set(sources.map(source => `${source.title}\u0000${source.year}`.toLowerCase()));
    const found = parseBibtex(text), added = found.filter(source => !known.has(`${source.title}\u0000${source.year}`.toLowerCase())).slice(0, maxSources - sources.length);
    if (!found.length) { setMessage('No se ha encontrado ninguna fuente. Pega entradas que empiecen por @article{…}, @book{…}, etc.'); return; }
    if (added.length) onSettings({ sources: [...sources, ...added] });
    setMessage(`${added.length} ${added.length === 1 ? 'fuente importada' : 'fuentes importadas'}${found.length > added.length ? `; ${found.length - added.length} ya estaban o no caben` : ''}.`);
    setBibtex(''); setView('list');
  }
  function insert() {
    if (!selected.length) { setMessage('Elige al menos una fuente.'); return; }
    const attrs = { sources: selected, locator: locator.trim() };
    if (!target) editor.chain().focus().insertContentAt(editor.state.selection.to, { type: 'citation', attrs }).run();
    else if (editor.state.doc.nodeAt(target.pos)?.type.name === 'citation') editor.chain().focus().setNodeSelection(target.pos).updateAttributes('citation', attrs).run();
    onClose();
  }

  return <Dialog label={title} className="dialog wide-dialog" onClose={onClose}>
    <header><h2>{title}</h2></header>
    {typeof view === 'object' ? <SourceForm key={view.id} source={view} onSave={store} onCancel={() => setView('list')}/> : view === 'bibtex' ? <>
      <div className="dialog-body"><p>Google Académico, Zotero, Mendeley y casi todas las revistas ofrecen este formato al citar o exportar.</p>
        <label>Entradas BibTeX<textarea autoFocus rows={8} spellCheck={false} value={bibtex} onChange={event => { setBibtex(event.target.value); setMessage(''); }}/></label>
        <label>O elige un archivo .bib<input type="file" accept=".bib,.txt" onChange={event => { const file = event.target.files?.[0]; if (file) void file.text().then(importBibtex, () => setMessage('No se pudo leer el archivo.')); }}/></label>
        {message && <p role="status">{message}</p>}</div>
      <footer className="dialog-actions"><span/><button onClick={() => setView('list')}>Volver</button><button className="primary-button" onClick={() => importBibtex(bibtex)}>Importar</button></footer></> : <>
      <div className="dialog-body">
        <div className="source-tools"><input data-autofocus aria-label="Filtrar fuentes" placeholder="Filtrar por autor o título" value={query} onChange={event => setQuery(event.target.value)}/><button onClick={() => setView(emptySource())}>Nueva fuente</button><button onClick={() => { setMessage(''); setView('bibtex'); }}>Importar BibTeX</button></div>
        <div className="choice-list">{!sources.length && <p>Todavía no hay fuentes. Añade la primera a mano o importa BibTeX.</p>}
          {sources.filter(source => matches(`${source.authors} ${source.title} ${source.year}`, query)).map(source => <div key={source.id} className="source-row">
            {manage ? <span>{describe(source)}</span> : <label><input type="checkbox" checked={selected.includes(source.id)} onChange={event => { setMessage(''); setSelected(event.target.checked ? [...selected, source.id] : selected.filter(id => id !== source.id)); }}/><span>{describe(source)}</span></label>}
            <button aria-label={`Editar ${source.title}`} title="Editar" onClick={() => setView(source)}>✎</button>
            {manage && <button aria-label={`Eliminar ${source.title}`} title="Eliminar" onClick={() => onSettings({ sources: sources.filter(item => item.id !== source.id) })}>×</button>}</div>)}</div>
        {!manage && <label>Página o detalle<input value={locator} maxLength={100} placeholder="p. 15 (opcional)" onChange={event => setLocator(event.target.value)}/></label>}
        {message && <p role="status">{message}</p>}
      </div>
      <footer className="dialog-actions">{target && !manage && <button onClick={() => { editor.chain().focus().deleteRange({ from: target.pos, to: target.pos + 1 }).run(); onClose(); }}>Eliminar cita</button>}<span/>{manage ? <button className="primary-button" onClick={onClose}>Cerrar</button> : <><button onClick={onClose}>Cancelar</button><button className="primary-button" onClick={insert}>{target ? 'Guardar cita' : 'Insertar cita'}</button></>}</footer></>}
  </Dialog>;
}

export function CoverDialog({ settings, onSettings, onClose }: Settings & Close) {
  const [draft, setDraft] = useState({ subtitle: settings.subtitle, author: settings.author, institution: settings.institution, coverDate: settings.coverDate || (settings.cover ? '' : new Date().toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })) });
  const labels = { subtitle: 'Subtítulo', author: 'Autor o autores', institution: 'Centro o empresa', coverDate: 'Fecha' } as const;
  return <Dialog label="Portada" onClose={onClose}><form onSubmit={event => { event.preventDefault(); onSettings({ ...draft, cover: true }); onClose(); }}>
    <header><h2>Portada</h2></header>
    <div className="dialog-body"><p>El título es el nombre del documento. La portada ocupa su propia página en el PDF.</p>
      {(Object.keys(labels) as (keyof typeof labels)[]).map((key, index) => <label key={key}>{labels[key]}<input data-autofocus={index === 0 || undefined} maxLength={200} value={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.value })}/></label>)}</div>
    <footer className="dialog-actions">{settings.cover && <button type="button" onClick={() => { onSettings({ cover: false }); onClose(); }}>Quitar portada</button>}<span/><button type="button" onClick={onClose}>Cancelar</button><button className="primary-button">Aceptar</button></footer>
  </form></Dialog>;
}
