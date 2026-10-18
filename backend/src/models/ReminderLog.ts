import { Schema, model, Types } from 'mongoose';

export interface IReminderLog {
  schedule: Types.ObjectId;
  occurrenceStart: Date;
  recipient: Types.ObjectId;
  offsetMinutes: number;
  sentAt: Date;
}

/**
 * One row per reminder actually sent. The unique index is the dedup lock:
 * whoever inserts first sends, every other attempt (next cron tick, another
 * server instance) hits E11000 and skips.
 */
const ReminderLogSchema = new Schema<IReminderLog>({
  schedule: { type: Schema.Types.ObjectId, ref: 'Schedule', required: true },
  occurrenceStart: { type: Date, required: true },
  recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  offsetMinutes: { type: Number, required: true },
  sentAt: { type: Date, default: Date.now },
});

ReminderLogSchema.index({ schedule: 1, occurrenceStart: 1, recipient: 1, offsetMinutes: 1 }, { unique: true });
ReminderLogSchema.index({ sentAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 }); // Keep 30 days

export const ReminderLog = model<IReminderLog>('ReminderLog', ReminderLogSchema);
