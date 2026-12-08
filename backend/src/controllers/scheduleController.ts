import { Response } from 'express';
import { buildIcsCalendar } from '../utils/icsExport';
import { Schedule } from '../models/Schedule';
import { Notification } from '../models/Notification';
import FocusSession from '../models/FocusSession';
import { ReminderLog } from '../models/ReminderLog';
import { User } from '../models/User';
import { AuthRequest } from '../middlewares/authMiddleware';
import { expandRecurringEvents, checkScheduleConflicts, suggestNextAvailableSlot, findImportConflicts } from '../config/recurrenceHelper';
import { escapeRegex, normalizeTags } from '../utils/stringUtils';
import { handleControllerError, isValidObjectId } from '../utils/errorHandler';
import { withUserLock } from '../utils/userLock';
import { MAX_SCHEDULE_RANGE_DAYS, MAX_SCHEDULE_RANGE_MS, MAX_SCHEDULE_PAGE_LIMIT } from '../validations';
import { emitScheduleCreated, emitScheduleUpdated, emitScheduleDeleted, emitSchedulesChanged } from '../config/socket';
import {
  resolveOccurrenceTimes,
  shiftMasterTimes,
  countOccurrencesBefore,
  splitExceptions,
  plainRecurrence,
} from '../utils/recurrenceEdit';
import { findGroupRole, canEditInGroup, canModifySchedule, canViewSchedule, groupAudience } from '../utils/groupAccess';
import { queueGoogleDeletes } from '../services/googleCalendarService';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PAST_DAYS = 90;
const DEFAULT_FUTURE_DAYS = 180;
const MAX_RAW_SCHEDULE_DOCS = 2000;
const MAX_UNPAGINATED_EVENTS = 2000;
const DEFAULT_PAGE_LIMIT = 50;

/** Resolves [rangeStart, rangeEnd) with a <= 1-year cap, anchoring any omitted bound (CAL-31). */
const resolveScheduleRange = (
  startTime?: unknown,
  endTime?: unknown
): { rangeStart: Date; rangeEnd: Date } | { error: string } => {
  let rangeStart: Date;
  let rangeEnd: Date;

  if (startTime && endTime) {
    rangeStart = new Date(String(startTime));
    rangeEnd = new Date(String(endTime));
  } else if (startTime) {
    rangeStart = new Date(String(startTime));
    rangeEnd = new Date(rangeStart.getTime() + DEFAULT_FUTURE_DAYS * DAY_MS);
  } else if (endTime) {
    rangeEnd = new Date(String(endTime));
    rangeStart = new Date(rangeEnd.getTime() - DEFAULT_PAST_DAYS * DAY_MS);
  } else {
    const now = Date.now();
    rangeStart = new Date(now - DEFAULT_PAST_DAYS * DAY_MS);
    rangeEnd = new Date(now + DEFAULT_FUTURE_DAYS * DAY_MS);
  }

  if (isNaN(rangeStart.getTime()) || isNaN(rangeEnd.getTime())) {
    return { error: 'Invalid startTime or endTime' };
  }
  if (rangeStart >= rangeEnd) {
    return { error: 'startTime phải trước endTime' };
  }
  if (rangeEnd.getTime() - rangeStart.getTime() > MAX_SCHEDULE_RANGE_MS) {
    return { error: `Khoảng thời gian truy vấn tối đa ${MAX_SCHEDULE_RANGE_DAYS} ngày` };
  }
  return { rangeStart, rangeEnd };
};

/** Returns `{ data, pagination }` when page/limit is requested, or a bounded array otherwise (CAL-31). */
const sendScheduleResult = (res: Response, expanded: any[], query: any): void => {
  const sorted = [...expanded].sort(
    (a, b) =>
      new Date(a.startTime).getTime() - new Date(b.startTime).getTime() ||
      String(a._id).localeCompare(String(b._id))
  );

  if (query.page !== undefined || query.limit !== undefined) {
    const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(
      MAX_SCHEDULE_PAGE_LIMIT,
      Math.max(1, parseInt(String(query.limit ?? String(DEFAULT_PAGE_LIMIT)), 10) || DEFAULT_PAGE_LIMIT)
    );
    const total = sorted.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
    const data = sorted.slice((page - 1) * limit, page * limit);
    res.json({
      data,
      pagination: { page, limit, total, totalPages },
    });
    return;
  }

  res.setHeader('X-Total-Count', String(sorted.length));
  res.json(sorted.slice(0, MAX_UNPAGINATED_EVENTS));
};

/** Removes dangling Notification/ReminderLog entries and unlinks FocusSession history after deletes (CAL-30). */
const cleanupDeletedScheduleRefs = async (scheduleIds: unknown[]): Promise<void> => {
  if (scheduleIds.length === 0) return;
  await Promise.all([
    Notification.deleteMany({ relatedSchedule: { $in: scheduleIds } }),
    FocusSession.updateMany({ scheduleId: { $in: scheduleIds } }, { $unset: { scheduleId: 1 } }),
    ReminderLog.deleteMany({ schedule: { $in: scheduleIds } }),
  ]);
};

/** Realtime fan-out of a group event to every member except the ones already notified. */
const broadcastToGroup = async (groupId: unknown, emit: (userId: string) => void, skip: string[] = []) => {
  if (!groupId) return;
  const { group } = await findGroupRole(groupId, null);
  groupAudience(group).filter((uid) => !skip.includes(uid)).forEach(emit);
};

/**
 * @desc    Get upcoming schedules in the next 24 hours
 * @route   GET /api/schedules/upcoming
 * @access  Private
 */
export const getUpcomingSchedules = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const now = new Date();
    const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const baseConditions: any[] = [
      {
        $or: [
          {
            'recurrence.type': { $exists: true, $ne: 'none' },
            startTime: { $lt: next24h },
            $or: [
              { 'recurrence.endDate': { $exists: false } },
              { 'recurrence.endDate': null },
              { 'recurrence.endDate': { $gte: now } },
            ],
          },
          {
            $or: [
              { 'recurrence.type': { $exists: false } },
              { 'recurrence.type': 'none' },
            ],
            startTime: { $gte: now, $lte: next24h },
          },
        ],
      },
    ];

    if (req.user.role !== 'admin') {
      baseConditions.push({
        $or: [
          { createdBy: req.user._id },
          { isPublic: true },
        ],
      });
    }

    const schedules = await Schedule.find({ $and: baseConditions }).populate('createdBy', 'username email role');
    const expanded = expandRecurringEvents(schedules, now, next24h);

    const upcoming = expanded
      .filter((evt) => {
        const evtStart = new Date(evt.startTime);
        return evtStart >= now && evtStart <= next24h;
      })
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());

    res.json(upcoming);
  } catch (error: any) {
    handleControllerError(res, error, 'Get upcoming schedules error');
  }
};

/**
 * @desc    Bulk import schedules parsed from .ics file
 * @route   POST /api/schedules/import-ics
 * @access  Private
 */
export const importIcsSchedules = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    // Shape and size (max 1000) are checked by importIcsSchema (INT-07)
    const { events, skipConflicts } = req.body as { events: any[]; skipConflicts?: boolean };

    const validSchedules = events.map((item: any) => {
      const isAllDay = !!item.isAllDay;
      const recurrence = item.recurrence && item.recurrence.type && item.recurrence.type !== 'none'
        ? {
            type: item.recurrence.type,
            interval: item.recurrence.interval || 1,
            daysOfWeek: item.recurrence.daysOfWeek,
            endDate: item.recurrence.endDate ? new Date(item.recurrence.endDate) : undefined,
            count: item.recurrence.count,
            exceptions: (item.recurrence.exceptions || []).map((d: string) => new Date(d)),
          }
        : undefined;
      return {
        title: item.title ? String(item.title).trim() || 'Sự kiện nhập' : 'Sự kiện nhập',
        description: item.description ? String(item.description).trim() : '',
        startTime: new Date(item.startTime),
        endTime: new Date(item.endTime),
        isAllDay,
        recurrence,
        color: item.color || '#1890ff',
        category: item.category || 'Nhập từ file',
        priority: ['low', 'medium', 'high'].includes(item.priority) ? item.priority : 'medium',
        createdBy: req.user!._id,
      };
    });

    const filtered = validSchedules.filter(
      (s) => !isNaN(s.startTime.getTime()) && !isNaN(s.endTime.getTime()) &&
        (s.isAllDay ? s.startTime <= s.endTime : s.startTime < s.endTime)
    );

    if (filtered.length === 0) {
      res.status(400).json({ message: 'Không có sự kiện nào hợp lệ để nhập vào hệ thống' });
      return;
    }

    // Re-importing the same file must not duplicate events; overlaps are optional (INT-07)
    const { inserted, duplicates, overlapping } = await withUserLock(req.user._id.toString(), async () => {
      const conflicts = await findImportConflicts(req.user!._id.toString(), filtered);
      const toInsert = filtered.filter((_, idx) => !conflicts.duplicates.has(idx) && !(skipConflicts && conflicts.overlapping.has(idx)));
      const docs = toInsert.length > 0 ? await Schedule.insertMany(toInsert) : [];
      return { inserted: docs, duplicates: conflicts.duplicates, overlapping: conflicts.overlapping };
    });

    if (inserted.length > 0) {
      // One "refetch" signal instead of a fake schedule object (RT-05)
      emitSchedulesChanged(req.user._id.toString(), { reason: 'import', count: inserted.length });
    }

    res.status(201).json({
      message: `Đã nhập thành công ${inserted.length} sự kiện vào lịch trình`,
      count: inserted.length,
      skippedDuplicates: duplicates.size,
      skippedConflicts: skipConflicts ? overlapping.size : 0,
      conflicts: skipConflicts ? 0 : overlapping.size,
      invalid: events.length - filtered.length,
      schedules: inserted,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Import ICS schedules error');
  }
};

/**
 * @desc    Get all schedules
 * @route   GET /api/schedules
 * @access  Private (Registered users)
 */
export const getSchedules = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const { startTime, endTime, creator } = req.query;
    const rangeResult = resolveScheduleRange(startTime, endTime);
    if ('error' in rangeResult) {
      res.status(400).json({ message: rangeResult.error });
      return;
    }
    const { rangeStart, rangeEnd } = rangeResult;

    const dateQuery = {
      $or: [
        {
          'recurrence.type': { $exists: true, $ne: 'none' },
          startTime: { $lt: rangeEnd },
          $or: [
            { 'recurrence.endDate': { $exists: false } },
            { 'recurrence.endDate': null },
            { 'recurrence.endDate': { $gte: rangeStart } }
          ]
        },
        {
          $or: [
            { 'recurrence.type': { $exists: false } },
            { 'recurrence.type': 'none' }
          ],
          startTime: { $lt: rangeEnd },
          endTime: { $gt: rangeStart }
        }
      ]
    };

    const baseConditions: any[] = [dateQuery];

    if (req.user.role !== 'admin') {
      baseConditions.push({
        $or: [
          { createdBy: req.user._id },
          { isPublic: true }
        ]
      });
    } else if (creator) {
      baseConditions.push({ createdBy: creator });
    }

    const finalQuery = { $and: baseConditions };

    const schedules = await Schedule.find(finalQuery)
      .sort({ startTime: 1 })
      .limit(MAX_RAW_SCHEDULE_DOCS)
      .populate('createdBy', 'username email role');
    const expanded = expandRecurringEvents(schedules, rangeStart, rangeEnd);
    sendScheduleResult(res, expanded, req.query);
  } catch (error: any) {
    handleControllerError(res, error, 'Get schedules error');
  }
};

/**
 * @desc    Create a new schedule event
 * @route   POST /api/schedules
 * @access  Private/Admin
 */
export const createSchedule = async (req: AuthRequest, res: Response): Promise<void> => {
  const { title, description, startTime, endTime, color, category, priority, tags, isAllDay, group, status, isPublic } = req.body;
  // CAL-22: the user explicitly chose to keep an overlapping event
  const force = req.body.force === true || req.body.forceCreate === true;

  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const start = new Date(startTime);
    const end = new Date(endTime);

    // Validate that startTime is a valid date
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      res.status(400).json({ message: 'Invalid start or end date format' });
      return;
    }

    // Validate that startTime is before endTime (skip for all-day events)
    if (!isAllDay && start >= end) {
      res.status(400).json({ message: 'Start time must be strictly before end time' });
      return;
    }

    // Group event: only the group's owner/editors may add to it (GRP-01)
    if (group) {
      const { group: groupDoc, role } = await findGroupRole(group, req.user._id);
      if (!groupDoc) {
        res.status(404).json({ message: 'Nhóm không tồn tại' });
        return;
      }
      if (!canEditInGroup(role) && req.user.role !== 'admin') {
        res.status(403).json({ message: 'Bạn không có quyền thêm sự kiện vào nhóm này' });
        return;
      }
    }

    const clientId: string | undefined = req.body.clientId;
    type CreateOutcome =
      | { kind: 'existing'; schedule: any }
      | { kind: 'conflict'; conflicts: any[]; suggestedSlot: any }
      | { kind: 'created'; schedule: any };

    // Serialize per-user check+write so concurrent creates cannot both pass overlap detection (CAL-29)
    // and offline clientId retries remain idempotent (PWA-04).
    const outcome = await withUserLock<CreateOutcome>(req.user._id.toString(), async () => {
      if (clientId) {
        const already = await Schedule.findOne({ createdBy: req.user!._id, clientId }).populate('createdBy', 'username email role');
        if (already) {
          return { kind: 'existing', schedule: already };
        }
      }

      const currentUser = await User.findById(req.user!._id).select('bufferMinutes');
      const userBuffer = (currentUser as any)?.bufferMinutes || 0;

      // Overlaps are rejected unless the user confirmed them with `force` (CAL-22)
      const overlapping = force
        ? []
        : await checkScheduleConflicts(
            req.user!._id.toString(),
            start,
            end,
            undefined,
            req.body.recurrence,
            userBuffer
          );

      if (overlapping.length > 0) {
        const durationMs = end.getTime() - start.getTime();
        const suggestedSlot = await suggestNextAvailableSlot(
          req.user!._id.toString(),
          durationMs,
          start
        );
        return { kind: 'conflict', conflicts: overlapping, suggestedSlot };
      }

      const reminderMinutes = req.body.reminderMinutes !== undefined ? req.body.reminderMinutes : null;

      const newSchedule = await Schedule.create({
        title,
        description,
        startTime: start,
        endTime: end,
        color,
        category,
        tags: tags || [],
        priority,
        recurrence: req.body.recurrence,
        isAllDay: isAllDay || false,
        reminderMinutes,
        reminderSent: false,
        createdBy: req.user!._id,
        group: group || undefined,
        clientId,
        status: status || 'pending',
        isPublic: isPublic === true,
      });

      const populatedSchedule = await Schedule.findById(newSchedule._id).populate('createdBy', 'username email role');
      return { kind: 'created', schedule: populatedSchedule };
    });

    if (outcome.kind === 'existing') {
      res.status(200).json(outcome.schedule);
      return;
    }

    if (outcome.kind === 'conflict') {
      res.status(409).json({
        message: 'Phát hiện lịch trình bị trùng lặp!',
        conflicts: outcome.conflicts,
        suggestedSlot: outcome.suggestedSlot,
      });
      return;
    }

    const populatedSchedule = outcome.schedule;

    // Emit Socket.IO real-time event
    if (req.user) {
      emitScheduleCreated(req.user._id.toString(), populatedSchedule);
      await broadcastToGroup(group, (uid) => emitScheduleCreated(uid, populatedSchedule), [req.user._id.toString()]);
    }

    // CAL-25: no more "admin created an event" notification to every user — they
    // could not even see the event. Group members already get the realtime update.

    res.status(201).json(populatedSchedule);
  } catch (error: any) {
    handleControllerError(res, error, 'Create schedule error');
  }
};

/**
 * @desc    Update a schedule event
 * @route   PUT /api/schedules/:id
 * @access  Private/Admin
 */
export const updateSchedule = async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const { title, description, startTime, endTime, color, category, priority, tags, recurrence, recurrenceEditMode, instanceDate, isAllDay, group } = req.body;

  try {
    let targetId = id;
    let isVirtualInstance = false;
    let instanceTimestamp = 0;

    if (id.includes('_')) {
      const parts = id.split('_');
      targetId = parts[0];
      instanceTimestamp = parseInt(parts[1], 10);
      isVirtualInstance = !isNaN(instanceTimestamp);
    }

    if (!isValidObjectId(targetId)) {
      res.status(400).json({ message: 'Định dạng ID lịch trình không hợp lệ' });
      return;
    }

    const schedule = await Schedule.findById(targetId);

    if (!schedule) {
      res.status(404).json({ message: 'Schedule event not found' });
      return;
    }

    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const createdById = (schedule.createdBy as any)._id
      ? (schedule.createdBy as any)._id.toString()
      : schedule.createdBy.toString();

    // Creator, admin, or an owner/editor of the event's group (GRP-02)
    if (!(await canModifySchedule(schedule, req.user))) {
      res.status(403).json({ message: 'Bạn không có quyền chỉnh sửa/xóa lịch trình này' });
      return;
    }

    // Moving the event into a group requires edit rights there
    if (group) {
      const { group: groupDoc, role } = await findGroupRole(group, req.user._id);
      if (!groupDoc) {
        res.status(404).json({ message: 'Nhóm không tồn tại' });
        return;
      }
      if (!canEditInGroup(role) && req.user.role !== 'admin') {
        res.status(403).json({ message: 'Bạn không có quyền thêm sự kiện vào nhóm này' });
        return;
      }
    }
    const effectiveGroup = group !== undefined ? group || undefined : schedule.group;

    const isRecurringSeries = !!schedule.recurrence && schedule.recurrence.type !== 'none';

    let explicitInstanceDate: Date | null = null;
    if (instanceDate !== undefined && instanceDate !== null && instanceDate !== '') {
      const parsed = new Date(instanceDate);
      if (isNaN(parsed.getTime())) {
        res.status(400).json({ message: 'Ngày buổi lặp (instanceDate) không hợp lệ' });
        return;
      }
      explicitInstanceDate = parsed;
    }
    const hasInstanceTarget = explicitInstanceDate !== null || isVirtualInstance;

    // A virtual id only means something together with an edit scope (REC-07)
    if (isVirtualInstance && !recurrenceEditMode) {
      res.status(400).json({ message: 'Cần chọn phạm vi sửa (recurrenceEditMode) cho một buổi của chuỗi lặp' });
      return;
    }
    if (recurrenceEditMode === 'future' && !isRecurringSeries) {
      res.status(400).json({ message: 'Chỉ sự kiện lặp lại mới sửa được "từ buổi này về sau"' });
      return;
    }
    if (isRecurringSeries && recurrenceEditMode === 'current' && !hasInstanceTarget) {
      res.status(400).json({ message: 'Cần truyền instanceDate hoặc ID buổi lặp khi sửa chế độ current' });
      return;
    }

    const masterRange = { start: new Date(schedule.startTime), end: new Date(schedule.endTime) };
    const masterDurationMs = masterRange.end.getTime() - masterRange.start.getTime();
    // Prefer validated body.instanceDate over parsing the virtual id suffix (REC-10)
    const occurrenceStart =
      explicitInstanceDate ?? (isVirtualInstance ? new Date(instanceTimestamp) : masterRange.start);

    // "From this one on" starting at the first occurrence is the same as editing the whole series
    let editMode = recurrenceEditMode;
    let occurrencesBefore = 0;
    if (editMode === 'future' && schedule.recurrence) {
      occurrencesBefore = countOccurrencesBefore(schedule, occurrenceStart);
      if (occurrencesBefore === 0) editMode = 'all';
    }
    const editsOneOccurrence = hasInstanceTarget && (editMode === 'current' || editMode === 'future');

    let start: Date;
    let end: Date;
    if (editsOneOccurrence) {
      ({ start, end } = resolveOccurrenceTimes(occurrenceStart, masterDurationMs, startTime, endTime));
    } else if (hasInstanceTarget && isRecurringSeries) {
      // Whole series edited from one occurrence: shift the master, keep its first date (REC-03)
      ({ start, end } = shiftMasterTimes(masterRange, occurrenceStart, startTime, endTime));
    } else {
      start = startTime ? new Date(startTime) : masterRange.start;
      end = endTime ? new Date(endTime) : masterRange.end;
    }

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      res.status(400).json({ message: 'Invalid date format' });
      return;
    }

    const effectiveAllDay = isAllDay !== undefined ? isAllDay : schedule.isAllDay;
    if (!effectiveAllDay && start >= end) {
      res.status(400).json({ message: 'Start time must be strictly before end time' });
      return;
    }

    // CAL-28: also reject recurrence.endDate < start when startTime wasn't sent in the update body
    const effectiveRecurrenceType = recurrence?.type ?? schedule.recurrence?.type;
    const requestedRecurrenceEnd = recurrence?.endDate;
    if (
      requestedRecurrenceEnd !== undefined &&
      requestedRecurrenceEnd !== null &&
      effectiveRecurrenceType &&
      effectiveRecurrenceType !== 'none'
    ) {
      const recEndDate = new Date(requestedRecurrenceEnd);
      if (isNaN(recEndDate.getTime()) || recEndDate < start) {
        res.status(400).json({ message: 'Ngày kết thúc lặp không được trước thời gian bắt đầu' });
        return;
      }
    }

    // Skip conflict check for status-only updates (toggle complete/pending)
    const isStatusOnlyUpdate = req.body.status !== undefined &&
      !req.body.title && !req.body.startTime && !req.body.endTime && !req.body.recurrence;
    // Cancelling/completing never conflicts; `force` keeps an overlap the user accepted (CAL-22)
    const becomesInactive = req.body.status === 'cancelled' || req.body.status === 'completed';
    const force = req.body.force === true || req.body.forceCreate === true;
    const previousGroup = schedule.group;

    // Copies of the series always belong to the series owner, even when an admin edits (REC-06)
    const copiedFields = () => ({
      title: title !== undefined ? title : schedule.title,
      description: description !== undefined ? description : schedule.description,
      startTime: start,
      endTime: end,
      color: color !== undefined ? color : schedule.color,
      category: category !== undefined ? category : schedule.category,
      tags: tags !== undefined ? tags : schedule.tags,
      priority: priority !== undefined ? priority : schedule.priority,
      status: req.body.status !== undefined ? req.body.status : (schedule as any).status || 'pending',
      isAllDay: effectiveAllDay,
      reminderMinutes: req.body.reminderMinutes !== undefined ? req.body.reminderMinutes : schedule.reminderMinutes,
      createdBy: schedule.createdBy,
      group: effectiveGroup,
      isPublic: req.body.isPublic !== undefined ? req.body.isPublic : (schedule as any).isPublic,
    });

    type UpdateOutcome =
      | { kind: 'conflict'; conflicts: any[]; suggestedSlot: any }
      | { kind: 'current' | 'future' | 'updated'; schedule: any };

    const outcome = await withUserLock<UpdateOutcome>(createdById, async () => {
      if (!isStatusOnlyUpdate && !becomesInactive && !force && req.user) {
        // A single edited occurrence is a one-off event, not a series
        const effectiveRecurrence = editMode === 'current' && editsOneOccurrence
          ? undefined
          : (recurrence !== undefined ? recurrence : schedule.recurrence);
        // Check against the owner's calendar, not the editor's (CAL-20)
        const updateUser = await User.findById(createdById).select('bufferMinutes');
        const updateBuffer = (updateUser as any)?.bufferMinutes || 0;
        const overlapping = await checkScheduleConflicts(
          createdById,
          start,
          end,
          targetId,
          effectiveRecurrence,
          updateBuffer
        );

        if (overlapping.length > 0) {
          const durationMs = end.getTime() - start.getTime();
          const suggestedSlot = await suggestNextAvailableSlot(
            createdById,
            durationMs,
            start,
            targetId
          );
          return { kind: 'conflict', conflicts: overlapping, suggestedSlot };
        }
      }

      if (editMode === 'current' && editsOneOccurrence && schedule.recurrence && schedule.recurrence.type !== 'none') {
        if (!schedule.recurrence.exceptions) {
          schedule.recurrence.exceptions = [];
        }
        if (!schedule.recurrence.exceptions.some((d: Date) => new Date(d).getTime() === occurrenceStart.getTime())) {
          schedule.recurrence.exceptions.push(occurrenceStart);
        }
        await schedule.save();

        const newExceptionSchedule = await Schedule.create({
          ...copiedFields(),
          isException: true,
          parentEvent: schedule._id,
          originalStartTime: occurrenceStart,
        });

        const populated = await Schedule.findById(newExceptionSchedule._id).populate('createdBy', 'username email role');
        return { kind: 'current', schedule: populated };
      }

      if (editMode === 'future' && schedule.recurrence) {
        // REC-05: old series ends right before this occurrence, new series continues the rule
        const oldRule = plainRecurrence(schedule.recurrence);
        const { before: oldExceptions, fromOccurrence: newExceptions } = splitExceptions(oldRule.exceptions, occurrenceStart);

        const newRule: any = recurrence
          ? { ...recurrence }
          : { type: oldRule.type, interval: oldRule.interval, daysOfWeek: oldRule.daysOfWeek, endDate: oldRule.endDate };
        // Keep the total number of occurrences unless the user picked a new count
        if (oldRule.count && (!recurrence || recurrence.count === oldRule.count)) {
          newRule.count = Math.max(1, oldRule.count - occurrencesBefore);
        }
        newRule.exceptions = newExceptions;

        schedule.recurrence.endDate = new Date(occurrenceStart.getTime() - 1000);
        if (oldRule.count) schedule.recurrence.count = occurrencesBefore;
        schedule.recurrence.exceptions = oldExceptions;
        await schedule.save();

        const newSchedule = await Schedule.create({
          ...copiedFields(),
          recurrence: newRule,
        });

        // Edited single occurrences from here on now belong to the new series
        await Schedule.updateMany(
          { parentEvent: targetId, startTime: { $gte: occurrenceStart } },
          { $set: { parentEvent: newSchedule._id } }
        );

        const populated = await Schedule.findById(newSchedule._id).populate('createdBy', 'username email role');
        return { kind: 'future', schedule: populated };
      }

      const reminderMinutes = req.body.reminderMinutes;

      const updateData: any = {};
      if (title !== undefined) updateData.title = title;
      if (description !== undefined) updateData.description = description;
      if (color !== undefined) updateData.color = color;
      if (category !== undefined) updateData.category = category;
      if (tags !== undefined) updateData.tags = tags;
      if (priority !== undefined) updateData.priority = priority;
      if (req.body.status !== undefined) updateData.status = req.body.status;
      if (req.body.isPublic !== undefined) updateData.isPublic = req.body.isPublic;
      const offsetMs =
        startTime !== undefined || endTime !== undefined ? start.getTime() - masterRange.start.getTime() : 0;
      const existingExceptions = plainRecurrence(schedule.recurrence)?.exceptions ?? [];
      const shiftedExistingExceptions =
        offsetMs !== 0
          ? existingExceptions.map((d: Date) => new Date(new Date(d).getTime() + offsetMs))
          : existingExceptions;

      if (recurrence !== undefined) {
        // Replace the rule but keep skipped/edited occurrences (REC-08)
        updateData.recurrence = {
          ...recurrence,
          exceptions: recurrence.exceptions ?? shiftedExistingExceptions,
        };
      } else if (offsetMs !== 0 && schedule.recurrence && schedule.recurrence.type !== 'none' && existingExceptions.length > 0) {
        // Keep exact-instant exceptions aligned when shifting the whole series time (REC-11)
        const existingRule = plainRecurrence(schedule.recurrence);
        updateData.recurrence = {
          ...existingRule,
          exceptions: shiftedExistingExceptions,
        };
      }
      if (isAllDay !== undefined) updateData.isAllDay = isAllDay;
      if (group !== undefined) updateData.group = group || undefined;
      if (startTime !== undefined || endTime !== undefined) {
        updateData.startTime = start;
        updateData.endTime = end;
      }
      if (reminderMinutes !== undefined) {
        updateData.reminderMinutes = reminderMinutes;
        updateData.reminderSent = false;
      } else if (startTime !== undefined) {
        updateData.reminderSent = false;
      }

      // set + save (not findByIdAndUpdate) so the model's validate/all-day hooks run (CAL-24)
      schedule.set(updateData);
      await schedule.save();
      const updatedSchedule = await Schedule.findById(targetId).populate('createdBy', 'username email role');
      return { kind: 'updated', schedule: updatedSchedule };
    });

    if (outcome.kind === 'conflict') {
      res.status(409).json({
        message: 'Phát hiện lịch trình bị trùng lặp!',
        conflicts: outcome.conflicts,
        suggestedSlot: outcome.suggestedSlot,
      });
      return;
    }

    if (outcome.kind === 'current') {
      // The series lost an occurrence and gained a one-off: let clients refetch (RT-05)
      emitSchedulesChanged(createdById, { reason: 'occurrence-edited' });
      await broadcastToGroup(effectiveGroup, (uid) => emitSchedulesChanged(uid, { reason: 'occurrence-edited' }), [createdById]);
      res.json(outcome.schedule);
      return;
    }

    if (outcome.kind === 'future') {
      // Series split in two: one generic refetch instead of half-updated objects (RT-05)
      emitSchedulesChanged(createdById, { reason: 'series-split' });
      await broadcastToGroup(effectiveGroup, (uid) => emitSchedulesChanged(uid, { reason: 'series-split' }), [createdById]);
      res.json(outcome.schedule);
      return;
    }

    const updatedSchedule = outcome.schedule;
    const targetUserId = (schedule.createdBy as any)._id
      ? (schedule.createdBy as any)._id.toString()
      : schedule.createdBy.toString();

    if (req.user) {
      emitScheduleUpdated(targetUserId, updatedSchedule);
      // Old and new group both need to refresh when the event moves between groups
      const notified = [targetUserId];
      for (const g of new Set([String(previousGroup || ''), String(effectiveGroup || '')])) {
        if (!g) continue;
        await broadcastToGroup(g, (uid) => {
          notified.push(uid);
          emitScheduleUpdated(uid, updatedSchedule);
        }, notified);
      }

      if (targetUserId !== req.user._id.toString()) {
        await Notification.create({
          recipient: targetUserId,
          type: 'update',
          title: 'Lịch trình đã được thay đổi',
          message: `Lịch trình "${schedule.title}" của bạn đã được ${req.user.role === 'admin' ? 'quản trị viên' : 'thành viên nhóm'} cập nhật.`,
          relatedSchedule: targetId,
        });
      }
      // CAL-25: only the owner hears about someone else's change, not every user
    }

    res.json(updatedSchedule);
  } catch (error: any) {
    handleControllerError(res, error, 'Update schedule error');
  }
};

/**
 * @desc    Delete a schedule event
 * @route   DELETE /api/schedules/:id
 * @access  Private/Admin
 */
export const deleteSchedule = async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const rawMode = req.query.deleteMode;
  const deleteMode = rawMode === undefined ? 'all' : String(rawMode);

  try {
    let targetId = id;
    let instanceTimestamp = 0;

    if (id.includes('_')) {
      const parts = id.split('_');
      targetId = parts[0];
      instanceTimestamp = parseInt(parts[1], 10);
      // Deleting through one occurrence must say how much to delete — never
      // default to the whole series (PWA-02, same rule as REC-07 for updates)
      if (rawMode === undefined) {
        res.status(400).json({ message: 'Cần chọn phạm vi xoá (deleteMode) cho một buổi của chuỗi lặp' });
        return;
      }
    }
    if (!['all', 'current', 'future'].includes(deleteMode)) {
      res.status(400).json({ message: 'deleteMode không hợp lệ' });
      return;
    }

    if (!isValidObjectId(targetId)) {
      res.status(400).json({ message: 'Định dạng ID lịch trình không hợp lệ' });
      return;
    }

    const schedule = await Schedule.findById(targetId);

    if (!schedule) {
      res.status(404).json({ message: 'Schedule event not found' });
      return;
    }

    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const createdById = (schedule.createdBy as any)._id
      ? (schedule.createdBy as any)._id.toString()
      : schedule.createdBy.toString();

    // Creator, admin, or an owner/editor of the event's group (GRP-02)
    if (!(await canModifySchedule(schedule, req.user))) {
      res.status(403).json({ message: 'Bạn không có quyền chỉnh sửa/xóa lịch trình này' });
      return;
    }

    let explicitInstanceDate: Date | null = null;
    if (req.query.instanceDate !== undefined && req.query.instanceDate !== null && req.query.instanceDate !== '') {
      const parsed = new Date(String(req.query.instanceDate));
      if (isNaN(parsed.getTime())) {
        res.status(400).json({ message: 'Ngày buổi lặp (instanceDate) không hợp lệ' });
        return;
      }
      explicitInstanceDate = parsed;
    }
    const targetOccurrenceDate =
      explicitInstanceDate ?? (instanceTimestamp > 0 ? new Date(instanceTimestamp) : null);

    if (deleteMode === 'current') {
      if (!targetOccurrenceDate) {
        res.status(400).json({ message: 'Cần truyền instanceDate hoặc ID buổi lặp khi xoá chế độ current' });
        return;
      }
      if (!schedule.recurrence) {
        schedule.recurrence = { type: 'none', interval: 1 };
      }
      if (!schedule.recurrence.exceptions) {
        schedule.recurrence.exceptions = [];
      }
      if (!schedule.recurrence.exceptions.some((d: Date) => new Date(d).getTime() === targetOccurrenceDate.getTime())) {
        schedule.recurrence.exceptions.push(targetOccurrenceDate);
      }
      await schedule.save();

      emitSchedulesChanged(createdById, { reason: 'occurrence-deleted' });
      await broadcastToGroup(schedule.group, (uid) => emitSchedulesChanged(uid, { reason: 'occurrence-deleted' }), [createdById]);
      res.json({ message: 'Lịch trình ảo đã được loại bỏ thành công', id });
      return;
    }

    if (deleteMode === 'future' && targetOccurrenceDate) {
      const occurrenceDate = targetOccurrenceDate;

      const dayBefore = new Date(occurrenceDate.getTime() - 1000);
      if (!schedule.recurrence) {
        schedule.recurrence = { type: 'none', interval: 1 };
      }
      schedule.recurrence.endDate = dayBefore;
      await schedule.save();

      const futureQuery = {
        parentEvent: targetId,
        startTime: { $gte: occurrenceDate },
      };
      const futureChildren = await Schedule.find(futureQuery).select('_id').lean();
      const futureChildIds = (futureChildren || []).map((c: any) => c._id);
      await queueGoogleDeletes(createdById, futureQuery);
      await Schedule.deleteMany(futureQuery);
      await cleanupDeletedScheduleRefs(futureChildIds);

      emitSchedulesChanged(createdById, { reason: 'series-truncated' });
      await broadcastToGroup(schedule.group, (uid) => emitSchedulesChanged(uid, { reason: 'series-truncated' }), [createdById]);
      res.json({ message: 'Sự kiện này và các sự kiện sau đó đã được xóa thành công', id: targetId });
      return;
    }

    // Send notification if admin deletes schedule belonging to another user or system schedule
    const targetUserId = (schedule.createdBy as any)._id
      ? (schedule.createdBy as any)._id.toString()
      : schedule.createdBy.toString();

    if (req.user) {
      if (targetUserId !== req.user._id.toString()) {
        await Notification.create({
          recipient: targetUserId,
          type: 'update',
          title: 'Lịch trình đã bị xóa',
          message: `Lịch trình "${schedule.title}" của bạn đã bị ${req.user.role === 'admin' ? 'quản trị viên' : 'thành viên nhóm'} xóa.`,
        });
      }
      // CAL-25: no broadcast to every user when an admin deletes their own event
    }

    // Deleted locally → deleted on Google at the next sync (INT-04)
    const childExceptions = await Schedule.find({ parentEvent: targetId }).select('_id').lean();
    const deletedIds: unknown[] = [targetId, ...(childExceptions || []).map((c: any) => c._id)];
    await queueGoogleDeletes(targetUserId, { $or: [{ _id: targetId }, { parentEvent: targetId }] });
    await Schedule.findByIdAndDelete(targetId);
    await Schedule.deleteMany({ parentEvent: targetId });
    await cleanupDeletedScheduleRefs(deletedIds);

    if (req.user) {
      emitScheduleDeleted(targetUserId, targetId);
      await broadcastToGroup(schedule.group, (uid) => emitScheduleDeleted(uid, targetId), [targetUserId]);
    }

    res.json({ message: 'Toàn bộ chuỗi lịch trình lặp đã được xóa thành công', id: targetId });
  } catch (error: any) {
    handleControllerError(res, error, 'Delete schedule error');
  }
};

/**
 * @desc    One schedule (e.g. opened from a notification) (CAL-10)
 * @route   GET /api/schedules/:id
 * @access  Private — creator, admin or a member of the event's group
 */
export const getScheduleById = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }
    const targetId = req.params.id.split('_')[0];
    const schedule = await Schedule.findById(targetId).populate('createdBy', 'username email role');
    // Same 404 for "missing" and "not yours": don't reveal that an id exists
    if (!schedule || (!(schedule as any).isPublic && !(await canViewSchedule(schedule as any, req.user)))) {
      res.status(404).json({ message: 'Schedule event not found' });
      return;
    }
    res.json(schedule);
  } catch (error: any) {
    handleControllerError(res, error, 'Get schedule error');
  }
};

/**
 * @desc    Search and filter schedules
 * @route   GET /api/schedules/search
 * @access  Private (Registered users)
 */
export const searchSchedules = async (req: AuthRequest, res: Response): Promise<void> => {
  const { keyword, categories, priority, startTime, endTime, creator, status, tags } = req.query;

  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const rangeResult = resolveScheduleRange(startTime, endTime);
    if ('error' in rangeResult) {
      res.status(400).json({ message: rangeResult.error });
      return;
    }
    const { rangeStart, rangeEnd } = rangeResult;

    const dateQuery = {
      $or: [
        {
          'recurrence.type': { $exists: true, $ne: 'none' },
          startTime: { $lt: rangeEnd },
          $or: [
            { 'recurrence.endDate': { $exists: false } },
            { 'recurrence.endDate': null },
            { 'recurrence.endDate': { $gte: rangeStart } }
          ]
        },
        {
          $or: [
            { 'recurrence.type': { $exists: false } },
            { 'recurrence.type': 'none' }
          ],
          startTime: { $lt: rangeEnd },
          endTime: { $gt: rangeStart }
        }
      ]
    };

    const baseConditions: any[] = [dateQuery];

    if (req.user.role !== 'admin') {
      baseConditions.push({
        $or: [
          { createdBy: req.user._id },
          { isPublic: true }
        ]
      });
    } else if (creator) {
      baseConditions.push({ createdBy: creator });
    }

    if (keyword) {
      const sanitizedKeyword = escapeRegex(keyword as string);
      baseConditions.push({
        $or: [
          { title: { $regex: sanitizedKeyword, $options: 'i' } },
          { description: { $regex: sanitizedKeyword, $options: 'i' } },
        ]
      });
    }

    const filterQuery: any = {};
    if (categories) {
      const categoryList = Array.isArray(categories)
        ? categories
        : (categories as string).split(',').map((c) => c.trim()).filter(Boolean);
      if (categoryList.length > 0) {
        filterQuery.category = { $in: categoryList };
      }
    }

    if (priority) {
      const priorityList = Array.isArray(priority)
        ? priority
        : (priority as string).split(',').map((p) => p.trim()).filter(Boolean);
      if (priorityList.length > 0) {
        filterQuery.priority = { $in: priorityList };
      }
    }

    if (status) {
      const statusList = Array.isArray(status)
        ? status
        : (status as string).split(',').map((s) => s.trim()).filter(Boolean);
      if (statusList.length > 0) {
        filterQuery.status = { $in: statusList };
      }
    }

    if (tags) {
      // Accept "#tag" or "tag" — stored tags have no '#' (TAG-01)
      const tagList = normalizeTags(Array.isArray(tags) ? tags : String(tags).split(','));
      if (tagList.length > 0) {
        filterQuery.tags = { $all: tagList };
      }
    }

    if (Object.keys(filterQuery).length > 0) {
      baseConditions.push(filterQuery);
    }

    const finalQuery = { $and: baseConditions };

    const schedules = await Schedule.find(finalQuery)
      .sort({ startTime: 1 })
      .limit(MAX_RAW_SCHEDULE_DOCS)
      .populate('createdBy', 'username email role');
    const expanded = expandRecurringEvents(schedules, rangeStart, rangeEnd);
    sendScheduleResult(res, expanded, req.query);
  } catch (error: any) {
    handleControllerError(res, error, 'Search schedules error');
  }
};

/**
 * @desc    Export user schedules as iCalendar (.ics)
 * @route   GET /api/schedules/export/ics
 * @access  Private
 */
export const exportIcs = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    // Optional range (INT-08): singles inside it, series that are still running in it
    const query: any = { createdBy: req.user._id };
    if (req.query.start && req.query.end) {
      const rangeStart = new Date(String(req.query.start));
      const rangeEnd = new Date(String(req.query.end));
      query.$or = [
        {
          'recurrence.type': { $exists: true, $ne: 'none' },
          startTime: { $lt: rangeEnd },
          $or: [{ 'recurrence.endDate': { $exists: false } }, { 'recurrence.endDate': null }, { 'recurrence.endDate': { $gte: rangeStart } }],
        },
        {
          $or: [{ 'recurrence.type': { $exists: false } }, { 'recurrence.type': 'none' }],
          startTime: { $lt: rangeEnd },
          endTime: { $gt: rangeStart },
        },
      ];
    }
    const schedules = await Schedule.find(query).lean();
    // Recurring series keep their RRULE/EXDATE (INT-03)
    const ics = buildIcsCalendar(schedules, { name: 'Lịch trình cá nhân - Timetable Management' });

    res.writeHead(200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="timetable.ics"',
    });

    res.end(ics);
  } catch (error: any) {
    handleControllerError(res, error, 'Export ICS error');
  }
};

/**
 * @desc    Public calendar feed — returns ICS for a user's feed token
 * @route   GET /api/schedules/feed/:token
 * @access  Public (no auth)
 */
export const getCalendarFeed = async (req: any, res: any): Promise<void> => {
  try {
    const { token } = req.params;
    if (!token) {
      res.status(400).json({ message: 'Token is required' });
      return;
    }

    const user = await User.findOne({ calendarFeedToken: token }).select('_id username');
    if (!user) {
      res.status(404).json({ message: 'Invalid or expired feed token' });
      return;
    }

    const schedules = await Schedule.find({ createdBy: user._id }).lean();
    const ics = buildIcsCalendar(schedules, {
      name: `${user.username} — Timetable`,
      prodId: { company: 'ManageTimetable', product: 'CalendarFeed' },
      ttl: 3600, // clients should refresh every hour
    });

    res.writeHead(200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="feed.ics"',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    res.end(ics);
  } catch (error: any) {
    console.error('Calendar feed error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

