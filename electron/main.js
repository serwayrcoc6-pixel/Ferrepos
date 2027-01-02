const { app, BrowserWindow, clipboard, ipcMain, protocol, session } = require('electron')
const { autoUpdater } = require('electron-updater')
const fs = require('node:fs')
const path = require('node:path')

const APP_SCHEME = 'ferrepos'
const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:4177'
const UPDATE_CHECK_MS = 15 * 60 * 1000
const THERMAL_PRINTER = /pos|thermal|ticket|epson|star|bixolon|xprinter|rongta|xp-|tm-/i

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

let mainWindow = null
let updateTimer = null
let updateDownloaded = false
let allowClose = false

function distDir() {
  return path.join(app.getAppPath(), 'dist')
}

function appIcon() {
  const packed = path.join(distDir(), 'pwa-512.png')
  const source = path.join(app.getAppPath(), 'public', 'pwa-512.png')
  return fs.existsSync(packed) ? packed : source
}

function isInside(parent, target) {
  const relative = path.relative(parent, target)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

function resolveDistFile(urlPath) {
  const root = distDir()
  const decoded = decodeURIComponent((urlPath || '/').split('?')[0])
  const relative = decoded.replace(/^\/+/, '') || 'index.html'
  const resolved = path.normalize(path.join(root, relative))
  if (!isInside(root, resolved)) return path.join(root, 'index.html')
  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return resolved
  } catch {
    // Fall through to the SPA shell so client routes keep working offline.
  }
  return path.join(root, 'index.html')
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    const filePath = resolveDistFile(new URL(request.url).pathname)
    const data = await fs.promises.readFile(filePath)
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
    return new Response(data, { headers: { 'content-type': type, 'cache-control': 'no-cache' } })
  })
}

function allowHardwarePermissions() {
  const ses = session.defaultSession
  const allowed = new Set(['usb', 'serial', 'hid', 'notifications', 'media', 'fullscreen'])
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allowed.has(permission))
  })
  ses.setPermissionCheckHandler((_wc, permission) => allowed.has(permission))
  ses.setDevicePermissionHandler((details) => details.deviceType === 'usb' || details.deviceType === 'hid' || details.deviceType === 'serial')
  ses.on('select-usb-device', (event, details, callback) => {
    event.preventDefault()
    callback(details.deviceList[0]?.deviceId)
  })
  ses.on('select-serial-port', (event, portList, _wc, callback) => {
    event.preventDefault()
    callback(portList[0]?.portId ?? '')
  })
}

function sendUpdateReady(info) {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('update-ready', { version: info?.version ?? '' })
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowDowngrade = false
  autoUpdater.on('update-downloaded', (info) => {
    updateDownloaded = true
    sendUpdateReady(info)
  })
  autoUpdater.on('error', (error) => {
    console.error('No se pudo revisar la actualización de FerrePOS.', error)
  })
}

function downloadAndInstall() {
  return new Promise((resolve, reject) => {
    if (updateDownloaded) {
      autoUpdater.quitAndInstall(false, true)
      resolve()
      return
    }
    const onDownloaded = () => {
      cleanup()
      updateDownloaded = true
      autoUpdater.quitAndInstall(false, true)
      resolve()
    }
    const onError = (error) => {
      cleanup()
      reject(error instanceof Error ? error : new Error('No se pudo descargar la actualización.'))
    }
    const cleanup = () => {
      autoUpdater.off('update-downloaded', onDownloaded)
      autoUpdater.off('error', onError)
    }
    autoUpdater.once('update-downloaded', onDownloaded)
    autoUpdater.once('error', onError)
    autoUpdater.downloadUpdate().catch(onError)
  })
}

async function checkForUpdates() {
  if (!app.isPackaged) return
  try {
    await autoUpdater.checkForUpdates()
  } catch (error) {
    console.error('No se pudo revisar la actualización de FerrePOS.', error)
  }
}

function startUpdateChecks() {
  if (!app.isPackaged) return
  void checkForUpdates()
  updateTimer = setInterval(() => {
    void checkForUpdates()
  }, UPDATE_CHECK_MS)
}

async function pickPrinter(requestedName) {
  if (!mainWindow || mainWindow.isDestroyed()) return undefined
  const printers = await mainWindow.webContents.getPrintersAsync()
  if (requestedName) {
    const exact = printers.find((printer) => printer.name === requestedName || printer.displayName === requestedName)
    if (exact) return exact.name
  }
  const thermal = printers.find((printer) => THERMAL_PRINTER.test(`${printer.name} ${printer.displayName}`))
  if (thermal) return thermal.name
  return printers.find((printer) => printer.isDefault)?.name
}

function printSilent(deviceName) {
  return new Promise((resolve, reject) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      reject(new Error('La ventana de FerrePOS no está lista para imprimir.'))
      return
    }
    mainWindow.webContents.print(
      {
        silent: true,
        printBackground: true,
        deviceName,
        margins: { marginType: 'none' },
      },
      (success, failureReason) => {
        if (success) resolve()
        else reject(new Error(failureReason || 'No se pudo imprimir el ticket.'))
      },
    )
  })
}

function registerIpc() {
  ipcMain.handle('get-printers', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return []
    const printers = await mainWindow.webContents.getPrintersAsync()
    return printers.map((printer) => ({
      name: printer.name,
      displayName: printer.displayName,
      isDefault: Boolean(printer.isDefault),
    }))
  })

  ipcMain.handle('print-silent', async (_event, options = {}) => {
    const deviceName = await pickPrinter(typeof options.deviceName === 'string' ? options.deviceName : '')
    await printSilent(deviceName)
  })

  ipcMain.handle('check-for-updates', async () => {
    await checkForUpdates()
  })

  ipcMain.handle('install-update', async () => {
    await downloadAndInstall()
  })

  ipcMain.handle('copy-text', async (_event, text) => {
    clipboard.writeText(String(text ?? ''))
  })

  ipcMain.handle('save-auto-backup', async (_event, payload) => {
    const dir = path.join(app.getPath('documents'), 'FerrePOS-Respaldos')
    await fs.promises.mkdir(dir, { recursive: true })
    const latest = path.join(dir, 'auto-backup.json')
    if (fs.existsSync(latest)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      await fs.promises.copyFile(latest, path.join(dir, `auto-backup-${stamp}.json`))
    }
    await fs.promises.writeFile(latest, String(payload ?? ''), 'utf8')
    const files = (await fs.promises.readdir(dir))
      .filter((name) => /^auto-backup.*\.json$/i.test(name))
      .map((name) => ({ name, full: path.join(dir, name) }))
    const dated = await Promise.all(files.map(async (file) => ({ ...file, mtime: (await fs.promises.stat(file.full)).mtimeMs })))
    dated.sort((a, b) => b.mtime - a.mtime)
    for (const extra of dated.slice(5)) {
      if (extra.name === 'auto-backup.json') continue
      await fs.promises.unlink(extra.full).catch(() => undefined)
    }
    return latest
  })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#07090d',
    icon: appIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize()
    mainWindow.show()
  })

  mainWindow.on('close', (event) => {
    if (allowClose || !mainWindow || mainWindow.isDestroyed()) return
    event.preventDefault()
    const finish = () => {
      allowClose = true
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close()
    }
    const timer = setTimeout(finish, 2500)
    ipcMain.once('close-ready', () => {
      clearTimeout(timer)
      finish()
    })
    mainWindow.webContents.send('flush-before-close')
  })

  mainWindow.on('closed', () => {
    mainWindow = null
    allowClose = false
  })

  if (!app.isPackaged) {
    void mainWindow.loadURL(DEV_URL)
    return
  }
  void mainWindow.loadURL(`${APP_SCHEME}://localhost/`)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.maximize()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('com.ferrepos.desktop')
    registerAppProtocol()
    allowHardwarePermissions()
    setupAutoUpdater()
    registerIpc()
    createWindow()
    startUpdateChecks()
  })
}

app.on('window-all-closed', () => {
  if (updateTimer) clearInterval(updateTimer)
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
