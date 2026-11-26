const crypto = require('crypto');
const { EventEmitter } = require('events');
const mongoose = require('mongoose');
const Listing = require('../models/Listing');
const SubmissionHistory = require('../models/SubmissionHistory');
const { AdpostBot } = require('./adpostBot');
const { resolveImages } = require('../services/imageService');
const { AutomationError } = require('../utils/errors');
const { sleep } = require('../utils/sleep');

const initialState = () => ({
  status: 'idle', // idle | starting | waiting-login | running | paused | stopping | error
  runId: null,
  message: '',
  browser: 'closed',
  paused: false,
  current: null,
  counts: { total: 0, processed: 0, success: 0, failed: 0 },
});

class AutomationManager extends EventEmitter {
  constructor({ logger, settingsService, credentialService }) {
    super();
    this.logger = logger;
    this.settingsService = settingsService;
    this.credentialService = credentialService;
    this.state = initialState();
    this.running = false;
    this.stopRequested = false;
    this.force = false;
    this.paused = false;
    this.bot = null;
  }

  getState() {
    return JSON.parse(JSON.stringify(this.state));
  }

  _set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('state', this.getState());
  }

  _current(patch) {
    this._set({ current: { ...(this.state.current || {}), ...patch } });
  }

  _counts(patch) {
    this._set({ counts: { ...this.state.counts, ...patch } });
  }

  _changed() {
    this.emit('listings-changed');
  }

  _makeBot(settings) {
    const bot = new AdpostBot({
      settings,
      logger: this.logger,
      getCredentials: () => this.credentialService.get(),
      isStopped: () => this.stopRequested,
    });
    bot.onStep = (name) => this._current({ step: name });
    bot.onWaitingCaptcha = (waiting) => {
      if (waiting) this._set({ status: 'waiting-captcha', message: 'Solve the reCAPTCHA in the browser window. Publish is clicked for you afterwards.' });
      else if (!this.stopRequested) this._set({ status: 'running', message: '' });
    };
    bot.onWaitingLogin = (waiting) => {
      if (waiting) this._set({ status: 'waiting-login', message: 'Waiting for you to log in in the browser window...' });
      else if (!this.stopRequested) this._set({ status: 'running', message: '' });
    };
    return bot;
  }

  // A crash/close mid-run can leave listings in "Processing". We can't know if they were posted.
  async recoverInterrupted() {
    const res = await Listing.updateMany(
      { status: 'Processing' },
      { $set: { status: 'Failed', needsManualCheck: true, errorMessage: 'Interrupted while processing (app closed or crashed). Check Adpost4u manually before retrying.' } }
    );
    if (res.modifiedCount) this.logger.warn(`${res.modifiedCount} interrupted listing(s) were marked Failed and flagged for a manual check.`);
    this._changed();
  }

  async start({ listingIds = null } = {}) {
    if (this.running) throw new Error('Automation is already running.');
    if (mongoose.connection.readyState !== 1) throw new Error('MongoDB is not connected. Fix this in Settings first.');
    this.running = true;
    this.stopRequested = false;
    this.force = false;
    this.paused = false;
    const runId = crypto.randomBytes(4).toString('hex');
    this.logger.setRun(runId);
    this._set({ ...initialState(), status: 'starting', runId, message: 'Starting...' });
    this._run(listingIds).catch((e) => this.logger.error(`Unexpected error: ${e.message}`));
    return this.getState();
  }

  pause() {
    if (!this.running) return;
    this.paused = true;
    this._set({ paused: true, message: 'Pausing after the current listing...' });
  }

  resume() {
    if (!this.running) return;
    this.paused = false;
    this._set({ paused: false, message: '' });
  }

  // Graceful: finish the listing in progress. Force: close the browser right now.
  stop({ force = false } = {}) {
    if (!this.running) return;
    this.stopRequested = true;
    this.force = this.force || force;
    this.paused = false;
    this._set({ status: 'stopping', paused: false, message: force ? 'Force stopping...' : 'Stopping after the current listing...' });
    if (force && this.bot) this.bot.close();
  }

  async shutdown() {
    if (this.running) {
      this.stop({ force: true });
      const end = Date.now() + 8000;
      while (this.running && Date.now() < end) await sleep(200);
    }
    if (this.bot) await this.bot.close();
  }

  async _waitWhilePaused() {
    while (this.paused && !this.stopRequested) {
      if (this.state.status !== 'paused') this._set({ status: 'paused', message: 'Paused. Press Resume to continue.' });
      await sleep(400);
    }
    if (this.state.status === 'paused' && !this.stopRequested) this._set({ status: 'running', message: '' });
  }

  async _sleepInterruptible(ms) {
    const end = Date.now() + ms;
    while (Date.now() < end && !this.stopRequested) await sleep(250);
  }

  _filter(ids) {
    const f = { status: 'Pending', needsManualCheck: { $ne: true } };
    if (ids && ids.length) f._id = { $in: ids };
    return f;
  }

  async _run(listingIds) {
    let summary = 'Finished.';
    try {
      // SAFE TEST MODE: when Start is clicked without selected IDs,
      // process only the first pending listing in this run.
      if (!Array.isArray(listingIds) || listingIds.length === 0) {
        const firstPending = await Listing.findOne(this._filter(null))
          .sort({ excelRow: 1 })
          .select({ _id: 1 })
          .lean();

        listingIds = [firstPending ? firstPending._id : new mongoose.Types.ObjectId()];

        if (firstPending) {
          this.logger.warn('SAFE TEST MODE: Only one pending listing selected for this run.');
        }
      }

      const settings = await this.settingsService.getSettings();
      this.bot = this._makeBot(settings);
      this._set({ message: 'Opening the browser...' });
      await this.bot.launch();
      this._set({ browser: 'open' });
      await this.bot.ensureLoggedIn();
      if (!this.stopRequested) this._set({ status: 'running', message: '' });

      const total = await Listing.countDocuments(this._filter(listingIds));
      this._counts({ total });
      this.logger.info(`${total} pending listing(s) in this run.`);

      while (!this.stopRequested) {
        await this._waitWhilePaused();
        if (this.stopRequested) break;
        const listing = await Listing.findOneAndUpdate(
          this._filter(listingIds),
          { $set: { status: 'Processing', errorMessage: '' } },
          { sort: { excelRow: 1 }, new: true }
        ).lean();
        if (!listing) break;
        this._changed();
        await this._processListing(listing, settings);
        this._set({ current: null });
        if (this.stopRequested) break;
        const more = await Listing.countDocuments(this._filter(listingIds));
        if (!more) break;
        const jitter = 0.8 + Math.random() * 0.4;
        const wait = Math.round(settings.delayBetweenListingsSec * 1000 * jitter);
        this._set({ message: `Waiting ${Math.round(wait / 1000)}s before the next listing (rate-limit protection)...` });
        await this._sleepInterruptible(wait);
        this._set({ message: '' });
      }
      const c = this.state.counts;
      summary = this.stopRequested ? `Stopped. ${c.success} succeeded, ${c.failed} failed.` : `Run complete. ${c.success} succeeded, ${c.failed} failed.`;
      this.logger.info(summary);
    } catch (err) {
      summary = err.code === 'STOPPED' ? 'Stopped.' : `Run stopped: ${err.message}`;
      this.logger.error(summary);
      if (err.code !== 'STOPPED') this._set({ status: 'error', message: summary });
    } finally {
      if (this.bot) await this.bot.close();
      this.bot = null;
      this.running = false;
      this.paused = false;
      const keepError = this.state.status === 'error';
      this._set({ status: keepError ? 'error' : 'idle', message: summary, browser: 'closed', paused: false, current: null });
      this._changed();
    }
  }

  async _processListing(listing, settings) {
    const maxAttempts = 1 + settings.maxRetries;
    const bot = this.bot;
    this._set({ current: { listingId: listing.listingId, title: listing.title, attempt: 1, step: 'Starting' } });
    this.logger.info(`Processing "${listing.title}"`, { listing });
    let needRelogin = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      this._current({ attempt, step: 'Preparing' });
      const hist = await SubmissionHistory.create({
        listing: listing._id, listingId: listing.listingId, listingTitle: listing.title,
        runId: this.state.runId, attempt, status: 'Processing', startedAt: new Date(),
      });
      let submitClicked = false;

      const finalize = async (status, f = {}) => {
        const manual = Boolean(f.needsManualCheck);
        await SubmissionHistory.updateOne({ _id: hist._id }, { $set: {
          status, outcome: f.outcome || (status === 'Success' ? 'success' : 'error'), finishedAt: new Date(),
          websiteResponse: f.response || '', publishedUrl: f.publishedUrl || '', finalUrl: f.finalUrl || '',
          errorMessage: f.error || '', errorStep: f.step || '', screenshotPath: f.screenshot || '',
        } });
        await Listing.updateOne({ _id: listing._id }, { $set: {
          status, errorMessage: f.error || '', websiteResponse: f.response || '', publishedUrl: f.publishedUrl || '',
          lastSubmissionAt: new Date(), needsManualCheck: manual,
        } });
        const c = this.state.counts;
        this._counts({ processed: c.processed + 1, success: c.success + (status === 'Success' ? 1 : 0), failed: c.failed + (status === 'Failed' ? 1 : 0) });
        this._changed();
      };

      try {
        if (needRelogin) { await bot.ensureLoggedIn(); needRelogin = false; }
        if (!bot.isAlive()) {
          this.logger.warn('Browser is not running. Relaunching...', { listing });
          await bot.close();
          await bot.launch();
          this._set({ browser: 'open' });
          await bot.ensureLoggedIn();
        }

        let files = [];
        if (listing.imagePaths && listing.imagePaths.length) {
          this._current({ step: 'Preparing images' });
          const r = await resolveImages(listing.imagePaths, settings.imageDirectory, this.logger, [listing.sourceDir]);
          if (r.missing.length) {
            throw new AutomationError('IMAGE_MISSING', `Image file(s) not found: ${r.missing.join(', ')}. ${r.searched.length ? `Looked in: ${r.searched.slice(0, 3).join(' | ')}.` : 'Settings > Image directory is EMPTY.'} Set it in Settings > Automation & retries and press Save.`, { retryable: false });
          }
          files = r.files;
        }

        const res = await bot.submitListing(listing, { files, onSubmitClicked: () => { submitClicked = true; } });

        if (res.outcome === 'success') {
          await finalize('Success', res);
          this.logger.success(`Published. ${res.publishedUrl || res.finalUrl}`, { listing });
        } else if (res.outcome === 'rejected') {
          const shot = await bot.screenshot(`rejected_${listing.listingId}`);
          await finalize('Failed', { ...res, error: res.note, screenshot: shot, step: 'Submit' });
          this.logger.error(res.note, { listing });
        } else {
          const shot = await bot.screenshot(`unverified_${listing.listingId}`);
          await finalize('Failed', { ...res, error: `UNVERIFIED: ${res.note} Check Adpost4u before retrying.`, screenshot: shot, needsManualCheck: true, step: 'Verify' });
          this.logger.warn(`Could not verify the result. ${res.note}`, { listing });
        }
        return;
      } catch (err) {
        // ---- Stopped by the user -------------------------------------------------------
        if (this.stopRequested && (this.force || err.code === 'STOPPED')) {
          if (submitClicked) {
            await finalize('Failed', { outcome: 'stopped', error: 'Stopped right after Publish was clicked. Check Adpost4u manually before retrying.', needsManualCheck: true });
          } else {
            await SubmissionHistory.updateOne({ _id: hist._id }, { $set: { status: 'Skipped', outcome: 'stopped', finishedAt: new Date(), errorMessage: 'Stopped by user before submitting.' } });
            await Listing.updateOne({ _id: listing._id }, { $set: { status: 'Pending', errorMessage: '' } });
            this._changed();
          }
          this.logger.warn('Listing interrupted by Stop.', { listing });
          return;
        }

        const message = err.message.split('\n')[0];
        const shot = bot.isAlive() ? await bot.screenshot(`error_${listing.listingId}`) : null;
        this.logger.error(`Attempt ${attempt}/${maxAttempts} failed${err.step ? ` at "${err.step}"` : ''}: ${message}`, { listing });

        // After Publish was clicked we can never be sure, so never retry automatically
        // (unless the bot is certain nothing was posted, e.g. wrong reCAPTCHA).
        if (submitClicked && !err.notPosted) {
          await finalize('Failed', { outcome: 'error', error: `Error after Publish was clicked (the ad may be live): ${message}`, screenshot: shot, needsManualCheck: true, step: err.step });
          return;
        }
        if (/closed|crash|disconnected/i.test(err.message)) await bot.close();
        if (err.code === 'SESSION') needRelogin = true;

        // Nobody solved the reCAPTCHA: pause the run instead of failing every listing in a row.
        if (err.code === 'CAPTCHA_TIMEOUT' && !this.stopRequested) {
          this.paused = true;
          this._set({ paused: true, message: 'Paused: the reCAPTCHA was not solved. Press Resume when you are ready.' });
        }
        const retryable = err.retryable !== false;
        if (retryable && attempt < maxAttempts && !this.stopRequested) {
          await SubmissionHistory.updateOne({ _id: hist._id }, { $set: { status: 'Failed', outcome: 'error', finishedAt: new Date(), errorMessage: message, errorStep: err.step || '', screenshotPath: shot || '' } });
          await Listing.updateOne({ _id: listing._id }, { $inc: { retryCount: 1 } });
          this._set({ message: `Retrying in ${settings.retryDelaySec}s...` });
          await this._sleepInterruptible(settings.retryDelaySec * 1000);
          this._set({ message: '' });
          if (this.stopRequested) {
            await Listing.updateOne({ _id: listing._id }, { $set: { status: 'Pending' } });
            this._changed();
            return;
          }
          continue;
        }
        await finalize('Failed', { outcome: 'error', error: message, screenshot: shot, step: err.step });
        return;
      }
    }
  }

  async _utility(message, fn) {
    if (this.running) throw new Error('Stop the automation first.');
    if (mongoose.connection.readyState !== 1) throw new Error('MongoDB is not connected.');
    this.running = true;
    this.stopRequested = false;
    this._set({ ...initialState(), status: 'starting', message });
    const settings = await this.settingsService.getSettings();
    const bot = this._makeBot(settings);
    this.bot = bot;
    try {
      await bot.launch();
      this._set({ browser: 'open' });
      await bot.ensureLoggedIn();
      this._set({ status: 'running', message });
      return await fn(bot);
    } finally {
      await bot.close();
      this.bot = null;
      this.running = false;
      this._set({ ...initialState(), message: 'Finished.' });
    }
  }

  // Automation > "Inspect form": dump real field names so selectors can be verified.
  inspectForm() {
    return this._utility('Inspecting the posting form...', async (bot) => {
      const result = await bot.inspectForm();
      this.logger.success(`Form inspection saved: ${result.file}`);
      return result;
    });
  }

  // Automation > "Sync categories": read the site's real category/subcategory lists.
  syncCategories() {
    return this._utility('Reading the site categories...', async (bot) => {
      const tree = await bot.syncCategories();
      await this.settingsService.saveCategoryTree(tree);
      const subs = Object.values(tree).reduce((n, a) => n + a.length, 0);
      this.logger.success(`Categories synced: ${Object.keys(tree).length} categories, ${subs} subcategories.`);
      return { categories: Object.keys(tree).length, subcategories: subs, tree };
    });
  }
}

module.exports = { AutomationManager };
