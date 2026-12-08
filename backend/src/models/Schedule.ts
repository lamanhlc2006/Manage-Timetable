import { Schema, model, Types } from 'mongoose';
import { ISchedule } from '../types';
import { DEFAULT_CATEGORY } from '../constants';
import { normalizeTags } from '../utils/stringUtils';

const ScheduleSchema = new Schema<ISchedule>(
  {
    title: {
      type: String,
      required: [true, 'Please provide a schedule title'],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    startTime: {
      type: Date,
      required: [true, 'Please provide a start time'],
    },
    endTime: {
      type: Date,
      required: [true, 'Please provide an end time'],
    },
    color: {
      type: String,
      default: '#1890ff', // Antd default blue color hex
    },
    category: {
      type: String,
      trim: true,
      default: DEFAULT_CATEGORY,
    },
    tags: {
      type: [{ type: String, trim: true }],
      // Stored without '#' whatever the client sends (TAG-01)
      set: normalizeTags,
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium',
    },
    status: {
      type: String,
      enum: ['pending', 'completed', 'cancelled'],
      default: 'pending',
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Schedule must belong to a user'],
    },
    recurrence: {
      type: {
        type: String,
        enum: ['none', 'daily', 'weekly', 'monthly', 'custom'],
        default: 'none',
      },
      interval: {
        type: Number,
        default: 1,
      },
      daysOfWeek: [Number],
      endDate: Date,
      count: {
        type: Number,
        min: [1, 'Recurrence count must be at least 1'],
      },
      exceptions: [Date],
    },
    isException: {
      type: Boolean,
      default: false,
    },
    parentEvent: {
      type: Schema.Types.ObjectId,
      ref: 'Schedule',
    },
    // Exact original occurrence instant replaced by an exception child (REC-11)
    originalStartTime: {
      type: Date,
    },
    isPublic: {
      type: Boolean,
      default: false,
    },
    group: {
      type: Schema.Types.ObjectId,
      ref: 'Group',
    },
    isAllDay: {
      type: Boolean,
      default: false,
    },
    reminderMinutes: {
      type: Number,
      default: null,
    },
    reminderSent: {
      type: Boolean,
      default: false,
    },
    googleEventId: {
      type: String,
      default: null,
    },
    syncedWithGoogle: {
      type: Boolean,
      default: false,
    },
    // Google's `updated` of the version we last pushed/pulled (INT-04 conflict rule)
    googleUpdatedAt: {
      type: Date,
    },
    // Idempotency key of a create replayed from the offline queue (PWA-04)
    clientId: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

// Validate endTime > startTime (skip for all-day events where times are normalized)
ScheduleSchema.pre('validate', function (next) {
  if (!this.isAllDay && this.startTime && this.endTime && this.startTime >= this.endTime) {
    this.invalidate('endTime', 'End time must be after start time');
  }
  if (
    this.recurrence?.type === 'custom' &&
    (!Array.isArray(this.recurrence.daysOfWeek) || this.recurrence.daysOfWeek.length === 0)
  ) {
    this.invalidate('recurrence.daysOfWeek', 'Lặp tùy chỉnh (custom) cần chọn ít nhất 1 ngày trong tuần');
  }
  next();
});

// INT-04: any local change to what Google shows marks the event dirty, so the next
// sync pushes it. Saves made by the sync itself set $locals.fromGoogle.
const GOOGLE_FIELDS = ['title', 'description', 'startTime', 'endTime', 'isAllDay', 'recurrence', 'status'];
ScheduleSchema.pre('save', function (next) {
  if (!this.isNew && this.googleEventId && !(this as any).$locals?.fromGoogle && GOOGLE_FIELDS.some((f) => this.isModified(f))) {
    this.syncedWithGoogle = false;
  }
  next();
});

// Normalize all-day event times: startTime → 00:00:00, endTime → 23:59:59
ScheduleSchema.pre('save', function (next) {
  if (this.isAllDay && this.startTime && this.endTime) {
    const start = new Date(this.startTime);
    start.setHours(0, 0, 0, 0);
    this.startTime = start;

    const end = new Date(this.endTime);
    end.setHours(23, 59, 59, 999);
    this.endTime = end;
  }
  next();
});

// Indexes for performance optimization
ScheduleSchema.index({ category: 1 });
ScheduleSchema.index({ tags: 1 });
ScheduleSchema.index({ priority: 1 });
ScheduleSchema.index({ startTime: 1, endTime: 1 });
ScheduleSchema.index({ title: 'text', description: 'text' });
ScheduleSchema.index({ group: 1 });
// CAL-26: every listing/search/conflict query filters by owner + time range
ScheduleSchema.index({ createdBy: 1, startTime: 1 });
// Exceptions / split series are looked up (and cascaded) by their parent
ScheduleSchema.index({ parentEvent: 1 }, { partialFilterExpression: { parentEvent: { $exists: true } } });
// Google sync matches remote events per user
ScheduleSchema.index({ createdBy: 1, googleEventId: 1 }, { partialFilterExpression: { googleEventId: { $exists: true } } });
// One event per offline-create key and user (PWA-04)
ScheduleSchema.index({ createdBy: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });
// Reminder cron (every minute): pending events by start time
ScheduleSchema.index({ status: 1, startTime: 1 });

export const Schedule = model<ISchedule>('Schedule', ScheduleSchema);
