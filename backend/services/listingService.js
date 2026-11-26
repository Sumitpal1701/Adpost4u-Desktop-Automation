const Listing = require('../models/Listing');
const SubmissionHistory = require('../models/SubmissionHistory');
const AutomationLog = require('../models/AutomationLog');
const v = require('../utils/validators');
const { makeListingKey, makeContentHash } = require('../utils/hash');
const { escapeRegex } = require('../utils/text');

async function list({ search = '', status = '', page = 1, pageSize = 25 } = {}) {
  const q = {};
  if (status) q.status = v.oneOf(status, Listing.STATUSES, 'status');
  const s = v.str(search, 'search', { optional: true, max: 100 });
  if (s) {
    const rx = new RegExp(escapeRegex(s), 'i');
    q.$or = [{ title: rx }, { listingId: rx }, { category: rx }, { subcategory: rx }, { 'location.city': rx }, { 'contact.email': rx }];
  }
  const p = v.int(page, 'page', { min: 1, max: 100000, def: 1 });
  const size = v.int(pageSize, 'pageSize', { min: 5, max: 200, def: 25 });
  const [items, total] = await Promise.all([
    Listing.find(q).sort({ excelRow: 1, createdAt: 1 }).skip((p - 1) * size).limit(size).lean(),
    Listing.countDocuments(q),
  ]);
  return { items, total, page: p, pageSize: size };
}

async function get(id) {
  const doc = await Listing.findById(v.id(id)).lean();
  if (!doc) throw new Error('Listing not found.');
  const history = await SubmissionHistory.find({ listing: id }).sort({ createdAt: -1 }).limit(20).lean();
  return { listing: doc, history };
}

async function update(id, patch) {
  const doc = await Listing.findById(v.id(id));
  if (!doc) throw new Error('Listing not found.');
  if (doc.status === 'Processing') throw new Error('This listing is being processed right now. Stop the automation first.');
  const p = v.obj(patch, 'listing');
  const text = (k, max, opt = true) => (p[k] !== undefined ? v.str(p[k], k, { optional: opt, max }) : undefined);

  const set = {};
  const assign = (path, val) => { if (val !== undefined) set[path] = val; };
  assign('title', p.title !== undefined ? v.str(p.title, 'title', { min: 1, max: 200 }) : undefined);
  assign('description', text('description', 20000));
  assign('category', text('category', 200));
  assign('subcategory', text('subcategory', 200));
  assign('currency', text('currency', 5));
  assign('websiteUrl', text('websiteUrl', 500));
  if (p.price !== undefined) {
    if (p.price === '' || p.price === null) set.price = null;
    else {
      const n = Number(p.price);
      if (!Number.isFinite(n) || n < 0) throw new Error('Price must be a positive number.');
      set.price = n;
    }
  }
  const loc = v.obj(p.location, 'location');
  for (const k of ['country', 'state', 'city', 'cityArea', 'address']) assign(`location.${k}`, loc[k] !== undefined ? v.str(loc[k], k, { optional: true, max: 300 }) : undefined);
  const con = v.obj(p.contact, 'contact');
  assign('contact.name', con.name !== undefined ? v.str(con.name, 'name', { optional: true, max: 100 }) : undefined);
  assign('contact.email', con.email !== undefined ? v.email(con.email, 'email') : undefined);
  assign('contact.phone', con.phone !== undefined ? v.str(con.phone, 'phone', { optional: true, max: 30 }) : undefined);
  if (p.imagePaths !== undefined) set.imagePaths = v.strArray(p.imagePaths, 'images', { max: 30 });
  if (p.status !== undefined) set.status = v.oneOf(p.status, ['Pending', 'Skipped'], 'status');

  doc.set(set);
  const merged = {
    title: doc.title, description: doc.description, category: doc.category, subcategory: doc.subcategory,
    price: doc.price, currency: doc.currency, country: doc.location?.country, state: doc.location?.state,
    city: doc.location?.city, cityArea: doc.location?.cityArea, address: doc.location?.address,
    name: doc.contact?.name, email: doc.contact?.email, phone: doc.contact?.phone, websiteUrl: doc.websiteUrl,
    images: doc.imagePaths || [],
  };
  doc.listingKey = makeListingKey(merged);
  doc.contentHash = makeContentHash(merged);
  try {
    await doc.save();
  } catch (err) {
    if (err.code === 11000) throw new Error('Another listing already has the same title, category and location.');
    throw err;
  }
  return doc.toObject();
}

async function remove(id) {
  const doc = await Listing.findById(v.id(id));
  if (!doc) throw new Error('Listing not found.');
  if (doc.status === 'Processing') throw new Error('Cannot delete a listing that is being processed.');
  await doc.deleteOne();
  return true;
}

async function removeUnposted() {
  const res = await Listing.deleteMany({ status: { $in: ['Pending', 'Failed', 'Skipped'] } });
  return { deleted: res.deletedCount };
}

async function retry(id, { confirm = false } = {}) {
  const doc = await Listing.findById(v.id(id));
  if (!doc) throw new Error('Listing not found.');
  if (doc.status === 'Processing') throw new Error('This listing is being processed right now.');
  if (doc.status === 'Success') throw new Error('This listing was already published successfully.');
  if (doc.needsManualCheck && !confirm) {
    throw new Error('This listing may already be live on Adpost4u. Check the site first, then confirm the retry.');
  }
  doc.status = 'Pending';
  doc.errorMessage = '';
  doc.needsManualCheck = false;
  await doc.save();
  return doc.toObject();
}

// Only listings that definitely did NOT post (needsManualCheck=false) are re-queued in bulk.
async function retryAllFailed({ includeFlagged = false } = {}) {
  const filter = includeFlagged ? { status: 'Failed' } : { status: 'Failed', needsManualCheck: { $ne: true } };
  const res = await Listing.updateMany(filter, { $set: { status: 'Pending', errorMessage: '', needsManualCheck: false } });
  return { requeued: res.modifiedCount };
}

async function stats() {
  const rows = await Listing.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
  const c = Object.fromEntries(Listing.STATUSES.map((s) => [s, 0]));
  rows.forEach((r) => { c[r._id] = r.n; });
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const finished = c.Success + c.Failed;
  return {
    total, pending: c.Pending, processing: c.Processing, success: c.Success, failed: c.Failed, skipped: c.Skipped,
    manualCheck: await Listing.countDocuments({ needsManualCheck: true }),
    successRate: finished ? Math.round((c.Success / finished) * 1000) / 10 : 0,
  };
}

async function recentLogs({ limit = 200 } = {}) {
  const n = v.int(limit, 'limit', { min: 1, max: 1000, def: 200 });
  const docs = await AutomationLog.find({}).sort({ timestamp: -1 }).limit(n).lean();
  return docs.reverse().map(({ level, message, listingId, listingTitle, timestamp }) => ({ level, message, listingId, listingTitle, timestamp }));
}

async function historyList({ page = 1, pageSize = 25, status = '', search = '' } = {}) {
  const q = {};
  if (status) q.status = v.oneOf(status, Listing.STATUSES, 'status');
  const s = v.str(search, 'search', { optional: true, max: 100 });
  if (s) q.$or = [{ listingTitle: new RegExp(escapeRegex(s), 'i') }, { listingId: new RegExp(escapeRegex(s), 'i') }];
  const p = v.int(page, 'page', { min: 1, max: 100000, def: 1 });
  const size = v.int(pageSize, 'pageSize', { min: 5, max: 200, def: 25 });
  const [items, total] = await Promise.all([
    SubmissionHistory.find(q).sort({ createdAt: -1 }).skip((p - 1) * size).limit(size).lean(),
    SubmissionHistory.countDocuments(q),
  ]);
  return { items, total, page: p, pageSize: size };
}

async function historyGet(id) {
  const doc = await SubmissionHistory.findById(v.id(id)).lean();
  if (!doc) throw new Error('History entry not found.');
  return doc;
}

module.exports = { list, get, update, remove, removeUnposted, retry, retryAllFailed, stats, recentLogs, historyList, historyGet };
