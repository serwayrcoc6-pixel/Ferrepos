const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('ferreposDesktop', {
  isDesktop: true,
  printSilent: (options) => ipcRenderer.invoke('print-silent', options ?? {}),
  getPrinters: () => ipcRenderer.invoke('get-printers'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateReady: (listener) => {
    const wrapped = (_event, info) => listener(info)
    ipcRenderer.on('update-ready', wrapped)
    return () => ipcRenderer.removeListener('update-ready', wrapped)
  },
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  saveAutoBackup: (payload) => ipcRenderer.invoke('save-auto-backup', payload),
  onFlushBeforeClose: (listener) => {
    const wrapped = () => listener()
    ipcRenderer.on('flush-before-close', wrapped)
    return () => ipcRenderer.removeListener('flush-before-close', wrapped)
  },
  notifyCloseReady: () => ipcRenderer.send('close-ready'),
})
