import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true },
    name: { type: String, default: '' },
    // master  = platform-owner who can switch into any company (multi-tenant superuser)
    // owner   = company-level finance approver (capital, PO approvals, refunds)
    // manager = company-level operations (was 'admin' — creates POs, manages products/orders)
    // staff   = read-mostly access
    role: {
      type: String,
      enum: ['master', 'owner', 'manager', 'staff'],
      default: 'manager',
    },
    // Null for masters; required for owner/manager/staff.
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      default: null,
      index: true,
    },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
    // Set when an admin manually changes someone else's password — gives the
    // user a hint on next login that they should rotate it.
    passwordResetByAdmin: { type: Boolean, default: false },
  },
  { timestamps: true },
);

userSchema.methods.verifyPassword = function (plain) {
  return bcrypt.compare(plain, this.passwordHash);
};

userSchema.statics.hashPassword = function (plain) {
  return bcrypt.hash(plain, 10);
};

userSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    email: this.email,
    name: this.name,
    role: this.role,
    companyId: this.companyId ? String(this.companyId) : null,
    isActive: this.isActive !== false,
    lastLoginAt: this.lastLoginAt,
    passwordResetByAdmin: !!this.passwordResetByAdmin,
    createdAt: this.createdAt,
  };
};

export const User = mongoose.model('User', userSchema);
