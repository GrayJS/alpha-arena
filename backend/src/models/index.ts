import { DataTypes } from 'sequelize';
import AIModel from './Model';
import Trade from './Trade';
import Account from './Account';
import Market from './Market';
import Position from './Position';
import DecisionLog from './DecisionLog';
import User from './User';
import ArenaStrategy from './ArenaStrategy';
import { sequelize } from '../config/database';
import logger from '../utils/logger';

const setupAssociations = () => {
  User.hasMany(AIModel, { foreignKey: 'userId', as: 'models' });
  AIModel.belongsTo(User, { foreignKey: 'userId', as: 'owner' });

  AIModel.hasMany(Trade, { foreignKey: 'modelId', as: 'trades' });
  Trade.belongsTo(AIModel, { foreignKey: 'modelId', as: 'model' });

  AIModel.hasMany(Account, { foreignKey: 'modelId', as: 'accounts' });
  Account.belongsTo(AIModel, { foreignKey: 'modelId', as: 'model' });

  AIModel.hasMany(Position, { foreignKey: 'modelId', as: 'positions' });
  Position.belongsTo(AIModel, { foreignKey: 'modelId', as: 'model' });

  AIModel.hasMany(DecisionLog, { foreignKey: 'modelId', as: 'decisions' });
  DecisionLog.belongsTo(AIModel, { foreignKey: 'modelId', as: 'model' });

  DecisionLog.hasOne(Trade, { foreignKey: 'decisionLogId', as: 'trade' });
  Trade.belongsTo(DecisionLog, { foreignKey: 'decisionLogId', as: 'decision' });
};

setupAssociations();

/**
 * 幂等、无损的表结构升级辅助函数
 */
export const ensureSchemaUpToDate = async () => {
  await sequelize.sync({ force: false });

  const qi = sequelize.getQueryInterface();
  const safeAddColumn = async (tableName: string, columnName: string, spec: any) => {
    try {
      const desc = await qi.describeTable(tableName);
      if (!desc[columnName]) {
        await qi.addColumn(tableName, columnName, spec);
        logger.info(`数据库表 ${tableName} 已自动补充列 ${columnName}`);
      }
    } catch (error) {
      logger.warn(`检查/补充列 ${tableName}.${columnName} 时忽略异常:`, error);
    }
  };

  await safeAddColumn('models', 'provider', {
    type: DataTypes.STRING(50),
    allowNull: true,
    defaultValue: 'quant'
  });
  await safeAddColumn('models', 'modelName', {
    type: DataTypes.STRING(100),
    allowNull: true,
    defaultValue: 'balanced-factor'
  });
  await safeAddColumn('models', 'systemPrompt', {
    type: DataTypes.TEXT,
    allowNull: true
  });
  await safeAddColumn('models', 'initialCapital', {
    type: DataTypes.DECIMAL(15, 2),
    allowNull: false,
    defaultValue: 1000000
  });
  await safeAddColumn('models', 'color', {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: '#2563eb'
  });
  await safeAddColumn('models', 'userId', {
    type: DataTypes.INTEGER,
    allowNull: true
  });

  await safeAddColumn('trades', 'commission', {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
    defaultValue: 0
  });
  await safeAddColumn('trades', 'stampTax', {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
    defaultValue: 0
  });
  await safeAddColumn('trades', 'totalFee', {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
    defaultValue: 0
  });
  await safeAddColumn('trades', 'pnlPercent', {
    type: DataTypes.DECIMAL(10, 4),
    allowNull: true
  });
  await safeAddColumn('trades', 'decisionLogId', {
    type: DataTypes.INTEGER,
    allowNull: true
  });
  await safeAddColumn('trades', 'reason', {
    type: DataTypes.STRING(500),
    allowNull: true
  });

  await safeAddColumn('decision_logs', 'selectionMode', {
    type: DataTypes.STRING(20),
    allowNull: true,
    defaultValue: 'fixed'
  });
  await safeAddColumn('decision_logs', 'strategyName', {
    type: DataTypes.STRING(120),
    allowNull: true
  });

  await safeAddColumn('arena_strategies', 'selectionMode', {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'fixed'
  });
  await safeAddColumn('arena_strategies', 'fixedSymbols', {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: '["600519","300750","510300","159915"]'
  });
  await safeAddColumn('arena_strategies', 'universeScopeLabel', {
    type: DataTypes.STRING(100),
    allowNull: false,
    defaultValue: '全市场核心池（股票 + ETF）'
  });

  // 盘中自动监听与触发频率列（默认开启）
  await safeAddColumn('arena_strategies', 'monitorEnabled', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  });
  await safeAddColumn('arena_strategies', 'monitorIntervalSec', {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 30
  });
  await safeAddColumn('arena_strategies', 'tradingHoursOnly', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  });
  await safeAddColumn('arena_strategies', 'triggerMode', {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'hybrid'
  });
  await safeAddColumn('arena_strategies', 'decisionIntervalMin', {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 30
  });
  await safeAddColumn('arena_strategies', 'alertPriceChangePct', {
    type: DataTypes.DECIMAL(6, 2),
    allowNull: false,
    defaultValue: 2.0
  });
  await safeAddColumn('arena_strategies', 'alertTriggerOnStopTake', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  });
  await safeAddColumn('arena_strategies', 'alertCooldownMin', {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 10
  });
  await safeAddColumn('arena_strategies', 'autoUseStrictLLM', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  });
};

export {
  sequelize,
  AIModel,
  Trade,
  Account,
  Market,
  Position,
  DecisionLog,
  User,
  ArenaStrategy
};
