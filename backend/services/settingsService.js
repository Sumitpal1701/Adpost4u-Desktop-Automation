const mongoose = require('mongoose');
const Setting = require('../models/ApplicationSetting');
const v = require('../utils/validators');

const DEFAULTS = {
  baseUrl: 'https://www.adpost4u.com',
  imageDirectory: '',
  headless: false,
  slowMoMs: 0,
  delayBetweenListingsSec: 20,
  maxRetries: 2,
  retryDelaySec: 30,
  navTimeoutMs: 45000,
  actionTimeoutMs: 15000,
  loginTimeoutSec: 300,
  captchaTimeoutSec: 240,
  imageTimeoutSec: 60,
  imageVerifyMode: 'strict', // strict: fail the listing if uploads cannot be confirmed
  loginMode: 'auto',         // auto: saved credentials if any, else manual | manual | skip
  defaultCountry: 'India',
  defaultName: '',
  defaultEmail: '',
  defaultPhone: '',
  defaultCurrency: '₹',
  showEmail: false,
  successKeywords: [
    'has been published', 'just published', 'successfully', 'thanks for posting', 'thank you for',
    'check your inbox', 'validate your listing', 'awaiting', 'pending validation',
  ],
  selectorOverrides: {},
  appendWebsite: true, // add "Visit: <Website column>" to the description (the form has no website field)
  appendPhone: true,   // add "Contact: <phone>" to the description when the form has no phone field
  categoryAliases: { forsell: 'For sale', forsale: 'For sale' },
  subcategoryAliases: {
    'vehicles|bikes': 'Motorcycles', 'vehicles|bike': 'Motorcycles', 'vehicles|motorcycle': 'Motorcycles',
    'vehicles|motorbikes': 'Motorcycles', 'vehicles|motorbike': 'Motorcycles', 'vehicles|scooters': 'Motorcycles',
    'vehicles|scooter': 'Motorcycles', 'vehicles|twowheelers': 'Motorcycles', 'vehicles|twowheeler': 'Motorcycles',
    'vehicles|truck': 'Trucks - Commercial Vehicles', 'vehicles|trucks': 'Trucks - Commercial Vehicles',
    'vehicles|car': 'Cars', 'vehicles|carspares': 'Car Parts', 'vehicles|boats': 'Boats - Ships',
  },
};

// Top-level categories seen on the site. Subcategories are unknown until you press
// Automation > "Sync categories" (empty list = do not validate subcategories yet).
const DEFAULT_CATEGORY_TREE = {
  'For sale': ['Animals', 'Art - Collectibles', 'Barter', 'Books - Magazines', 'Cameras - Camera Accessories', 'CDs - Records', 'Cell Phones - Accessories', 'Clothing', 'Computers - Hardware', 'DVD', 'Electronics', 'For Babies - Infants', 'Garage Sale', 'Health - Beauty', 'Home - Furniture - Garden Supplies', 'Jewelry - Watches', 'Musical Instruments', 'Sporting Goods - Bicycles', 'Tickets', 'Toys - Games - Hobbies', 'Video Games - Consoles', 'Everything Else'],
  Vehicles: ['Cars', 'Car Parts', 'Motorcycles', 'Boats - Ships', 'RVs - Campers - Caravans', 'Trucks - Commercial Vehicles', 'Other Vehicles'],
  Classes: ['Computer - Multimedia Classes', 'Language Classes', 'Music - Theatre - Dance Classes', 'Tutoring - Private Lessons', 'Other Classes'],
  'Real estate': ['Houses - Apartments for Sale', 'Houses - Apartments for Rent', 'Rooms for Rent - Shared', 'Housing Swap', 'Vacation Rentals', 'Parking Spots', 'Land', 'Office - Commercial Space', 'Shops for Rent - Sale'],
  Services: ['Marketing & Advertising', 'Health - Beauty - Fitness', 'Financial & Legal', 'Travel & Tourism', 'Babysitter - Nanny', 'Casting - Auditions', 'Computer', 'Event Services', 'Horoscopes - Tarot', 'Household - Domestic Help', 'Moving - Storage', 'Repair', 'Writing - Editing - Translating', 'Other Services'],
  Community: ['Carpool', 'Community Activities', 'Events', 'Musicians - Artists - Bands', 'Volunteers', 'Lost And Found'],
  Jobs: ['Accounting - Finance', 'Advertising - Public Relations', 'Arts - Entertainment - Publishing', 'Clerical - Administrative', 'Customer Service', 'Education - Training', 'Engineering - Architecture', 'Healthcare', 'Human Resource', 'Internet', 'Legal', 'Manual Labor', 'Manufacturing - Operations', 'Marketing', 'Non-profit - Volunteer', 'Real Estate', 'Restaurant - Food Service', 'Retail', 'Sales', 'Technology', 'Other Jobs'],
  Matrimonial: ['Wedding Planners', 'Brides', 'Grooms'],
};

const normKey = (s) => String(s).toLowerCase().replace(/[^a-z0-9|]/g, '');
const aliasMap = (x, name) => {
  const o = v.obj(x, name);
  const out = {};
  for (const [k, val] of Object.entries(o)) {
    if (Object.keys(out).length >= 500) throw new Error(`${name} has too many entries.`);
    out[normKey(v.str(k, 'alias key', { min: 1, max: 200 }))] = v.str(val, 'alias value', { min: 1, max: 200 });
  }
  return out;
};

const SCHEMA = {
  baseUrl: (x) => v.url(x, 'Website URL'),
  imageDirectory: (x) => v.str(x, 'Image directory', { optional: true, max: 500 }),
  headless: (x) => v.bool(x),
  slowMoMs: (x) => v.int(x, 'Slow motion', { min: 0, max: 2000 }),
  delayBetweenListingsSec: (x) => v.int(x, 'Delay between listings', { min: 5, max: 3600 }),
  maxRetries: (x) => v.int(x, 'Max retries', { min: 0, max: 5 }),
  retryDelaySec: (x) => v.int(x, 'Retry delay', { min: 5, max: 600 }),
  navTimeoutMs: (x) => v.int(x, 'Page timeout', { min: 5000, max: 180000 }),
  actionTimeoutMs: (x) => v.int(x, 'Action timeout', { min: 2000, max: 120000 }),
  loginTimeoutSec: (x) => v.int(x, 'Login wait', { min: 30, max: 1800 }),
  captchaTimeoutSec: (x) => v.int(x, 'reCAPTCHA wait', { min: 30, max: 1800 }),
  categoryAliases: (x) => aliasMap(x, 'Category aliases'),
  subcategoryAliases: (x) => aliasMap(x, 'Subcategory aliases'),
  imageTimeoutSec: (x) => v.int(x, 'Image upload wait', { min: 5, max: 300 }),
  imageVerifyMode: (x) => v.oneOf(x, ['strict', 'lenient'], 'Image verification'),
  loginMode: (x) => v.oneOf(x, ['auto', 'manual', 'skip'], 'Login mode'),
  defaultCountry: (x) => v.str(x, 'Default country', { optional: true, max: 100 }),
  defaultName: (x) => v.str(x, 'Default name', { optional: true, max: 100 }),
  defaultEmail: (x) => v.email(x, 'Default email'),
  defaultPhone: (x) => v.str(x, 'Default phone', { optional: true, max: 30 }),
  defaultCurrency: (x) => v.str(x, 'Default currency', { optional: true, max: 5 }),
  showEmail: (x) => v.bool(x),
  appendWebsite: (x) => v.bool(x),
  appendPhone: (x) => v.bool(x),
  successKeywords: (x) => v.strArray(x, 'Success keywords', { max: 30, itemMax: 100 }),
  selectorOverrides: (x) => {
    const o = v.obj(x, 'Selector overrides');
    if (JSON.stringify(o).length > 20000) throw new Error('Selector overrides are too large.');
    const clean = {};
    for (const [section, fields] of Object.entries(o)) {
      if (!['login', 'form', 'result'].includes(section)) throw new Error(`Unknown selector section "${section}" (use login, form or result).`);
      clean[section] = {};
      for (const [key, val] of Object.entries(v.obj(fields, section))) {
        clean[section][key] = Array.isArray(val) ? v.strArray(val, `${section}.${key}`, { max: 20, itemMax: 300 }) : v.str(val, `${section}.${key}`, { max: 300 });
      }
    }
    return clean;
  },
};

async function getSettings() {
  let stored = {};
  if (mongoose.connection.readyState === 1) {
    const doc = await Setting.findOne({ key: 'app' }).lean();
    stored = doc?.value || {};
  }
  return {
    ...DEFAULTS,
    ...stored,
    categoryAliases: { ...DEFAULTS.categoryAliases, ...(stored.categoryAliases || {}) },
    subcategoryAliases: { ...DEFAULTS.subcategoryAliases, ...(stored.subcategoryAliases || {}) },
  };
}

async function saveSettings(patch) {
  if (mongoose.connection.readyState !== 1) throw new Error('MongoDB is not connected, so settings cannot be saved.');
  const input = v.obj(patch, 'settings');
  const clean = {};
  for (const [key, val] of Object.entries(input)) {
    if (!SCHEMA[key]) continue; // ignore unknown keys
    clean[key] = SCHEMA[key](val);
  }
  const current = await getSettings();
  const next = { ...current, ...clean };
  await Setting.updateOne({ key: 'app' }, { $set: { value: next } }, { upsert: true });
  return next;
}

async function getCategoryTree() {
  if (mongoose.connection.readyState === 1) {
    const doc = await Setting.findOne({ key: 'categoryTree' }).lean();
    if (doc?.value?.tree && Object.keys(doc.value.tree).length) return { tree: doc.value.tree, syncedAt: doc.value.syncedAt || null };
  }
  return { tree: DEFAULT_CATEGORY_TREE, syncedAt: null };
}

async function saveCategoryTree(tree) {
  await Setting.updateOne({ key: 'categoryTree' }, { $set: { value: { tree, syncedAt: new Date() } } }, { upsert: true });
}

// kind: 'category' | 'subcategory'. Remembers "Excel text -> real site label".
async function saveAlias({ kind, parent, value, target }) {
  const s = await getSettings();
  const k = normKey(kind === 'subcategory' ? `${parent}|${value}` : value);
  const field = kind === 'subcategory' ? 'subcategoryAliases' : 'categoryAliases';
  return saveSettings({ [field]: { ...s[field], [k]: target } });
}

module.exports = { DEFAULTS, getSettings, saveSettings, getCategoryTree, saveCategoryTree, saveAlias, normKey };
