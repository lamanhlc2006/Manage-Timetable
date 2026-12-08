import { ISchedule } from '../types';
import { Schedule } from '../models/Schedule';
import {
  getDefaultTimezone,
  getZonedParts,
  zonedTimeToUtc,
  toDayIndex,
  fromDayIndex,
  dayOfWeekFromIndex,
  daysInMonth,
} from '../utils/timezone';

/**
 * Expands recurring schedules into virtual occurrences (instances) within a given date range.
 * Non-recurring schedules are kept as-is if they overlap the query range.
 * Recurring instances are skipped if their exact start instant matches any exception timestamp (REC-11).
 *
 * All calendar math (day of week, wall-clock time, month length) is done in `timeZone`
 * (default APP_TIMEZONE / Asia/Ho_Chi_Minh), never in the server's local timezone.
 * daysOfWeek therefore means the weekday the user sees in that timezone.
 */
export const expandRecurringEvents = (
  schedules: ISchedule[],
  rangeStart: Date,
  rangeEnd: Date,
  timeZone: string = getDefaultTimezone()
): any[] => {
  const result: any[] = [];
  const startLimit = new Date(rangeStart).getTime();
  const endLimit = new Date(rangeEnd).getTime();
  const startLimitDayIdx = toDayIndex(getZonedParts(new Date(startLimit), timeZone));

  for (const event of schedules) {
    const eventObj = event.toObject ? event.toObject() : event;

    // 1. Non-recurring schedule: keep if overlapping
    if (!eventObj.recurrence || eventObj.recurrence.type === 'none') {
      const eventStart = new Date(eventObj.startTime).getTime();
      const eventEnd = new Date(eventObj.endTime).getTime();
      if (eventStart < endLimit && eventEnd > startLimit) {
        result.push(eventObj);
      }
      continue;
    }

    // 2. Recurring template
    const recurrence = eventObj.recurrence;
    const interval = recurrence.interval || 1;
    const type = recurrence.type;
    const daysOfWeek = recurrence.daysOfWeek || []; // [0-6] 0=Sunday, 1=Monday...
    const endDate = recurrence.endDate ? new Date(recurrence.endDate) : null;
    const maxCount = recurrence.count || null; // Max total occurrences

    // Match exceptions by exact occurrence instant so two occurrences on the same day stay distinct (REC-11)
    const exactExceptions = new Set<number>();
    if (recurrence.exceptions && Array.isArray(recurrence.exceptions)) {
      recurrence.exceptions.forEach((exc: any) => {
        const d = new Date(exc);
        if (!isNaN(d.getTime())) {
          exactExceptions.add(d.getTime());
        }
      });
    }

    const templateStart = new Date(eventObj.startTime);
    const templateEnd = new Date(eventObj.endTime);
    const duration = templateEnd.getTime() - templateStart.getTime();
    const recurrenceEndLimit = endDate ? Math.min(endDate.getTime(), endLimit) : endLimit;

    // Wall-clock of the template in the target timezone
    const tpl = getZonedParts(templateStart, timeZone);
    const templateDayIdx = toDayIndex(tpl);

    // Builds the UTC instant of the template's wall-clock time on a given local date
    const occurrenceOn = (ymd: { year: number; month: number; day: number }): Date =>
      zonedTimeToUtc(
        { ...ymd, hour: tpl.hour, minute: tpl.minute, second: tpl.second, millisecond: tpl.millisecond },
        timeZone
      );

    const pushInstance = (currentStart: Date) => {
      const currentEnd = new Date(currentStart.getTime() + duration);
      if (exactExceptions.has(currentStart.getTime())) return;
      if (currentStart.getTime() < endLimit && currentEnd.getTime() > startLimit) {
        const instanceId = `${eventObj._id}_${currentStart.getTime()}`;
        result.push({
          ...eventObj,
          _id: instanceId,
          startTime: currentStart.toISOString(),
          endTime: currentEnd.toISOString(),
          isVirtual: true,
          parentEvent: eventObj._id,
        });
      }
    };

    let limit = 0;
    const maxIterations = 2000;

    if ((type === 'weekly' || type === 'custom') && daysOfWeek.length > 0) {
      // For weekly with specific days, we loop day-by-day (local calendar days) to find matching days
      let occurrenceCount = 0;
      let dayIdx = templateDayIdx;

      // Fast-forward if templateStart is significantly before startLimit.
      // Each skipped window of 7*interval days holds exactly daysOfWeek.length occurrences.
      if (dayIdx < startLimitDayIdx) {
        const weeksDiff = Math.floor((startLimitDayIdx - dayIdx) / (interval * 7));
        if (weeksDiff > 1) {
          if (maxCount) {
            occurrenceCount = (weeksDiff - 1) * daysOfWeek.length;
          }
          dayIdx += (weeksDiff - 1) * 7 * interval;
        }
      }

      // Start of the template's week (Sunday)
      const templateWeekStartIdx = templateDayIdx - dayOfWeekFromIndex(templateDayIdx);

      while (limit < maxIterations) {
        if (maxCount && occurrenceCount >= maxCount) break;
        const ymd = fromDayIndex(dayIdx);
        const dayStart = zonedTimeToUtc({ ...ymd, hour: 0, minute: 0, second: 0, millisecond: 0 }, timeZone);
        if (dayStart.getTime() > recurrenceEndLimit) break;
        limit++;

        const dayOfWeek = dayOfWeekFromIndex(dayIdx);
        const diffWeeks = (dayIdx - dayOfWeek - templateWeekStartIdx) / 7;

        // Only allow days that are in the matching week interval and matching day of week
        if (diffWeeks % interval === 0 && daysOfWeek.includes(dayOfWeek)) {
          occurrenceCount++;
          pushInstance(occurrenceOn(ymd));
        }
        dayIdx++;
      }
    } else if (type === 'monthly') {
      // Monthly: n-th occurrence = template month + n*interval, same day of month.
      // Days that don't exist in a month (29-31) are clamped to the month's last day.
      const templateMonthIdx = tpl.year * 12 + (tpl.month - 1);
      let n = 0;

      if (templateStart.getTime() < startLimit) {
        const startParts = getZonedParts(new Date(startLimit), timeZone);
        const monthsDiff = startParts.year * 12 + (startParts.month - 1) - templateMonthIdx;
        const jumpIntervals = Math.floor(monthsDiff / interval);
        if (jumpIntervals > 1) n = jumpIntervals - 1;
      }

      while (limit < maxIterations) {
        if (maxCount && n >= maxCount) break;
        const monthIdx = templateMonthIdx + n * interval;
        const year = Math.floor(monthIdx / 12);
        const month = (monthIdx % 12) + 1;
        const day = Math.min(tpl.day, daysInMonth(year, month));
        const currentStart = occurrenceOn({ year, month, day });
        if (currentStart.getTime() > recurrenceEndLimit) break;
        limit++;
        n++;
        pushInstance(currentStart);
      }
    } else if (type === 'custom') {
      // Custom recurrence without daysOfWeek has no matching weekdays; never fall back silently to daily (REC-11)
      continue;
    } else {
      // Daily or Weekly without daysOfWeek
      const stepDays = type === 'daily' ? interval : 7 * interval;
      let n = 0;

      if (templateDayIdx < startLimitDayIdx) {
        const stepsDiff = Math.floor((startLimitDayIdx - templateDayIdx) / stepDays);
        if (stepsDiff > 1) n = stepsDiff - 1;
      }

      while (limit < maxIterations) {
        if (maxCount && n >= maxCount) break;
        const currentStart = occurrenceOn(fromDayIndex(templateDayIdx + n * stepDays));
        if (currentStart.getTime() > recurrenceEndLimit) break;
        limit++;
        n++;
        pushInstance(currentStart);
      }
    }
  }

  return result;
};

/**
 * Checks if a proposed schedule time slot or recurring series conflicts with any existing
 * schedule (including recurring virtual instances) for a specific user.
 */
/** Statuses that no longer occupy time on the calendar (CAL-23). */
export const INACTIVE_STATUSES = ['cancelled', 'completed'];

export const checkScheduleConflicts = async (
  userId: string,
  start: Date,
  end: Date,
  excludeId?: string,
  proposedRecurrence?: any,
  bufferMinutes: number = 0
): Promise<any[]> => {
  const bufferMs = bufferMinutes * 60 * 1000;

  // Determine range window to fetch candidate schedules from database
  let windowEnd = end;
  if (proposedRecurrence && proposedRecurrence.type && proposedRecurrence.type !== 'none') {
    const recEnd = proposedRecurrence.endDate ? new Date(proposedRecurrence.endDate) : null;
    const maxWindowEnd = new Date(start.getTime() + 180 * 24 * 3600 * 1000); // Check up to 6 months
    windowEnd = recEnd && recEnd < maxWindowEnd ? recEnd : maxWindowEnd;
  }

  const query: any = {
    createdBy: userId,
    // Done or cancelled events don't block the slot (CAL-23)
    status: { $nin: INACTIVE_STATUSES },
    $or: [
      {
        'recurrence.type': { $exists: true, $ne: 'none' },
        startTime: { $lt: windowEnd },
        $or: [
          { 'recurrence.endDate': { $exists: false } },
          { 'recurrence.endDate': null },
          { 'recurrence.endDate': { $gte: start } },
        ],
      },
      {
        $or: [
          { 'recurrence.type': { $exists: false } },
          { 'recurrence.type': 'none' },
        ],
        startTime: { $lt: windowEnd },
        endTime: { $gt: start },
      },
    ],
  };

  if (excludeId) {
    query._id = { $ne: excludeId };
    query.parentEvent = { $ne: excludeId };
  }

  const candidateSchedules = await Schedule.find(query).populate('createdBy', 'username email role');
  const expandedExistingEvents = expandRecurringEvents(candidateSchedules as any, start, windowEnd);

  // If the proposed event itself is recurring, expand its proposed instances too
  let proposedInstances: any[] = [];
  if (proposedRecurrence && proposedRecurrence.type && proposedRecurrence.type !== 'none') {
    const fakeProposedSchedule = {
      _id: 'proposed_temp_id',
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      recurrence: proposedRecurrence,
    };
    proposedInstances = expandRecurringEvents([fakeProposedSchedule as any], start, windowEnd);
  } else {
    proposedInstances = [
      {
        _id: 'proposed_temp_id',
        startTime: start.toISOString(),
        endTime: end.toISOString(),
      },
    ];
  }

  // Cross-check proposed instances with existing expanded events
  // Apply buffer: extend proposed window by ± bufferMs
  const conflictingMap = new Map<string, any>();

  for (const pInst of proposedInstances) {
    const pStart = new Date(pInst.startTime).getTime() - bufferMs;
    const pEnd = new Date(pInst.endTime).getTime() + bufferMs;

    for (const exEvt of expandedExistingEvents) {
      const exStart = new Date(exEvt.startTime).getTime();
      const exEnd = new Date(exEvt.endTime).getTime();

      if (exStart < pEnd && exEnd > pStart) {
        // Exclude self if parent match
        const realId = exEvt.parentEvent ? exEvt.parentEvent.toString() : exEvt._id.toString();
        if (!excludeId || (realId !== excludeId && exEvt._id.toString() !== excludeId)) {
          conflictingMap.set(exEvt._id.toString(), exEvt);
        }
      }
    }
  }

  return Array.from(conflictingMap.values());
};

/**
 * Suggests the next available time slot for a user, given a desired duration and preferred start time.
 * Scans within the same day first (working hours 7:00–22:00), then the next day.
 * Returns { suggestedStart, suggestedEnd } or null if no slot found within 48h window.
 */
export const suggestNextAvailableSlot = async (
  userId: string,
  durationMs: number,
  preferredStart: Date,
  excludeId?: string
): Promise<{ suggestedStart: string; suggestedEnd: string } | null> => {
  // Search window: from preferredStart to +48 hours
  const windowStart = new Date(preferredStart);
  const windowEnd = new Date(windowStart.getTime() + 48 * 3600 * 1000);

  const query: any = {
    createdBy: userId,
    status: { $nin: INACTIVE_STATUSES },
    $or: [
      {
        'recurrence.type': { $exists: true, $ne: 'none' },
        startTime: { $lt: windowEnd },
        $or: [
          { 'recurrence.endDate': { $exists: false } },
          { 'recurrence.endDate': null },
          { 'recurrence.endDate': { $gte: windowStart } },
        ],
      },
      {
        $or: [
          { 'recurrence.type': { $exists: false } },
          { 'recurrence.type': 'none' },
        ],
        startTime: { $lt: windowEnd },
        endTime: { $gt: windowStart },
      },
    ],
  };

  if (excludeId) {
    query._id = { $ne: excludeId };
    query.parentEvent = { $ne: excludeId };
  }

  const candidates = await Schedule.find(query);
  const expanded = expandRecurringEvents(candidates as any, windowStart, windowEnd);

  // Collect all busy intervals, sorted by start time
  const busySlots = expanded
    .map((evt: any) => ({
      start: new Date(evt.startTime).getTime(),
      end: new Date(evt.endTime).getTime(),
    }))
    .sort((a, b) => a.start - b.start);

  // Try to find a gap starting from preferredStart, scanning in 15-min increments
  // Working hours: 7:00 - 22:00 local (use UTC for consistency)
  const WORK_START_HOUR = 7;
  const WORK_END_HOUR = 22;

  let cursor = new Date(preferredStart);

  for (let day = 0; day < 2; day++) {
    // Set cursor to work start if before working hours
    const cursorDate = new Date(cursor);
    cursorDate.setHours(WORK_START_HOUR, 0, 0, 0);
    if (cursor.getTime() < cursorDate.getTime()) {
      cursor = cursorDate;
    }

    const dayEnd = new Date(cursor);
    dayEnd.setHours(WORK_END_HOUR, 0, 0, 0);

    while (cursor.getTime() + durationMs <= dayEnd.getTime()) {
      const slotStart = cursor.getTime();
      const slotEnd = slotStart + durationMs;

      // Check if this slot conflicts with any busy interval
      const hasConflict = busySlots.some(
        (busy) => busy.start < slotEnd && busy.end > slotStart
      );

      if (!hasConflict) {
        return {
          suggestedStart: new Date(slotStart).toISOString(),
          suggestedEnd: new Date(slotEnd).toISOString(),
        };
      }

      // Jump to the end of the conflicting event instead of 15-min increment
      const conflicting = busySlots.find(
        (busy) => busy.start < slotEnd && busy.end > slotStart
      );
      if (conflicting && conflicting.end > cursor.getTime()) {
        cursor = new Date(conflicting.end);
      } else {
        cursor = new Date(cursor.getTime() + 15 * 60 * 1000);
      }
    }

    // Move to next day's work start
    cursor = new Date(cursor);
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(WORK_START_HOUR, 0, 0, 0);
  }

  return null;
};

/**
 * Bulk overlap check for imports (INT-07): returns the indexes of proposed events that
 * overlap an active event already in the user's calendar, plus those that exactly
 * duplicate one (same title and start). One query for the whole batch.
 */
export const findImportConflicts = async (
  userId: string,
  proposed: { title: string; startTime: Date; endTime: Date; recurrence?: any }[]
): Promise<{ overlapping: Set<number>; duplicates: Set<number> }> => {
  const overlapping = new Set<number>();
  const duplicates = new Set<number>();
  if (proposed.length === 0) return { overlapping, duplicates };

  const HORIZON_MS = 180 * 24 * 3600 * 1000;
  const windowStart = new Date(Math.min(...proposed.map((p) => p.startTime.getTime())));
  const windowEnd = new Date(
    Math.max(
      ...proposed.map((p) =>
        p.recurrence && p.recurrence.type && p.recurrence.type !== 'none'
          ? p.startTime.getTime() + HORIZON_MS
          : p.endTime.getTime()
      )
    )
  );

  const candidates = await Schedule.find({
    createdBy: userId,
    status: { $nin: INACTIVE_STATUSES },
    $or: [
      {
        'recurrence.type': { $exists: true, $ne: 'none' },
        startTime: { $lt: windowEnd },
        $or: [
          { 'recurrence.endDate': { $exists: false } },
          { 'recurrence.endDate': null },
          { 'recurrence.endDate': { $gte: windowStart } },
        ],
      },
      {
        $or: [{ 'recurrence.type': { $exists: false } }, { 'recurrence.type': 'none' }],
        startTime: { $lt: windowEnd },
        endTime: { $gt: windowStart },
      },
    ],
  });

  const existing = expandRecurringEvents(candidates as any, windowStart, windowEnd).map((e: any) => ({
    start: new Date(e.startTime).getTime(),
    end: new Date(e.endTime).getTime(),
    title: String(e.title || '').trim().toLowerCase(),
  }));
  if (existing.length === 0) return { overlapping, duplicates };

  proposed.forEach((p, idx) => {
    const instances =
      p.recurrence && p.recurrence.type && p.recurrence.type !== 'none'
        ? expandRecurringEvents(
            [{ _id: `import_${idx}`, startTime: p.startTime, endTime: p.endTime, recurrence: p.recurrence } as any],
            p.startTime,
            new Date(Math.min(windowEnd.getTime(), p.startTime.getTime() + HORIZON_MS))
          )
        : [{ startTime: p.startTime, endTime: p.endTime }];
    const title = p.title.trim().toLowerCase();
    const firstStart = p.startTime.getTime();

    if (existing.some((e) => e.start === firstStart && e.title === title)) {
      duplicates.add(idx);
      return;
    }
    for (const inst of instances) {
      const s0 = new Date(inst.startTime).getTime();
      const e0 = new Date(inst.endTime).getTime();
      if (existing.some((e) => e.start < e0 && e.end > s0)) {
        overlapping.add(idx);
        return;
      }
    }
  });

  return { overlapping, duplicates };
};
