---
description: "Web 客户端的原生 REBAR 界面：决策轨迹流程图、确认门按钮、被引用的来源、排版后的数学与代码结果，以及 Host 自有页面的 Dashboard。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-rebar

[English](README.md) | 中文

## 概述

Web 客户端的原生 REBAR 界面。在对话记录中，它把决策轨迹画成流程图并放在其概括的思考旁边，将确认门按钮和被引用的来源放在同一条推理通道上，并排版数学与代码工具的结果。在对话记录之外，它增加一个 Dashboard，为每个 Host 界面提供一个可寻址页面，另有工具面板、自动联网开关和确认门 chip。随附的 Web 组合已挂载它；希望使用通用客户端渲染的部署可以去掉该行。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与暂缓事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

随附的 `web-app` bundle 已挂载该行，因此正常的 Web 或 Desktop 启动无需安装或启用。本包是客户端插件：它渲染 Host 与 REBAR 引擎已经产生的内容，不注册任何面向模型的工具、提示词或 Session 事件。

### 何时选择它

当读者使用 REBAR 模型并希望原生渲染其 trace、确认门、记录与工具页面时，保留该行。当部署希望使用通用客户端渲染，或本地引擎不可达时，去掉它：Dashboard 页面会读到空数据，代理会返回带所尝试 origin 的 `502`，而不是编造数据。

### 最小配置

该行不接受配置。它的两个运行时开关是 Host 半读取的环境变量：

| 字段 | 默认值 | 含义 |
|---|---|---|
| `REBAR_ORGAN_ORIGIN` | `http://127.0.0.1:8791` | `/v1/rebar` Dashboard 代理所转发的本地 REBAR 引擎 origin。 |

### 组织 API 契约

组织页面和工作区切换器通过同一个 `/v1/rebar` 代理调用下面的路径。它们是 REBAR 引擎自己的组织接口，而不是本包创建的路由：不提供这些接口的引擎会回答 `404`、`405` 或 `501`，此时界面会说明该接口未部署，同时仍显示 `GET /v1/rebar/records` 携带的身份信息。

| 方法 | 路径 | 请求体 | 应答 |
|---|---|---|---|
| `GET` | `/v1/rebar/me` | — | `{ user, admin, profile: { id, display_name, email }, onboarding, orgs: [{ id, name, role, join_mode, members, created }] }` |
| `GET` | `/v1/rebar/orgs` | — | `{ orgs: [...] }`，平台管理员用 `?all=1` 可读全部组织 |
| `POST` | `/v1/rebar/orgs` | `{ name, slug? }` | `{ org }` |
| `GET` | `/v1/rebar/orgs/:org` | — | `{ org, role, members }` |
| `POST` | `/v1/rebar/orgs/:org` | `{ name?, join_mode? }` 或 `{ delete: true }` | `{ org }` 或 `{ deleted: true }` |
| `GET` | `/v1/rebar/orgs/:org/members` | — | `{ members: [{ user, role, joined, invited_by }], count }` |
| `POST` | `/v1/rebar/orgs/:org/members` | `{ action: 'add' \| 'remove' \| 'role', user, role? }` | `{ member, role }` 或 `{ removed }` |
| `GET` | `/v1/rebar/orgs/:org/invites` | — | `{ invites: [{ id, prefix, role, email, created, expires, max_uses, uses, revoked }] }` |
| `POST` | `/v1/rebar/orgs/:org/invites` | `{ action: 'create', role, email?, expires_days?, max_uses? }` 或 `{ action: 'revoke', id }` | `{ id, code, expires, ... }` 或 `{ revoked }` |
| `POST` | `/v1/rebar/invites/accept` | `{ code }` | `{ org, user, role }` |
| `GET` | `/v1/rebar/orgs/:org/settings` | — | `{ settings, windows, caps, defaults, quota, join_mode, role }` |
| `POST` | `/v1/rebar/orgs/:org/settings` | `{ caps: { attention_window?, doc_context_window?, ... }, join_mode?, quota? }` | 再次返回设置报告 |
| `GET` | `/v1/rebar/users` | — | `{ users: [{ id, name, email, role, status, orgs }] }`（仅平台管理员） |

`401` 表示浏览器没有提供被接受的身份，`403` 表示人已识别但不允许该操作，`5xx` 是真正的失败，应重试。客户端刻意宽容对待应答信封（`settings` 或裸报告、`org` 或裸行），但对它写入的值严格：引擎没有提供的 attention 或 document 值会在请求前被拒绝，引擎不认识的 cap 名称会以引擎自己的拒绝返回。

每个路径都可在运行时配置：部署可以在 bundle 启动前设置 `window.__REBAR_ORG_API__`，嵌入方或测试可以调用 `configureOrgApi`。默认值以 `DEFAULT_ORG_ENDPOINTS` 导出。

一次读取或一轮对话属于哪个工作区是按请求决定的，而不是服务器状态：dashboard 把选中的组织存在 `dsh.rebar.org`，把组织模式开关存在 `dsh.rebar.scope`；选中共享侧时，它会为 records、memory 和 capabilities 读取发送 `X-Rebar-Org: <org>`（聊天轮次接受同一个 header，或 body 中的 `org` 字段，但两者取值不同时不能同时给出：那是 `400`，因为静默选择其一会在调用者并非本意的工作区运行该轮次）。因此选择工作区或切换模式只改变这个浏览器接下来请求什么；引擎会检查成员资格，并以 `403` 拒绝非成员。

已发布的 `packages/bundle/web-app/cordis.patch.yml` 中的行就是完整挂载：

```yaml
- id: ui-rebar
  name: '@deepseek-ai/dsh-client-ui-rebar'
```

-----

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

本包有两个半。Host 半（`src/index.ts`）通过 `llm-pi-ai/request-headers` waterfall 为 `rebar` 提供方上的调用加上 Session id header（`X-Session-Id`），让引擎按对话保留一份 turn log，而不是对第一条用户消息做哈希。同一个半把 `/v1/rebar` 注册为匿名前缀路由，将 Dashboard 请求转发到引擎 origin，中继应答，并把不可达或静默的引擎变成 `502` JSON 应答，而不是永不结束的请求。

浏览器半（`src/client/index.ts`）注册的是 slot 而不是自带逻辑的页面：推理正文渲染 trace，每个数学与代码工具获得一个有类型的行，`diagram` 与 `mermaid` fence 渲染为图表，确认门 chip 挂在轮次页脚，自动联网开关与工具面板位于输入区，Dashboard 占据主面板并带有侧栏入口与 hash 路由。Dashboard 页面（`Pages*.tsx`）通过 remote 与 organ 代理直接读取 Host 界面；页面从不向模型提问。

| 区域 | 文件 |
|---|---|
| Host 标记与 organ 代理 | [`src/index.ts`](src/index.ts) |
| slot 注册与路由 | [`src/client/index.ts`](src/client/index.ts), [`src/client/pagesRoute.ts`](src/client/pagesRoute.ts) |
| trace 与推理渲染 | [`src/client/RebarTraceBody.tsx`](src/client/RebarTraceBody.tsx), [`src/client/trace.ts`](src/client/trace.ts), [`src/client/shape.ts`](src/client/shape.ts) |
| 确认门与确认状态 | [`src/client/GateChip.tsx`](src/client/GateChip.tsx), [`src/client/gateState.ts`](src/client/gateState.ts), [`src/client/gateAnswer.ts`](src/client/gateAnswer.ts) |
| 数学与代码工具行 | [`src/client/MathToolView.tsx`](src/client/MathToolView.tsx), [`src/client/CodeToolView.tsx`](src/client/CodeToolView.tsx), [`src/client/mathResult.ts`](src/client/mathResult.ts), [`src/client/codeResult.ts`](src/client/codeResult.ts) |
| Dashboard 页面 | [`src/client/RebarPages.tsx`](src/client/RebarPages.tsx), [`src/client/PagesHub.tsx`](src/client/PagesHub.tsx), [`src/client/organ.ts`](src/client/organ.ts) |
| 组织与身份 | [`src/client/PagesOrg.tsx`](src/client/PagesOrg.tsx), [`src/client/OrgMembers.tsx`](src/client/OrgMembers.tsx), [`src/client/OrgSettings.tsx`](src/client/OrgSettings.tsx), [`src/client/WorkspaceSwitcher.tsx`](src/client/WorkspaceSwitcher.tsx), [`src/client/orgApi.ts`](src/client/orgApi.ts), [`src/client/orgScope.ts`](src/client/orgScope.ts), [`src/client/useOrg.ts`](src/client/useOrg.ts) |
| 输入区控件 | [`src/client/RebarTools.tsx`](src/client/RebarTools.tsx), [`src/client/tools.ts`](src/client/tools.ts), [`src/client/AutoWebChip.tsx`](src/client/AutoWebChip.tsx) |

测试位于 `tests/`，在 client 与 host 的 Vitest 工程中运行：确认门状态与应答、标签、数学结果渲染、organ 代理、页面路由、slot 注册以及 Session 标记。

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [ui-chat](../ui-chat/README.zh.md) — 本插件所占据的 Chat 推理正文与轮次页脚。
- [ui-conversation](../ui-conversation/README.zh.md) — 确认门应答注册时所依赖的对话事件与消息投影。
- [ui-tool](../ui-tool/README.zh.md) — 数学与代码视图所扩展的工具行注册表。
- [ui-renderer](../ui-renderer/README.zh.md) — fence 注册背后的 Markdown 渲染器。
- [Web 客户端架构](../../../docs/subsystems/web-client.zh.md) — 浏览器插件行如何加载并注册 slot。
- [工具目录](../../../docs/tool-catalog.zh.md) — 面板条目可以触达的随附工具。

-----

<a id="model-experience"></a>
## 模型体验

无，因为本包只在浏览器中渲染 REBAR 的结果、trace、确认门与 Host 页面，不注册任何工具、提示词区段或 Session 事件。

#### KV Cache 影响

无；本包不组装也不发送提供方请求。

## 已知限制与暂缓事项

<a id="known-limitations-and-deferred-work"></a>

这些限制是当前的包约束，不是任务清单。

- **工具面板落后于注册表** — `src/client/tools.ts` 只镜像了 `tools_registry.json` 中 27 个记录工具里的 15 个，因此较新的 archive 没有现成示例，直到每个短语都对运行中的模型验证过。
- **Dashboard 页面需要本地引擎** — 每个页面都通过 `/v1/rebar` 读取，因此引擎宕机或静默时只显示代理的 `502`，没有数据。
- **组织管理需要提供该接口的引擎** — 上面的契约是预期，而不是本包实现的；没有它时页面会说明状态，并保留 records 身份。
- **仅限 Web 平台** — 客户端声明为 `platform: web`；非浏览器客户端没有这些注册所需的 slot 界面。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
