const mongoose = require('mongoose');
const { readAppConfig, maskUri } = require('../config');

mongoose.set('strictQuery', true);

function isConnected() {
  return mongoose.connection.readyState === 1;
}

function status() {
  const cfg = readAppConfig();
  return { connected: isConnected(), dbName: cfg.dbName, uriMasked: maskUri(cfg.mongoUri) };
}

async function connect(override = {}) {
  const cfg = { ...readAppConfig(), ...override };
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  await mongoose.connect(cfg.mongoUri, { dbName: cfg.dbName, serverSelectionTimeoutMS: 6000 });
  // Create collections + indexes up front so Compass shows them immediately.
  const models = ['Listing', 'AutomationLog', 'SubmissionHistory', 'ApplicationSetting'];
  for (const name of models) {
    const Model = require(`../models/${name}`);
    await Model.createCollection().catch(() => {});
    await Model.syncIndexes().catch(() => {});
  }
  return status();
}

// Test a connection without touching the active one.
async function test({ uri, dbName } = {}) {
  const cfg = readAppConfig();
  const conn = mongoose.createConnection(uri || cfg.mongoUri, {
    dbName: dbName || cfg.dbName,
    serverSelectionTimeoutMS: 5000,
  });
  try {
    await conn.asPromise();
    await conn.db.admin().ping();
    return true;
  } finally {
    await conn.close().catch(() => {});
  }
}

async function disconnect() {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}

module.exports = { connect, disconnect, test, status, isConnected };
