/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

interface FerreposDesktopBridge {
  isDesktop: true
  printSilent: (options?: { deviceName?: string }) => Promise<void>
  getPrinters: () => Promise<{ name: string; displayName: string; isDefault: boolean }[]>
  checkForUpdates: () => Promise<void>
  installUpdate: () => Promise<void>
  onUpdateReady: (listener: (info: { version: string }) => void) => () => void
  copyText?: (text: string) => Promise<void>
  saveAutoBackup?: (payload: string) => Promise<string>
  onFlushBeforeClose?: (listener: () => void) => () => void
  notifyCloseReady?: () => void
}

interface Window {
  ferreposDesktop?: FerreposDesktopBridge
  ferreposInspectEmployeeLogin?: (identifier: string, password?: string, pin?: string) => Promise<unknown>
}
