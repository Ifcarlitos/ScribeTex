import { Extension, type Editor } from '@tiptap/react';
import type { Node as DocumentNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export type Match = { from: number; to: number };
type SearchState = { query: string; matches: Match[]; current: number; decorations: DecorationSet };
const key = new PluginKey<SearchState>('search');

/** Ignores case and accents while keeping one output unit per input unit, so offsets stay valid. */
function fold(text: string): string {
  return text.replace(/[^\ud800-\udfff]/g, char => (char.normalize('NFD')[0] ?? char).toLowerCase()[0]);
}

export function findMatches(doc: DocumentNode, query: string): Match[] {
  const needle = fold(query);
  const matches: Match[] = [];
  if (!needle) return matches;
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    // Inline nodes such as formulas count as one unmatched character, their size in the document.
    const text = fold(node.textBetween(0, node.content.size, undefined, '\ufffc'));
    for (let index = text.indexOf(needle); index >= 0; index = text.indexOf(needle, index + needle.length)) {
      matches.push({ from: position + 1 + index, to: position + 1 + index + needle.length });
    }
    return false;
  });
  return matches;
}

function build(doc: DocumentNode, query: string, current: number): SearchState {
  const matches = findMatches(doc, query);
  const index = matches.length ? Math.min(Math.max(0, current), matches.length - 1) : -1;
  const decorations = DecorationSet.create(doc, matches.map((match, i) => Decoration.inline(match.from, match.to, { class: i === index ? 'search-match search-current' : 'search-match' })));
  return { query, matches, current: index, decorations };
}

export const Search = Extension.create({
  name: 'search',
  addProseMirrorPlugins() {
    return [new Plugin<SearchState>({
      key,
      state: {
        init: (_, state) => build(state.doc, '', 0),
        apply(transaction, value, _old, state) {
          const next = transaction.getMeta(key) as { query: string; current: number } | undefined;
          if (next) return build(state.doc, next.query, next.current);
          return transaction.docChanged && value.query ? build(state.doc, value.query, value.current) : value;
        },
      },
      props: { decorations: state => key.getState(state)?.decorations },
    })];
  },
});

export const searchState = (editor: Editor) => key.getState(editor.state) ?? { query: '', matches: [], current: -1 };

function reveal(editor: Editor) {
  const { matches, current } = searchState(editor);
  const match = matches[current];
  if (!match) return;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, match.from, match.to)));
  const dom = editor.view.domAtPos(match.from).node;
  (dom instanceof Element ? dom : dom.parentElement)?.scrollIntoView({ block: 'center' });
}

export function search(editor: Editor, query: string) {
  // Start from the caret, like other word processors.
  const matches = findMatches(editor.state.doc, query);
  const next = matches.findIndex(match => match.from >= editor.state.selection.from);
  editor.view.dispatch(editor.state.tr.setMeta(key, { query, current: Math.max(0, next) }));
  reveal(editor);
}
export function clearSearch(editor: Editor) { editor.view.dispatch(editor.state.tr.setMeta(key, { query: '', current: 0 })); }
export function moveSearch(editor: Editor, step: 1 | -1) {
  const { query, matches, current } = searchState(editor);
  if (!matches.length) return;
  editor.view.dispatch(editor.state.tr.setMeta(key, { query, current: (current + step + matches.length) % matches.length }));
  reveal(editor);
}
function replaceMatch(editor: Editor, matches: Match[], replacement: string) {
  const transaction = editor.state.tr;
  // Backwards, so earlier positions remain valid.
  for (const { from, to } of [...matches].reverse()) {
    if (replacement) transaction.insertText(replacement, from, to); else transaction.delete(from, to);
  }
  return transaction;
}
export function replaceCurrent(editor: Editor, replacement: string) {
  const { query, matches, current } = searchState(editor);
  const match = matches[current];
  if (!match) return;
  const transaction = replaceMatch(editor, [match], replacement);
  // Continue after the inserted text, even when it contains the searched word.
  const next = findMatches(transaction.doc, query).findIndex(item => item.from >= match.from + replacement.length);
  editor.view.dispatch(transaction.setMeta(key, { query, current: Math.max(0, next) }));
  reveal(editor);
}
export function replaceAll(editor: Editor, replacement: string): number {
  const { matches } = searchState(editor);
  if (matches.length) editor.view.dispatch(replaceMatch(editor, matches, replacement));
  return matches.length;
}
