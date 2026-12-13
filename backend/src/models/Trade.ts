import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

interface TradeAttributes {
  id: number;
  modelId: number;
  stockCode: string;
  stockName: string;
  action: string;
  price: number;
  volume: number;
  amount: number;
  commission?: number;
  stampTax?: number;
  totalFee?: number;
  pnl?: number;
  pnlPercent?: number;
  holdingDays?: number;
  decisionLogId?: number;
  reason?: string;
  date: Date | string;
  createdAt?: Date;
  updatedAt?: Date;
}

interface TradeCreationAttributes
  extends Optional<
    TradeAttributes,
    | 'id'
    | 'createdAt'
    | 'updatedAt'
    | 'pnl'
    | 'pnlPercent'
    | 'holdingDays'
    | 'commission'
    | 'stampTax'
    | 'totalFee'
    | 'decisionLogId'
    | 'reason'
  > {}

class Trade extends Model<TradeAttributes, TradeCreationAttributes> implements TradeAttributes {
  public id!: number;
  public modelId!: number;
  public stockCode!: string;
  public stockName!: string;
  public action!: string;
  public price!: number;
  public volume!: number;
  public amount!: number;
  public commission?: number;
  public stampTax?: number;
  public totalFee?: number;
  public pnl?: number;
  public pnlPercent?: number;
  public holdingDays?: number;
  public decisionLogId?: number;
  public reason?: string;
  public date!: Date | string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

Trade.init(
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
      type: DataTypes.ENUM('buy', 'sell'),
      allowNull: false,
      comment: '操作类型'
    },
    price: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      comment: '成交价格'
    },
    volume: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      comment: '成交数量'
    },
    amount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      comment: '成交金额'
    },
    commission: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
      defaultValue: 0,
      comment: '券商佣金'
    },
    stampTax: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
      defaultValue: 0,
      comment: '印花税（卖出征收）'
    },
    totalFee: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
      defaultValue: 0,
      comment: '总交易费用'
    },
    pnl: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: true,
      comment: '净盈亏金额'
    },
    pnlPercent: {
      type: DataTypes.DECIMAL(10, 4),
      allowNull: true,
      comment: '盈亏百分比(%)'
    },
    holdingDays: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      comment: '持仓天数'
    },
    decisionLogId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      comment: '关联 AI 决策日志 ID'
    },
    reason: {
      type: DataTypes.STRING(500),
      allowNull: true,
      comment: '交易理由摘要'
    },
    date: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      comment: '交易日期'
    }
  },
  {
    sequelize,
    tableName: 'trades',
    underscored: false,
    timestamps: true,
    indexes: [
      { fields: ['modelId'] },
      { fields: ['stockCode'] },
      { fields: ['date'] },
      { fields: ['modelId', 'date'] }
    ]
  }
);

export default Trade;
