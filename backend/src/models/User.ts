import { Schema, model } from 'mongoose';
import bcrypt from 'bcryptjs';
import { IUser } from '../types'; // Define interfaces in a separate file or directly
import { isValidTimezone } from '../utils/timezone';

const UserSchema = new Schema<IUser>(
  {
    username: {
      type: String,
      required: [true, 'Please provide a username'],
      unique: true,
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Please provide an email'],
      unique: true,
      trim: true,
      lowercase: true,
      match: [
        /^\S+@\S+\.\S+$/,
        'Please fill a valid email address',
      ],
    },
    password: {
      type: String,
      required: [true, 'Please provide a password'],
      minlength: 6,
    },
    role: {
      type: String,
      enum: ['admin', 'user'],
      default: 'user',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    lastLoginAt: {
      type: Date,
    },
    googleCalendarSyncEnabled: {
      type: Boolean,
      default: false,
    },
    googleTokens: {
      access_token: String,
      refresh_token: String,
      expiry_date: Number,
      token_type: String,
    },
    lastGoogleSyncAt: {
      type: Date,
    },
    // Incremental pull cursor for events.list (INT-04)
    googleSyncToken: {
      type: String,
    },
    // Google ids of events deleted locally, removed on Google at the next sync (INT-04)
    googlePendingDeletes: {
      type: [String],
      default: [],
    },
    bufferMinutes: {
      type: Number,
      default: 0,
      min: 0,
      max: 60,
    },
    emailNotifications: {
      type: Boolean,
      default: false,
    },
    notificationEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    pendingEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    emailVerificationToken: {
      type: String,
      select: false,
    },
    emailVerificationExpires: {
      type: Date,
    },
    passwordChangedAt: {
      type: Date,
    },
    calendarFeedToken: {
      type: String,
      unique: true,
      sparse: true,
    },
    // Language of server-generated text (reminders, emails) (NOT-04)
    language: {
      type: String,
      enum: ['vi', 'en'],
      default: 'vi',
    },
    // IANA timezone used for reminders, analytics and templates (NOT-04, ANL-02, TPL-02).
    // Unset means APP_TIMEZONE.
    timezone: {
      type: String,
      trim: true,
      validate: {
        validator: (v: string | undefined) => v === undefined || v === null || v === '' || isValidTimezone(v),
        message: 'Múi giờ không hợp lệ',
      },
    },
  },
  {
    timestamps: true,
  }
);

// Hash password before saving to database
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  // Access tokens issued before this moment stop working (AUTH-04)
  if (!this.isNew) (this as any).passwordChangedAt = new Date();
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error: any) {
    next(error);
  }
});

// Compare input password with hashed password in database
UserSchema.methods.matchPassword = async function (enteredPassword: string): Promise<boolean> {
  return await bcrypt.compare(enteredPassword, this.password);
};

export const User = model<IUser>('User', UserSchema);
