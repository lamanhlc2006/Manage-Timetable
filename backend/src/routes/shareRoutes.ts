import { Router } from 'express';
import {
  createShareLink,
  getMyShareLinks,
  deleteShareLink,
  getSharedCalendar,
  accessSharedCalendar,
  updateShareLink,
} from '../controllers/shareController';
import { protect } from '../middlewares/authMiddleware';
import { shareAccessLimiter } from '../middlewares/rateLimiter';
import { validate } from '../middlewares/validateMiddleware';
import { createShareSchema, updateShareSchema, idParams, shareTokenParams, shareRangeQuery } from '../validations';

const router = Router();

// Public: access shared calendar
router.get('/:token', validate({ params: shareTokenParams, query: shareRangeQuery }), getSharedCalendar);
router.post('/:token/access', shareAccessLimiter, validate({ params: shareTokenParams, query: shareRangeQuery }), accessSharedCalendar);

// Private: manage share links
router.post('/create', protect, validate(createShareSchema), createShareLink);
router.get('/my-links/list', protect, getMyShareLinks);
router.patch('/:id', protect, validate({ params: idParams, body: updateShareSchema }), updateShareLink);
router.delete('/:id', protect, validate({ params: idParams }), deleteShareLink);

export default router;
