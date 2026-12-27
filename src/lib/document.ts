import type { JSONContent } from '@tiptap/react';

export const margins = [15, 20, 25, 30] as const;
export const lineSpacings = [1, 1.15, 1.5, 2] as const;
export const papers = {
  a4: { label: 'A4', width: 210, height: 297, option: 'a4paper' },
  letter: { label: 'Carta', width: 215.9, height: 279.4, option: 'letterpaper' },
} as const;

export type DocumentSettings = {
  margin: number;
  paper: keyof typeof papers;
  landscape: boolean;
  lineSpacing: number;
  pageNumbers: boolean;
  numberedHeadings: boolean;
  toc: boolean;
  header: string;
  footer: string;
};
/** Longer lines would not fit in the margin of an A4 page. */
export const maxRunningText = 80;

export const defaultSettings: DocumentSettings = {
  margin: 25, paper: 'a4', landscape: false, lineSpacing: 1, pageNumbers: true, numberedHeadings: false, toc: false, header: '', footer: '',
};

export const untitled = 'Documento sin título';
export type ScribeDocument = { title: string; settings: DocumentSettings; content: JSONContent };

/** Files are untrusted input: keep only known values and fall back to the defaults. */
export function normalizeSettings(value: unknown): DocumentSettings {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const flag = (key: 'landscape' | 'pageNumbers' | 'numberedHeadings' | 'toc') => typeof raw[key] === 'boolean' ? raw[key] as boolean : defaultSettings[key];
  const line = (key: 'header' | 'footer') => typeof raw[key] === 'string' ? (raw[key] as string).replace(/\s+/g, ' ').slice(0, maxRunningText) : '';
  return {
    margin: (margins as readonly unknown[]).includes(raw.margin) ? raw.margin as number : defaultSettings.margin,
    paper: raw.paper === 'letter' ? 'letter' : 'a4',
    landscape: flag('landscape'),
    lineSpacing: (lineSpacings as readonly unknown[]).includes(raw.lineSpacing) ? raw.lineSpacing as number : defaultSettings.lineSpacing,
    pageNumbers: flag('pageNumbers'),
    numberedHeadings: flag('numberedHeadings'),
    toc: flag('toc'),
    header: line('header'),
    footer: line('footer'),
  };
}

export function pageSize(settings: DocumentSettings): { width: number; height: number } {
  const { width, height } = papers[settings.paper];
  return settings.landscape ? { width: height, height: width } : { width, height };
}

/** `margin` stays at the top level so files remain readable by ScribeTex 0.1 and 0.2. */
export function serializeDocument({ title, settings, content }: ScribeDocument): string {
  return JSON.stringify({ version: 1, title, margin: settings.margin, settings, content });
}

export function parseDocument(text: string): ScribeDocument {
  let data: Record<string, unknown>;
  try { data = JSON.parse(text); } catch { throw Error('El archivo no es un documento de ScribeTex válido.'); }
  const content = data?.content as JSONContent | undefined;
  if (data?.version !== 1 || content?.type !== 'doc') throw Error('Formato de documento no reconocido.');
  const settings = data.settings && typeof data.settings === 'object' ? data.settings : {};
  return {
    title: typeof data.title === 'string' && data.title.trim() ? data.title : untitled,
    settings: normalizeSettings({ margin: data.margin, ...settings }),
    content,
  };
}

export function safeFileName(title: string): string {
  return title.replace(/[^\p{L}\p{N} _-]/gu, '_').trim().slice(0, 100) || 'documento';
}
