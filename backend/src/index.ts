import dotenv from 'dotenv';
// 必须在导入业务路由与数据源之前加载环境变量
dotenv.config();

import express from 'express';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';
import morgan from 'morgan';
import { sequelize, ensureSchemaUpToDate } from './models';
import logger from './utils/logger';
import routes from './routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { initializeScheduler } from './scheduler/tasks';
import { seedData } from './seeders/seedData';
import { generateAllMockData } from './utils/mockData';

const app = express();
const PORT = process.env.PORT || 3000;

app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true
  })
);
app.use(compression());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(
  morgan('combined', {
    stream: {
      write: (message: string) => logger.info(message.trim())
    }
  })
);

app.use('/api', routes);

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

app.use(notFoundHandler);
app.use(errorHandler);

const startServer = async () => {
  try {
    await sequelize.authenticate();
    logger.info('数据库连接成功');

    // 安全幂等同步：创建缺失表并为旧表自动补充新增列
    await ensureSchemaUpToDate();
    logger.info('数据库表结构校验与升级完成');

    // 初始化默认模型与演示数据（幂等）
    await seedData();
    if (process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_DATA === 'true') {
      try {
        await generateAllMockData(90);
      } catch (error) {
        logger.warn('生成初始仿真数据失败，服务继续运行:', error);
      }
    }

    app.listen(PORT, () => {
      logger.info(`Alpha Arena 后端服务运行在 http://localhost:${PORT}`);
      initializeScheduler();
    });
  } catch (error) {
    logger.error('启动服务器失败:', error);
    process.exit(1);
  }
};

startServer();

export default app;
