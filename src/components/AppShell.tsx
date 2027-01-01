import { startMailNotifications } from '../db/mail'
import { APP_VERSION } from '../lib/version'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Boxes,
  CalendarClock,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShoppingCart,
  Tags,
  Truck,
  UserRound,
  Users,
  Wallet,
  Warehouse,
  Wifi,
  WifiOff,
  X,
  Handshake,
  PackageCheck,
  ShieldCheck,
  Landmark,
  DatabaseBackup,
  CreditCard,
  FileCog,
  Route,
  Ruler,
  HandCoins,
  Megaphone,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { db, getOpenShift, getSettings } from '../db/database'
import { syncNow } from '../db/sync'
import { startRealtimeSync } from '../db/realtime'
import { clearCloudChanges, cloudChangesPending, subscribeCloudChanges } from '../db/cloudNotice'
import { startAutoBackup } from '../db/autoBackup'
import { useOnline } from '../hooks/useOnline'
import { commandForKey, dispatchCommand, keyCombo, macroSettings, queueCommand, shortcutFor } from '../lib/macros'
import { applyPalette, applyTheme } from '../lib/palette'
import { installPrintLayout } from '../lib/printer'
import { hasCloudSession } from '../lib/cloudAuth'
import { isSupabaseConfigured } from '../lib/supabase'
import type { Permission } from '../types'
import { AccountTabs, type AccountTab } from './AccountTabs'
import { CloudAuthDialog } from './CloudAuthDialog'
import { UserAvatar } from './ProfilePanel'
import { StockAlertBar, StockBell } from './StockStatus'
import { useStockAlerts } from '../hooks/useStockAlerts'
import { StoreLogo } from './StoreLogo'
import { UpdateBanner } from './UpdateBanner'

const sections: {
  title: string
  links: { to: string; label: string; icon: typeof ShoppingCart; permission?: Permission; adminOnly?: boolean }[]
}[] = [
  {
    title: 'Ventas',
    links: [
      { to: '/caja', label: 'Punto de venta', icon: ShoppingCart, permission: 'pos' },
      { to: '/ventas', label: 'Ventas', icon: History, permission: 'sales' },
      { to: '/cotizaciones', label: 'Cotizaciones', icon: FileText, permission: 'quotes' },
      { to: '/entregas', label: 'Entregas por partes', icon: PackageCheck, permission: 'salesDeliveries' },
      { to: '/devoluciones', label: 'Devoluciones y garantías', icon: ShieldCheck, permission: 'sales' },
      { to: '/turnos', label: 'Caja y turnos', icon: Wallet, permission: 'cash' },
    ],
  },
  {
    title: 'Inventario',
    links: [
      { to: '/almacenes', label: 'Almacén', icon: Warehouse, permission: 'warehouses' },
      { to: '/inventario', label: 'Productos', icon: Package, permission: 'inventory' },
      { to: '/categorias', label: 'Categorías', icon: Tags, permission: 'categories' },
      { to: '/vencimientos', label: 'Vencimientos', icon: CalendarClock, permission: 'inventory' },
    ],
  },
  {
    title: 'Compras',
    links: [{ to: '/compras', label: 'Compras', icon: Truck, permission: 'purchases' }],
  },
  {
    title: 'Clientes',
    links: [{ to: '/clientes', label: 'Clientes', icon: UserRound, permission: 'clients' }],
  },
  {
    title: 'Reportes',
    links: [
      { to: '/', label: 'Resumen', icon: LayoutDashboard, permission: 'reportSummary' },
      { to: '/reportes/ventas', label: 'Ventas', icon: History, permission: 'reportSales' },
      { to: '/reportes/ganancias', label: 'Ganancias', icon: LayoutDashboard, permission: 'reportProfits' },
      { to: '/reportes/inversion', label: 'Inversión', icon: Landmark, permission: 'reportInvestment' },
      { to: '/reportes/compras', label: 'Compras', icon: Truck, permission: 'reportPurchases' },
      { to: '/reportes/gastos', label: 'Gastos', icon: Wallet, permission: 'reportExpenses' },
      { to: '/reportes/inventario', label: 'Inventario', icon: Boxes, permission: 'reportInventory' },
    ],
  },
  {
    title: 'Administración',
    links: [
      { to: '/usuarios', label: 'Usuarios', icon: Users, permission: 'users' },
      { to: '/socios', label: 'Socios', icon: Handshake, adminOnly: true },
      { to: '/nomina', label: 'Nómina', icon: HandCoins, permission: 'payroll' },
      { to: '/campanas', label: 'Publicidad y Campañas', icon: Megaphone, permission: 'campaigns' },
      { to: '/creditos', label: 'Crédito / Fiado', icon: CreditCard, permission: 'creditSettings' },
      { to: '/fletes', label: 'Fletes y Entregas', icon: Route, permission: 'freight' },
      { to: '/unidades', label: 'Unidades de Medida', icon: Ruler, permission: 'units' },
      { to: '/diseno-pdf', label: 'Diseño de PDF', icon: FileCog, permission: 'settings' },
      { to: '/respaldos', label: 'Respaldo y Sincronización', icon: DatabaseBackup, adminOnly: true },
      { to: '/configuracion', label: 'Configuración', icon: Settings, permission: 'settings' },
    ],
  },
]

export function AppShell() {
  const online = useOnline()
  const navigate = useNavigate()
  const location = useLocation()
  const posMode = location.pathname === '/caja'
  const session = useSession()
  const pending = useLiveQuery(() => db.syncQueue.count(), [], 0)
  const syncError = useLiveQuery(async () => (await db.syncQueue.filter((item) => Boolean(item.lastError)).first())?.lastError ?? '', [], '')
  const settings = useLiveQuery(() => getSettings())
  const shift = useLiveQuery(() => getOpenShift())
  const [syncMessage, setSyncMessage] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [cloudChanges, setCloudChanges] = useState(cloudChangesPending())
  const [cloudAuthOpen, setCloudAuthOpen] = useState(false)
  const [exitNotice, setExitNotice] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [accountTab, setAccountTab] = useState<AccountTab>('perfil')
  const stockAlerts = useStockAlerts()
  const showStockAlerts = session.can('inventory') || session.can('pos') || session.can('purchases')

  const visibleSections = useMemo(
    () =>
      sections
        .map((section) => ({
          ...section,
          links: section.links.filter((link) => {
            if (link.to === '/almacenes' && settings?.modules?.multiWarehouse === false) return false
            if (link.to === '/vencimientos' && settings?.modules?.expirations === false) return false
            if (link.to === '/cotizaciones' && settings?.modules?.quotes === false) return false
            if (link.to === '/socios' && settings?.modules?.partners === false) return false
            if (link.to === '/nomina' && settings?.modules?.payroll === false) return false
            if (link.to === '/entregas' && settings?.modules?.partialDelivery === false) return false
            if (link.to === '/devoluciones' && (settings?.modules?.returns === false || !(session.can('salesReturns') || session.can('salesWarranties')))) return false
            if (link.to === '/respaldos') return session.admin || session.can('systemReset')
            if (link.adminOnly) return session.admin
            if (link.permission) return session.can(link.permission)
            return true
          }),
        }))
        .filter((section) => section.links.length > 0),
    [session, settings?.modules],
  )

  const palette = settings?.palette
  const lightPalette = settings?.lightPalette
  useEffect(() => {
    if (palette) applyPalette(palette, lightPalette)
  }, [palette, lightPalette])

  const theme = session.user?.theme ?? settings?.themeMode
  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'auto' && theme !== 'system') return () => applyTheme(undefined)
    const refresh = () => applyTheme(theme)
    const timer = window.setInterval(refresh, 60_000)
    const media = window.matchMedia('(prefers-color-scheme: light)')
    media.addEventListener('change', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      media.removeEventListener('change', refresh)
      document.removeEventListener('visibilitychange', refresh)
      applyTheme(undefined)
    }
  }, [theme])

  useEffect(() => installPrintLayout(), [])

  useEffect(() => {
    if (!profileOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [profileOpen])

  useEffect(() => startAutoBackup((result) => setSyncMessage(result.message), () => setExitNotice(true)), [])
  useEffect(() => startRealtimeSync(), [])
  useEffect(() => subscribeCloudChanges(setCloudChanges), [])
  useEffect(() => startMailNotifications(), [])

  const macrosOn = settings?.modules?.macros !== false
  const macroConfig = useMemo(() => macroSettings({ macros: settings?.macros }), [settings?.macros])
  const posKey = macrosOn ? shortcutFor(macroConfig, 'newSale') : 'F1'
  const historyKey = macrosOn ? shortcutFor(macroConfig, 'history') : 'F2'

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && event.target.dataset.shortcutCapture !== undefined) return
      if (macrosOn) {
        const command = commandForKey(macroConfig, keyCombo(event))
        if (!command) return
        if (command === 'history') {
          if (!session.can('sales')) return
          event.preventDefault()
          navigate('/ventas')
          return
        }
        if (!session.can('pos')) return
        if (posMode) {
          event.preventDefault()
          if (!event.repeat) dispatchCommand(command)
          return
        }
        if (command === 'newSale' || command === 'search' || command === 'calculator' || command === 'newCustomer') {
          event.preventDefault()
          if (command !== 'newSale') queueCommand(command)
          navigate('/caja')
        }
        return
      }
      if (event.key === 'F1' && session.can('pos')) {
        event.preventDefault()
        navigate('/caja')
      }
      if (event.key === 'F2' && session.can('sales')) {
        event.preventDefault()
        navigate('/ventas')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, session, macrosOn, macroConfig, posMode])

  async function handleSync() {
    if (!(await hasCloudSession())) {
      setCloudAuthOpen(true)
      setSyncMessage('La sincronización en la nube pide una sesión de Supabase.')
      return
    }
    setSyncing(true)
    setSyncMessage('Sincronizando...')
    try {
      const result = await syncNow()
      if (result.ok) clearCloudChanges()
      setSyncMessage(result.message)
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : 'No se pudo sincronizar.')
    } finally {
      setSyncing(false)
    }
  }

  const pendingCount = pending ?? 0
  const needsSync = pendingCount > 0 || cloudChanges
  const statusLabel = !online
    ? 'Sin internet'
    : cloudChanges
      ? 'Cambios en nube · Tocar para sincronizar'
      : isSupabaseConfigured()
        ? pendingCount
          ? `${pendingCount} por sincronizar`
          : 'En línea'
        : 'Modo local'

  const nav = (
    <nav className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
      {visibleSections.map((section) => (
        <div key={section.title}>
          <p className="mb-1 px-3 text-[11px] uppercase tracking-[0.22em] text-slate-500">{section.title}</p>
          <div className="flex flex-col gap-0.5">
            {section.links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.to === '/'}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-cyan-400/15 text-cyan-200 ring-1 ring-cyan-400/30'
                      : 'text-slate-300 hover:bg-white/5'
                  }`
                }
              >
                <link.icon className="h-4 w-4" />
                {link.label}
                {link.to === '/inventario' && stockAlerts.alerts.length > 0 ? (
                  <span className={`ml-auto rounded-full px-1.5 text-[11px] ${stockAlerts.out ? 'status-out' : 'status-low'}`}>{stockAlerts.alerts.length}</span>
                ) : null}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  )

  function goMainMenu() {
    if (session.can('reportSummary')) {
      navigate('/')
      return
    }
    setMenuOpen(true)
  }

  return (
    <div className="flex min-h-screen w-full flex-col md:flex-row">
      {posMode ? null : (
      <aside className="glass sticky top-0 z-20 hidden h-screen w-60 shrink-0 flex-col border-r border-white/10 p-3 md:flex">
        <button type="button" onClick={() => navigate('/')} className="mb-3 flex shrink-0 items-center gap-3 px-2 text-left" aria-label="Ir a Resumen">
          <StoreLogo logo={settings?.logo} name={settings?.storeName ?? 'FerrePOS'} fallback />
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.28em] text-cyan-300">Ferretería</p>
            <h1 className="mt-1 truncate text-xl font-semibold tracking-tight">{settings?.storeName ?? 'FerrePOS'}</h1>
          </div>
        </button>
        {nav}
        <div className="mt-3 shrink-0 space-y-2">
          {syncMessage ? <p role="status" className="rounded-xl bg-white/5 p-2 text-xs text-slate-400">{syncMessage}</p> : null}
          {syncError ? <p role="alert" className="rounded-xl bg-rose-500/10 p-2 text-xs text-rose-200">Error de sincronización: {syncError}</p> : null}
          <button type="button" onClick={session.logout} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-3 py-2 text-sm">
            <LogOut className="h-4 w-4" />
            Salir
          </button>
          <p className="text-center text-xs text-slate-400" data-testid="app-version">Versión {APP_VERSION}</p>
        </div>
      </aside>
      )}

      <div className={`flex min-h-screen min-w-0 w-full flex-1 flex-col ${posMode ? 'lg:h-dvh' : ''}`}>
        <div className="sticky top-0 z-30 shrink-0">
        <header className="glass relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-2 py-2 md:px-4">
          <div className="flex min-w-0 items-center gap-2">
            {posMode ? (
              <>
                <button type="button" onClick={goMainMenu} className="whitespace-nowrap rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/15">
                  ← Menú Principal
                </button>
                <div className="hidden items-center gap-2 lg:flex">
                  <span className="text-sm font-semibold">Punto de venta</span>
                  <span className="text-xs text-slate-400">· {shift ? `Turno abierto · ${shift.cashier}` : 'Caja cerrada'}</span>
                  <span id="pos-drawer-slot" className="hidden xl:block" />
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="rounded-xl bg-white/10 p-2 md:hidden"
                  onClick={() => setMenuOpen(true)}
                  aria-label="Abrir menú"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <button type="button" onClick={() => navigate('/')} className="flex min-w-0 items-center gap-2 text-left md:hidden" aria-label="Ir a Resumen">
                  <StoreLogo logo={settings?.logo} name={settings?.storeName || 'FerrePOS'} className="h-8 w-8" fallback />
                  <p className="truncate text-sm font-semibold">{settings?.storeName ?? 'Ferretería'}</p>
                </button>
                <div className="hidden items-center gap-2 md:flex">
                  <StoreLogo logo={settings?.logo} name={settings?.storeName || 'FerrePOS'} className="h-8 w-8" fallback />
                  <Boxes className="h-4 w-4 text-cyan-300" />
                  <span className="text-sm text-slate-300">{shift ? 'Turno abierto' : 'Caja cerrada'}</span>
                </div>
              </>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
            <StockBell showStock={showStockAlerts} />
            {session.can('pos') && !posMode ? (
              <button
                type="button"
                onClick={() => navigate('/caja')}
                className="rounded-full bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950 sm:text-sm"
              >
                POS{posKey ? <span className="hidden lg:inline"> ({posKey})</span> : null}
              </button>
            ) : null}
            {session.can('sales') ? (
              <button
                type="button"
                onClick={() => navigate('/ventas')}
                aria-label={historyKey ? `Historial Ventas (${historyKey})` : 'Historial Ventas'}
                className="flex items-center gap-1.5 rounded-full bg-white/10 p-2 text-xs font-semibold text-slate-100 lg:px-3 lg:text-sm"
              >
                <History className="h-4 w-4 lg:hidden" />
                <span className="hidden lg:inline">Historial Ventas{historyKey ? ` (${historyKey})` : ''}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing}
              title={syncing ? 'Sincronizando...' : statusLabel}
              aria-label={syncing ? 'Sincronizando...' : statusLabel}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-2 text-xs disabled:opacity-60 sm:gap-2 sm:px-3 ${
                !online
                  ? 'bg-white/5 text-slate-300'
                  : needsSync
                    ? 'bg-amber-300 font-semibold text-slate-950 shadow-[0_0_0_2px_rgba(252,211,77,0.55)]'
                    : 'bg-emerald-400/20 text-emerald-100 ring-1 ring-emerald-400/40'
              }`}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${!online ? 'bg-orange-300' : needsSync ? 'bg-amber-500' : 'bg-emerald-400'}`} aria-hidden="true" />
              {online ? <Wifi className={`h-4 w-4 ${needsSync ? 'text-slate-950' : 'text-emerald-300'}`} /> : <WifiOff className="h-4 w-4 text-orange-300" />}
              <span className="inline max-w-[11rem] truncate sm:max-w-none">{syncing ? 'Sincronizando...' : statusLabel}</span>
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setProfileOpen((open) => !open)}
              aria-expanded={profileOpen}
              aria-label="Mi cuenta"
              className="flex items-center gap-2 rounded-full bg-white/10 p-1 text-sm sm:pr-3"
            >
              <UserAvatar user={session.user} className="h-8 w-8" />
              <span className="hidden flex-col items-start leading-tight sm:flex">
                <span className="text-xs font-semibold">Mi cuenta</span>
                <span className="hidden max-w-28 truncate text-[11px] text-slate-400 sm:block">{session.activeRole ? session.user?.roleName : session.user?.name}</span>
              </span>
            </button>
          </div>
        </header>
        <UpdateBanner />
        {showStockAlerts ? <StockAlertBar /> : null}
        </div>
        <main className={`w-full flex-1 ${posMode ? 'p-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:p-2 lg:flex lg:min-h-0 lg:flex-col' : 'p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:p-4'}`}>
          <Outlet />
        </main>
      </div>

      {exitNotice ? (
        <div role="status" className="panel-solid fixed bottom-4 left-1/2 z-50 flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 items-start gap-3 rounded-2xl p-4 text-sm shadow-2xl">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-cyan-300" />
          <p className="flex-1">Se guardó un respaldo de seguridad en este dispositivo. Ya puedes cerrar FerrePOS.</p>
          <button type="button" onClick={() => setExitNotice(false)} aria-label="Cerrar aviso de respaldo" className="rounded-full p-1 hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
      ) : null}

      {profileOpen ? (
        <div className="fixed inset-0 z-50" onClick={() => setProfileOpen(false)}>
          <div
            role="dialog"
            aria-label="Mi cuenta"
            onClick={(event) => event.stopPropagation()}
            className="panel-solid absolute right-2 top-14 max-h-[calc(100dvh-4.5rem)] w-[min(30rem,calc(100vw-1rem))] overflow-y-auto rounded-3xl p-4"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Mi cuenta</h2>
              <button type="button" onClick={() => setProfileOpen(false)} className="rounded-full bg-white/10 p-2" aria-label="Cerrar mi cuenta">
                <X className="h-4 w-4" />
              </button>
            </div>
            <AccountTabs tab={accountTab} onTab={setAccountTab} />
            <button type="button" onClick={() => { setProfileOpen(false); navigate(accountTab === 'perfil' ? '/mi-cuenta' : `/mi-cuenta?tab=${accountTab}`) }} className="mt-4 w-full rounded-2xl bg-white/5 px-3 py-2 text-sm">Abrir panel completo</button>
            <button type="button" onClick={session.logout} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-3 py-2 text-sm">
              <LogOut className="h-4 w-4" />
              Salir
            </button>
          </div>
        </div>
      ) : null}

      {cloudAuthOpen ? (
        <CloudAuthDialog
          onClose={() => setCloudAuthOpen(false)}
          onConnected={() => {
            setCloudAuthOpen(false)
            void handleSync()
          }}
        />
      ) : null}

      {menuOpen ? (
        <div className={`fixed inset-0 z-40 bg-black/70 ${posMode ? '' : 'md:hidden'}`} onClick={() => setMenuOpen(false)}>
          <div className="panel-solid flex h-full w-[84%] max-w-xs flex-col p-4" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <button type="button" onClick={() => { setMenuOpen(false); navigate('/') }} className="flex min-w-0 items-center gap-2 text-left" aria-label="Ir a Resumen">
                <StoreLogo logo={settings?.logo} name={settings?.storeName || 'FerrePOS'} className="h-8 w-8" fallback />
                <p className="truncate font-semibold">{settings?.storeName ?? 'FerrePOS'}</p>
              </button>
              <button type="button" onClick={() => setMenuOpen(false)} className="rounded-full bg-white/10 p-2" aria-label="Cerrar menú">
                <X className="h-4 w-4" />
              </button>
            </div>
            {nav}
            <p className="mt-3 shrink-0 text-center text-xs text-slate-400">Versión {APP_VERSION}</p>
          </div>
        </div>
      ) : null}
    </div>
  )
}
