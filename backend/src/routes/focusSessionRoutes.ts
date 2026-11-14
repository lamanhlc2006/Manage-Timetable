import { Router } from 'express';
import {
  createFocusSession,
  getFocusSessions,
  getFocusStats,
} from '../controllers/focusSessionController';
import { protect } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import { createFocusSchema, focusRangeQuery } from '../validations';

const router = Router();

// All routes require authentication
router.use(protect);

router.post('/', validate(createFocusSchema), createFocusSession);
router.get('/', validate({ query: focusRangeQuery }), getFocusSessions);
router.get('/stats', validate({ query: focusRangeQuery }), getFocusStats);

export default router;
