/** Structured blocks. `italic` follows the usual convention for statements. */
export const theoremKinds = {
  theorem: { name: 'Teorema', numbered: true, italic: true },
  lemma: { name: 'Lema', numbered: true, italic: true },
  proposition: { name: 'Proposición', numbered: true, italic: true },
  corollary: { name: 'Corolario', numbered: true, italic: true },
  definition: { name: 'Definición', numbered: true, italic: false },
  example: { name: 'Ejemplo', numbered: true, italic: false },
  exercise: { name: 'Ejercicio', numbered: true, italic: false },
  note: { name: 'Nota', numbered: false, italic: false },
  proof: { name: 'Demostración', numbered: false, italic: false },
} as const;
export type TheoremKind = keyof typeof theoremKinds;
export const theoremKind = (value: unknown): TheoremKind => typeof value === 'string' && Object.hasOwn(theoremKinds, value) ? value as TheoremKind : 'theorem';
