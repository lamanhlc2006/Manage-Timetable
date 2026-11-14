import { Router } from 'express';
import { getUsers, updateUserRole, toggleUserStatus, resetUserPassword } from '../controllers/userController';
import { protect, isAdmin } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import { listUsersQuery, userRoleSchema, userStatusSchema, idParams } from '../validations';

const router = Router();

// All user management routes require both login and administrator rights
router.get('/', protect, isAdmin, validate({ query: listUsersQuery }), getUsers);
router.put('/:id/role', protect, isAdmin, validate({ params: idParams, body: userRoleSchema }), updateUserRole);
router.put('/:id/status', protect, isAdmin, validate({ params: idParams, body: userStatusSchema }), toggleUserStatus);
router.post('/:id/reset-password', protect, isAdmin, validate({ params: idParams }), resetUserPassword);

export default router;
