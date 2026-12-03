# HARNESS-010 · GLM Coding Plan 首次真实调用验证（GLM-5.3 Flash / ZCode）

- **状态**：review（未登记 TASK_QUEUE——登记与授权由用户/GPT 决定，沿 HARNESS-005/007 口径，不代行）
- **优先级**：高（harness 工作包 M4→真实调用过渡：HARNESS-007 §七准入清单第 4 项「试点前人工单发验证」的落地实例）
- **责任角色**：执行工程师（GLM-5.3 Flash / ZCode）
- **依赖**：HARNESS-005（接入调查 §4.4/§6）、HARNESS-007（F1 修复 + §七准入清单）、HARNESS-008-R1（配置硬化）
- **仓库/基线**：`main` @ `64550ad`（harness v0.2.0 基线持久化提交）。工作树含大量未提交文件（并行工作流产物，本任务零触碰）。
- **用户授权**：中国侧 GLM Coding Plan Pro **单次只读调用**（2026-12-03 会话内批准）。
- **纪律声明**：单次调用、不自动重试、不扩大 Harness 执行白名单、不读取/记录任何密钥值、不改业务代码、不提交/推送/部署。本轮唯一仓库写入 = 本报告。

---

## 一、任务定义（用户指令口径）

> 执行 HARNESS-010：GLM Coding Plan 首次真实调用验证。基线：Harness v0.2.0（`64550ad`）。要求：① 核对 OpenCode 官方支持的套餐接入方式；② 确认实际使用套餐额度，而非按量计费；③ 使用现有授权完成一次简单文本问答验证；④ 记录实际模型、响应结果、耗时与额度消耗情况；⑤ 确认失败时能够安全停止，不切换其他付费通道。本轮仅验证模型连接；不授予文件编辑、终端执行等额外工具权限；不扩大 Harness 执行白名单；不读取或记录密钥值；不改业务代码、不自动重试、不提交/推送/部署。

## 二、OpenCode 官方套餐接入方式核对（要求 ①）

官方文档（docs.bigmodel.cn，2026-12-03 抓取）：

1. **端点三分**（quick-start）：Anthropic 兼容 `https://open.bigmodel.cn/api/anthropic`；**Coding 专用 OpenAI 兼容端点 `https://open.bigmodel.cn/api/coding/paas/v4`**；OpenAI Response 协议 `/api/v1`。文档明示**不可使用通用 API 端点**（通用 `/api/paas/v4` 走按量计费）。
2. **OpenCode 接入**（tool/opencode 页）：方式一 `npx @z_ai/coding-helper` 自动配置；方式二 `opencode auth login` → 选择 **"Zhipu AI Coding Plan"** → 粘贴套餐 API Key → `/models` 选 GLM 模型；低版本回退 = `opencode.json` 手写 provider 并把 `api` 指向 coding 端点。
3. **OpenCode 内建 provider 定义**（本机 registry 缓存 `~/.cache/opencode/models.json` 实录，与官方口径逐字段一致）：

```json
{ "id": "zhipuai-coding-plan", "name": "Zhipu AI Coding Plan",
  "env": ["ZHIPU_API_KEY"], "npm": "@ai-sdk/openai-compatible",
  "api": "https://open.bigmodel.cn/api/coding/paas/v4",
  "doc": "https://docs.bigmodel.cn/cn/coding-plan/overview" }
```

**结论**：OpenCode 官方支持的套餐接入 = 内建 provider `zhipuai-coding-plan`（凭据经 `ZHIPU_API_KEY` 注入），该 provider **在注册表层即绑死 Coding 专属端点**——这是「套餐额度 vs 按量计费」的第一道结构性保证。

## 三、本机现有授权落点核实（要求 ② 前置）

| 检查项 | 结果（全程只查在场性，未读任何值） |
| --- | --- |
| OpenCode CLI | `/opt/homebrew/bin/opencode`，v2.3.0 |
| `ZHIPU_API_KEY` | `.zshrc` 内 `export ZHIPU_API_KEY=<值>` 在场（文件名级 grep，值未读）；`zsh -ic`（登录 shell）下在场性 = **SET**；ZCode 会话默认 shell 无此变量 |
| OpenCode 凭据存储 | `auth.json` 键名枚举（oneapi*/openai/opencode/alibaba-*/qianwen-*）**无 zhipu/zai 键**→ 凭据走 env 注入路径，与内建 provider `env:[ZHIPU_API_KEY]` 匹配 |
| ⚠ 后台服务环境缺口 | v2.3.0 默认连接**后台常驻服务**，其启动环境无 `ZHIPU_API_KEY` → `opencode models` 不见 zhipu 行；加 **`--standalone`**（私有 server 继承当前 shell env）后 `zhipuai-coding-plan/glm-5.3、glm-5.3-flash、glm-5.4` 全部激活（models 实录）。**未来任何 harness 调用计划必须带 `--standalone` 或等价 env 注入**（挂账 §七-1） |
| 通道隔离（防误扣他家额度） | 本机另有四个 GLM 挂载点，全部排除：`alibaba-token-plan-cn/glm-5.x`（阿里 Token Plan 额度 + 条款禁非交互）、`qianwen-token-plan-personal/glm-5.x`（千问 Token Plan，同禁）、`opencode/glm-5.3(-flash)`（OpenCode 自营免费档，非 GLM 套餐）、`zhipuai/glm-*`（智谱**通用按量侧** provider，`/api/paas/v4`）。唯一合规通道 = `zhipuai-coding-plan` |
| harness 一致性 | `tools/harness/src/config.ts` opencode-glm 通道 `modelRef: 'zhipuai-coding-plan/glm-5.3'`、`envKeys: ['ZHIPU_API_KEY']`（HARNESS-007 F1 修复后）——本轮实测 provider 与 harness 既定 modelRef 同源；模型档位取 `glm-5.3-flash`（连通验证取低耗档，与角色表「执行工程师 = GLM-5.3 Flash」一致） |

## 四、单次只读调用实录（要求 ③④）

**调用形态**（工作目录 `/tmp/harness010` 中性目录——避免注入仓库 AGENTS.md 膨胀输入 token；2026-12-03 13:56 CST）：

```bash
zsh -ic 'opencode run --standalone --agent plan \
  --model zhipuai-coding-plan/glm-5.3-flash \
  --format json --archived --title HARNESS-010 \
  "连通性验证：请仅用一句中文回答（不要使用任何工具）：1+2 等于几？"'
```

- **权限姿态**：`--agent plan`（OpenCode 内建只读 agent，edit/bash 结构性拒绝）+ **无 `--auto`**（未自动批准任何权限）→ 满足「不授予文件编辑、终端执行等额外工具权限」。
- **防多调**：显式 `--model` + `--agent` 双覆盖，绕开本机 `default_agent: orchestrator`（其编排链会经 router/coder 引发**多次**模型调用，撞单次授权红线）——实录恰 1 个 step（step_start→text→step_finish），零 subagent、零工具调用。
- **`zsh -ic` 必要性**：`.zshrc` 的 env 仅在交互 shell 生效，密钥值全程不进入本会话记录（shell 进程内部注入）。

**结果**：

| 项 | 值 |
| --- | --- |
| 退出码 / 墙钟 | exit 0；墙钟 7s（进程实测 5.665s；zsh `time` 回显截断已用日志 argv 全文纠正，见下） |
| 应答 | 「1+2 等于 3。」（内容正确，单步完成） |
| 会话 | `ses_dc5868997ffegmWx65oECTjRFq`（`--archived`，不入会话列表） |
| token 消耗 | input 15001 / output 12 / reasoning 44 / cache read 384；`cost: 0`（订阅语义，无按量扣费） |
| 实际模型证据链 | ① opencode 自身日志 `cli starting` argv 全文含 `--model zhipuai-coding-plan/glm-5.3-flash`（`opencode.log:167745`，2026-12-03T05:56:08Z）；② 同 profile `--standalone models` provider 激活实录；③ registry `api` 绑死 coding 端点；④ step_finish `cost=0` |
| 额度路径判定 | 请求经 `zhipuai-coding-plan`（端点 `/api/coding/paas/v4`）+ OpenCode 在官方指定工具列表内 → **消耗 GLM Coding Plan 套餐积分，非按量余额**；按量扣费在本形态下结构不可能（通用端点未使用 + cost=0）。精确积分扣减值需套餐控制台查询（涉登录态/密钥，超出本轮授权）——以 token 实录为准 |

证据文件：`/tmp/harness010/stdout.jsonl`（3 事件原文）、`/tmp/harness010/stderr.txt`（time 输出），均不入仓库。

## 五、失败即停设计（要求 ⑤）

- **预先承诺**（调用前即定，非事后补述）：任何失败形态（401/403/超时/provider 不激活/权限弹窗挂起）→ 立即停止；**不自动重试**；**不切换任何其他付费通道**（alibaba/qianwen/opencode 自营/通用按量端点全部禁止）——与 AI_WORKFLOW §2「不自动使用额外计费通道」及 HARNESS-005 §6 通用护栏逐条一致。
- **实际结果**：一次成功，该闸未触发。
- **结构性安全闸**（HARNESS-005 §4.4 引官方口径）：GLM Coding Plan 超额 = 停等不动余额——即使未来放量也不产生额外计费。

## 六、边界回执

- `EXECUTABLE_ADAPTERS` 仍为 `['mock']`（代码级白名单零改动）；`harness.config.json` 零改动——opencode-glm 通道 `auth` 仍 `unconfirmed`，置 `confirmed` 属用户/GPT 授权决策（HARNESS-007 §七第 2 项），本轮不代行。
- TASK_QUEUE 未登记本任务（沿 HARNESS-005/007 口径）。
- 凭据值零读取、零记录（仅 SET/EMPTY 在场性检查；本报告无任何密钥内容）。
- 业务代码、dist、云端零触碰；零提交/零推送/零部署。
- 仓库唯一写入 = 本报告；写后 `git status` 复核确认无其他新增改动（见回传要点）。

## 七、挂账与建议

1. **后台服务 env 缺口（建议真实执行开放前处理）**：daemon 无 `ZHIPU_API_KEY`，未来 harness `dispatch` 计划的 argv 模板需含 `--standalone`（或文档化「须登录 shell 环境」）——属 adapters 变更，须另批实施。
2. **只读权限姿态已实测闭环**（HARNESS-007 §七第 4 项子项）：`--agent plan` 无 `--auto` 非交互单发，无权限弹窗挂起、无阻塞，7s 收敛——后续只读审查形态可直接复用该模板。
3. **输入 token 体量**：15k input 主要为 OpenCode 系统提示 + plan agent 指令（与本轮题面无关）；真实审查任务建议经 `--file`/消息体控制上下文体量。
4. **准入清单剩余项仍归用户/GPT**（HARNESS-007 §七）：auth 显式确认 + `EXECUTABLE_ADAPTERS` 扩白（代码变更 + 独立审批）+ `--file` 语义验证。

## 八、来源

- 官方文档：docs.bigmodel.cn/cn/coding-plan/quick-start · /cn/coding-plan/tool/opencode · /cn/coding-plan/overview（2026-12-03 抓取）
- 项目内：`docs/workflow/tasks/HARNESS-005.md`（§4.4/§6）、`HARNESS-007.md`（§七）、`tools/harness/README.md`、`tools/harness/src/config.ts`
- 本机实录：opencode v2.3.0 命令输出（`--standalone models` / `run --help`）、`~/.cache/opencode/models.json`、`~/.local/share/opencode/log/opencode.log:167745`、`/tmp/harness010/*`

## 九、对用户回传要点

1. **首次真实调用成功**：`zhipuai-coding-plan/glm-5.3-flash` 单次只读问答 7s 收敛，应答正确；token input 15001 / output 12 / reasoning 44 / cache read 384，cost=0。
2. **套餐额度判定成立**：内建 provider 在注册表层绑死 Coding 专属端点 `/api/coding/paas/v4`，按量端点未触碰——消耗走套餐积分，无按量扣费路径。
3. **关键环境发现**：OpenCode 后台服务环境无 `ZHIPU_API_KEY`，真实调用必须 `--standalone`（或等价 env 注入）——已挂账。
4. **边界全部守住**：白名单未扩、凭据零读取、业务代码零改动、无提交/推送/部署；通道启用授权（auth:'confirmed'）与白名单扩白仍待用户/GPT 裁决。
