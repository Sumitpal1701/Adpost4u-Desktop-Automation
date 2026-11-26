const mongoose = require('mongoose');

const ApplicationSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    value: mongoose.Schema.Types.Mixed,
  },
  { timestamps: true, collection: 'application_settings' }
);

module.exports = mongoose.models.ApplicationSetting || mongoose.model('ApplicationSetting', ApplicationSettingSchema);
