# Alpha Arena · A股版（AI 量化同策略竞技终端 v1.1）

一个面向 **中国 A 股与场内 ETF 市场** 的 AI 大模型实盘量化竞技与对比平台（灵感源自 [nof1.ai](https://nof1.ai/)）。

**核心产品定位**：通过严格控制变量（全员共享同一套策略 Prompt、初始资金、交易规则与实时行情），只改变底层大模型，实时观察并量化对比不同 LLM 在相同策略下的决策分歧与真实收益差距。

---

## 核心特性

### 1. 同策略控制变量 & 双实时交易模式（股票 + 场内 ETF）
- **全局统一策略（`ArenaStrategy`）**：全员共享同一份 `System Prompt`、初始资金（默认 `¥1,000,000`）、单标的仓位上限、最大持股数与止盈止损纪律，支持一键套用策略模板或自定义编辑，支持清零至 Day 0 全新开赛。
- **模式一：`指定标的一致交易（fixed）`**：自由指定股票或场内 ETF（内置 18 只核心标的 + 支持输入任意 6 位代码实时查价并自动补齐 90 日 K 线），所有参赛模型对**完全相同的标的**实时研判买卖并撮合，纯粹对比择时与仓位能力。
- **模式二：`给定范围自主选股（universe）`**：划定候选范围（全市场股票+ETF / 仅个股 / 仅场内 ETF / 科技 AI / 蓝筹稳健 / 自定义池），每轮将全范围实时行情与技术指标喂给各模型，由**模型自主选股并下单**，综合检验「选股 + 择时」收益差距。
- **同策略多模型决策对比矩阵**：将最新一轮各模型对同一标的的买/卖/观望/未选中结果、信心度、目标价、决策来源与中文推理逻辑并排展示，直观呈现共识与多空分歧。

### 2. 默认开启：盘中自动监听 + 前端可配置定时/异动双触发
- **盘中实时行情监听（默认启动）**：精准识别北京时间 A 股交易时段（`09:30–11:30`、`13:00–15:00`），默认每 **30 秒** 自动拉取免费实时行情并更新持仓浮盈亏（不消耗 LLM Token）；盘后/周末自动休市待机，也支持在前端关闭「仅交易时段」随时实测。
- **4 种前端热切换触发方式**（默认 `hybrid` 双触发）：
  - **定时 + 异动双触发（默认）**：盘中定时周期触发（默认每 30 分钟，可选 `5/15/30/60/120 分钟`）+ 价格波动超阈值（默认 `±2.0%`）或可卖持仓触及止盈/止损线时立即唤醒触发（内置防抖冷却，默认 10 分钟）；
  - **仅定时触发** / **仅异动触发（最省 Token）** / **仅监听行情（AI 手动触发）**。
- **SSE 实时推送（`/api/monitor/stream`）**：行情刷新、异动告警与自动回合完成即时推送前端免刷新更新。
- **收盘自动结算**：每个交易日 `15:10` 自动同步收盘日线，`15:30` 全量盯市结算当日净值。

### 3. 免积分真实 A 股 & 场内 ETF 行情 + 真实撮合规则
- 默认接入腾讯财经免积分公开接口，实时获取四大指数（上证、深证、创业板、沪深300）、A 股个股与场内 ETF 最新价及近 90 日前复权日线 K 线；同时兼容 Tushare Pro 作为可选源。
- 严格遵守 A 股与场内 ETF 实盘规则：**T+1 锁仓解锁**、**100 股/份整数手**、双边万 2.5 佣金（最低 ¥5）、股票卖出万 5 印花税（**场内 ETF 免征印花税**），并与 `上证指数 Buy & Hold` 实时对比超额 Alpha、年化夏普比率、最大回撤、平仓胜率与盈亏比。

### 4. 多 LLM 统一接入（2026-12 最新模型清单 + 自由手动输入）
- 统一采用 OpenAI 兼容协议接入 **硅基流动（SiliconFlow）**、**阿里云百炼（DashScope）**、**DeepSeek 官方**、**OpenAI / Claude / OpenRouter / Ollama 兼容网关**、**Google Gemini**。
- 内置 2026 年 12 月最新官方旗舰模型清单（`DeepSeek-V4-Pro`、`DeepSeek-V4.1-Flash`、`qwen4-max`、`qwen3.7-plus`、`gpt-6.3-astra`、`claude-opus-5-5`、`gemini-4-carbon`、`gemini-4-neon` 等），前端支持**下拉点选 + 自由手动输入任意 Model ID**。
- 支持「仅跑真实 LLM」开关与本地零 Token 演示回退模式，页面清晰标识每条决策来源（`LLM` vs `演示`）。

---

## 技术栈

- **前端**：React 18 + TypeScript + Vite + Ant Design 5 + Recharts + Zustand + Axios + EventSource (SSE)
- **后端**：Node.js + Express + TypeScript + Sequelize（支持 **PostgreSQL** 与零配置本地开发 **SQLite**）+ node-cron + Winston + JWT + bcryptjs
- **数据源**：腾讯财经免积分实时/历史行情接口（主源）+ Tushare Pro（可选备选）

---

## 快速开始

### 方式一：本地零配置秒启（SQLite 开发模式，推荐快速体验）

```powershell
# 1. 安装依赖
npm run install:all

# 2. 复制环境变量（无需修改即可零 Token 启动体验）
Copy-Item backend\env.example backend\.env

# 3. 编译并启动后端（使用内置 SQLite，无需先安装配置 PostgreSQL）
cd backend
npm run build
$env:DB_DIALECT='sqlite'; node dist/index.js
```

新开一个终端启动前端：

```powershell
npm run dev:frontend
```

### 方式二：PostgreSQL 本地开发

确保 PostgreSQL 已创建 `alpha_arena` 数据库并在 `backend/.env` 中配置好 `DB_PASSWORD`（`DB_DIALECT=postgres`），然后一键启动：

```powershell
npm run dev
```

### 方式三：Docker 一键部署

```bash
Copy-Item env.docker.example .env
docker compose up -d --build
```

### 访问入口

- **前端终端**：http://localhost:5173（Docker 部署为 http://localhost ）
- **后端 API**：http://localhost:3000/api
- **健康检查**：http://localhost:3000/health
- **内置演示账号**：`demo@alpha-arena.cn` / `demo123456`

---

## 核心 API 速览

| 模块 | 接口 | 说明 |
|------|------|------|
| 统一策略 | `GET / PUT /api/strategy` | 读取与热更新统一策略、双模式、股票/ETF 池及盘中监听频率 |
| 标的查询 | `POST /api/strategy/lookup-symbol` | 实时查询任意 6 位股票/ETF 现价并补齐 90 日真实 K 线 |
| 重置开赛 | `POST /api/strategy/reset-arena` | 清零至 Day 0 纯实盘开赛，或按当前策略重跑 90 日真实 K 线 |
| 盘中监听 | `GET /api/monitor/status` / `GET /api/monitor/stream` | 监听状态、SSE 实时推送、`POST /toggle` 启停、`POST /poll-now` 立即扫盘 |
| 实盘竞技 | `GET /api/arena/overview` / `POST /api/arena/run-round` | 首页聚合数据（含多模型决策对比矩阵）与手动触发一轮实时研判 |
| 历史回放 | `POST /api/backtest/run` | 基于历史 K 线高速回测并返回帧级回放数据 |
| 排行榜 | `GET /api/leaderboard` / `/top` | 多周期/风控排序、Sparkline 走势、Alpha、夏普、回撤与盈亏比 |
| 模型管理 | `GET / POST / PUT / PATCH / DELETE /api/models` | 参赛 LLM 增删改与参战开关 |
| AI 服务 | `GET /api/ai/providers` / `POST /api/ai/analyze` | 提供商就绪状态查询与单标的 AI 实时诊股 |
| 市场行情 | `GET /api/markets/indices` / `/stocks` / `/benchmark` | 实时指数、股票/ETF 池行情与上证基准曲线 |
| 用户认证 | `POST /api/auth/register` / `/login` / `GET /me` | JWT 注册登录与身份校验 |

---

## 更多文档

- [文档中心索引](docs/README.md)
- [启动指南（SQLite / PostgreSQL）](docs/guide/START.md) & [Docker 部署指南](docs/guide/DOCKER_DEPLOYMENT.md)
- [API 完整使用示例](docs/api/API使用示例.md)
- [AI 模型配置完整指南](docs/ai/AI模型配置完整指南.md)
- [行情数据源说明](docs/guide/TUSHARE_SETUP.md)
- [数据库表结构说明](database/README.md)
- [项目当前状态](docs/project/PROJECT_STATUS.md)

## 许可证

MIT — 仅供量化研究与 AI 模型评测交流使用，不构成任何投资建议。
