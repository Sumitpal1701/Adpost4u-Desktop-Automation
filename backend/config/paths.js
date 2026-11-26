// Central place for every folder the app reads/writes.
// Dev: folders live inside the project. Packaged .exe: inside the user's AppData.
const fs = require('fs');
const path = require('path');

let electronApp = null;
try {
  // In plain Node, require('electron') returns a string path, so this stays null.
  const e = require('electron');
  if (e && typeof e === 'object' && e.app) electronApp = e.app;
} catch (_) { /* not running inside Electron */ }

const isPackaged = Boolean(electronApp && electronApp.isPackaged);
const projectRoot = path.join(__dirname, '..', '..');
const dataRoot = isPackaged ? electronApp.getPath('userData') : projectRoot;

// Packaged builds ship Chromium inside node_modules (see "browsers:bundle" script).
if (isPackaged) process.env.PLAYWRIGHT_BROWSERS_PATH = '0';

const paths = {
  isPackaged,
  projectRoot,
  dataRoot,
  uploads: path.join(dataRoot, 'uploads'),
  imageCache: path.join(dataRoot, 'uploads', 'cache'),
  logs: path.join(dataRoot, 'logs'),
  screenshots: path.join(dataRoot, 'screenshots'),
  browserProfile: path.join(dataRoot, 'browser-profile'),
  appConfig: path.join(dataRoot, 'app-config.json'),
};

for (const dir of [paths.uploads, paths.imageCache, paths.logs, paths.screenshots]) {
  fs.mkdirSync(dir, { recursive: true });
}

module.exports = paths;
