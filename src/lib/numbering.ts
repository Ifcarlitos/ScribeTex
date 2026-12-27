import type { Node } from '@tiptap/pm/model';
import type { DocumentSettings } from './document';
import { buildBibliography, type Bibliography } from './sources';
import { theoremKind, theoremKinds } from './theorems';

export type TargetKind = 'heading' | 'figure' | 'table' | 'equation' | 'theorem';
export const targetKinds: Record<TargetKind, string> = { heading: 'Título', figure: 'Figura', table: 'Tabla', equation: 'Ecuación', theorem: 'Teorema o bloque' };
/** `label` is the text of a reference to the element; `text` helps to recognize it in a list. */
export type Target = { pos: number; id: string | null; kind: TargetKind; label: string; text: string };
export type Numbering = { targets: Target[]; byId: Map<string, Target>; bibliography: Bibliography };

/** Counts exactly like the exported LaTeX, so references show their final number while writing. */
export function numberDocument(doc: Node, settings: DocumentSettings): Numbering {
  const targets: Target[] = [], cited: string[] = [];
  const section = [0, 0, 0], theorems: Record<string, number> = {};
  let figures = 0, tables = 0, equations = 0;
  const visit = (parent: Node, start: number, inTable: boolean) => parent.forEach((node, offset) => {
    const pos = start + offset, { attrs } = node;
    const add = (kind: TargetKind, label: string, text: string) => targets.push({ pos, id: attrs.refId ?? null, kind, label, text });
    const caption = String(attrs.caption ?? '').trim();
    switch (node.type.name) {
      case 'heading': {
        if (!node.childCount || inTable) break;
        const level = Number(attrs.level);
        let label = node.textContent.trim() || 'Título';
        if (settings.numberedHeadings && level <= 3) {
          section[level - 1]++; section.fill(0, level);
          label = section.slice(0, level).join('.');
        }
        add('heading', label, node.textContent);
        break;
      }
      case 'image': if (caption) add('figure', `Figura ${++figures}`, caption); break;
      case 'table': if (caption) add('table', `Tabla ${++tables}`, caption); break;
      case 'blockMath': if (attrs.numbered && !/\\tag/.test(attrs.latex)) add('equation', `(${++equations})`, attrs.latex); break;
      case 'theorem': {
        const kind = theoremKind(attrs.kind), { name, numbered } = theoremKinds[kind];
        if (numbered) { theorems[kind] = (theorems[kind] ?? 0) + 1; add('theorem', `${name} ${theorems[kind]}`, attrs.title || node.textContent.slice(0, 80)); }
        break;
      }
      case 'citation': cited.push(...attrs.sources); break;
    }
    if (node.childCount) visit(node, pos + 1, inTable || node.type.name === 'table');
  });
  visit(doc, 0, false);
  return { targets, byId: new Map(targets.flatMap(target => target.id ? [[target.id, target]] : [])), bibliography: buildBibliography(settings.sources, cited, settings.citationStyle) };
}
