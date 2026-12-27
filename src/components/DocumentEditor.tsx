import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { EditorContent, useEditor, useEditorState, type JSONContent } from '@tiptap/react';
import type { Node as DocumentNode } from '@tiptap/pm/model';
import { EditorState, NodeSelection } from '@tiptap/pm/state';
import 'katex/dist/katex.min.css';
import { Ribbon } from './Ribbon';
import { MathDialog, type MathTarget } from './MathDialog';
import { Dialog } from './Dialog';
import { FindBar } from './FindBar';
import { FootnoteDialog, type FootnoteTarget } from './FootnoteDialog';
import { LinkDialog } from './LinkDialog';
import { TemplateDialog } from './TemplateDialog';
import { createExtensions, removeRemoteImages } from '../editor/extensions';
import { defaultSettings, pageSize, parseDocument, safeFileName, serializeDocument, untitled, type DocumentSettings, type ScribeDocument } from '../lib/document';
import { loadDraft, saveDraft } from '../lib/draft';
import { imageTypes, prepareImage } from '../lib/images';
import { toLatexProject } from '../lib/latex';
import { createZip } from '../lib/zip';
import * as platform from '../lib/platform';

const PdfPreview = lazy(() => import('./PdfPreview'));
const emptyDocument: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };
type Failure = { title: string; message: string; details?: string; recovery?: string };
type Panel = 'math' | 'link' | 'footnote' | 'templates' | null;

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const nameToTitle = (name: string) => name.replace(/\.(scribetex|json)$/i, '') || untitled;
const pictures = (files?: FileList | null) => [...files ?? []].filter(file => imageTypes.includes(file.type));

export function DocumentEditor() {
  const [message, setMessage] = useState('Listo');
  const [title, setTitle] = useState(untitled);
  const [settings, setSettings] = useState<DocumentSettings>(defaultSettings);
  const [modified, setModified] = useState(false);
  const [ready, setReady] = useState(false);
  // Counts loaded documents, so the draft follows them even when nothing else changes.
  const [revision, setRevision] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [outline, setOutline] = useState(false);
  const [finding, setFinding] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [mathTarget, setMathTarget] = useState<MathTarget | undefined>();
  const [footnote, setFootnote] = useState<FootnoteTarget | undefined>();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [pdf, setPdf] = useState<{ data: Uint8Array<ArrayBuffer>; warnings: string[] } | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState<{ run: () => void } | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const loading = useRef(false);
  const saving = useRef(false);
  // The editor keeps its first callbacks, so they read the latest values from here.
  const latest = useRef({ title, settings, insertImages: (_files: File[], _position?: number) => {} });

  const editMath = (node: DocumentNode, pos: number) => {
    setMathTarget({ pos, type: node.type.name as MathTarget['type'], latex: node.attrs.latex, templateId: node.attrs.templateId, templateValues: node.attrs.templateValues });
    setPanel('math');
  };
  const newMath = () => { setMathTarget(undefined); setPanel('math'); };

  const editFootnote = (node: DocumentNode, pos: number) => { setFootnote({ pos, text: node.attrs.text }); setPanel('footnote'); };
  const newFootnote = () => { setFootnote(undefined); setPanel('footnote'); };

  const editor = useEditor({
    extensions: createExtensions(editMath, editFootnote),
    content: emptyDocument,
    onUpdate: () => { if (!loading.current) setModified(true); },
    editorProps: {
      attributes: { 'aria-label': 'Contenido del documento', spellcheck: 'true' },
      transformPastedHTML: html => {
        const { html: clean, removed } = removeRemoteImages(html);
        if (removed) setMessage('Las imágenes de páginas web no se pegan. Cópialas o insértalas una a una.');
        return clean;
      },
      handlePaste: (_view, event) => {
        const files = pictures(event.clipboardData?.files);
        // Office programs add a picture of the copied text; prefer the text itself.
        if (!files.length || event.clipboardData?.getData('text/plain')) return false;
        latest.current.insertImages(files);
        return true;
      },
      handleDrop: (view, event) => {
        if (!event.dataTransfer?.files.length) return false;
        event.preventDefault();
        const files = pictures(event.dataTransfer.files);
        if (files.length) latest.current.insertImages(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        else setMessage('Solo se pueden soltar imágenes. Para abrir un documento usa Archivo → Abrir.');
        return true;
      },
      handleKeyDown: (view, event) => {
        const { selection } = view.state;
        if (selection instanceof NodeSelection && ['inlineMath', 'blockMath'].includes(selection.node.type.name) && (event.key === 'Enter' || (event.altKey && event.key === '='))) { event.preventDefault(); editMath(selection.node, selection.from); return true; }
        if (selection instanceof NodeSelection && selection.node.type.name === 'footnote' && event.key === 'Enter') { event.preventDefault(); editFootnote(selection.node, selection.from); return true; }
        if (event.altKey && event.key === '=') { event.preventDefault(); newMath(); return true; }
        return false;
      },
    },
  });

  const state = useEditorState({ editor, selector: ({ editor: e }) => {
    const headings: { text: string; pos: number; level: number }[] = [];
    e?.state.doc.descendants((node, pos) => { if (node.type.name === 'heading') headings.push({ text: node.textContent, pos, level: node.attrs.level }); return !node.isTextblock; });
    return { words: e?.getText().trim().split(/\s+/).filter(Boolean).length ?? 0, headings };
  } });

  /** Starts a fresh editor state so Undo can never bring back the previous document. */
  const load = useCallback((document: ScribeDocument) => {
    if (!editor) return;
    const doc = editor.schema.nodeFromJSON(document.content);
    doc.check();
    loading.current = true;
    try {
      editor.view.updateState(EditorState.create({ doc, plugins: editor.state.plugins }));
      editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false));
    } finally { loading.current = false; }
    setTitle(document.title); setSettings(document.settings); setRevision(current => current + 1);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    let active = true;
    void loadDraft().then(draft => {
      if (!active || !draft) return;
      try {
        load(parseDocument(draft.document));
        setModified(draft.modified);
        setMessage('Se ha recuperado el borrador de la última sesión.');
      } catch (error) {
        setFailure({ title: 'No se pudo recuperar el borrador', message: 'Descarga una copia antes de seguir: el borrador se sustituirá cuando empieces a escribir.', details: errorText(error), recovery: draft.document });
      }
    }).finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [editor, load]);

  const serialize = useCallback(() => editor ? serializeDocument({ title, settings, content: editor.getJSON() }) : '', [editor, title, settings]);

  useEffect(() => {
    // Nothing is written until a document loads or changes, which protects an unreadable draft.
    if (!editor || !ready) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const write = () => {
      clearTimeout(timer); timer = undefined;
      saveDraft({ document: serialize(), modified }).catch(() => setMessage('No se pudo guardar el borrador. Guarda el documento en un archivo.'));
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(write, 700); };
    const flush = () => { if (timer !== undefined) write(); };
    if (modified || revision) schedule();
    editor.on('update', schedule);
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => { clearTimeout(timer); editor.off('update', schedule); document.removeEventListener('visibilitychange', flush); window.removeEventListener('pagehide', flush); };
  }, [editor, ready, serialize, modified, revision]);

  useEffect(() => { void platform.setModified(modified).catch(() => {}); }, [modified]);
  useEffect(() => { document.title = `${modified ? '• ' : ''}${title || untitled} — ScribeTex`; }, [title, modified]);

  const changeSettings = (change: Partial<DocumentSettings>) => { setSettings(current => ({ ...current, ...change })); setModified(true); };

  /** Tells whether the document is still exactly as it was when this was called. */
  function snapshot(): () => boolean {
    const doc = editor?.state.doc, before = latest.current;
    return () => !!doc && !!editor?.state.doc.eq(doc) && latest.current.title === before.title && latest.current.settings === before.settings;
  }
  /** Resolves to true only when everything in the editor, as it is now, is in a file. */
  async function save(saveAs = false): Promise<boolean> {
    if (!editor || saving.current) return false;
    saving.current = true;
    const unchanged = snapshot();
    try {
      const name = await platform.saveDocument(serialize(), safeFileName(title), saveAs);
      if (!name) return false;
      // Typing may continue while the native dialog is open.
      if (!unchanged()) { setMessage(`Guardado: ${name}. Hay cambios posteriores sin guardar.`); return false; }
      setModified(false);
      if (title === untitled || !title.trim()) setTitle(nameToTitle(name));
      setMessage(`Guardado: ${name}`);
      return true;
    } catch (error) { setFailure({ title: 'No se pudo guardar el documento', message: errorText(error) }); return false; }
    finally { saving.current = false; }
  }
  const guard = (run: () => void) => { if (modified) setPending({ run }); else run(); };
  const create = (template: ScribeDocument = { title: untitled, settings: defaultSettings, content: emptyDocument }) => guard(() => {
    load(template);
    setModified(false); void platform.closeDocument();
    setMessage('Documento nuevo.'); editor?.view.focus();
  });
  const open = () => guard(() => void (async () => {
    const fail = (error: unknown) => setFailure({ title: 'No se pudo abrir el documento', message: 'El documento actual no ha cambiado.', details: errorText(error) });
    try {
      const unchanged = snapshot();
      const file = await platform.openDocument();
      if (!file) return;
      const opened = parseDocument(file.contents);
      const apply = async () => {
        try {
          load({ ...opened, title: opened.title === untitled ? nameToTitle(file.name) : opened.title });
          setModified(false); setMessage(`Abierto: ${file.name}`);
          await platform.acceptOpenedDocument();
        } catch (error) { fail(error); }
      };
      // The document may have been edited while the file picker was open.
      if (unchanged()) await apply(); else setPending({ run: () => void apply() });
    } catch (error) { fail(error); }
  })());

  async function insertImages(files: File[], position?: number) {
    if (!editor) return;
    setMessage('Preparando la imagen…');
    try {
      const nodes: JSONContent[] = [];
      for (const file of files) nodes.push({ type: 'image', attrs: { ...await prepareImage(file, latest.current.settings), alt: file.name } });
      const at = position === undefined ? undefined : Math.min(position, editor.state.doc.content.size);
      const chain = editor.chain().focus();
      (at === undefined ? chain.insertContent(nodes) : chain.insertContentAt(at, nodes)).run();
      setMessage(files.length === 1 ? 'Imagen insertada.' : `${files.length} imágenes insertadas.`);
    } catch (error) { setMessage(errorText(error)); }
  }
  latest.current = { title, settings, insertImages: (files, position) => void insertImages(files, position) };

  async function exportTex() {
    if (!editor) return;
    try {
      const project = toLatexProject(editor.getJSON(), { ...settings, title });
      const source = new TextEncoder().encode(project.latex);
      const name = safeFileName(title);
      const saved = project.assets.length
        ? await platform.exportFile(createZip([{ name: `${name}.tex`, data: source }, ...project.assets.map(asset => ({ name: asset.name, data: platform.base64ToBytes(asset.data) }))]), name, 'zip')
        : await platform.exportFile(source, name, 'tex');
      if (saved) setMessage([`LaTeX exportado: ${saved}`, ...project.warnings].join(' · '));
    } catch (error) { setFailure({ title: 'No se pudo exportar a LaTeX', message: errorText(error) }); }
  }
  async function preview() {
    if (!editor || busy) return;
    if (!platform.isDesktop) { setMessage('La vista previa PDF necesita la aplicación de escritorio. Aquí puedes exportar el LaTeX.'); return; }
    setBusy(true); setProgress('Generando PDF…');
    try {
      const project = toLatexProject(editor.getJSON(), { ...settings, title });
      setPdf({ data: await platform.compilePdf(project, setProgress), warnings: project.warnings });
      setMessage('PDF generado.');
    } catch (error) {
      const [summary, ...details] = errorText(error).split('\n');
      if (summary === 'Conversión cancelada.') setMessage(summary);
      else setFailure({ title: 'No se pudo generar el PDF', message: summary, details: details.join('\n').trim() || undefined });
    } finally { setBusy(false); setProgress(''); }
  }
  async function savePdf() {
    if (!pdf) return;
    try { const name = await platform.exportFile(pdf.data, safeFileName(title), 'pdf'); if (name) setMessage(`PDF guardado: ${name}`); }
    catch (error) { setPdf(null); setFailure({ title: 'No se pudo guardar el PDF', message: errorText(error) }); }
  }

  const modal = !!(panel || pdf || failure || pending);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const actions: Record<string, () => void> = { s: () => void save(event.shiftKey), o: open, n: () => create(), p: () => void preview(), f: () => setFinding(true), h: () => setFinding(true), k: () => setPanel('link') };
      if (!actions[key] || (event.shiftKey && key !== 's')) return;
      event.preventDefault();
      if (!modal && ready) actions[key]();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const page = pageSize(settings);
  const paperStyle = { width: `${page.width}mm`, minHeight: `${page.height}mm`, padding: `${settings.margin}mm`, '--line-spacing': settings.lineSpacing } as CSSProperties;
  // Recovering the draft replaces the document, so nothing can be edited until it finishes.
  return <div className="word-app" inert={!ready}>
    <header className="titlebar"><span className="brand" aria-hidden="true">S</span><button aria-label="Guardar documento" title="Guardar (Ctrl+S)" onClick={() => void save()}>▣</button><span className="title-divider"/>
      <input aria-label="Nombre del documento" value={title} onChange={event => { setTitle(event.target.value); setModified(true); }}/><span className="save-state">{modified ? 'Sin guardar' : ''}</span><span className="app-name">ScribeTex</span>
      {busy && <button className="cancel-button" onClick={() => void platform.cancelPdf()}>Cancelar</button>}
      <button className="pdf-button" onClick={() => void preview()} disabled={busy}>{busy ? 'Generando…' : 'Vista previa PDF'}</button></header>
    {editor && <Ribbon editor={editor} settings={settings} onSettings={changeSettings} onImage={() => imageInput.current?.click()} onMath={newMath} onLink={() => setPanel('link')} onFind={() => setFinding(true)} onSave={() => void save()} onSaveAs={() => void save(true)} onOpen={open} onNew={() => create()} onTemplates={() => setPanel('templates')} onFootnote={newFootnote} onPdf={() => void preview()} onTex={() => void exportTex()} busy={busy} outline={outline} onOutline={() => setOutline(!outline)} zoom={zoom} onZoom={setZoom}/>}
    <input ref={imageInput} hidden multiple type="file" accept={imageTypes.join(',')} onChange={event => { const files = pictures(event.target.files); event.target.value = ''; if (files.length) void insertImages(files); }}/>
    {finding && editor && <FindBar editor={editor} onMessage={setMessage} onClose={() => { setFinding(false); editor.view.focus(); }}/>}
    <div className="workspace">
      {outline && <aside className="navigation"><h2>Navegación</h2><p>Títulos del documento</p>{state?.headings.length ? state.headings.map(h => <button key={h.pos} style={{ paddingLeft: h.level * 10 }} onClick={() => editor?.chain().focus().setTextSelection(h.pos + 1).scrollIntoView().run()}>{h.text || 'Sin título'}</button>) : <p>Aplica un estilo de título para verlo aquí.</p>}</aside>}
      <main className="document-canvas"><div className="page-stage" style={{ zoom: zoom / 100, width: `${page.width}mm` } as CSSProperties}>
        <div className="ruler" aria-hidden="true">{Array.from({ length: Math.floor(page.width / 10) + 1 }, (_, i) => <span key={i} style={{ left: `${i * 10}mm` }}>{i || ''}</span>)}</div>
        <div data-header={settings.header || undefined} data-footer={settings.footer || undefined} className={`paper ${settings.numberedHeadings ? 'numbered' : ''}`} style={paperStyle}>{settings.toc && <div className="toc-note">Índice · se genera al crear el PDF, en su propia página</div>}<EditorContent editor={editor}/></div>
      </div></main>
    </div>
    <footer className="statusbar"><span role="status" title={progress || message}>{progress || message}</span><span>{state?.words ?? 0} palabras</span><span className="status-spacer"/><button onClick={() => setOutline(!outline)} aria-pressed={outline}>☷ Navegación</button><label>Zoom <input aria-label="Zoom del documento" type="range" min="50" max="200" step="10" value={zoom} onChange={event => setZoom(Number(event.target.value))}/></label><span>{zoom}%</span></footer>
    {panel === 'math' && editor && <MathDialog editor={editor} target={mathTarget} onClose={() => { setPanel(null); editor.view.focus(); }}/>}
    {panel === 'footnote' && editor && <FootnoteDialog editor={editor} target={footnote} onClose={() => { setPanel(null); editor.view.focus(); }}/>}
    {panel === 'templates' && <TemplateDialog onClose={() => { setPanel(null); editor?.view.focus(); }} onChoose={template => { setPanel(null); create(template); }}/>}
    {panel === 'link' && editor && <LinkDialog editor={editor} onClose={() => { setPanel(null); editor.view.focus(); }}/>}
    {pdf && <Suspense fallback={<div className="modal-backdrop"><p>Cargando visor PDF…</p></div>}><PdfPreview data={pdf.data} warnings={pdf.warnings} onSave={() => void savePdf()} onClose={() => setPdf(null)}/></Suspense>}
    {pending && <Dialog label="Cambios sin guardar" onClose={() => setPending(null)}><header><h2>¿Guardar los cambios?</h2></header><div className="dialog-body"><p>«{title || untitled}» tiene cambios que no están guardados en un archivo.</p></div>
      <footer className="dialog-actions"><button onClick={() => { const { run } = pending; setPending(null); run(); }}>No guardar</button><span/><button onClick={() => setPending(null)}>Cancelar</button><button data-autofocus className="primary-button" onClick={() => { const { run } = pending; setPending(null); void save().then(saved => { if (saved) run(); }); }}>Guardar</button></footer></Dialog>}
    {failure && <Dialog label={failure.title} className="dialog failure-dialog" onClose={() => setFailure(null)}><header><h2>{failure.title}</h2></header><div className="dialog-body"><p>{failure.message}</p>{failure.details && <details><summary>Detalles técnicos</summary><pre tabIndex={0}>{failure.details}</pre></details>}</div>
      <footer className="dialog-actions">{failure.recovery && <button onClick={() => { platform.exportFile(new TextEncoder().encode(failure.recovery), 'borrador-recuperado', 'scribetex').catch(error => setMessage(errorText(error))); }}>Guardar copia del borrador</button>}<span/><button data-autofocus className="primary-button" onClick={() => setFailure(null)}>Entendido</button></footer></Dialog>}
  </div>;
}
