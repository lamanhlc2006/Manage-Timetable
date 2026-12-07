import { Response } from 'express';
import { Schedule } from '../models/Schedule';
import { Category } from '../models/Category';
import { AuthRequest } from '../middlewares/authMiddleware';
import { handleControllerError, isValidObjectId } from '../utils/errorHandler';

const DEFAULT_CATEGORIES = [
  { name: 'Học tập', color: '#1890ff', icon: '📚', isSystem: true },
  { name: 'Công việc', color: '#52c41a', icon: '💼', isSystem: true },
  { name: 'Cá nhân', color: '#722ed1', icon: '👤', isSystem: true },
  { name: 'Khác', color: '#fa8c16', icon: '🔍', isSystem: true },
];

/**
 * @desc    Get categories for user (system + custom)
 * @route   GET /api/categories
 * @access  Private
 */
export const getCategories = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    let categories = await Category.find({
      $or: [{ isSystem: true }, { createdBy: req.user._id }],
    }).sort({ isSystem: -1, createdAt: 1 });

    // Seed defaults if no categories exist in database
    if (categories.length === 0) {
      categories = await Category.insertMany(DEFAULT_CATEGORIES);
    }

    res.json(categories);
  } catch (error: any) {
    handleControllerError(res, error, 'Get categories error');
  }
};

/**
 * @desc    Create custom category
 * @route   POST /api/categories
 * @access  Private
 */
export const createCategory = async (req: AuthRequest, res: Response): Promise<void> => {
  const { name, color, icon } = req.body;

  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    if (!name || !name.trim()) {
      res.status(400).json({ message: 'Tên danh mục không được để trống' });
      return;
    }

    const category = await Category.create({
      name: name.trim(),
      color: color || '#1890ff',
      icon: icon || '📌',
      createdBy: req.user._id,
      isSystem: false,
    });

    res.status(201).json(category);
  } catch (error: any) {
    handleControllerError(res, error, 'Create category error');
  }
};

/**
 * @desc    Update category
 * @route   PUT /api/categories/:id
 * @access  Private
 */
export const updateCategory = async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const { name, color, icon } = req.body;

  try {
    if (!isValidObjectId(id)) {
      res.status(400).json({ message: 'Định dạng ID danh mục không hợp lệ' });
      return;
    }

    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const category = await Category.findById(id);
    if (!category) {
      res.status(404).json({ message: 'Không tìm thấy danh mục' });
      return;
    }

    // System categories are shared by everyone → admin only (CAT-01).
    // Personal categories → their creator or an admin.
    const isAdminUser = req.user.role === 'admin';
    const isCreator = category.createdBy?.toString() === req.user._id.toString();
    if (category.isSystem ? !isAdminUser : !isCreator && !isAdminUser) {
      res.status(403).json({ message: 'Không có quyền chỉnh sửa danh mục này' });
      return;
    }

    const oldName = category.name;
    if (name !== undefined) category.name = name.trim();
    if (color !== undefined) category.color = color;
    if (icon !== undefined) category.icon = icon;

    await category.save();

    // Events store the category by name — carry them over so they don't end up
    // pointing at a category that no longer exists (CAT-02). A system category is
    // shared, so every user's events follow; a personal one only its owner's.
    let updatedEvents = 0;
    if (name !== undefined && category.name !== oldName) {
      const filter: any = { category: oldName };
      if (!category.isSystem) filter.createdBy = category.createdBy;
      const result = await Schedule.updateMany(filter, { $set: { category: category.name } });
      updatedEvents = result.modifiedCount || 0;
    }

    res.json({ ...category.toObject(), updatedEvents });
  } catch (error: any) {
    handleControllerError(res, error, 'Update category error');
  }
};

/**
 * @desc    Delete category
 * @route   DELETE /api/categories/:id
 * @access  Private
 */
export const deleteCategory = async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;

  try {
    if (!isValidObjectId(id)) {
      res.status(400).json({ message: 'Định dạng ID danh mục không hợp lệ' });
      return;
    }

    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const category = await Category.findById(id);
    if (!category) {
      res.status(404).json({ message: 'Không tìm thấy danh mục' });
      return;
    }

    if (category.isSystem) {
      res.status(400).json({ message: 'Không thể xóa danh mục mặc định của hệ thống' });
      return;
    }

    if (category.createdBy?.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      res.status(403).json({ message: 'Không có quyền xóa danh mục này' });
      return;
    }

    await Category.findByIdAndDelete(id);
    res.json({ message: 'Đã xóa danh mục thành công', id });
  } catch (error: any) {
    handleControllerError(res, error, 'Delete category error');
  }
};
