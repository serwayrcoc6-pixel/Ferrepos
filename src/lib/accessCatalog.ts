import { PERMISSION_TREE, type ModuleFlags, type Permission, type PermissionGroup } from '../types'

export interface NavLinkDef {
  to: string
  label: string
  permission: Permission
  module?: keyof ModuleFlags
}

export interface NavSectionDef {
  title: string
  links: NavLinkDef[]
}

export interface SettingsTabDef {
  id: string
  label: string
  permission: Permission
}

export const APP_NAV: NavSectionDef[] = [
  {
    title: 'Ventas',
    links: [
      { to: '/caja', label: 'Punto de venta', permission: 'pos', module: 'pos' },
      { to: '/ventas', label: 'Ventas', permission: 'sales', module: 'sales' },
      { to: '/cotizaciones', label: 'Cotizaciones', permission: 'quotes', module: 'quotes' },
      { to: '/entregas', label: 'Entregas por partes', permission: 'salesDeliveries', module: 'partialDelivery' },
      { to: '/devoluciones', label: 'Devoluciones y garantías', permission: 'returns', module: 'returns' },
      { to: '/turnos', label: 'Caja y turnos', permission: 'cash', module: 'cash' },
    ],
  },
  {
    title: 'Inventario',
    links: [
      { to: '/almacenes', label: 'Almacén', permission: 'warehouses', module: 'warehouses' },
      { to: '/inventario', label: 'Productos', permission: 'inventory', module: 'inventory' },
      { to: '/categorias', label: 'Categorías', permission: 'categories', module: 'categories' },
      { to: '/vencimientos', label: 'Vencimientos', permission: 'expirations', module: 'expirations' },
    ],
  },
  {
    title: 'Compras',
    links: [{ to: '/compras', label: 'Compras', permission: 'purchases', module: 'purchases' }],
  },
  {
    title: 'Clientes',
    links: [{ to: '/clientes', label: 'Clientes', permission: 'clients', module: 'clients' }],
  },
  {
    title: 'Reportes',
    links: [
      { to: '/', label: 'Resumen', permission: 'reportSummary', module: 'reportSummary' },
      { to: '/reportes/ventas', label: 'Ventas', permission: 'reportSales', module: 'reportSales' },
      { to: '/reportes/ganancias', label: 'Ganancias', permission: 'reportProfits', module: 'reportProfits' },
      { to: '/reportes/inversion', label: 'Inversión', permission: 'reportInvestment', module: 'reportInvestment' },
      { to: '/reportes/compras', label: 'Compras', permission: 'reportPurchases', module: 'reportPurchases' },
      { to: '/reportes/gastos', label: 'Gastos', permission: 'reportExpenses', module: 'reportExpenses' },
      { to: '/reportes/inventario', label: 'Inventario', permission: 'reportInventory', module: 'reportInventory' },
    ],
  },
  {
    title: 'Administración',
    links: [
      { to: '/usuarios', label: 'Usuarios', permission: 'users', module: 'users' },
      { to: '/socios', label: 'Socios', permission: 'partners', module: 'partners' },
      { to: '/nomina', label: 'Nómina', permission: 'payroll', module: 'payroll' },
      { to: '/campanas', label: 'Publicidad y Campañas', permission: 'campaigns', module: 'campaigns' },
      { to: '/creditos', label: 'Crédito / Fiado', permission: 'creditSettings', module: 'creditSettings' },
      { to: '/fletes', label: 'Fletes y Entregas', permission: 'freight', module: 'freight' },
      { to: '/unidades', label: 'Unidades de Medida', permission: 'units', module: 'units' },
      { to: '/diseno-pdf', label: 'Diseño de PDF', permission: 'pdfDesign', module: 'pdfDesign' },
      { to: '/respaldos', label: 'Respaldo y Sincronización', permission: 'backups', module: 'backups' },
      { to: '/configuracion', label: 'Configuración', permission: 'settings' },
    ],
  },
]

export const SETTINGS_TABS: SettingsTabDef[] = [
  { id: 'negocio', label: 'Negocio / Unidades', permission: 'settingsNegocio' },
  { id: 'monedas', label: 'Monedas e impuestos', permission: 'settingsMonedas' },
  { id: 'puntos', label: 'Puntos', permission: 'settingsPuntos' },
  { id: 'ticket', label: 'Ticket y Documentos', permission: 'settingsTicket' },
  { id: 'pos', label: 'Punto de Venta', permission: 'settingsPos' },
  { id: 'macros', label: 'Comandos y Macros Rápidos', permission: 'settingsMacros' },
  { id: 'cotizaciones', label: 'Cotizaciones', permission: 'settingsCotizaciones' },
  { id: 'correo', label: 'Correo y Notificaciones', permission: 'settingsCorreo' },
  { id: 'apariencia', label: 'Apariencia', permission: 'settingsApariencia' },
  { id: 'modulos', label: 'Módulos', permission: 'settingsModulos' },
  { id: 'archivo', label: 'Archivo histórico', permission: 'settingsArchivo' },
  { id: 'sonidos', label: 'Sonidos y Alertas del POS', permission: 'settingsSonidos' },
]

export const SETTINGS_TAB_PERMISSIONS = SETTINGS_TABS.map((tab) => tab.permission)

export function canOpenSettings(can: (permission: Permission) => boolean): boolean {
  return can('settings') || SETTINGS_TAB_PERMISSIONS.some((permission) => can(permission))
}

export function canEditStoreSettings(can: (permission: Permission) => boolean, admin = false): boolean {
  return admin || can('settings') || SETTINGS_TAB_PERMISSIONS.some((permission) => can(permission))
}

export function canEditSettingsTab(can: (permission: Permission) => boolean, tab: Permission, admin = false): boolean {
  return admin || can('settings') || can(tab)
}

export function navLinkEnabled(link: NavLinkDef, modules?: Partial<ModuleFlags> | null): boolean {
  if (!modules) return true
  if (link.module && modules[link.module] === false) return false
  if ((link.to === '/' || link.to.startsWith('/reportes')) && modules.reports === false) return false
  if (link.to === '/almacenes' && modules.multiWarehouse === false) return false
  return true
}

export function firstAllowedPath(can: (permission: Permission) => boolean, modules?: Partial<ModuleFlags> | null): string {
  for (const section of APP_NAV) {
    for (const link of section.links) {
      if (link.to === '/configuracion') {
        if (canOpenSettings(can)) return link.to
        continue
      }
      if (!navLinkEnabled(link, modules)) continue
      if (can(link.permission)) return link.to
    }
  }
  return '/'
}

function groupMembers(group: PermissionGroup): Permission[] {
  return [...(group.parent ? [group.parent] : []), ...group.children, ...(group.extra ?? [])]
}

export function permissionTreeWithCatalog(): PermissionGroup[] {
  const known = new Set(PERMISSION_TREE.flatMap(groupMembers))
  const missingNav = [...new Set(APP_NAV.flatMap((section) => section.links.map((link) => link.permission)))].filter((permission) => !known.has(permission))
  const missingTabs = SETTINGS_TABS.map((tab) => tab.permission).filter((permission) => !known.has(permission))
  const next = [...PERMISSION_TREE]
  if (missingNav.length) next.push({ id: 'menu-auto', label: 'Menú lateral', children: missingNav })
  if (missingTabs.length) next.push({ id: 'settings-auto', label: 'Pestañas de Configuración', parent: 'settings', children: missingTabs })
  return next
}
