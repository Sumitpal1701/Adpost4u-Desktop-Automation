const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const mongoose = require('mongoose');
const paths = require('../config/paths');

const SENSITIVE_KEY = /pass(word)?|secret|token|authorization|cookie|uri|credential/i;

function redact(value, depth = 0) {
  if (value == null || depth > 4) return value;
  if (Array.isArray(value)) return value.map((x) => redact(x, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(value)) out[k] = SENSITIVE_KEY.test(k) ? '***' : redact(val, depth + 1);
    return out;
  }
  if (typeof value === 'string') return value.replace(/(mongodb(?:\+srv)?:\/\/)[^@\s]+@/gi, '$1***@');
  return value;
}

class Logger extends EventEmitter {
  constructor() {
    super();
    this.runId = null;
  }

  setRun(id) {
    this.runId = id;
  }

  write(level, message, { listing, meta } = {}) {
    const entry = {
      level,
      message: String(redact(String(message))),
      runId: this.runId,
      listingId: listing?.listingId || null,
      listingTitle: listing?.title || null,
      meta: redact(meta),
      timestamp: new Date(),
    };
    const line = `${entry.timestamp.toISOString()} [${level.toUpperCase()}] ${entry.listingId ? `[${entry.listingId}] ` : ''}${entry.message}`;
    console.log(line);
    try {
      fs.appendFileSync(path.join(paths.logs, `app-${entry.timestamp.toISOString().slice(0, 10)}.log`), `${line}\n`);
    } catch (_) { /* logging must never crash the app */ }
    this.emit('log', entry);
    if (mongoose.connection.readyState === 1) {
      require('../models/AutomationLog').create(entry).catch(() => {});
    }
    return entry;
  }

  info(message, opts) { return this.write('info', message, opts); }
  warn(message, opts) { return this.write('warn', message, opts); }
  error(message, opts) { return this.write('error', message, opts); }
  success(message, opts) { return this.write('success', message, opts); }
}

module.exports = { Logger, redact };
