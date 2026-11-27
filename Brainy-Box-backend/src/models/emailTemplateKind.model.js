import mongoose from 'mongoose';

// Per-tenant catalog of template "kinds" (slugs) the operator can
// pick from on the Templates page. Replaces the hardcoded enum that
// used to live on `EmailTemplate.kind`.
//
// Lifecycle:
//   · System kinds (isSystem: true) are seeded for every company on
//     first access. They CAN'T be deleted because the backend
//     dispatcher matches on their slug — removing them would silently
//     break order-event emails, password resets, etc. The label IS
//     editable so the operator can rename "order_placed" to
//     "Order received" if they prefer.
//   · Custom kinds (isSystem: false) are fully CRUD-able from the
//     dropdown UI. Deleting one is blocked if any template still
//     references that slug (operator must delete / re-kind those
//     templates first).
//
// Slug rules:
//   · Lowercase, [a-z0-9_], starts with a letter, max 60 chars.
//   · Immutable after creation. Renames update the label only.
//   · Unique per company.
const emailTemplateKindSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 60,
      validate: {
        validator: (v) => /^[a-z][a-z0-9_]*$/.test(v),
        message:
          'Slug must start with a letter and contain only lowercase letters, digits, and underscores.',
      },
    },
    label: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    // System kinds = the ones the backend dispatcher / automations
    // reference by slug. Can't be deleted; label is the only editable
    // field. Auto-seeded on first access.
    isSystem: { type: Boolean, default: false },
    // Convenience flag — when true and the kind is a system-trigger
    // kind, templates of this kind get auto-sent on the matching
    // event. Mirrors what the EmailTemplate model used to mean by
    // SYSTEM_TRIGGER_KINDS; surfaced here so the dropdown can badge
    // system-trigger kinds.
    autoTrigger: { type: Boolean, default: false },
  },
  { timestamps: true },
);

emailTemplateKindSchema.index(
  { companyId: 1, slug: 1 },
  { unique: true },
);

emailTemplateKindSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const EmailTemplateKind = mongoose.model(
  'EmailTemplateKind',
  emailTemplateKindSchema,
);
