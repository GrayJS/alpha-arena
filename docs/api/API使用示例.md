# API 完整使用示例（v1.1）

本文档覆盖 **Alpha Arena · A股版（v1.1）** 后端全部核心接口。

- **Base URL**: `http://localhost:3000/api`
- **健康检查**: `GET http://localhost:3000/health`
- **统一 JSON 响应格式**:
```json
{
  "code": 0,
  "data": {},
  "message": "success"
}
```
> 需要身份信息的写操作可选携带 `Authorization: Bearer <JWT_TOKEN>`。

---

## 1. 全局统一策略 & 双模式 API（`/api/strategy`）

### 获取当前统一策略、预设模板与股票/ETF 目录
```http
GET /api/strategy
```
返回 `strategy`（含 `selectionMode`、`fixedSymbols`、`stockPool`、`systemPrompt` 以及盘中监听与触发频率配置）、`presets`、`scopePresets` 与 `catalog`。

### 热更新统一策略与盘中监听频率（即时生效，无需重启）
```http
PUT /api/strategy
Content-Type: application/json
```
```json
{
  "name": "A股均衡趋势多因子策略（默认基准）",
  "selectionMode": "fixed",
  "fixedSymbols": ["600519", "300750", "510300", "159915"],
  "maxSingleWeight": 0.3,
  "maxPositions": 5,
  "stopLossPct": -8,
  "takeProfitPct": 15,
  "monitorEnabled": true,
  "monitorIntervalSec": 30,
  "tradingHoursOnly": true,
  "triggerMode": "hybrid",
  "decisionIntervalMin": 30,
  "alertPriceChangePct": 2.0,
  "alertTriggerOnStopTake": true,
  "alertCooldownMin": 10,
  "autoUseStrictLLM": false
}
```

### 实时查询任意 6 位股票/场内 ETF 并补齐 90 日真实 K 线
```http
POST /api/strategy/lookup-symbol
Content-Type: application/json

{ "code": "510500" }
```

### 按当前策略重置竞技场账本
```http
POST /api/strategy/reset-arena
Content-Type: application/json

{ "mode": "clean" }
```
- `mode: "clean"`：清空全部历史交易与持仓至 Day 0（全员初始资金、净值 `1.0000`），适合开启真实 LLM 实盘对比；
- `mode: "demo_replay"`：按当前策略与选股模式基于真实历史 K 线重跑 90 日建账。

---

## 2. 盘中自动监听 & SSE 实时推送 API（`/api/monitor`）

### 获取盘中监听状态、交易时段、倒计时与最近日志
```http
GET /api/monitor/status
```

### 暂停 / 恢复盘中自动监听
```http
POST /api/monitor/toggle
Content-Type: application/json

{ "enabled": true }
```

### 立即扫盘（拉取最新实时行情并检测价格/止盈止损异动）
```http
POST /api/monitor/poll-now
Content-Type: application/json

{ "allowTrigger": true }
```

### SSE 实时推送流（前端免刷新同步）
```http
GET /api/monitor/stream
Accept: text/event-stream
```
推送事件：`connected`、`heartbeat`、`config`、`poll`、`alert`、`round_start`、`round_done`。

---

## 3. 实盘竞技聚合与回合 API（`/api/arena`）

### 获取首页实盘总览（指数 + 策略 + 多模型曲线 + 决策对比矩阵 + 成交/ModelChat/持仓）
```http
GET /api/arena/overview?range=all
```
- `range`: `all` | `3m` | `1m` | `1w`

### 手动触发一轮同策略实时 AI 交易
```http
POST /api/arena/run-round
Content-Type: application/json
```
```json
{
  "selectionMode": "fixed",
  "preferLLM": true,
  "strictLLM": false,
  "fetchRealtime": true
}
```
- `selectionMode`: 可省略（默认使用当前全局策略配置），或显式指定 `"fixed"` / `"universe"`；
- `strictLLM`: `true` 时仅运行已在 `.env` 开启有效 API Key 的真实大模型，跳过未启用模型。

### 查询当前持仓 / ModelChat 决策日志
```http
GET /api/arena/positions?modelId=1
GET /api/arena/decisions?modelId=1&action=buy&page=1&pageSize=30
```

---

## 4. 历史回测与动态回放 API（`/api/backtest`）

```http
POST /api/backtest/run
Content-Type: application/json
```
```json
{
  "modelIds": [1, 2, 3, 4, 5],
  "initialCapital": 1000000
}
```
返回逐日回放帧 `frames`（含基准与各模型当日资产/收益率/触发成交）及全区间汇总 `summary`。

---

## 5. 排行榜 API（`/api/leaderboard`）

```http
GET /api/leaderboard?period=total&sortBy=return&sortOrder=desc&riskProfile=all
GET /api/leaderboard/top?limit=5&sortBy=sharpe&sortOrder=desc
```
- `period`: `total` | `3m` | `month` | `week`
- `sortBy`: `return` | `alpha` | `sharpe` | `winRate` | `drawdown` | `trades`
- 返回包含 `sparkline`（迷你净值序列）、`annualizedReturn`、`alpha`、`profitFactor`、`positionRatio`。

---

## 6. 参赛模型管理 API（`/api/models`）

```http
GET    /api/models?page=1&pageSize=50
GET    /api/models/:id
POST   /api/models
PUT    /api/models/:id
PATCH  /api/models/:id/toggle
DELETE /api/models/:id
```

**创建参赛大模型示例（支持任意官方或自定义 Model ID）**：
```json
{
  "name": "GPT-6.3 Astra",
  "provider": "openai",
  "modelName": "gpt-6.3-astra",
  "color": "#db2777",
  "description": "OpenAI 顶级旗舰模型（自动继承全局统一策略）"
}
```

---

## 7. AI 提供商与在线实时诊股 API（`/api/ai`）

```http
GET  /api/ai/providers
GET  /api/ai/models
POST /api/ai/init       { "modelId": 1 }
POST /api/ai/analyze    { "modelId": 1, "stockCode": "600519", "preferLLM": true }
```
`POST /api/ai/analyze` 会自动拉取该股最新实时价、近 25 日技术指标（MA5/MA20/RSI14）、模型账户持仓与当前全局统一策略 Prompt 输出结构化交易建议。

---

## 8. 行情、账户与交易明细 API

```http
GET  /api/markets/indices
GET  /api/markets/stocks
GET  /api/markets/benchmark?startDate=2026-08-01
POST /api/markets/sync

GET  /api/accounts/:modelId/nav
GET  /api/accounts/compare?modelIds=1,2,3
GET  /api/accounts/:modelId/current

GET  /api/trades?modelId=1&stockCode=510300&action=sell&page=1&pageSize=20
GET  /api/trades/stats/:modelId
```

---

## 9. 用户认证 API（`/api/auth`）

```http
POST /api/auth/register   { "username": "QuantUser", "email": "u@example.com", "password": "******" }
POST /api/auth/login      { "account": "demo@alpha-arena.cn", "password": "demo123456" }
GET  /api/auth/me         (Header: Authorization: Bearer <token>)
```
