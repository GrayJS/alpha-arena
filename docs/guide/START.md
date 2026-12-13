# 启动指南（Alpha Arena · A股版 v1.1）

本文档介绍如何在本地快速启动并运行 Alpha Arena · A股版。

---

## 方式一：本地零配置秒启（SQLite 模式，最快捷）

不需要先安装或配置 PostgreSQL，直接用内置 SQLite 文件即可完整运行全部功能（真实 A 股/ETF 行情、盘中自动监听、SSE 推送、回测回放）：

```powershell
# 1. 安装依赖（首次运行）
npm run install:all

# 2. 复制后端环境变量模板
Copy-Item backend\env.example backend\.env

# 3. 编译并启动后端（终端 1）
cd backend
npm run build
$env:DB_DIALECT='sqlite'; $env:NODE_ENV='development'; node dist/index.js
```

新开终端 2 启动前端：
```powershell
npm run dev:frontend
```

启动后访问 **http://localhost:5173/** 。首次启动会自动从腾讯公开接口拉取近 90 个交易日真实 A 股 + ETF 日线 K 线并初始化 5 个参赛模型及盘中自动监听引擎。

---

## 方式二：使用本地 PostgreSQL 启动

1. 创建数据库：
   ```sql
   CREATE DATABASE alpha_arena;
   ```
2. 编辑 `backend/.env`，填写正确的 `DB_PASSWORD`（`DB_DIALECT=postgres`）。
3. 根目录一键同时启动前后端：
   ```powershell
   npm run dev
   ```

---

## 方式三：Docker Compose 一键部署

```powershell
Copy-Item env.docker.example .env
docker compose up -d --build
```
访问：http://localhost

---

## 内置体验账号与盘中监听提示

- **内置登录账号**：`demo@alpha-arena.cn` / `demo123456`（登录弹窗支持一键填入）。
- **盘中自动监听默认开启**：A 股开盘时段（`09:30–11:30` / `13:00–15:00` 北京时间）每 30 秒自动刷新实时行情，默认采用 `定时(每30分) + 异动(±2%/止盈止损)` 双触发；盘后或周末想测试自动监听，可点首页 **「频率与异动设置」** 临时关闭「仅限 A 股开盘时段」，或点 **「立即扫盘」**。
- **开启真实 LLM 对比**：在 `backend/.env` 中将已配好 Key 的 `SILICONFLOW_ENABLED` / `DASHSCOPE_ENABLED` 等设为 `true`，重启后端，并在策略抽屉点击 **「清零至 Day0 重新开赛」** 即可开启纯净的真实大模型同策略实盘对比。
