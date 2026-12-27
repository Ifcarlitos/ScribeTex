import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 as referenceCrc } from 'node:zlib';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { defaultSettings, pageSize, parseDocument, safeFileName, serializeDocument } from './document';
import { jpegOrientation } from './images';
import { createZip } from './zip';
import { findMatches } from '../editor/search';

const content = { type: 'doc', content: [{ type: 'paragraph' }] };

describe('Documentos .scribetex', () => {
  it('conserva título, ajustes y contenido', () => {
    const document = { title: 'Informe', settings: { ...defaultSettings, margin: 15, landscape: true, toc: true }, content };
    assert.deepEqual(parseDocument(serializeDocument(document)), document);
  });
  it('abre archivos de versiones anteriores', () => {
    const document = parseDocument(JSON.stringify({ version: 1, title: 'Antiguo', margin: 30, content }));
    assert.deepEqual(document.settings, { ...defaultSettings, margin: 30 });
  });
  it('descarta ajustes no válidos y rechaza otros archivos', () => {
    const settings = parseDocument(JSON.stringify({ version: 1, settings: { margin: '1mm}', paper: 'a0', lineSpacing: 99, toc: 'sí' }, content })).settings;
    assert.deepEqual(settings, defaultSettings);
    for (const text of ['no es json', 'null', '{}', '{"version":2,"content":{"type":"doc"}}']) assert.throws(() => parseDocument(text));
  });
  it('gira la página y genera nombres de archivo seguros', () => {
    assert.deepEqual(pageSize({ ...defaultSettings, landscape: true }), { width: 297, height: 210 });
    assert.equal(safeFileName('../año 1/2'), '___año 1_2');
    assert.equal(safeFileName('  '), 'documento');
  });
});

describe('Proyecto comprimido', () => {
  it('escribe un ZIP con sumas y posiciones correctas', () => {
    const data = new TextEncoder().encode('contenido');
    const zip = createZip([{ name: 'año.tex', data }, { name: 'b.png', data: Uint8Array.of(1, 2, 3) }]);
    const view = new DataView(zip.buffer);
    assert.equal(view.getUint32(0, true), 0x04034b50);
    assert.equal(view.getUint32(14, true), referenceCrc(data));
    const end = zip.length - 22;
    assert.equal(view.getUint32(end, true), 0x06054b50);
    const central = view.getUint32(end + 16, true);
    assert.equal(view.getUint32(central, true), 0x02014b50);
    const second = central + 46 + new TextEncoder().encode('año.tex').length;
    assert.equal(view.getUint32(second, true), 0x02014b50);
    assert.equal(view.getUint32(view.getUint32(second + 42, true), true), 0x04034b50);
  });
});

describe('Imágenes', () => {
  it('detecta la rotación EXIF de las fotos', () => {
    const jpeg = [0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    assert.equal(jpegOrientation(Uint8Array.from(jpeg)), 6);
    assert.equal(jpegOrientation(Uint8Array.from(jpeg.slice(0, 24))), 1);
    assert.equal(jpegOrientation(Uint8Array.of(1, 2, 3, 4)), 1);
  });
});

describe('Buscar', () => {
  it('ignora mayúsculas y acentos y cruza cambios de formato', () => {
    const doc = getSchema([StarterKit]).nodeFromJSON({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Una can' }, { type: 'text', text: 'ción', marks: [{ type: 'bold' }] }, { type: 'hardBreak' }, { type: 'text', text: 'CANCION' }] },
    ] });
    const matches = findMatches(doc, 'canción');
    assert.deepEqual(matches.map(match => doc.textBetween(match.from, match.to)), ['canción', 'CANCION']);
    assert.deepEqual(findMatches(doc, ''), []);
  });
});
