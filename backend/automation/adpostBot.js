const fs = require('fs');
const path = require('path');
const paths = require('../config/paths');
const { AutomationError } = require('../utils/errors');
const { buildSelectors } = require('./selectors');
const { matchOption, clean } = require('../utils/text');
const { sleep } = require('../utils/sleep');

const ITEM_URL_RES = [/\/\d{5,}\/[a-z0-9][a-z0-9-]*\/?(\?.*)?$/i, /\/item\/\d+/i, /[?&]page=item&id=\d+/i];

// Find the first candidate selector that exists (and is visible unless state === 'attached').
async function findFirst(page, candidates, { state = 'visible', timeout = 3000 } = {}) {
  const deadline = Date.now() + timeout;
  do {
    for (const c of candidates) {
      const loc = page.locator(c).first();
      if (await loc.count().catch(() => 0)) {
        if (state === 'attached') return loc;
        if (await loc.isVisible().catch(() => false)) return loc;
      }
    }
    await sleep(200);
  } while (Date.now() < deadline);
  return null;
}

async function collectTexts(page, candidates) {
  const loc = page.locator(candidates.join(', '));
  const n = Math.min(await loc.count().catch(() => 0), 25);
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const el = loc.nth(i);
    if (await el.isVisible().catch(() => false)) {
      const t = (await el.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
      if (t) out.push(t.slice(0, 500));
    }
  }
  return [...new Set(out)];
}

class AdpostBot {
  constructor({ settings, logger, getCredentials, isStopped }) {
    this.s = settings;
    this.log = logger;
    this.getCredentials = getCredentials;
    this.isStopped = isStopped || (() => false);
    this.S = buildSelectors(settings.selectorOverrides);
    this.context = null;
    this.page = null;
    this.alive = false;
    this.onStep = () => {};
    this.onWaitingLogin = () => {};
    this.onWaitingCaptcha = () => {};
  }

  url(p) {
    return new URL(p, this.s.baseUrl.endsWith('/') ? this.s.baseUrl : `${this.s.baseUrl}/`).toString();
  }

  isAlive() {
    return Boolean(this.alive && this.context && this.page && !this.page.isClosed());
  }

  async launch() {
    if (this.alive && this.context) return;
    const { chromium } = require('playwright');
    const opts = {
      headless: Boolean(this.s.headless),
      slowMo: this.s.slowMoMs || 0,
      viewport: this.s.headless ? { width: 1366, height: 900 } : null,
      args: ['--start-maximized'],
    };
    if (paths.isPackaged) {
      opts.executablePath = chromium.executablePath().replace('app.asar', 'app.asar.unpacked');
    }
    this.log.info('Launching browser...');
    // A persistent profile keeps your Adpost4u login between runs.
    this.context = await chromium.launchPersistentContext(paths.browserProfile, opts);
    this.alive = true;
    this.context.on('close', () => {
      this.alive = false;
      this.page = null;
    });
    this.context.setDefaultTimeout(this.s.actionTimeoutMs);
    this.context.setDefaultNavigationTimeout(this.s.navTimeoutMs);
    this.page = this.context.pages()[0] || (await this.context.newPage());
  }

  async close() {
    const ctx = this.context;
    this.context = null;
    this.alive = false;
    this.page = null;
    if (ctx) await ctx.close().catch(() => {});
  }

  async getPage() {
    if (!this.alive) await this.launch();
    if (!this.page || this.page.isClosed()) {
      this.page = this.context.pages().find((p) => !p.isClosed()) || (await this.context.newPage());
    }
    return this.page;
  }

  async goto(url) {
    const page = await this.getPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: this.s.navTimeoutMs });
    return page;
  }

  async exists(candidates) {
    const page = await this.getPage();
    for (const c of candidates) if (await page.locator(c).count().catch(() => 0)) return true;
    return false;
  }

  async isLoggedIn() {
    return this.exists(this.S.login.loggedInIndicator);
  }

  // Never bypasses CAPTCHA/OTP: when anything human-only appears, we wait for YOU.
  async ensureLoggedIn() {
    if (this.s.loginMode === 'skip') {
      this.log.info('Login step skipped (Settings > Login mode = skip).');
      return;
    }
    const page = await this.goto(this.url(this.S.login.url));
    if (await this.isLoggedIn()) {
      this.log.success('Already logged in to Adpost4u.');
      return;
    }
    const creds = this.s.loginMode === 'auto' ? await this.getCredentials() : null;
    const captcha = await this.exists(this.S.login.captcha);
    if (creds && !captcha) {
      try {
        this.log.info('Trying to log in with the saved credentials...');
        const email = await findFirst(page, this.S.login.email, { timeout: 5000 });
        const pass = await findFirst(page, this.S.login.password, { timeout: 2000 });
        const submit = await findFirst(page, this.S.login.submit, { timeout: 2000 });
        if (email && pass && submit) {
          await email.fill(creds.username);
          await pass.fill(creds.password);
          await Promise.all([page.waitForLoadState('domcontentloaded').catch(() => {}), submit.click()]);
          await sleep(2500);
          if (await this.isLoggedIn()) {
            this.log.success('Logged in automatically.');
            return;
          }
        }
      } catch (err) {
        this.log.warn(`Automatic login did not work: ${err.message.split('\n')[0]}`);
      }
    } else if (captcha) {
      this.log.warn('A CAPTCHA/human check is on the login page. Please complete it yourself.');
    }

    this.onWaitingLogin(true);
    this.log.warn(`Please log in manually in the browser window (finish any CAPTCHA/OTP). Waiting up to ${this.s.loginTimeoutSec}s...`);
    const deadline = Date.now() + this.s.loginTimeoutSec * 1000;
    try {
      while (Date.now() < deadline) {
        if (this.isStopped()) throw new AutomationError('STOPPED', 'Stopped by user.', { retryable: false });
        if (!this.alive) throw new AutomationError('BROWSER', 'The browser window was closed.');
        if (await this.isLoggedIn().catch(() => false)) {
          this.log.success('Login detected.');
          return;
        }
        await sleep(2000);
      }
      throw new AutomationError('LOGIN_TIMEOUT', 'Login was not completed in time.', { retryable: false });
    } finally {
      this.onWaitingLogin(false);
    }
  }

  async screenshot(label) {
    try {
      const page = await this.getPage();
      const file = path.join(paths.screenshots, `${Date.now()}_${String(label).replace(/[^a-z0-9_-]/gi, '_').slice(0, 40)}.png`);
      await page.screenshot({ path: file, fullPage: true });
      return file;
    } catch (_) {
      return null;
    }
  }

  async step(name, fn) {
    this.onStep(name);
    this.log.info(`  - ${name}`);
    try {
      return await fn();
    } catch (err) {
      if (err instanceof AutomationError) {
        err.step = err.step || name;
        throw err;
      }
      const first = String(err.message).split('\n')[0];
      const code = /timeout/i.test(err.message) ? 'TIMEOUT' : /closed|crash|disconnected/i.test(err.message) ? 'BROWSER' : 'STEP';
      throw new AutomationError(code, `${name}: ${first}`, { retryable: true, step: name });
    }
  }

  need(loc, what, candidates) {
    if (loc) return loc;
    throw new AutomationError('SELECTOR', `Could not find the ${what} on the page. Tried: ${candidates.join(' | ')}. Use "Inspect form" and add a selector override in Settings.`, { retryable: false });
  }

  async selectByText(locator, text, label) {
    const options = await locator.evaluate((el) => [...el.options].map((o) => ({ value: o.value, label: (o.textContent || '').trim() })));
    const match = matchOption(options, text);
    if (!match) {
      const shown = options.filter((o) => o.value !== '').slice(0, 25).map((o) => clean(o.label)).join(', ');
      throw new AutomationError('OPTION_NOT_FOUND', `"${text}" is not an option in the ${label} dropdown. Available: ${shown || '(none loaded)'}`, { retryable: false });
    }
    await locator.selectOption({ value: match.value });
  }

  async waitForOptions(locator, ms = 8000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const n = await locator.evaluate((el) => el.options.length).catch(() => 0);
      if (n > 1) return true;
      await sleep(250);
    }
    return false;
  }

  async waitForExpectedOption(locator, text, ms = 15000) {
    const end = Date.now() + ms;

    while (Date.now() < end) {
      const options = await locator.evaluate((el) =>
        [...el.options].map((o) => ({
          value: o.value,
          label: (o.textContent || '').trim()
        }))
      ).catch(() => []);

      if (matchOption(options, text)) return true;
      await sleep(250);
    }

    return false;
  }

  async pickOrTypeAfterOptions(label, selectCands, textCands, value) {
    const page = await this.getPage();
    const sel = await findFirst(page, selectCands, { timeout: 4000 });

    if (sel) {
      const ready = await this.waitForExpectedOption(sel, value, 15000);

      if (!ready) {
        const options = await sel.evaluate((el) =>
          [...el.options].map((o) => ({
            value: o.value,
            label: (o.textContent || '').trim()
          }))
        ).catch(() => []);

        const shown = options
          .filter((o) => o.value !== '')
          .slice(0, 25)
          .map((o) => clean(o.label))
          .join(', ');

        throw new AutomationError(
          'OPTION_NOT_FOUND',
          'Timed out waiting for "' + value + '" in ' + label +
          ' dropdown. Available: ' + (shown || '(none loaded)'),
          { retryable: false }
        );
      }

      await this.selectByText(sel, value, label);
      return;
    }

    const txt = await findFirst(page, textCands, { timeout: 1500 });
    if (txt) {
      await txt.fill(value);
      return;
    }

    this.need(null, label + ' field', [...selectCands, ...textCands]);
  }

  async pickOrType(label, selectCands, textCands, value) {
    const page = await this.getPage();
    const sel = await findFirst(page, selectCands, { timeout: 4000 });
    if (sel) {
      await this.waitForOptions(sel);
      await this.selectByText(sel, value, label);
      return;
    }
    const txt = await findFirst(page, textCands, { timeout: 1500 });
    if (txt) {
      await txt.fill(value);
      return;
    }
    this.need(null, `${label} field`, [...selectCands, ...textCands]);
  }

  async fillDescription(text) {
    const page = await this.getPage();
    const F = this.S.form;
    const ta = this.need(await findFirst(page, F.description, { state: 'attached', timeout: 5000 }), 'description box', F.description);
    if (await ta.isVisible().catch(() => false)) {
      await ta.fill(text);
      return;
    }
    // Rich-text editor (TinyMCE): set it through its API, then read the content back to be sure.
    const length = await ta.evaluate((el, t) => {
      el.value = t;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      try {
        const ed = window.tinyMCE && (window.tinyMCE.get(el.id) || window.tinyMCE.activeEditor);
        if (ed) {
          ed.setContent(t.split('\n').map((l) => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join(''));
          ed.save();
          return ed.getContent({ format: 'text' }).trim().length;
        }
      } catch (_) { /* fall through */ }
      return 0;
    }, text);
    if (length >= Math.min(5, text.length)) return;
    // Fallback: click into the editor iframe and type like a human would.
    const frame = await findFirst(page, F.descriptionFrame, { state: 'attached', timeout: 3000 });
    if (!frame) throw new AutomationError('SELECTOR', 'The description editor could not be filled (no TinyMCE API and no editor iframe found).', { retryable: false });
    const body = page.frameLocator(F.descriptionFrame.join(', ')).first().locator('body');
    await body.click();
    await page.keyboard.insertText(text);
  }

  async visibleCategorySelects(page) {
    const loc = page.locator(this.S.form.categorySelects.join(', '));
    const n = await loc.count();
    const out = [];
    for (let i = 0; i < n; i += 1) if (await loc.nth(i).isVisible().catch(() => false)) out.push(loc.nth(i));
    return out;
  }

  async selectedLabel(sel) {
    return sel.evaluate((el) => (el.selectedOptions[0] ? el.selectedOptions[0].textContent.trim() : '')).catch(() => '');
  }

  // After choosing a parent category the site fills a second (subcategory) dropdown with JavaScript.
  async waitForChildSelect(page, expectedLabel = null, timeoutMs = 12000) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const sels = await this.visibleCategorySelects(page);
      if (sels.length >= 2) {
        const options = await sels[1].evaluate((el) =>
          [...el.options]
            .filter((o) => o.value !== '')
            .map((o) => ({
              value: o.value,
              label: (o.textContent || '').trim()
            }))
        );
        const labels = options.map((o) => o.label);
        if (labels.length) {
          if (!expectedLabel || matchOption(options, expectedLabel)) {
            return { select: sels[1], labels };
          }
        }
      }
      await sleep(300);
    }
    return null;
  }

  async selectCategory(category, subcategory) {
    const page = await this.getPage();
    let sels = await this.visibleCategorySelects(page);
    if (!sels.length) this.need(null, 'category dropdown', this.S.form.categorySelects);

    await this.selectByText(sels[0], category, 'category');
    const child = await this.waitForChildSelect(page, subcategory, 12000);

    if (child) {
      if (!subcategory) {
        throw new AutomationError('OPTION_NOT_FOUND', `"${category}" needs a subcategory, but the Excel row has none. Available: ${child.labels.slice(0, 30).join(', ')}`, { retryable: false });
      }
      await this.selectByText(child.select, subcategory, `subcategory (under ${category})`);
    } else if (subcategory) {
      // Some themes put sub-categories in the same dropdown.
      sels = await this.visibleCategorySelects(page);
      let ok = false;
      for (const sel of sels) {
        const options = await sel.evaluate((el) => [...el.options].map((o) => ({ value: o.value, label: (o.textContent || '').trim() })));
        const m = matchOption(options, subcategory);
        if (m) { await sel.selectOption({ value: m.value }); ok = true; break; }
      }
      if (!ok) throw new AutomationError('OPTION_NOT_FOUND', `Subcategory "${subcategory}" not found after choosing "${category}" (the site showed no subcategory dropdown).`, { retryable: false });
    }

    sels = await this.visibleCategorySelects(page);
    const chosen = [];
    for (const sel of sels) { const l = await this.selectedLabel(sel); if (l) chosen.push(l); }
    this.log.info(`    category set: ${chosen.join(' > ')}`);
    if (child && chosen.length < 2) throw new AutomationError('OPTION_NOT_FOUND', 'The subcategory was not kept by the form.', { retryable: false });
  }

  // Reads every category and its subcategories from the live form (nothing is submitted).
  async syncCategories() {
    const page = await this.goto(this.url(this.S.form.url));
    this.need(await findFirst(page, this.S.form.formRoot, { timeout: 8000 }), 'listing form', this.S.form.formRoot);
    const sels = await this.visibleCategorySelects(page);
    const parent = this.need(sels[0], 'category dropdown', this.S.form.categorySelects);
    const strip = (t) => String(t).replace(/^[\s\-–—]+/, '').trim();
    const parents = (await parent.evaluate((el) => [...el.options].filter((o) => o.value !== '').map((o) => ({ value: o.value, label: (o.textContent || '').trim() })))).map((o) => ({ ...o, label: strip(o.label) }));
    const tree = {};
    let prev = null;
    for (const o of parents) {
      this.onStep(`Reading subcategories of ${o.label}`);
      await parent.selectOption({ value: o.value });
      await sleep(500);
      const child = await this.waitForChildSelect(page, prev, 4000);
      tree[o.label] = child ? child.labels.map(strip) : [];
      prev = child ? child.labels.join('|') : null;
      this.log.info(`  ${o.label}: ${tree[o.label].length} subcategories`);
    }
    return tree;
  }

  async countUploads(selectors) {
    const page = await this.getPage();
    return page.locator(selectors.join(', ')).count().catch(() => 0);
  }

  async waitForUploads(needed) {
    const F = this.S.form;
    const deadline = Date.now() + this.s.imageTimeoutSec * 1000;
    while (Date.now() < deadline) {
      if ((await this.countUploads(F.uploadFailed)) > 0) {
        throw new AutomationError('IMAGE_UPLOAD', 'The website reported a failed image upload.');
      }
      if ((await this.countUploads(F.uploadSuccess)) >= needed) return true;
      await sleep(500);
    }
    return false;
  }

  async uploadImages(files) {
    const page = await this.getPage();
    const F = this.S.form;
    const find = async () => this.need(await findFirst(page, F.fileInput, { state: 'attached', timeout: 5000 }), 'image upload input', F.fileInput);
    let input = await find();
    try {
      await input.setInputFiles(files);
      if (!(await this.waitForUploads(files.length)) && this.s.imageVerifyMode === 'strict') {
        throw new AutomationError('IMAGE_UPLOAD', `Could not confirm that ${files.length} image(s) uploaded (looked for ${F.uploadSuccess.join(' | ')}).`);
      }
    } catch (err) {
      if (!/non-multiple/i.test(err.message)) throw err;
      // The input accepts one file at a time: upload sequentially.
      for (let i = 0; i < files.length; i += 1) {
        input = await find();
        await input.setInputFiles(files[i]);
        if (!(await this.waitForUploads(i + 1)) && this.s.imageVerifyMode === 'strict') {
          throw new AutomationError('IMAGE_UPLOAD', `Image ${i + 1} of ${files.length} could not be confirmed as uploaded.`);
        }
      }
    }
    if (this.s.imageVerifyMode !== 'strict') this.log.warn('Image uploads were not strictly verified (lenient mode).');
  }

  // listing: Mongoose doc/lean object. files: absolute image paths.
  async submitListing(listing, { files = [], onSubmitClicked = () => {} } = {}) {
    const F = this.S.form;
    const R = this.S.result;
    const loc = listing.location || {};
    const con = listing.contact || {};
    let page = await this.step('Open the posting form', async () => {
      const p = await this.goto(this.url(F.url));
      if (/\/user\/login/i.test(p.url())) throw new AutomationError('SESSION', 'The site redirected to the login page (session expired).');
      this.need(await findFirst(p, F.formRoot, { timeout: 8000 }), 'listing form', F.formRoot);
      return p;
    });

    await this.step('Fill title', async () => {
      const el = this.need(await findFirst(page, F.title, { timeout: 5000 }), 'title field', F.title);
      await el.fill(listing.title);
    });
    await this.step('Prepare page', () => this.dismissOverlays(page));
    await this.step('Fill description', async () => {
      let text = listing.description || '';
      const phoneField = con.phone ? await findFirst(page, F.contactPhone, { timeout: 800 }) : null;
      if (this.s.appendPhone && con.phone && !phoneField && !text.includes(con.phone)) text += `\n\nContact: ${con.phone}`;
      if (this.s.appendWebsite && listing.websiteUrl && !text.includes(listing.websiteUrl)) text += `\n\nVisit: ${listing.websiteUrl}`;
      await this.fillDescription(text);
    });
    await this.step('Select category', () => this.selectCategory(listing.category, listing.subcategory));

    if (listing.price !== null && listing.price !== undefined) {
      await this.step('Fill price', async () => {
        const el = await findFirst(page, F.price, { timeout: 3000 });
        if (!el) { this.log.warn('Price field not found; skipping price.'); return; }
        await el.fill(String(listing.price));
        const cur = await findFirst(page, F.currency, { timeout: 1000 });
        const want = listing.currency || this.s.defaultCurrency;
        if (cur && want) await this.selectByText(cur, want, 'currency').catch(() => this.log.warn(`Currency "${want}" not available; left as is.`));
      });
    }

    await this.step('Select location', async () => {
      await this.pickOrType('Country', F.country, F.countryText, loc.country);
      await this.pickOrTypeAfterOptions('Region', F.region, F.regionText, loc.state);
      await this.pickOrTypeAfterOptions('City', F.city, F.cityText, loc.city);
      if (loc.cityArea) { const a = await findFirst(page, F.cityArea, { timeout: 1500 }); if (a) await a.fill(loc.cityArea); }
      if (loc.address) { const a = await findFirst(page, F.address, { timeout: 1500 }); if (a) await a.fill(loc.address); }
    });

    await this.step('Fill seller details', async () => {
      if (con.name) { const n = await findFirst(page, F.contactName, { timeout: 2000 }); if (n) await n.fill(con.name); }
      const e = await findFirst(page, F.contactEmail, { timeout: 2000 });
      if (e && con.email) await e.fill(con.email);
      else if (!e) this.log.info('    no e-mail field on the form (probably logged in); skipped.');
      if (con.phone) {
        const ph = await findFirst(page, F.contactPhone, { timeout: 1500 });
        if (ph) await ph.fill(con.phone);
        else this.log.warn('No phone field found on the form; phone number was not entered.');
      }
      const box = await findFirst(page, F.showEmail, { timeout: 1000 });
      if (box) await box.setChecked(Boolean(this.s.showEmail)).catch(() => {});
    });

    if (files.length) await this.step(`Upload ${files.length} image(s)`, () => this.uploadImages(files));

    await this.step('Validate form', async () => {
      const root = this.need(await findFirst(page, F.formRoot, { timeout: 3000 }), 'listing form', F.formRoot);
      const bad = await root.evaluate((f) =>
        [...f.querySelectorAll(':invalid')].filter((e) => e.offsetParent !== null || e.tagName === 'TEXTAREA').map((e) => e.name || e.id || e.tagName));
      if (bad.length) throw new AutomationError('FORM_INVALID', `The form still has missing/invalid fields: ${bad.join(', ')}`, { retryable: false });
    });

    await this.dismissOverlays(page);
    await this.step('Wait for reCAPTCHA (please solve it in the browser)', () => this.waitForCaptcha(page));

    const submitBtn = this.need(await findFirst(page, F.submit, { timeout: 4000 }), 'Publish button', F.submit);
    let clicked = false;
    const navigated = page.waitForURL((u) => !/\/item\/new/i.test(u.toString()), { timeout: this.s.navTimeoutMs }).catch(() => null);
    try {
      this.onStep('Submit (Publish)');
      this.log.info('  - Clicking Publish');
      await submitBtn.scrollIntoViewIfNeeded().catch(() => {});
      if (await submitBtn.isDisabled().catch(() => false)) throw new Error('the Publish button is disabled');
      try {
        await submitBtn.click({ timeout: 8000 });
      } catch (clickErr) {
        if (!/intercepts pointer events|not stable|outside of the viewport/i.test(clickErr.message)) throw clickErr;
        await submitBtn.evaluate((el) => el.click()); // click the button itself, not whatever covers it
      }
      clicked = true;
      onSubmitClicked(); // only now might the ad exist on the site
    } catch (clickErr) {
      if (clicked) throw clickErr;
      const diag = await this.diagnoseButton(submitBtn);
      const lines = String(clickErr.message).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 3).join(' | ');
      throw new AutomationError('SUBMIT_CLICK', `Could not click Publish: ${lines}. ${diag}`, { retryable: false, notPosted: true, step: 'Submit (Publish)' });
    }
    await navigated;
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await sleep(1500);
    page = await this.getPage();

    // ---- Verify what the website said -------------------------------------------------
    const finalUrl = page.url();
    const flashes = await collectTexts(page, R.flash);
    const errors = await collectTexts(page, R.error);
    const pageTitle = await page.title().catch(() => '');
    const bodyText = clean(await page.locator('body').innerText({ timeout: 3000 }).catch(() => ''));
    const stillOnForm = /\/item\/new/i.test(finalUrl) || Boolean(await findFirst(page, F.formRoot, { timeout: 500 }));
    const isItemUrl = ITEM_URL_RES.some((re) => re.test(finalUrl)) && !/\/item\/new/i.test(finalUrl);
    const titleOnPage = bodyText.includes(clean(listing.title).slice(0, 30));
    const keywords = (this.s.successKeywords || []).map((k) => k.toLowerCase());
    const flashOk = flashes.some((t) => keywords.some((k) => t.toLowerCase().includes(k)));
    const flashErr = flashes.some((t) => /error|invalid|required|already|duplicate|failed|not allowed|spam/i.test(t) && !keywords.some((k) => t.toLowerCase().includes(k)));

    const response = [`URL: ${finalUrl}`, pageTitle && `Title: ${pageTitle}`, flashes.length && `Messages: ${flashes.join(' | ')}`, errors.length && `Errors: ${errors.join(' | ')}`]
      .filter(Boolean).join('\n').slice(0, 4000);

    let outcome;
    let note = '';
    if (errors.length || flashErr) {
      outcome = 'rejected';
      note = `Website rejected the listing: ${[...errors, ...flashes].join(' | ').slice(0, 500)}`;
    } else if (stillOnForm) {
      outcome = 'unverified';
      note = 'Still on the posting form after clicking Publish, with no error shown.';
    } else if ((isItemUrl && titleOnPage) || flashOk) {
      outcome = 'success';
    } else {
      outcome = 'unverified';
      note = 'Left the form but could not confirm the listing (no success message, no listing page with your title).';
    }
    if (outcome === 'rejected' && /captcha/i.test(note)) {
      throw new AutomationError('CAPTCHA_WRONG', `The site did not accept the reCAPTCHA: ${note}`, { retryable: true, notPosted: true, step: 'Submit (Publish)' });
    }
    return { outcome, note, response, finalUrl, publishedUrl: outcome === 'success' && isItemUrl ? finalUrl : '' };
  }

  // The site shows an "Adblock detected" notice that can cover the page and swallow clicks.
  async dismissOverlays(page) {
    await page.keyboard.press('Escape').catch(() => {});
    const hidden = await page.evaluate(() => {
      let n = 0;
      document.querySelectorAll('[id*="adblock" i], [class*="adblock" i]').forEach((el) => {
        const pos = getComputedStyle(el).position;
        if (pos === 'fixed' || pos === 'absolute') { el.style.display = 'none'; n += 1; }
      });
      document.body.style.overflow = '';
      return n;
    }).catch(() => 0);
    if (hidden) this.log.info(`    hid ${hidden} "adblock" notice element(s) that could block clicks.`);
  }

  async captchaSolved(page) {
    const F = this.S.form;
    const token = await page.locator(F.captchaToken.join(', ')).evaluateAll((els) => els.some((e) => (e.value || '').length > 20)).catch(() => false);
    if (token) return true;
    const frames = await page.locator(F.captchaFrame.join(', ')).count().catch(() => 0);
    if (!frames) return false;
    return (await page.frameLocator(F.captchaFrame.join(', ')).first().locator('.recaptcha-checkbox-checked').count().catch(() => 0)) > 0;
  }

  // We never solve or bypass CAPTCHAs: the window is brought forward and we wait for YOU.
  async waitForCaptcha(page) {
    const F = this.S.form;
    const present = (await page.locator(this.S.login.captcha.join(', ')).count().catch(() => 0)) > 0 || (await page.locator(F.captchaToken.join(', ')).count().catch(() => 0)) > 0;
    if (!present) { this.log.info('    no reCAPTCHA on the form.'); return; }
    if (await this.captchaSolved(page)) return;
    await page.bringToFront().catch(() => {});
    await page.locator(this.S.login.captcha.join(', ')).first().scrollIntoViewIfNeeded().catch(() => {});
    this.onWaitingCaptcha(true);
    this.log.warn(`Solve the reCAPTCHA ("I'm not a robot") in the browser window. Publish is clicked automatically afterwards. Waiting up to ${this.s.captchaTimeoutSec}s...`);
    const end = Date.now() + this.s.captchaTimeoutSec * 1000;
    try {
      while (Date.now() < end) {
        if (this.isStopped()) throw new AutomationError('STOPPED', 'Stopped by user.', { retryable: false, notPosted: true });
        if (!this.alive) throw new AutomationError('BROWSER', 'The browser window was closed.');
        if (await this.captchaSolved(page)) { this.log.success('reCAPTCHA solved.'); await sleep(600); return; }
        await sleep(1000);
      }
      throw new AutomationError('CAPTCHA_TIMEOUT', `The reCAPTCHA was not solved within ${this.s.captchaTimeoutSec}s. Nothing was published.`, { retryable: false, notPosted: true });
    } finally {
      this.onWaitingCaptcha(false);
    }
  }

  async diagnoseButton(btn) {
    try {
      const d = await btn.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { disabled: el.disabled || el.getAttribute('aria-disabled') === 'true', w: Math.round(r.width), h: Math.round(r.height), covered: top && top !== el && !el.contains(top) ? `${top.tagName.toLowerCase()}#${top.id}.${String(top.className).slice(0, 40)}` : null };
      });
      return `Diagnostics: disabled=${d.disabled}, size=${d.w}x${d.h}, coveredBy=${d.covered || 'nothing'}.`;
    } catch (_) {
      return 'Diagnostics unavailable.';
    }
  }

  // Dump the real form so selectors can be verified instead of guessed.
  async inspectForm() {
    const page = await this.goto(this.url(this.S.form.url));
    await sleep(2500);
    const controls = await page.evaluate(() =>
      [...document.querySelectorAll('input, select, textarea, button, iframe')].map((e) => ({
        tag: e.tagName.toLowerCase(),
        type: e.type || null,
        name: e.getAttribute('name'),
        id: e.id || null,
        class: (e.className && String(e.className).slice(0, 80)) || null,
        required: e.required || false,
        multiple: e.multiple || false,
        visible: e.offsetParent !== null,
        placeholder: e.getAttribute('placeholder'),
        optionCount: e.tagName === 'SELECT' ? e.options.length : undefined,
        options: e.tagName === 'SELECT' ? [...e.options].slice(0, 40).map((o) => `${o.value} = ${(o.textContent || '').trim()}`) : undefined,
      })));
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(paths.logs, `form-inspection-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify({ url: page.url(), capturedAt: new Date().toISOString(), controls }, null, 2));
    const shot = await this.screenshot('form-inspection');
    return { file, screenshot: shot, url: page.url(), controlCount: controls.length };
  }
}

module.exports = { AdpostBot, findFirst };
