import cron from 'node-cron';
import { google, calendar_v3 } from 'googleapis';
import { User } from '../models/User';
import { Schedule } from '../models/Schedule';
import { encrypt, decrypt } from '../utils/crypto';
import { buildRRule, buildExdates } from '../utils/icsExport';
import { getUserTimezone, toZonedDateKey, zonedTimeToUtc } from '../utils/timezone';
import { emitSchedulesChanged } from '../config/socket';

/**
 * Google Calendar two-way sync (INT-04).
 *
 * Local → Google: a local change marks the event "dirty" (`syncedWithGoogle=false`, see
 * the Schedule pre-save hook); a local delete queues its Google id in
 * `User.googlePendingDeletes`. A sync pushes dirty events (series with RRULE/EXDATE) and
 * the queued deletes.
 * Google → local: incremental `events.list({ syncToken, showDeleted })` over every page;
 * HTTP 410 (token expired) falls back to a full window sync.
 * Conflicts: a local event with unpushed changes wins (it is pushed); otherwise the
 * remote version is applied only when Google's `updated` is newer than what we last saw.
 * Auto-sync: every 15 minutes for users with sync enabled, plus "Sync now".
 */

const getOAuth2Client = () => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:5000/api/auth/google/callback';

  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth not configured: Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env');
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
};

/** `state` must come from createOAuthState (utils/oauthState) — never a raw userId. */
export const getGoogleAuthUrl = (state: string): string => {
  const oauth2Client = getOAuth2Client();
  const scopes = [
    'https://www.googleapis.com/auth/calendar',
    'https://www.googleapis.com/auth/calendar.events',
  ];

  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: scopes,
    state,
  });
};

/** `userId` must already be verified from the OAuth state by the caller. */
export const handleGoogleOAuthCallback = async (code: string, userId: string) => {
  const oauth2Client = getOAuth2Client();
  const { tokens } = await oauth2Client.getToken(code);

  const user = await User.findById(userId);
  if (!user) {
    throw new Error('User not found');
  }

  const updatedTokens = {
    access_token: tokens.access_token ? encrypt(tokens.access_token) : (user.googleTokens?.access_token || null),
    refresh_token: tokens.refresh_token ? encrypt(tokens.refresh_token) : (user.googleTokens?.refresh_token || null),
    expiry_date: tokens.expiry_date || user.googleTokens?.expiry_date || null,
    token_type: tokens.token_type || user.googleTokens?.token_type || null,
  };

  user.googleTokens = updatedTokens;
  user.googleCalendarSyncEnabled = true;
  await user.save();

  // Perform initial 2-way sync
  await syncGoogleCalendar2Way(userId);

  return user;
};

export const getAuthenticatedCalendarClient = async (userId: string) => {
  const user = await User.findById(userId);
  if (!user || !user.googleTokens || !user.googleTokens.access_token) {
    throw new Error('User not authenticated with Google Calendar');
  }

  const oauth2Client = getOAuth2Client();
  oauth2Client.setCredentials({
    access_token: user.googleTokens.access_token ? decrypt(user.googleTokens.access_token) : undefined,
    refresh_token: user.googleTokens.refresh_token ? decrypt(user.googleTokens.refresh_token) : undefined,
    expiry_date: user.googleTokens.expiry_date || undefined,
    token_type: user.googleTokens.token_type || undefined,
  });

  // Auto token refresh event listener
  oauth2Client.on('tokens', async (newTokens) => {
    if (user.googleTokens) {
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            'googleTokens.access_token': newTokens.access_token ? encrypt(newTokens.access_token) : user.googleTokens.access_token,
            'googleTokens.refresh_token': newTokens.refresh_token ? encrypt(newTokens.refresh_token) : user.googleTokens.refresh_token,
            'googleTokens.expiry_date': newTokens.expiry_date || user.googleTokens.expiry_date,
            'googleTokens.token_type': newTokens.token_type || user.googleTokens.token_type,
          },
        }
      );
    }
  });

  return google.calendar({ version: 'v3', auth: oauth2Client });
};

// ---------------------------------------------------------------------------
// Pure mapping helpers (unit-tested)
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 3600 * 1000;

/** Next calendar day of a YYYY-MM-DD key. */
const nextDayKey = (key: string): string => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + DAY_MS).toISOString().slice(0, 10);
};

/** Local schedule → Google event body (all-day as dates, series with RRULE/EXDATE). */
export const toGoogleEvent = (schedule: any, timeZone: string): calendar_v3.Schema$Event => {
  const start = new Date(schedule.startTime);
  const end = new Date(schedule.endTime);
  const body: calendar_v3.Schema$Event = {
    summary: schedule.title,
    description: schedule.description || '',
  };

  if (schedule.isAllDay) {
    // Google's all-day end date is exclusive
    body.start = { date: toZonedDateKey(start, timeZone) };
    body.end = { date: nextDayKey(toZonedDateKey(end, timeZone)) };
  } else {
    // timeZone is required by Google for recurring events and harmless otherwise
    body.start = { dateTime: start.toISOString(), timeZone };
    body.end = { dateTime: end.toISOString(), timeZone };
  }

  const rrule = buildRRule(schedule.recurrence, start, timeZone);
  if (rrule) {
    const exdates = buildExdates(schedule.recurrence?.exceptions, start, timeZone);
    body.recurrence = [`RRULE:${rrule}`, ...(exdates.length ? [`EXDATE;TZID=${timeZone}:${exdates.join(',')}`] : [])];
  }
  return body;
};

/** Google event → local fields, or null when it has no usable time. */
export const fromGoogleEvent = (gEvent: calendar_v3.Schema$Event, timeZone: string) => {
  const allDay = !!gEvent.start?.date && !gEvent.start?.dateTime;
  let startTime: Date;
  let endTime: Date;

  if (allDay) {
    const [sy, sm, sd] = String(gEvent.start!.date).split('-').map(Number);
    const endKey = String(gEvent.end?.date || gEvent.start!.date);
    const [ey, em, ed] = endKey.split('-').map(Number);
    startTime = zonedTimeToUtc({ year: sy, month: sm, day: sd, hour: 0, minute: 0, second: 0, millisecond: 0 }, timeZone);
    // exclusive end date → last instant of the previous day
    const exclusiveEnd = zonedTimeToUtc({ year: ey, month: em, day: ed, hour: 0, minute: 0, second: 0, millisecond: 0 }, timeZone);
    endTime = new Date(Math.max(startTime.getTime(), exclusiveEnd.getTime() - 1));
  } else {
    const s = gEvent.start?.dateTime;
    const e = gEvent.end?.dateTime;
    if (!s || !e) return null;
    startTime = new Date(s);
    endTime = new Date(e);
  }
  if (isNaN(startTime.getTime()) || isNaN(endTime.getTime())) return null;

  return {
    title: gEvent.summary || 'Google Event',
    description: gEvent.description || '',
    startTime,
    endTime,
    isAllDay: allDay,
  };
};

/**
 * Whether a remote change should overwrite the local copy: never while the local copy
 * has unpushed edits (local wins), otherwise only when Google's version is newer.
 */
export const shouldApplyRemote = (
  local: { syncedWithGoogle?: boolean; googleUpdatedAt?: Date | null },
  remoteUpdated: string | null | undefined
): boolean => {
  if (local.syncedWithGoogle === false) return false;
  if (!remoteUpdated) return true;
  if (!local.googleUpdatedAt) return true;
  return new Date(remoteUpdated).getTime() > new Date(local.googleUpdatedAt).getTime();
};

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

const processBatch = async <T>(items: T[], size: number, fn: (item: T) => Promise<void>) => {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
};

const statusOf = (err: any): number | undefined => err?.code || err?.response?.status;

/** Runs `fn` on a schedule doc without marking it dirty (changes come from Google). */
const saveFromGoogle = async (doc: any) => {
  doc.$locals = { ...(doc.$locals || {}), fromGoogle: true };
  await doc.save();
};

/** Remote events of the primary calendar changed since the last sync (all pages). */
const listRemoteChanges = async (calendar: calendar_v3.Calendar, syncToken?: string | null) => {
  const items: calendar_v3.Schema$Event[] = [];
  let pageToken: string | undefined;
  let nextSyncToken: string | null | undefined;

  do {
    const params: calendar_v3.Params$Resource$Events$List = {
      calendarId: 'primary',
      singleEvents: true,
      showDeleted: true,
      maxResults: 250,
      pageToken,
    };
    if (syncToken) params.syncToken = syncToken;
    else params.timeMin = new Date(Date.now() - 30 * DAY_MS).toISOString();

    const { data } = await calendar.events.list(params);
    items.push(...(data.items || []));
    pageToken = data.nextPageToken || undefined;
    nextSyncToken = data.nextSyncToken;
  } while (pageToken);

  return { items, nextSyncToken };
};

export const syncGoogleCalendar2Way = async (userId: string) => {
  const user = await User.findById(userId);
  if (!user || !user.googleCalendarSyncEnabled || !user.googleTokens) {
    return { message: 'Google Calendar sync is disabled or not configured.' };
  }
  const timeZone = getUserTimezone(user);

  try {
    const calendar = await getAuthenticatedCalendarClient(userId);

    // STEP 1: queued deletes (events deleted locally)
    const pendingDeletes: string[] = [...((user as any).googlePendingDeletes || [])];
    const deleted: string[] = [];
    await processBatch(pendingDeletes, 5, async (eventId) => {
      try {
        await calendar.events.delete({ calendarId: 'primary', eventId });
        deleted.push(eventId);
      } catch (err: any) {
        // Already gone on Google's side — nothing left to do
        if ([404, 410].includes(statusOf(err) as number)) deleted.push(eventId);
        else console.error(`Failed to delete Google event ${eventId}:`, err.message);
      }
    });
    if (deleted.length) {
      await User.updateOne({ _id: userId }, { $pull: { googlePendingDeletes: { $in: deleted } } });
    }

    // STEP 2: push local events that are new or changed (series included)
    const dirty = await Schedule.find({
      createdBy: userId,
      status: { $ne: 'cancelled' },
      $or: [{ googleEventId: null }, { googleEventId: { $exists: false } }, { syncedWithGoogle: false }],
    });

    let pushedCount = 0;
    await processBatch(dirty, 5, async (schedule: any) => {
      const requestBody = toGoogleEvent(schedule, timeZone);
      try {
        const { data } = schedule.googleEventId
          ? await calendar.events.update({ calendarId: 'primary', eventId: schedule.googleEventId, requestBody })
          : await calendar.events.insert({ calendarId: 'primary', requestBody });
        schedule.googleEventId = data.id || schedule.googleEventId;
        schedule.googleUpdatedAt = data.updated ? new Date(data.updated) : new Date();
        schedule.syncedWithGoogle = true;
        await saveFromGoogle(schedule);
        pushedCount++;
      } catch (err: any) {
        if (schedule.googleEventId && [404, 410].includes(statusOf(err) as number)) {
          // Deleted on Google meanwhile: forget the link, it is recreated next sync
          schedule.googleEventId = null;
          await saveFromGoogle(schedule);
        }
        console.error(`Failed to push schedule ${schedule._id} to Google:`, err.message);
      }
    });

    // STEP 3: pull remote changes (incremental with syncToken, full on 410)
    let remote;
    try {
      remote = await listRemoteChanges(calendar, (user as any).googleSyncToken);
    } catch (err: any) {
      if (statusOf(err) !== 410) throw err;
      remote = await listRemoteChanges(calendar, null);
    }

    // Our own recurring series come back expanded into instances — skip those
    const ownSeriesIds = new Set(
      (await Schedule.find({ createdBy: userId, googleEventId: { $ne: null }, 'recurrence.type': { $nin: [null, 'none'] } })
        .select('googleEventId')
        .lean()).map((s: any) => s.googleEventId)
    );

    let pulledCount = 0;
    await processBatch(remote.items, 5, async (gEvent) => {
      if (!gEvent.id) return;
      if (gEvent.recurringEventId && ownSeriesIds.has(gEvent.recurringEventId)) return;
      if (ownSeriesIds.has(gEvent.id)) return;

      const existingLocal: any = await Schedule.findOne({ createdBy: userId, googleEventId: gEvent.id });

      if (gEvent.status === 'cancelled') {
        // Deleted on Google: drop the local copy unless it has unpushed edits
        if (existingLocal && existingLocal.syncedWithGoogle !== false) {
          await Schedule.deleteOne({ _id: existingLocal._id });
          pulledCount++;
        }
        return;
      }

      const fields = fromGoogleEvent(gEvent, timeZone);
      if (!fields) return;

      if (!existingLocal) {
        const created: any = new Schedule({
          ...fields,
          color: '#1890ff',
          category: 'Google Sync',
          createdBy: userId,
          googleEventId: gEvent.id,
          googleUpdatedAt: gEvent.updated ? new Date(gEvent.updated) : new Date(),
          syncedWithGoogle: true,
        });
        await saveFromGoogle(created);
        pulledCount++;
      } else if (shouldApplyRemote(existingLocal, gEvent.updated)) {
        existingLocal.set(fields);
        existingLocal.googleUpdatedAt = gEvent.updated ? new Date(gEvent.updated) : new Date();
        existingLocal.syncedWithGoogle = true;
        await saveFromGoogle(existingLocal);
        pulledCount++;
      }
    });

    await User.updateOne(
      { _id: userId },
      { $set: { lastGoogleSyncAt: new Date(), ...(remote.nextSyncToken ? { googleSyncToken: remote.nextSyncToken } : {}) } }
    );

    if (pulledCount > 0 || pushedCount > 0) {
      emitSchedulesChanged(userId, { reason: 'google-sync', count: pulledCount });
    }

    return {
      message: 'Đồng bộ 2 chiều với Google Calendar thành công!',
      pushedCount,
      pulledCount,
      deletedCount: deleted.length,
    };
  } catch (error: any) {
    console.error(`Google Calendar 2-way sync error for user ${userId}:`, error.message);
    throw error;
  }
};

/**
 * Remembers the Google ids of locally deleted events so the next sync removes them on
 * Google too. Call before deleting the local documents.
 */
export const queueGoogleDeletes = async (userId: unknown, filter: Record<string, unknown>) => {
  const ids = (await Schedule.find({ ...filter, googleEventId: { $nin: [null, ''] } }).select('googleEventId').lean())
    .map((s: any) => s.googleEventId)
    .filter(Boolean);
  if (ids.length) {
    await User.updateOne({ _id: userId }, { $addToSet: { googlePendingDeletes: { $each: ids } } });
  }
};

/** Auto-sync every 15 minutes for users who enabled it (INT-04). */
export const startGoogleSyncCron = () => {
  let isRunning = false;
  return cron.schedule('*/15 * * * *', async () => {
    if (isRunning || !process.env.GOOGLE_CLIENT_ID) return;
    isRunning = true;
    try {
      const users = await User.find({ googleCalendarSyncEnabled: true, 'googleTokens.access_token': { $ne: null } }).select('_id');
      for (const u of users) {
        try {
          await syncGoogleCalendar2Way(u._id.toString());
        } catch {
          // logged inside; keep going with the next user
        }
      }
    } finally {
      isRunning = false;
    }
  });
};
