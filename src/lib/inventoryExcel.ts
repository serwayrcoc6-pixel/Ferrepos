import type { AppSettings, Product, WeightUnit } from '../types'
import { downloadExcel, readExcel, type ExcelColumn, type ExcelValue } from './excel'
import { fold, measureUnits, systemWeightUnit, unitEquivalence, weightInput, weightShort } from './logistics'

type Key = 'codigo' | 'nombre' | 'categoria' | 'marca' | 'almacen' | 'unidad' | 'costo' | 'publico' | 'mayor' | 'minMayor' | 'stock' | 'minStock' | 'peso' | 'pesoUnidad' | 'caja' | 'precioCaja' | 'presentacion' | 'vencimiento' | 'garantia' | 'talla'

interface Field extends ExcelColumn {
  key: Key
  aliases: string[]
  required?: string
  help: string
  example: string
}

const FIELDS: Field[] = [
  { key: 'codigo', label: 'Código', kind: 'code', width: 20, aliases: ['codigo', 'codigo de barras', 'barcode'], required: 'Opcional', help: 'Código de barras o interno. Se guarda como texto. Si ya existe, se actualiza ese producto. Si lo dejas vacío se genera uno.', example: '7501000000011' },
  { key: 'nombre', label: 'Nombre del producto', width: 32, aliases: ['nombre del producto', 'nombre', 'producto'], required: 'Sí', help: 'Nombre que verá el vendedor.', example: 'Cemento gris 42.5 kg' },
  { key: 'categoria', label: 'Categoría', aliases: ['categoria'], required: 'Opcional', help: 'Si no existe se crea. Vacía: se sugiere según el nombre.', example: 'Construcción' },
  { key: 'marca', label: 'Marca', aliases: ['marca'], required: 'Opcional', help: 'Vacía: Genérica.', example: 'Cemex' },
  { key: 'almacen', label: 'Almacén', aliases: ['almacen'], required: 'Opcional', help: 'Vacío: Principal.', example: 'Principal' },
  { key: 'unidad', label: 'Unidad de medida', aliases: ['unidad de medida', 'unidad'], required: 'Opcional', help: 'Una de las unidades activas en Administración → Unidades de Medida. Vacía: Unidad.', example: 'Saco' },
  { key: 'talla', label: 'Talla', kind: 'code', width: 10, aliases: ['talla', 'tallas'], required: 'Opcional', help: 'Talla del producto, por ejemplo M o 42. Se asocia al grupo de tallas que la contenga.', example: 'M' },
  { key: 'costo', label: 'Costo', kind: 'money', aliases: ['costo', 'costo unitario'], required: 'Sí', help: 'Costo de compra por unidad.', example: '190' },
  { key: 'publico', label: 'Precio público', kind: 'money', aliases: ['precio publico', 'precio'], required: 'Sí', help: 'Precio de venta por unidad.', example: '245' },
  { key: 'mayor', label: 'Precio por mayor', kind: 'money', aliases: ['precio por mayor', 'precio mayor'], required: 'Opcional', help: 'Precio de mayoreo por unidad. 0 si no aplica.', example: '230' },
  { key: 'minMayor', label: 'Cantidad mínima mayor', kind: 'number', aliases: ['cantidad minima mayor', 'cantidad mayor'], required: 'Opcional', help: 'Cantidad desde la que aplica el precio por mayor.', example: '20' },
  { key: 'stock', label: 'Stock', kind: 'number', aliases: ['stock', 'existencia', 'existencias'], required: 'Sí', help: 'Existencia en el almacén indicado.', example: '80' },
  { key: 'minStock', label: 'Stock mínimo', kind: 'number', aliases: ['stock minimo'], required: 'Opcional', help: 'Nivel para la alerta de stock bajo.', example: '20' },
  { key: 'peso', label: 'Peso unitario', kind: 'number', aliases: ['peso unitario', 'peso'], required: 'Opcional', help: 'Peso de una unidad. Se usa para calcular fletes.', example: '42.5' },
  { key: 'pesoUnidad', label: 'Unidad de peso', aliases: ['unidad de peso'], required: 'Opcional', help: 'Vacía: se usa la unidad de peso del sistema.', example: 'kg' },
  { key: 'caja', label: 'Unidades por caja', kind: 'number', aliases: ['unidades por caja', 'caja'], required: 'Solo caja', help: 'Piezas que contiene una caja o paquete.', example: '100' },
  { key: 'precioCaja', label: 'Precio por caja', kind: 'money', aliases: ['precio por caja', 'precio caja'], required: 'Solo caja', help: 'Precio de la caja completa.', example: '55' },
  { key: 'presentacion', label: 'Presentación', aliases: ['presentacion'], required: 'Opcional', help: 'Nombre del empaque, por ejemplo Caja o Paquete.', example: 'Caja' },
  { key: 'vencimiento', label: 'Vencimiento', kind: 'code', width: 14, aliases: ['vencimiento', 'fecha de vencimiento'], required: 'Opcional', help: 'Fecha en formato AAAA-MM-DD.', example: '2027-08-15' },
  { key: 'garantia', label: 'Días de garantía', kind: 'number', aliases: ['dias de garantia', 'garantia'], required: 'Opcional', help: 'Días de garantía del producto.', example: '90' },
]

function fieldsFor(settings: AppSettings, withCost = true): Field[] {
  const unit = weightShort(systemWeightUnit(settings))
  return FIELDS.filter((field) =>
    (field.key !== 'vencimiento' || settings.modules.expirations !== false)
    && (field.key !== 'almacen' || settings.modules.multiWarehouse !== false)
    && (field.key !== 'garantia' || settings.modules.returns !== false)
    && (field.key !== 'talla' || settings.modules.sizes !== false)
    && (field.key !== 'costo' || withCost))
    .map((field) => (field.key === 'pesoUnidad' ? { ...field, help: `Vacía: se usa ${unit}. Si indicas otra unidad, se convierte a ${unit}.`, example: unit } : field))
}

function productRow(product: Product, fields: Field[], unit: WeightUnit): ExcelValue[] {
  const values: Record<Key, ExcelValue> = {
    codigo: product.barcode,
    nombre: product.name,
    categoria: product.category,
    marca: product.brand,
    almacen: product.warehouse,
    unidad: product.unit ?? 'Unidad',
    costo: product.purchasePrice,
    publico: product.salePrice,
    mayor: product.wholesalePrice,
    minMayor: product.wholesaleMinQty,
    stock: product.stock,
    minStock: product.minStock,
    peso: product.weight ? Number(weightInput(product.weight, product.weightUnit ?? 'kg', unit)) : '',
    pesoUnidad: product.weight ? weightShort(unit) : '',
    caja: product.packSize || '',
    precioCaja: product.packPrice || '',
    presentacion: product.packSize ? product.packLabel || 'Caja' : '',
    vencimiento: product.expiresAt ?? '',
    garantia: product.warrantyDays ?? '',
    talla: product.size ?? '',
  }
  return fields.map((field) => values[field.key])
}

export function exportInventory(products: Product[], settings: AppSettings, withCost: boolean, filename: string) {
  const fields = fieldsFor(settings, withCost)
  return downloadExcel([{
    name: 'Productos',
    title: 'Inventario',
    subtitle: `${products.length} productos`,
    columns: fields,
    rows: products.map((product) => productRow(product, fields, systemWeightUnit(settings))),
  }], settings, filename)
}

export function downloadInventoryTemplate(settings: AppSettings) {
  const fields = fieldsFor(settings)
  const units = measureUnits(settings).filter((unit) => unit.active)
  const weight = systemWeightUnit(settings)
  const sample = (values: Partial<Record<Key, ExcelValue>>) => fields.map((field) => values[field.key] ?? '')
  return downloadExcel([
    {
      name: 'Productos',
      title: 'Plantilla de importación de productos',
      subtitle: 'Llena una fila por producto debajo de los encabezados',
      notes: ['No cambies los nombres de los encabezados. Consulta la pestaña "Instrucciones y Ejemplos".'],
      columns: fields.map((field) => ({ ...field, width: field.width ?? Math.max(14, field.label.length + 4) })),
      rows: [],
      blankRows: 100,
    },
    {
      name: 'Instrucciones y Ejemplos',
      title: 'Instrucciones y Ejemplos',
      subtitle: 'Esta pestaña no se importa',
      notes: [
        '1. Captura tus productos en la pestaña "Productos", una fila por producto.',
        '2. Escribe números sin símbolos de moneda. Usa punto o coma para decimales.',
        '3. La columna Código tiene formato de texto para conservar códigos largos y ceros iniciales.',
        '4. Si un código ya existe en FerrePOS, ese producto se actualiza con los datos de la fila.',
        '5. Guarda el archivo como .xlsx e impórtalo desde Productos → Importar Excel.',
      ],
      columns: [
        { label: 'Columna', width: 26 },
        { label: 'Obligatoria', width: 16 },
        { label: 'Descripción', width: 60, wrap: true },
        { label: 'Ejemplo', kind: 'code', width: 24 },
      ],
      rows: fields.map((field) => [field.label, field.required ?? 'Opcional', field.help, field.example]),
      sections: [
        {
          title: 'Ejemplos de productos',
          columns: fields.map((field) => ({ label: field.label, kind: field.kind })),
          rows: [
            sample({ codigo: '7501000000219', nombre: 'Cemento gris 42.5 kg', categoria: 'Construcción', marca: 'Cemex', almacen: 'Principal', unidad: 'Saco', costo: 190, publico: 245, mayor: 230, minMayor: 20, stock: 80, minStock: 20, peso: Number(weightInput(42.5, 'kg', weight)), pesoUnidad: weightShort(weight) }),
            sample({ codigo: '0012345678905', nombre: 'Varilla corrugada 3/8"', categoria: 'Construcción', marca: 'Genérica', almacen: 'Principal', unidad: 'Unidad', costo: 95, publico: 130, mayor: 120, minMayor: 10, stock: 50, minStock: 10, peso: Number(weightInput(12.3, 'lb', weight)), pesoUnidad: weightShort(weight) }),
            sample({ codigo: '7501000000059', nombre: 'Tornillos para madera 1"', categoria: 'Fijaciones', marca: 'Fiero', almacen: 'Principal', unidad: 'Caja', costo: 0.4, publico: 0.7, mayor: 0.55, minMayor: 100, stock: 900, minStock: 200, caja: 100, precioCaja: 55, presentacion: 'Caja' }),
          ],
        },
        {
          title: 'Unidades de medida disponibles',
          columns: [{ label: 'Unidad' }, { label: 'Abreviatura' }, { label: 'Equivalencia' }],
          rows: units.map((unit) => [unit.name, unit.abbreviation, `1 ${unit.name} = ${unitEquivalence(unit, weight)}`]),
        },
      ],
    },
  ], settings, 'ferrepos-plantilla-productos.xlsx')
}

function headerKey(value: unknown): Key | undefined {
  const clean = fold(String(value ?? '')).replace(/[_*]/g, ' ').replace(/\s+/g, ' ').trim()
  return FIELDS.find((field) => field.aliases.includes(clean))?.key
}

export interface ImportedProduct {
  row: number
  barcode: string
  name: string
  values: Partial<Record<Key, string>>
  numbers: Partial<Record<Key, number>>
  weightUnit?: WeightUnit
  unit?: string
  expiresAt?: string
}

const NUMERIC: Key[] = ['costo', 'publico', 'mayor', 'minMayor', 'stock', 'minStock', 'peso', 'caja', 'precioCaja', 'garantia']

function parseNumber(value: string): number {
  const clean = value.replace(/[$\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.')
  return /^-?\d+(\.\d+)?$/.test(clean) ? Number(clean) : Number.NaN
}

function parseDate(raw: string | number): string | undefined {
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
    return new Date(Math.round((raw - 25569) * 86_400_000)).toISOString().slice(0, 10)
  }
  const text = String(raw).trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text)
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)
  const parts = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : null
  if (!parts) return undefined
  const [y, m, d] = parts.map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return undefined
  return date.toISOString().slice(0, 10)
}

export async function parseInventoryFile(file: File, settings: AppSettings): Promise<{ items: ImportedProduct[]; errors: string[] }> {
  if (!/\.(xlsx|xls)$/i.test(file.name)) throw new Error('Selecciona un archivo de Excel (.xlsx).')
  const sheets = await readExcel(file)
  const sheet = sheets.find((item) => fold(item.name) === 'productos') ?? sheets.find((item) => !fold(item.name).startsWith('instrucciones'))
  if (!sheet) throw new Error('El archivo no tiene la pestaña "Productos".')
  const headerIndex = sheet.rows.slice(0, 20).findIndex((row) => row.some((cell) => headerKey(cell) === 'codigo') && row.some((cell) => headerKey(cell) === 'nombre'))
  if (headerIndex < 0) throw new Error('No encontré las columnas "Código" y "Nombre del producto". Descarga la plantilla de Excel.')
  const keys = sheet.rows[headerIndex].map(headerKey)
  const units = measureUnits(settings)
  const items: ImportedProduct[] = []
  const errors: string[] = []
  const seen = new Set<string>()

  sheet.rows.slice(headerIndex + 1).forEach((row, offset) => {
    const line = headerIndex + offset + 2
    const raw: Partial<Record<Key, string | number>> = {}
    keys.forEach((key, col) => {
      const cell = row[col]
      if (key && cell !== undefined && cell !== null && String(cell).trim() !== '') raw[key] = cell
    })
    if (!Object.keys(raw).length) return
    const values: Partial<Record<Key, string>> = {}
    for (const [key, cell] of Object.entries(raw) as [Key, string | number][]) values[key] = String(cell).trim()
    const problems: string[] = []
    const barcode = values.codigo ?? ''
    const name = values.nombre ?? ''
    if (!name) problems.push('falta el nombre')
    if (barcode && seen.has(barcode)) problems.push(`el código ${barcode} está repetido`)
    if (barcode) seen.add(barcode)
    const numbers: Partial<Record<Key, number>> = {}
    for (const key of NUMERIC) {
      const cell = raw[key]
      if (cell === undefined) continue
      const value = typeof cell === 'number' ? cell : parseNumber(String(cell))
      if (!Number.isFinite(value) || value < 0) problems.push(`"${FIELDS.find((field) => field.key === key)!.label}" no es un número válido`)
      else numbers[key] = value
    }
    let unit: string | undefined
    if (values.unidad) {
      const wanted = fold(values.unidad)
      unit = units.find((item) => fold(item.name) === wanted || fold(item.abbreviation) === wanted || `${fold(item.name)}s` === wanted || `${fold(item.name)}es` === wanted)?.name
      if (!unit) problems.push(`la unidad "${values.unidad}" no existe`)
    }
    let weightUnit: WeightUnit | undefined
    if (values.pesoUnidad) {
      const wanted = fold(values.pesoUnidad)
      if (['kg', 'kgs', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].includes(wanted)) weightUnit = 'kg'
      else if (['lb', 'lbs', 'libra', 'libras'].includes(wanted)) weightUnit = 'lb'
      else problems.push('la unidad de peso debe ser kg o lb')
    }
    let expiresAt: string | undefined
    if (raw.vencimiento !== undefined) {
      expiresAt = parseDate(raw.vencimiento)
      if (!expiresAt) problems.push('el vencimiento debe tener formato AAAA-MM-DD')
    }
    if (numbers.caja && numbers.caja < 2) problems.push('las unidades por caja deben ser 2 o más')
    if (unit === 'Caja' && (!numbers.caja || !numbers.precioCaja)) problems.push('para Caja indica unidades por caja y precio por caja')
    if (problems.length) errors.push(`Fila ${line}: ${problems.join(', ')}.`)
    else items.push({ row: line, barcode, name, values, numbers, unit, weightUnit, expiresAt })
  })
  return { items, errors }
}
