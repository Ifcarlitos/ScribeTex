import { Extension, mergeAttributes, Node, type Editor } from '@tiptap/react';
import type { Node as DocumentNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyleKit } from '@tiptap/extension-text-style';
import Superscript from '@tiptap/extension-superscript';
import Subscript from '@tiptap/extension-subscript';
import Mathematics from '@tiptap/extension-mathematics';
import Highlight from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Typography from '@tiptap/extension-typography';
import { safeLink } from '../lib/latex';
import { Indent } from './formatting';
import { BibliographyList, createCitation, CrossRef, NumberingExtension, Theorem } from './references';
import { Pages } from './pages';
import { Search } from './search';

const MathMetadata = Extension.create({
  name: 'mathMetadata',
  addGlobalAttributes() {
    return [{ types: ['inlineMath', 'blockMath'], attributes: { templateId: { default: null, rendered: false }, templateValues: { default: null, rendered: false } } }];
  },
});

/** Leaves the caret in a paragraph after the break; a selected break would be replaced by the next key. */
export function insertPageBreak(editor: Editor): boolean {
  if (editor.isActive('table')) return false;
  return editor.chain().focus().insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }]).run();
}

export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  parseHTML() { return [{ tag: 'div[data-page-break]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-page-break': '', class: 'page-break' }), 'Salto de página']; },
  // Above the hard break, which also listens to Mod-Enter.
  priority: 200,
  addKeyboardShortcuts() { return { 'Mod-Enter': () => insertPageBreak(this.editor) }; },
});

/** Images use a share of the text width, which means the same on screen and in the PDF. */
const DocumentImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      widthPercent: {
        default: null,
        parseHTML: element => Number(element.getAttribute('data-width-percent')) || null,
        renderHTML: attributes => attributes.widthPercent ? { 'data-width-percent': attributes.widthPercent, style: `width:${Number(attributes.widthPercent)}%` } : {},
      },
      align: {
        default: null,
        parseHTML: element => element.getAttribute('data-align'),
        renderHTML: attributes => attributes.align ? { 'data-align': attributes.align } : {},
      },
      caption: { default: null, rendered: false, parseHTML: element => element.getAttribute('data-caption') },
    };
  },
  parseHTML() {
    return [
      { tag: 'figure[data-caption]', getAttrs: element => { const image = element.querySelector('img'); return image?.getAttribute('src') ? { src: image.getAttribute('src'), alt: image.getAttribute('alt') } : false; } },
      { tag: 'img[src]' },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    const { src, alt, title, ...frame } = HTMLAttributes;
    if (!node.attrs.caption) return ['img', HTMLAttributes];
    return ['figure', { ...frame, 'data-caption': node.attrs.caption }, ['img', { src, alt, title }], ['figcaption', {}, node.attrs.caption]];
  },
  addInputRules() { return []; },
});

type EditNode = (node: DocumentNode, position: number) => void;

/** The number comes from a CSS counter, so it always follows the order of the text. */
const createFootnote = (edit: EditNode) => Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return { text: { default: '', parseHTML: element => element.getAttribute('data-footnote') ?? '', renderHTML: attributes => ({ 'data-footnote': attributes.text, title: attributes.text }) } };
  },
  // Before the superscript mark, which also reads <sup>.
  parseHTML() { return [{ tag: 'sup[data-footnote]', priority: 100 }]; },
  renderHTML({ HTMLAttributes }) { return ['sup', mergeAttributes(HTMLAttributes, { class: 'footnote' })]; },
  addProseMirrorPlugins() {
    const { name } = this;
    return [new Plugin({ props: { handleClickOn: (_view, _pos, node, nodePos, _event, direct) => { if (!direct || node.type.name !== name) return false; edit(node, nodePos); return true; } } })];
  },
});

export function createExtensions(editMath: EditNode, editFootnote: EditNode, editCitation: EditNode) {
  return [
    StarterKit.configure({
      link: {
        openOnClick: false, defaultProtocol: 'https', HTMLAttributes: { target: null, rel: 'noopener noreferrer' },
        isAllowedUri: url => !!safeLink(url),
        shouldAutoLink: url => /^(https?:\/\/|mailto:)/i.test(url),
      },
    }),
    DocumentImage.configure({ allowBase64: true }),
    TableKit.configure({ table: { resizable: true } }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TextStyleKit.configure({ backgroundColor: false, lineHeight: false }),
    Superscript, Subscript, createFootnote(editFootnote), createCitation(editCitation), CrossRef, BibliographyList, Theorem, Indent, NumberingExtension, PageBreak, Pages,
    Highlight.configure({ multicolor: true }), TaskList, TaskItem.configure({ nested: true }),
    // Only the corrections of a word processor; the rest would alter formulas and codes typed as text.
    Typography.configure({ leftArrow: false, copyright: false, trademark: false, servicemark: false, registeredTrademark: false, oneHalf: false, oneQuarter: false, threeQuarters: false, plusMinus: false, notEqual: false, multiplication: false, superscriptTwo: false, superscriptThree: false }), Search, MathMetadata,
    Mathematics.configure({ inlineOptions: { onClick: editMath }, blockOptions: { onClick: editMath }, katexOptions: { throwOnError: false, trust: false, maxExpand: 200, maxSize: 20 } }),
  ];
}

/** Remote pictures cannot be embedded in the PDF. Returns the cleaned HTML and how many were removed. */
export function removeRemoteImages(html: string): { html: string; removed: number } {
  if (!/<img/i.test(html)) return { html, removed: 0 };
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const remote = [...parsed.querySelectorAll('img')].filter(image => !/^data:image\/(png|jpeg);base64,/.test(image.getAttribute('src') ?? ''));
  remote.forEach(image => image.remove());
  return { html: remote.length ? parsed.body.innerHTML : html, removed: remote.length };
}
