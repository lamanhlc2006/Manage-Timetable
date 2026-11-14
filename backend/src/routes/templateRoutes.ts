import { Router } from 'express';
import { getTemplates, createTemplate, deleteTemplate, applyTemplate } from '../controllers/templateController';
import { protect } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import { createTemplateSchema, applyTemplateSchema, idParams } from '../validations';

const router = Router();

router.get('/', protect, getTemplates);
router.post('/', protect, validate(createTemplateSchema), createTemplate);
router.delete('/:id', protect, validate({ params: idParams }), deleteTemplate);
router.post('/:id/apply', protect, validate({ params: idParams, body: applyTemplateSchema }), applyTemplate);

export default router;
