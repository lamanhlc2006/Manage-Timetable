import { Response } from 'express';
import { Template, ITemplateEvent } from '../models/Template';
import { checkScheduleConflicts } from '../config/recurrenceHelper';
import { emitSchedulesChanged } from '../config/socket';
import {
  getUserTimezone,
  zonedTimeToUtc,
  toZonedDateKey,
  getZonedParts,
  toDayIndex,
  dayOfWeekFromIndex,
} from '../utils/timezone';
import { Schedule } from '../models/Schedule';
import { AuthRequest } from '../middlewares/authMiddleware';
import { handleControllerError } from '../utils/errorHandler';

// GET /api/templates — List all templates (system + user's own)
export const getTemplates = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const templates = await Template.find({
      $or: [{ isSystem: true }, { createdBy: req.user._id }],
    }).sort({ isSystem: -1, name: 1 });
    res.json(templates);
  } catch (error: any) { handleControllerError(res, error, 'Get templates error'); }
};

// POST /api/templates — Create custom template
export const createTemplate = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const { name, description, icon, category, events } = req.body;
    // name / events (incl. end after start) are validated by createTemplateSchema (TPL-03)
    const template = await Template.create({
      name: name.trim(),
      description: description?.trim(),
      icon: icon || '📋',
      category: category || 'general',
      events,
      isSystem: false,
      createdBy: req.user._id,
    });
    res.status(201).json(template);
  } catch (error: any) { handleControllerError(res, error, 'Create template error'); }
};

// DELETE /api/templates/:id — Delete custom template (not system)
export const deleteTemplate = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const template = await Template.findOneAndDelete({
      _id: req.params.id,
      createdBy: req.user._id,
      isSystem: false,
    });
    if (!template) { res.status(404).json({ message: 'Template không tồn tại hoặc không có quyền xoá' }); return; }
    res.json({ message: 'Đã xoá template' });
  } catch (error: any) { handleControllerError(res, error, 'Delete template error'); }
};

/**
 * Instants of every template event when the template starts on `startDay` (YYYY-MM-DD)
 * in `timeZone` (TPL-02). Pure, so it can be tested without a database.
 */
export const buildTemplateOccurrences = (
  events: ITemplateEvent[],
  startDay: string,
  timeZone: string
): { event: ITemplateEvent; start: Date; end: Date }[] => {
  const [year, month, day] = startDay.split('-').map(Number);
  return events.map((ev) => {
    const offset = ev.dayOffset || 0;
    const at = (hour: number, minute: number) =>
      zonedTimeToUtc({ year, month, day: day + offset, hour, minute: minute || 0, second: 0, millisecond: 0 }, timeZone);
    return { event: ev, start: at(ev.startHour, ev.startMinute), end: at(ev.endHour, ev.endMinute) };
  });
};

/** Calendar day the user picked: "YYYY-MM-DD" as is, or an ISO instant read in their timezone. */
const resolveStartDay = (startDate: string, timeZone: string): string =>
  /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : toZonedDateKey(new Date(startDate), timeZone);

/** End of the chosen repeatUntil calendar day in `timeZone` (inclusive for occurrences on that date). */
export const resolveRepeatEndDate = (repeatUntil: string, timeZone: string): Date => {
  const untilDay = resolveStartDay(repeatUntil, timeZone);
  const [year, month, day] = untilDay.split('-').map(Number);
  return zonedTimeToUtc({ year, month, day, hour: 23, minute: 59, second: 59, millisecond: 999 }, timeZone);
};

// POST /api/templates/:id/apply — Apply template (batch create schedules)
export const applyTemplate = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    // TPL-01: only system templates or the user's own — not someone else's private one
    const template = await Template.findOne({
      _id: req.params.id,
      $or: [{ isSystem: true }, { createdBy: req.user._id }],
    });
    if (!template) { res.status(404).json({ message: 'Template không tồn tại' }); return; }

    const { startDate, force, repeatWeekly, repeatUntil } = req.body as {
      startDate: string;
      timezone?: string;
      force?: boolean;
      repeatWeekly?: boolean;
      repeatUntil?: string;
    };
    // TPL-02: computed on the user's wall clock, not the server's timezone
    const timeZone = req.body.timezone || getUserTimezone(req.user);
    const startDay = resolveStartDay(startDate, timeZone);
    const occurrences = buildTemplateOccurrences(template.events, startDay, timeZone);
    const userId = req.user._id.toString();

    let repeatEndDate: Date | undefined;
    if (repeatWeekly) {
      // Each event becomes its own weekly series, so an event on day 7+ would repeat on top of
      // the day-0..6 series of the same weekday from the second week on.
      if (template.events.some((ev) => (ev.dayOffset ?? 0) >= 7)) {
        res.status(400).json({ message: 'Chỉ lặp hằng tuần được với mẫu dài tối đa 7 ngày' });
        return;
      }
      if (!repeatUntil) {
        res.status(400).json({ message: 'Vui lòng chọn ngày kết thúc lặp' });
        return;
      }
      const untilDay = resolveStartDay(repeatUntil, timeZone);
      if (untilDay < startDay) {
        res.status(400).json({ message: 'Ngày kết thúc lặp phải từ ngày bắt đầu trở đi' });
        return;
      }
      repeatEndDate = resolveRepeatEndDate(repeatUntil, timeZone);
    }

    const planned = (repeatEndDate
      ? occurrences.filter((occ) => occ.start.getTime() <= repeatEndDate!.getTime())
      : occurrences
    ).map((occ) => {
      if (!repeatEndDate) return { ...occ, recurrence: undefined };
      const weekday = dayOfWeekFromIndex(toDayIndex(getZonedParts(occ.start, timeZone)));
      return {
        ...occ,
        recurrence: {
          type: 'weekly' as const,
          interval: 1,
          daysOfWeek: [weekday],
          endDate: repeatEndDate,
        },
      };
    });

    if (planned.length === 0) {
      res.status(400).json({ message: 'Template không có sự kiện nào trong khoảng thời gian đã chọn' });
      return;
    }

    // TPL-03: report overlaps instead of silently double-booking (unless forced)
    if (!force) {
      const buffer = req.user.bufferMinutes || 0;
      const conflicts: { title: string; startTime: string; endTime: string; conflictsWith: string[] }[] = [];
      for (const occ of planned) {
        const overlapping = await checkScheduleConflicts(
          userId,
          occ.start,
          occ.end,
          undefined,
          occ.recurrence,
          buffer
        );
        if (overlapping.length > 0) {
          conflicts.push({
            title: occ.event.title,
            startTime: occ.start.toISOString(),
            endTime: occ.end.toISOString(),
            conflictsWith: overlapping.map((o: any) => o.title),
          });
        }
      }
      if (conflicts.length > 0) {
        res.status(409).json({
          message: `${conflicts.length} sự kiện trong template bị trùng lịch hiện có`,
          conflicts,
        });
        return;
      }
    }

    const schedules = planned.map(({ event: ev, start, end, recurrence }) => ({
      title: ev.title,
      description: ev.description || '',
      startTime: start,
      endTime: end,
      color: ev.color || '#1890ff',
      category: ev.category || template.category || 'Học tập',
      createdBy: req.user!._id,
      status: 'pending',
      priority: 'medium',
      ...(recurrence ? { recurrence } : {}),
    }));

    const created = await Schedule.insertMany(schedules);
    emitSchedulesChanged(userId, { reason: 'template', count: created.length });
    res.status(201).json({ message: `Đã tạo ${created.length} sự kiện từ template`, count: created.length });
  } catch (error: any) { handleControllerError(res, error, 'Apply template error'); }
};
