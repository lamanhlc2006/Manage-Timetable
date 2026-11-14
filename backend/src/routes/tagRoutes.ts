import { Router } from 'express';
import {
  getTags,
  createTag,
  updateTag,
  deleteTag,
} from '../controllers/tagController';
import { protect } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import { createTagSchema, updateTagSchema, idParams } from '../validations';

const router = Router();

router.get('/', protect, getTags);
router.post('/', protect, validate(createTagSchema), createTag);
router.put('/:id', protect, validate({ params: idParams, body: updateTagSchema }), updateTag);
router.delete('/:id', protect, validate({ params: idParams }), deleteTag);

export default router;
