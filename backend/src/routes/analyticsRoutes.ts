import { Router } from 'express';
import { getAdvancedAnalytics } from '../controllers/analyticsController';
import { protect } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import { analyticsQuery } from '../validations';

const router = Router();

router.get('/advanced', protect, validate({ query: analyticsQuery }), getAdvancedAnalytics);

export default router;
