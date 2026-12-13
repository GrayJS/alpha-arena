import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

interface AccountAttributes {
  id: number;
  modelId: number;
  nav: number;
  navChange: number;
  navChangePercent: number;
  totalAssets: number;
  cash: number;
  positions: number;
  date: Date | string;
  createdAt?: Date;
  updatedAt?: Date;
}

interface AccountCreationAttributes
  extends Optional<AccountAttributes, 'id' | 'createdAt' | 'updatedAt'> {}

class Account
  extends Model<AccountAttributes, AccountCreationAttributes>
  implements AccountAttributes
{
  public id!: number;
  public modelId!: number;
  public nav!: number;
  public navChange!: number;
  public navChangePercent!: number;
  public totalAssets!: number;
  public cash!: number;
  public positions!: number;
  public date!: Date | string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

Account.init(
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
    nav: {
      type: DataTypes.DECIMAL(15, 4),
      allowNull: false,
      defaultValue: 1.0,
      comment: '净值'
    },
    navChange: {
      type: DataTypes.DECIMAL(15, 4),
      allowNull: false,
      defaultValue: 0,
      comment: '净值变化'
    },
    navChangePercent: {
      type: DataTypes.DECIMAL(8, 4),
      allowNull: false,
      defaultValue: 0,
      comment: '日收益率（%）'
    },
    totalAssets: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      comment: '总资产'
    },
    cash: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      comment: '可用现金'
    },
    positions: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      comment: '持仓市值'
    },
    date: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      comment: '日期'
    }
  },
  {
    sequelize,
    tableName: 'accounts',
    underscored: false,
    timestamps: true,
    indexes: [
      { fields: ['modelId'] },
      { fields: ['date'] },
      { fields: ['modelId', 'date'] }
    ]
  }
);

export default Account;
