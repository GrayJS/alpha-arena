# Docker Compose 一键部署指南（v1.1）

本文档说明如何使用 Docker Compose 快速部署 **Alpha Arena · A股版**（PostgreSQL + 后端 API + 前端 Nginx）。

## 环境要求

- Docker >= 20.10
- Docker Compose >= 2.0

## 快速部署

```bash
# 1. 复制环境变量配置模板
cp env.docker.example .env

# 2. 按需编辑 .env（设置 JWT_SECRET，以及要启用的 LLM API Key）

# 3. 构建并后台启动全部服务
docker compose up -d --build

# 4. 查看运行日志
docker compose logs -f backend
```

## 服务端口与健康检查

- **前端终端**：http://localhost
- **后端 API**：http://localhost:3000/api
- **健康检查**：http://localhost:3000/health
- **PostgreSQL 数据持久化**：自动挂载在项目根目录 `./data/postgres`

## 开发模式容器热重载

```bash
docker compose -f docker-compose.dev.yml up --build
```
开发模式前端运行在 `http://localhost:5173`，后端运行在 `http://localhost:3000`。

## 常用运维命令

```bash
# 重启后端（修改 .env 中的 LLM 开关或 Key 后）
docker compose restart backend

# 重置数据库并重新基于真实 90 日 A 股/ETF K 线建账
docker compose exec backend npm run db:reset

# 停止并保留数据卷
docker compose down
```
