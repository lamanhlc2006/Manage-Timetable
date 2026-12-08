import { Router } from 'express';
import { triggerRemindersCron } from '../controllers/cronController';

const router = Router();

router.post('/reminders', triggerRemindersCron);

export default router;
