// Website credentials are encrypted with Electron safeStorage (Windows DPAPI) before
// being stored in MongoDB, so the database never holds a readable password.
const mongoose = require('mongoose');
const Setting = require('../models/ApplicationSetting');

function safeStorage() {
  const { safeStorage: s } = require('electron');
  return s;
}

async function save({ username, password }) {
  if (mongoose.connection.readyState !== 1) throw new Error('MongoDB is not connected.');
  const s = safeStorage();
  if (!s.isEncryptionAvailable()) throw new Error('Secure storage is not available on this computer.');
  const enc = s.encryptString(JSON.stringify({ username, password })).toString('base64');
  await Setting.updateOne({ key: 'credentials' }, { $set: { value: { enc, username } } }, { upsert: true });
}

async function clear() {
  if (mongoose.connection.readyState === 1) await Setting.deleteOne({ key: 'credentials' });
}

// Main process only. Returns {username,password} or null.
async function get() {
  try {
    if (mongoose.connection.readyState === 1) {
      const doc = await Setting.findOne({ key: 'credentials' }).lean();
      if (doc?.value?.enc) {
        return JSON.parse(safeStorage().decryptString(Buffer.from(doc.value.enc, 'base64')));
      }
    }
  } catch (_) { /* fall through to env */ }
  if (process.env.ADPOST4U_USERNAME && process.env.ADPOST4U_PASSWORD) {
    return { username: process.env.ADPOST4U_USERNAME, password: process.env.ADPOST4U_PASSWORD };
  }
  return null;
}

// Safe for the UI: never includes the password.
async function status() {
  let username = '';
  if (mongoose.connection.readyState === 1) {
    const doc = await Setting.findOne({ key: 'credentials' }).lean();
    username = doc?.value?.username || '';
  }
  const hasSaved = Boolean(username);
  const hasEnv = Boolean(process.env.ADPOST4U_USERNAME && process.env.ADPOST4U_PASSWORD);
  return { hasCredentials: hasSaved || hasEnv, username: username || (hasEnv ? process.env.ADPOST4U_USERNAME : ''), source: hasSaved ? 'secure storage' : hasEnv ? '.env file' : 'none' };
}

module.exports = { save, clear, get, status };
