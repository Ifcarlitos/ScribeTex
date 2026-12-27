import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, RenderingCancelledException, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Dialog } from './Dialog';

GlobalWorkerOptions.workerSrc = workerUrl;
const zooms = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export default function PdfPreview({ data, warnings, onSave, onClose }: { data: Uint8Array; warnings: string[]; onSave: () => void; onClose: () => void }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const total = pdf?.numPages ?? 0;
  useEffect(() => {
    // PDF.js transfers the buffer to its worker, so it needs a copy of its own.
    const loading = getDocument({ data: data.slice(), isEvalSupported: false });
    let active = true;
    loading.promise.then(result => { if (active) setPdf(result); }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; void loading.destroy(); };
  }, [data]);
  useEffect(() => {
    if (!pdf || !canvas.current) return;
    let active = true;
    let render: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    const fail = (reason: unknown) => { if (active && !(reason instanceof RenderingCancelledException)) setError(String(reason)); };
    pdf.getPage(page).then(pdfPage => {
      const target = canvas.current;
      if (!active || !target) return;
      const density = Math.min(3, window.devicePixelRatio || 1);
      const viewport = pdfPage.getViewport({ scale: zoom * 96 / 72 * density });
      target.width = Math.floor(viewport.width); target.height = Math.floor(viewport.height);
      target.style.width = `${viewport.width / density}px`; target.style.height = `${viewport.height / density}px`;
      render = pdfPage.render({ canvasContext: target.getContext('2d')!, viewport });
      render.promise.catch(fail);
    }).catch(fail);
    return () => { active = false; render?.cancel(); };
  }, [pdf, page, zoom]);
  function go(next: number) { if (next >= 1 && next <= total) { setPage(next); pages.current?.scrollTo(0, 0); } }
  const step = (direction: 1 | -1) => { const next = zooms[zooms.indexOf(zoom) + direction]; if (next) setZoom(next); };
  return <Dialog label="Vista previa PDF" className="pdf-dialog" onClose={onClose}>
    <header><h2>Vista previa del documento</h2>
      <button disabled={page <= 1} onClick={() => go(page - 1)} aria-label="Página anterior">‹</button><span>{page} / {total || '…'}</span><button disabled={page >= total} onClick={() => go(page + 1)} aria-label="Página siguiente">›</button>
      <button disabled={zoom === zooms[0]} onClick={() => step(-1)} aria-label="Reducir">−</button><span>{Math.round(zoom * 100)}%</span><button disabled={zoom === zooms[zooms.length - 1]} onClick={() => step(1)} aria-label="Ampliar">+</button>
      <button className="primary-button" onClick={onSave}>Guardar PDF</button><button aria-label="Cerrar vista previa" onClick={onClose}>×</button></header>
    {warnings.length > 0 && <ul className="pdf-warnings" role="status">{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
    <div ref={pages} data-autofocus tabIndex={0} aria-label="Páginas" className="pdf-pages" onKeyDown={event => {
      if (event.key === 'PageDown' || event.key === 'ArrowRight') { event.preventDefault(); go(page + 1); }
      if (event.key === 'PageUp' || event.key === 'ArrowLeft') { event.preventDefault(); go(page - 1); }
    }}>{error ? <p role="alert">No se pudo mostrar el PDF: {error}. Puedes guardarlo con el botón superior.</p> : <canvas aria-label={`Página ${page} del PDF`} ref={canvas}/>}</div>
  </Dialog>;
}
