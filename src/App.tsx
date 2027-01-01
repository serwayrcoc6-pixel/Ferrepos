import { useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { ModuleGate } from './components/ModuleGate'
import { RequirePermission } from './components/RequirePermission'
import { SessionProvider, useSession } from './context/SessionContext'
import { getSettings } from './db/database'
import { runScheduledBackup } from './db/backup'
import { ensureSeedData } from './db/seed'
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
import type { Permission } from './types'

function HomeRoute() {
  const session = useSession()
  if (session.can('reportSummary')) return <DashboardPage />
  const fallback: { permission: Permission; to: string }[] = [
    { permission: 'reportSales', to: '/reportes/ventas' },
    { permission: 'reportProfits', to: '/reportes/ganancias' },
    { permission: 'reportInvestment', to: '/reportes/inversion' },
    { permission: 'reportPurchases', to: '/reportes/compras' },
    { permission: 'reportExpenses', to: '/reportes/gastos' },
    { permission: 'reportInventory', to: '/reportes/inventario' },
    { permission: 'pos', to: '/caja' },
    { permission: 'sales', to: '/ventas' },
    { permission: 'cash', to: '/turnos' },
    { permission: 'inventory', to: '/inventario' },
    { permission: 'purchases', to: '/compras' },
    { permission: 'clients', to: '/clientes' },
    { permission: 'quotes', to: '/cotizaciones' },
    { permission: 'settings', to: '/configuracion' },
    { permission: 'users', to: '/usuarios' },
    { permission: 'creditSettings', to: '/creditos' },
    { permission: 'freight', to: '/fletes' },
    { permission: 'units', to: '/unidades' },
    { permission: 'payroll', to: '/nomina' },
    { permission: 'systemReset', to: '/respaldos' },
  ]
  const next = fallback.find((item) => session.can(item.permission))
  if (next) return <Navigate to={next.to} replace />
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
  if (!session.user || session.user.debeCambiarPassword) return <LoginPage />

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
          <Route path="reportes/:kind" element={<RequirePermission permission="reports"><ReportsPage /></RequirePermission>} />
          <Route path="caja" element={<RequirePermission permission="pos"><PosPage /></RequirePermission>} />
          <Route path="ventas" element={<RequirePermission permission="sales"><SalesHistoryPage /></RequirePermission>} />
          <Route path="devoluciones" element={<RequirePermission permission="sales"><ModuleGate module="returns"><ReturnsPage /></ModuleGate></RequirePermission>} />
          <Route path="entregas" element={<RequirePermission permission="salesDeliveries"><ModuleGate module="partialDelivery"><DeliveriesPage /></ModuleGate></RequirePermission>} />
          <Route path="turnos" element={<RequirePermission permission="cash"><CashShiftsPage /></RequirePermission>} />
          <Route path="inventario" element={<RequirePermission permission="inventory"><InventoryPage /></RequirePermission>} />
          <Route path="almacenes" element={<RequirePermission permission="warehouses"><ModuleGate module="multiWarehouse"><WarehousesPage /></ModuleGate></RequirePermission>} />
          <Route path="categorias" element={<RequirePermission permission="categories"><CategoriesPage /></RequirePermission>} />
          <Route path="vencimientos" element={<RequirePermission permission="inventory"><ModuleGate module="expirations"><ExpirationsPage /></ModuleGate></RequirePermission>} />
          <Route path="compras" element={<RequirePermission permission="purchases"><PurchasesPage /></RequirePermission>} />
          <Route path="clientes" element={<RequirePermission permission="clients"><CustomersPage /></RequirePermission>} />
          <Route path="cotizaciones" element={<RequirePermission permission="quotes"><ModuleGate module="quotes"><QuotesPage /></ModuleGate></RequirePermission>} />
          <Route path="cotizacion/:id" element={<RequirePermission permission="quotes"><ModuleGate module="quotes"><SharedQuotePage /></ModuleGate></RequirePermission>} />
          <Route path="usuarios" element={<RequirePermission permission="users"><UsersPage /></RequirePermission>} />
          <Route path="socios" element={<RequirePermission adminOnly><ModuleGate module="partners"><PartnersPage /></ModuleGate></RequirePermission>} />
          <Route path="nomina" element={<RequirePermission permission="payroll"><ModuleGate module="payroll"><PayrollPage /></ModuleGate></RequirePermission>} />
          <Route path="campanas" element={<RequirePermission permission="campaigns"><CampaignsPage /></RequirePermission>} />
          <Route path="mi-cuenta" element={<ProfilePage />} />
          <Route path="creditos" element={<RequirePermission permission="creditSettings"><CreditSettingsPage /></RequirePermission>} />
          <Route path="fletes" element={<RequirePermission permission="freight"><FreightPage /></RequirePermission>} />
          <Route path="unidades" element={<RequirePermission permission="units"><UnitsPage /></RequirePermission>} />
          <Route path="diseno-pdf" element={<RequirePermission permission="settings"><PdfDesignPage /></RequirePermission>} />
          <Route path="respaldos" element={<RequirePermission adminOnly orPermission="systemReset"><BackupsPage /></RequirePermission>} />
          <Route path="configuracion" element={<RequirePermission permission="settings"><SettingsPage /></RequirePermission>} />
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
      .then(() => ensureSeedData())
      .then(async () => {
        const settings = await getSettings()
        applyPalette(settings.palette, settings.lightPalette)
        void runScheduledBackup()
        setReady(true)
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
    window.addEventListener('online', onOnline)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', onOnline)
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
