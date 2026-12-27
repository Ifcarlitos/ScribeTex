import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getSchema } from '@tiptap/core';
import { createExtensions } from '../editor/extensions';
import { parseDocument, serializeDocument } from './document';
import { toLatexProject } from './latex';
import { templates } from './templates';

describe('Plantillas', () => {
  const schema = getSchema(createExtensions(() => {}, () => {}, () => {}));
  for (const template of templates) it(`«${template.name}» se puede editar, guardar y exportar`, () => {
    const document = template.build(new Date(2026, 0, 5));
    schema.nodeFromJSON(document.content).check();
    assert.deepEqual(parseDocument(serializeDocument(document)), document);
    assert.deepEqual(toLatexProject(document.content, document.settings).warnings, []);
  });
});
