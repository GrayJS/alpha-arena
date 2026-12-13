import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

/**
 * AI 决策思考日志（ModelChat）
 * 记录每一轮 AI 对股票的分析观点、目标价、信心度与实际撮合执行结果
 */
interface DecisionLogAttributes {
  id: number;
  modelId: number;
  date: string;
  stockCode: string;
  stockName: string;
  action: 'buy' | 'sell' | 'hold';
  confidence: number;
  reasoning: string;
  targetPrice?: number;
  suggestedWeight?: number;
  executed: boolean;
  executionNote?: string;
  source: 'llm' | 'quant_fallback';
  selectionMode?: 'fixed' | 'universe';
  strategyName?: string;
  latencyMs?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

interface DecisionLogCreationAttributes
  extends Optional<
    DecisionLogAttributes,
    'id' | 'targetPrice' | 'suggestedWeight' | 'executionNote' | 'selectionMode' | 'strategyName' | 'latencyMs' | 'createdAt' | 'updatedAt'
  > {}

class DecisionLog
  extends Model<DecisionLogAttributes, DecisionLogCreationAttributes>
  implements DecisionLogAttributes
{
  public id!: number;
  public modelId!: number;
  public date!: string;
  public stockCode!: string;
  public stockName!: string;
  public action!: 'buy' | 'sell' | 'hold';
  public confidence!: number;
  public reasoning!: string;
  public targetPrice?: number;
  public suggestedWeight?: number;
  public executed!: boolean;
  public executionNote?: string;
  public source!: 'llm' | 'quant_fallback';
  public selectionMode?: 'fixed' | 'universe';
  public strategyName?: string;
  public latencyMs?: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

DecisionLog.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true
    },
    modelId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      comment: '模型 ID'
    },
    date: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      comment: '决策日期'
    },
    stockCode: {
      type: DataTypes.STRING(20),
      allowNull: false,
      comment: '股票代码'
    },
    stockName: {
      type: DataTypes.STRING(50),
      allowNull: false,
      comment: '股票名称'
    },
    action: {
      type: DataTypes.STRING(16),
      allowNull: false,
      comment: '决策动作：buy / sell / hold'
    },
    confidence: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 60,
      comment: '信心度（0-100）'
    },
    reasoning: {
      type: DataTypes.TEXT,
      allowNull: false,
      comment: 'AI 分析逻辑'
    },
    targetPrice: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
      comment: '目标价'
    },
    suggestedWeight: {
      type: DataTypes.DECIMAL(6, 4),
      allowNull: true,
      comment: '建议仓位权重'
    },
    executed: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      comment: '是否实际执行成交'
    },
    executionNote: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: '执行说明（如 T+1 限制/资金不足/已成交）'
    },
    source: {
      type: DataTypes.STRING(24),
      allowNull: false,
      defaultValue: 'quant_fallback',
      comment: '决策来源：llm / quant_fallback'
    },
    selectionMode: {
      type: DataTypes.STRING(20),
      allowNull: true,
      defaultValue: 'fixed',
      comment: '决策时的选股模式：fixed / universe'
    },
    strategyName: {
      type: DataTypes.STRING(120),
      allowNull: true,
      comment: '决策时生效的统一策略名'
    },
    latencyMs: {
      type: DataTypes.INTEGER,
      allowNull: true,
      comment: '决策耗时（毫秒）'
    }
  },
  {
    sequelize,
    tableName: 'decision_logs',
    underscored: false,
    timestamps: true,
    indexes: [
      { fields: ['modelId'] },
      { fields: ['date'] },
      { fields: ['modelId', 'date'] }
    ]
  }
);

export default DecisionLog;
