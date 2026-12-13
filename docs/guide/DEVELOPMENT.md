# 开发指南（Alpha Arena · A股版 v1.1）

## 目录结构

```text
alpha-arena/
├── backend/                     # Node.js + Express + TypeScript + Sequelize
│   └── src/
│       ├── config/              # database.ts（PG/SQLite双支持）、aiProviders.ts（2026-12多LLM）
│       ├── controllers/         # Arena / Leaderboard / Model / Account / Trade
│       ├── middleware/          # JWT auth.ts、errorHandler.ts
│       ├── models/              # 8张表（含 arena_strategies / positions / decision_logs / users）
│       ├── routes/              # strategy / monitor(SSE) / arena / backtest / models / ai / markets / auth
│       ├── scheduler/           # tasks.ts（默认启动盘中监听 + 15:10/15:30 收盘任务）
│       ├── seeders/             # seedData.ts（默认统一策略 + 5个纯LLM旗舰选手 + 演示账号）
│       └── services/
│           ├── ai/              # OpenAICompatibleProvider / QuantFallbackEngine / BaseAIService
│           ├── dataSource.ts    # 腾讯免积分真实A股+ETF行情与90日K线 + Tushare备选
│           ├── strategyService.ts # 全局统一策略与双模式管理
│           ├── tradingEngine.ts # A股+ETF仿真撮合引擎（T+1 / 100股整手 / 费率 / 盯市）
│           ├── marketMonitor.ts # 盘中自动监听、异动告警与 SSE 实时推送
│           ├── backtestEngine.ts # 高速历史回测与逐日回放引擎
│           └── tradeCalculator.ts # 费用、夏普比率、回撤、胜率、盈亏比、Alpha
├── frontend/                    # React 18 + TypeScript + Vite + Ant Design 5 + Recharts + Zustand
│   └── src/
│       ├── components/          # Layout / MarketIndices / MonitorStatusBar / NavChart / LiveFeedPanel / StrategyConfigDrawer / DecisionComparisonMatrix / AuthModal
│       ├── pages/               # HomePage / LeaderboardPage / ModelDetailPage / ModelsPage / ReplayPage
│       ├── services/            # 统一 API 客户端与业务服务
│       ├── stores/              # authStore.ts
│       ├── types/               # arena.ts
│       └── utils/               # format.ts（A股红涨绿跌格式化 + CSV 导出）
├── database/                    # 数据库表结构说明
└── docs/                        # 精简后的活跃文档中心
```

## 常用开发命令

```powershell
# 全量构建校验（前后端 TypeScript 编译 + Vite 打包）
npm run build

# 零配置 SQLite 启动后端（Windows PowerShell）
cd backend; npm run build; $env:DB_DIALECT='sqlite'; node dist/index.js

# 启动前端热更新（端口 5173，已配置 /api 代理至 3000）
npm run dev:frontend

# 重置数据库并按真实 90 日 K 线重新初始化
cd backend; npm run db:reset
```

## 核心开发约定

1. **A 股色彩语义**：全站统一遵守中国股市惯例——**红涨绿跌**（`#d92d20` 上涨/盈利，`#079455` 下跌/亏损）。
2. **控制变量原则**：所有参赛 LLM 统一继承 `arena_strategies` 当前生效的策略 Prompt、风控上限与选股模式，不在单模型层面硬编码差异策略。
3. **环境变量懒加载**：新增外部服务配置时在函数内按需读取 `process.env`，严禁在日志中输出明文 API Key 或 Token。
4. **表结构变更**：向已有表加列时在 `backend/src/models/index.ts` 的 `ensureSchemaUpToDate()` 中补充幂等 `safeAddColumn`，兼容 PostgreSQL 与 SQLite。
