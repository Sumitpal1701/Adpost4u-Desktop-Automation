const crypto = require('crypto');
function newListingId() {
  return `LST-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}
module.exports = { newListingId };
