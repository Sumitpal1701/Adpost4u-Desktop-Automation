/* eslint-disable no-console */
require('dotenv').config();
const fs = require('fs');
const path = require('path');

let failures = 0;
const report = (ok, label, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? '[ OK ]' : '[FAIL]'} ${label}${detail ? ' - ' + detail : ''}`);
};
const installed = (pkg) => {
  const f = path.join(__dirname, '..', 'node_modules', pkg, 'package.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).version : null;
};

(async () => {
  console.log('\n=== Adpost4u-Desktop-Automation: setup check ===\n');
  const major = Number(process.versions.node.split('.')[0]);
  report(major >= 18, `Node.js ${process.versions.node}`, major >= 18 ? '' : 'Node 18+ required');

  for (const p of ['electron', 'electron-builder', 'react', 'react-dom', 'lucide-react', 'vite',
    '@vitejs/plugin-react', 'tailwindcss', 'postcss', 'autoprefixer', 'concurrently', 'wait-on',
    'cross-env', 'playwright', 'mongoose', 'exceljs', 'dotenv']) {
    const v = installed(p);
    report(Boolean(v), `Package ${p}`, v ? `v${v}` : 'missing - run npm.cmd install');
  }
  const tw = installed('tailwindcss');
  if (tw) report(tw.startsWith('3.'), 'Tailwind CSS is v3', `found v${tw}`);

  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
  const dbName = process.env.MONGODB_DB_NAME || 'adpost4u_automation';
  try {
    const mongoose = require('mongoose');
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.db.admin().ping();
    report(true, 'MongoDB connection', `database "${dbName}"`);
    await mongoose.disconnect();
  } catch (e) {
    report(false, 'MongoDB connection', e.message);
  }

  try {
    const { chromium } = require('playwright');
    const b = await chromium.launch({ headless: true });
    const pg = await b.newPage();
    await pg.goto('about:blank');
    await b.close();
    report(true, 'Playwright Chromium launches');
  } catch (e) {
    report(false, 'Playwright Chromium launches', e.message.split('\n')[0] + ' (run: npx.cmd playwright install chromium)');
  }

  console.log(failures ? `\n${failures} check(s) failed.\n` : '\nAll checks passed.\n');
  process.exit(failures ? 1 : 0);
})();
