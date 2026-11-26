class AutomationError extends Error {
  constructor(code, message, { retryable = true, step = null, notPosted = false } = {}) {
    super(message);
    this.name = 'AutomationError';
    this.code = code;
    this.retryable = retryable;
    this.step = step;
    this.notPosted = notPosted; // true = we are SURE nothing was published
  }
}
module.exports = { AutomationError };
