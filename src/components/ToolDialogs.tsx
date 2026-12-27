import type { Editor } from '@tiptap/react';
import type { Node as DocumentNode } from '@tiptap/pm/model';
import { Dialog } from './Dialog';

const symbolGroups: Record<string, string> = {
  'Puntuación y signos': '« » “ ” ‘ ’ – — … · • † ‡ § ¶ © ® ™ ° º ª ‰ № ¿ ¡',
  'Monedas y fracciones': '€ £ ¥ ¢ ½ ¼ ¾ ¹ ² ³',
  'Matemáticas': '± × ÷ ≠ ≈ ≤ ≥ ∞ √ ∑ ∏ ∫ ∂ ∇ ∈ ∉ ∩ ∪ ⊂ ⊆ ∅ ∀ ∃ ∧ ∨ ≡ ∝ ∠ ⊥',
  'Flechas y marcas': '← → ↑ ↓ ↔ ⇐ ⇒ ⇔ ✓ ✗ ★ ■ □ ● ○',
  'Letras griegas': 'α β γ δ ε ζ η θ λ μ ν ξ π ρ σ τ φ χ ψ ω Γ Δ Θ Λ Ξ Π Σ Φ Ψ Ω',
  'Otros idiomas': 'à â ä ã å æ ç è ê ë ì î ï ñ ò ô ö õ ø œ ß ù û ÿ ł š ž č Å Æ Ç Ø Œ',
};
export function SymbolDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  return <Dialog label="Símbolos" className="dialog wide-dialog" onClose={onClose}>
    <header><h2>Insertar símbolo</h2></header>
    <div className="dialog-body symbol-groups">{Object.entries(symbolGroups).map(([name, symbols], group) => <section key={name}><h3>{name}</h3><div>{symbols.split(' ').map((symbol, index) => <button key={symbol} data-autofocus={(!group && !index) || undefined} aria-label={`Insertar ${symbol}`} onClick={() => { editor.chain().insertContent({ type: 'text', text: symbol, marks: editor.state.selection.$from.marks().map(mark => mark.toJSON()) }).run(); }}>{symbol}</button>)}</div></section>)}</div>
    <footer className="dialog-actions"><span/><button className="primary-button" onClick={onClose}>Cerrar</button></footer>
  </Dialog>;
}

export function countText(text: string) {
  return { words: text.match(/[\p{L}\p{N}]+(?:[-'’.,][\p{L}\p{N}]+)*/gu)?.length ?? 0, characters: Array.from(text.replace(/\n/g, '')).length, solid: Array.from(text.replace(/\s/g, '')).length };
}
// Unchanged paragraphs keep their node between edits, so only the edited one is counted again.
const wordCounts = new WeakMap<DocumentNode, number>();
export function countWords(doc: DocumentNode): number {
  let total = 0;
  doc.descendants(node => {
    if (!node.isTextblock) return true;
    let words = wordCounts.get(node);
    if (words === undefined) { words = countText(node.textBetween(0, node.content.size, '\n', ' ')).words; wordCounts.set(node, words); }
    total += words;
    return false;
  });
  return total;
}
export function StatisticsDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { doc, selection } = editor.state;
  const total = countText(doc.textBetween(0, doc.content.size, '\n', ' ')), part = selection.empty ? null : countText(doc.textBetween(selection.from, selection.to, '\n', ' '));
  const counts: Record<string, number> = {};
  doc.descendants(node => { const name = node.type.name === 'paragraph' && !node.textContent.trim() ? 'empty' : node.type.name; counts[name] = (counts[name] ?? 0) + 1; });
  const minutes = Math.max(1, Math.round(total.words / 220));
  const rows: [string, number | string, (number | string)?][] = [
    ['Palabras', total.words, part?.words], ['Caracteres', total.characters, part?.characters], ['Caracteres sin espacios', total.solid, part?.solid],
    ['Párrafos', counts.paragraph ?? 0], ['Títulos', counts.heading ?? 0], ['Imágenes', counts.image ?? 0], ['Tablas', counts.table ?? 0], ['Ecuaciones', (counts.inlineMath ?? 0) + (counts.blockMath ?? 0)], ['Notas al pie', counts.footnote ?? 0], ['Lectura aproximada', `${minutes} min`],
  ];
  return <Dialog label="Estadísticas" onClose={onClose}><header><h2>Estadísticas del documento</h2></header>
    <div className="dialog-body"><table className="statistics"><thead><tr><th/><th>Documento</th>{part && <th>Selección</th>}</tr></thead><tbody>{rows.map(([label, value, selected]) => <tr key={label}><th scope="row">{label}</th><td>{value.toLocaleString('es')}</td>{part && <td>{selected?.toLocaleString('es') ?? '—'}</td>}</tr>)}</tbody></table></div>
    <footer className="dialog-actions"><span/><button data-autofocus className="primary-button" onClick={onClose}>Cerrar</button></footer></Dialog>;
}
