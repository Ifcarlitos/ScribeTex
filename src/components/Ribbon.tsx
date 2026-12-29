import { type Editor, useEditorState } from '@tiptap/react';
import { useState, type ReactNode } from 'react';
import { insertPageBreak } from '../editor/extensions';
import { changeCase, changeIndent, copyFormat, letterCases } from '../editor/formatting';
import { insertBibliography, toggleTheorem, updateSelected } from '../editor/references';
import { theoremKinds, type TheoremKind } from '../lib/theorems';
import type { Panel } from './DocumentEditor';
import { lineSpacings, margins, maxRunningText, maxWatermark, papers, type DocumentSettings } from '../lib/document';
import { fontCategory, fontPoints } from '../lib/latex';

type Props = {
  editor: Editor; settings: DocumentSettings; onSettings: (change: Partial<DocumentSettings>) => void;
  onImage: () => void; onMath: () => void; onLink: () => void; onFind: () => void; onSave: () => void; onSaveAs: () => void; onOpen: () => void; onNew: () => void; onTemplates: () => void; onFootnote: () => void; onPanel: (panel: Panel) => void; onCitation: () => void; onWord: () => void; painting: boolean; onPainter: (format: ((editor: Editor) => boolean) | null) => void; onMessage: (message: string) => void; onPdf: () => void; onTex: () => void;
  busy: boolean; outline: boolean; pages: boolean; onPages: (pages: boolean) => void; onOutline: () => void; zoom: number; onZoom: (value: number) => void;
};
const tabs = ['Archivo', 'Inicio', 'Insertar', 'Disposición', 'Referencias', 'Vista'];
const sizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48];
const alignLabels = { left: 'Alinear a la izquierda', center: 'Centrar', right: 'Alinear a la derecha', justify: 'Justificar' } as const;
const highlights = [['#fff176', 'Amarillo'], ['#b9f6ca', 'Verde'], ['#b3e5fc', 'Azul'], ['#f8bbd0', 'Rosa'], ['#ffcc80', 'Naranja'], ['#e0e0e0', 'Gris']] as const;
const marginLabels: Record<number, string> = { 15: 'Estrecho', 20: 'Medio', 25: 'Normal', 30: 'Amplio' };

function AlignIcon({ align }: { align: keyof typeof alignLabels }) {
  const short = { left: 1, center: 4, right: 7, justify: 1 }[align], width = align === 'justify' ? 14 : 8;
  return <svg width="16" height="14" viewBox="0 0 16 14" stroke="currentColor" strokeWidth="1.5">{[1.5, 5, 8.5, 12].map((y, i) => <path key={y} d={i % 2 ? `M${short} ${y}h${width}` : `M1 ${y}h14`}/>)}</svg>;
}

export function Ribbon(p: Props) {
  const { editor: e, settings } = p;
  const [tab, setTab] = useState('Inicio');
  const [tableSize, setTableSize] = useState({ rows: 3, cols: 3 });
  const s = useEditorState({ editor: e, selector: ({ editor }) => {
    const can = editor.can(), style = editor.getAttributes('textStyle'), table = editor.isActive('table'), heading = editor.isActive('heading');
    const color = String(style.color ?? '');
    return {
      bold: editor.isActive('bold'), italic: editor.isActive('italic'), underline: editor.isActive('underline'), strike: editor.isActive('strike'), superscript: editor.isActive('superscript'), subscript: editor.isActive('subscript'), link: editor.isActive('link'),
      bullet: editor.isActive('bulletList'), ordered: editor.isActive('orderedList'), quote: editor.isActive('blockquote'), code: editor.isActive('codeBlock'),
      level: heading ? Number(editor.getAttributes('heading').level) : 0, table, image: editor.isActive('image'), imageAttrs: editor.getAttributes('image'),
      family: fontCategory(style.fontFamily ?? 'serif'), size: fontPoints(style.fontSize) ?? 12, color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#000000',
      // Without an explicit choice LaTeX justifies text and keeps headings and cells to the left.
      align: editor.getAttributes(heading ? 'heading' : 'paragraph').textAlign || (heading || table ? 'left' : 'justify'),
      task: editor.isActive('taskList'), highlight: editor.isActive('highlight'), theorem: editor.isActive('theorem') ? editor.getAttributes('theorem') : null, math: editor.isActive('blockMath') ? editor.getAttributes('blockMath') : null, tableCaption: String(editor.getAttributes('table').caption ?? ''), selected: !editor.state.selection.empty,
      undo: can.undo(), redo: can.redo(), merge: table && can.mergeCells(), split: table && can.splitCell(),
    };
  } });
  const btn = (icon: ReactNode, label: string, action: () => void, active?: boolean, disabled = false, large = false, hint = '') => <button type="button" title={hint ? `${label} (${hint})` : label} aria-label={label} className={`tool ${large ? 'large-tool' : ''}`} aria-pressed={active} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={action}><span className="tool-icon" aria-hidden="true">{icon}</span>{large && <span>{label}</span>}</button>;
  const group = (label: string, content: ReactNode) => <div className="tool-group" role="group" aria-label={label}><div className="group-content">{content}</div><span aria-hidden="true">{label}</span></div>;
  const check = (label: string, key: 'pageNumbers' | 'numberedHeadings' | 'toc' | 'listOfFigures' | 'listOfTables') => <label className="check"><input type="checkbox" checked={settings[key]} onChange={event => p.onSettings({ [key]: event.target.checked })}/>{label}</label>;
  const imageWidth = Number(s.imageAttrs.widthPercent) || 90;
  return <div className="ribbon-shell">
    <div role="tablist" aria-label="Cinta de opciones" className="ribbon-tabs" onKeyDown={event => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
      setTab(next); document.getElementById(`tab-${next}`)?.focus();
    }}>{tabs.map(t => <button key={t} role="tab" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} aria-controls="ribbon-panel" id={`tab-${t}`} onClick={() => setTab(t)}>{t}</button>)}<span className="ribbon-hint">Edición visual · LaTeX al exportar</span></div>
    <div id="ribbon-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="ribbon">
      {tab === 'Archivo' && <>
        {group('Documento', <>{btn('＋', 'Nuevo', p.onNew, undefined, false, true, 'Ctrl+N')}{btn('❐', 'Plantillas', p.onTemplates, undefined, false, true)}{btn('W', 'Importar Word', p.onWord, undefined, false, true)}{btn('▱', 'Abrir', p.onOpen, undefined, false, true, 'Ctrl+O')}{btn('▣', 'Guardar', p.onSave, undefined, false, true, 'Ctrl+S')}{btn('▣…', 'Guardar como', p.onSaveAs, undefined, false, true, 'Ctrl+Mayús+S')}</>)}
        {group('Exportar', <>{btn('PDF', 'Vista previa PDF', p.onPdf, undefined, p.busy, true, 'Ctrl+P')}{btn('TeX', 'Exportar LaTeX', p.onTex, undefined, false, true)}</>)}
      </>}
      {tab === 'Inicio' && <>
        {group('Historial', <>{btn('↶', 'Deshacer', () => { e.chain().focus().undo().run(); }, undefined, !s.undo, false, 'Ctrl+Z')}{btn('↷', 'Rehacer', () => { e.chain().focus().redo().run(); }, undefined, !s.redo, false, 'Ctrl+Y')}{btn('🖌', 'Copiar formato', () => { if (p.painting) p.onPainter(null); else { p.onPainter(copyFormat(e)); p.onMessage('Selecciona con el ratón el texto que recibirá el formato.'); } }, p.painting)}</>)}
        {group('Fuente', <div><div className="control-row">
          <select aria-label="Fuente" value={s.family} onChange={event => { e.chain().focus().setFontFamily(event.target.value).run(); }}><option value="serif">Serif (LaTeX)</option><option value="sans-serif">Sans serif</option><option value="monospace">Monoespaciada</option></select>
          <select aria-label="Tamaño de fuente" value={s.size} onChange={event => { e.chain().focus().setFontSize(`${event.target.value}pt`).run(); }}>{(sizes.includes(s.size) ? sizes : [...sizes, s.size].sort((a, b) => a - b)).map(n => <option key={n} value={n}>{n}</option>)}</select>
          <label className="color-tool" title="Color de texto">A<input aria-label="Color de texto" type="color" value={s.color} onChange={event => { e.chain().setColor(event.target.value).run(); }}/></label>
          <select aria-label="Resaltado" className="highlight-select" value="" onChange={event => { const color = event.target.value; if (color === 'none') e.chain().focus().unsetHighlight().run(); else e.chain().focus().setHighlight({ color }).run(); }}><option value="" hidden>Resaltar</option>{highlights.map(([color, label]) => <option key={color} value={color} style={{ background: color }}>{label}</option>)}<option value="none">Sin resaltado</option></select>
          <select aria-label="Cambiar mayúsculas" className="case-select" value="" disabled={!s.selected} onChange={event => { changeCase(e, event.target.value as keyof typeof letterCases); }}><option value="" hidden>Aa</option>{Object.entries(letterCases).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}</select></div>
          <div className="control-row">{btn('N', 'Negrita', () => { e.chain().focus().toggleBold().run(); }, s.bold, false, false, 'Ctrl+B')}{btn('𝑲', 'Cursiva', () => { e.chain().focus().toggleItalic().run(); }, s.italic, false, false, 'Ctrl+I')}{btn('S̲', 'Subrayado', () => { e.chain().focus().toggleUnderline().run(); }, s.underline, false, false, 'Ctrl+U')}{btn('abc̶', 'Tachado', () => { e.chain().focus().toggleStrike().run(); }, s.strike)}{btn('x²', 'Superíndice', () => { e.chain().focus().unsetSubscript().toggleSuperscript().run(); }, s.superscript)}{btn('x₂', 'Subíndice', () => { e.chain().focus().unsetSuperscript().toggleSubscript().run(); }, s.subscript)}{btn('A×', 'Borrar formato', () => { e.chain().focus().unsetAllMarks().clearNodes().run(); })}</div></div>)}
        {group('Párrafo', <div><div className="control-row">{btn('• ≡', 'Viñetas', () => { e.chain().focus().toggleBulletList().run(); }, s.bullet)}{btn('1 ≡', 'Numeración', () => { e.chain().focus().toggleOrderedList().run(); }, s.ordered)}{btn('☑', 'Lista de tareas', () => { e.chain().focus().toggleTaskList().run(); }, s.task)}{btn('→', 'Aumentar sangría', () => { changeIndent(e, 1); })}{btn('←', 'Reducir sangría', () => { changeIndent(e, -1); })}</div>
          <div className="control-row">{(Object.keys(alignLabels) as (keyof typeof alignLabels)[]).map(a => <span key={a}>{btn(<AlignIcon align={a}/>, alignLabels[a], () => { e.chain().focus().setTextAlign(a).run(); }, s.align === a)}</span>)}{btn('❝', 'Cita', () => { e.chain().focus().toggleBlockquote().run(); }, s.quote)}{btn('{ }', 'Bloque de código', () => { e.chain().focus().toggleCodeBlock().run(); }, s.code)}</div></div>)}
        {group('Estilos', <div className="style-gallery">{['Normal', 'Título 1', 'Título 2', 'Título 3'].map((label, i) => <button key={label} className={`style-card style-${i}`} aria-pressed={s.level === i && !s.code} onMouseDown={event => event.preventDefault()} onClick={() => { if (i === 0) e.chain().focus().setParagraph().run(); else e.chain().focus().setHeading({ level: i as 1 | 2 | 3 }).run(); }}><strong>{i ? `Título ${i}` : 'AaBbCc'}</strong><span>{label}</span></button>)}</div>)}
        {group('Edición', btn('⌕', 'Buscar', p.onFind, undefined, false, true, 'Ctrl+F'))}
      </>}
      {tab === 'Insertar' && <>
        {group('Tablas', <>{btn('▦', 'Insertar tabla', () => { e.chain().focus().insertTable({ ...tableSize, withHeaderRow: true }).run(); }, undefined, s.table, true)}<div className="table-size">{([['Filas', 'rows', 50], ['Columnas', 'cols', 12]] as const).map(([label, key, max]) => <label key={key}>{label}<input type="number" min="1" max={max} value={tableSize[key]} onChange={event => setTableSize({ ...tableSize, [key]: Math.min(max, Math.max(1, Math.trunc(Number(event.target.value)) || 1)) })}/></label>)}</div></>)}
        {group('Ilustraciones', btn('▧', 'Imagen', p.onImage, undefined, false, true))}
        {group('Símbolos', <>{btn('∑', 'Ecuación', p.onMath, undefined, false, true, 'Alt+=')}{btn('Ω', 'Símbolo', () => p.onPanel('symbols'), undefined, false, true)}</>)}
        {group('Bloques', <div className="layout-fields"><label>Teorema…<select aria-label="Insertar bloque" value={s.theorem ? String(s.theorem.kind) : ''} onChange={event => { toggleTheorem(e, event.target.value as TheoremKind); }}><option value="">{s.theorem ? 'Quitar bloque' : 'Elegir tipo'}</option>{Object.entries(theoremKinds).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}</select></label></div>)}
        {group('Contenido', <>{btn('🔗', 'Enlace', p.onLink, s.link, false, true, 'Ctrl+K')}{btn('ab¹', 'Nota al pie', p.onFootnote, undefined, false, true)}{btn('―', 'Línea horizontal', () => { e.chain().focus().setHorizontalRule().run(); }, undefined, false, true)}{btn('⤓', 'Salto de página', () => { insertPageBreak(e); }, undefined, s.table, true, 'Ctrl+Intro')}</>)}
      </>}
      {tab === 'Disposición' && <>
        {group('Página', <div className="layout-fields"><label>Tamaño<select value={settings.paper} onChange={event => p.onSettings({ paper: event.target.value as DocumentSettings['paper'] })}>{Object.entries(papers).map(([id, paper]) => <option key={id} value={id}>{paper.label} · {paper.width} × {paper.height} mm</option>)}</select></label><label>Orientación<select value={settings.landscape ? 'landscape' : 'portrait'} onChange={event => p.onSettings({ landscape: event.target.value === 'landscape' })}><option value="portrait">Vertical</option><option value="landscape">Horizontal</option></select></label></div>)}
        {group('Espaciado', <div className="layout-fields"><label>Márgenes<select value={settings.margin} onChange={event => p.onSettings({ margin: Number(event.target.value) })}>{margins.map(value => <option key={value} value={value}>{marginLabels[value]} · {value} mm</option>)}</select></label><label>Interlineado<select value={settings.lineSpacing} onChange={event => p.onSettings({ lineSpacing: Number(event.target.value) })}>{lineSpacings.map(value => <option key={value} value={value}>{value.toLocaleString('es')}</option>)}</select></label></div>)}
        {group('Encabezado y pie', <div className="layout-fields">{([['Encabezado', 'header'], ['Pie', 'footer']] as const).map(([label, key]) => <label key={key}>{label}<input value={settings[key]} maxLength={maxRunningText} placeholder="Sin texto" onChange={event => p.onSettings({ [key]: event.target.value })}/></label>)}</div>)}
        {group('Marca de agua', <div className="layout-fields"><label>Texto<input list="watermarks" value={settings.watermark} maxLength={maxWatermark} placeholder="Sin marca" onChange={event => p.onSettings({ watermark: event.target.value })}/></label><datalist id="watermarks">{['BORRADOR', 'CONFIDENCIAL', 'COPIA', 'MUESTRA'].map(value => <option key={value} value={value}/>)}</datalist></div>)}
        {group('Opciones del documento', <><div className="layout-checks">{check('Números de página', 'pageNumbers')}{check('Numerar títulos', 'numberedHeadings')}{check('Índice al principio', 'toc')}</div>{btn('▤', 'Portada', () => p.onPanel('cover'), settings.cover, false, true)}</>)}
      </>}
      {tab === 'Referencias' && <>
        {group('Índices', <div className="layout-checks">{check('Índice de títulos', 'toc')}{check('Índice de figuras', 'listOfFigures')}{check('Índice de tablas', 'listOfTables')}</div>)}
        {group('En el texto', <>{btn('ab¹', 'Nota al pie', p.onFootnote, undefined, false, true)}{btn('⇗', 'Referencia cruzada', () => p.onPanel('crossRef'), undefined, false, true)}</>)}
        {group('Citas y bibliografía', <>{btn('(A)', 'Insertar cita', p.onCitation, undefined, false, true)}{btn('▥', 'Fuentes', () => p.onPanel('sources'), undefined, false, true)}{btn('≣', 'Bibliografía', () => { p.onMessage(insertBibliography(e) ? 'Bibliografía añadida al final del documento.' : 'El documento ya tiene una bibliografía.'); }, undefined, false, true)}<div className="layout-fields"><label>Estilo<select aria-label="Estilo de cita" value={settings.citationStyle} onChange={event => p.onSettings({ citationStyle: event.target.value as DocumentSettings['citationStyle'] })}><option value="author-year">Autor y año (APA)</option><option value="numeric">Numérico [1] (IEEE)</option></select></label></div></>)}
      </>}
      {tab === 'Vista' && <>
        {group('Mostrar', btn('☷', 'Panel de navegación', p.onOutline, p.outline, false, true))}
        {group('Hoja', <>{btn('▤', 'Páginas', () => p.onPages(true), p.pages, false, true)}{btn('▯', 'Vista continua', () => p.onPages(false), !p.pages, false, true)}</>)}
        {group('Zoom', <div className="layout-setting"><label htmlFor="ribbon-zoom">{p.zoom}%</label><input id="ribbon-zoom" aria-label="Zoom" type="range" min="50" max="200" step="10" value={p.zoom} onChange={event => p.onZoom(Number(event.target.value))}/></div>)}
        {group('Revisar', btn('123', 'Estadísticas', () => p.onPanel('statistics'), undefined, false, true))}
        {group('Documento final', btn('PDF', 'Vista previa PDF', p.onPdf, undefined, p.busy, true, 'Ctrl+P'))}
      </>}
      {s.image && group('Imagen', <div><div className="control-row"><label className="image-width">Ancho<input aria-label="Ancho de la imagen" type="range" min="5" max="100" step="5" value={imageWidth} onChange={event => updateSelected(e, { widthPercent: Number(event.target.value) })}/>{imageWidth}%</label><label className="image-width">Pie<input className="caption-input" aria-label="Pie de la imagen" placeholder="Sin pie de figura" maxLength={500} value={String(s.imageAttrs.caption ?? '')} onChange={event => updateSelected(e, { caption: event.target.value || null }, false)}/></label></div><div className="control-row">{(['left', 'center', 'right'] as const).map(a => <span key={a}>{btn(<AlignIcon align={a}/>, `Imagen: ${alignLabels[a].toLowerCase()}`, () => updateSelected(e, { align: a }), (s.imageAttrs.align || 'left') === a)}</span>)}{btn('×', 'Eliminar imagen', () => { e.chain().focus().deleteSelection().run(); })}</div></div>)}
      {s.math && group('Ecuación', <label className="check"><input type="checkbox" checked={!!s.math.numbered} onChange={event => updateSelected(e, { numbered: event.target.checked })}/>Numerar ecuación</label>)}
      {s.theorem && group('Bloque', <div className="layout-fields"><label>Tipo<select aria-label="Tipo de bloque" value={String(s.theorem.kind)} onChange={event => { toggleTheorem(e, event.target.value as TheoremKind); }}>{Object.entries(theoremKinds).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}<option value="">Quitar bloque</option></select></label><label>Nombre<input aria-label="Nombre del bloque" placeholder="Opcional" maxLength={200} value={String(s.theorem.title ?? '')} onChange={event => { e.chain().updateAttributes('theorem', { title: event.target.value }).run(); }}/></label></div>)}
      {s.table && group('Herramientas de tabla', <div><div className="control-row">{btn('+↥', 'Añadir fila encima', () => { e.chain().focus().addRowBefore().run(); })}{btn('+↧', 'Añadir fila debajo', () => { e.chain().focus().addRowAfter().run(); })}{btn('+←', 'Añadir columna a la izquierda', () => { e.chain().focus().addColumnBefore().run(); })}{btn('+→', 'Añadir columna a la derecha', () => { e.chain().focus().addColumnAfter().run(); })}{btn('H', 'Fila de encabezado', () => { e.chain().focus().toggleHeaderRow().run(); })}<label className="image-width">Título<input className="caption-input" aria-label="Título de la tabla" placeholder="Sin título" maxLength={500} value={s.tableCaption} onChange={event => { e.chain().updateAttributes('table', { caption: event.target.value || null }).run(); }}/></label></div>
        <div className="control-row">{btn('−↧', 'Eliminar fila', () => { e.chain().focus().deleteRow().run(); })}{btn('−→', 'Eliminar columna', () => { e.chain().focus().deleteColumn().run(); })}{btn('⊞', 'Combinar celdas', () => { e.chain().focus().mergeCells().run(); }, undefined, !s.merge)}{btn('⊟', 'Dividir celda', () => { e.chain().focus().splitCell().run(); }, undefined, !s.split)}{btn('×', 'Eliminar tabla', () => { e.chain().focus().deleteTable().run(); })}</div></div>)}
    </div>
  </div>;
}
