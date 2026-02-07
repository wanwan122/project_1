# AI 狼人杀（OpenAI 兼容 API）

一个可自建部署的 AI + 人类混合狼人杀 Web 应用，支持白名单登录、房间创建、添加 AI、自动主持与严格判定，数据使用 JSONL 轻量存储。

## 功能概览
- 白名单登录（仅允许指定用户）
- 房间创建 / 加入 / 添加 AI
- 自动主持：夜晚行动、白天投票、胜负判定
- SSE 实时事件流
- OpenAI Chat Completions 兼容调用
- AI 人格与长期画像记忆（按人格 + 模型存储）

## 快速开始
```bash
npm install
npm run dev
```
访问 `http://localhost:3000`。

## 环境变量
建议在 `.env.local` 中配置：

```bash
SESSION_SECRET=替换为复杂随机值
AUTH_USERS=wanwan:wanwan1212,cheryl:wanwan1212
ADMIN_USERS=wanwan,cheryl
OPENAI_API_KEY=你的key
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL_DEFAULT=gpt-4o-mini
```

说明：
- `AUTH_USERS` 支持两种格式：
  - `username:password` 逗号分隔
  - JSON 数组：`[{"username":"wanwan","password":"wanwan1212"}]`
- `ADMIN_USERS` 为空时，默认所有白名单用户都有管理权限。
- 不设置 `AUTH_USERS` 时，默认用户为 `wanwan` 和 `cheryl`，密码均为 `wanwan1212`。

## 数据目录
- `data/rooms.jsonl`：房间记录
- `data/games/<gameId>/events.jsonl`：对局事件
- `data/games/<gameId>/state.json`：对局状态快照
- `data/personas.json`：预置人格
- `data/memory/<personaId>__<model>.jsonl`：长期画像记忆

## 常见问题
- 如果无法登录，请检查 `AUTH_USERS` 与 `SESSION_SECRET`。
- 如果 AI 没有回应，请检查 `OPENAI_API_KEY` 是否正确。
