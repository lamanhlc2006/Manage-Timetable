import { Schema, model, Document, Types } from 'mongoose';

export interface IShareLink extends Document {
  token: string;
  createdBy: Types.ObjectId;
  permission: 'view';
  expiresAt?: Date;
  password?: string;
  label?: string;
  isActive: boolean;
  accessCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const ShareLinkSchema = new Schema<IShareLink>(
  {
    token: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    permission: {
      type: String,
      enum: ['view'],
      default: 'view',
    },
    expiresAt: {
      type: Date,
    },
    password: {
      type: String,
    },
    label: {
      type: String,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    accessCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

ShareLinkSchema.index({ createdBy: 1 });

// Keep expired links for 7 days after expiresAt so visitors get 410 SHARE_EXPIRED
// instead of a generic 404 before MongoDB TTL cleans them up (SHR-04).
export const SHARE_EXPIRED_GRACE_SECONDS = 7 * 24 * 60 * 60;

ShareLinkSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: SHARE_EXPIRED_GRACE_SECONDS, partialFilterExpression: { expiresAt: { $exists: true } } }
);

export const ShareLink = model<IShareLink>('ShareLink', ShareLinkSchema);
