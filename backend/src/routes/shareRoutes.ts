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

const router = Router();

// Public: access shared calendar
router.get('/:token', getSharedCalendar);
router.post('/:token/access', shareAccessLimiter, accessSharedCalendar);

// Private: manage share links
router.post('/create', protect, createShareLink);
router.get('/my-links/list', protect, getMyShareLinks);
router.patch('/:id', protect, updateShareLink);
router.delete('/:id', protect, deleteShareLink);

export default router;
