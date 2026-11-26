// Tiny validation helpers for IPC payloads (the renderer is never trusted).
const mongoose = require('mongoose');

function fail(msg) {
  throw new Error(`Invalid request: ${msg}`);
}

const v = {
  obj(x, name = 'payload') {
    if (x === undefined || x === null) return {};
    if (typeof x !== 'object' || Array.isArray(x)) fail(`${name} must be an object`);
    return x;
  },
  str(x, name, { min = 0, max = 2000, optional = false } = {}) {
    if (x === undefined || x === null) {
      if (optional) return '';
      fail(`${name} is required`);
    }
    if (typeof x !== 'string') fail(`${name} must be text`);
    const s = x.trim();
    if (s.length < min) fail(`${name} is too short`);
    if (s.length > max) fail(`${name} is too long (max ${max})`);
    return s;
  },
  int(x, name, { min = 0, max = 1e9, def } = {}) {
    if ((x === undefined || x === null || x === '') && def !== undefined) return def;
    const n = Number(x);
    if (!Number.isInteger(n)) fail(`${name} must be a whole number`);
    if (n < min || n > max) fail(`${name} must be between ${min} and ${max}`);
    return n;
  },
  bool(x) {
    return x === true || x === 'true';
  },
  oneOf(x, list, name, def) {
    if ((x === undefined || x === null || x === '') && def !== undefined) return def;
    if (!list.includes(x)) fail(`${name} must be one of: ${list.join(', ')}`);
    return x;
  },
  id(x, name = 'id') {
    if (typeof x !== 'string' || !mongoose.isValidObjectId(x)) fail(`${name} is not a valid id`);
    return x;
  },
  email(x, name = 'email', { optional = true } = {}) {
    const s = v.str(x, name, { optional, max: 254 });
    if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail(`${name} is not a valid email address`);
    return s;
  },
  url(x, name = 'url') {
    const s = v.str(x, name, { max: 500 });
    let u;
    try { u = new URL(s); } catch (_) { fail(`${name} is not a valid URL`); }
    if (!['http:', 'https:'].includes(u.protocol)) fail(`${name} must start with http:// or https://`);
    return s.replace(/\/+$/, '');
  },
  strArray(x, name, { max = 50, itemMax = 500 } = {}) {
    if (!Array.isArray(x)) fail(`${name} must be a list`);
    if (x.length > max) fail(`${name} has too many items`);
    return x.map((i) => v.str(i, `${name} item`, { max: itemMax })).filter(Boolean);
  },
};

module.exports = v;
