import bundled from '../changelog.json'

export interface AppChangelog {
  version: string
  appVersion: string
  title: string
  items: string[]
}

export function bundledChangelog(): AppChangelog {
  return normalizeChangelog(bundled)
}

export function normalizeChangelog(raw: unknown): AppChangelog {
  const data = raw && typeof raw === 'object' ? (raw as Partial<AppChangelog>) : {}
  return {
    version: typeof data.version === 'string' && data.version ? data.version : '',
    appVersion: typeof data.appVersion === 'string' ? data.appVersion : '',
    title: typeof data.title === 'string' && data.title ? data.title : 'Nuevas mejoras y errores corregidos',
    items: Array.isArray(data.items) ? data.items.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [],
  }
}

async function readChangelog(url: string): Promise<AppChangelog | null> {
  try {
    const response = await fetch(url, { cache: 'no-store' })
    if (!response.ok) return null
    const notes = normalizeChangelog(await response.json())
    return notes.version || notes.items.length ? notes : null
  } catch {
    return null
  }
}

export async function fetchLatestChangelog(): Promise<AppChangelog> {
  const local = await readChangelog(`/changelog.json?t=${Date.now()}`)
  if (local) return local
  const remote = await readChangelog(`https://ferrepos.pages.dev/changelog.json?t=${Date.now()}`)
  return remote ?? bundledChangelog()
}
