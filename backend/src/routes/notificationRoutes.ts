import { Router } from 'express';
import {
  getNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  getVapidPublicKey,
  subscribeWebPush,
  unsubscribeWebPush,
} from '../controllers/notificationController';
import { protect } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import { notificationListQuery, pushSubscribeSchema, pushUnsubscribeSchema, idParams } from '../validations';

const router = Router();

router.get('/vapid-public-key', getVapidPublicKey);
router.post('/subscribe', protect, validate(pushSubscribeSchema), subscribeWebPush);
router.post('/unsubscribe', protect, validate(pushUnsubscribeSchema), unsubscribeWebPush);

router.get('/', protect, validate({ query: notificationListQuery }), getNotifications);
router.patch('/read-all', protect, markAllAsRead);
router.patch('/:id/read', protect, validate({ params: idParams }), markAsRead);
router.delete('/:id', protect, validate({ params: idParams }), deleteNotification);

export default router;
