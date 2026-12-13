import { Router } from 'express';
import ArenaController from '../controllers/ArenaController';

const router = Router();

router.get('/overview', ArenaController.getOverview.bind(ArenaController));
router.post('/run-round', ArenaController.triggerRound.bind(ArenaController));
router.get('/positions', ArenaController.getPositions.bind(ArenaController));
router.get('/decisions', ArenaController.getDecisions.bind(ArenaController));

export default router;
