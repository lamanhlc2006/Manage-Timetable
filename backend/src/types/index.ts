import { Document, Types } from 'mongoose';

export interface IUser extends Document {
  username: string;
  email: string;
  password: string;
  role: 'admin' | 'user';
  isActive: boolean;
  matchPassword: (enteredPassword: string) => Promise<boolean>;
  lastLoginAt?: Date;
  googleCalendarSyncEnabled?: boolean;
  googleTokens?: {
    access_token?: string | null;
    refresh_token?: string | null;
    expiry_date?: number | null;
    token_type?: string | null;
  };
  lastGoogleSyncAt?: Date;
  bufferMinutes?: number;
  emailNotifications?: boolean;
  notificationEmail?: string;
  pendingEmail?: string;
  emailVerificationToken?: string;
  emailVerificationExpires?: Date;
  calendarFeedToken?: string;
  passwordChangedAt?: Date;
  timezone?: string;
  googleSyncToken?: string;
  googlePendingDeletes?: string[];
  language?: 'vi' | 'en';
  createdAt: Date;
  updatedAt: Date;
}

export interface IRecurrence {
  type: 'none' | 'daily' | 'weekly' | 'monthly' | 'custom';
  interval: number;
  daysOfWeek?: number[];
  endDate?: Date;
  count?: number;
  exceptions?: Date[];
}

export interface ISchedule extends Document {
  title: string;
  description?: string;
  startTime: Date;
  endTime: Date;
  color: string;
  category?: string;
  tags?: string[];
  priority?: 'low' | 'medium' | 'high';
  status?: 'pending' | 'completed' | 'cancelled';
  createdBy: Types.ObjectId | IUser;
  recurrence?: IRecurrence;
  isException?: boolean;
  parentEvent?: Types.ObjectId | ISchedule;
  originalStartTime?: Date;
  isPublic?: boolean;
  group?: Types.ObjectId;
  isAllDay?: boolean;
  reminderMinutes?: number | null;
  reminderSent?: boolean;
  googleEventId?: string;
  syncedWithGoogle?: boolean;
  googleUpdatedAt?: Date;
  clientId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICategory extends Document {
  name: string;
  color: string;
  icon?: string;
  createdBy?: Types.ObjectId | IUser;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ITag extends Document {
  name: string;
  color: string;
  createdBy: Types.ObjectId | IUser;
  createdAt: Date;
  updatedAt: Date;
}

export interface INotification extends Document {
  recipient: Types.ObjectId | IUser;
  type: 'reminder' | 'system' | 'update';
  title: string;
  message: string;
  relatedSchedule?: Types.ObjectId | ISchedule;
  isRead: boolean;
  readAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

