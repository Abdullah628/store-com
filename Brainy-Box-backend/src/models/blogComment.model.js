import mongoose from 'mongoose';

// Public comments on a blog post. Per-tenant + per-post key so a
// merchant only sees their own comments and we can list them quickly
// for one article at a time.
//
// status drives moderation:
//   · 'pending' — visitor submitted, awaiting merchant review
//   · 'approved' — visible on the storefront
//   · 'spam' / 'trash' — merchant rejected
const blogCommentSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BlogPost',
      required: true,
      index: true,
    },

    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, maxlength: 200 },
    content: { type: String, required: true, trim: true, maxlength: 5000 },

    status: {
      type: String,
      enum: ['pending', 'approved', 'spam', 'trash'],
      default: 'pending',
      index: true,
    },

    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '', maxlength: 400 },
  },
  { timestamps: true },
);

blogCommentSchema.index({ companyId: 1, postId: 1, status: 1, createdAt: -1 });

export const BlogComment =
  mongoose.models.BlogComment ||
  mongoose.model('BlogComment', blogCommentSchema);
