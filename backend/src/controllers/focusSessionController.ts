import { Request, Response } from 'express';
import FocusSession from '../models/FocusSession';
import { handleControllerError, isValidObjectId } from '../utils/errorHandler';
import { AuthRequest } from '../middlewares/authMiddleware';
import { Schedule } from '../models/Schedule';
import { canViewSchedule } from '../utils/groupAccess';
import { getUserTimezone, toZonedDateKey } from '../utils/timezone';

const SESSION_TYPES = ['focus', 'shortBreak', 'longBreak'];

// @desc    Log a completed focus session
// @route   POST /api/focus-sessions
// @access  Private
export const createFocusSession = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;
    if (!userId) {
      res.status(401).json({ message: 'Không tìm thấy thông tin người dùng' });
      return;
    }

    const { title, category, sessionType = 'focus' } = req.body;
    // Occurrences of a recurring event come as "<seriesId>_<timestamp>": link the series
    const scheduleId = req.body.scheduleId ? String(req.body.scheduleId).split('_')[0] : undefined;

    if (scheduleId && !isValidObjectId(scheduleId)) {
      res.status(400).json({ message: 'Định dạng ID lịch trình không hợp lệ' });
      return;
    }

    // POM-04: reject non-numbers / unknown types with 400 instead of a 500
    const durationMinutes = Number(req.body.durationMinutes);
    if (!Number.isFinite(durationMinutes) || durationMinutes <= 0 || durationMinutes > 24 * 60) {
      res.status(400).json({ message: 'Thời gian tập trung không hợp lệ' });
      return;
    }
    if (typeof sessionType !== 'string' || !SESSION_TYPES.includes(sessionType)) {
      res.status(400).json({ message: 'Loại phiên không hợp lệ' });
      return;
    }

    // POM-03: only link events the user can see — the populated history would
    // otherwise reveal another user's event title/category
    if (scheduleId) {
      const schedule = await Schedule.findById(scheduleId).select('createdBy group').lean();
      if (!schedule || !(await canViewSchedule(schedule as any, req.user!))) {
        res.status(404).json({ message: 'Không tìm thấy lịch trình' });
        return;
      }
    }

    const newSession = await FocusSession.create({
      userId,
      scheduleId: scheduleId || undefined,
      title: (typeof title === 'string' && title.trim()) || (sessionType === 'focus' ? 'Focus Session' : 'Nghỉ giải lao'),
      category: (typeof category === 'string' && category) || 'Khác',
      durationMinutes,
      sessionType,
      completedAt: new Date(),
    });

    res.status(201).json({
      message: 'Đã lưu phiên tập trung thành công',
      data: newSession,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Error logging focus session');
  }
};

// @desc    Get focus session history with optional date filtering
// @route   GET /api/focus-sessions
// @access  Private
export const getFocusSessions = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;
    if (!userId) {
      res.status(401).json({ message: 'Không tìm thấy thông tin người dùng' });
      return;
    }

    const { startTime, endTime, sessionType } = req.query;
    const filter: any = { userId };

    if (sessionType) {
      // Plain string only — `sessionType[$ne]=` would otherwise inject an operator
      filter.sessionType = String(sessionType);
    }

    if (startTime || endTime) {
      filter.completedAt = {};
      if (startTime) filter.completedAt.$gte = new Date(startTime as string);
      if (endTime) filter.completedAt.$lte = new Date(endTime as string);
    }

    const sessions = await FocusSession.find(filter)
      .sort({ completedAt: -1 })
      .populate('scheduleId', 'title category color')
      .limit(100);

    res.status(200).json(sessions);
  } catch (error: any) {
    handleControllerError(res, error, 'Error fetching focus sessions');
  }
};

// @desc    Get focus statistics summary (Total minutes, sessions count, distribution)
// @route   GET /api/focus-sessions/stats
// @access  Private
export const getFocusStats = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;
    if (!userId) {
      res.status(401).json({ message: 'Không tìm thấy thông tin người dùng' });
      return;
    }

    const { startTime, endTime } = req.query;
    const dateFilter: any = {};
    if (startTime) dateFilter.$gte = new Date(startTime as string);
    if (endTime) dateFilter.$lte = new Date(endTime as string);

    const filter: any = { userId, sessionType: 'focus' };
    if (Object.keys(dateFilter).length > 0) {
      filter.completedAt = dateFilter;
    }

    const sessions = await FocusSession.find(filter);
    // Days are the user's calendar days, not UTC days (ANL-02)
    const timeZone = getUserTimezone(req.user);

    let totalFocusMinutes = 0;
    const categoryMap: { [cat: string]: number } = {};
    const dayMap: { [day: string]: number } = {};

    sessions.forEach((s) => {
      totalFocusMinutes += s.durationMinutes;
      const cat = s.category || 'Khác';
      categoryMap[cat] = (categoryMap[cat] || 0) + s.durationMinutes;

      const dateStr = toZonedDateKey(new Date(s.completedAt), timeZone);
      dayMap[dateStr] = (dayMap[dateStr] || 0) + s.durationMinutes;
    });

    const categoryBreakdown = Object.entries(categoryMap).map(([category, minutes]) => ({
      category,
      minutes,
      hours: Number((minutes / 60).toFixed(1)),
    }));

    const dailyBreakdown = Object.entries(dayMap).map(([date, minutes]) => ({
      date,
      minutes,
      hours: Number((minutes / 60).toFixed(1)),
    }));

    res.status(200).json({
      totalSessions: sessions.length,
      totalFocusMinutes,
      totalFocusHours: Number((totalFocusMinutes / 60).toFixed(1)),
      categoryBreakdown,
      dailyBreakdown,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Error computing focus stats');
  }
};
