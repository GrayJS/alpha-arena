# 数据库架构与配置说明（v1.1）

本项目采用 **Sequelize ORM**，生产环境与 Docker 默认使用 **PostgreSQL 15+**，本地开发同时支持零配置的 **SQLite** 模式（`DB_DIALECT=sqlite`）。

## 数据库连接配置

在 `backend/.env` 中配置：

```env
# 方式 A：PostgreSQL（默认）
DB_DIALECT=postgres
DB_HOST=localhost
DB_PORT=5432
DB_NAME=alpha_arena
DB_USER=postgres
DB_PASSWORD=your_password

# 方式 B：本地零配置 SQLite（免安装数据库服务）
# DB_DIALECT=sqlite
# DB_STORAGE=./data/alpha_arena.sqlite
```

后端启动时会自动执行 [models/index.ts](../backend/src/models/index.ts) 中的 `ensureSchemaUpToDate()`：创建缺失的新表，并对已有旧表幂等补充新增列，避免破坏已有数据。

---

## 核心数据表（共 8 张）

### 1. `arena_strategies` — 全局统一竞技策略与盘中监听配置表
控制变量核心表，所有参赛大模型共享当前激活（`isActive = true`）的一条策略与监听配置。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键 |
| name / description | STRING / TEXT | 策略名称与说明 |
| selectionMode | STRING(20) | 交易模式：`fixed`（指定标的一致交易）/ `universe`（给定范围自主选股） |
| systemPrompt | TEXT | 全员共享的系统策略提示词 |
| riskProfile | STRING(20) | 统一风控档位（conservative / moderate / aggressive） |
| initialCapital | DECIMAL(15,2) | 统一初始资金（默认 `1000000`） |
| maxSingleWeight / maxPositions / cashBuffer | DECIMAL / INT | 单票仓位上限、最大持股数、最低现金留存 |
| stopLossPct / takeProfitPct | DECIMAL(6,2) | 统一止损线（默认 `-8%`）与止盈线（默认 `+15%`） |
| fixedSymbols / stockPool | TEXT (JSON) | 模式一指定股票/ETF代码列表、模式二候选范围列表 |
| universeScopeLabel / stocksPerRound | STRING / INT | 范围描述、模式二每轮自选标的上限 |
| monitorEnabled / monitorIntervalSec / tradingHoursOnly | BOOL / INT | 盘中自动监听开关（默认 `true`）、轮询间隔（默认 `30s`）、是否仅交易时段 |
| triggerMode / decisionIntervalMin | STRING / INT | 触发方式（`hybrid` / `interval` / `alert` / `manual`）、定时决策间隔（默认 `30` 分） |
| alertPriceChangePct / alertTriggerOnStopTake / alertCooldownMin | DECIMAL / BOOL / INT | 异动涨跌幅阈值（默认 `2.0%`）、止盈止损自动唤醒、冷却时间（默认 `10` 分） |
| autoUseStrictLLM | BOOLEAN | 自动触发回合是否仅调用已配置 Key 的真实 LLM |

### 2. `models` — 参赛 AI 模型表
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键 |
| name | STRING(100) | 显示名称（如 `DeepSeek-V4-Pro`、`Gemini 4 Neon`） |
| provider / modelName / algorithm | STRING | 提供商、官方或自定义 Model ID、`provider:modelName` |
| color | STRING(20) | 收益曲线主题色 |
| initialCapital / riskProfile | DECIMAL / ENUM | 初始资金、风控档位（随统一策略同步） |
| systemPrompt / description | TEXT | 可选备注与提示词 |
| userId | INTEGER | 所属用户 ID（可空） |
| isActive | BOOLEAN | 是否参战 |

### 3. `positions` — 当前持仓表（含 A 股 T+1 可卖股数）
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键 |
| modelId | INTEGER | 模型 ID（与 `stockCode` 建联合唯一索引） |
| stockCode / stockName | STRING | 股票或场内 ETF 代码与名称 |
| volume / availableVolume | INTEGER | 总持股（份）数 / **T+1 可卖股（份）数** |
| avgCost / currentPrice | DECIMAL(12,4) | 持仓均价（含费） / 最新实时价 |
| marketValue / unrealizedPnl / unrealizedPnlPercent | DECIMAL | 最新市值、浮动盈亏（元）与浮盈亏率（%） |
| buyDate / lastTradeDate | DATEONLY | 首次建仓日期 / 最近买入日期（用于 T+1 次日解锁） |

### 4. `trades` — 模拟成交明细表
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键 |
| modelId | INTEGER | 模型 ID |
| stockCode / stockName / action | STRING / ENUM | 标的代码、名称、方向（`buy` / `sell`） |
| price / volume / amount | DECIMAL / INT | 成交价、数量（100 股整手）、成交额 |
| commission / stampTax / totalFee | DECIMAL(12,2) | 佣金、印花税（场内 ETF 为 `0`）、总费用 |
| pnl / pnlPercent / holdingDays | DECIMAL / INT | 卖出净盈亏（扣费后）、盈亏率（%）、持仓天数 |
| decisionLogId / reason | INTEGER / STRING | 关联 `decision_logs.id` 与决策理由摘要 |
| date | DATEONLY | 成交日期 |

### 5. `decision_logs` — AI 决策推理日志表（ModelChat）
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键 |
| modelId / date | INTEGER / DATEONLY | 模型 ID、决策日期 |
| stockCode / stockName | STRING | 研判标的代码与名称 |
| action / confidence / targetPrice / suggestedWeight | STRING / INT / DECIMAL | 动作（`buy/sell/hold`）、信心度（0-100）、目标价、建议仓位 |
| reasoning | TEXT | 完整中文分析逻辑 |
| executed / executionNote | BOOLEAN / STRING | 是否撮合成交及执行结果（如 T+1 限制 / 资金不足 / 成交明细） |
| source | STRING(24) | 决策来源：`llm`（真实大模型）或 `quant_fallback`（本地演示引擎） |
| selectionMode / strategyName / latencyMs | STRING / INT | 决策时模式（`fixed/universe`）、统一策略名、耗时（ms） |

### 6. `accounts` — 账户每日净值快照表
存储每个模型每日盯市结算后的 `nav`、`navChange`、`navChangePercent`、`totalAssets`、`cash`、`positions`、`date`。

### 7. `markets` — A 股 / ETF / 指数历史日线表
存储 `stockCode`（指数带后缀如 `000001.SH`，股票/ETF 为 6 位代码如 `600519`、`510300`）、`open/close/high/low/volume/amount/change/changePercent/date`，建立 `(stockCode, date)` 唯一索引。

### 8. `users` — 用户认证表
存储 `username`、`email`、`passwordHash`（bcrypt）、`role`（`user/admin`）。

---

## 重置与备份

```bash
# 全量重建表结构并基于真实 90 日 A 股/ETF K 线重新初始化
cd backend
npm run db:reset

# PostgreSQL 备份与恢复
pg_dump -U postgres alpha_arena > backup_$(date +%Y%m%d).sql
psql -U postgres alpha_arena < backup_20261214.sql
```
