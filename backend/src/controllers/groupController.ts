import { Response } from 'express';
import { Group } from '../models/Group';
import { User } from '../models/User';
import { Notification } from '../models/Notification';
import { emitNotificationNew } from '../config/socket';
import { Schedule } from '../models/Schedule';
import { AuthRequest } from '../middlewares/authMiddleware';
import { handleControllerError, isValidObjectId } from '../utils/errorHandler';
import { getGroupRole } from '../utils/groupAccess';
import { expandRecurringEvents } from '../config/recurrenceHelper';

// POST /api/groups — Create group
export const createGroup = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const { name, description, color } = req.body;
    if (!name?.trim()) { res.status(400).json({ message: 'Tên nhóm không được để trống' }); return; }
    const group = await Group.create({
      name: name.trim(),
      description: description?.trim(),
      color: color || '#1890ff',
      owner: req.user._id,
      members: [],
    });
    res.status(201).json(group);
  } catch (error: any) { handleControllerError(res, error, 'Create group error'); }
};

// GET /api/groups — List my groups (owned + member of)
export const getMyGroups = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const groups = await Group.find({
      $or: [{ owner: req.user._id }, { 'members.user': req.user._id }],
    })
      .populate('owner', 'username email')
      .populate('members.user', 'username email')
      .populate('invitations.user', 'username')
      .sort({ updatedAt: -1 });
    res.json(groups);
  } catch (error: any) { handleControllerError(res, error, 'Get groups error'); }
};

// PUT /api/groups/:id — Update group (owner only)
export const updateGroup = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const group = await Group.findOne({ _id: req.params.id, owner: req.user._id });
    if (!group) { res.status(404).json({ message: 'Nhóm không tồn tại hoặc bạn không có quyền' }); return; }
    const { name, description, color } = req.body;
    if (name) group.name = name.trim();
    if (description !== undefined) group.description = description?.trim();
    if (color) group.color = color;
    await group.save();
    res.json(group);
  } catch (error: any) { handleControllerError(res, error, 'Update group error'); }
};

// DELETE /api/groups/:id — Delete group (owner only, also unlinks schedules)
export const deleteGroup = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const group = await Group.findOneAndDelete({ _id: req.params.id, owner: req.user._id });
    if (!group) { res.status(404).json({ message: 'Nhóm không tồn tại hoặc bạn không có quyền' }); return; }
    // Unlink schedules from this group
    await Schedule.updateMany({ group: group._id }, { $unset: { group: 1 } });
    res.json({ message: 'Đã xoá nhóm' });
  } catch (error: any) { handleControllerError(res, error, 'Delete group error'); }
};

const populateGroup = (id: unknown) =>
  Group.findById(id)
    .populate('owner', 'username email')
    .populate('members.user', 'username email')
    .populate('invitations.user', 'username');

// POST /api/groups/:id/members — Invite a user (owner only). They join only after accepting (GRP-04)
export const addMember = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const group = await Group.findOne({ _id: req.params.id, owner: req.user._id });
    if (!group) { res.status(404).json({ message: 'Nhóm không tồn tại hoặc bạn không có quyền' }); return; }
    const { username, role } = req.body as { username: string; role?: 'viewer' | 'editor' };
    const targetUser = await User.findOne({ username: username.trim(), isActive: { $ne: false } }).select('_id username');
    if (!targetUser) { res.status(404).json({ message: 'Không tìm thấy người dùng' }); return; }
    const targetId = targetUser._id.toString();
    if (targetId === req.user._id.toString()) { res.status(400).json({ message: 'Không thể mời chính mình' }); return; }
    if (group.members.some((m: any) => m.user.toString() === targetId)) {
      res.status(409).json({ message: 'Người dùng đã là thành viên' }); return;
    }
    if ((group.invitations || []).some((i: any) => i.user.toString() === targetId)) {
      res.status(409).json({ message: 'Đã gửi lời mời cho người dùng này' }); return;
    }

    group.invitations.push({ user: targetUser._id as any, role: role || 'viewer', invitedBy: req.user._id as any, createdAt: new Date() });
    await group.save();

    const notif = await Notification.create({
      recipient: targetUser._id,
      type: 'system',
      title: 'Lời mời tham gia nhóm',
      message: `${req.user.username} mời bạn tham gia nhóm "${group.name}". Mở trang Nhóm để chấp nhận hoặc từ chối.`,
    });
    emitNotificationNew(targetId, notif);

    res.status(201).json(await populateGroup(group._id));
  } catch (error: any) { handleControllerError(res, error, 'Invite member error'); }
};

// GET /api/groups/invitations — Pending invitations for the current user (GRP-04)
export const getMyInvitations = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const me = req.user._id.toString();
    const groups = await Group.find({ 'invitations.user': req.user._id })
      .select('name description color owner invitations')
      .populate('owner', 'username');
    res.json(groups.map((g: any) => {
      const inv = g.invitations.find((i: any) => i.user.toString() === me);
      return {
        groupId: g._id,
        name: g.name,
        description: g.description,
        color: g.color,
        owner: g.owner ? { _id: g.owner._id, username: g.owner.username } : null,
        role: inv?.role || 'viewer',
        invitedAt: inv?.createdAt,
      };
    }));
  } catch (error: any) { handleControllerError(res, error, 'Get invitations error'); }
};

// POST /api/groups/:id/invitations/accept | decline — Answer an invitation (invitee only)
export const respondToInvitation = (accept: boolean) => async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const me = req.user._id.toString();
    const group = await Group.findOne({ _id: req.params.id, 'invitations.user': req.user._id });
    if (!group) { res.status(404).json({ message: 'Lời mời không tồn tại' }); return; }
    const inv: any = group.invitations.find((i: any) => i.user.toString() === me);
    group.invitations = group.invitations.filter((i: any) => i.user.toString() !== me) as any;
    if (accept && !group.members.some((m: any) => m.user.toString() === me)) {
      group.members.push({ user: req.user._id as any, role: inv?.role || 'viewer', joinedAt: new Date() });
    }
    await group.save();
    res.json(accept ? await populateGroup(group._id) : { message: 'Đã từ chối lời mời' });
  } catch (error: any) { handleControllerError(res, error, 'Respond invitation error'); }
};

// DELETE /api/groups/:id/invitations/:userId — Owner cancels a pending invitation
export const cancelInvitation = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const group = await Group.findOne({ _id: req.params.id, owner: req.user._id });
    if (!group) { res.status(404).json({ message: 'Nhóm không tồn tại hoặc bạn không có quyền' }); return; }
    group.invitations = (group.invitations || []).filter((i: any) => i.user.toString() !== req.params.userId) as any;
    await group.save();
    res.json(await populateGroup(group._id));
  } catch (error: any) { handleControllerError(res, error, 'Cancel invitation error'); }
};

// PATCH /api/groups/:id/members/:userId — Change member role (owner only)
export const changeMemberRole = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const group = await Group.findOne({ _id: req.params.id, owner: req.user._id });
    if (!group) { res.status(404).json({ message: 'Nhóm không tồn tại hoặc bạn không có quyền' }); return; }
    const member = group.members.find((m: any) => m.user.toString() === req.params.userId);
    if (!member) { res.status(404).json({ message: 'Thành viên không tồn tại' }); return; }
    const { role } = req.body; // validated by changeMemberRoleSchema (GRP-06)
    member.role = role;
    await group.save();
    res.json(await populateGroup(group._id));
  } catch (error: any) { handleControllerError(res, error, 'Change role error'); }
};

// DELETE /api/groups/:id/members/:userId — Remove member (owner only) or leave group (self)
export const removeMember = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const group = await Group.findById(req.params.id);
    if (!group) { res.status(404).json({ message: 'Nhóm không tồn tại' }); return; }
    const isOwner = group.owner.toString() === req.user._id.toString();
    const isSelf = req.params.userId === req.user._id.toString();
    if (!isOwner && !isSelf) { res.status(403).json({ message: 'Bạn không có quyền' }); return; }
    group.members = group.members.filter((m: any) => m.user.toString() !== req.params.userId) as any;
    await group.save();
    res.json(await populateGroup(group._id));
  } catch (error: any) { handleControllerError(res, error, 'Remove member error'); }
};

// GET /api/groups/:id/schedules — Get schedules for a group
export const getGroupSchedules = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) { res.status(401).json({ message: 'Unauthorized' }); return; }
    const group = await Group.findById(req.params.id);
    if (!group) { res.status(404).json({ message: 'Nhóm không tồn tại' }); return; }
    if (!getGroupRole(group, req.user._id) && req.user.role !== 'admin') {
      res.status(403).json({ message: 'Bạn không phải thành viên nhóm này' });
      return;
    }

    // Same default window as GET /schedules; recurring events expanded into occurrences (GRP-03)
    const parseDate = (v: unknown) => (v ? new Date(String(v)) : null);
    const from = parseDate(req.query.startTime);
    const to = parseDate(req.query.endTime);
    const rangeStart = from && !isNaN(from.getTime()) ? from : new Date(Date.now() - 90 * 24 * 3600 * 1000);
    const rangeEnd = to && !isNaN(to.getTime()) ? to : new Date(Date.now() + 180 * 24 * 3600 * 1000);

    const schedules = await Schedule.find({
      group: group._id,
      $or: [
        { 'recurrence.type': { $exists: true, $ne: 'none' } },
        { startTime: { $lt: rangeEnd }, endTime: { $gt: rangeStart } },
      ],
    })
      // Members only need to know who created it, not their email
      .populate('createdBy', 'username')
      .lean();

    res.json(expandRecurringEvents(schedules as any, rangeStart, rangeEnd));
  } catch (error: any) { handleControllerError(res, error, 'Get group schedules error'); }
};
