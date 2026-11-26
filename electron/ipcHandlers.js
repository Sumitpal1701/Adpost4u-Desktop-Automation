const fs = require('fs');
const path = require('path');
const { ipcMain, dialog, shell, app } = require('electron');
const paths = require('../backend/config/paths');
const v = require('../backend/utils/validators');
const excelService = require('../backend/services/excelService');
const settingsService = require('../backend/services/settingsService');
const { createController } = require('../backend/controllers/appController');

function isTrusted(event) {
  const url = event.senderFrame ? event.senderFrame.url : '';
  const dev = process.env.VITE_DEV_SERVER_URL;
  return url.startsWith('file://') || (dev && url.startsWith(dev));
}

function inside(parent, child) {
  const rel = path.relative(parent, path.resolve(child));
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function registerIpc({ getWindow, automation, logger }) {
  let selectedExcel = null; // the renderer can only read a file the user picked in the native dialog

  const controller = createController({
    automation,
    getSelectedExcel: () => selectedExcel,
    onDbChanged: () => getWindow()?.webContents.send('db:changed', true),
  });

  const handlers = {
    ...controller,
    'app:info': async () => ({ version: app.getVersion(), packaged: app.isPackaged, dataFolder: paths.dataRoot, platform: process.platform }),
    'dialog:pickDirectory': async () => {
      const r = await dialog.showOpenDialog(getWindow(), { properties: ['openDirectory'] });
      return r.canceled ? null : r.filePaths[0];
    },
    'excel:pick': async () => {
      const r = await dialog.showOpenDialog(getWindow(), {
        title: 'Choose your Excel file',
        properties: ['openFile'],
        filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'csv', 'xls'] }],
      });
      if (r.canceled) return null;
      selectedExcel = r.filePaths[0];
      return { fileName: path.basename(selectedExcel) };
    },
    'excel:template': async () => {
      const r = await dialog.showSaveDialog(getWindow(), { title: 'Save Excel template', defaultPath: 'Adpost4u_listings_template.xlsx', filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
      if (r.canceled || !r.filePath) return null;
      const { tree } = await settingsService.getCategoryTree();
      await excelService.writeTemplate(r.filePath, tree);
      shell.showItemInFolder(r.filePath);
      return { path: r.filePath };
    },
    'files:screenshot': async (p) => {
      const file = v.str(v.obj(p).path, 'path', { max: 500 });
      if (!inside(paths.screenshots, file) || !fs.existsSync(file)) throw new Error('Screenshot not found.');
      return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
    },
    'files:reveal': async (p) => {
      const file = v.str(v.obj(p).path, 'path', { max: 500 });
      if (!inside(paths.dataRoot, file) || !fs.existsSync(file)) throw new Error('File not found.');
      shell.showItemInFolder(file);
      return true;
    },
  };

  for (const [channel, fn] of Object.entries(handlers)) {
    ipcMain.handle(channel, async (event, payload) => {
      try {
        if (!isTrusted(event)) throw new Error('Request blocked: untrusted sender.');
        return { ok: true, data: await fn(payload) };
      } catch (err) {
        logger.warn(`IPC ${channel} failed: ${err.message}`);
        return { ok: false, error: err.message };
      }
    });
  }

  // main -> renderer events
  const send = (channel, data) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(channel, data);
  };
  automation.on('state', (s) => send('automation:state', s));
  automation.on('listings-changed', () => send('listings:changed', Date.now()));
  logger.on('log', (e) => send('automation:log', { level: e.level, message: e.message, listingId: e.listingId, listingTitle: e.listingTitle, timestamp: e.timestamp }));
}

module.exports = { registerIpc };
