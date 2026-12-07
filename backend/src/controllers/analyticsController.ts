import { Response } from 'express';
import { Schedule } from '../models/Schedule';
import { AuthRequest } from '../middlewares/authMiddleware';
import { handleControllerError } from '../utils/errorHandler';
import { expandRecurringEvents } from '../config/recurrenceHelper';
import { computeAdvancedAnalytics } from '../utils/analytics';
import { getUserTimezone } from '../utils/timezone';

/**
 * @desc    Advanced analytics: time distribution by category, completion rate, weekly trend, heatmap
 * @route   GET /api/analytics/advanced
 * @access  Private
 */
export const getAdvancedAnalytics = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }

    const { weeks = '8' } = req.query;
    const numWeeks = Math.min(Math.max(Number(weeks) || 8, 4), 24);
    const now = new Date();
    const startDate = new Date(now);
    startDate.setDate(startDate.getDate() - numWeeks * 7);

    const userId = req.user._id;
    // The window used to be open-ended into the future; expanding endless recurring series
    // needs an end, so it now stops one week ahead (upcoming week still counts)
    const rangeEnd = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

    // Recurring series may have started before the window, so fetch them regardless of
    // startTime and expand them into the occurrences inside the window (ANL-01)
    const schedules = await Schedule.find({
      createdBy: userId,
      $or: [
        { startTime: { $gte: startDate, $lt: rangeEnd } },
        { 'recurrence.type': { $exists: true, $ne: 'none' }, startTime: { $lt: rangeEnd } },
      ],
    })
      .select('startTime endTime category status recurrence isAllDay')
      .lean();

    // Weeks, weekdays and hours are those of the user's own timezone (ANL-02)
    const timeZone = getUserTimezone(req.user);
    const occurrences = expandRecurringEvents(schedules as any, startDate, rangeEnd, timeZone)
      .filter((o: any) => new Date(o.startTime) >= startDate);
    const { categoryDistribution, completionTrend, heatmapData } = computeAdvancedAnalytics(occurrences, timeZone);

    res.json({
      categoryDistribution,
      completionTrend,
      heatmapData,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Advanced analytics error');
  }
};
