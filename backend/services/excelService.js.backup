const path = require('path');
const ExcelJS = require('exceljs');
const Listing = require('../models/Listing');
const mongoose = require('mongoose');
const { makeListingKey, makeContentHash } = require('../utils/hash');
const { newListingId } = require('../utils/ids');
const { matchOption } = require('../utils/text');

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Fields we understand. "aliases" are normalised header names used for auto-mapping.
const FIELDS = [
  { key: 'title', label: 'Title', required: true, aliases: ['title', 'adtitle', 'listingtitle', 'heading', 'headline', 'producttitle'] },
  { key: 'description', label: 'Description', required: true, aliases: ['description', 'desc', 'details', 'addescription', 'content', 'body', 'adtext'] },
  { key: 'category', label: 'Category', required: true, aliases: ['category', 'maincategory', 'cat', 'parentcategory'] },
  { key: 'subcategory', label: 'Subcategory', aliases: ['subcategory', 'subcat', 'childcategory'] },
  { key: 'price', label: 'Price', aliases: ['price', 'cost', 'amount', 'rate'] },
  { key: 'currency', label: 'Currency', aliases: ['currency'] },
  { key: 'city', label: 'City', required: true, aliases: ['city', 'town', 'location'] },
  { key: 'state', label: 'State / Region', required: true, aliases: ['state', 'region', 'province'] },
  { key: 'country', label: 'Country', required: true, aliases: ['country', 'nation'] },
  { key: 'cityArea', label: 'City area', aliases: ['cityarea', 'area', 'locality', 'neighborhood', 'neighbourhood'] },
  { key: 'address', label: 'Address', aliases: ['address', 'streetaddress', 'fulladdress'] },
  { key: 'name', label: 'Contact name', aliases: ['name', 'contactname', 'sellername', 'seller', 'publisher', 'businessname', 'companyname'] },
  { key: 'email', label: 'Email', required: true, aliases: ['email', 'emailid', 'emailaddress', 'contactemail', 'selleremail', 'mail'] },
  { key: 'phone', label: 'Phone', aliases: ['phone', 'phoneno', 'phonenumber', 'mobile', 'mobileno', 'mobilenumber', 'contactno', 'contactnumber', 'contactphone', 'telephone', 'contact', 'whatsapp'] },
  { key: 'images', label: 'Images', aliases: ['images', 'image', 'imagepath', 'imagepaths', 'imagename', 'imagenames', 'photos', 'photo', 'pictures', 'imageurl', 'imageurls', 'imagefile', 'imagefilename'] },
  { key: 'websiteUrl', label: 'Website URL', aliases: ['websiteurl', 'website', 'url', 'link', 'weburl'] },
];

const MAX_ROWS = 5000;

function cellToString(v, preferLink = false) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('').trim();
    if (v.formula !== undefined || v.sharedFormula !== undefined) return cellToString(v.result);
    if (v.hyperlink) return preferLink ? String(v.hyperlink).trim() : cellToString(v.text) || String(v.hyperlink).trim();
    if (v.error) return '';
    if (v.text !== undefined) return cellToString(v.text);
    return '';
  }
  return String(v).trim();
}

async function readSheet(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.xls') {
    throw new Error('Old .xls files cannot be read. Open the file in Excel, choose File > Save As > "Excel Workbook (*.xlsx)", then import the .xlsx file.');
  }
  if (!['.xlsx', '.csv'].includes(ext)) throw new Error('Please choose an .xlsx (or .csv) file.');

  const wb = new ExcelJS.Workbook();
  if (ext === '.csv') await wb.csv.readFile(filePath);
  else await wb.xlsx.readFile(filePath);

  const ws = wb.worksheets.find((w) => w.actualRowCount > 0);
  if (!ws) throw new Error('The file has no data.');

  let headerRowNum = null;
  for (let r = 1; r <= ws.rowCount && r <= 20; r += 1) {
    let n = 0;
    ws.getRow(r).eachCell({ includeEmpty: false }, () => { n += 1; });
    if (n > 0) { headerRowNum = r; break; }
  }
  if (!headerRowNum) throw new Error('Could not find a header row.');

  const headers = [];
  const seen = new Map();
  const headerRow = ws.getRow(headerRowNum);
  for (let c = 1; c <= ws.columnCount; c += 1) {
    let h = cellToString(headerRow.getCell(c).value) || `Column ${c}`;
    const count = (seen.get(h) || 0) + 1;
    seen.set(h, count);
    if (count > 1) h = `${h} (${count})`;
    headers.push(h);
  }

  const linkish = headers.map((h) => /url|link|website/i.test(h));
  const rows = [];
  for (let r = headerRowNum + 1; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const values = {};
    let any = false;
    headers.forEach((h, i) => {
      const s = cellToString(row.getCell(i + 1).value, linkish[i]);
      values[h] = s;
      if (s) any = true;
    });
    if (any) rows.push({ rowNumber: r, values });
  }
  if (rows.length > MAX_ROWS) throw new Error(`The file has ${rows.length} rows; the limit is ${MAX_ROWS}. Split it into smaller files.`);
  return { sheetName: ws.name, headers, rows };
}

function autoMap(headers) {
  const used = new Set();
  const mapping = {};
  for (const f of FIELDS) {
    const hit = headers.find((h) => !used.has(h) && f.aliases.includes(norm(h)));
    mapping[f.key] = hit || null;
    if (hit) used.add(hit);
  }
  return mapping;
}

function parsePrice(text) {
  if (!text) return { value: null };
  const cleaned = String(text).replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  if (!cleaned) return { value: null, bad: true };
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? { value: n } : { value: null, bad: true };
}

// Turns the Excel category/subcategory text into the site's exact labels (using aliases),
// or reports exactly what is wrong. tree = { "For sale": ["Animals", ...], ... }
function resolveCategory(rawCat, rawSub, ctx) {
  const tree = ctx.tree || {};
  const cats = Object.keys(tree);
  const out = { category: rawCat, subcategory: rawSub, issues: [], problem: null };
  if (!cats.length || !rawCat) return out;

  const catTarget = (ctx.catAliases || {})[norm(rawCat)] || rawCat;
  const cm = matchOption(cats.map((c) => ({ value: c, label: c })), catTarget);
  if (!cm) {
    out.issues.push(`Category "${rawCat}" is not a site category (use: ${cats.join(', ')})`);
    out.problem = { kind: 'category', parent: '', value: rawCat, options: cats };
    return out;
  }
  out.category = cm.value;

  const subs = tree[cm.value] || [];
  if (!subs.length) return out; // subcategories not synced yet: keep Excel text
  if (!rawSub) {
    out.issues.push(`Subcategory is required for "${cm.value}"`);
    out.problem = { kind: 'subcategory', parent: cm.value, value: '', options: subs };
    return out;
  }
  const subTarget = (ctx.subAliases || {})[`${norm(cm.value)}|${norm(rawSub)}`] || rawSub;
  const sm = matchOption(subs.map((c) => ({ value: c, label: c })), subTarget);
  if (!sm) {
    out.issues.push(`Subcategory "${rawSub}" is not under "${cm.value}"`);
    out.problem = { kind: 'subcategory', parent: cm.value, value: rawSub, options: subs };
    return out;
  }
  out.subcategory = sm.value;
  return out;
}

function buildRecords(rows, mapping, ctx = {}) {
  const defaults = ctx.defaults || {};
  const seenKeys = new Map();
  return rows.map(({ rowNumber, values }) => {
    const get = (k) => (mapping[k] ? String(values[mapping[k]] ?? '').trim() : '');
    const d = {
      title: get('title'),
      description: get('description'),
      category: get('category'),
      subcategory: get('subcategory'),
      currency: get('currency') || defaults.defaultCurrency || '',
      city: get('city'),
      state: get('state'),
      country: get('country') || defaults.defaultCountry || '',
      cityArea: get('cityArea'),
      address: get('address'),
      name: get('name') || defaults.defaultName || '',
      email: get('email') || defaults.defaultEmail || '',
      phone: get('phone') || defaults.defaultPhone || '',
      websiteUrl: get('websiteUrl'),
      images: get('images').split(/[;\n|,]+/).map((s) => s.trim()).filter(Boolean),
    };
    const price = parsePrice(get('price'));
    d.price = price.value;

    const issues = [];
    const cat = resolveCategory(d.category, d.subcategory, ctx);
    d.category = cat.category;
    d.subcategory = cat.subcategory;
    issues.push(...cat.issues);
    for (const f of FIELDS) {
      if (f.required && !d[f.key]) issues.push(`Missing ${f.label}`);
    }
    if (price.bad) issues.push('Price is not a valid number');
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) issues.push('Email is not valid');
    if (d.phone && !/^\+?[0-9 ()\-]{7,20}$/.test(d.phone)) issues.push('Phone number looks invalid');
    if (d.websiteUrl && !/^https?:\/\/\S+$/i.test(d.websiteUrl)) issues.push('Website URL must start with http:// or https://');
    if (d.title.length > 200) issues.push('Title is longer than 200 characters');

    const key = makeListingKey(d);
    if (seenKeys.has(key)) issues.push(`Duplicate of row ${seenKeys.get(key)} in this file`);
    else seenKeys.set(key, rowNumber);

    return { excelRow: rowNumber, data: d, issues, catProblem: cat.problem, valid: issues.length === 0, listingKey: key, contentHash: makeContentHash(d) };
  });
}

const normTitle = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();

// Existing ads are matched by title + city + state; if the city/state changed in Excel, a unique
// title is still treated as the same ad (so fixing a row never creates a duplicate).
async function existingMap(recs) {
  const out = { byKey: new Map(), byTitle: new Map() };
  if (mongoose.connection.readyState !== 1 || !recs.length) return out;
  const titles = [...new Set(recs.map((r) => r.data.title))];
  const docs = await Listing.find({ title: { $in: titles } }).select('title location.city location.state contentHash status').lean();
  for (const d of docs) {
    out.byKey.set(makeListingKey({ title: d.title, city: d.location?.city, state: d.location?.state }), d);
    const t = normTitle(d.title);
    out.byTitle.set(t, [...(out.byTitle.get(t) || []), d]);
  }
  return out;
}

function lookup(ex, r) {
  const hit = ex.byKey.get(r.listingKey);
  if (hit) return hit;
  const same = ex.byTitle.get(normTitle(r.data.title)) || [];
  return same.length === 1 ? same[0] : null;
}

async function preview(filePath, mapping, ctx) {
  const parsed = await readSheet(filePath);
  const map = mapping && typeof mapping === 'object' ? mapping : autoMap(parsed.headers);
  const recs = buildRecords(parsed.rows, map, ctx);
  const existing = await existingMap(recs.filter((r) => r.valid));
  const rows = recs.map((r) => {
    const ex = lookup(existing, r);
    return {
      excelRow: r.excelRow,
      title: r.data.title,
      category: [r.data.category, r.data.subcategory].filter(Boolean).join(' › '),
      city: r.data.city,
      state: r.data.state,
      price: r.data.price,
      email: r.data.email,
      images: r.data.images.length,
      valid: r.valid,
      issues: r.issues,
      existing: ex ? (ex.contentHash === r.contentHash ? 'unchanged' : 'changed') : 'new',
    };
  });
  const summary = {
    total: rows.length,
    valid: rows.filter((r) => r.valid).length,
    invalid: rows.filter((r) => !r.valid).length,
    new: rows.filter((r) => r.valid && r.existing === 'new').length,
    changed: rows.filter((r) => r.valid && r.existing === 'changed').length,
    unchanged: rows.filter((r) => r.valid && r.existing === 'unchanged').length,
  };
  const fixMap = new Map();
  for (const r of recs) {
    if (!r.catProblem || !r.catProblem.value) continue;
    const k = `${r.catProblem.kind}|${r.catProblem.parent}|${r.catProblem.value}`;
    const f = fixMap.get(k) || { ...r.catProblem, count: 0 };
    f.count += 1;
    fixMap.set(k, f);
  }
  return {
    fixes: [...fixMap.values()],
    sheetName: parsed.sheetName,
    headers: parsed.headers,
    mapping: map,
    fields: FIELDS.map(({ key, label, required }) => ({ key, label, required: Boolean(required) })),
    rows: rows.slice(0, 1000),
    truncated: rows.length > 1000,
    summary,
  };
}

function toDoc(r, sourceFile, sourceDir) {
  const d = r.data;
  return {
    listingId: newListingId(),
    listingKey: r.listingKey,
    contentHash: r.contentHash,
    excelRow: r.excelRow,
    sourceFile,
    sourceDir,
    title: d.title,
    description: d.description,
    category: d.category,
    subcategory: d.subcategory,
    price: d.price,
    currency: d.currency,
    location: { country: d.country, state: d.state, city: d.city, cityArea: d.cityArea, address: d.address },
    contact: { name: d.name, email: d.email, phone: d.phone },
    websiteUrl: d.websiteUrl,
    imagePaths: d.images,
    importedAt: new Date(),
    status: 'Pending',
  };
}

async function importFile(filePath, mapping, mode, ctx) {
  if (mongoose.connection.readyState !== 1) throw new Error('MongoDB is not connected.');
  const parsed = await readSheet(filePath);
  const map = mapping || autoMap(parsed.headers);
  const recs = buildRecords(parsed.rows, map, ctx);
  const valid = recs.filter((r) => r.valid);
  const existing = await existingMap(valid);
  const sourceFile = path.basename(filePath);
  const sourceDir = path.dirname(filePath);

  const ops = [];
  const result = { total: recs.length, invalid: recs.length - valid.length, inserted: 0, updated: 0, unchanged: 0, skippedExisting: 0 };
  for (const r of valid) {
    const ex = lookup(existing, r);
    if (!ex) {
      ops.push({ insertOne: { document: toDoc(r, sourceFile, sourceDir) } });
    } else if (mode !== 'update') {
      result.skippedExisting += 1;
    } else if (ex.contentHash === r.contentHash) {
      result.unchanged += 1;
    } else {
      const { listingId, importedAt, status, ...fields } = toDoc(r, sourceFile, sourceDir); // keeps the new listingKey
      const set = { ...fields };
      // A failed listing with corrected data deserves another go; successful ones keep their status.
      if (ex.status === 'Failed') Object.assign(set, { status: 'Pending', errorMessage: '', needsManualCheck: false });
      ops.push({ updateOne: { filter: { _id: ex._id }, update: { $set: set } } });
    }
  }
  if (ops.length) {
    try {
      const res = await Listing.bulkWrite(ops, { ordered: false });
      result.inserted = res.insertedCount;
      result.updated = res.modifiedCount;
    } catch (err) {
      if (err.result) {
        result.inserted = err.result.insertedCount || 0;
        result.updated = err.result.modifiedCount || 0;
        result.errors = (err.writeErrors || []).length;
      } else {
        throw err;
      }
    }
  }
  return result;
}

async function writeTemplate(filePath, tree) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Listings');
  const headers = ['Title', 'Description', 'Category', 'Subcategory', 'Price', 'City', 'State', 'Country', 'Name', 'Email', 'Phone', 'Images', 'Website URL'];
  ws.columns = headers.map((h) => ({ header: h, key: h, width: h === 'Description' ? 50 : 22 }));
  ws.getRow(1).font = { bold: true };
  ws.addRow({ Title: 'Example: Suzuki Access 125 - Test Ride', Description: 'Write the ad text here.', Category: 'Vehicles', Subcategory: 'Motorcycles', Price: 85000, City: 'Bengaluru', State: 'Karnataka', Country: 'India', Name: 'Dealer name', Email: 'you@example.com', Phone: '9999999999', Images: 'access125.jpg', 'Website URL': '' });

  const cs = wb.addWorksheet('Categories');
  const cats = Object.keys(tree || {});
  cs.getCell('A1').value = 'Category';
  cs.getCell('C1').value = 'Category';
  cs.getCell('D1').value = 'Subcategory (type exactly as shown)';
  cs.getRow(1).font = { bold: true };
  cats.forEach((c, i) => { cs.getCell(`A${i + 2}`).value = c; });
  let row = 2;
  for (const c of cats) {
    for (const sub of tree[c] || []) { cs.getCell(`C${row}`).value = c; cs.getCell(`D${row}`).value = sub; row += 1; }
  }
  cs.getColumn(1).width = 22; cs.getColumn(3).width = 22; cs.getColumn(4).width = 45;
  if (cats.length) {
    for (let r = 2; r <= 500; r += 1) {
      ws.getCell(`C${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`Categories!$A$2:$A$${cats.length + 1}`] };
    }
  }
  await wb.xlsx.writeFile(filePath);
}

module.exports = { writeTemplate, FIELDS, readSheet, autoMap, buildRecords, preview, importFile };
