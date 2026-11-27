import mongoose from 'mongoose';

// Local mirror of Pathao reference data: merchant stores + the
// city → zone → area location hierarchy. We keep last-seen rows
// (never hard-delete) so historical orders referencing a renamed or
// deprecated zone still resolve.
const mirrorRefDataSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    kind: { type: String, required: true }, // store|city|zone|area
    sourceId: { type: String, required: true }, // Pathao id as string
    name: String,
    parentId: { type: String, default: '' }, // city->zone->area chain
    payload: { type: mongoose.Schema.Types.Mixed, default: null },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

mirrorRefDataSchema.index(
  { companyId: 1, kind: 1, sourceId: 1 },
  { unique: true },
);
mirrorRefDataSchema.index({ companyId: 1, kind: 1, parentId: 1 });

export const MirrorRefData =
  mongoose.models.MirrorRefData ||
  mongoose.model('MirrorRefData', mirrorRefDataSchema);
