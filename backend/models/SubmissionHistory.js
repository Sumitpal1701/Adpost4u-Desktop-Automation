const mongoose = require('mongoose');

const SubmissionHistorySchema = new mongoose.Schema(
  {
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', index: true },
    listingId: String,
    listingTitle: String,
    runId: String,
    attempt: Number,
    status: { type: String, enum: ['Pending', 'Processing', 'Success', 'Failed', 'Skipped'], default: 'Processing' },
    outcome: String, // success | rejected | unverified | error | stopped
    startedAt: Date,
    finishedAt: Date,
    websiteResponse: String,
    publishedUrl: String,
    finalUrl: String,
    errorMessage: String,
    errorStep: String,
    screenshotPath: String,
  },
  { timestamps: true, collection: 'submission_history' }
);
SubmissionHistorySchema.index({ createdAt: -1 });

module.exports = mongoose.models.SubmissionHistory || mongoose.model('SubmissionHistory', SubmissionHistorySchema);
