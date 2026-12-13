import { DataTypes, Model, Optional } from 'sequelize';
import { sequelize } from '../config/database';

export type SelectionMode = 'fixed' | 'universe';
export type TriggerMode = 'hybrid' | 'interval' | 'alert' | 'manual';

/**
 * 全局统一竞技策略 + 盘中自动监听与决策触发频率配置
 */
interface ArenaStrategyAttributes {
  id: number;
  name: string;
  description: string;
  selectionMode: SelectionMode;
  systemPrompt: string;
  riskProfile: 'conservative' | 'moderate' | 'aggressive';
  initialCapital: number;
  maxSingleWeight: number;
  maxPositions: number;
  cashBuffer: number;
  stopLossPct: number;
  takeProfitPct: number;
  fixedSymbols: string;
  stockPool: string;
  universeScopeLabel: string;
  stocksPerRound: number;
  // 盘中自动监听 & 触发频率（默认开启定时 + 异动双触发）
  monitorEnabled: boolean;
  monitorIntervalSec: number;
  tradingHoursOnly: boolean;
  triggerMode: TriggerMode;
  decisionIntervalMin: number;
  alertPriceChangePct: number;
  alertTriggerOnStopTake: boolean;
  alertCooldownMin: number;
  autoUseStrictLLM: boolean;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

interface ArenaStrategyCreationAttributes
  extends Optional<
    ArenaStrategyAttributes,
    | 'id'
    | 'selectionMode'
    | 'fixedSymbols'
    | 'universeScopeLabel'
    | 'monitorEnabled'
    | 'monitorIntervalSec'
    | 'tradingHoursOnly'
    | 'triggerMode'
    | 'decisionIntervalMin'
    | 'alertPriceChangePct'
    | 'alertTriggerOnStopTake'
    | 'alertCooldownMin'
    | 'autoUseStrictLLM'
    | 'isActive'
    | 'createdAt'
    | 'updatedAt'
  > {}

class ArenaStrategy
  extends Model<ArenaStrategyAttributes, ArenaStrategyCreationAttributes>
  implements ArenaStrategyAttributes
{
  public id!: number;
  public name!: string;
  public description!: string;
  public selectionMode!: SelectionMode;
  public systemPrompt!: string;
  public riskProfile!: 'conservative' | 'moderate' | 'aggressive';
  public initialCapital!: number;
  public maxSingleWeight!: number;
  public maxPositions!: number;
  public cashBuffer!: number;
  public stopLossPct!: number;
  public takeProfitPct!: number;
  public fixedSymbols!: string;
  public stockPool!: string;
  public universeScopeLabel!: string;
  public stocksPerRound!: number;
  public monitorEnabled!: boolean;
  public monitorIntervalSec!: number;
  public tradingHoursOnly!: boolean;
  public triggerMode!: TriggerMode;
  public decisionIntervalMin!: number;
  public alertPriceChangePct!: number;
  public alertTriggerOnStopTake!: boolean;
  public alertCooldownMin!: number;
  public autoUseStrictLLM!: boolean;
  public isActive!: boolean;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

ArenaStrategy.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true
    },
    name: {
      type: DataTypes.STRING(120),
      allowNull: false,
      comment: '统一策略名称'
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
      comment: '策略说明'
    },
    selectionMode: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'fixed',
      comment: '选股模式：fixed / universe'
    },
    systemPrompt: {
      type: DataTypes.TEXT,
      allowNull: false,
      comment: '全员共享的系统策略提示词'
    },
    riskProfile: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'moderate',
      comment: '统一风控档位'
    },
    initialCapital: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 1000000,
      comment: '统一初始资金（元）'
    },
    maxSingleWeight: {
      type: DataTypes.DECIMAL(5, 4),
      allowNull: false,
      defaultValue: 0.3,
      comment: '单票最大仓位比例'
    },
    maxPositions: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 5,
      comment: '最大同时持股数量'
    },
    cashBuffer: {
      type: DataTypes.DECIMAL(5, 4),
      allowNull: false,
      defaultValue: 0.1,
      comment: '最低现金留存比例'
    },
    stopLossPct: {
      type: DataTypes.DECIMAL(6, 2),
      allowNull: false,
      defaultValue: -8,
      comment: '参考止损线（%）'
    },
    takeProfitPct: {
      type: DataTypes.DECIMAL(6, 2),
      allowNull: false,
      defaultValue: 15,
      comment: '参考止盈线（%）'
    },
    fixedSymbols: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '["600519","300750","510300","159915"]',
      comment: '模式一指定股票/ETF代码列表 JSON'
    },
    stockPool: {
      type: DataTypes.TEXT,
      allowNull: false,
      comment: '模式二候选范围股票/ETF代码列表 JSON'
    },
    universeScopeLabel: {
      type: DataTypes.STRING(100),
      allowNull: false,
      defaultValue: '全市场核心池（股票 + ETF）',
      comment: '模式二范围描述'
    },
    stocksPerRound: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 4,
      comment: '模式二每轮最多自主挑选下单的标的数'
    },
    monitorEnabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      comment: '是否默认开启盘中自动行情监听'
    },
    monitorIntervalSec: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 30,
      comment: '行情轮询监听周期（秒）'
    },
    tradingHoursOnly: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      comment: '是否仅在 A 股开盘交易时段运行'
    },
    triggerMode: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'hybrid',
      comment: '决策触发方式：hybrid（定时+异动）/ interval（仅定时）/ alert（仅异动）/ manual（仅手动）'
    },
    decisionIntervalMin: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 30,
      comment: '定时触发 AI 决策间隔（分钟）'
    },
    alertPriceChangePct: {
      type: DataTypes.DECIMAL(6, 2),
      allowNull: false,
      defaultValue: 2.0,
      comment: '异动触发涨跌幅阈值（%）'
    },
    alertTriggerOnStopTake: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      comment: '持仓触及止盈/止损线时是否立即异动触发'
    },
    alertCooldownMin: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 10,
      comment: '两次异动触发之间的防抖冷却时间（分钟）'
    },
    autoUseStrictLLM: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      comment: '自动触发回合时是否仅运行已开启真实 API Key 的大模型'
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      comment: '是否为当前生效的竞技基准策略'
    }
  },
  {
    sequelize,
    tableName: 'arena_strategies',
    underscored: false,
    timestamps: true
  }
);

export default ArenaStrategy;
