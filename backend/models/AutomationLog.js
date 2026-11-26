const mongoose = require('mongoose');

const AutomationLogSchema = new mongoose.Schema(
  {
    level: { type: String, enum: ['info', 'warn', 'error', 'success'], default: 'info' },
    message: String,
    runId: String,
    listingId: String,
    listingTitle: String,
    meta: mongoose.Schema.Types.Mixed,
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { collection: 'automation_logs' }
);

module.exports = mongoose.models.AutomationLog || mongoose.model('AutomationLog', AutomationLogSchema);
