import { Router } from 'express';
import {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
} from '../controllers/categoryController';
import { protect } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import { createCategorySchema, updateCategorySchema, idParams } from '../validations';

const router = Router();

router.get('/', protect, getCategories);
router.post('/', protect, validate(createCategorySchema), createCategory);
router.put('/:id', protect, validate({ params: idParams, body: updateCategorySchema }), updateCategory);
router.delete('/:id', protect, validate({ params: idParams }), deleteCategory);

export default router;
