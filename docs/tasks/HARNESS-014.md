# HARNESS-014 · 真实项目接入验证（yuwen-game / cat-ai-assistant）

- **状态**：fix-done（调查报告 + 用户授权的三项执行批均已完成，见 §九；复核归 GPT/用户）
- **优先级**：高（独立工程复用能力的首个双项目实证）
- **责任角色**：执行工程师（GLM-5.3 Flash / ZCode）
- **依赖**：HARNESS-013（独立工程拆分，已通过 GPT 验收）；基线 = ai-harness `master` @ `358d65c`（v0.3.0）
- **纪律声明**：本轮对两个业务项目**只读调查**（唯一读取外的动作 = 从 cat-ai-assistant 复制 4 份文档到 /tmp 模拟仓，源文件零触碰）；不新增/不修改任何项目配置（拟议配置仅落本报告与 /tmp 模拟，正式写入待用户批准）；yuwen-game 旧版 `tools/harness/` 原样保留零触碰；不发起真实模型调用（mock 本地占位除外）；不扩大执行权限（`EXECUTABLE_ADAPTERS=['mock']` 原样）；不推送、不部署。

## 一、用户任务定义（原文口径）

1. 核对两个工程的现有任务体系、研发规范和配置。
2. 优先适配已有文档结构，不新建重复的任务账本。
3. 检查项目配置、任务状态、模型路由的兼容性。
4. 验证 status、next、task、prompt、review、providers、dispatch 七个命令。
5. 输出各项目最小接入方案和日常使用说明。
6. 核对跨项目上下文和任务数据相互隔离。

## 二、两项目现状调查（只读）

### 2.1 yuwen-game（项目 A · 首个使用方）

| 项 | 现状 | 结论 |
|---|---|---|
| 任务体系 | `docs/workflow/TASK_QUEUE.md`（16 任务 FLOW-001~016，标准六列表格）+ `docs/workflow/tasks/` 任务文档 + 表前快照/表后领取纪律 | harness 原生格式，零适配 |
| 研发规范 | `docs/AI_WORKFLOW.md`（workflowDoc 指向）+ 仓库根 AGENTS.md | 与提示词开场指令衔接正常 |
| 项目配置 | 仓库根 `harness.config.json`（HARNESS-012 通用化版：repoDirs=[app-react, supabase] 等） | 加载通过全部硬化校验 |
| 旧版副本 | `tools/harness/`：`src/` 10 模块 + `harness.ts` 与独立工程**逐字节一致**（`diff -rq` 零差异） | 双端同步在位，退役另行批准（红线 9） |

### 2.2 cat-ai-assistant（项目 B · 拟接入）

| 项 | 现状 | 结论 |
|---|---|---|
| 任务体系 | `docs/CURRENT_SPRINT.md`（唯一工单入口，174.5K）：冻结候选表 + 叙事工单看板 + **尾部已有 ID 首列工单表**（`\| ID \| 状态 \| 主负责人 \| 依赖 \| 交付 \|`，29 行，第 343 行起）；任务文档在 `docs/design-v1/` | 已有账本，**不新建**——接入 = 让 harness 直读此表 |
| 研发规范 | 根 AGENTS.md（协议入口）+ `docs/AI_WORKFLOW.md` V2：调度矩阵、工单生命周期 `READY → RUNNING → REVIEW → DONE`（+BLOCKED/SUPERSEDED）、回传模板 | workflowDoc 直接指向现有 `docs/AI_WORKFLOW.md` |
| 角色分工 | GPT-6.2 Sol / ZCode GLM-5.3 Flash / ZCode GLM-5.3 / OpenCode Qwen / 火山方舟 / 人类负责人 | 与内置六通道及角色路由关键词天然对齐 |
| 项目配置 | **无** `harness.config.json` | 无配置时 fail-closed：`QUEUE_MISSING`（默认布局），不猜测 |

## 三、兼容性核对（任务要求 3）

### 3.1 状态词汇兼容（关键发现）

- 队列解析器 `normalizeStatus` 取状态单元格**首个 ASCII 词元并转小写**（src/queue.ts:41）：喵懂大写生命周期天然归一——`READY→ready`（锚定 executable）、`REVIEW→review`（锚定 reviewable）、`DONE/BLOCKED` 同理。
- **CJK 括注被容忍**：`DONE（GPT 接受补正⑤）` → 首词元 `DONE` → `done`。现行表中 22/29 行已可直接归类。
- **纯自由文本状态 fail-closed**：`分项推进，文字内测额度已放开`、`Web 公开入口已上线`、`正式 Web 已发布（真机待验）` 三行归「未知状态」（不猜测、不推荐）——接入时改为协议词元开头（如 `RUNNING（文字内测额度已放开）`）即可。
- **自定义状态走非调度分组**：`running` 进 `inProgress`、`done`/`superseded` 进 `done`——均在硬化锚点允许范围（可调度入口 executable/reviewable 成员锚定协议字面量不动，配置只能收紧）。拟议配置经实测加载通过全部 F3 锚点校验。
- yuwen-game 状态词汇 = 协议默认（proposed/ready/review/fix-done/accepted/blocked），零配置差异。

### 3.2 模型路由兼容

- 内置路由规则（`gpt|chatgpt|codex`→codex、`qwen|opencode`→qwen、`flash`→zcode/GLM-5.3 Flash、`glm|zcode`→zcode/GLM-5.3、`火山|方舟|volc`→volc-ark）覆盖两项目全部角色写法（实测：`GLM-5.3 Flash / ZCode`→flash 规则、`Codex / GPT-6.2 Sol`→codex 规则、`Qwen`→qwen 规则）。
- 角色列探测要求表头含「角色/应用」：yuwen 的「角色 / 应用」✓；cat 现表头「主负责人」**探测不到** → 角色列空 → 走兜底路由（fail-safe 不 fail-open，`（未能识别）/ 请人工指派`）。接入只需表头改为「角色 / 主负责人」。
- 审查固定路由 qwen（Qwen4-Max / OpenCode）与两项目「独立走查归 Qwen」的协议一致。

### 3.3 ID 形制兼容

- 默认 `idPattern`（`^[A-Z][A-Z0-9]*-[0-9]{3,}$`）覆盖 yuwen 全部 FLOW-xxx 与 cat 的 `INT-001`/`PERF-001`，但**不收** cat 的多段工单号（`CLINIC-A2UI-001`、`LIVE-001-RUN`、`INT-HEALTH-FAMILY-001`）。
- 拟议 `^[A-Z][A-Z0-9]+(?:-[A-Z0-9]+)+$`（≥2 个大写段）：实测收全部多段工单号，且不误收优先级（P1）、SHA、日期（20261202）、场景号（D1/S8）等词元；依赖列粘连线（`INT-003资产基线3d2bdea`）仍被 suspicious 启发式正确拦截。

### 3.4 文档路径约定差异（记录，不改码）

- 证据启发式按**仓库根**解析路径（src/taskdoc.ts:90 `resolve(root, ref)`）；cat 文档习惯文档相对链接（`../CURRENT_SPRINT.md`）→ 显示为「缺失」候选。属降噪噪声（缺失项仅标注供审查者核对，不作事实断言），新任务文档建议根相对写法（`docs/CURRENT_SPRINT.md`）。

## 四、七命令验证实录（任务要求 4）

### 4.1 yuwen-game（`--root` 直指，全部实测）

| 命令 | 结果 |
|---|---|
| `status` | ✅ 16 任务全量归类（8 accepted / 6 待审查 / 1 ready / 1 blocked）；FLOW-001 文档状态冲突、FLOW-012 文档缺失、FLOW-013/014 依赖字段异常（自然语言依赖单元格）均如实告警 |
| `next` | ✅ 推荐 FLOW-012（唯一 ready+依赖就绪）；角色「待领」正确走兜底路由 |
| `task FLOW-013` | ✅ 队列登记 + 96K 任务文档全文 |
| `prompt FLOW-012` | ✅ 拒绝 `TASKDOC_MISSING`（exit 1）——文档缺失不猜 |
| `prompt FLOW-013` | ✅ 拒绝 `TASK_NOT_EXECUTABLE`（review 状态不可执行） |
| `review FLOW-010` | ✅ 生成 Qwen 独立审查提示词，证据索引逐项核对存在性（repoDirs=app-react 生效） |
| `providers` | ✅ 六通道 + 路由 + 护栏一览（opencode-glm `ZHIPU_API_KEY` 仅查在场性） |
| `dispatch FLOW-015` | ✅ DRY-RUN 调度计划（qwen 人工接续，无 `--auto`，状态流转归人工） |

**双端一致性**（独立工程 vs 语林仓内旧副本，同参逐字节 diff）：status / next / providers / task / dispatch **0 行差异**；review **仅「只读生成于 <时间戳>」1 行差异**——符合 HARNESS-013 验收口径。

### 4.2 cat-ai-assistant

**(a) 真实仓库现状（无配置）**：`status` → `QUEUE_MISSING`（指认 `docs/workflow/TASK_QUEUE.md` 缺失，提示检查 `--root/--config`）——fail-closed，零写入。

**(b) 拟议配置 + 现行看板原文**（/tmp 模拟仓 `/tmp/h014-cat-sim/`，仅复制真实文档）：解析器**直接命中现行尾部工单表**，29 行全部入册；22 行 DONE/REVIEW/BLOCKED 正确归类，3 行自由文本状态判「未知」，散文依赖单元格逐行告警——现有账本结构兼容度超预期，无需新建账本。

**(c) 拟议配置 + 最小表改造**（模拟仓内改 4 处：表头 2 格 + 3 行状态词元化 + 增 4 行新工单示例）：

| 命令 | 结果 |
|---|---|
| `status` | ✅ 33 任务、**未知状态清零**；proposed（🔒 CAT-HARNESS-001）/ running（🔨 LIVE-001-RUN）/ done×25 / review×4 / ready×1 / blocked×1 全部正确分组 |
| `next` | ✅ 推荐 CLINIC-GENUI-APPETITE-001（ready + 依赖 CLINIC-GENUI-SEMANTIC-001:✓） |
| `task CLINIC-A2UI-001` | ✅ 队列登记 + 复验报告全文 |
| `prompt CLINIC-GENUI-APPETITE-001` | ✅ 正例生成（GLM-5.3 Flash / ZCode 路由命中） |
| `review CLINIC-A2UI-001` | ✅ 正例生成（Qwen4-Max 审查路由），证据索引含缺失项标注 |
| `providers` | ✅ 项目名 cat-ai-assistant + 六通道护栏 |
| `dispatch CLINIC-GENUI-APPETITE-001` | ✅ DRY-RUN（zcode 人工接续） |
| `prompt CAT-HARNESS-001` | ✅ 拒绝 `TASK_NOT_AUTHORIZED`（proposed 待授权，`--force` 不可越过） |
| `dispatch … --run`（zcode） | ✅ 拒绝 `DISPATCH_EXEC_NOT_OPEN`（白名单仅 mock） |
| `dispatch … --run --channel mock` | ✅ 本地占位执行贯通（零网络零凭据零写入） |

## 五、跨项目隔离核对（任务要求 6）

1. **配置绑定 root**：`--root <项目>` 无配置时用默认布局且**不回退 cwd**；`--config` 一旦给出，root 恒为配置文件所在目录（src/config.ts:547）——A 项目配置不可能套到 B 项目根。
2. **cwd 发现各自归位**：cwd=语林 → 发现语林配置；cwd=喵懂 → git 根无配置 → 默认布局 `QUEUE_MISSING`；cwd=ai-harness 自身 → 同样 `QUEUE_MISSING`（本仓无配置无队列，不会误读使用方数据）。
3. **提示词上下文零串仓**：语林 review 输出中 cat/h014 字样 0 处；模拟仓 prompt 中语林字样 0 处（输出仅含本仓根相对路径 + 任务文档内容）。
4. **零共享状态**：harness 只读不写、无缓存/锁/状态文件，每次运行从各自队列+配置全新读取——隔离是结构性的。
5. **业务仓零写入复核**：两仓 `git status` 的未提交改动均为本轮之前的既有状态（语林验收材料/图片、喵懂当日看板编辑），本轮工具调用对两仓只有读与向外复制。

## 六、最小接入方案与日常使用说明（任务要求 5）

### 6.1 yuwen-game：**零改动，已接入**（现状即终态）

日常入口（任选其一）：

```bash
node /Users/baixuefeng01/spaces/ai-harness/harness.ts --root /Users/baixuefeng01/spaces/yuwen-game status
cd /Users/baixuefeng01/spaces/yuwen-game && node /Users/baixuefeng01/spaces/ai-harness/harness.ts next   # cwd 自动发现配置
```

日常循环：`status`（总览）→ `next`（推荐）→ `prompt/review <ID>`（复制提示词到 ZCode/OpenCode 会话）→ 模型回传证据人工归档到任务文档 → **人工**在 TASK_QUEUE 流转状态。旧副本 `tools/harness/` 继续可用（输出逐字节一致），退役另开任务。

队列卫生提示（现状告警，人工择机处理，非接入阻塞）：FLOW-012 缺任务文档（prompt/dispatch 拒绝）；FLOW-013/014 依赖列是叙述文字（判「依赖字段异常」不推荐执行）——依赖列写任务 ID 或「无」，叙述移入任务列。

### 6.2 cat-ai-assistant：一次小型人工接入批（**方案待用户确认后执行**，本轮不写入）

**第 1 步 · 仓库根新增 `harness.config.json`**（拟议全文，模拟仓已验证通过全部硬化校验）：

```json
{
  "project": "cat-ai-assistant",
  "queuePath": "docs/CURRENT_SPRINT.md",
  "tasksDir": "docs/design-v1",
  "workflowDoc": "docs/AI_WORKFLOW.md",
  "templateDoc": "docs/AI_WORKFLOW.md",
  "repoDirs": ["android", "ios"],
  "idPattern": "^[A-Z][A-Z0-9]+(?:-[A-Z0-9]+)+$",
  "statuses": {
    "known": ["proposed","ready","doing","review","changes_requested","accepted","blocked","fix-done","running","done","superseded"],
    "done": ["accepted","done","superseded"],
    "reviewable": ["review","fix-done"],
    "executable": ["ready","changes_requested"],
    "pendingAuth": ["proposed"],
    "inProgress": ["doing","running"],
    "blocked": ["blocked"]
  }
}
```

要点：队列 = 现有 `CURRENT_SPRINT.md`（不新建账本）；`done` 组并入喵懂 `DONE/SUPERSEDED`（依赖完成判定同口径）；可调度入口分组与默认一致（锚点原样）；`proposed` 保留待授权语义供新工单走「先授权后执行」。

**第 2 步 · 工单表最小改造**（CURRENT_SPRINT.md 尾部既有表，改表头不改结构）：

- 表头：`| ID | 状态 | 主负责人 | 依赖 | 交付 |` → `| ID | 状态 | 角色 / 主负责人 | 依赖 | 任务/交付 |`（角色列可被路由探测；可选再加「优先级」列，缺省 P? 不影响）。
- 状态卫生：状态列以协议词元开头（大写原样保留），注释放全角括号内——如 `RUNNING（文字内测额度已放开）`、`DONE（正式 Web d309ade 已发布，真机待验）`；仅 3 行需改。
- 依赖卫生：依赖列写工单 ID 或「无/—」，叙述（「GPT 复核」「用户已批准…」）移入交付列——否则该行判「依赖字段异常」不推荐执行（fail-closed 保护，非报错停机）。
- 新工单（CLINIC-* 系）补入表内成行，行内链接指向 `docs/design-v1/` 的实施/复验文档；叙事看板保留在表外作为回传审计流。

**第 3 步 · 使用**（与 6.1 同款循环）：

```bash
node /Users/baixuefeng01/spaces/ai-harness/harness.ts --root /Users/baixuefeng01/spaces/cat-ai-assistant status|next|task <ID>|prompt <ID>|review <ID>|providers|dispatch <ID>
```

新工单流程：登记 `PROPOSED` 行 → 用户/GPT 授权后**人工**改 `READY` → `prompt` 生成提示词交对应模型 → 回传证据归档 design-v1 → 状态 `REVIEW` → `review` 生成 Qwen 审查提示词 → 通过后 `DONE`。发布/合 main 等授权边界与现行 AGENTS.md 完全一致，harness 不代行任何一步。

### 6.3 通用注意事项

- **提示词体量与队列文件大小成正比**：`prompt/review` 收录表前+表后全部内容（src/prompt.ts:76,140）。语林 7.8K 队列无感；喵懂看板 174K 会全量入提示词。建议喵懂按其既有惯例把已收口叙事归档进 `docs/design-v1/`（如各工单 REPORT），看板保留活账——属文档治理，不涉 harness 改码。
- 任务文档建议根相对路径引证据（喵懂现有 `../X.md` 写法会显示为缺失候选，仅噪声）。
- 真实通道（opencode-glm）授权与开放仍按 HARNESS-010 口径：`auth` 置 `confirmed` 属用户显式决策，本轮未动。

## 七、验证环境与基线复核

- ai-harness `master` @ `358d65c`，本轮**零源码/测试改动**：`npm test` 163/163 全绿、`npm run typecheck` exit 0（复核实测）。
- 模拟验证产物：`/tmp/h014-cat-sim/`（临时目录，重启即失；含拟议配置、改造后看板副本、4 份自喵懂复制的真实文档 + 1 份合成的 CLINIC-GENUI-APPETITE-001 任务文档示例）。
- 本轮未发起任何真实模型调用（唯一「执行」= mock 本地占位）；未推送、未部署；yuwen-game 旧版原样保留。

## 八、结论

1. **复用能力实证通过**：yuwen-game 零改动即用（七命令 + 双端逐字节一致）；cat-ai-assistant 经 /tmp 模拟证明**一次配置 + 看板表头/状态卫生的小型人工批次**即可接入，全程不新建账本、不复制 harness 源码进业务仓、不改 harness 一行代码。
2. **兼容性结论**：状态词汇（大写归一 + CJK 括注容忍 + 自定义非调度分组）、模型路由（角色关键词全覆盖）、ID 形制（多段正则）三方面均找到无改码适配路径；fail-closed 行为（未知状态/依赖异常/待授权/执行白名单）在两个真实数据集上全部按设计工作。
3. **待用户决策**：①喵懂接入批是否执行（6.2 方案，写入仅 `harness.config.json` + CURRENT_SPRINT.md 表内改造）；②语林队列卫生三项是否择机清理；③均不阻塞，harness 侧无后续任务欠账。

## 九、执行批实录（2026-12-03，用户三项授权后）

用户批复：①执行喵懂接入批；②清理语林队列卫生三项；③看板体量按建议归档。本批对两个业务仓库的写入如下（**均未提交 git**，留在工作区供 GPT/用户复核；未改任何任务状态语义之外的内容、未代行任何状态流转）：

### 9.1 语林（yuwen-game）

| 写入 | 内容 | 验证 |
|---|---|---|
| 新增 `docs/workflow/tasks/FLOW-012.md` | 按仓库 TASK_TEMPLATE 撰写任务定义（口令验证明文环境降级闸；状态行 ready 与队列一致，领取/交付节留白待执行者补） | `prompt FLOW-012` 由 TASKDOC_MISSING 拒绝转为正例生成；`dispatch FLOW-012` DRY-RUN 通过 |
| 队列 2 格修正 | FLOW-013 依赖列「整批终验等 D1/E1 复验」→ `FLOW-010`（按其任务文档「E 批须等 FLOW-010 accepted」转录）；FLOW-014「实体 iPad 留整批终验」→ `无`（任务文档已载「本批待实体 iPad 终验」，门槛注记非任务依赖） | `status` 两行 ⚠依赖字段异常 清零、解析警告清零；FLOW-013 显示 `依赖:FLOW-010:review` 如实 |

### 9.2 喵懂（cat-ai-assistant）

| 写入 | 内容 |
|---|---|
| 新增 `harness.config.json`（仓库根，1.5K） | 6.2 拟议配置原样落位（queuePath=CURRENT_SPRINT.md / tasksDir=design-v1 / 多段 idPattern / running·done·superseded 自定义状态进非调度分组），加载通过全部 F2/F3 硬化校验 |
| `docs/CURRENT_SPRINT.md` 重构（179,543 → 21,004 字节，−88%） | ①新增「## 工单队列（机器可读）」节：表头改 `角色 / 主负责人`+`任务/交付`，29 既有行依赖列卫生（散文→工单 ID/无，注记移入交付列），3 行自由文本状态词元化（RUNNING/DONE×2），增补 10 行新纪元工单（PRODUCT-BENCHMARK/CLINIC-* 系，状态按看板叙事已宣告值转录）；②工单看板叙事保留 9 组活账（PRODUCT-BENCHMARK ×3 产品决策待办、A2UI 发布+复验、DEMO+GLM 待处理缺陷、APPETITE、LIVE-001-RUN、CLINIC-SESSION 复验），109 组已收口叙事**原样随迁**归档；③冻结候选表/用户后续决策点/进度节原样保留 |
| 新增 `docs/design-v1/SPRINT_ARCHIVE_20261203.md`（159,316 字节） | 归档承接全部随迁内容（含看板脚注与 UI-001 历史实施记录节），字节守恒核对：新看板 21,004 + 归档 159,316 ≈ 原文件 + 归档头注，零删除 |
| 新增 `docs/design-v1/CLINIC_GENUI_APPETITE_001.md` | 唯一 READY 工单的任务文档（内容自看板 Codex 复现叙事转录：候选 `3599f44`、修复口径、验证证据、未验边界），队列行挂链 |

**七命令真实仓复验（接入后）**：status（39 任务、未知状态 0、分类汇总正确）／next（推荐 APPETITE-001，flash 路由）／task（CLINIC-SESSION-001 队列登记+实施单全文）／prompt（正例 15,962 字节）／review（正例 27,195 字节，证据索引全部 ✓ 真实存在）／providers／dispatch（DRY-RUN，zcode 人工接续）——全部通过。

**体量效果**：prompt/review 提示词从「全量看板（179.5K）+任务文档」量级降至 16K/27K——归档后表前内容仅剩更新说明+冻结候选表+9 组活账。

### 9.3 边界与遗留

- 两业务仓库的改动**未提交**（语林工作区另有其既有未提交验收材料；喵懂 CURRENT_SPRINT.md 原有 staged 版本未动，本轮改动叠加于工作区）——提交时点与方式归各仓库负责流程。
- 喵懂旧 P0 纪工单的 26 行「⚠任务文档缺失」告警保留（历史工单不补文档；告警仅提示 task/prompt/review 拒绝，不影响 status/next 归类）。
- 喵懂 AGENTS.md「开工必读」未加 harness 入口提及（协议入口文档归 GPT/用户编辑）；日常用法见本报告 6.1/6.2。
- 遗留开放项（非本轮范围）：看板「GLM 待处理的展示缺陷」（i18n `%{…}` 插值）尚无工单 ID，待 GPT/用户立项；APPETITE-001 发布授权、A2UI 真实 MiMo/真机验收归用户。
