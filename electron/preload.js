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
})
