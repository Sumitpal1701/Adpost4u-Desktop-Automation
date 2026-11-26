const mongoose = require('mongoose');

const STATUSES = ['Pending', 'Processing', 'Success', 'Failed', 'Skipped'];

const ListingSchema = new mongoose.Schema(
  {
    listingId: { type: String, required: true, unique: true },
    listingKey: { type: String, required: true, unique: true }, // title+category+location fingerprint
    contentHash: { type: String },                              // detects changed content on re-import
    excelRow: Number,
    sourceFile: String,
    sourceDir: String, // folder of the Excel file (images are also searched there)
    title: { type: String, required: true },
    description: String,
    category: String,
    subcategory: String,
    price: { type: Number, default: null },
    currency: String,
    location: {
      country: String,
      state: String,
      city: String,
      cityArea: String,
      address: String,
    },
    contact: { name: String, email: String, phone: String },
    websiteUrl: String,
    imagePaths: [String],
    importedAt: Date,
    status: { type: String, enum: STATUSES, default: 'Pending', index: true },
    websiteResponse: { type: String, default: '' },
    publishedUrl: { type: String, default: '' },
    errorMessage: { type: String, default: '' },
    retryCount: { type: Number, default: 0 },
    lastSubmissionAt: Date,
    // true when we cannot be sure whether the ad was posted (unverified result, crash after Publish).
    needsManualCheck: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'listings' }
);

ListingSchema.statics.STATUSES = STATUSES;
module.exports = mongoose.models.Listing || mongoose.model('Listing', ListingSchema);
