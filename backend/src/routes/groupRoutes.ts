import { Router } from 'express';
import {
  createGroup,
  getMyGroups,
  updateGroup,
  deleteGroup,
  addMember,
  changeMemberRole,
  removeMember,
  getGroupSchedules,
  getMyInvitations,
  respondToInvitation,
  cancelInvitation,
} from '../controllers/groupController';
import { validate } from '../middlewares/validateMiddleware';
import { createGroupSchema, updateGroupSchema, inviteMemberSchema, changeMemberRoleSchema, idParams, idAndUserParams, scheduleRangeQuery } from '../validations';
import { protect } from '../middlewares/authMiddleware';

const router = Router();

router.get('/', protect, getMyGroups);
// Must come before '/:id' routes
router.get('/invitations', protect, getMyInvitations);
router.post('/:id/invitations/accept', protect, validate({ params: idParams }), respondToInvitation(true));
router.post('/:id/invitations/decline', protect, validate({ params: idParams }), respondToInvitation(false));
router.delete('/:id/invitations/:userId', protect, validate({ params: idAndUserParams }), cancelInvitation);
router.post('/', protect, validate(createGroupSchema), createGroup);
router.put('/:id', protect, validate({ params: idParams, body: updateGroupSchema }), updateGroup);
router.delete('/:id', protect, validate({ params: idParams }), deleteGroup);

router.post('/:id/members', protect, validate({ params: idParams, body: inviteMemberSchema }), addMember);
router.patch('/:id/members/:userId', protect, validate({ params: idAndUserParams, body: changeMemberRoleSchema }), changeMemberRole);
router.delete('/:id/members/:userId', protect, validate({ params: idAndUserParams }), removeMember);

router.get('/:id/schedules', protect, validate({ params: idParams, query: scheduleRangeQuery }), getGroupSchedules);

export default router;
