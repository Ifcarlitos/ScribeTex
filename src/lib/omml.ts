/** Converts the equations of Word (OMML) to LaTeX. */
const operators: Record<string, string> = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap', '⋁': '\\bigvee', '⋀': '\\bigwedge' };
const accents: Record<string, string> = { '\u0302': 'hat', '^': 'hat', '\u0303': 'tilde', '~': 'tilde', '\u0304': 'bar', '\u0305': 'overline', '¯': 'bar', '\u0307': 'dot', '\u0308': 'ddot', '\u20d7': 'vec', '→': 'vec', '\u030c': 'check', '\u0306': 'breve', '\u0301': 'acute', '\u0300': 'grave' };
const delimiters: Record<string, string> = { '{': '\\{', '}': '\\}', '|': '|', '‖': '\\|', '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ', '〈': '\\langle ', '〉': '\\rangle ', '⟨': '\\langle ', '⟩': '\\rangle ', '': '.' };
const functions = new Set('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth log ln exp det dim ker gcd lim max min sup inf arg deg'.split(' '));
const symbols: Record<string, string> = { '⋯': '\\cdots ', '…': '\\ldots ', '⋮': '\\vdots ', '⋱': '\\ddots ', '←': '\\leftarrow ', '↔': '\\leftrightarrow ', '⇔': '\\Leftrightarrow ', '⇐': '\\Leftarrow ', '∀': '\\forall ', '∃': '\\exists ', '∅': '\\emptyset ', '∩': '\\cap ', '∪': '\\cup ', '⊂': '\\subset ', '⊆': '\\subseteq ', '∧': '\\wedge ', '∨': '\\vee ', '≡': '\\equiv ', '∝': '\\propto ', '∓': '\\mp ', '≪': '\\ll ', '≫': '\\gg ', '∗': '\\ast ', '⋅': '\\cdot ', '∙': '\\cdot ', '°': '^{\\circ}', '′': "'", 'ϵ': '\\epsilon ', 'ϕ': '\\phi ', 'ϑ': '\\vartheta ', 'ℏ': '\\hbar ', 'ℓ': '\\ell ', '⊥': '\\perp ', '∥': '\\parallel ', '∠': '\\angle ', '∘': '\\circ ', '⊗': '\\otimes ', '⊕': '\\oplus ', '\u2061': '', '\u2062': '', '\u2063': '', '\u2064': '', '\u00a0': '\\ ' };

const kids = (element: Element, name?: string) => [...element.children].filter(child => !name || child.localName === name);
const kid = (element: Element | undefined, name: string) => element && kids(element, name)[0];
const value = (element: Element | undefined, name: string): string | null => {
  const found = kid(element, name);
  return found ? [...found.attributes].find(attribute => attribute.localName === 'val')?.value ?? '' : null;
};
const inside = (element?: Element): string => element ? kids(element).map(convert).join('') : '';
const atom = (element?: Element) => { const text = inside(element).trim(); return /^[A-Za-z0-9]$/.test(text) ? text : `{${text}}`; };

function text(run: Element): string {
  const raw = kids(run, 't').map(child => child.textContent ?? '').join('');
  const properties = kid(run, 'rPr');
  if (kid(properties, 'nor')) return raw.trim() ? `\\text{${raw.replace(/[\\{}$%#&_^~]/g, ' ')}}` : raw;
  const plain = raw.normalize('NFKC') === raw ? raw : Array.from(raw, char => char.codePointAt(0)! >= 0x1d400 && char.codePointAt(0)! <= 0x1d7ff ? char.normalize('NFKC') : char).join('');
  return Array.from(plain, char => symbols[char] ?? (/[%#&$_]/.test(char) ? `\\${char === '$' ? 'text{ }' : char}` : char === '\\' ? '\\backslash ' : /[{}]/.test(char) ? `\\${char}` : /[^\x00-\x7f]/.test(char) && /\p{L}/u.test(char) && !/[\u0370-\u03ff\u2100-\u214f]/.test(char) ? `\\text{${char}}` : char)).join('');
}

function matrix(element: Element, environment: string): string {
  return `\\begin{${environment}}${kids(element, 'mr').map(row => kids(row, 'e').map(inside).join(' & ')).join(' \\\\ ')}\\end{${environment}}`;
}

function convert(element: Element): string {
  const properties = kids(element).find(child => child.localName === `${element.localName}Pr`);
  const part = (name: string) => kid(element, name);
  switch (element.localName) {
    case 'r': return text(element);
    case 'f': {
      const type = value(properties, 'type');
      if (type === 'lin' || type === 'skw') return `{${inside(part('num'))}}/{${inside(part('den'))}}`;
      return type === 'noBar' ? `\\substack{${inside(part('num'))}\\\\${inside(part('den'))}}` : `\\frac{${inside(part('num'))}}{${inside(part('den'))}}`;
    }
    case 'sSup': return `${atom(part('e'))}^{${inside(part('sup'))}}`;
    case 'sSub': return `${atom(part('e'))}_{${inside(part('sub'))}}`;
    case 'sSubSup': return `${atom(part('e'))}_{${inside(part('sub'))}}^{${inside(part('sup'))}}`;
    case 'sPre': return `{}_{${inside(part('sub'))}}^{${inside(part('sup'))}}${atom(part('e'))}`;
    case 'rad': { const degree = inside(part('deg')).trim(); return `\\sqrt${degree ? `[${degree}]` : ''}{${inside(part('e'))}}`; }
    case 'nary': {
      const lower = inside(part('sub')), upper = inside(part('sup'));
      return `${operators[value(properties, 'chr') ?? '∫'] ?? '\\int'}${value(properties, 'limLoc') === 'undOvr' && /int/.test(operators[value(properties, 'chr') ?? '∫'] ?? '') ? '\\limits' : ''}${lower ? `_{${lower}}` : ''}${upper ? `^{${upper}}` : ''} ${inside(part('e'))}`;
    }
    case 'd': {
      const open = value(properties, 'begChr') ?? '(', close = value(properties, 'endChr') ?? ')', parts = kids(element, 'e');
      const only = parts.length === 1 && kids(parts[0]).length === 1 ? kids(parts[0])[0] : undefined;
      if (only?.localName === 'm') { const environment = ({ '()': 'pmatrix', '[]': 'bmatrix', '||': 'vmatrix', '{}': 'Bmatrix', '‖‖': 'Vmatrix' } as Record<string, string>)[open + close]; if (environment) return matrix(only, environment); }
      if (only?.localName === 'eqArr' && open === '{' && !close) return `\\begin{cases}${rows(only)}\\end{cases}`;
      const side = (char: string) => delimiters[char] ?? char;
      return `\\left${side(open)}${parts.map(inside).join('\\middle|')}\\right${side(close)}`;
    }
    case 'm': return matrix(element, 'matrix');
    case 'eqArr': return `\\begin{aligned}${rows(element)}\\end{aligned}`;
    case 'func': {
      const name = inside(part('fName')).trim();
      const known = /^(?:\\text\{)?([a-z]+)\}?/.exec(name);
      return `${known && functions.has(known[1]) ? `\\${known[1]}${name.slice(known[0].length)}` : name.startsWith('\\') || name.startsWith('{') ? name : `\\operatorname{${name}}`} ${inside(part('e'))}`;
    }
    case 'limLow': case 'limUpp': {
      const base = inside(part('e')).trim(), limit = inside(part('lim')), plain = base.replace(/^\\text\{(.*)\}$/, '$1');
      const low = element.localName === 'limLow';
      if (functions.has(plain)) return `\\${plain}${low ? '_' : '^'}{${limit}}`;
      return `\\${low ? 'underset' : 'overset'}{${limit}}{${base}}`;
    }
    case 'acc': return `\\${accents[value(properties, 'chr') ?? '\u0302'] ?? 'hat'}{${inside(part('e'))}}`;
    case 'bar': return `\\${value(properties, 'pos') === 'top' ? 'overline' : 'underline'}{${inside(part('e'))}}`;
    case 'groupChr': return `\\${value(properties, 'pos') === 'top' ? 'overbrace' : 'underbrace'}{${inside(part('e'))}}`;
    default: return /Pr$/.test(element.localName) ? '' : inside(element);
  }
}
/** Word marks the alignment points with "&" inside the text of each line. */
const rows = (element: Element) => kids(element, 'e').map(row => inside(row).replace(/\\&/g, '&')).join(' \\\\ ');

export const ommlToLatex = (element: Element): string => inside(element).replace(/ {2,}/g, ' ').trim();
