import type { JSONContent } from '@tiptap/react';
import { defaultSettings, type DocumentSettings, type ScribeDocument } from './document';

const text = (value: string, attrs?: Record<string, string>): JSONContent => ({ type: 'text', text: value, ...(attrs ? { marks: [{ type: 'textStyle', attrs }] } : {}) });
const paragraph = (value = '', align?: string): JSONContent => ({ type: 'paragraph', ...(align ? { attrs: { textAlign: align } } : {}), ...(value ? { content: [text(value)] } : {}) });
const title = (value: string): JSONContent => ({ type: 'paragraph', attrs: { textAlign: 'center' }, content: [text(value, { fontSize: '28pt', color: '#235a86' })] });
const heading = (value: string, level = 1): JSONContent => ({ type: 'heading', attrs: { level }, content: [text(value)] });
const list = (type: 'bulletList' | 'orderedList', ...items: string[]): JSONContent => ({ type, content: items.map(item => ({ type: 'listItem', content: [paragraph(item)] })) });
const math = (latex: string): JSONContent => ({ type: 'blockMath', attrs: { latex } });
const table = (...rows: string[][]): JSONContent => ({ type: 'table', content: rows.map((row, index) => ({ type: 'tableRow', content: row.map(value => ({ type: index ? 'tableCell' : 'tableHeader', content: [paragraph(value)] })) })) });
const longDate = (date: Date) => date.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });

const build = (name: string, settings: Partial<DocumentSettings>, ...content: JSONContent[]): ScribeDocument => ({ title: name, settings: { ...defaultSettings, ...settings }, content: { type: 'doc', content } });

export type Template = { id: string; name: string; description: string; build: (date: Date) => ScribeDocument };
export const templates: Template[] = [
  { id: 'report', name: 'Informe', description: 'Títulos numerados, índice y conclusiones.', build: date => build('Informe', { numberedHeadings: true, toc: true, lineSpacing: 1.15 },
    title('Título del informe'), paragraph('Nombre del autor', 'center'), paragraph(longDate(date), 'center'),
    heading('Introducción'), paragraph('Explica el propósito y el alcance del informe.'),
    heading('Desarrollo'), heading('Método', 2), paragraph('Describe cómo se ha hecho el trabajo.'), heading('Resultados', 2), paragraph('Resume los datos principales.'), table(['Concepto', 'Resultado'], ['Primer dato', ''], ['Segundo dato', '']),
    heading('Conclusiones'), paragraph('Destaca las ideas más importantes.')) },
  { id: 'letter', name: 'Carta', description: 'Remitente, destinatario, fecha y despedida.', build: date => build('Carta', { pageNumbers: false },
    paragraph('Nombre y apellidos', 'left'), paragraph('Dirección, código postal y ciudad', 'left'), paragraph(),
    paragraph('Destinatario', 'left'), paragraph('Dirección del destinatario', 'left'), paragraph(), paragraph(longDate(date), 'right'), paragraph(),
    paragraph('Estimado/a destinatario/a:'), paragraph('Escribe aquí el motivo de la carta.'), paragraph('Atentamente,'), paragraph(), paragraph('Nombre y apellidos')) },
  { id: 'notes', name: 'Apuntes', description: 'Definiciones, fórmulas y ejemplos para clase.', build: date => build('Apuntes', { numberedHeadings: true, margin: 20 },
    title('Asignatura: tema'), paragraph(longDate(date), 'center'),
    heading('Conceptos clave'), list('bulletList', 'Primer concepto', 'Segundo concepto'),
    heading('Fórmulas'), paragraph('Pulsa la fórmula para editarla.'), math('\\int_{a}^{b} f(x)\\,dx=F(b)-F(a)'),
    heading('Ejemplo resuelto'), list('orderedList', 'Datos', 'Planteamiento', 'Solución')) },
  { id: 'minutes', name: 'Acta de reunión', description: 'Asistentes, temas, acuerdos y responsables.', build: date => build('Acta de reunión', {},
    title('Acta de reunión'), paragraph(longDate(date), 'center'),
    heading('Asistentes', 2), list('bulletList', 'Nombre y cargo'), heading('Orden del día', 2), list('orderedList', 'Primer tema', 'Segundo tema'),
    heading('Acuerdos', 2), table(['Acuerdo', 'Responsable', 'Fecha límite'], ['', '', ''], ['', '', ''])) },
];
