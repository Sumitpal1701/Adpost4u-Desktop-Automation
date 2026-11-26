// Every selector is a LIST of candidates; the bot uses the first one that exists on the page.
// These are best guesses based on the standard Osclass 3.x markup the site runs on (the site
// footer/meta says "Osclass 3.8.0"). They have NOT been verified against the live form, because
// the category picker and image uploader are built by JavaScript.
// Use  Automation > "Inspect form"  to dump the real form, then fix anything wrong in
// Settings > Selector overrides (no code changes needed).
const DEFAULT_SELECTORS = {
  login: {
    url: '/user/login',
    email: ['input[name="email"]', '#email', 'input[type="email"]'],
    password: ['input[name="password"]', '#password', 'input[type="password"]'],
    submit: ['form[action*="login"] button[type="submit"]', 'form[action*="login"] input[type="submit"]', 'button[type="submit"]', 'input[type="submit"]'],
    loggedInIndicator: ['a[href*="/user/logout"]', 'a[href*="logout"]'],
    captcha: ['iframe[src*="recaptcha"]', '.g-recaptcha', '[class*="captcha" i]'],
  },
  form: {
    url: '/item/new',
    formRoot: ['form[name="item"]', 'form:has(input[name^="title"])', 'form:has(textarea[name^="description"])'],
    title: ['input[name="title[en_US]"]', 'input[name^="title["]', '#title'],
    description: ['textarea[name="description[en_US]"]', 'textarea[name^="description["]', '#description'],
  categorySelects: ['select[id^="select_"]', 'select[name^="select_"]'],
    price: ['input[name="price"]', '#price'],
    currency: ['select[name="currency"]', '#currency'],
    country: ['select#countryId', 'select[name="countryId"]'],
    countryText: ['input#country', 'input[name="country"]'],
    region: ['select#regionId', 'select[name="regionId"]'],
    regionText: ['input#region', 'input[name="region"]'],
    city: ['select#cityId', 'select[name="cityId"]'],
    cityText: ['input#city', 'input[name="city"]'],
    cityArea: ['input#cityArea', 'input[name="cityArea"]'],
    address: ['input#address', 'input[name="address"]'],
    contactName: ['input[name="contactName"]', '#contactName'],
    contactEmail: ['input[name="contactEmail"]', '#contactEmail'],
    contactPhone: ['input[name="contactPhone"]', 'input[name*="phone" i]', 'input[id*="phone" i]'],
    showEmail: ['input[name="showEmail"]', '#showEmail'],
    fileInput: ['input[type="file"]'],
    uploadSuccess: ['.qq-upload-success'],
    uploadFailed: ['.qq-upload-fail'],
    captchaToken: ['textarea[name="g-recaptcha-response"]', '#g-recaptcha-response'],
    captchaFrame: ['iframe[src*="recaptcha"][src*="anchor"]'],
    descriptionFrame: ['iframe[id$="_ifr"]', '.mce-edit-area iframe', '.tox-edit-area iframe'],
    submit: ['form[name="item"] button[type="submit"]', 'form[name="item"] input[type="submit"]', 'button:has-text("Publish")', 'input[type="submit"][value*="Publish" i]', 'button[type="submit"]'],
  },
  result: {
    flash: ['.flashmessage', '#flash_js', '.alert', '.flash-message'],
    error: ['.flashmessage-error', '.alert-danger', '.alert-error', 'label.error', 'span.error', 'p.error'],
  },
};

function buildSelectors(overrides = {}) {
  const out = JSON.parse(JSON.stringify(DEFAULT_SELECTORS));
  for (const [section, fields] of Object.entries(overrides || {})) {
    if (!out[section]) continue;
    for (const [key, value] of Object.entries(fields || {})) {
      if (typeof out[section][key] === 'string') out[section][key] = String(Array.isArray(value) ? value[0] : value);
      else out[section][key] = Array.isArray(value) ? value : [String(value)];
    }
  }
  return out;
}

module.exports = { DEFAULT_SELECTORS, buildSelectors };
