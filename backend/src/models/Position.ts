import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

interface PositionAttributes {
  id: number;
  modelId: number;
  stockCode: string;
  stockName: string;
  volume: number; // 总持股数量
  availableVolume: number; // T+1 可卖股数
  avgCost: number; // 持仓成本价
  currentPrice: number; // 最新市价
  marketValue: number; // 持仓市值
  unrealizedPnl: number; // 浮动盈亏（元）
  unrealizedPnlPercent: number; // 浮动盈亏率（%）
  buyDate: string; // 首次建仓日期 YYYY-MM-DD
  lastTradeDate: string; // 最近一次买入日期 YYYY-MM-DD（用于 T+1 解锁）
  createdAt?: Date;
  updatedAt?: Date;
}

interface PositionCreationAttributes
  extends Optional<PositionAttributes, 'id' | 'createdAt' | 'updatedAt'> {}

class Position
  extends Model<PositionAttributes, PositionCreationAttributes>
  implements PositionAttributes
{
  public id!: number;
  public modelId!: number;
  public stockCode!: string;
  public stockName!: string;
  public volume!: number;
  public availableVolume!: number;
  public avgCost!: number;
  public currentPrice!: number;
  public marketValue!: number;
  public unrealizedPnl!: number;
  public unrealizedPnlPercent!: number;
  public buyDate!: string;
  public lastTradeDate!: string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

Position.init(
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
    volume: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
      comment: '总持仓股数'
    },
    availableVolume: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
      comment: '可卖股数（T+1）'
    },
    avgCost: {
      type: DataTypes.DECIMAL(12, 4),
      allowNull: false,
      comment: '平均持仓成本'
    },
    currentPrice: {
      type: DataTypes.DECIMAL(12, 4),
      allowNull: false,
      comment: '最新市价'
    },
    marketValue: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
      comment: '最新持仓市值'
    },
    unrealizedPnl: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
      comment: '浮动盈亏金额'
    },
    unrealizedPnlPercent: {
      type: DataTypes.DECIMAL(10, 4),
      allowNull: false,
      defaultValue: 0,
      comment: '浮动盈亏比例(%)'
    },
    buyDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      comment: '建仓日期'
    },
    lastTradeDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      comment: '最近买入日期'
    }
  },
  {
    sequelize,
    tableName: 'positions',
    underscored: false,
    timestamps: true,
    indexes: [
      { fields: ['modelId'] },
      { fields: ['modelId', 'stockCode'], unique: true }
    ]
  }
);

export default Position;
