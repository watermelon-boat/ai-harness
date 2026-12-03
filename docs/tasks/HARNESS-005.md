# HARNESS-005 · M4 模型接入能力调查（GLM-5.3 / ZCode）

- **状态**：review（未登记 TASK_QUEUE——登记与授权由用户/GPT 决定，不代行）
- **优先级**：高（M4 前置调查，阻塞后续「统一调度入口」方案裁决）
- **责任角色**：高级工程师（GLM-5.3 / ZCode）
- **依赖**：HARNESS-001~004（M3 已过独立复验，待终验 accepted）
- **仓库/基线**：`feat/v2-polish` @ `12c0152`（docs: G5f 三红分账定案）。工作树含 351 个未提交文件（并行工作流/评审资产，本任务零触碰）。
- **纪律声明**：本轮**纯调查零实现**——未实现任何适配器；未读取/导出任何登录凭据（`auth list` 仅取 provider 名单，密钥文件未打开）；未发起任何付费模型调用（仅 `--version`/`--help`/模型元数据枚举等本地命令）；未修改全局配置（`~/.codex`、`~/.config/opencode`、`~/.zcode` 只读）；未改语林业务代码、未部署。本任务唯一写入 = 本报告文件。

---

## 一、任务定义（用户指令口径）

> 执行 HARNESS-005：M4 模型接入能力调查。背景：HARNESS-001~004 已完成，M3 正式验收。现阶段需要评估统一调度入口的可行性。调查对象：OpenCode CLI / ZCode / ChatGPT(Codex) / GLM Coding Plan / Qwen Token Plan / 火山方舟 Agent Plan。确认八项维度（CLI·SDK·API 支持 / 指定模型及工作目录 / 非交互运行 / 结构化输出 / 现有订阅授权 / 额外计费 / 人工确认 / 接入适配性）。交付接入能力矩阵 + M4 最小实施方案。约束：只调查不实现；不读凭据、不绕授权；不执行付费调用、不改全局配置；不改业务代码、不部署。

与既有协议的关系（`docs/AI_WORKFLOW.md` §5）：M1 采用「人工启动应用 + 文件交接」；协议预留「后续 CLI 只读状态、生成任务上下文、**调用受支持接口**；若接口不具备当前订阅授权保留人工触发」。本轮即对该预留方向做事实摸底，**不改变「不得将本协议描述为已经实现全自动编排」的定性**。

## 二、调查方法

1. **本机盘点**（2026-11-23 实测，macOS darwin 24.6.0 arm64）：PATH/应用扫描、各 CLI `--version`/`--help` 能力面、配置目录**在场性**（仅文件名与顶层键，未读取任何凭据值）、`opencode auth list`（provider 名单）、`opencode models`（模型元数据枚举）。
2. **官方文档**：智谱 BigModel / 千问 AI 平台 / 阿里云百炼 / 火山方舟 / opencode.ai / OpenAI Codex / ZCode 官方文档站，抓取时间 2026-11-23（链接见 §九）。
3. **交叉验证**：本机在场授权态 × 官方条款，重点核对「非交互式使用是否被订阅条款允许」与「超额计费行为」。

## 三、本机环境盘点（实测证据）

| 项 | 结果 |
| --- | --- |
| OpenCode CLI | `/opt/homebrew/bin/opencode`，**v2.3.0** |
| ChatGPT/Codex | `/Applications/ChatGPT.app`（桌面版）；**捆绑 Codex CLI 二进制** `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`，**0.171.0-alpha.13**；`~/.codex/` 在场（auth.json/config.toml/sessions——凭据内容未读取） |
| ZCode | `/Applications/ZCode.app`（本任务运行环境）；PATH 无 `zcode` 命令；`~/.zcode/cli/` 为会话运行时（exec/ 存 sess_* 目录），**无公开 CLI 入口** |
| OpenCode 已登录 provider | `Alibaba Token Plan (China)`（OAuth·stored）、`OpenAI`（OAuth·stored）、`OpenCode Console`（API key·stored）、`Z.AI / Z.AI Coding Plan / Zhipu AI / Zhipu AI Coding Plan`（槽位在场，取值自 `ZHIPU_API_KEY` **环境变量**，当前未设） |
| OpenCode 自建 provider | `~/.config/opencode/opencode.json` 内 `qianwen-token-plan-personal`：`@ai-sdk/anthropic` 包 + baseURL `https://token-plan.maas.qianwenaiapi.com/apps/anthropic/v1` + `QWEN_TOKEN_PLAN_API_KEY` 环境变量（同目录存在 `opencode.json.bak-pre-qwen` 迁移痕迹） |
| 可用模型（枚举节选） | `alibaba-token-plan-cn/`：qwen4-max-preview、qwen3.8-max/flash、qwen3.7-plus、**glm-5.3**、kimi-k2.7-code、deepseek-v4.1-flash、MiniMax-M2.5 等；`qianwen-token-plan-personal/`：qwen4-max-preview、qwen3.8-max/flash、glm-5.3、deepseek-v4.x 等（多模型池） |
| Codex 默认模型 | `~/.codex/config.toml`：`model = "gpt-6.2-sol"`（非敏感键 grep，符合工作流角色表「GPT-6.2 Sol」） |
| 其他 | `~/.qwen/settings.json` 在场（仅 hooks 键）；npm 全局有 `openclaw@2026.9.8`（与 GLM 套餐文档提及的 OpenClaw 生态呼应，本轮不启用） |

**OpenCode 关键能力面**（`--help` 实录）：`run`（非交互单发）、`serve`（v2 API + Web 服务，可 `--stdio`）、`api`（对运行中 server 发请求）、`acp`（Agent Client Protocol 服务）、`auth`/`models`/`session`/`mcp`；`run` 带 `--model provider/model#variant`、`--agent`、`--format default|json`、`--auto`（自动批准未显式拒绝的权限）、`--file`、`--archived`（归档跑脚本/CI 不污染会话列表）；工作目录 = 进程 cwd（harness 以 spawn cwd 指定即可）。

**Codex CLI 关键能力面**（捆绑二进制 `--help` 实录）：`exec`（非交互，进度走 stderr、最终消息走 stdout）、`-m/--model`、`-C/--cd <DIR>`（工作根）、`--add-dir`、`-s/--sandbox read-only|workspace-write|danger-full-access`、`--approve-for-me`、`--json`（JSONL 事件流：thread.started/turn.*/item.*/error）、`--output-schema <FILE>`（**以 JSON Schema 约束最终响应**）、`-o/--output-last-message <FILE>`、`--ephemeral`（不留会话文件）、`--worktree`、`--ignore-user-config`。注意：`--full-auto` 已废弃（官方文档口径）。

## 四、官方文档调查要点（六对象）

### 4.1 OpenCode CLI（v2.3.0，本机已装已登录）

- 官方定位 `opencode run` 即为脚本/CI 的非交互入口；`--format json` 输出机器可读事件。四层接入形态齐备：**CLI 单发（run）/ 本地 HTTP API（serve+api）/ ACP / TUI**。
- 授权：OAuth（Alibaba Token Plan China、OpenAI/ChatGPT）与 API key（env）混布；provider 生态覆盖 Qwen 系、GLM 系（Z.AI/Zhipu Coding Plan 槽位）、OpenCode 自营订阅。
- 权限模型：`--auto` + agent 级 permission 配置（edit/bash 白名单），可做只读审查 agent。
- 计费：经 OAuth/provider 订阅额度，无额外层。

### 4.2 ZCode（桌面应用，无 CLI）

- 官方文档站（zcode.z.ai）导航**无 CLI/命令行/headless/API 页**；配置文档明确模型接入面 = 应用内「模型设置/供应商管理」（GLM Coding Plan 账号授权自动绑定额度；第三方走 Anthropic/OpenAI 兼容 Base URL + Key）。
- 自动化能力为**应用内**功能页：自动化（定时）、闲时任务（**不消耗套餐额度**，算力富余时段免费跑）、Remote Control（手机端控制）、Bot Channel——均非外部可编程接口。
- 结论：外部统一调度入口**无法直接驱动 ZCode**；其价值保留在「人工启动 + 文件交接」（M1 模式）与「闲时任务免费通道」（后续可选）。

### 4.3 ChatGPT / Codex（bundled CLI 0.171.0-alpha.13）

- 官方文档明确 `codex exec` 面向脚本/CI/流水线，**可用 ChatGPT 订阅授权**（复用 CLI 已保存登录态；`~/.codex/auth.json` 官方建议按密码对待，本轮未读取）；不设 `CODEX_API_KEY` 即不触按量计费。
- 结构化输出三件套：`--json`（事件流）、`--output-schema`（schema 约束）、`-o`（最终消息落盘）——六对象中最完整。
- 沙箱默认 read-only，天然适合只读审查/裁定类任务。
- 风险：本机形态为 ChatGPT.app **捆绑 alpha 二进制**，路径/版本随 App 更新漂移；M4 实施时应改用 npm 正式版（`@openai/codex`）或固定 symlink。订阅档位有速率限额（Plus/Pro 各异），无额外计费。

### 4.4 GLM Coding Plan（BigModel/Z.ai，现行主力订阅）

- 端点：Anthropic 兼容 `https://open.bigmodel.cn/api/anthropic`（Claude Code 场景 `ANTHROPIC_BASE_URL`+`ANTHROPIC_AUTH_TOKEN`）；OpenAI 兼容 Coding 专用端点 `https://open.bigmodel.cn/api/coding/paas/v4`（Z.ai 侧 `https://api.z.ai/api/coding/paas/v4`）——**不可填通用 `/api/paas/v4`**（会按量计费）。
- 指定工具列表（文档口径）：ZCode、OpenCode、Claude Code、Codex、AutoClaw、WorkBuddy 等；**在指定工具内使用享套餐额度，之外调用不享**。
- 使用规范：无「禁止非交互」条款，**Subagent 并发调用被明确推荐**；禁账号共享/倒卖/中转套利（3 次违规可封号）；并发建议 Lite 单项目 / Pro 1-2 / Max 2+。
- 额度：积分制（Lite 2000/5h·周 10000；Pro 12000/5h·周 60000；Max 28000/5h·周 140000）；非高峰 50% 抵扣；**超额停等不动余额 = 无额外计费**（安全闸天然存在）。
- 模型：GLM-5.3 / GLM-5.3-Flash（与工作流角色路由完全对齐）。

### 4.5 Qwen Token Plan（千问 AI 平台；注意与阿里云百炼旧版 Coding Plan 是两套产品）

- 本机 OpenCode 双通道在场：内置 `alibaba-token-plan-cn`（OAuth 已登录，模型池 qwen4-max-preview/qwen3.8-max/glm-5.3/deepseek/kimi…）+ 自建 `qianwen-token-plan-personal`（Anthropic 兼容 `token-plan.maas.qianwenaiapi.com/apps/anthropic/v1`）。
- ⚠️ **条款红线（官方权限与使用规范页原文）**：额度「仅限在编程工具和智能体工具（Claude Code、Cursor、Qwen Code、Qoder、OpenClaw 等）中**交互式使用**」；「**不可用于自动化脚本、自定义应用程序后端或任何非交互式批量调用场景**」；违规后果 = 订阅暂停 / Key 封禁。允许面：「工具内经 Skill、Slash Command 或 Agent 等扩展机制接入、**交互式发起**的调用属正常使用」。
- 旧版阿里云百炼 Coding Plan（help.aliyun.com）条款同样严禁 API/自动化用途，且 Lite 已停购——新旧两代口径一致：**Qwen 系订阅额度不可作为 harness 自动调度的授权通道**。
- 结论：Qwen 审查角色在 M4 维持「人工交互式启动 OpenCode」；harness 可为其做「读状态→拼提示词→复制」，**不自动发起调用**。若未来要自动化 Qwen 角色，需换授权通道或获用户/官方明确许可——属授权决策，归 GPT/用户，本报告不代行。

### 4.6 火山方舟 Agent Plan（美术生产既有通道）

- 端点：Anthropic 兼容 `https://ark.cn-beijing.volces.com/api/plan`、OpenAI 兼容 `.../api/plan/v3`；**Agent Plan 专属 API Key**（控制台 subscription/agent-plan 获取，与普通 Ark Key 不互通——混用走按量计费）。
- 指定工具口径宽（Cline/Cursor/OpenCode/Codex/Hermes Agent/WorkBuddy/ZCode/Pi 等），未见禁止非交互条款。
- ⚠️ **计费红旗**：套餐内 AFP 抵扣，**超出额度后按「超额后付费」继续计费**——与 `AI_WORKFLOW.md`「不自动使用额外计费通道」直接冲突。本机未发现 Ark Key 配置在场（实际订阅状态需用户确认）。
- 结论：不入 M4 统一调度最小面；素材生产保留既有「获批 brief→人工触发」流程。

## 五、接入能力矩阵

图例：✅ 支持/在场 · ⚠️ 有条件/有风险 · ❌ 不支持/不建议 · ➖ 不适用（provider 层随宿主）

| 维度 | OpenCode CLI v2.3.0 | Codex CLI 0.171.0-alpha.13（bundled） | ZCode（桌面） | GLM Coding Plan | Qwen Token Plan | 方舟 Agent Plan |
| --- | --- | --- | --- | --- | --- | --- |
| CLI / SDK / API | ✅ CLI + 本地 HTTP API（serve）+ ACP | ✅ CLI（exec）；官方另有 Codex SDK | ❌ 仅 GUI（无公开 CLI/API） | ➖ provider 层（宿主=ZCode/OpenCode/Claude Code/Codex） | ➖ provider 层（宿主=OpenCode 等） | ➖ API 端点层（Anthropic/OpenAI 兼容） |
| 指定模型 | ✅ `--model provider/model#variant` | ✅ `-m` | ✅ 应用内选择器 | ✅ GLM-5.3 / 5.3-Flash | ✅ qwen4-max / qwen3.8-max 等（多模型池） | ✅ ark-code-latest 或任意模型名 |
| 指定工作目录 | ✅ 进程 cwd（spawn 指定） | ✅ `-C/--cd` + `--add-dir` | ⚠️ 应用内工作区，外部不可指定 | ➖ 随宿主 | ➖ 随宿主 | ➖ 随宿主 |
| 非交互运行 | ✅ `run`（官方脚本/CI 定位） | ✅ `exec`（官方脚本/CI 定位） | ❌（应用内自动化≠外部可编程） | ✅ 宿主 CLI 非交互；条款无禁令 | ⚠️ **条款明令禁止非交互式批量调用** | ⚠️ 未见禁令，但计费风险 |
| 结构化输出 | ✅ `--format json` | ✅ `--json` + `--output-schema` + `-o`（最完整） | ❌（产物为文件交接） | ➖ 随宿主 | ➖ 随宿主 | ➖ 随宿主 |
| 现有订阅授权 | ✅ 本机已登录（Qwen×2 OAuth/Key、OpenAI OAuth；GLM 槽位待 env） | ✅ `~/.codex` ChatGPT 登录态在场 | ✅ GLM Coding Plan 账号授权（现行） | ✅ 现行订阅 | ✅ OpenCode 内已登录 | ⚠️ 本机未见 Key 在场，订阅状态待用户确认 |
| 额外计费 | 无（订阅额度内） | 无（不挂 API key 即可；有速率限额） | 无（闲时任务尚且免费） | **无（超额停等不动余额）** | 无，但违规=暂停/封 Key | ⚠️ **超额后付费=额外计费通道** |
| 人工确认 | 可无人值守（`--auto`+只读权限） | 可无人值守（默认 read-only 沙箱） | 必须人工启动（M1） | 视宿主 | **必须人工交互式触发（条款）** | **必须人工闸（计费）** |
| 推荐接入优先级 | **P0** | **P1** | P2（维持 M1 模式） | P1（授权面，随 P0/P1 宿主生效） | 只读辅助（拼提示词），自动调度**不接** | P3（不入最小面） |
| 主要限制 | 权限面需收紧为只读 agent | 捆绑 alpha 二进制路径漂移；需换 npm 正式版 | 无外部驱动面 | 仅指定工具内享额度；禁共享 | 非交互禁令（硬条款） | 超额付费；专属 Key 易混用 |

## 六、合规与计费风险专项（M4 裁决必读）

1. **Qwen 非交互禁令（硬条款）**：千问平台条款原文禁止「自动化脚本/非交互式批量调用」。harness 对 Qwen 角色的上限 =「读状态→拼上下文→人工粘贴/人工启动」，与 M1 等同。任何 `opencode run` 自动消费 Qwen 额度的设计**不合规**，本轮方案已排除。
2. **方舟超额后付费（计费红旗）**：与「不自动使用额外计费通道」冲突，不入最小面；未来若接入必须人工闸 + 用量预检 + 失败即停（不自动重试）。
3. **GLM「指定工具」边界**：经 ZCode / OpenCode / Claude Code / Codex 等列表内工具使用=享额度；**不得**把套餐 Key 抽出来打通用 `/api/paas/v4` 或给自研程序直调（不享额度且触风控口径）。OpenCode 内经 `ZHIPU_API_KEY` env 驱动属指定工具内使用（auth list 已见该 provider 槽位）。
4. **Codex 授权纪律**：只用 ChatGPT 登录态（auth.json 按密码对待，不读不传）；不设 `CODEX_API_KEY`；只用订阅限额，限额耗尽自然阻塞（不换付费通道）。
5. **通用护栏**：单任务单次触发、串行、无自动重试（避免「批量调用」观感与额度浪费）；所有自动触发先 dry-run 打印「工具/模型/订阅/预计消耗」，显式确认后执行；TASK_QUEUE 状态更新永远人工——本条为协议既有红线，M4 不变。

## 七、M4 最小实施方案（本轮只提案，不实现）

**目标**：把 M3 五命令的「读状态→拼提示词→人工复制」升级为「读状态→拼上下文→**经受支持接口触发**→取回结构化结果」，仍不自动改队列状态、不自动写业务代码、不构成全自动编排。

**最小切片（一个新子命令 + 两条白名单通道 + 一组护栏）**：

1. **新子命令 `harness dispatch <ID>`**（或 `prompt --exec`）：
   - 输入 = 现有 `prompt` 产物 + AGENTS.md 上下文；
   - 通道 A（试点）：`codex exec --json -C <repo> -s read-only -o <out>`（ChatGPT 订阅；官方明确支持非交互自动化）；
   - 通道 B：`opencode run --format json --auto --agent <只读审查 agent>`（cwd 指定仓库；permission 配置 deny edit/bash）+ 经 `ZHIPU_API_KEY` env 走 GLM-5.3/Flash（指定工具内、超额自动停、无额外计费）；
   - **Qwen / 方舟通道默认 disabled**（条款/计费红线），配置中显式存在但 `enabled:false`，启用需用户批准记录在案。
2. **结果落地**：结构化结果归档 `docs/workflow/reviews/<ID>-<ts>.md`（新增产物目录；不写 TASK_QUEUE——状态流转仍由人工完成，HARNESS-001 红线不变）。
3. **配置化顺带落地 P3-9**：`harness.config.json` 增 `modelRouting`（角色→通道映射）/ `providers`（白名单+enabled）/ `knownRootDirs`，替换 src 内硬编码（HARNESS-002 P3-9 挂账）。
4. **授权闸**：dispatch 仅对队列状态 `review` 的任务可用；dry-run 默认，`--yes` 显式执行；执行前后 git 只读比对（沿 002/004 纪律）。
5. **验收口径（M4 最小）**：1 次真实只读审查经 dispatch 完成、产物与人工启动同构；Qwen/方舟零自动调用（grep 断言）；现有 72 测试零回归 + dispatch 新测试（mock 通道，不打真模型）；独立审查一轮（沿 HARNESS-002/004 模式）。
6. **明确不做**：不接 ZCode（维持 M1）；不做定时/批量调度；不做自动重试与多模型并发；不改任何套餐账号设置。

**试点角色建议**：首次演练选「独立审查者」的**只读二意见**形态，经通道 B（GLM-5.3 via OpenCode）或通道 A（Codex）执行——两者条款面最干净；Qwen 审查者继续人工启动（M1），harness 仅代拼上下文。

## 八、与既有挂账的衔接

- HARNESS-002 P3-9（modelRouting/agentsDoc/knownRootDirs 配置化）→ 并入 M4 第 3 项落地。
- HARNESS-004 移交的 P3-1~P3-11 / G1/G2/G6~G12 → 不受本轮影响，按原挂账顺延；M4 实施批优先级由 GPT 裁定。
- 本报告新增挂账：① Codex 捆绑二进制→npm 正式版迁移（M4 实施时）；② 方舟订阅状态确认（用户）；③ Qwen 条款若未来放宽/换通道，重开自动调度评估（GPT/用户）。

## 九、文档来源（2026-11-23 抓取）

- 智谱 GLM Coding Plan 总览/使用须知/Claude 接入：docs.bigmodel.cn/cn/coding-plan/overview · /cn/coding-plan/usage-notes · /cn/guide/develop/claude
- 千问 Token Plan 权限与使用规范：platform.qianwenai.com/docs/token-plan/token-plan-permissions-and-usage
- 阿里云百炼旧版 Coding Plan：help.aliyun.com/zh/model-studio/coding-plan
- 火山方舟 Agent Plan：docs.volcengine.com/docs/ark/agent-plan-personal-other-tools · /agent-plan-personal-get-started
- OpenCode CLI：opencode.ai/docs/cli（+ 本机 v2.3.0 `--help` 实录）
- Codex 非交互模式：learn.chatgpt.com/docs/non-interactive-mode（+ 本机捆绑 CLI `--help` 实录）
- ZCode：zcode.z.ai/cn/docs/（configuration / automations / idle-time-tasks / remote-control / bot-channel）

本机命令证据：`opencode --version`（v2.3.0）、`opencode run|serve|api --help`、`opencode auth list`、`opencode models`（节选）、bundled `codex --version`（0.171.0-alpha.13）及 `exec --help`、`ls ~/.codex ~/.config/opencode ~/.zcode/cli`（仅在场性）、`jq` 顶层键/剔除密钥字段的 provider 结构。

## 十、范围纪律与边界回执

- 零适配器实现、零业务代码改动、零全局配置改动、零凭据读取、零付费模型调用、零部署——与任务约束逐条对齐。
- 唯一写入：本报告 `docs/workflow/tasks/HARNESS-005.md`。
- 本报告为调查事实 + 方案提案，**不构成任何通道的启用授权**；Qwen/方舟相关结论如与最新官方条款有出入，以官方条款与用户裁决为准。

## 十一、对用户回传要点

1. **可行性结论**：统一调度入口在「OpenCode CLI + Codex CLI + GLM Coding Plan（经指定工具）」三条线上技术可行且条款干净，本机授权态基本就绪（GLM 需在触发时注入 `ZHIPU_API_KEY` env）；**ZCode 无外部驱动面（维持 M1 人工模式），Qwen Token Plan 条款禁止非交互自动调用（只能辅助拼上下文），方舟超额会额外计费（不入最小面）**。
2. **建议 M4 最小面**：`harness dispatch` 单命令 + Codex/OpenCode-GLM 双白名单通道 + 只读权限 + dry-run 显式确认 + 结果落 reviews 目录不改队列。
3. **待用户/GPT 裁决**：M4 实施授权与试点角色选择；方舟订阅状态确认；Qwen 未来是否换通道。
