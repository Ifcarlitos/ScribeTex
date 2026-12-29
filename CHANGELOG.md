# Historial de cambios

## Sin publicar

### Añadido

- El editor muestra páginas separadas mientras escribes, con márgenes, encabezado, pie, número y notas al pie. Los párrafos y las tablas continúan en la página siguiente, y los títulos no quedan solos al final.
- La portada y los índices aparecen como páginas propias; el índice muestra el número de página de cada título.
- «Página X de Y» en la barra de estado, y «Vista continua» en la pestaña Vista.

### Corregido

- Escape cierra los diálogos aunque hayas hecho clic fuera de ellos.

### Cambiado

- Los títulos, las tablas y las ecuaciones ocupan en el editor el mismo alto que en el PDF.

## 0.3.0 — 2026-12-28

### Corregido

- El PDF perdía sin avisar comillas tipográficas, rayas, `€`, `…` y letras griegas escritas en el texto. Si la fuente no incluye un carácter, ahora aparece `[?]` y la vista previa lo advierte.
- Un borrador que no se podía leer se sobrescribía con un documento vacío.
- «Abrir» descartaba el documento actual sin preguntar, y Deshacer podía devolver el documento anterior.
- El texto pegado con fuentes, tamaños o colores de otros programas impedía exportar todo el documento.
- Los elementos de lista que empiezan por `[`, los saltos de línea al principio de un párrafo y las listas muy anidadas rompían la generación del PDF.
- El texto largo con subrayado y otros formatos a la vez podía salirse del margen.
- Los párrafos vacíos y la alineación de los títulos se perdían en el PDF.
- Las fotos con rotación EXIF aparecían giradas en el PDF.

### Añadido

- Diálogos nativos para abrir, guardar, guardar como y exportar; aviso de cambios sin guardar, también al cerrar la ventana.
- Tamaño A4 o Carta, orientación, interlineado, números de página, títulos numerados e índice.
- Buscar y reemplazar, enlaces, superíndice, subíndice, citas, bloques de código, Título 3 y saltos de página.
- Notas al pie numeradas, también dentro de tablas.
- Pies de figura numerados, y texto de encabezado y pie de página.
- Plantillas de informe, carta, apuntes y acta de reunión.
- Importación de documentos de Word (`.docx`) con tablas, imágenes, notas al pie y ecuaciones.
- Citas y bibliografía en estilo APA o numérico (IEEE), con importación de BibTeX.
- Referencias cruzadas a títulos, figuras, tablas, ecuaciones y teoremas, que se renumeran solas.
- Títulos de tabla, ecuaciones numeradas, e índices de figuras y de tablas.
- Bloques de teorema, definición, ejemplo, demostración y otros.
- Portada, marca de agua, listas de tareas, resaltado, sangría de párrafo y cambio de mayúsculas.
- Copiar formato, símbolos, estadísticas del documento y corrección de comillas, rayas y puntos suspensivos al escribir.
- Ancho y alineación de imágenes; pegar y arrastrar imágenes; conversión de WebP, GIF, BMP y AVIF, y reducción de las muy grandes.
- Tablas de cualquier tamaño, columnas ajustables y celdas combinadas, también en el PDF.
- Exportación del proyecto LaTeX con sus imágenes en un archivo ZIP.
- Progreso y cancelación de la conversión, errores con detalles y zoom en la vista previa.
- Atajos `Ctrl/⌘` + `N`, `O`, `S`, `Mayús+S`, `P`, `F`, `K` e `Intro`.

### Cambiado

- Las conversiones a PDF siguientes a la primera reutilizan la numeración anterior y evitan una pasada. Si nada ha cambiado, el PDF se abre al instante.
- Escribir en documentos muy largos es más fluido.
- El PDF usa los mismos colores, tamaños de título y separación de párrafos que el editor.
- El borrador se guarda en IndexedDB y admite documentos con muchas imágenes. Los borradores anteriores se conservan.

### Límites

- Los documentos que usan elementos nuevos no se abren en la versión 0.2.0.
- De Word no se importan comentarios, gráficos, diagramas ni imágenes EMF; la aplicación avisa. Todavía no se exporta a `.docx`.
- El primer PDF necesita Internet y los instaladores no están firmados ni notarizados.

## 0.2.0 — 2026-11-09

- Galería de 20 estructuras matemáticas y búsqueda por nombre.
- Composición visual de matrices hasta 5 × 5, integrales, límites, sumatorios, derivadas, sistemas y funciones por tramos.
- Entrada de LaTeX matemático, símbolos y previsualización en directo.
- Edición de fórmulas existentes y cambio entre formato en línea y bloque.
- Atajos para insertar, editar y guardar fórmulas.
- Validación compartida entre la previsualización y la exportación PDF.
- 33 pruebas y documento PDF con las nuevas estructuras.
- Preparación del repositorio para compartir: licencia MIT, guías, hoja de ruta, seguridad y plantillas de colaboración. Publicación pública pendiente de la revisión del autor.

## 0.1.0 — 2026-11-09

Primera versión alpha de ScribeTex.

### Incluido

- Editor Tiptap con interfaz React, TypeScript y Tailwind CSS.
- Cinta por pestañas, formato de texto, estilos, listas, alineación y navegación.
- Imágenes PNG/JPEG, tablas y ecuaciones visuales básicas.
- Guardado, apertura y recuperación local de documentos `.scribetex`.
- Generación local de PDF mediante Tauri/Rust y Tectonic incluido.
- Visor PDF.js con navegación por páginas y descarga del PDF.
- Instaladores Windows x64, Linux x64 y macOS Intel/Apple Silicon.
- Pruebas del serializador, conversión con el motor y backend nativo en las cuatro variantes.

### Límites

El editor no pagina automáticamente. El primer PDF necesita Internet para obtener recursos LaTeX. Los instaladores no están firmados ni notarizados. La interfaz de Linux y macOS no se ha revisado manualmente. Consulta el README para las funciones y restricciones de esta versión.
