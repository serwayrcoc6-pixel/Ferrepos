import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { ModuleGate } from './components/ModuleGate'
import { RequirePermission } from './components/RequirePermission'
import { SessionProvider, useSession } from './context/SessionContext'
import { getSettings } from './db/database'
import { runScheduledBackup } from './db/backup'
import { ensureLocalReady, ensureSeedData } from './db/seed'
import { resumeInterruptedReset } from './db/systemReset'
import { applyPalette } from './lib/palette'
import { BackupsPage } from './pages/BackupsPage'
import { CampaignsPage } from './pages/CampaignsPage'
import { CreditSettingsPage } from './pages/CreditSettingsPage'
import { FreightPage } from './pages/FreightPage'
import { UnitsPage } from './pages/UnitsPage'
import { PdfDesignPage } from './pages/PdfDesignPage'
import { CashShiftsPage } from './pages/CashShiftsPage'
import { CategoriesPage, ExpirationsPage, WarehousesPage } from './pages/CatalogPages'
import { CustomersPage } from './pages/CustomersPage'
import { DashboardPage } from './pages/DashboardPage'
import { DeliveriesPage } from './pages/DeliveriesPage'
import { InventoryPage } from './pages/InventoryPage'
import { IdleLock } from './components/IdleLock'
import { ErrorBoundary } from './components/ErrorBoundary'
import { LoginPage } from './pages/LoginPage'
import { PartnersPage } from './pages/PartnersPage'
import { PayrollPage } from './pages/PayrollPage'
import { PosPage } from './pages/PosPage'
import { PurchasesPage } from './pages/PurchasesPage'
import { ProfilePage } from './pages/ProfilePage'
import { QuotesPage } from './pages/QuotesPage'
import { ReportsPage } from './pages/ReportsPage'
import { ReturnsPage } from './pages/ReturnsPage'
import { SalesHistoryPage } from './pages/SalesHistoryPage'
import { SharedQuotePage } from './pages/SharedQuotePage'
import { SettingsPage } from './pages/SettingsPage'
import { UsersPage } from './pages/UsersPage'
import { firstAllowedPath, SETTINGS_TAB_PERMISSIONS } from './lib/accessCatalog'

const REPORT_MODULES = {
  ventas: 'reportSales',
  ganancias: 'reportProfits',
  inversion: 'reportInvestment',
  compras: 'reportPurchases',
  gastos: 'reportExpenses',
  inventario: 'reportInventory',
} as const

function ReportsRoute() {
  const { kind } = useParams()
  const module = REPORT_MODULES[kind as keyof typeof REPORT_MODULES] ?? 'reports'
  return (
    <ModuleGate module="reports">
      <ModuleGate module={module}>
        <ReportsPage />
      </ModuleGate>
    </ModuleGate>
  )
}

function HomeRoute() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  if (!settings) return null
  if (session.can('reportSummary') && settings.modules.reports !== false && settings.modules.reportSummary !== false) return <DashboardPage />
  const next = firstAllowedPath(session.can, settings.modules)
  if (next && next !== '/') return <Navigate to={next} replace />
  return (
    <div className="glass rounded-3xl p-6">
      <h2 className="text-xl font-semibold">Sin secciones asignadas</h2>
      <p className="mt-2 text-sm text-slate-400">Pide al administrador que active al menos un permiso para tu usuario.</p>
    </div>
  )
}

function Gate() {
  const session = useSession()
  if (session.loading) {
    return (
      <div className="grid min-h-svh place-items-center">
        <p className="text-sm text-slate-400">Revisando sesión…</p>
      </div>
    )
  }
  if (!session.user) return <LoginPage />

  return (
    <>
    <BrowserRouter>
      <ShieldedRoutes />
    </BrowserRouter>
    <IdleLock />
    </>
  )
}

function ShieldedRoutes() {
  const location = useLocation()
  return (
    <ErrorBoundary key={location.pathname}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<HomeRoute />} />
          <Route path="reportes/:kind" element={<RequirePermission permission="reports"><ReportsRoute /></RequirePermission>} />
          <Route path="caja" element={<RequirePermission permission="pos"><ModuleGate module="pos"><PosPage /></ModuleGate></RequirePermission>} />
          <Route path="ventas" element={<RequirePermission permission="sales"><ModuleGate module="sales"><SalesHistoryPage /></ModuleGate></RequirePermission>} />
          <Route path="devoluciones" element={<RequirePermission permission="returns"><ModuleGate module="returns"><ReturnsPage /></ModuleGate></RequirePermission>} />
          <Route path="entregas" element={<RequirePermission permission="salesDeliveries"><ModuleGate module="partialDelivery"><DeliveriesPage /></ModuleGate></RequirePermission>} />
          <Route path="turnos" element={<RequirePermission permission="cash"><ModuleGate module="cash"><CashShiftsPage /></ModuleGate></RequirePermission>} />
          <Route path="inventario" element={<RequirePermission permission="inventory"><ModuleGate module="inventory"><InventoryPage /></ModuleGate></RequirePermission>} />
          <Route path="almacenes" element={<RequirePermission permission="warehouses"><ModuleGate module="warehouses"><WarehousesPage /></ModuleGate></RequirePermission>} />
          <Route path="categorias" element={<RequirePermission permission="categories"><ModuleGate module="categories"><CategoriesPage /></ModuleGate></RequirePermission>} />
          <Route path="vencimientos" element={<RequirePermission permission="expirations"><ModuleGate module="expirations"><ExpirationsPage /></ModuleGate></RequirePermission>} />
          <Route path="compras" element={<RequirePermission permission="purchases"><ModuleGate module="purchases"><PurchasesPage /></ModuleGate></RequirePermission>} />
          <Route path="clientes" element={<RequirePermission permission="clients"><ModuleGate module="clients"><CustomersPage /></ModuleGate></RequirePermission>} />
          <Route path="cotizaciones" element={<RequirePermission permission="quotes"><ModuleGate module="quotes"><QuotesPage /></ModuleGate></RequirePermission>} />
          <Route path="cotizacion/:id" element={<RequirePermission permission="quotes"><ModuleGate module="quotes"><SharedQuotePage /></ModuleGate></RequirePermission>} />
          <Route path="usuarios" element={<RequirePermission permission="users"><ModuleGate module="users"><UsersPage /></ModuleGate></RequirePermission>} />
          <Route path="socios" element={<RequirePermission permission="partners"><ModuleGate module="partners"><PartnersPage /></ModuleGate></RequirePermission>} />
          <Route path="nomina" element={<RequirePermission permission="payroll"><ModuleGate module="payroll"><PayrollPage /></ModuleGate></RequirePermission>} />
          <Route path="campanas" element={<RequirePermission permission="campaigns"><ModuleGate module="campaigns"><CampaignsPage /></ModuleGate></RequirePermission>} />
          <Route path="mi-cuenta" element={<ProfilePage />} />
          <Route path="creditos" element={<RequirePermission permission="creditSettings"><ModuleGate module="creditSettings"><CreditSettingsPage /></ModuleGate></RequirePermission>} />
          <Route path="fletes" element={<RequirePermission permission="freight"><ModuleGate module="freight"><FreightPage /></ModuleGate></RequirePermission>} />
          <Route path="unidades" element={<RequirePermission permission="units"><ModuleGate module="units"><UnitsPage /></ModuleGate></RequirePermission>} />
          <Route path="diseno-pdf" element={<RequirePermission permission="pdfDesign"><ModuleGate module="pdfDesign"><PdfDesignPage /></ModuleGate></RequirePermission>} />
          <Route path="respaldos" element={<RequirePermission permission="backups" orPermission="systemReset"><ModuleGate module="backups"><BackupsPage /></ModuleGate></RequirePermission>} />
          <Route path="configuracion" element={<RequirePermission anyOf={['settings', ...SETTINGS_TAB_PERMISSIONS]}><SettingsPage /></RequirePermission>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ErrorBoundary>
  )
}

export default function App() {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    resumeInterruptedReset()
      .then(() => ensureLocalReady())
      .then(async () => {
        const settings = await getSettings()
        applyPalette(settings.palette, settings.lightPalette)
        setReady(true)
        void ensureSeedData()
        void runScheduledBackup()
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'No se pudo abrir la base local.')
      })
  }, [])

  useEffect(() => {
    if (!ready) return
    const timer = window.setInterval(() => {
      void runScheduledBackup()
    }, 60_000)
    const onOnline = () => {
      void runScheduledBackup()
    }
    const flushClose = () => {
      void import('./db/sync').then(({ flushPendingSync }) => flushPendingSync())
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushClose()
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('pagehide', flushClose)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('pagehide', flushClose)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [ready])

  if (error) {
    return (
      <div className="grid min-h-svh place-items-center px-6 text-center">
        <div className="glass max-w-md rounded-3xl p-6">
          <h1 className="text-xl font-semibold">FerrePOS no pudo iniciar</h1>
          <p className="mt-2 text-sm text-slate-400">{error}</p>
        </div>
      </div>
    )
  }

  if (!ready) {
    return (
      <div className="grid min-h-svh place-items-center">
        <div className="text-center">
          <p className="text-xs uppercase tracking-[0.28em] text-cyan-300">FerrePOS</p>
          <p className="mt-2 text-sm text-slate-400">Abriendo inventario local…</p>
        </div>
      </div>
    )
  }

  return (
    <ErrorBoundary>
      <SessionProvider>
        <Gate />
      </SessionProvider>
    </ErrorBoundary>
  )
}
