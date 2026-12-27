import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import type { LatexProject } from './latex';

export const isDesktop = isTauri();
export type ExportKind = 'pdf' | 'tex' | 'zip' | 'scribetex';
const mime: Record<ExportKind, string> = { pdf: 'application/pdf', tex: 'application/x-tex', zip: 'application/zip', scribetex: 'application/json' };

function download(data: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(blob);
  });
}
export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

/** Each function resolves to the file name, or null when the user cancels. */
export async function saveDocument(contents: string, name: string, saveAs: boolean): Promise<string | null> {
  if (isDesktop) return invoke<string | null>('save_document', { contents, name, saveAs });
  download(contents, 'application/json', `${name}.scribetex`);
  return `${name}.scribetex`;
}
export async function exportFile(data: Uint8Array<ArrayBuffer>, name: string, kind: ExportKind): Promise<string | null> {
  if (isDesktop) {
    const encoded = (await readAsDataUrl(new Blob([data]))).split(',', 2)[1] ?? '';
    return invoke<string | null>('export_file', { name, kind, data: encoded });
  }
  download(data, mime[kind], `${name}.${kind}`);
  return `${name}.${kind}`;
}
export async function openDocument(): Promise<{ name: string; contents: string } | null> {
  if (isDesktop) return invoke('open_document');
  const file = await new Promise<File | null>(resolve => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.scribetex,application/json';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
  if (!file) return null;
  if (file.size > 40 * 1024 * 1024) throw Error('El documento supera 40 MB.');
  return { name: file.name, contents: await file.text() };
}
export async function acceptOpenedDocument() { if (isDesktop) await invoke('accept_opened_document'); }
export async function closeDocument() { if (isDesktop) await invoke('close_document'); }
export async function setModified(modified: boolean) { if (isDesktop) await invoke('set_modified', { modified }); }

export async function compilePdf(project: LatexProject, onProgress: (message: string) => void): Promise<Uint8Array<ArrayBuffer>> {
  const progress = new Channel<string>();
  progress.onmessage = onProgress;
  const { latex, assets } = project;
  return new Uint8Array(await invoke<ArrayBuffer>('compile_pdf', { latex, assets, progress }));
}
export async function cancelPdf() { await invoke('cancel_pdf'); }
