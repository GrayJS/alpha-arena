import { ArenaStrategy } from '../models';
import type { SelectionMode, TriggerMode } from '../models/ArenaStrategy';
import { A_SHARE_UNIVERSE, UNIVERSE_SCOPE_PRESETS } from './dataSource';

export interface UnifiedStrategyDTO {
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
  fixedSymbols: string[];
  stockPool: string[];
  universeScopeLabel: string;
  stocksPerRound: number;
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
  updatedAt?: Date;
}

export const DEFAULT_FIXED_SYMBOLS = ['600519', '300750', '510300', '159915'];

export const STRATEGY_PRESETS = [
  {
    key: 'balanced_trend',
    name: 'A股均衡趋势多因子策略（默认基准）',
    description:
      '所有参赛大模型共用同一套量价趋势 + RSI 动量 + 纪律止盈止损规则，公平比较各模型在震荡与结构性行情中的判断与收益差异。',
    riskProfile: 'moderate' as const,
    initialCapital: 1000000,
    maxSingleWeight: 0.3,
    maxPositions: 5,
    cashBuffer: 0.1,
    stopLossPct: -8,
    takeProfitPct: 15,
    stocksPerRound: 4,
    systemPrompt: `你正在参加 Alpha Arena A股与场内ETF同策略模型基准评测。所有参赛大模型收到完全相同的策略纪律与实时行情，请严格按以下统一策略独立判断：
1. 入场原则：结合 MA5/MA20 均线结构、近 1/5/20 日涨跌幅与 RSI(14) 判断赔率。优先在均线多头确立或回调至支撑位且未过热（RSI < 70）时建仓。
2. 离场纪律：持仓浮亏触及 -8% 严肃评估止损；浮盈超过 +15% 且短线偏热（RSI > 68）时择机落袋止盈；趋势转弱时及时减仓。
3. 交易规则：严格遵守 A 股 T+1（当日买入次日可卖）与 100 股整数手，单标的仓位上限 30%，最多同时持有 5 只标的，保留至少 10% 现金缓冲；场内 ETF 免印花税。
4. 独立思考：信号不明确时选择 hold 观望，并用简洁专业的中文量化逻辑说明你的判断依据。`
  },
  {
    key: 'value_reversion',
    name: 'A股蓝筹与宽基 ETF 低吸策略',
    description:
      '侧重左侧逆向布局与严格回撤保护，检验不同大模型在超跌反弹与安全边际判断上的差异。',
    riskProfile: 'conservative' as const,
    initialCapital: 1000000,
    maxSingleWeight: 0.25,
    maxPositions: 5,
    cashBuffer: 0.2,
    stopLossPct: -6,
    takeProfitPct: 10,
    stocksPerRound: 4,
    systemPrompt: `你正在执行「A股蓝筹与宽基 ETF 低吸」统一基准策略：
1. 逆向低吸：不追高连涨标的，重点关注回调充分（RSI < 45 或近 5 日回撤）且行业龙头/宽基指数逻辑未破坏的标的。
2. 严控回撤：单标的仓位上限 25%，始终保留至少 20% 现金；浮亏触及 -6% 果断止损。
3. 逢高兑现：阶段浮盈达到 +10% 且 RSI > 65 时优先止盈落袋。`
  },
  {
    key: 'momentum_breakout',
    name: 'A股强势动量轮动突破策略',
    description:
      '侧重右侧主升浪跟踪与高景气轮动，检验不同大模型对强势趋势延续与见顶信号的识别能力。',
    riskProfile: 'aggressive' as const,
    initialCapital: 1000000,
    maxSingleWeight: 0.4,
    maxPositions: 4,
    cashBuffer: 0.05,
    stopLossPct: -10,
    takeProfitPct: 22,
    stocksPerRound: 4,
    systemPrompt: `你正在执行「A股强势动量轮动突破」统一基准策略：
1. 右侧追强：聚焦范围内景气度最高、MA5 强于 MA20 且近 5/20 日领涨的强势股票或行业 ETF，敢于在趋势确立时给出 25%~40% 仓位。
2. 截断亏损让利润奔跑：给予趋势一定波动空间（参考止损 -10%），未跌破均线支撑前不轻易离场，目标捕获 +22% 以上波段收益。
3. 淘汰弱势：对均线空头且持续跑输基准的标的果断卖出换仓或观望。`
  }
];

function parseJsonCodeArray(raw: string | undefined, fallback: string[]): string[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return Array.from(new Set(parsed.map((x) => String(x).trim()).filter(Boolean)));
    }
  } catch {
    // ignore
  }
  return fallback;
}

function serializeStrategy(row: ArenaStrategy): UnifiedStrategyDTO {
  const validTriggerModes: TriggerMode[] = ['hybrid', 'interval', 'alert', 'manual'];
  const triggerMode: TriggerMode = validTriggerModes.includes(row.triggerMode as TriggerMode)
    ? (row.triggerMode as TriggerMode)
    : 'hybrid';

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    selectionMode: row.selectionMode === 'universe' ? 'universe' : 'fixed',
    systemPrompt: row.systemPrompt,
    riskProfile: row.riskProfile,
    initialCapital: Number(row.initialCapital) || 1000000,
    maxSingleWeight: Number(row.maxSingleWeight) || 0.3,
    maxPositions: Number(row.maxPositions) || 5,
    cashBuffer: Number(row.cashBuffer) || 0.1,
    stopLossPct: Number(row.stopLossPct) || -8,
    takeProfitPct: Number(row.takeProfitPct) || 15,
    fixedSymbols: parseJsonCodeArray(row.fixedSymbols, DEFAULT_FIXED_SYMBOLS),
    stockPool: parseJsonCodeArray(
      row.stockPool,
      A_SHARE_UNIVERSE.map((s) => s.code)
    ),
    universeScopeLabel: row.universeScopeLabel || UNIVERSE_SCOPE_PRESETS[0].label,
    stocksPerRound: Number(row.stocksPerRound) || 4,
    monitorEnabled: row.monitorEnabled !== undefined ? Boolean(row.monitorEnabled) : true,
    monitorIntervalSec: Math.max(5, Number(row.monitorIntervalSec) || 30),
    tradingHoursOnly: row.tradingHoursOnly !== undefined ? Boolean(row.tradingHoursOnly) : true,
    triggerMode,
    decisionIntervalMin: Math.max(1, Number(row.decisionIntervalMin) || 30),
    alertPriceChangePct: Math.max(0.2, Number(row.alertPriceChangePct) || 2.0),
    alertTriggerOnStopTake:
      row.alertTriggerOnStopTake !== undefined ? Boolean(row.alertTriggerOnStopTake) : true,
    alertCooldownMin: Math.max(1, Number(row.alertCooldownMin) || 10),
    autoUseStrictLLM: Boolean(row.autoUseStrictLLM),
    isActive: row.isActive,
    updatedAt: row.updatedAt
  };
}

export async function getActiveStrategy(): Promise<UnifiedStrategyDTO> {
  let row = await ArenaStrategy.findOne({
    where: { isActive: true },
    order: [['id', 'ASC']]
  });

  if (!row) {
    const preset = STRATEGY_PRESETS[0];
    row = await ArenaStrategy.create({
      name: preset.name,
      description: preset.description,
      selectionMode: 'fixed',
      systemPrompt: preset.systemPrompt,
      riskProfile: preset.riskProfile,
      initialCapital: preset.initialCapital,
      maxSingleWeight: preset.maxSingleWeight,
      maxPositions: preset.maxPositions,
      cashBuffer: preset.cashBuffer,
      stopLossPct: preset.stopLossPct,
      takeProfitPct: preset.takeProfitPct,
      fixedSymbols: JSON.stringify(DEFAULT_FIXED_SYMBOLS),
      stockPool: JSON.stringify(A_SHARE_UNIVERSE.map((s) => s.code)),
      universeScopeLabel: UNIVERSE_SCOPE_PRESETS[0].label,
      stocksPerRound: preset.stocksPerRound,
      isActive: true
    });
  }

  return serializeStrategy(row);
}

export async function updateActiveStrategy(
  patch: Partial<UnifiedStrategyDTO>
): Promise<UnifiedStrategyDTO> {
  const current = await getActiveStrategy();
  const row = await ArenaStrategy.findByPk(current.id);
  if (!row) throw new Error('未找到当前生效的基准策略');

  await row.update({
    ...(patch.name !== undefined ? { name: String(patch.name).trim() } : {}),
    ...(patch.description !== undefined ? { description: String(patch.description).trim() } : {}),
    ...(patch.selectionMode !== undefined
      ? { selectionMode: patch.selectionMode === 'universe' ? 'universe' : 'fixed' }
      : {}),
    ...(patch.systemPrompt !== undefined ? { systemPrompt: String(patch.systemPrompt).trim() } : {}),
    ...(patch.riskProfile !== undefined ? { riskProfile: patch.riskProfile } : {}),
    ...(patch.initialCapital !== undefined
      ? { initialCapital: Math.max(100000, Number(patch.initialCapital) || 1000000) }
      : {}),
    ...(patch.maxSingleWeight !== undefined
      ? { maxSingleWeight: Math.min(0.6, Math.max(0.1, Number(patch.maxSingleWeight) || 0.3)) }
      : {}),
    ...(patch.maxPositions !== undefined
      ? { maxPositions: Math.min(15, Math.max(1, Number(patch.maxPositions) || 5)) }
      : {}),
    ...(patch.cashBuffer !== undefined
      ? { cashBuffer: Math.min(0.5, Math.max(0, Number(patch.cashBuffer) || 0.1)) }
      : {}),
    ...(patch.stopLossPct !== undefined ? { stopLossPct: Number(patch.stopLossPct) } : {}),
    ...(patch.takeProfitPct !== undefined ? { takeProfitPct: Number(patch.takeProfitPct) } : {}),
    ...(Array.isArray(patch.fixedSymbols) && patch.fixedSymbols.length > 0
      ? {
          fixedSymbols: JSON.stringify(
            Array.from(new Set(patch.fixedSymbols.map((s) => String(s).trim()).filter(Boolean)))
          )
        }
      : {}),
    ...(Array.isArray(patch.stockPool) && patch.stockPool.length > 0
      ? {
          stockPool: JSON.stringify(
            Array.from(new Set(patch.stockPool.map((s) => String(s).trim()).filter(Boolean)))
          )
        }
      : {}),
    ...(patch.universeScopeLabel !== undefined
      ? { universeScopeLabel: String(patch.universeScopeLabel).trim() }
      : {}),
    ...(patch.stocksPerRound !== undefined
      ? { stocksPerRound: Math.min(12, Math.max(1, Number(patch.stocksPerRound) || 4)) }
      : {}),
    ...(patch.monitorEnabled !== undefined ? { monitorEnabled: Boolean(patch.monitorEnabled) } : {}),
    ...(patch.monitorIntervalSec !== undefined
      ? { monitorIntervalSec: Math.min(300, Math.max(5, Number(patch.monitorIntervalSec) || 30)) }
      : {}),
    ...(patch.tradingHoursOnly !== undefined
      ? { tradingHoursOnly: Boolean(patch.tradingHoursOnly) }
      : {}),
    ...(patch.triggerMode !== undefined &&
    ['hybrid', 'interval', 'alert', 'manual'].includes(patch.triggerMode)
      ? { triggerMode: patch.triggerMode }
      : {}),
    ...(patch.decisionIntervalMin !== undefined
      ? { decisionIntervalMin: Math.min(240, Math.max(1, Number(patch.decisionIntervalMin) || 30)) }
      : {}),
    ...(patch.alertPriceChangePct !== undefined
      ? { alertPriceChangePct: Math.min(15, Math.max(0.2, Number(patch.alertPriceChangePct) || 2.0)) }
      : {}),
    ...(patch.alertTriggerOnStopTake !== undefined
      ? { alertTriggerOnStopTake: Boolean(patch.alertTriggerOnStopTake) }
      : {}),
    ...(patch.alertCooldownMin !== undefined
      ? { alertCooldownMin: Math.min(120, Math.max(1, Number(patch.alertCooldownMin) || 10)) }
      : {}),
    ...(patch.autoUseStrictLLM !== undefined
      ? { autoUseStrictLLM: Boolean(patch.autoUseStrictLLM) }
      : {})
  });

  return serializeStrategy(row);
}
