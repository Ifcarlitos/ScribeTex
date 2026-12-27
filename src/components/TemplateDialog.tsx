import type { ScribeDocument } from '../lib/document';
import { templates } from '../lib/templates';
import { Dialog } from './Dialog';

export function TemplateDialog({ onChoose, onClose }: { onChoose: (document: ScribeDocument) => void; onClose: () => void }) {
  return <Dialog label="Plantillas" className="dialog template-dialog" onClose={onClose}>
    <header><h2>Empezar con una plantilla</h2></header>
    <div className="dialog-body template-grid">{templates.map((template, index) => <button key={template.id} data-autofocus={index === 0 || undefined} onClick={() => onChoose(template.build(new Date()))}><strong>{template.name}</strong>{template.description}</button>)}</div>
    <footer className="dialog-actions"><span/><button onClick={onClose}>Cancelar</button></footer>
  </Dialog>;
}
