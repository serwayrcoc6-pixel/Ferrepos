import type { Product } from '../types'

function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

const RULES: { category: string; aliases: string[]; words: string[] }[] = [
  { category: 'Plomería', aliases: ['plomeria', 'fontaneria', 'tuberia'], words: ['tubo', 'tuberia', 'pvc', 'cpvc', 'codo', 'grifo', 'llave de paso', 'mezcladora', 'manguera', 'sifon', 'valvula', 'regadera', 'ducha', 'inodoro', 'lavabo', 'tinaco', 'bomba de agua', 'teflon', 'cople', 'niple', 'flotador'] },
  { category: 'Jardín', aliases: ['jardin', 'jardineria', 'agricola'], words: ['pala', 'rastrillo', 'azadon', 'machete', 'podadora', 'tijera de podar', 'carretilla', 'regadera de jardin', 'maceta', 'abono', 'fertilizante', 'aspersor', 'pico', 'azada', 'semilla', 'fumigadora'] },
  { category: 'Herramientas', aliases: ['herramienta'], words: ['martillo', 'desarmador', 'destornillador', 'taladro', 'pinza', 'alicate', 'llave', 'sierra', 'serrucho', 'cinta metrica', 'flexometro', 'nivel', 'esmeril', 'pulidora', 'rotomartillo', 'broca', 'cincel', 'mazo', 'cutter', 'navaja', 'escuadra', 'prensa', 'lima', 'dado'] },
  { category: 'Ferretería', aliases: ['ferreteria'], words: ['clavo', 'tornillo', 'tuerca', 'arandela', 'rondana', 'taquete', 'tarugo', 'perno', 'bisagra', 'alambre', 'remache', 'grapa', 'cadena', 'jaladera', 'manija', 'pasador', 'gancho', 'armella'] },
  { category: 'Eléctrico', aliases: ['electr', 'iluminacion'], words: ['cable', 'foco', 'bombillo', 'lampara', 'apagador', 'interruptor', 'contacto', 'tomacorriente', 'enchufe', 'extension', 'breaker', 'fusible', 'cinta de aislar', 'led', 'multicontacto', 'reflector'] },
  { category: 'Pinturas', aliases: ['pintura'], words: ['pintura', 'brocha', 'rodillo', 'barniz', 'esmalte', 'thinner', 'solvente', 'sellador', 'impermeabilizante', 'lija', 'espatula', 'aerosol', 'primer'] },
  { category: 'Cerrajería', aliases: ['cerraj'], words: ['candado', 'cerradura', 'chapa', 'cerrojo', 'llave de cerradura'] },
  { category: 'Adhesivos', aliases: ['adhesiv', 'pegamento'], words: ['pegamento', 'silicon', 'silicona', 'adhesivo', 'resistol', 'epoxico', 'cinta doble', 'cinta adhesiva', 'masking'] },
  { category: 'Construcción', aliases: ['construc', 'material'], words: ['cemento', 'arena', 'grava', 'cal', 'varilla', 'block', 'ladrillo', 'yeso', 'mortero', 'tabique', 'malla', 'lamina', 'piedrin'] },
  { category: 'Seguridad', aliases: ['segur', 'protec'], words: ['guante', 'casco', 'lentes', 'gafas', 'mascarilla', 'chaleco', 'botas', 'arnes', 'extintor'] },
]

function matches(text: string, word: string): boolean {
  const pattern = new RegExp(`(^|[^a-z0-9])${word}(e?s)?($|[^a-z0-9])`)
  return pattern.test(text)
}

export function suggestCategory(name: string, categories: string[], products: Product[] = []): string | null {
  const text = fold(name)
  if (text.length < 3) return null

  const first = text.split(/\s+/)[0]
  if (first.length >= 4) {
    const learned = new Map<string, number>()
    for (const product of products) {
      if (!product.category || product.category === 'General') continue
      if (fold(product.name).split(/\s+/)[0] === first) learned.set(product.category, (learned.get(product.category) ?? 0) + 1)
    }
    const top = [...learned.entries()].sort((a, b) => b[1] - a[1])[0]
    if (top && top[1] >= 2) return top[0]
  }

  let best: { rule: (typeof RULES)[number]; score: number } | null = null
  for (const rule of RULES) {
    for (const word of rule.words) {
      if (!matches(text, word)) continue
      const score = word.length + (text.startsWith(word) ? 4 : 0)
      if (!best || score > best.score) best = { rule, score }
    }
  }
  if (!best) return null
  const { rule } = best
  return categories.find((item) => fold(item) === fold(rule.category))
    ?? categories.find((item) => rule.aliases.some((alias) => fold(item).includes(alias)))
    ?? rule.category
}
