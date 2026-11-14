import { Router } from 'express';
import {
  getSchedules,
  getUpcomingSchedules,
  importIcsSchedules,
  createSchedule,
  updateSchedule,
  deleteSchedule,
  searchSchedules,
  exportIcs,
  getCalendarFeed,
  getScheduleById,
} from '../controllers/scheduleController';
import { protect, isAdmin } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import { createScheduleSchema, updateScheduleSchema } from '../validations/scheduleValidation';
import { scheduleRangeQuery, scheduleSearchQuery, scheduleDeleteQuery, scheduleIdParams, importIcsSchema, shareRangeQuery } from '../validations';

const router = Router();

// Public: Calendar feed (no auth, token-based)
router.get('/feed/:token', getCalendarFeed);

// Retrieve all schedule events (Available to any authenticated user)
router.get('/', protect, validate({ query: scheduleRangeQuery }), getSchedules);

// Retrieve upcoming schedules in the next 24 hours
router.get('/upcoming', protect, getUpcomingSchedules);

// Bulk import schedule events from parsed .ics file
router.post('/import-ics', protect, validate(importIcsSchema), importIcsSchedules);

// Export schedules to .ics file
router.get('/export/ics', protect, validate({ query: shareRangeQuery }), exportIcs);

// Search and filter schedule events
router.get('/search', protect, validate({ query: scheduleSearchQuery }), searchSchedules);

// CRUD modifications (Owner or Admin — authorization checked in controller)
// After the fixed paths above so '/upcoming', '/search'… are not taken for an id
router.get('/:id', protect, validate({ params: scheduleIdParams }), getScheduleById);
router.post('/', protect, validate(createScheduleSchema), createSchedule);
router.put('/:id', protect, validate({ params: scheduleIdParams, body: updateScheduleSchema }), updateSchedule);
router.patch('/:id', protect, validate({ params: scheduleIdParams, body: updateScheduleSchema }), updateSchedule);
router.delete('/:id', protect, validate({ params: scheduleIdParams, query: scheduleDeleteQuery }), deleteSchedule);

export default router;
