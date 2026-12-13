# AI 模型配置完整指南（v1.1 · 2026-12）

本文档汇总 Alpha Arena · A股版的多 LLM 接入配置（3 步快速开始 + 2026 年 12 月最新官方 Model ID 清单 + 双交易模式协议 + 懒加载机制）。

---

## 一、3 步快速开启真实大模型对比

### 1. 编辑 `backend/.env`
只开启你希望参与实盘对比的提供商（均采用统一 OpenAI 兼容协议）：

```env
# 硅基流动 (SiliconFlow)
SILICONFLOW_ENABLED=true
SILICONFLOW_API_KEY=sk-xxxx
SILICONFLOW_BASE_URL=https://api.siliconflow.cn/v1
SILICONFLOW_MODELS=deepseek-ai/DeepSeek-V4-Pro,deepseek-ai/DeepSeek-V4.1-Flash,Qwen/Qwen3.8-27B,zai-org/GLM-5.3,Moonshot AI/Kimi-K3.1-Pro

# 阿里云百炼 (DashScope 兼容模式)
DASHSCOPE_ENABLED=true
DASHSCOPE_API_KEY=sk-yyyy
DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
DASHSCOPE_MODELS=qwen4-max,qwen3.7-plus,qwen3.8-flash,deepseek-v4-pro,glm-5.4

# DeepSeek 官方 / OpenAI & Claude 兼容网关 / Google Gemini（按需开启）
# DEEPSEEK_ENABLED=true / OPENAI_ENABLED=true / GEMINI_ENABLED=true
```

### 2. 在「模型广场」核对状态并增删选手
重启后端后访问 `http://localhost:5173/models`（或 `GET /api/ai/providers`）：
- **真实 API 就绪（绿色）**：开关为 `true` 且 Key 有效；
- **已填 Key · 未启用（橙色）**：Key 已填但 `*_ENABLED=false`（不消耗外部 Token）；
- 点击 **「添加参赛大模型」** 时，Model ID 输入框支持**下拉点选推荐模型 + 自由手动输入任意自定义模型 ID**（如 OpenRouter 路由名或本地 Ollama 模型名）。

### 3. 配置统一策略并清零开赛
在首页点击 **「配置策略 / 标的」**，选好模式一（指定股票/ETF）或模式二（给定范围自主选股）、确认共享 `System Prompt` 与盘中监听频率，点击 **「清零至 Day0 重新开赛」**，并开启 **「仅跑真实 LLM」** 开关，即可开始纯粹的真实大模型同策略实盘对比。

---

## 二、支持提供商与 2026-12 最新 Model ID

后端通过 [OpenAICompatibleProvider.ts](../../backend/src/services/ai/providers/OpenAICompatibleProvider.ts) 统一对接（`POST ${BASE_URL}/chat/completions`，30 秒超时，JSON + 正则双重解析）：

| 提供商 (`provider`) | 默认 `BASE_URL` | 2026-12 推荐 Model ID |
|--------------------|----------------|----------------------|
| `siliconflow`（硅基流动） | `https://api.siliconflow.cn/v1` | `deepseek-ai/DeepSeek-V4-Pro`, `deepseek-ai/DeepSeek-V4.1-Flash`, `Qwen/Qwen3.8-27B`, `Qwen/Qwen3.5-35B-A3B`, `zai-org/GLM-5.3`, `Moonshot AI/Kimi-K3.1-Pro`, `MiniMaxAI/MiniMax-M3.1-Flash` |
| `dashscope`（阿里云百炼） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen4-max`, `qwen3.7-plus`, `qwen3.8-flash`, `qwen3.6-flash`, `deepseek-v4-pro`, `deepseek-v4-flash`, `glm-5.4`, `kimi-k3.1-pro` |
| `deepseek`（DeepSeek 官方） | `https://api.deepseek.com/v1` | `deepseek-v4-pro`, `deepseek-flash` |
| `openai`（OpenAI / Claude / 兼容网关） | `https://api.openai.com/v1`（可改 OpenRouter/OneAPI/Ollama） | `gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-fable-5-2`, `claude-haiku-5-5` |
| `gemini`（Google Gemini） | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-argon`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite` |
| `quant`（内置量化基线） | `local://quant-engine` | `balanced-factor`, `momentum-alpha`, `value-defensive` |

---

## 三、双模式实时决策协议

所有参赛模型共享同一份 `ArenaStrategy.systemPrompt` 与统一风控约束：

- **模式一：`fixed`（指定标的一致交易）**：调用 `analyze(request)`，向每个模型发送相同标的的实时价格、1/5/20 日涨跌幅、MA5/MA20、RSI(14) 与当前持仓（含 T+1 可卖股数），要求返回：
  ```json
  {"action":"buy|sell|hold","confidence":82,"expectedPrice":1660.0,"suggestedWeight":0.25,"reasoning":"中文分析逻辑"}
  ```
- **模式二：`universe`（给定范围自主选股）**：调用 `analyzeUniverse(request)`，单次请求将候选范围内所有股票/ETF 的实时行情指标表与账户持仓输入模型，由模型自主挑选买入/卖出/观察标的：
  ```json
  {"marketView":"盘面判断","decisions":[{"stockCode":"510300","action":"buy","confidence":79,"expectedPrice":4.35,"suggestedWeight":0.25,"reasoning":"选股与交易理由"}]}
  ```

---

## 四、配置机制与回退说明

- **懒加载与零 Key 泄露**：[aiProviders.ts](../../backend/src/config/aiProviders.ts) 每次动态读取 `process.env`，自动过滤占位 Key，并将 `.env` 自定义模型与内置推荐清单合并；`/api/ai/providers` 仅暴露就绪状态，不返回任何密钥。
- **严格 LLM 模式 vs 本地演示回退**：开启 `strictLLM` 时未配置 Key 的模型会被跳过；未开启时则透明回退至 [QuantFallbackEngine.ts](../../backend/src/services/ai/QuantFallbackEngine.ts)，页面明确标示 `LLM` 与 `演示`。
