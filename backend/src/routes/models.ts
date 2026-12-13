import { Router } from 'express';
import ModelController from '../controllers/ModelController';
import { optionalAuth } from '../middleware/auth';

const router = Router();

router.get('/', ModelController.getModels.bind(ModelController));
router.post('/', optionalAuth, ModelController.createModel.bind(ModelController));
router.get('/:id', ModelController.getModelById.bind(ModelController));
router.put('/:id', optionalAuth, ModelController.updateModel.bind(ModelController));
router.patch('/:id/toggle', optionalAuth, ModelController.toggleModel.bind(ModelController));
router.delete('/:id', optionalAuth, ModelController.deleteModel.bind(ModelController));

export default router;
