import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EmailSettingsPanel } from '../components/EmailSettingsPanel'
import { SalesArchivePanel } from '../components/SalesArchivePanel'
import { FolioSettingsPanel, type FolioPreview } from '../components/FolioSettingsPanel'
import { MacroSettingsPanel } from '../components/MacroSettingsPanel'
import { SoundSettingsPanel } from '../components/SoundSettingsPanel'
import { PrinterWizard } from '../components/PrinterWizard'
import { drawerReady } from '../lib/printer'
import { StoreLogo } from '../components/StoreLogo'
import { Switch } from '../components/Switch'
import { WeightUnitSetting } from '../components/WeightUnitSetting'
import { TicketPaper } from '../components/TicketPaper'
import { useSession } from '../context/SessionContext'
import { DEFAULT_SETTINGS, getSettings } from '../db/database'
import { updateOwnPreferences } from '../db/admin'
import { saveModuleFlag, savePosStyle, saveStoreSettings } from '../db/operations'
import { CURRENCIES, toSecondary } from '../lib/currency'
import { compressLogo, formatBytes, toThermalLogo } from '../lib/image'
import { toStoredImage } from '../lib/storedImage'
import { formatMoney, parseMoney } from '../lib/money'
import { applyPalette, applyTheme, isLightPalette, PALETTES, THEME_OPTIONS, type Palette } from '../lib/palette'
import { PdfPreview } from '../components/PdfPreview'
import { sampleFor } from '../lib/premiumPdf'
import { DEFAULT_QUOTE_NOTE, quoteNoteText } from '../lib/quoteShare'
import { applyTax, loyaltyEarned, pointsValidity } from '../lib/tax'
import { PRINT_MODES, PRINT_OPERATIONS, printMode } from '../lib/printRules'
import { DEFAULT_TICKET, POS_STYLES, type PosStyle, type AppSettings, type PrintMode, type ThemeMode, type ModuleFlags, type PaletteId, type Sale, type TaxMode, type TicketDesign, type TicketWidth } from '../types'
import { canEditSettingsTab, SETTINGS_TABS } from '../lib/accessCatalog'

const SECTIONS = SETTINGS_TABS

type SectionId = (typeof SECTIONS)[number]['id']

const MENU_MODULES: [keyof ModuleFlags, string, string][] = [
  ['pos', 'Punto de venta', 'Muestra el Punto de venta en el menú lateral.'],
  ['sales', 'Ventas', 'Muestra el historial de Ventas en el menú lateral.'],
  ['quotes', 'Cotizaciones', 'Crea y comparte cotizaciones.'],
  ['partialDelivery', 'Entregas por partes', 'El cliente paga todo y retira el material poco a poco, por ejemplo 100 sacos de cemento.'],
  ['returns', 'Devoluciones y garantías', 'Registra devoluciones, días de garantía por producto y reclamos de clientes.'],
  ['cash', 'Caja y turnos', 'Muestra Caja y turnos en el menú lateral.'],
  ['warehouses', 'Almacén', 'Muestra Almacén en el menú lateral.'],
  ['inventory', 'Productos', 'Muestra Productos en el menú lateral.'],
  ['categories', 'Categorías', 'Muestra Categorías en el menú lateral.'],
  ['expirations', 'Vencimientos', 'Fechas de caducidad en productos.'],
  ['purchases', 'Compras', 'Muestra Compras en el menú lateral.'],
  ['clients', 'Clientes', 'Muestra Clientes en el menú lateral.'],
  ['reports', 'Reportes', 'Muestra la sección Reportes en el menú lateral.'],
  ['reportSummary', 'Reportes · Resumen', 'Muestra Resumen dentro de Reportes.'],
  ['reportSales', 'Reportes · Ventas', 'Muestra el reporte de Ventas.'],
  ['reportProfits', 'Reportes · Ganancias', 'Muestra el reporte de Ganancias.'],
  ['reportInvestment', 'Reportes · Inversión', 'Muestra el reporte de Inversión.'],
  ['reportPurchases', 'Reportes · Compras', 'Muestra el reporte de Compras.'],
  ['reportExpenses', 'Reportes · Gastos', 'Muestra el reporte de Gastos.'],
  ['reportInventory', 'Reportes · Inventario', 'Muestra el reporte de Inventario.'],
  ['users', 'Usuarios', 'Muestra Usuarios en el menú lateral.'],
  ['partners', 'Socios', 'Aportes y reparto de ganancias entre socios.'],
  ['payroll', 'Nómina', 'Salarios, bonos, utilidades de socios, vacaciones y solicitudes de descanso.'],
  ['campaigns', 'Publicidad y Campañas', 'Promociones y cupones de descuento enviados por correo a clientes.'],
  ['creditSettings', 'Crédito / Fiado', 'Muestra Crédito / Fiado en el menú lateral.'],
  ['freight', 'Fletes y Entregas', 'Muestra Fletes y Entregas en el menú lateral.'],
  ['units', 'Unidades de Medida', 'Muestra Unidades de Medida en el menú lateral.'],
  ['pdfDesign', 'Diseño de PDF', 'Muestra Diseño de PDF en el menú lateral.'],
  ['backups', 'Respaldo y Sincronización', 'Muestra Respaldo y Sincronización en el menú lateral.'],
]

const MODULES: [keyof ModuleFlags, string, string][] = [
  ['loyalty', 'Puntos', 'Programa de puntos para clientes.'],
  ['dualCurrency', 'Doble moneda', 'Muestra precios y totales en una segunda moneda.'],
  ['quoteConversion', 'Cotizaciones con conversión directa a venta', 'Convierte una cotización en venta con un clic o ábrela en el punto de venta.'],
  ['cod', 'Pago Contra Entrega', 'Habilita la opción Pago contra entrega en el Punto de Venta, Cotizaciones y pedidos de clientes en Compras.'],
  ['sizes', 'Tallas', 'Grupos de tallas como S, M, L, XL o calzado 38-44 para equipo de seguridad, botas y guantes.'],
  ['multiWarehouse', 'Múltiples Almacenes / Sucursales', 'Gestiona stock por almacén y traslados. Si lo desactivas, todo el stock se maneja como un solo inventario.'],
  ['macros', 'Comandos y Macros Rápidos', 'Atajos de teclado configurables y acciones de un clic en el Punto de Venta.'],
]

export function SettingsPage() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const [form, setForm] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [section, setSection] = useState<SectionId>(() => {
    const requested = new URLSearchParams(window.location.search).get('seccion')
    return SETTINGS_TABS.some((tab) => tab.id === requested) ? requested as SectionId : 'negocio'
  })
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const previewRef = useRef<HTMLDivElement>(null)
  const [appearanceTouched, setAppearanceTouched] = useState(false)
  const [moduleNotice, setModuleNotice] = useState('')
  const [logoInfo, setLogoInfo] = useState('')
  const [logoLightInfo, setLogoLightInfo] = useState('')
  const [ticketLogoInfo, setTicketLogoInfo] = useState('')
  const [drafts, setDrafts] = useState({
    taxRate: '0',
    exchangeRate: '7.8',
    loyaltyMinPurchase: '0',
    loyaltySpendStep: '10',
    loyaltyPointsPerStep: '1',
    loyaltyPointValue: '0.5',
    loyaltyExpireDays: '0',
    deliveryFee: '25',
  })
  const [dirty, setDirty] = useState(false)
  const [folioPreview, setFolioPreview] = useState<FolioPreview | null>(null)
  const [previewNow] = useState(() => Date.now())
  const hydrated = useRef(false)

  useEffect(() => {
    if (!settings || hydrated.current) return
    setForm(settings)
    setDrafts({
      taxRate: String(settings.taxRate),
      exchangeRate: String(settings.exchangeRate),
      loyaltyMinPurchase: String(settings.loyaltyMinPurchase),
      loyaltySpendStep: String(settings.loyaltySpendStep),
      loyaltyPointsPerStep: String(settings.loyaltyPointsPerStep),
      loyaltyPointValue: String(settings.loyaltyPointValue),
      loyaltyExpireDays: String(settings.loyaltyExpireDays),
      deliveryFee: String(settings.deliveryFee),
    })
    hydrated.current = true
  }, [settings])

  const allowedSections = SECTIONS.filter((item) => session.can(item.permission) && (item.id !== 'puntos' || form.modules?.loyalty) && (item.id !== 'cotizaciones' || form.modules?.quotes))
  const sectionPermission = SECTIONS.find((item) => item.id === section)?.permission
  const canEditSection = Boolean(sectionPermission && canEditSettingsTab(session.can, sectionPermission, session.admin)) || section === 'sonidos'
  useEffect(() => {
    if (!allowedSections.length) return
    if (!allowedSections.some((item) => item.id === section)) setSection(allowedSections[0].id)
  }, [allowedSections, section])

  function markDirty() {
    setDirty(true)
    setSaved(false)
  }

  function setDraft(key: keyof typeof drafts, value: string) {
    if (value !== '' && !/^\d*[.,]?\d*$/.test(value)) return
    setDrafts((current) => ({ ...current, [key]: value }))
    markDirty()
  }

  function patch(partial: Partial<AppSettings>) {
    setForm((current) => ({ ...current, ...partial }))
    markDirty()
  }

  async function handleLogo(file?: File) {
    if (!file) return
    setError('')
    try {
      const compressed = await compressLogo(file)
      const logo = await toStoredImage(compressed.blob)
      setForm((current) => ({ ...current, logo }))
      markDirty()
      setLogoInfo(`${compressed.type} · ${formatBytes(compressed.bytes)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el logotipo.')
    }
  }

  async function handleLogoLight(file?: File) {
    if (!file) return
    setError('')
    try {
      const compressed = await compressLogo(file)
      const logoLight = await toStoredImage(compressed.blob)
      setForm((current) => ({ ...current, logoLight }))
      markDirty()
      setLogoLightInfo(`${compressed.type} · ${formatBytes(compressed.bytes)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el logotipo de modo claro.')
    }
  }

  async function handleTicketLogo(file?: File) {
    if (!file) return
    setError('')
    try {
      const converted = await toThermalLogo(file)
      const ticketLogo = await toStoredImage(converted.blob)
      setForm((current) => ({ ...current, ticketLogo }))
      markDirty()
      setTicketLogoInfo(`Blanco y negro · ${formatBytes(converted.bytes)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el logotipo térmico.')
    }
  }

  const themeMode: ThemeMode = (appearanceTouched ? undefined : session.user?.theme) ?? form.themeMode ?? (isLightPalette(form.palette) ? 'light' : 'dark')
  const lightPalette: PaletteId = isLightPalette(form.palette) ? form.palette : form.lightPalette ?? 'snow'

  function applyAppearance(palette: PaletteId, light: PaletteId, mode: ThemeMode) {
    setAppearanceTouched(true)
    setForm((current) => ({ ...current, palette, lightPalette: light, themeMode: mode }))
    applyPalette(palette, light)
    applyTheme(mode)
    setError('')
    void (async () => {
      const saved = await getSettings()
      await saveStoreSettings({ ...saved, palette, lightPalette: light, themeMode: mode })
      if (session.user?.theme) await updateOwnPreferences({ theme: null })
    })().catch((err: unknown) => setError(err instanceof Error ? err.message : 'No se pudo guardar la apariencia.'))
  }

  function changePalette(palette: PaletteId) {
    const automatic = themeMode === 'auto' || themeMode === 'system'
    if (isLightPalette(palette)) {
      const dark = isLightPalette(form.palette) ? 'titanium' : form.palette
      applyAppearance(dark, palette, automatic ? themeMode : 'light')
    } else {
      applyAppearance(palette, lightPalette, automatic ? themeMode : 'dark')
    }
  }

  function changeThemeMode(mode: ThemeMode) {
    applyAppearance(isLightPalette(form.palette) ? 'titanium' : form.palette, lightPalette, mode)
  }

  function setModule(key: keyof ModuleFlags, value: boolean) {
    setForm((current) => ({
      ...current,
      modules: { ...current.modules, [key]: value },
      dualCurrency: key === 'dualCurrency' ? value : current.dualCurrency,
    }))
    setError('')
    void saveModuleFlag(key, value)
      .then(() => setModuleNotice(value ? 'Módulo activado. El cambio ya está aplicado.' : 'Módulo desactivado. El cambio ya está aplicado.'))
      .catch((err: unknown) => {
        setForm((current) => ({ ...current, modules: { ...current.modules, [key]: !value } }))
        setError(err instanceof Error ? err.message : 'No se pudo cambiar el módulo.')
      })
  }

  function changePosStyle(posStyle: PosStyle) {
    const previous = form.posStyle
    setForm((current) => ({ ...current, posStyle }))
    setError('')
    void savePosStyle(posStyle).catch((err: unknown) => {
      setForm((current) => ({ ...current, posStyle: previous }))
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el estilo del punto de venta.')
    })
  }

  async function handleSave() {
    setError('')
    setSaved(false)
    try {
      const currency = CURRENCIES.find((item) => item.code === form.currency) ?? CURRENCIES[0]
      const current = await getSettings()
      await saveStoreSettings({
        ...form,
        id: 'main',
        ticketReference: form.ticketReference ?? '',
        pdf: current.pdf,
        pdfByKind: current.pdfByKind,
        backupContinuous: current.backupContinuous,
        autoSync: current.autoSync,
        backupOnExit: current.backupOnExit,
        backupEvery: current.backupEvery,
        backupUnit: current.backupUnit,
        syncSchedule: current.syncSchedule,
        locale: currency.locale,
        taxRate: Math.max(0, parseMoney(drafts.taxRate)),
        loyaltySpendStep: Math.max(0, parseMoney(drafts.loyaltySpendStep)),
        loyaltyPointsPerStep: Math.max(0, parseMoney(drafts.loyaltyPointsPerStep)),
        loyaltyPointValue: Math.max(0, parseMoney(drafts.loyaltyPointValue)),
        loyaltyMinPurchase: Math.max(0, parseMoney(drafts.loyaltyMinPurchase)),
        loyaltyExpireDays: Math.max(0, Math.floor(parseMoney(drafts.loyaltyExpireDays))),
        exchangeRate: Math.max(0, parseMoney(drafts.exchangeRate)),
        deliveryFee: Math.max(0, parseMoney(drafts.deliveryFee)),
        dualCurrency: Boolean(form.modules?.dualCurrency),
      })
      applyPalette(form.palette, form.lightPalette)
      setSaved(true)
      setDirty(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración.')
    }
  }

  const money = (value: number) => formatMoney(value, form.locale, form.currency)
  const ticket = { ...DEFAULT_TICKET, ...form.ticket }
  const step = parseMoney(drafts.loyaltySpendStep)
  const perStep = parseMoney(drafts.loyaltyPointsPerStep)
  const pointValue = parseMoney(drafts.loyaltyPointValue)
  const minPurchase = parseMoney(drafts.loyaltyMinPurchase)
  const expireDays = Math.max(0, Math.floor(parseMoney(drafts.loyaltyExpireDays)))
  const sampleSpend = Math.max(step * 10, minPurchase)
  const samplePoints = loyaltyEarned(sampleSpend, step, perStep, minPurchase)
  const liveRate = form.taxEnabled ? Math.max(0, parseMoney(drafts.taxRate)) : 0
  const live: AppSettings = { ...form, folio: folioPreview?.folio ?? settings?.folio, exchangeRate: parseMoney(drafts.exchangeRate), dualCurrency: Boolean(form.modules?.dualCurrency), taxRate: liveRate, loyaltyExpireDays: expireDays }
  const sampleSubtotal = 180
  const sampleTax = applyTax(sampleSubtotal, liveRate, form.taxMode)
  const sampleSale: Sale = {
    id: folioPreview?.id ?? (Array.isArray(settings?.folio?.segments) ? settings.folio.segments.at(-1)?.fromId : undefined) ?? 128,
    createdAt: previewNow,
    cashierName: session.user?.name ?? 'Administrador',
    customerId: 1,
    customerName: 'Cliente de ejemplo',
    items: [{ productId: 1, barcode: '1', name: 'Martillo de uña', qty: 1, unitPrice: sampleSubtotal, purchasePrice: 0, priceMode: 'public', unitLabel: 'Unidad' }],
    subtotal: sampleSubtotal,
    discountMode: 'amount',
    discountValue: 0,
    discountAmount: 0,
    taxRate: liveRate,
    taxMode: form.taxMode,
    taxAmount: sampleTax.taxAmount,
    total: sampleTax.total,
    paymentMethod: 'cash',
    amountPaid: sampleTax.total,
    change: 0,
    pointsEarned: loyaltyEarned(sampleTax.total, step, perStep, minPurchase),
    pointsBalance: 12 + loyaltyEarned(sampleTax.total, step, perStep, minPurchase),
    pointsValidDays: expireDays,
    secondaryCurrency: live.modules?.dualCurrency && live.exchangeRate > 0 ? live.secondaryCurrency : undefined,
    secondaryTotal: live.modules?.dualCurrency && live.exchangeRate > 0 ? toSecondary(sampleTax.total, live.exchangeRate) : undefined,
    syncStatus: 'pending',
  }

  const wide = section === 'macros' || section === 'modulos' || section === 'correo' || section === 'archivo' || section === 'sonidos'

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
        <h2 className="mt-1 text-3xl font-semibold">Configuración</h2>
        <p className="mt-1 text-sm text-slate-400">Cada ajuste incluye un ejemplo de uso. Guarda al terminar.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {allowedSections.map((item) => (
          <button key={item.id} type="button" onClick={() => setSection(item.id)} className={`rounded-full px-3 py-2 text-sm ${section === item.id ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>
            {item.label}
          </button>
        ))}
      </div>

      <div className={`grid gap-4 ${wide ? '' : 'xl:grid-cols-[1.1fr_0.9fr]'}`}>
        <section className="glass min-w-0 rounded-3xl p-5">
          {canEditSection ? null : <p className="mb-3 rounded-2xl bg-white/5 px-3 py-2 text-sm text-slate-400">Solo lectura: tu usuario no puede modificar la configuración.</p>}
          <fieldset disabled={!canEditSection} className="min-w-0">
          {section === 'negocio' ? (
            <div className="grid gap-3">
              <div className="flex items-center gap-3">
                <StoreLogo logo={form.logo} name={form.storeName} className="h-14 w-14" />
                <label className="cursor-pointer rounded-2xl bg-white/10 px-3 py-2 text-sm">
                  Logotipo Principal del Negocio (A color)
                  <input type="file" accept="image/*" className="hidden" onChange={(event) => void handleLogo(event.target.files?.[0])} />
                </label>
              </div>
              {logoInfo ? <p className="text-xs text-slate-400">{logoInfo}</p> : null}
              <div className="flex items-center gap-3">
                <StoreLogo logo={form.logoLight || form.logo} name={form.storeName} className="h-14 w-14" />
                <label className="cursor-pointer rounded-2xl bg-white/10 px-3 py-2 text-sm">
                  Logotipo para Modo Claro / Día
                  <input type="file" accept="image/*" className="hidden" onChange={(event) => void handleLogoLight(event.target.files?.[0])} />
                </label>
              </div>
              {logoLightInfo ? <p className="text-xs text-slate-400">{logoLightInfo}</p> : <p className="text-xs text-slate-400">Opcional. Se usa en la barra superior y en el acceso cuando el sistema está en modo claro. Si no lo cargas, se usa el logotipo principal.</p>}
              <Field label="Nombre de la ferretería" help="Así aparece en el ticket y en el PDF. Ejemplo: Ferretería El Tornillo.">
                <input value={form.storeName} onChange={(event) => patch({ storeName: event.target.value })} className="field" placeholder="Mi Negocio" />
              </Field>
              <Field label="Lema" help="Una línea corta bajo el nombre. Ejemplo: Todo para tu obra.">
                <input value={form.storeTagline} onChange={(event) => patch({ storeTagline: event.target.value })} className="field" placeholder="Todo para tu obra" />
              </Field>
              <Field label="Dirección" help="Se imprime en el ticket. Ejemplo: 5a avenida 12-40, zona 1.">
                <input value={form.storeAddress} onChange={(event) => patch({ storeAddress: event.target.value })} className="field" placeholder="Dirección: Calle Principal, Zona 1" />
              </Field>
              <Field label="Teléfono" help="Opcional. Si lo registras, aparece en el encabezado del ticket y del PDF. Ejemplo: 5555 1234.">
                <input value={form.storePhone} onChange={(event) => patch({ storePhone: event.target.value })} className="field" placeholder="Tel. 0000-0000" />
              </Field>
              <Field label="RUC / NIT / RFC" help="Identificación fiscal del negocio. Déjalo vacío si todavía no lo usas en el ticket.">
                <input value={form.taxId} onChange={(event) => patch({ taxId: event.target.value })} className="field" placeholder="NIT / RFC" />
              </Field>
              <Field label="Costo de flete" help="Monto que se suma por defecto en el POS al elegir Envío a domicilio. El cajero puede ajustarlo en cada venta. Ejemplo: 25.">
                <input value={drafts.deliveryFee} onChange={(event) => setDraft('deliveryFee', event.target.value)} className="field" inputMode="decimal" />
              </Field>
              <WeightUnitSetting />
            </div>
          ) : null}

          {section === 'monedas' ? (
            <div className="grid gap-3">
              <Field label="Moneda principal" help="Todos los precios se guardan en esta moneda. Ejemplo: si cobras en quetzales, elige Quetzal (GTQ).">
                <select
                  value={form.currency}
                  onChange={(event) => {
                    const currency = CURRENCIES.find((item) => item.code === event.target.value) ?? CURRENCIES[0]
                    patch({ currency: currency.code, locale: currency.locale })
                  }}
                  className="field"
                >
                  {CURRENCIES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
                </select>
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={Boolean(form.modules?.dualCurrency)} onChange={(event) => setModule('dualCurrency', event.target.checked)} />
                Uso de 2 monedas
              </label>
              <p className="text-xs text-slate-500">Ejemplo: la venta se cobra en quetzales y el ticket también muestra el equivalente en dólares.</p>
              {form.modules?.dualCurrency ? (
                <>
                  <Field label="Segunda moneda" help="La moneda de referencia. Ejemplo: Dólar (USD).">
                    <select value={form.secondaryCurrency} onChange={(event) => patch({ secondaryCurrency: event.target.value })} className="field">
                      {CURRENCIES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Tasa de cambio del día" help={`Cuántas unidades de ${form.currency} equivalen a 1 ${form.secondaryCurrency}. Ejemplo: si 1 dólar vale 7.80 quetzales, escribe 7.80.`}>
                    <input value={drafts.exchangeRate} onChange={(event) => setDraft('exchangeRate', event.target.value)} className="field" inputMode="decimal" />
                  </Field>
                </>
              ) : null}
              <Switch label="Activar impuestos" help="Apágalo si tu negocio no cobra impuestos. Las ventas y cotizaciones se calcularán sin impuesto." checked={form.taxEnabled} onChange={(taxEnabled) => patch({ taxEnabled })} />
              {form.taxEnabled ? (
                <>
                  <Field label="Impuesto %" help="Porcentaje de IGV, IVA o el impuesto de tu país. Ejemplo: 12.">
                    <input value={drafts.taxRate} onChange={(event) => setDraft('taxRate', event.target.value)} className="field" inputMode="decimal" />
                  </Field>
                  <div className="flex rounded-full bg-white/5 p-1 text-sm">
                    {([['additional', 'Adicional'], ['included', 'Incluido']] as [TaxMode, string][]).map(([mode, label]) => (
                      <button key={mode} type="button" onClick={() => patch({ taxMode: mode })} className={`flex-1 rounded-full px-3 py-2 ${form.taxMode === mode ? 'bg-cyan-400 text-slate-950' : ''}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-slate-400">
                    Impuesto adicional: el precio de Q100 se cobra Q112 si el impuesto es 12%. El cliente paga el precio más el impuesto.
                    Impuesto incluido: el precio de Q100 ya trae el impuesto. El ticket desglosa cuánto de esos Q100 corresponde al impuesto, y el total sigue siendo Q100.
                  </p>
                  <Switch
                    label="Cobrar impuesto solo si el cliente tiene RUC/NIT/RFC registrado (si es consumidor final sin RFC, no sumar impuesto)"
                    help="El RUC/NIT/RFC se registra en la ficha de cada cliente. Las ventas sin cliente o con clientes sin ese dato no llevan impuesto."
                    checked={form.taxOnlyWithTaxId}
                    onChange={(taxOnlyWithTaxId) => patch({ taxOnlyWithTaxId })}
                  />
                </>
              ) : null}
            </div>
          ) : null}

          {section === 'puntos' ? (
            <div className="grid gap-4">
              <div className="rounded-2xl bg-cyan-400/10 p-3 text-sm">
                <p className="font-semibold">Así funciona tu programa de puntos</p>
                <p className="mt-1 text-slate-300">
                  {step > 0 && perStep > 0
                    ? `Por cada ${money(step)} que gaste, el cliente gana ${perStep} ${perStep === 1 ? 'punto' : 'puntos'}. Una compra de ${money(sampleSpend)} le da ${samplePoints} puntos, que valen ${money(samplePoints * pointValue)} de descuento.`
                    : 'Indica cuánto debe gastar el cliente y cuántos puntos gana para empezar a otorgarlos.'}
                  {minPurchase > 0 ? ` Solo aplica a compras desde ${money(minPurchase)}.` : ''}
                  {expireDays > 0 ? ` Los puntos duran ${expireDays} días.` : ' Los puntos no vencen.'}
                </p>
              </div>
              <Field label="Compra mínima para ganar puntos" help={`Si la compra es menor a esta cantidad, el cliente no gana puntos. Escribe 0 para dar puntos en todas las compras. Ejemplo: con ${money(50)}, una compra de ${money(40)} no gana puntos.`}>
                <input value={drafts.loyaltyMinPurchase} onChange={(event) => setDraft('loyaltyMinPurchase', event.target.value)} className="field" inputMode="decimal" />
              </Field>
              <Field label="Por cada cuánto dinero se ganan puntos" help="Es la cantidad de dinero que el cliente debe gastar para recibir puntos. Ejemplo: si escribes 10, cada 10 de compra cuenta como una oportunidad de ganar puntos.">
                <input value={drafts.loyaltySpendStep} onChange={(event) => setDraft('loyaltySpendStep', event.target.value)} className="field" inputMode="decimal" />
              </Field>
              <Field label="Cuántos puntos gana cada vez" help={`Puntos que recibe el cliente por cada ${money(step)} de compra. Ejemplo: escribe 1 para dar 1 punto por cada ${money(step)}.`}>
                <input value={drafts.loyaltyPointsPerStep} onChange={(event) => setDraft('loyaltyPointsPerStep', event.target.value)} className="field" inputMode="decimal" />
              </Field>
              <Field label="Cuánto vale 1 punto al usarlo" help={`Dinero que se descuenta por cada punto que el cliente usa. Ahora 10 puntos equivalen a ${money(pointValue * 10)} de descuento.`}>
                <input value={drafts.loyaltyPointValue} onChange={(event) => setDraft('loyaltyPointValue', event.target.value)} className="field" inputMode="decimal" />
              </Field>
              <Field label="Cuántos días duran los puntos" help={`Días que el cliente tiene para usar sus puntos. Cada nueva compra reinicia el plazo. Escribe 0 si no vencen. En el ticket se verá al pie, debajo del total${expireDays > 0 ? `: "${pointsValidity(expireDays)}"` : ''}.`}>
                <input value={drafts.loyaltyExpireDays} onChange={(event) => setDraft('loyaltyExpireDays', event.target.value)} className="field" inputMode="numeric" />
              </Field>
            </div>
          ) : null}

          {section === 'ticket' ? (
            <div className="grid gap-3">
              {session.can('settingsTicket') ? <FolioSettingsPanel onPreview={setFolioPreview} /> : null}
              <h3 className="font-semibold">Diseño de Ticket (80/58mm)</h3>
              <div className="flex items-center gap-3">
                <StoreLogo logo={form.ticketLogo} name={form.storeName} className="h-16 w-16" fallback thermal />
                <label className="cursor-pointer rounded-2xl bg-white/10 px-3 py-2 text-sm">
                  Logotipo para Ticket Térmico (Blanco y Negro)
                  <input type="file" accept="image/*" className="hidden" onChange={(event) => void handleTicketLogo(event.target.files?.[0])} />
                </label>
              </div>
              {ticketLogoInfo ? <p className="text-xs text-slate-400">{ticketLogoInfo}</p> : <p className="text-xs text-slate-400">Se convierte a blanco y negro con contraste alto para impresoras térmicas de 80 mm y 58 mm. El logotipo a color sigue usándose en la barra, el inicio de sesión y los PDF.</p>}
              <div className="flex rounded-full bg-white/5 p-1 text-sm">
                {([80, 58] as TicketWidth[]).map((width) => (
                  <button key={width} type="button" onClick={() => patch({ ticketWidth: width })} className={`flex-1 rounded-full px-3 py-2 ${form.ticketWidth === width ? 'bg-cyan-400 text-slate-950' : ''}`}>
                    Ticket {width} mm
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-400">80 mm es el rollo ancho de mostrador. 58 mm es el rollo angosto de impresoras portátiles. Lo que ves en la vista previa es exactamente lo que se imprime.</p>
              <Field label="Referencia al pie del ticket" help="Mensaje adicional que aparece únicamente al pie del ticket. Ejemplo: No olvides utilizar tus puntos, válidos por 90 días.">
                <input value={form.ticketReference ?? ''} onChange={(event) => patch({ ticketReference: event.target.value })} className="field" />
              </Field>
              <Field label="Pie del ticket" help="Mensaje final. Ejemplo: Gracias por su compra. Cambios con ticket en 7 días.">
                <input value={form.ticketFooter} onChange={(event) => patch({ ticketFooter: event.target.value })} className="field" />
              </Field>
              <p className="mt-1 text-sm font-medium">Datos visibles en el ticket</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {([
                  ['showLogo', 'Logo'],
                  ['showPhone', 'Teléfono'],
                  ['showSeller', 'Vendedor'],
                  ['showCustomer', 'Cliente'],
                  ['showTax', 'Impuesto'],
                  ['showPoints', 'Puntos'],
                  ['showBarcode', 'Código de barras'],
                  ['showTagline', 'Lema'],
                  ['showAddress', 'Dirección'],
                ] as [keyof TicketDesign, string][]).map(([key, label]) => (
                  <Switch key={key} label={label} checked={ticket[key]} onChange={(value) => patch({ ticket: { ...ticket, [key]: value } })} />
                ))}
              </div>
              {ticket.showTax && liveRate === 0 ? <p className="text-xs text-slate-400">El impuesto se mostrará cuando configures un porcentaje mayor a 0 en Monedas e impuestos.</p> : null}
              <section className="rounded-2xl bg-white/5 p-4" aria-label="Comportamiento de Impresión por Movimiento">
                <h3 className="font-semibold">Comportamiento de Impresión por Movimiento</h3>
                <p className="mt-1 text-xs text-slate-400">Elige para cada operación si el ticket sale solo, si se pregunta antes, o si se guarda sin imprimir.</p>
                <div className="mt-3 grid gap-3">
                  {PRINT_OPERATIONS.map((operation) => (
                    <label key={operation.id} className="block text-xs text-slate-400">
                      {operation.label}
                      <select
                        aria-label={operation.label}
                        value={printMode(form, operation.id)}
                        onChange={(event) => patch({ printRules: { ...form.printRules, [operation.id]: event.target.value as PrintMode } })}
                        className="field mt-1"
                      >
                        {PRINT_MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              </section>
              <h3 className="mt-2 font-semibold">Cajón de dinero</h3>
              <Switch
                label="Abrir cajón de dinero automáticamente al realizar una venta en efectivo"
                help="Si la venta, el abono o el gasto es en efectivo, el cajón se abre aunque no se imprima el ticket, para poder dar vuelto o guardar el dinero."
                checked={Boolean(form.cashDrawerAuto)}
                onChange={(cashDrawerAuto) => patch({ cashDrawerAuto })}
              />
              {form.cashDrawerAuto && !drawerReady(form) ? <p className="text-xs text-orange-300">La impresión del navegador no puede abrir el cajón. Elige una conexión USB, serie o Bluetooth en el asistente de impresora.</p> : null}
              <PrinterWizard settings={live} onChange={(printer) => patch({ printer })} getPreview={() => previewRef.current?.querySelector('article') ?? null} />
            </div>
          ) : null}

          {section === 'cotizaciones' ? (
            <div className="grid gap-4">
              <div>
                <h3 className="font-semibold">Nota comercial de cotizaciones</h3>
                <p className="mt-1 text-xs text-slate-400">Aparece al pie del PDF de cotización, del ticket impreso y del mensaje de WhatsApp.</p>
              </div>
              <Switch label="Mostrar nota en el PDF de cotización" help="Desactívalo para enviar cotizaciones sin esta nota." checked={form.showQuoteNote !== false} onChange={(showQuoteNote) => patch({ showQuoteNote })} />
              <Field label="Texto de la nota" help="Ejemplo: vigencia de precios y condiciones de disponibilidad.">
                <textarea rows={4} maxLength={400} value={quoteNoteText(form)} disabled={form.showQuoteNote === false} onChange={(event) => patch({ quoteNote: event.target.value })} className="field disabled:opacity-50" />
              </Field>
              <button type="button" disabled={form.showQuoteNote === false || quoteNoteText(form) === DEFAULT_QUOTE_NOTE} onClick={() => patch({ quoteNote: DEFAULT_QUOTE_NOTE })} className="justify-self-start rounded-xl bg-white/10 px-3 py-2 text-xs disabled:opacity-40">Restablecer texto</button>
            </div>
          ) : null}


          {section === 'pos' ? (
            <div className="grid gap-4">
              <div>
                <h3 className="font-semibold">Herramientas avanzadas del POS</h3>
                <p className="mt-1 text-xs text-slate-400">Cada cambio se aplica de inmediato en el Punto de Venta.</p>
                <div className="mt-3 grid gap-2">
                  <Switch label="Activar herramientas avanzadas del POS" help="Interruptor general para calculadora, carritos en espera, envíos y más vendidos." checked={Boolean(form.modules?.posAdvanced)} onChange={(value) => setModule('posAdvanced', value)} />
                  {([
                    ['posCalculator', 'Calculadora', 'Calculadora rápida en la barra del Punto de Venta.'],
                    ['posHeldCarts', 'Carritos en espera', 'Pausa una venta y recupérala después.'],
                    ['posDelivery', 'Envíos', 'Opción de envío a domicilio con costo de flete.'],
                    ['posBestSellers', 'Más vendidos', 'Productos más vendidos del día, la semana o el mes sobre el catálogo.'],
                  ] as [keyof ModuleFlags, string, string][]).map(([key, label, help]) => (
                    <Switch key={key} label={label} help={help} checked={Boolean(form.modules?.posAdvanced && form.modules[key])} disabled={!form.modules?.posAdvanced} onChange={(value) => setModule(key, value)} />
                  ))}
                  <Switch label="Barra de categorías" help="Muestra las categorías sobre el catálogo para filtrar productos con un clic." checked={Boolean(form.modules?.posCategories)} onChange={(value) => setModule('posCategories', value)} />
                </div>
                {moduleNotice ? <p className="mt-2 text-xs text-cyan-200" role="status">{moduleNotice}</p> : null}
              </div>
              <div>
                <h3 className="mb-2 font-semibold">Estilo del carrito</h3>
                <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Estilo del carrito">
                  {POS_STYLES.map((style) => (
                    <button key={style.id} type="button" aria-pressed={form.posStyle === style.id} onClick={() => changePosStyle(style.id)} className={`rounded-2xl px-3 py-3 text-left ${form.posStyle === style.id ? 'bg-cyan-400/15 ring-1 ring-cyan-400/40' : 'bg-white/5'}`}>
                      <span className="block text-sm font-medium">{style.label}</span>
                      <span className="mt-1 block text-xs text-slate-400">{style.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {section === 'correo' && session.can('settingsCorreo') ? <EmailSettingsPanel /> : null}

          {section === 'macros' ? <MacroSettingsPanel enabled={Boolean(form.modules?.macros)} onToggle={(value) => setModule('macros', value)} /> : null}

          {section === 'apariencia' ? (
            <div>
              <p className="mb-2 text-sm font-medium">Modo de tema</p>
              <p className="mb-3 text-xs text-slate-400">Se aplica y se guarda de inmediato. El modo automático día/noche usa tu paleta clara de 6:00 a 18:00 y tu paleta oscura por la noche.</p>
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Modo de tema">
                {THEME_OPTIONS.map((option) => (
                  <button key={option.id} type="button" role="radio" aria-checked={themeMode === option.id} onClick={() => changeThemeMode(option.id)} className={`rounded-2xl px-3 py-3 text-left ${themeMode === option.id ? 'bg-cyan-400/15 ring-1 ring-cyan-400/50' : 'bg-white/5'}`}>
                    <span className="block text-sm font-medium">{option.id === 'auto' ? 'Automático día/noche' : option.label}</span>
                    <span className="mt-0.5 block text-xs text-slate-400">{option.hint}</span>
                  </button>
                ))}
              </div>
              {([
                ['Paletas claras', PALETTES.filter((item) => item.light)],
                ['Temas oscuros', PALETTES.filter((item) => !item.light)],
              ] as [string, Palette[]][]).map(([title, list]) => (
                <div key={title} className="mt-6">
                  <p className="mb-2 text-sm font-medium">{title}</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {list.map((palette) => {
                      const selected = palette.light ? lightPalette === palette.id : form.palette === palette.id
                      return (
                        <button key={palette.id} type="button" aria-pressed={selected} onClick={() => changePalette(palette.id)} className={`flex items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm ${selected ? 'bg-cyan-400/15 ring-1 ring-cyan-400/50' : 'bg-white/5'}`}>
                          <span aria-hidden className="flex h-9 w-12 shrink-0 items-end gap-1 rounded-lg p-1.5 ring-1 ring-black/10" style={{ background: palette.background }}>
                            <span className="h-3 w-3 rounded-full" style={{ background: palette.accent }} />
                            <span className="h-3 w-3 rounded-full" style={{ background: palette.warm }} />
                          </span>
                          {palette.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {section === 'archivo' && session.can('settingsArchivo') ? <SalesArchivePanel /> : null}

          {section === 'sonidos' && session.can('settingsSonidos') ? (
            <SoundSettingsPanel
              sounds={form.sounds}
              canConfigure={session.can('settingsSonidos') || session.can('adminEdit')}
              onChange={(sounds) => setForm((current) => ({ ...current, sounds }))}
            />
          ) : null}

          {section === 'modulos' && session.can('settingsModulos') ? (
            <div className="grid gap-4">
              <div>
                <h3 className="font-semibold">Menús del panel lateral</h3>
                <p className="mt-1 text-xs text-slate-400">Enciende o apaga cualquier menú. El cambio se sincroniza con la nube y se aplica en todos los dispositivos del negocio.</p>
                <div className="mt-3 grid gap-2 lg:grid-cols-2">
                  {MENU_MODULES.map(([key, label, help]) => (
                    <Switch key={key} label={label} help={help} checked={form.modules?.[key] !== false} disabled={(key.startsWith('report') && key !== 'reports' && form.modules?.reports === false) || (key === 'warehouses' && form.modules?.multiWarehouse === false)} onChange={(value) => setModule(key, value)} />
                  ))}
                </div>
                <h3 className="mt-6 font-semibold">Funciones adicionales</h3>
                <p className="mt-1 text-xs text-slate-400">Apaga lo que tu negocio no usa. Cada cambio se aplica de inmediato en menús, formularios y tablas.</p>
                <div className="mt-3 grid gap-2 lg:grid-cols-2">
                  {MODULES.map(([key, label, help]) => (
                    <Switch key={key} label={label} help={help} checked={Boolean(form.modules?.[key])} disabled={key === 'quoteConversion' && !form.modules?.quotes} onChange={(value) => setModule(key, value)} />
                  ))}
                </div>
                {moduleNotice ? <p className="mt-2 text-xs text-cyan-200" role="status">{moduleNotice}</p> : null}
              </div>
            </div>
          ) : null}

          </fieldset>
          {error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
          {!canEditSection || section === 'pos' || section === 'macros' || section === 'correo' || section === 'archivo' || section === 'sonidos' || (section === 'modulos' && !dirty) ? null : <button type="button" onClick={() => void handleSave()} className="mt-4 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950">Guardar configuración</button>}
          {dirty ? <p className="mt-2 text-sm text-orange-300">Hay cambios sin guardar.</p> : null}
          {saved ? <p role="status" className="mt-2 text-sm text-cyan-200">Configuración guardada en este dispositivo.</p> : null}
        </section>

        {wide ? null : <section className="glass self-start rounded-3xl p-5 xl:sticky xl:top-28">
          <h3 className="text-lg font-semibold">Vista previa en vivo {section === 'cotizaciones' ? 'de la cotización' : 'del ticket'}</h3>
          <p className="mt-1 text-sm text-slate-400">Se actualiza con los datos actuales, aunque todavía no hayas guardado.</p>
          <div ref={previewRef} className="mt-4 rounded-2xl bg-slate-200/90 p-3 sm:p-4">
            {section === 'cotizaciones' ? <PdfPreview data={sampleFor(live, 'quote')} settings={live} /> : <TicketPaper sale={sampleSale} settings={live} width={form.ticketWidth} />}
          </div>
        </section>}
      </div>
    </div>
  )
}

function Field({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-slate-300">{label}</span>
      {children}
      <span className="mt-1 block text-xs text-slate-400">{help}</span>
    </label>
  )
}
