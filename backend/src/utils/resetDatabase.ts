import dotenv from 'dotenv';
dotenv.config();

import { sequelize, AIModel, Account, Trade, Market, Position, DecisionLog } from '../models';
import { seedData } from '../seeders/seedData';
import { generateAllMockData } from './mockData';
import logger from './logger';

/**
 * 重置数据库：重建全部表结构并运行种子数据与 90 日仿真撮合回放
 */
export const resetDatabase = async () => {
  try {
    logger.info('开始重置数据库...');
    await sequelize.authenticate();
    logger.info('数据库连接成功');

    await sequelize.sync({ force: true });
    logger.info('数据库表已重建');

    await seedData();
    await generateAllMockData(90);

    logger.info('数据库重置完成！');
  } catch (error) {
    logger.error('重置数据库失败:', error);
    throw error;
  }
};

/**
 * 仅清空业务数据并重新初始化（保留表结构）
 */
export const clearDatabase = async () => {
  try {
    logger.info('开始清除数据库数据...');
    await Trade.destroy({ where: {}, truncate: true, cascade: true });
    await DecisionLog.destroy({ where: {}, truncate: true, cascade: true });
    await Position.destroy({ where: {}, truncate: true, cascade: true });
    await Account.destroy({ where: {}, truncate: true, cascade: true });
    await Market.destroy({ where: {}, truncate: true, cascade: true });
    await AIModel.destroy({ where: {}, truncate: true, cascade: true });

    await seedData();
    await generateAllMockData(90);
    logger.info('数据库数据重置完成！');
  } catch (error) {
    logger.error('清除数据库失败:', error);
    throw error;
  }
};

if (require.main === module) {
  resetDatabase()
    .then(() => {
      logger.info('操作完成');
      process.exit(0);
    })
    .catch((error) => {
      logger.error('操作失败:', error);
      process.exit(1);
    });
}
