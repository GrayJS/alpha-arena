import { Router } from 'express';
import modelRoutes from './models';
import tradeRoutes from './trades';
import accountRoutes from './accounts';
import marketRoutes from './markets';
import leaderboardRoutes from './leaderboard';
import aiRoutes from './ai';
import arenaRoutes from './arena';
import backtestRoutes from './backtest';
import authRoutes from './auth';
import strategyRoutes from './strategy';
import monitorRoutes from './monitor';

const router = Router();

router.use('/auth', authRoutes);
router.use('/strategy', strategyRoutes);
router.use('/monitor', monitorRoutes);
router.use('/arena', arenaRoutes);
router.use('/backtest', backtestRoutes);
router.use('/models', modelRoutes);
router.use('/trades', tradeRoutes);
router.use('/accounts', accountRoutes);
router.use('/markets', marketRoutes);
router.use('/leaderboard', leaderboardRoutes);
router.use('/ai', aiRoutes);

export default router;
