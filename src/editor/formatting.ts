import { Extension, type Editor } from '@tiptap/react';
import type { Mark } from '@tiptap/pm/model';
import { indentStep, maxIndent } from '../lib/latex';

export const Indent = Extension.create({
  name: 'indent',
  addGlobalAttributes() {
    return [{ types: ['paragraph'], attributes: { indent: {
      default: 0,
      parseHTML: element => Math.min(maxIndent, Math.max(0, Number(element.getAttribute('data-indent')) || 0)),
      renderHTML: attributes => attributes.indent ? { 'data-indent': attributes.indent, style: `margin-left:${attributes.indent * indentStep}mm` } : {},
    } } }];
  },
});

/** Moves the selected paragraphs, or the list item that contains them. */
export function changeIndent(editor: Editor, step: 1 | -1): boolean {
  if (['bulletList', 'orderedList', 'taskList'].some(name => editor.isActive(name))) {
    const item = editor.isActive('taskList') ? 'taskItem' : 'listItem';
    return step > 0 ? editor.chain().focus().sinkListItem(item).run() : editor.chain().focus().liftListItem(item).run();
  }
  return editor.chain().focus().command(({ tr, state }) => {
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
      if (node.type.name === 'paragraph') tr.setNodeAttribute(pos, 'indent', Math.min(maxIndent, Math.max(0, (Number(node.attrs.indent) || 0) + step)));
    });
    return true;
  }).run();
}

export const letterCases = {
  upper: { label: 'MAYÚSCULAS', convert: (text: string) => text.toLocaleUpperCase('es') },
  lower: { label: 'minúsculas', convert: (text: string) => text.toLocaleLowerCase('es') },
  title: { label: 'Poner En Mayúsculas Cada Palabra', convert: (text: string) => text.toLocaleLowerCase('es').replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, before, letter) => before + letter.toLocaleUpperCase('es')) },
} as const;
export function changeCase(editor: Editor, kind: keyof typeof letterCases): boolean {
  return editor.chain().focus().command(({ tr, state }) => {
    const { from, to } = state.selection;
    const runs: { from: number; to: number; text: string; marks: readonly Mark[] }[] = [];
    state.doc.nodesBetween(from, to, (block, blockPos) => {
      if (!block.isTextblock) return;
      // The whole block is converted at once so words split by formatting keep their case.
      const start = blockPos + 1;
      const text = block.textBetween(0, block.content.size, undefined, '\ufffc');
      const first = Math.max(from - start, 0), last = Math.min(to - start, block.content.size);
      const converted = letterCases[kind].convert(text.slice(first, last));
      if (converted.length !== last - first) return;
      block.forEach((node, offset) => {
        const begin = Math.max(offset, first), end = Math.min(offset + node.nodeSize, last);
        if (node.isText && begin < end) runs.push({ from: start + begin, to: start + end, text: converted.slice(begin - first, end - first), marks: node.marks });
      });
    });
    for (const run of runs) tr.replaceWith(run.from, run.to, state.schema.text(run.text, run.marks));
    if (runs.length) tr.setSelection(state.selection.map(tr.doc, tr.mapping));
    return runs.length > 0;
  }).setTextSelection({ from: editor.state.selection.from, to: editor.state.selection.to }).run();
}

/** Copies the character format; the returned function applies it to the current selection. */
export function copyFormat(editor: Editor): (target: Editor) => boolean {
  const { from, empty, $from } = editor.state.selection;
  const marks = ((empty ? editor.state.storedMarks ?? $from.marks() : editor.state.doc.resolve(from + 1).marks()) as readonly Mark[]).filter(mark => mark.type.name !== 'link');
  return target => {
    if (target.state.selection.empty) return false;
    return target.chain().focus().unsetAllMarks().command(({ tr, state }) => { for (const mark of marks) tr.addMark(state.selection.from, state.selection.to, mark); return true; }).run();
  };
}
