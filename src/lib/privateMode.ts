export async function isPrivateBrowsing(): Promise<boolean> {
  try {
    window.localStorage.setItem('ferrepos-private-probe', '1')
    window.localStorage.removeItem('ferrepos-private-probe')
  } catch {
    return true
  }

  const requestFs = (window as Window & {
    webkitRequestFileSystem?: (type: number, size: number, success: () => void, error: () => void) => void
    requestFileSystem?: (type: number, size: number, success: () => void, error: () => void) => void
  }).webkitRequestFileSystem ?? (window as Window & {
    requestFileSystem?: (type: number, size: number, success: () => void, error: () => void) => void
  }).requestFileSystem

  if (requestFs) {
    const blocked = await new Promise<boolean>((resolve) => {
      try {
        requestFs(0, 1, () => resolve(false), () => resolve(true))
      } catch {
        resolve(false)
      }
    })
    if (blocked) return true
  }

  try {
    if (navigator.storage?.estimate) {
      const { quota } = await navigator.storage.estimate()
      if (typeof quota === 'number' && quota > 0 && quota < 120_000_000) return true
    }
  } catch {
    // Ignore estimate failures and treat the session as a normal browser.
  }

  return false
}
