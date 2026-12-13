import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

interface ModelAttributes {
  id: number;
  name: string;
  algorithm: string;
  provider?: string;
  modelName?: string;
  systemPrompt?: string;
  initialCapital: number;
  color: string;
  description?: string;
  developerId?: number;
  userId?: number;
  riskProfile: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

interface ModelCreationAttributes
  extends Optional<
    ModelAttributes,
    'id' | 'provider' | 'modelName' | 'systemPrompt' | 'initialCapital' | 'color' | 'userId' | 'createdAt' | 'updatedAt'
  > {}

class AIModel extends Model<ModelAttributes, ModelCreationAttributes> implements ModelAttributes {
  public id!: number;
  public name!: string;
  public algorithm!: string;
  public provider?: string;
  public modelName?: string;
  public systemPrompt?: string;
  public initialCapital!: number;
  public color!: string;
  public description?: string;
  public developerId?: number;
  public userId?: number;
  public riskProfile!: string;
  public isActive!: boolean;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

AIModel.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
      comment: '模型名称'
    },
    algorithm: {
      type: DataTypes.STRING(120),
      allowNull: false,
      comment: '算法标识（provider:modelName）'
    },
    provider: {
      type: DataTypes.STRING(50),
      allowNull: true,
      defaultValue: 'quant',
      comment: 'AI 提供商'
    },
    modelName: {
      type: DataTypes.STRING(100),
      allowNull: true,
      defaultValue: 'balanced-factor',
      comment: '具体模型 ID'
    },
    systemPrompt: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: '自定义交易策略提示词'
    },
    initialCapital: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 1000000,
      comment: '初始模拟资金（元）'
    },
    color: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: '#2563eb',
      comment: '图表主题色'
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: '模型描述'
    },
    developerId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      comment: '开发者 ID（兼容字段）'
    },
    userId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      comment: '所属用户 ID'
    },
    riskProfile: {
      type: DataTypes.ENUM('conservative', 'moderate', 'aggressive'),
      allowNull: false,
      defaultValue: 'moderate',
      comment: '风险偏好'
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      comment: '是否启用'
    }
  },
  {
    sequelize,
    tableName: 'models',
    underscored: false,
    timestamps: true
  }
);

export default AIModel;
