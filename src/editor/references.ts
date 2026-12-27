import { Extension, mergeAttributes, Node, type Editor } from '@tiptap/react';
import type { Node as DocumentNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { defaultSettings, type DocumentSettings } from '../lib/document';
import { numberDocument, type Numbering, type Target } from '../lib/numbering';
import { newId, validId } from '../lib/sources';
import { theoremKind, theoremKinds, type TheoremKind } from '../lib/theorems';

type State = { settings: DocumentSettings; numbering: Numbering; decorations: DecorationSet };
const key = new PluginKey<State>('numbering');
const labelled = ['heading', 'image', 'table', 'blockMath', 'theorem'];

function build(doc: DocumentNode, settings: DocumentSettings): State {
  const numbering = numberDocument(doc, settings), decorations: Decoration[] = [];
  const byPosition = new Map(numbering.targets.map(target => [target.pos, target]));
  doc.descendants((node, pos) => {
    const target = byPosition.get(pos), name = node.type.name;
    let label: string | undefined;
    if (name === 'table' && target) label = `${target.label}: ${target.text}`;
    else if (name === 'blockMath') label = target?.label;
    else if (name === 'theorem') label = `${target?.label ?? theoremKinds[theoremKind(node.attrs.kind)].name}${node.attrs.title ? ` (${node.attrs.title})` : ''}.`;
    else if (name === 'crossRef') label = numbering.byId.get(node.attrs.target)?.label ?? '[?]';
    else if (name === 'citation') label = numbering.bibliography.cite(node.attrs.sources, node.attrs.locator);
    else if (name === 'bibliography') label = numbering.bibliography.entries.map(entry => entry.segments.map(segment => segment.text).join('')).join('\n') || 'Aquí aparecerán las fuentes que cites en el texto.';
    if (label) decorations.push(Decoration.node(pos, pos + node.nodeSize, { 'data-label': label }));
  });
  return { settings, numbering, decorations: DecorationSet.create(doc, decorations) };
}

export const getNumbering = (editor: Editor): Numbering => key.getState(editor.state)!.numbering;
export function updateNumbering(editor: Editor, settings: DocumentSettings) {
  editor.view.dispatch(editor.state.tr.setMeta(key, settings).setMeta('addToHistory', false));
}

/** Gives the element an identifier when it is referred to for the first time. */
export function insertReference(editor: Editor, target: Target): boolean {
  const node = editor.state.doc.nodeAt(target.pos);
  if (!node || !labelled.includes(node.type.name)) return false;
  const id = validId(node.attrs.refId) ? node.attrs.refId : newId();
  return editor.chain().focus().command(({ tr }) => { if (node.attrs.refId !== id) tr.setNodeAttribute(target.pos, 'refId', id); return true; }).insertContent({ type: 'crossRef', attrs: { target: id } }).run();
}

export const NumberingExtension = Extension.create({
  name: 'numbering',
  addGlobalAttributes() {
    const data = (name: string, attribute: string) => ({ default: null, parseHTML: (element: HTMLElement) => element.getAttribute(name), renderHTML: (attributes: Record<string, unknown>) => attributes[attribute] ? { [name]: attributes[attribute] } : {} });
    return [
      { types: labelled, attributes: { refId: data('data-ref-id', 'refId') } },
      { types: ['table'], attributes: { caption: data('data-caption', 'caption') } },
      { types: ['blockMath'], attributes: { numbered: { ...data('data-numbered', 'numbered'), default: false, parseHTML: (element: HTMLElement) => element.hasAttribute('data-numbered') } } },
    ];
  },
  addProseMirrorPlugins() {
    return [new Plugin<State>({
      key,
      state: {
        init: (_config, state) => build(state.doc, defaultSettings),
        apply: (tr, value) => {
          const settings = tr.getMeta(key) as DocumentSettings | undefined;
          return settings || tr.docChanged ? build(tr.doc, settings ?? value.settings) : value;
        },
      },
      props: { decorations: state => key.getState(state)?.decorations },
      // A pasted copy must not take over the references to the original.
      appendTransaction: (transactions, before, after) => {
        if (!transactions.some(transaction => transaction.docChanged)) return null;
        const places = new Map<string, number[]>();
        after.doc.descendants((node, pos) => { const id = node.attrs.refId; if (id) places.set(id, [...places.get(id) ?? [], pos]); });
        const repeated = [...places].filter(([, positions]) => positions.length > 1);
        if (!repeated.length) return null;
        const original = new Map<string, number>();
        before.doc.descendants((node, pos) => { if (node.attrs.refId) original.set(node.attrs.refId, transactions.reduce((mapped, transaction) => transaction.mapping.map(mapped), pos)); });
        const tr = after.tr;
        for (const [id, positions] of repeated) {
          const keep = positions.includes(original.get(id) ?? -1) ? original.get(id) : positions[0];
          for (const pos of positions) if (pos !== keep) tr.setNodeAttribute(pos, 'refId', null);
        }
        return tr;
      },
    })];
  },
});

const jump = (editor: Editor, target: string) => {
  const found = getNumbering(editor).byId.get(target);
  if (found) editor.chain().setNodeSelection(found.pos).scrollIntoView().run();
};
export const CrossRef = Node.create({
  name: 'crossRef', group: 'inline', inline: true, atom: true,
  addAttributes() { return { target: { default: null, parseHTML: element => element.getAttribute('data-cross-ref'), renderHTML: attributes => ({ 'data-cross-ref': attributes.target }) } }; },
  parseHTML() { return [{ tag: 'span[data-cross-ref]' }]; },
  renderHTML({ HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { class: 'reference', title: 'Referencia: Ctrl+clic para ir al elemento' })]; },
  addProseMirrorPlugins() {
    const { name, editor } = this;
    return [new Plugin({ props: { handleClickOn: (_view, _pos, node, _nodePos, event) => { if (node.type.name !== name || !(event.ctrlKey || event.metaKey)) return false; jump(editor as Editor, node.attrs.target); return true; } } })];
  },
});

export const createCitation = (edit: (node: DocumentNode, position: number) => void) => Node.create({
  name: 'citation', group: 'inline', inline: true, atom: true,
  addAttributes() {
    return {
      sources: { default: [], parseHTML: element => (element.getAttribute('data-citation') ?? '').split(' ').filter(validId), renderHTML: attributes => ({ 'data-citation': attributes.sources.join(' ') }) },
      locator: { default: '', parseHTML: element => element.getAttribute('data-locator') ?? '', renderHTML: attributes => attributes.locator ? { 'data-locator': attributes.locator } : {} },
    };
  },
  parseHTML() { return [{ tag: 'span[data-citation]' }]; },
  renderHTML({ HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { class: 'reference citation' })]; },
  addProseMirrorPlugins() {
    const { name } = this;
    return [new Plugin({ props: { handleClickOn: (_view, _pos, node, nodePos, _event, direct) => { if (!direct || node.type.name !== name) return false; edit(node, nodePos); return true; } } })];
  },
});

export const BibliographyList = Node.create({
  name: 'bibliography', group: 'block', atom: true,
  parseHTML() { return [{ tag: 'div[data-bibliography]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-bibliography': '' })]; },
});
export function insertBibliography(editor: Editor): boolean {
  let exists = false;
  editor.state.doc.descendants(node => { exists ||= node.type.name === 'bibliography'; return !exists; });
  if (exists) return false;
  return editor.chain().focus('end').insertContentAt(editor.state.doc.content.size, [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Referencias' }] }, { type: 'bibliography' }]).run();
}

export const Theorem = Node.create({
  name: 'theorem', group: 'block', content: 'block+', defining: true,
  addAttributes() {
    return {
      kind: { default: 'theorem', parseHTML: element => theoremKind(element.getAttribute('data-theorem')), renderHTML: attributes => ({ 'data-theorem': attributes.kind }) },
      title: { default: '', parseHTML: element => element.getAttribute('data-title') ?? '', renderHTML: attributes => attributes.title ? { 'data-title': attributes.title } : {} },
    };
  },
  parseHTML() { return [{ tag: 'div[data-theorem]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', HTMLAttributes, 0]; },
});
export function toggleTheorem(editor: Editor, kind: TheoremKind | ''): boolean {
  const active = editor.isActive('theorem');
  if (!kind) return active && editor.chain().focus().lift('theorem').run();
  return active ? editor.chain().focus().updateAttributes('theorem', { kind }).run() : editor.chain().focus().wrapIn('theorem', { kind }).run();
}

/** Keeps an element selected after changing it, so its tools stay in the ribbon. */
export function updateSelected(editor: Editor, attrs: Record<string, unknown>, focus = true) {
  const { selection } = editor.state;
  if (!(selection instanceof NodeSelection)) return;
  (focus ? editor.chain().focus() : editor.chain()).updateAttributes(selection.node.type.name, attrs).setNodeSelection(selection.from).run();
}
