// Maps IPC channel names to validated backend calls. No Electron APIs in here.
const db = require('../database/connection');
const { readAppConfig, writeAppConfig } = require('../config');
const settingsService = require('../services/settingsService');
const credentialService = require('../services/credentialService');
const listingService = require('../services/listingService');
const excelService = require('../services/excelService');
const v = require('../utils/validators');

function createController({ automation, getSelectedExcel, onDbChanged }) {
  const excelCtx = async () => {
    const s = await settingsService.getSettings();
    const { tree } = await settingsService.getCategoryTree();
    return {
      defaults: { defaultCountry: s.defaultCountry, defaultName: s.defaultName, defaultEmail: s.defaultEmail, defaultPhone: s.defaultPhone, defaultCurrency: s.defaultCurrency },
      tree,
      catAliases: s.categoryAliases || {},
      subAliases: s.subcategoryAliases || {},
    };
  };
  const mappingOrNull = (m) => {
    if (m === undefined || m === null) return null;
    const o = v.obj(m, 'mapping');
    const out = {};
    for (const f of excelService.FIELDS) out[f.key] = o[f.key] ? v.str(String(o[f.key]), f.key, { max: 200 }) : null;
    return out;
  };
  const needExcel = () => {
    const f = getSelectedExcel();
    if (!f) throw new Error('Choose an Excel file first.');
    return f;
  };

  return {
    'db:status': async () => db.status(),
    'db:test': async (p) => {
      const o = v.obj(p);
      await db.test({ uri: v.str(o.uri, 'uri', { optional: true, max: 500 }), dbName: v.str(o.dbName, 'database name', { optional: true, max: 60 }) });
      return true;
    },
    'db:saveConnection': async (p) => {
      const o = v.obj(p);
      const uri = v.str(o.uri, 'uri', { optional: true, max: 500 });
      const dbName = v.str(o.dbName, 'database name', { min: 1, max: 60 });
      if (!/^[A-Za-z0-9_-]+$/.test(dbName)) throw new Error('Database name may only contain letters, numbers, _ and -.');
      if (uri && !/^mongodb(\+srv)?:\/\//i.test(uri)) throw new Error('MongoDB address must start with mongodb:// or mongodb+srv://');
      await db.test({ uri: uri || undefined, dbName });
      writeAppConfig({ dbName, ...(uri ? { mongoUri: uri } : {}) });
      const st = await db.connect();
      await automation.recoverInterrupted();
      onDbChanged();
      return st;
    },

    'settings:get': async () => ({
      settings: await settingsService.getSettings(),
      credentials: await credentialService.status(),
      connection: { ...db.status(), dbName: readAppConfig().dbName },
    }),
    'settings:save': async (p) => settingsService.saveSettings(p),
    'settings:saveCredentials': async (p) => {
      const o = v.obj(p);
      await credentialService.save({ username: v.str(o.username, 'username', { min: 1, max: 200 }), password: v.str(o.password, 'password', { min: 1, max: 200 }) });
      return credentialService.status();
    },
    'settings:clearCredentials': async () => { await credentialService.clear(); return credentialService.status(); },

    'excel:preview': async (p) => excelService.preview(needExcel(), mappingOrNull(v.obj(p).mapping), await excelCtx()),
    'excel:import': async (p) => {
      const o = v.obj(p);
      const res = await excelService.importFile(needExcel(), mappingOrNull(o.mapping), v.oneOf(o.mode, ['skip', 'update'], 'mode', 'skip'), await excelCtx());
      automation.emit('listings-changed');
      return res;
    },

    'excel:saveAlias': async (p) => {
      const o = v.obj(p);
      await settingsService.saveAlias({
        kind: v.oneOf(o.kind, ['category', 'subcategory'], 'kind'),
        parent: v.str(o.parent, 'parent', { optional: true, max: 200 }),
        value: v.str(o.value, 'value', { min: 1, max: 200 }),
        target: v.str(o.target, 'target', { min: 1, max: 200 }),
      });
      return true;
    },
    'categories:get': async () => settingsService.getCategoryTree(),
    'categories:sync': async () => automation.syncCategories(),

    'listings:list': async (p) => listingService.list(v.obj(p)),
    'listings:get': async (p) => listingService.get(v.obj(p).id),
    'listings:update': async (p) => { const o = v.obj(p); const r = await listingService.update(o.id, o.patch); automation.emit('listings-changed'); return r; },
    'listings:delete': async (p) => { await listingService.remove(v.obj(p).id); automation.emit('listings-changed'); return true; },
    'listings:deleteUnposted': async () => { const r = await listingService.removeUnposted(); automation.emit('listings-changed'); return r; },
    'listings:retry': async (p) => { const o = v.obj(p); const r = await listingService.retry(o.id, { confirm: v.bool(o.confirm) }); automation.emit('listings-changed'); return r; },
    'listings:retryAllFailed': async (p) => { const r = await listingService.retryAllFailed({ includeFlagged: v.bool(v.obj(p).includeFlagged) }); automation.emit('listings-changed'); return r; },
    'stats:get': async () => listingService.stats(),

    'automation:state': async () => automation.getState(),
    'automation:start': async (p) => {
      const o = v.obj(p);
      const ids = Array.isArray(o.listingIds) ? o.listingIds.map((i) => v.id(i)) : null;
      return automation.start({ listingIds: ids });
    },
    'automation:pause': async () => { automation.pause(); return automation.getState(); },
    'automation:resume': async () => { automation.resume(); return automation.getState(); },
    'automation:stop': async (p) => { automation.stop({ force: v.bool(v.obj(p).force) }); return automation.getState(); },
    'automation:inspect': async () => automation.inspectForm(),

    'logs:list': async (p) => listingService.recentLogs(v.obj(p)),
    'history:list': async (p) => listingService.historyList(v.obj(p)),
    'history:get': async (p) => listingService.historyGet(v.obj(p).id),
  };
}

module.exports = { createController };
