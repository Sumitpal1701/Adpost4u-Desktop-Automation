const path = require('path');
const { app, BrowserWindow, shell, Menu, session } = require('electron');
const paths = require('../backend/config/paths'); // also prepares folders
const db = require('../backend/database/connection');
const { Logger } = require('../backend/utils/logger');
const settingsService = require('../backend/services/settingsService');
const credentialService = require('../backend/services/credentialService');
const { AutomationManager } = require('../backend/automation/automationManager');
const { registerIpc } = require('./ipcHandlers');

const DEV_URL = process.env.VITE_DEV_SERVER_URL || '';
let mainWindow = null;
let quitting = false;

const logger = new Logger();
const automation = new AutomationManager({ logger, settingsService, credentialService });

if (!app.requestSingleInstanceLock()) {
  app.quit();
}
app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'Adpost4u Desktop Automation',
    backgroundColor: '#f8fafc',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });

  // Never let the UI open new windows or navigate away from the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!(url.startsWith('file://') || (DEV_URL && url.startsWith(DEV_URL)))) e.preventDefault();
  });

  if (DEV_URL) mainWindow.loadURL(DEV_URL);
  else mainWindow.loadFile(path.join(__dirname, '..', 'frontend', 'dist', 'index.html'));
}

async function connectDatabase() {
  try {
    await db.connect();
    logger.success('Connected to MongoDB.');
    await automation.recoverInterrupted();
  } catch (err) {
    logger.error(`MongoDB connection failed: ${err.message}. Open Settings > Database to fix it.`);
  }
}

app.whenReady().then(async () => {
  if (!DEV_URL) {
    // Strict Content-Security-Policy for the packaged app (dev needs Vite's inline helpers).
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': ["default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'"] } });
    });
    Menu.setApplicationMenu(null);
  }
  registerIpc({ getWindow: () => mainWindow, automation, logger });
  createWindow();
  connectDatabase();

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Graceful shutdown: stop the automation, close Chromium, close MongoDB.
app.on('before-quit', async (e) => {
  if (quitting) return;
  e.preventDefault();
  quitting = true;
  try {
    await automation.shutdown();
    await db.disconnect();
  } catch (_) { /* ignore */ }
  app.exit(0);
});
