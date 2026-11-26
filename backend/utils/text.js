// Helpers for matching Excel text against <select> option labels.
const ALIASES = [
  ['odisha', 'orissa'],
  ['uttarakhand', 'uttaranchal'],
  ['bengaluru', 'bangalore'],
  ['gurugram', 'gurgaon'],
  ['mysuru', 'mysore'],
  ['kolkata', 'calcutta'],
  ['chennai', 'madras'],
  ['mumbai', 'bombay'],
  ['puducherry', 'pondicherry'],
  ['thiruvananthapuram', 'trivandrum'],
  ['vadodara', 'baroda'],
];

const clean = (s) =>
  String(s ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/^[\s\-–—•>»·]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

function variants(text) {
  const t = clean(text);
  const out = [t];
  for (const group of ALIASES) if (group.includes(t)) out.push(...group.filter((g) => g !== t));
  return out;
}

// options: [{value,label}] -> best option or null
function matchOption(options, text) {
  if (!clean(text)) return null;
  const usable = options.filter((o) => o.value !== '' && o.value != null && clean(o.label) !== '');
  for (const t of variants(text)) {
    const hit =
      usable.find((o) => clean(o.label) === t) ||
      usable.find((o) => clean(o.label).startsWith(t)) ||
      usable.find((o) => clean(o.label).includes(t));
    if (hit) return hit;
  }
  return null;
}

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = { clean, matchOption, escapeRegex };
