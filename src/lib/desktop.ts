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
  copyText?: (text: string) => Promise<void>
  saveAutoBackup?: (payload: string) => Promise<string>
  onFlushBeforeClose?: (listener: () => void) => () => void
  notifyCloseReady?: () => void
}

export function getDesktop(): FerreposDesktop | undefined {
  return window.ferreposDesktop
}
