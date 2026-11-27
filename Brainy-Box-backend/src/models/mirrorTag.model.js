import mongoose from 'mongoose';

// Local mirror of a WooCommerce product tag.
const mirrorTagSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    wooId: { type: Number, required: true },
    name: String,
    slug: String,
    count: { type: Number, default: 0 },
    isDeleted: { type: Boolean, default: false },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

mirrorTagSchema.index({ companyId: 1, wooId: 1 }, { unique: true });

export const MirrorTag =
  mongoose.models.MirrorTag || mongoose.model('MirrorTag', mirrorTagSchema);
