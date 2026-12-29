import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { noteRule, paginate, type Block } from './pagination';

const block = (top: number, height: number, extra: Partial<Block> = {}): Block => ({ top, bottom: top + height, notes: 0, ...extra });
const text = (top: number, count: number, notes: number[] = []): Block => block(top, count * 10, {
  notes: notes.reduce((sum, note) => sum + note, 0),
  lines: () => Array.from({ length: count }, (_, i) => ({ top: top + i * 10, bottom: top + i * 10 + 10, notes: notes[i] ?? 0 })),
});
const starts = (blocks: Block[]) => paginate(blocks, 100, 0).map(page => [page.block, page.line]);

describe('Reparto en páginas', () => {
  it('mantiene en una página lo que cabe', () => assert.deepEqual(starts([block(0, 50), block(50, 50)]), [[0, 0]]));
  it('parte un párrafo en las páginas que hagan falta', () => assert.deepEqual(starts([text(0, 25)]), [[0, 0], [0, 10], [0, 20]]));
  it('no deja una línea suelta a ningún lado', () => {
    assert.deepEqual(starts([block(0, 90), text(90, 5)]), [[0, 0], [1, 0]]);
    assert.deepEqual(starts([block(0, 50), text(50, 6)]), [[0, 0], [1, 4]]);
    assert.deepEqual(starts([block(0, 80), text(80, 3)]), [[0, 0], [1, 0]]);
  });
  it('lleva los títulos con el texto que los sigue', () => assert.deepEqual(starts([block(0, 60), block(60, 10, { keepNext: true }), block(70, 10, { keepNext: true }), block(80, 40)]), [[0, 0], [1, 0]]));
  it('reserva sitio para las notas en la página de su llamada', () => {
    const pages = paginate([text(0, 12, [0, 0, 20])], 100, 0);
    assert.deepEqual(pages.map(page => [page.line, page.notes]), [[0, 20 + noteRule], [6, 0]]);
  });
  it('respeta los saltos manuales y admite un elemento más alto que la página', () => {
    assert.deepEqual(starts([block(0, 10), block(10, 10, { force: true }), block(20, 300), block(320, 10)]), [[0, 0], [1, 0], [2, 0], [3, 0]]);
    assert.deepEqual(starts([block(0, 300, { force: true })]), [[0, 0]]);
  });
  it('termina aunque solo haya títulos', () => assert.equal(starts(Array.from({ length: 40 }, (_, i) => block(i * 10, 10, { keepNext: true }))).length, 4));
  it('acepta un documento vacío', () => assert.equal(paginate([], 100, 0).length, 1));
});
