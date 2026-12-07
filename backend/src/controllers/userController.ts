import crypto from 'crypto';
import { Response } from 'express';
import { User } from '../models/User';
import { Notification } from '../models/Notification';
import { Schedule } from '../models/Schedule';
import { AuthRequest } from '../middlewares/authMiddleware';
import { escapeRegex } from '../utils/stringUtils';
import { handleControllerError, isValidObjectId } from '../utils/errorHandler';
import { revokeAllSessions } from '../utils/refreshTokens';
import { disconnectUserSockets } from '../config/socket';

/**
 * @desc    Get all users (paginated + search)
 * @route   GET /api/users
 * @access  Private/Admin
 */
export const getUsers = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // Clamp paging so page<=0 can't produce a negative skip and limit can't dump the table (AUTH-06)
    const page = Math.max(1, parseInt(String(req.query.page), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit), 10) || 10));
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const query: any = {};

    if (search) {
      const sanitizedSearch = escapeRegex(search);
      query.$or = [
        { username: { $regex: sanitizedSearch, $options: 'i' } },
        { email: { $regex: sanitizedSearch, $options: 'i' } },
      ];
    }

    const skip = (page - 1) * limit;
    const total = await User.countDocuments(query);
    const users = await User.find(query)
      // Never expose secrets in the admin list (AUTH-02)
      .select('-password -googleTokens -calendarFeedToken -emailVerificationToken')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const pages = Math.ceil(total / limit);

    // One grouped count for the whole page instead of a query per user (AUTH-06)
    const counts = await Schedule.aggregate([
      { $match: { createdBy: { $in: users.map((u) => u._id) } } },
      { $group: { _id: '$createdBy', count: { $sum: 1 } } },
    ]);
    const countByUser = new Map(counts.map((c: any) => [String(c._id), c.count as number]));
    const usersWithStats = users.map((u) => ({
      ...u.toObject(),
      scheduleCount: countByUser.get(String(u._id)) || 0,
    }));

    res.json({
      users: usersWithStats,
      total,
      page,
      pages,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Get users error');
  }
};

/**
 * @desc    Update user role
 * @route   PUT /api/users/:id/role
 * @access  Private/Admin
 */
export const updateUserRole = async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const { role } = req.body;

  try {
    if (!isValidObjectId(id)) {
      res.status(400).json({ message: 'Định dạng ID người dùng không hợp lệ' });
      return;
    }

    if (!['admin', 'user'].includes(role)) {
      res.status(400).json({ message: 'Invalid role value' });
      return;
    }

    // Safety check: Prevent current admin from changing their own role
    if (req.user && req.user._id.toString() === id) {
      res.status(400).json({ message: 'Không thể tự hạ quyền của chính mình!' });
      return;
    }

    const user = await User.findById(id);
    if (!user) {
      res.status(404).json({ message: 'Không tìm thấy người dùng' });
      return;
    }

    user.role = role;
    await user.save();

    res.json({
      _id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Update user role error');
  }
};

/**
 * @desc    Toggle user status (Lock/Unlock account)
 * @route   PUT /api/users/:id/status
 * @access  Private/Admin
 */
export const toggleUserStatus = async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const { isActive } = req.body;

  try {
    if (!isValidObjectId(id)) {
      res.status(400).json({ message: 'Định dạng ID người dùng không hợp lệ' });
      return;
    }

    if (typeof isActive !== 'boolean') {
      res.status(400).json({ message: 'isActive must be a boolean' });
      return;
    }

    // Safety check: Prevent current admin from locking themselves out
    if (req.user && req.user._id.toString() === id) {
      res.status(400).json({ message: 'Không thể tự khóa tài khoản của chính mình!' });
      return;
    }

    const user = await User.findById(id);
    if (!user) {
      res.status(404).json({ message: 'Không tìm thấy người dùng' });
      return;
    }

    user.isActive = isActive;
    await user.save();

    if (isActive === false) {
      await Notification.create({
        recipient: user._id,
        type: 'system',
        title: 'Tài khoản đã bị khóa',
        message: 'Tài khoản của bạn đã bị quản trị viên khóa.',
      });
    }

    res.json({
      _id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Toggle user status error');
  }
};

/**
 * @desc    Reset user password to default by Admin
 * @route   POST /api/users/:id/reset-password
 * @access  Private/Admin
 */
export const resetUserPassword = async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;

  try {
    if (!isValidObjectId(id)) {
      res.status(400).json({ message: 'Định dạng ID người dùng không hợp lệ' });
      return;
    }

    const user = await User.findById(id);
    if (!user) {
      res.status(404).json({ message: 'Không tìm thấy người dùng' });
      return;
    }

    const tempPassword = crypto.randomBytes(6).toString('base64url'); // e.g. "aB3xY9kL"
    user.password = tempPassword;
    await user.save(); // pre-save hook will hash it

    // AUTH-04: the old password's sessions end now, everywhere
    await revokeAllSessions(user._id);
    disconnectUserSockets(user._id.toString());

    // Create system notification for user
    await Notification.create({
      recipient: user._id,
      type: 'system',
      title: 'Mật khẩu đã được reset',
      message: 'Quản trị viên đã đặt lại mật khẩu của bạn. Vui lòng liên hệ quản trị viên để nhận mật khẩu mới và đổi lại sớm.',
    });

    res.json({ message: `Đặt lại mật khẩu thành công. Mật khẩu tạm thời: ${tempPassword}` });
  } catch (error: any) {
    handleControllerError(res, error, 'Reset user password error');
  }
};
