# HARNESS-011 · 模型调用计划收口（GLM-5.3 Flash / ZCode）

- **状态**：review（未登记 TASK_QUEUE——沿 HARNESS-005/007/010 口径，队列登记与审批归用户/GPT，不代行）
- **优先级**：高（HARNESS-010 首次真实调用验证后的计划收口与上下文控本）
- **责任角色**：执行工程师（GLM-5.3 Flash / ZCode）
- **依赖**：HARNESS-010（首次真实调用验证实录）、HARNESS-008-R1（配置硬化）、HARNESS-006（M4 调度框架）
- **仓库/基线**：`main` @ `64550ad`（harness v0.2.0 基线）。工作树既有并行工作流未提交文件零触碰。
- **纪律声明**：本轮保持 `mock` 为唯一允许 `--run` 执行的适配器；不新增真实自动执行能力；不发起额外模型调用；不修改全局配置、业务代码、仓库根 `harness.config.json` 或部署流程；不提交/推送/部署。

---

## 一、任务目标与完成清单

| 序号 | 要求 | 完成情况 |
|---|---|---|
| 1 | 更新 OpenCode-GLM 调用计划，体现 HARNESS-010 已验证的运行环境与模型选择 | ✅ 已更新 `tools/harness/src/adapters.ts` 与 `tools/harness/src/config.ts`，`argv` 与 HARNESS-010 实测形态一致 |
| 2 | 明确 GLM Flash 为常规任务优先模型 | ✅ `DEFAULT_PROVIDERS['opencode-glm'].modelRef` 收口为 `zhipuai-coding-plan/glm-5.3-flash`，notes/README 明确复杂工程可按需覆盖为 `glm-5.3` |
| 3 | 分析 15001 输入 Token 的上下文来源，提出上下文精简方案 | ✅ 见本文 §三（来源拆解 + 四项分级精简方案） |
| 4 | 保留人工审批、只读权限和现有计费边界 | ✅ `EXECUTABLE_ADAPTERS = ['mock']`、`auth = 'unconfirmed'`、无 `--auto`、只读 `--agent plan`、专属套餐端点 `/api/coding/paas/v4` 全部守住 |
| 5 | 更新 README 并补充回归测试 | ✅ 已更新 `tools/harness/README.md`，回归测试 145/145 全绿、`tsc` typecheck 通过 |

---

## 二、OpenCode-GLM 调用计划收口（要求 1 & 2）

### 2.1 变更前后对照

- **收口前（HARNESS-008 基线）**：
  - `modelRef`: `zhipuai-coding-plan/glm-5.3`
  - `argv`: `['opencode', 'run', '--model', modelRef, '--format', 'json', '--file', '<PROMPT_FILE>']`
- **收口后（HARNESS-011，对齐 HARNESS-010 实测）**：
  - `modelRef`: `zhipuai-coding-plan/glm-5.3-flash`（**常规任务优先模型**；复杂工程/疑难根因可按需在 `harness.config.json` 覆盖为 `zhipuai-coding-plan/glm-5.3`）
  - `argv`:
    ```ts
    [
      command,
      'run',
      '--standalone',
      '--agent',
      'plan',
      '--model',
      modelRef,
      '--format',
      'json',
      '--archived',
      '--file',
      '<PROMPT_FILE>',
    ]
    ```

### 2.2 各参数依据（逐项对应 HARNESS-010 实录）

1. **`--standalone`**：HARNESS-010 实测发现 OpenCode v2.3.0 默认连接的后台常驻服务环境缺少 `ZHIPU_API_KEY`，不带该参数时 `zhipuai-coding-plan` 不会激活；带 `--standalone` 启动私有 server 继承当前 shell 环境后可正常调用。计划 `notes` 同步提示人工执行须在已注入 `ZHIPU_API_KEY` 的交互/登录 shell（如 `zsh -ic`）下触发。
2. **`--agent plan`**：OpenCode 内建只读 agent（结构性拒绝 edit/bash），同时显式覆盖本机 `default_agent: orchestrator`，防止编排链经 router/coder 引发多次模型调用；HARNESS-010 实测无权限弹窗挂起、单步收敛。
3. **`--model zhipuai-coding-plan/glm-5.3-flash`**：中国侧 GLM Coding Plan 专属 provider（注册表层绑死 `/api/coding/paas/v4` 套餐端点），默认取 Flash 档位覆盖常规任务；复杂工程按需在项目 `harness.config.json` 覆盖为 `zhipuai-coding-plan/glm-5.3`。
4. **`--archived`**：归档会话，不污染交互式会话列表（HARNESS-010 实测验证）。
5. **`--format json` + `--file '<PROMPT_FILE>'`**：结构化事件输出（便于核对 token/cost/step），提示词由人工落盘传入（harness 仍不写文件；`--file` 真实语义仍挂账待独立验证）。
6. **刻意不含 `--auto`**：不自动批准任何工具权限。

---

## 三、15001 输入 Token 来源分析与上下文精简方案（要求 3）

### 3.1 现象复盘

HARNESS-010 在中性目录 `/tmp/harness010`（无仓库 `AGENTS.md`、无文件附件、题面仅 26 个汉字「连通性验证：请仅用一句中文回答（不要使用任何工具）：1+2 等于几？」）单次调用仍产生：
- `input`: **15001 tokens**
- `cache read`: **384 tokens**
- `output`: **12 tokens** / `reasoning`: **44 tokens**
- `cost`: **0**（套餐额度，非按量计费）

### 3.2 上下文来源拆解

| 来源层 | 说明 | 估算占比/影响 |
|---|---|---|
| 1. OpenCode 系统提示词与内建工具 Schema | `opencode run` 每次请求都会携带完整系统指令及当前 agent 可见工具的 JSON Schema（即使 `--agent plan` 禁用了写/执行类工具，只读工具如 read/glob/grep/webfetch/websearch 等定义仍会随请求发送） | 主要来源（大头） |
| 2. Plan Agent 专属指令集 | `--agent plan` 附带的只读规划流程、约束与输出规范提示 | 次要固定底座 |
| 3. 全局配置/插件/技能注入 | 若本机 OpenCode 全局配置启用了 MCP server、插件或技能索引，其工具描述与触发说明会随系统提示一并注入 | 随全局配置浮动 |
| 4. 工作目录上下文（本轮已规避，未来高风险） | HARNESS-010 刻意在 `/tmp/harness010` 运行，规避了仓库 `AGENTS.md`（约 3~4 万字符）；若直接在仓库根目录运行，输入 token 将在 15k 基础上进一步大幅叠加 | 仓库根执行时可额外增加 10k~20k+ |
| 5. Harness 提示词体量（未来真实任务） | `harness prompt/review` 当前拼入完整任务卡 + 协议入口 + 依赖清单，真实任务叠加 15k 底座后可达 20k~30k+ | 随任务卡长度增长 |

### 3.3 上下文精简方案（不修改全局配置、不改业务代码）

1. **中性工作目录 + 最小片段注入（立即可行，零代码改动）**：
   - 纯文本问答、单文档核对或轻量只读审查，人工在中性目录（如 `/tmp/...`）执行 `opencode run --standalone --agent plan`，避免自动加载整份仓库 `AGENTS.md`；
   - 仅将本任务直接相关的最小上下文落盘后传入。
2. **模型档位分级 + Prompt Cache 复用（立即可行，已随本轮收口）**：
   - 常规任务统一优先 `zhipuai-coding-plan/glm-5.3-flash`，仅复杂工程/疑难根因按需切 `glm-5.3`；
   - 同底座短间隔连续调用可提升前缀缓存命中（HARNESS-010 首次冷启动已观测到 `cache read: 384`）。
3. **Harness 提示词精简模式（后续演进建议，待另批审批）**：
   - 可在后续任务中为 `harness prompt/review` 增加 `--compact` 选项：仅输出「任务目标 + 范围边界 + 验收条件 + 目标文件清单」，裁剪历史背景、长日志与非直接相关章节，降低 `<PROMPT_FILE>` 自身膨胀。
4. **独立精简 Profile 隔离非必需插件/MCP（人工运维建议，本轮不改全局配置）**：
   - 未来若高频使用 OpenCode CLI 跑单发只读任务，可由人工维护一份独立的精简配置文件（关闭非必需 MCP/插件/技能自动发现），通过环境变量按次指定，将 15k 固定底座压到最小；本轮严格不触碰任何全局配置。

---

## 四、权限与计费边界核对（要求 4）

- **执行白名单**：`tools/harness/src/dispatch.ts` 中 `EXECUTABLE_ADAPTERS` 仍硬编码为 `['mock']`；`OpenCodeGLMAdapter` 无 `execute` 方法，任何对非 `mock` 通道的 `--run` 均返回 `DISPATCH_EXEC_NOT_OPEN`。
- **人工审批**：`DEFAULT_PROVIDERS['opencode-glm'].auth` 仍为 `'unconfirmed'`；未确认授权前 `dispatch --channel opencode-glm` 仍拒绝（`PROVIDER_AUTH_UNCONFIRMED`）。
- **只读权限**：计划显式携带 `--agent plan` 且不含 `--auto`，拒绝文件编辑与终端执行。
- **计费边界**：仅允许 `zhipuai-coding-plan`（`/api/coding/paas/v4` 套餐端点），禁止通用按量端点 `/api/paas/v4` 及其他付费通道；单次触发、失败即停、不自动重试、不并发。
- **零越界**：未发起任何真实模型调用；未改全局配置、仓库根 `harness.config.json`、业务代码或部署流程。

---

## 五、改动文件与验证结果（要求 5）

### 5.1 改动文件清单

- `tools/harness/src/config.ts`：`DEFAULT_PROVIDERS['opencode-glm'].modelRef` 收口为 `zhipuai-coding-plan/glm-5.3-flash`，同步更新 `note` 与注释。
- `tools/harness/src/adapters.ts`：`OpenCodeGLMAdapter.buildPlan` 的 `argv` 增加 `--standalone`、`--agent plan`、`--archived`，同步更新 `notes`。
- `tools/harness/tests/provider.test.mjs`：同步 `opencode-glm` 计划断言，新增 HARNESS-011 回归用例（Flash 默认优先 + 按需覆盖 `glm-5.3` + 边界不松动）。
- `tools/harness/tests/hardening.test.mjs`：同步 `dispatch` 渲染文本中安全词元原样断言。
- `tools/harness/README.md`：更新 `opencode-glm` 表格说明、硬护栏口径、15001 输入 Token 上下文精简建议及测试计数（145 用例）。
- `docs/workflow/tasks/HARNESS-011.md`：本交付报告。

### 5.2 验证实录

```bash
cd tools/harness && npm test
# 结果：145/145 pass, 0 fail (duration ~7.5s)

../../app-react/node_modules/.bin/tsc -p tsconfig.json
# 结果：exit 0（零类型错误）
```

---

## 六、等待验收

HARNESS-011 已按要求完成收口，等待用户/GPT 验收。未做提交、推送或部署。
