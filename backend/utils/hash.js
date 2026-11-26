const crypto = require('crypto');

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Identity of an ad: same title + city + state = same listing. (Category is NOT part of it, so
// correcting a category in Excel and re-importing updates the ad instead of creating a duplicate.)
function makeListingKey(d) {
  return sha([d.title, d.city, d.state].map(norm).join('|'));
}

// Fingerprint of ALL content, used to detect that a re-imported row changed.
function makeContentHash(d) {
  const parts = [
    d.title, d.description, d.category, d.subcategory, d.price, d.currency, d.country, d.state, d.city,
    d.cityArea, d.address, d.name, d.email, d.phone, d.websiteUrl, (d.images || []).join('|'),
  ];
  return sha(parts.map(norm).join('\u0001'));
}

module.exports = { makeListingKey, makeContentHash };
