[English](./README.md) | [简体中文](./README.zh-CN.md)

# Agent Forge

[![MIT License](https://img.shields.io/badge/License-MIT-green)](./LICENSE)
![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6)
![Local-First / SQLite](https://img.shields.io/badge/Local--First-SQLite-003B57)
![Gitea / Codex](https://img.shields.io/badge/Gitea-Codex-609926)

Agent Forge 是一款本地优先的 AI 智能体工作台，面向使用 macOS 的个人开发者。你可以先用它管理待办，再按需接入指定仓库处理 Issue 和评审 Gitea PR，或连接 Lark Agent 使用飞书会话与多引擎编排。

```mermaid
flowchart TD
  W["Web Console (127.0.0.1)"] <-->|HTTP| F["Forge API + Worker"]
  F <-->|State| D[("SQLite · local file")]
  G["Gitea Issues & PRs"] -->|Sync| F
  F <-->|Codex jobs and results| E["Local Agent Engines (Codex / Multi-Engine)"]
  E -->|PRs and reviews| G
  F <-->|Settings and host requests| L["Optional Lark Agent"]
  L <-->|Chats and delegated tasks| E
```

控制台与 API 默认监听本机回环地址。SQLite 是保存在磁盘上的文件。Forge 自带 Codex 后台执行器。可选的 [Lark Agent](https://github.com/One-h/lark-agent) 维护独立的监听进程、引擎目录和数据库，需要单独安装。仓库同步、模型调用和消息投递都可能向本机以外发送数据。

## 启动控制台

准备好 Git、Node.js 24.x 和 npm 10 或更高版本。运行 Codex 任务需要支持 `codex app-server` 的 CLI，先用 `codex login status` 确认登录状态。使用 nvm 时，在克隆后进入仓库，先执行 `nvm install` 或 `nvm use` 再安装依赖。

```bash
git clone https://github.com/One-h/agent-forge.git
cd agent-forge
npm ci
npm run migrate
npm run dev
```

1. 打开 `http://127.0.0.1:4732/settings`，保存工作区根目录，查看环境检查结果。只使用 `/todos` 时可以跳过 Gitea 配置。
2. 访问 `http://127.0.0.1:4731/api/health` 查看 API 和同步配置状态。一次 `npm run dev` 同时启动 API、网页和 Codex 伴随服务，伴随页面位于 `http://127.0.0.1:4734/todos`。端口已被占用时，先确认是否可以复用已有服务。
3. 需要专用 Codex 窗口时，执行 `npm run forge:open`（别名 `npm run codex:open`）。命令会检查组合服务，在 tmux 会话名和端口均空闲时可启动服务。回环 CDP 连接和用户配置见[伴随服务指南](./apps/codex-companion/README.md)。

## 使用 Gitea

在**系统 → 设置 → 连接与仓库**填写 Gitea 地址和用户名，配置凭据，选择仓库并同步。首个地址用于 API，其余地址用于匹配 Git 远端。此处保存的令牌进入 macOS 钥匙串。离开前检查同步间隔，并按需开启对收到的评审请求的自动评审。

- **问题**（`/issues`）。在「自动化」允许 Issue 修复。先启动分析并阅读计划，按提示批准后启动实现。Codex 从工作区根目录运行，可使用其中的 `AGENTS.md`、技能和工作树工具。同仓并行修复可使用独立分支与工作树。Codex 可以通过提交技能或已配置的工具创建 PR，并在结构化结果中返回链接。
- **拉取请求**（`/pulls`）。`review_only` 任务在已有 PR 上发布评审，不创建新分支或 PR。[评审提示词](./prompts/pr-review-job.md)要求首次检查完整差异。复审先核对上次阻塞项，再看上次评审与当前 HEAD 之间的有效增量，按具体风险查阅关联代码。上次结论无法可靠复用时回到完整差异。
- **运行记录**（`/runs`）。核对任务事件、验证证据和实际发布的评论。评审返回 `409` 时，检查是否已有运行中的评审、同一 HEAD 的重复任务，或缺少 HEAD SHA。缺少 SHA 时重新同步。

### 从 Lark Agent 发起 PR 评审

通过已认证的宿主能力 `forge.gitea.review-pr` 发起评审时，`input.issueId` 必须填写已同步 PR 的 **Forge 本地正整数 ID**。在 `GET /api/pulls?scope=all` 中核对仓库和 PR，取对应行的 `id`。直接填写 Gitea PR 编号可能命中另一条本地记录。本地记录不存在时返回 `404`，请重新同步并查询，或对独立 PR 直接使用 `tea-pr-review`。

需要支持重试时，首次宿主请求就在 `x-lark-request-id` 中填写 UUID。收到 `202` 后查询 `GET /api/lark-agent/requests/:requestId`。相同 ID 和输入只取回执，不重复执行。更改能力或输入会返回 `409`。状态为 `unknown` 时先查明执行情况。启动任务的回执完成只表示已获得宿主响应，任务结果需另行核对。

## 连接 Lark Agent（可选）

按[完整套件安装指南](./docs/INSTALL.md#full-suite)或 [AI 配置指南](./docs/AI-BOOTSTRAP.md)操作。两个项目可独立运行，通过带认证的本机回环 HTTP 通信。

1. 将两个仓库克隆到同一父目录，分别安装依赖。登录 Codex 和 `lark-cli`，配置自己的飞书应用、机器人可用范围、消息事件和卡片回调。
2. 分别生成运行时令牌和宿主令牌，保存在 Git 之外。先在 `4780` 端口以 `shadow` 模式启动 Agent，再启动 Forge。Forge 自动读取同级的 `lark-agent/data/runtime.env`。目录结构不同时，用 `AGENT_FORGE_RUNTIME_ENV` 指定文件绝对路径。
3. 在设置中核对审批人、监听与回复开关和模型。将 Agent 改为 `active` 模式并重启，与已授权的参与者验证私聊回复、群聊提及和审批回调。

## 选择引擎与模型

| 范围 | 配置入口 | 生效方式 |
| --- | --- | --- |
| Forge 后台任务 | `FORGE_BACKGROUND_ENGINE`、`CODEX_MODEL` | [适配器注册表](./apps/api/src/executionAdapter.ts)只预置 `codex`。选择其他 ID 前需在代码中注册适配器。默认模型为 `gpt-6.1-terra`，`MAX_CONCURRENT_CODEX_JOBS` 默认为 3。 |
| 飞书全局默认 | 设置 → 飞书 → 模型 | 实时探测已注册 CLI，对比可用性、图片输入、MCP、同轮插话、沙箱和结构化输出。分别为会话 `conversation`、审批审校 `approvalReviewer` 和可用时的人物认知演进 `personEvolution` 选择引擎，模型可留空。后两项要求结构化输出。 |
| 飞书 Codex 设置 | 模型与审批 | 设置会话模型与思考等级，单独选择自动审批模型。Forge 的会话模型依次回退到 `LARK_CODEX_MODEL`、`CODEX_MODEL`、`gpt-6.1-terra`，审批模型回退到 `gpt-6.1-sol`。请核对本机可用模型。 |
| 会话或话题 | `/lark-messages` → 会话设置，或消息详情 → 话题设置 | 没有单独覆盖时，会话继承全局默认。清空会话的 Codex 模型可以移除该覆盖。话题可继承群聊，也可单独指定。保存后核对当前生效的引擎和模型。 |

可以调用本机 API `GET /api/lark/engines?probe=1` 实时探测。通过 `PUT /api/lark/engines/defaults` 保存全局默认后，Forge 会回读 Agent 引擎目录。会话或审批角色使用 Codex 时，Forge 还会尝试在本地缓存已确认的模型 ID。保存 Codex 模型也会刷新引擎目录面板。变更对后续轮次生效。若 `/v1/engines` 返回 `404`，可以使用 Codex 设置或升级 Agent。若保存未确认，先刷新并核对 Agent 状态再重试。

## 管理飞书会话与审批

- **群聊**（`/lark-managed-chats`）。创建自己与已连接机器人的私有群，可分别选择引擎、模型和人设。建群结果未确认时，刷新列表或重试原请求。在「设置 → 飞书 → 群聊」配置话题原生会话、自动插话和群聊协同。
- **回复**。跟随全局策略的群聊需要同时开启自动插话并将准确的群 ID 加入白名单，概率和冷却时间可单独设置。直接提及和私聊不受影响。在会话设置中预览或重置人设，下轮生效，保留历史和信任设置。Codex 可在同一信任范围内复用线程，将追加消息合并到同一轮处理。重置 Codex 会话后，下一条消息会开启新线程，旧线程仍保留。
- **个人收件箱**（`/personal-inbox`）。在「设置 → 飞书 → 群聊」配置协同对象和机器人白名单。在收件箱私下检查草稿，编辑后确认机器人发送或忽略。群聊隐私审批（`/group-privacy`）需单独开启。[可研究目录白名单](./docs/INSTALL.md#61-选择助手可研究的公司资料目录)初始为空，选择目录不会改变开关。
- **审批**。在「设置 → 飞书 → 审批」编辑或还原自动审批提示词，配置历史匹配，分别控制自动审批和审批通过通知。到 `/approvals` 查阅决定。匹配数据源本身不授予访问权限。

### 人物档案与群聊旁观沉淀

连接支持该功能的 Agent 后，在**设置 → 飞书 → 派工与回复**或**人物档案**（`/lark-persons`）切换 `personEntityEnabled`。默认关闭，切换无需重启，关闭时保留已有档案。检查人物档案并锁定不允许自动更新的字段。开启群聊旁观自动巡检前，先与参与者确认范围，再选择全部群聊加排除项或仅白名单群，并设置满批触发条数和沉默收尾间隔。

### 派工任务与产物

在**派工与回复**确认 Agent 已加载派工模块。选择部署白名单范围，或对群聊与私聊开启全局派工。全局并发可设为 1–32，单引擎并发为 1–16 且不能超过全局上限。过程回复可单独调整。不可用的控制项需要所连接的 Agent 支持。

打开只读的 `/lark-tasks` 页面，从原消息追踪执行、评审和投递，在结果中下载冻结文件。排查集成问题时，[本机代理](./apps/api/src/routes/issues.ts)使用 `GET /api/lark/orchestration-tasks/:taskId/results/:resultId/files/:artifactId`。任务和结果 ID 均为 UUID，产物 ID 为正整数。

遇到 `502` 时检查上游响应。代理拒绝重定向、带 `Content-Encoding` 的响应、缺失或无效的 `Content-Length`，以及超过 **25 MiB**（25 × 1024 × 1024 字节）的文件。`Content-Disposition` 必须指定附件并提供带双引号的安全 ASCII 文件名。可附加 RFC 5987 格式的 `filename*=UTF-8''…`，解码后的名称和扩展名须符合规则，例如 `.pdf`、`.xlsx` 或 `.zip`。文件以 `application/octet-stream` 返回并带有 `nosniff`。

### 待办与表情包

飞书创建的待办支持优先级、标签、自动到期时间、提醒，以及完成后回传原会话。默认接收人为执行审批人。通过 `TODO_REMINDER_TIME_ZONE`、`TODO_DIGEST_HOUR`、`TODO_REMINDER_START_HOUR`、`TODO_REMINDER_END_HOUR` 和 `TODO_REMINDER_POLL_INTERVAL_MS` 调整提醒。

在 `/stickers` 批量上传已获授权的素材，配置基于 MCP 的表情包选择。通过本机 API 校验并添加单张图片时，使用 `npm run stickers:add -- --url <image-url> --name <name> --description <usage> --tags <tag1,tag2>`。使用本地图片时将网址选项替换为 `--file <absolute-path>`。

## 权限与本地数据

- 网页提交结构化任务参数。修复和评审任务可使用完整本机权限。只启用可信的仓库、工作区指令与工具，让 API 保持监听回环地址。
- 飞书执行默认只读。开启高权限执行后，执行审批人和额外配置的可信发送人可使用操作者的本机权限，包括修改文件和 Git 写入。可选的本人私聊发信快速通道允许满足规则、指定单个内部联系人的请求免审批，启用前请检查策略。
- 生产操作需要明确请求并遵循已配置的审批策略。部署还需要自己的凭据和[本地适配器](./docs/DEPLOYMENT-ADAPTER.md)。命令执行后仍需单独检查验证证据。
- Forge 将设置、同步记录、任务、事件与初始化锁保存在 `apps/api/data/autofix.sqlite`，任务产物默认位于 `data/tasks/`。完整套件的 Agent 数据位于 `lark-agent/data/lark-agent.sqlite`，素材位于 `lark-agent/data/stickers/`。请分别备份两套服务，确保 SQLite 备份一致。
- 设置页可导出配置、仓库选择、待办和审计记录。导出不包含令牌、飞书登录态、Agent 独有的控制项、任务产物及同步的 Issue/PR 内容。升级时，旧版 `.env` 中的非敏感配置会一次性导入，移除旧文件前先核对设置。

## 测试与维护

在仓库根目录运行 `npm run typecheck` 和 `npm test`。仅测试 API 时使用 `npm --workspace apps/api test`。测试脚本会创建并清理临时 SQLite 数据库。请勿直接运行 API 测试文件或为测试覆盖 `DATABASE_PATH`。

[安装](./docs/INSTALL.md) · [排障](./docs/TROUBLESHOOTING.md) · [卸载](./docs/UNINSTALL.md) · [贡献指南](./CONTRIBUTING.md) · [安全](./SECURITY.md) · [MIT 许可证](./LICENSE)
