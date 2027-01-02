import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { permissionParent, RESET_PERMISSION } from '../lib/auth'
import { permissionTreeWithCatalog } from '../lib/accessCatalog'
import { PERMISSION_HINTS, PERMISSION_LABELS, type Permission, type PermissionGroup } from '../types'

function members(group: PermissionGroup): Permission[] {
  return [...(group.parent ? [group.parent] : []), ...group.children, ...(group.extra ?? [])]
}

export function PermissionTree({
  value,
  onChange,
  disabled = false,
  label,
  resetEditable = false,
}: {
  value: Permission[]
  onChange: (next: Permission[]) => void
  disabled?: boolean
  label: string
  resetEditable?: boolean
}) {
  const [open, setOpen] = useState<string[]>([])
  const tree = permissionTreeWithCatalog()
  const has = (permission: Permission) => value.includes(permission)

  function toggleGroup(group: PermissionGroup, on: boolean) {
    const all = members(group).filter((item) => item !== RESET_PERMISSION)
    const rest = value.filter((item) => !all.includes(item))
    onChange(on ? [...rest, ...all] : rest)
    if (on) setOpen((current) => (current.includes(group.id) ? current : [...current, group.id]))
  }

  function toggle(permission: Permission, on: boolean) {
    const next = new Set(value)
    if (on) {
      let cursor: Permission | undefined = permission
      while (cursor) {
        next.add(cursor)
        cursor = permissionParent(cursor)
      }
    } else {
      const drop = (item: Permission) => {
        next.delete(item)
        for (const other of [...next]) if (permissionParent(other) === item) drop(other)
      }
      drop(permission)
    }
    onChange([...next])
  }

  const box = (group: PermissionGroup, permission: Permission) => (
    <label key={permission} className="flex items-start gap-2 rounded-lg px-1 py-1 text-sm text-slate-300 hover:bg-white/5">
      <input type="checkbox" className="mt-1" aria-label={`${group.label}: ${PERMISSION_LABELS[permission]}`} disabled={permission === RESET_PERMISSION ? !resetEditable : disabled} checked={has(permission)} onChange={(event) => toggle(permission, event.target.checked)} />
      <span className="min-w-0">
        {PERMISSION_LABELS[permission]}
        {PERMISSION_HINTS[permission] ? <span className="block text-[11px] leading-tight text-slate-500">{PERMISSION_HINTS[permission]}</span> : null}
      </span>
    </label>
  )

  return (
    <div className="space-y-1.5" role="group" aria-label={label}>
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>Permisos por módulo y acción</span>
        <button type="button" className="text-cyan-200" onClick={() => setOpen(open.length ? [] : tree.map((group) => group.id))}>
          {open.length ? 'Contraer todo' : 'Desplegar todo'}
        </button>
      </div>
      {tree.map((group) => {
        const expanded = open.includes(group.id)
        const all = members(group).filter((item) => item !== RESET_PERMISSION || has(item))
        const count = all.filter(has).length
        const active = count > 0
        return (
          <div key={group.id} className="rounded-2xl bg-white/5">
            <div className="flex items-center gap-2 px-3 py-2">
              <input
                type="checkbox"
                aria-label={group.label}
                disabled={disabled}
                checked={active}
                ref={(node) => { if (node) node.indeterminate = active && count < all.length }}
                onChange={(event) => toggleGroup(group, event.target.checked)}
              />
              <button
                type="button"
                aria-expanded={expanded}
                aria-label={`Desplegar ${group.label}`}
                onClick={() => setOpen((current) => (expanded ? current.filter((id) => id !== group.id) : [...current, group.id]))}
                className="flex flex-1 items-center justify-between gap-2 text-left text-sm font-medium"
              >
                <span>{group.label}</span>
                <span className="flex items-center gap-2 text-xs font-normal text-slate-400">
                  {active ? `${count}/${all.length}` : 'Sin acceso'}
                  <ChevronRight className={`h-4 w-4 transition ${expanded ? 'rotate-90' : ''}`} />
                </span>
              </button>
            </div>
            {expanded ? (
              <div className="mb-2 ml-5 mr-3 border-l border-white/10 pl-4">
                <div className="grid gap-1 sm:grid-cols-2">
                  {[...(group.parent ? [group.parent] : []), ...group.children].map((permission) => box(group, permission))}
                </div>
                {group.extra?.length ? (
                  <>
                    <p className="mt-2 px-1 text-[11px] uppercase tracking-wide text-slate-500">Acciones adicionales</p>
                    <div className="grid gap-1 sm:grid-cols-2">{group.extra.map((permission) => box(group, permission))}</div>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
