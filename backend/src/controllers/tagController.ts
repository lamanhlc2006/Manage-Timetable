import { Response } from 'express';
import { Schedule } from '../models/Schedule';
import { Tag } from '../models/Tag';
import { AuthRequest } from '../middlewares/authMiddleware';
import { handleControllerError, isValidObjectId } from '../utils/errorHandler';
import { normalizeTag } from '../utils/stringUtils';

/**
 * @desc    Get all tags for the current user
 * @route   GET /api/tags
 * @access  Private
 */
export const getTags = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const tags = await Tag.find({ createdBy: req.user._id }).sort({ name: 1 });
    res.json(tags);
  } catch (error: any) {
    handleControllerError(res, error, 'Get tags error');
  }
};

/**
 * @desc    Create a new tag
 * @route   POST /api/tags
 * @access  Private
 */
export const createTag = async (req: AuthRequest, res: Response): Promise<void> => {
  const { name, color } = req.body;

  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const tagName = normalizeTag(name);
    if (!tagName) {
      res.status(400).json({ message: 'Tên thẻ tag không được để trống' });
      return;
    }

    // Check for duplicate name for this user
    const existing = await Tag.findOne({ createdBy: req.user._id, name: tagName });
    if (existing) {
      res.status(409).json({ message: 'Thẻ tag với tên này đã tồn tại' });
      return;
    }

    const tag = await Tag.create({
      name: tagName,
      color: color || '#1890ff',
      createdBy: req.user._id,
    });

    res.status(201).json(tag);
  } catch (error: any) {
    handleControllerError(res, error, 'Create tag error');
  }
};

/**
 * @desc    Update a tag
 * @route   PUT /api/tags/:id
 * @access  Private
 */
export const updateTag = async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const { name, color } = req.body;

  try {
    if (!isValidObjectId(id)) {
      res.status(400).json({ message: 'Định dạng ID thẻ tag không hợp lệ' });
      return;
    }

    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const tag = await Tag.findById(id);
    if (!tag) {
      res.status(404).json({ message: 'Không tìm thấy thẻ tag' });
      return;
    }

    // Only creator can update their own tags
    if (tag.createdBy.toString() !== req.user._id.toString()) {
      res.status(403).json({ message: 'Không có quyền chỉnh sửa thẻ tag này' });
      return;
    }

    const oldName = tag.name;
    if (name !== undefined) {
      const tagName = normalizeTag(name);
      if (!tagName) {
        res.status(400).json({ message: 'Tên thẻ tag không được để trống' });
        return;
      }
      tag.name = tagName;
    }
    if (color !== undefined) tag.color = color;

    await tag.save();

    // Rename the tag inside the owner's events too (CAT-02). addToSet then pull keeps
    // events that already carried the new name from getting it twice.
    let updatedEvents = 0;
    if (tag.name !== oldName) {
      const filter = { createdBy: tag.createdBy, tags: oldName };
      const result = await Schedule.updateMany(filter, { $addToSet: { tags: tag.name } });
      await Schedule.updateMany(filter, { $pull: { tags: oldName } });
      updatedEvents = result.matchedCount || 0;
    }

    res.json({ ...tag.toObject(), updatedEvents });
  } catch (error: any) {
    handleControllerError(res, error, 'Update tag error');
  }
};

/**
 * @desc    Delete a tag
 * @route   DELETE /api/tags/:id
 * @access  Private
 */
export const deleteTag = async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;

  try {
    if (!isValidObjectId(id)) {
      res.status(400).json({ message: 'Định dạng ID thẻ tag không hợp lệ' });
      return;
    }

    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const tag = await Tag.findById(id);
    if (!tag) {
      res.status(404).json({ message: 'Không tìm thấy thẻ tag' });
      return;
    }

    if (tag.createdBy.toString() !== req.user._id.toString()) {
      res.status(403).json({ message: 'Không có quyền xóa thẻ tag này' });
      return;
    }

    await Tag.findByIdAndDelete(id);
    res.json({ message: 'Đã xóa thẻ tag thành công', id });
  } catch (error: any) {
    handleControllerError(res, error, 'Delete tag error');
  }
};
