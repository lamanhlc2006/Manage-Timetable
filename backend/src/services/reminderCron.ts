import cron from 'node-cron';
import { Schedule } from '../models/Schedule';
import { Notification } from '../models/Notification';
import { ReminderLog } from '../models/ReminderLog';
import { sendWebPushNotificationToUser } from '../config/webPushConfig';
import { emitNotificationNew } from '../config/socket';
import { expandRecurringEvents } from '../config/recurrenceHelper';
import { sendReminderEmail } from './emailService';
import { getUserTimezone } from '../utils/timezone';
import { formatRemainingTime, formatEventTime, reminderNotificationText, normalizeLang } from '../utils/reminderText';

// Max lookahead = 24 hours (covers reminderMinutes up to 1440 = 1 day)
const LOOKAHEAD_MS = 24 * 60 * 60 * 1000;

// Fields of the owner needed to decide and deliver a reminder (avoids a User.findById per reminder)
const OWNER_FIELDS = '_id username email isActive emailNotifications notificationEmail timezone language';

/**
 * Reserves the right to send one reminder for (schedule, occurrence, recipient, offset).
 * Returns false when it was already sent (unique index violation).
 */
const claimReminder = async (
  scheduleId: any,
  occurrenceStart: Date,
  recipientId: string,
  offsetMinutes: number
): Promise<boolean> => {
  try {
    await ReminderLog.create({ schedule: scheduleId, occurrenceStart, recipient: recipientId, offsetMinutes });
    return true;
  } catch (error: any) {
    if (error?.code === 11000) return false;
    throw error;
  }
};

/**
 * Sends one reminder for one occurrence through every channel, at most once.
 * Returns true if it was sent on this call.
 */
const sendReminder = async (
  event: any,
  scheduleId: any,
  startTime: Date,
  now: Date
): Promise<boolean> => {
  const owner = event.createdBy as any;
  if (!owner || owner.isActive === false) return false;
  const userId = owner._id ? owner._id.toString() : owner.toString();

  const claimed = await claimReminder(scheduleId, startTime, userId, event.reminderMinutes);
  if (!claimed) return false;

  const actualRemainingMinutes = Math.max(1, Math.round((startTime.getTime() - now.getTime()) / 60000));
  // Recipient's own timezone and language (NOT-04)
  const lang = normalizeLang(owner.language);
  const remainingText = formatRemainingTime(actualRemainingMinutes, lang);
  const eventTimeText = formatEventTime(startTime, getUserTimezone(owner), lang);
  const { title: notifTitle, message: notifMessage } = reminderNotificationText(event.title, eventTimeText, remainingText, lang);

  // Create Notification in DB
  const newNotif = await Notification.create({
    recipient: userId,
    type: 'reminder',
    title: notifTitle,
    message: notifMessage,
    relatedSchedule: scheduleId,
    isRead: false,
  });

  // Send Web Push Notification
  try {
    await sendWebPushNotificationToUser(userId, {
      title: notifTitle,
      body: notifMessage,
      url: '/dashboard',
    });
  } catch (pushErr) {
    console.error('🔔 Error sending web push reminder:', pushErr);
  }

  // Emit Socket.IO event
  emitNotificationNew(userId, newNotif);

  // Send email notification if enabled
  if (owner.emailNotifications) {
    const emailTo = owner.notificationEmail || owner.email;
    if (emailTo) {
      try {
        await sendReminderEmail(emailTo, event.title, eventTimeText, remainingText, lang);
      } catch (emailErr) {
        console.error('📧 Error sending email notification:', emailErr);
      }
    }
  }

  return true;
};

const isDue = (startTime: Date, reminderMinutes: number, now: Date): boolean => {
  const reminderTime = new Date(startTime.getTime() - reminderMinutes * 60 * 1000);
  return now >= reminderTime && now <= startTime;
};

/**
 * One pass of the reminder job. Safe to run repeatedly and from several
 * processes: ReminderLog guarantees each occurrence is reminded once.
 */
export const runReminderTick = async (now: Date = new Date()): Promise<number> => {
  const lookahead = new Date(now.getTime() + LOOKAHEAD_MS);
  let sent = 0;

  // 1. Static (non-recurring) pending schedules with a reminder, starting within the lookahead
  const staticSchedules = await Schedule.find({
    reminderMinutes: { $ne: null, $gt: 0 },
    reminderSent: { $ne: true },
    status: 'pending',
    startTime: { $gte: now, $lte: lookahead },
    $or: [{ 'recurrence.type': { $exists: false } }, { 'recurrence.type': 'none' }],
  }).populate('createdBy', OWNER_FIELDS);

  for (const schedule of staticSchedules) {
    if (!schedule.reminderMinutes) continue;
    const startTime = new Date(schedule.startTime);
    if (!isDue(startTime, schedule.reminderMinutes, now)) continue;

    if (await sendReminder(schedule, schedule._id, startTime, now)) sent++;
    // Flag only narrows the next query; ReminderLog is what prevents duplicates
    await Schedule.updateOne({ _id: schedule._id }, { $set: { reminderSent: true } });
  }

  // 2. Recurring pending schedules with a reminder
  const recurringSchedules = await Schedule.find({
    reminderMinutes: { $ne: null, $gt: 0 },
    status: 'pending',
    'recurrence.type': { $exists: true, $ne: 'none' },
    startTime: { $lt: lookahead },
    $or: [
      { 'recurrence.endDate': { $exists: false } },
      { 'recurrence.endDate': null },
      { 'recurrence.endDate': { $gte: now } },
    ],
  }).populate('createdBy', OWNER_FIELDS);

  if (recurringSchedules.length > 0) {
    const expandedInstances = expandRecurringEvents(recurringSchedules, now, lookahead);

    for (const instance of expandedInstances) {
      if (!instance.reminderMinutes) continue;
      const startTime = new Date(instance.startTime);
      if (!isDue(startTime, instance.reminderMinutes, now)) continue;

      const parentId = instance.parentEvent || instance._id;
      if (await sendReminder(instance, parentId, startTime, now)) sent++;
    }
  }

  return sent;
};

let activeReminderRun: Promise<number> | null = null;

/**
 * Returns whether the built-in minute-by-minute reminder cron should run.
 * Defaults to true; set ENABLE_INTERNAL_CRON=false when triggering reminders externally.
 */
export const isInternalCronEnabled = (
  env: Record<string, string | undefined> = process.env
): boolean => {
  const raw = env.ENABLE_INTERNAL_CRON?.trim().toLowerCase();
  if (!raw) return true;
  return raw !== 'false';
};

/**
 * Runs a single reminder tick guarded by an in-process mutex so overlapping
 * internal ticks and external HTTP cron triggers do not run simultaneously.
 */
export const runReminderJob = async (): Promise<{ sent: number; skipped: boolean }> => {
  if (activeReminderRun) {
    return { sent: 0, skipped: true };
  }
  const run = runReminderTick();
  activeReminderRun = run;
  try {
    const sent = await run;
    return { sent, skipped: false };
  } finally {
    if (activeReminderRun === run) {
      activeReminderRun = null;
    }
  }
};

export const startReminderCron = () => {
  if (!isInternalCronEnabled()) {
    console.log('ℹ️ Internal reminder cron disabled (ENABLE_INTERNAL_CRON=false)');
    return null;
  }

  // Run every minute: '* * * * *'. Returns the task so shutdown can stop it.
  return cron.schedule('* * * * *', async () => {
    try {
      const { skipped } = await runReminderJob();
      if (skipped) {
        console.warn('⚠️ Reminder cron: previous run still in progress, skipping this tick');
      }
    } catch (error) {
      console.error('Error running reminder cron job:', error);
    }
  });
};
