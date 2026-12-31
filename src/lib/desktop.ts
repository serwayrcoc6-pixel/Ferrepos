export interface DesktopPrinter {
  name: string
  displayName: string
  isDefault: boolean
}

export interface DesktopUpdateInfo {
  version: string
}

export interface FerreposDesktop {
  isDesktop: true
  printSilent: (options?: { deviceName?: string }) => Promise<void>
  getPrinters: () => Promise<DesktopPrinter[]>
  checkForUpdates: () => Promise<void>
  installUpdate: () => Promise<void>
  onUpdateReady: (listener: (info: DesktopUpdateInfo) => void) => () => void
}

declare global {
  interface Window {
    ferreposDesktop?: FerreposDesktop
  }
}

export function getDesktop(): FerreposDesktop | undefined {
  return window.ferreposDesktop
}
