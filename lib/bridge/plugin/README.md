# dsh-rig-bridge

装进实验室 profile 的进程内小桥插件，供宿主通过 HTTP 与实验室里的 `ctx.agents` 通信。

## 版本

当前源码版本：`0.0.3`。

## 端点

| 方法与路径 | 说明 |
| --- | --- |
| `GET /bridge/health` | 返回 `{ ok: true, v }` |
| `GET /bridge/shape` | 返回 `ctx.agents` 方法形状与活会话列表 |
| `GET /bridge/events?sessionId=&limit=` | 拉取会话最近事件（默认 `rig-bridge`，上限 200 条） |
| `POST /bridge/send` | `{ sessionId?, text, cwd?, preset?, wait?, timeoutMs? }` — 创建或恢复会话，必要时在 `followup` 前选 preset，再投递用户消息 |

## `preset` 说明（0.0.3）

- 传了非空 `preset` 时，在 `agent.followup(...)` **之前**调用 `ctx.get('agentPresets').select(agent, preset)`。
- 恢复磁盘会话时（`/bridge/send` 与 `/bridge/events`），通过 `agents.resume({ resumeSessionId, setup })` 在 `setup` 中读取原会话的 `agentPreset` 元数据或事件并调用 `agentPresets.mount` 重挂预设。
- 该接口只接受尚未开过轮次的会话；若已锁定（如 `agent-preset/locked`）或 `agentPresets` 未就绪，原样返回 `409` 且不投递消息。
- 注意：`plugin_lab action='bridge'` 默认从已安装的 `dsh-rig` 包目录安装桥插件；本地未发版改动需用 `file:` 路径显式安装并重启实验室。
