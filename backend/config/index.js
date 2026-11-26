const fs = require('fs');
const path = require('path');
const paths = require('./paths');

require('dotenv').config({ path: path.join(paths.dataRoot, '.env') });

const DEFAULTS = {
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017',
  dbName: process.env.MONGODB_DB_NAME || 'adpost4u_automation',
};

function readAppConfig() {
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(paths.appConfig, 'utf8')) };
  } catch (_) {
    return { ...DEFAULTS };
  }
}

function writeAppConfig(patch) {
  const next = { ...readAppConfig(), ...patch };
  fs.writeFileSync(paths.appConfig, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

// Hide "user:password@" before anything is shown in the UI or logs.
function maskUri(uri) {
  return String(uri || '').replace(/\/\/([^@/]+)@/, '//***:***@');
}

module.exports = { readAppConfig, writeAppConfig, maskUri };
