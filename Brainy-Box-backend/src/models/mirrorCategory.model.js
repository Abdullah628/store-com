import mongoose from 'mongoose';

// Local mirror of a WooCommerce product category. Field names match
// the WC REST shape so the read layer can reshape with no edits.
const mirrorCategorySchema = new mongoose.Schema(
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
    parent: { type: Number, default: 0 }, // WC parent category id
    description: String,
    count: { type: Number, default: 0 },
    image: { type: mongoose.Schema.Types.Mixed, default: null },
    localImage: { type: String, default: '' },
    isDeleted: { type: Boolean, default: false },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

mirrorCategorySchema.index({ companyId: 1, wooId: 1 }, { unique: true });
mirrorCategorySchema.index({ companyId: 1, slug: 1 });

export const MirrorCategory =
  mongoose.models.MirrorCategory ||
  mongoose.model('MirrorCategory', mirrorCategorySchema);
