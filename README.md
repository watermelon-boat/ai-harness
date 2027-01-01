# ai-harness · 多模型协作只读 CLI + 最小调度框架（独立工程）

> 本工程由首个使用方仓库（yuwen-game）的 `tools/harness/` 于 HARNESS-013（2026-12-03）复制拆分而来——
> 源码零业务预设（不硬编码任何项目的目录/依赖/产品术语），业务项目只保留项目配置（`harness.config.json`）、
> 任务队列与研发规范。版本基线 = 拆分时已通过 GPT 解耦验收的 v0.3.0。
> 起家史与考证出处（harness 自身任务沿革，拆分时随迁至 `docs/tasks/`）：
> `docs/tasks/HARNESS-001.md`（初版）、`HARNESS-003.md`（P2 定向修复）、`HARNESS-006.md`（M4 调度框架）、
> `HARNESS-012.md`（通用化解耦）、`HARNESS-013.md`（独立工程拆分）；接入调查：`docs/tasks/HARNESS-005.md`。
> 下文语林示例 = 首个使用方（first consumer）示范。
> 仓库：公开 `github.com/watermelon-boat/ai-harness`（MIT License，欢迎 issue / PR）。

多模型协作**只读 CLI + 最小调度框架**：把「查任务 → 选模型 → 拼上下文 → 复制提示词」的人工循环压缩成五条命令，并以 `providers`/`dispatch` 把模型通道、授权状态与调度计划显式化。

- **运行时零 npm 依赖**（纯 Node 原生能力 + TypeScript 直跑，须 **Node ≥ 22.18**；实测 Node 22.20.0 / 26.10.0）；devDependencies（typescript/@types/node，HARNESS-012 起自持）仅 typecheck 用
- `TASK_QUEUE.md` 是**唯一状态事实源**——harness 只读它，不建第二套状态、不写任何文件
- 状态更新永远由人工在队列完成（协议 §3「状态更新前复读队列」不受影响）
- **M4 权限边界（HARNESS-006）**：真实模型调用未开放——`dispatch` 默认 dry-run 只生成计划，`--run` 执行白名单硬编码为 `mock`（本地模拟，不联网/不读凭据/不写文件）；未确认订阅授权的通道（`auth=unconfirmed`）不可调度；计划不含 `--auto`（不自动批准工具权限）

## 快速开始

```bash
node /path/to/ai-harness/harness.ts --help          # 用法总览
node /path/to/ai-harness/harness.ts status          # 队列总览（默认 = cwd 所在项目）
node /path/to/ai-harness/harness.ts --root /path/to/repo status   # 显式指定使用方仓库根
node /path/to/ai-harness/harness.ts next            # 下一项推荐
node /path/to/ai-harness/harness.ts --root /path/to/repo task FLOW-003
node /path/to/ai-harness/harness.ts prompt <ID>     # 须可执行（授权+依赖）
node /path/to/ai-harness/harness.ts review FLOW-003 # 须待审查（review/fix-done）
node /path/to/ai-harness/harness.ts providers       # 模型通道一览（授权/可调度性/审批要求）
node /path/to/ai-harness/harness.ts dispatch <ID>   # 调度计划（默认 dry-run）
node /path/to/ai-harness/harness.ts snapshot        # 输出 v1 JSON 快照（供界面消费）
```

也可以从任意子目录运行：配置自 cwd 向上发现（使用方仓库根 `harness.config.json`）。

## 命令一览

| 命令 | 作用 | 关键闸门 |
|---|---|---|
| `status` | 进度快照、任务分类总览、阻塞与待决事项 | — |
| `next` | 推荐下一项可执行任务 + 模型（优先级→队列序） | 可执行 = `ready`/`changes_requested` 且依赖全 `accepted`、依赖字段可解析；`proposed` 永不推荐 |
| `task <ID>` | 队列登记 + 任务文档全文（边界/验收在文档内） | 无效 ID / 文档缺失 → 明确报错（exit 1） |
| `prompt <ID>` | 执行提示词：§5 最短入口 + 基线 + 依赖 + 文档全文 + 纪律 | 未授权拒绝（`--force` 也不可越过）；依赖字段异常拒绝（`TASK_DEPS_INVALID`，`--force` 不可越过）；依赖未完成默认拒绝（`--force` 可越过，留给用户明示授权的跨依赖执行）；依赖成环拒绝 |
| `review <ID>` | 审查提示词 + 证据索引（自动提取文档内路径并核对存在性） | 仅 `review`/`fix-done`（协议级锚定，见「配置硬化」）可审 |
| `providers` | 模型通道一览：接入方式、订阅授权状态、可调度性、审批要求与路由表 | 只读；`--force/--channel/--run` 均拒绝 |
| `dispatch <ID>` | 读取任务 → 解析通道 → 生成调度计划（**默认 dry-run 不发起模型调用**） | 未授权（`proposed`）拒绝且 `--force/--channel` 不可越过；未确认授权通道拒绝（`PROVIDER_AUTH_UNCONFIRMED`）；本轮无适配器通道拒绝（`PROVIDER_NOT_DISPATCHABLE`）；复用 prompt/review 依赖与文档闸门；`--run` 仅 mock 通道可用（代码级白名单 `EXECUTABLE_ADAPTERS`，配置不可放开），其余一律 `DISPATCH_EXEC_NOT_OPEN` |
| `snapshot` | 输出 v1 JSON 快照（stdout 仅含单个 JSON 对象与换行，供可视化协作台消费） | 只读、无位置参数；`--force/--channel/--run` 均拒绝；配置/队列/参数错误走 stderr、exit 1 且 stdout 为空 |

### JSON 快照（`snapshot`，v1 契约）

`snapshot` 复用现有配置加载、队列解析、视图构建与推荐逻辑，采用严格字段白名单——不附加原始配置、任务全文、提示词、调度命令、环境变量或凭据。

```bash
# 查看夹具快照
node harness.ts --root tests/fixtures/mini snapshot

# 安全重定向到临时文件（避免写入业务仓）
node harness.ts --root /path/to/local/project snapshot > /tmp/project.snapshot.json
```

关键字段：
- `schemaVersion`：固定整数 `1`
- `generatedAt`：UTC ISO 8601 生成时刻
- `project`：`{ name, queuePath }`（路径统一 `/` 分隔，超出项目根外时为 `null`）
- `tasks[]`：保持队列行序，含 `id`、`status`、`statusRaw`、`category`、`priority`、`role`、`summary`、`queueLine`、`queueReady`、`blocker`、`dependencies[]`、`document`（`{ path, exists, statusConflict }`）、`diagnosticCodes[]`（`TASK_STATUS_UNKNOWN` / `TASKDOC_MISSING` / `TASKDOC_STATUS_CONFLICT` / `TASK_DEP_CYCLE` / `TASK_DEPS_INVALID`）
- `next`：`{ kind: "execute", taskId, model, alternativeIds }` 或 `{ kind: "none" }`
- `warnings[]`：队列解析器的非致命警告文本（合法空队列时 `tasks` 为空、`next.kind` 为 `"none"`）

JSON 示例（节选）：

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-04T00:00:00.000Z",
  "project": { "name": "mini", "queuePath": "queue/BOARD.md" },
  "tasks": [
    {
      "id": "T-002",
      "status": "ready",
      "statusRaw": "ready",
      "category": "executable",
      "priority": "P0",
      "role": "GLM Flash / ZCode",
      "summary": "可执行任务",
      "queueLine": 9,
      "queueReady": true,
      "blocker": null,
      "dependencies": [
        { "id": "T-001", "status": "accepted", "category": "done", "ok": true, "missing": false }
      ],
      "document": { "path": "cards/T-002.md", "exists": true, "statusConflict": false },
      "diagnosticCodes": []
    }
  ],
  "next": {
    "kind": "execute",
    "taskId": "T-002",
    "model": {
      "channel": "zcode",
      "model": "GLM-5.3 Flash",
      "app": "ZCode",
      "kind": "exec",
      "duty": "明确范围的常规工程任务"
    },
    "alternativeIds": ["T-009"]
  },
  "warnings": [
    "第 17 行（T-010）依赖字段含不符合 idPattern（^T-[0-9]{3}$）的疑似任务 ID：t-002——已忽略且不推荐执行，请人工核对",
    "第 18 行（T-011）依赖单元格「见备注（纯散文）」未解析出任何任务 ID——按无依赖处理且不推荐执行，请人工核对"
  ]
}
```

退出码：`0` 正常（含「当前无可执行」这类信息性结果）；`1` 错误（错误码 + 人话信息走 stderr）。

## 本地只读看板（`viewer/`，HARNESS-018）

消费 `snapshot` v1 JSON 的纯静态页面，双击 `viewer/index.html` 直接在本地浏览器打开（经典脚本 + 相对资源，零外部请求，可离线使用）。运行时零 npm 依赖不变。

```bash
# 1) 在目标项目导出快照（重定向到业务仓外的临时文件）
node harness.ts --root /path/to/project snapshot > /tmp/project.snapshot.json

# 2) 打开看板并选择该 JSON（可一次多选）
open viewer/index.html     # macOS；或浏览器直接打开该文件
```

能力与口径（v0.4.0 首版）：

- **导入与切换**：多份快照按「导入文件 + 序号」区分，同名项目 / 相同工单 ID 各自独立；导入失败逐文件显示文件名与原因（JSON 解析错误 / 未知 schema 版本 / 字段缺失），已导入项目不受影响。数据仅保留在页面会话，刷新回到导入入口，全程不写任何文件。
- **项目看板**：状态计数、CLI 推荐项（`next`，点击可进详情）与按状态 / 工单 ID / 关键词筛选的工单列表；`category`、`queueReady` 与诊断码以文字标识呈现（可执行 / 待授权 / 依赖阻塞 / 依赖字段异常 / 依赖成环 / 文档缺失 / 状态未知）。队列解析警告（`warnings`）随项目展示。
- **任务详情与交接**：队列来源（`queuePath` + `queueLine`）与任务文档路径定位（`null` 显示「路径不可用」；`document.exists` 独立呈现）；一层直接依赖图，节点可切换到同项目依赖任务，缺失依赖保留占位并说明，环路以诊断标签呈现、不递归展开，依赖列表本身键盘可操作。队列就绪且文档在位的任务提供**执行交接短句**，待审查且文档在位的任务提供**审查交接短句**——纯文本（项目名 + 任务 ID + 交接动作），复制后由人回到对应项目以 CLI 实时核对；剪贴板不可用时展示可手动选中的文本。
- **安全基线**：快照字符串一律按纯文本渲染（摘要中的标记字符原样显示，不做 HTML/Markdown 解析）；看板对快照只读，不回写队列。

局限（按 HARNESS-018 边界）：无实时文件读取 / 自动刷新 / 证据预览 / 报告导出，后续独立任务排期。

## 真实运行示例（2026-11-22，语林队列 = 使用方示范，节选）

```console
$ node /path/to/ai-harness/harness.ts --root /path/to/yuwen-game status
语林 · 当前任务队列 —— harness 只读汇总
事实源：docs/workflow/TASK_QUEUE.md（TASK_QUEUE.md 为唯一状态真源，本命令不写任何文件）

## 队列快照
- 启动快照：2026-11-22，`feat/v2-polish` @ `12c0152`。…
- 整体进度（引自队列）：固定精修进度：6/10（60%），2 进行中、2 待完成；以最新账本为准。

## 任务总览（5）
  🔍 FLOW-001  P0  Qwen / OpenCode  → review  依赖:无  ⚠文档状态冲突(ready)
  🔍 FLOW-002  P0  GLM-5.3 / ZCode  → fix-done  依赖:FLOW-001:review
  🔍 FLOW-003  P0  GLM Flash / ZCode  → review  依赖:FLOW-002:fix-done
  🔒 FLOW-004  P1  GPT / ChatGPT  → proposed  依赖:FLOW-003:review  ⚠任务文档缺失
  🔨 FLOW-005  P0  GLM Flash / ZCode  → doing  依赖:FLOW-003:review

## 阻塞与待决事项
- ⚠ FLOW-001：任务文档状态「ready」与队列「review」不一致——以队列为准，请人工核对后修正文档
- ⚠ FLOW-004：任务文档缺失（docs/workflow/tasks/FLOW-004.md）——task/prompt/review 命令将拒绝该任务
- 🔒 FLOW-004：待授权（proposed）——未获用户批准不得执行；依赖 FLOW-003:review

$ node /path/to/ai-harness/harness.ts --root /path/to/yuwen-game review FLOW-003 | sed -n '/证据索引/,/^## 5/p'
## 4. 证据索引（自动提取自任务文档，存在性已核对——缺失项优先追问）
- ✓ 文件　docs/handoff/all-stage-scenes/remaining19-v1/seam-pixel-v1/GLM-FINAL-LOCAL-CHECK.md
- ✓ 文件　app-react/src/components/WorldMap.tsx
- ✓ 目录　docs/handoff/all-stage-scenes/flow-003-verify/
- ✗ 缺失　tests/t83/t85/t88        ← 文档内简写引用，供审查者追问
- ✗ 缺失　dist/js/

$ node /path/to/ai-harness/harness.ts --root /path/to/yuwen-game prompt FLOW-004
harness 错误 [TASK_NOT_AUTHORIZED]：FLOW-004 状态为 proposed（待授权）：未获用户批准的任务
不得生成执行提示词，--force 亦不可越过授权边界。
```

可执行任务的 prompt 正例见测试夹具（`--root tests/fixtures/mini`，任务 T-002）。

## M4 调度框架（HARNESS-006）：通道、路由与执行白名单

**通道注册表**（内置六通道，可在使用方 `harness.config.json` 逐键覆盖/新增；字段：`mode`（api/manual）、`auth`（none/confirmed/unconfirmed）、`adapter`（mock/opencode-glm/manual/none）、`label`、`note`，api 形态另需 `command`/`modelRef`/`envKeys`）：

| 通道 | 形态 | 授权 | 调度 | 依据 |
|---|---|---|---|---|
| `mock` | api | 无需 | ✅ 可执行（`--run`，本轮唯一） | 本地模拟：不联网、不读凭据、不写文件 |
| `opencode-glm` | api | ⚠️ 待确认 | ⛔ 不可用（确认后仅生成调用计划） | 官方 CLI（`opencode run --standalone --agent plan --model zhipuai-coding-plan/glm-5.3-flash --format json --archived --file '<PROMPT_FILE>'`，HARNESS-010 已验证）；常规任务优先 `glm-5.3-flash`（复杂工程可按需覆盖为 `glm-5.3`）；确认后把 `auth` 置 `confirmed` |
| `zcode` | manual | ✅ | 👤 人工接续 | 无外部驱动面（§4.2），沿用 M1 |
| `qwen` | manual | ✅ | 👤 人工接续 | Token Plan 条款禁止非交互/自动化批量调用（§4.5）——只拼上下文 |
| `codex` | manual | ✅ | ⛔ 不入调度（本轮无适配器） | HARNESS-006 首批范围；登录态不读取 |
| `volc-ark` | manual | ⚠️ 待确认 | ⛔ 不可用 | 超额按量计费风险（§4.6） |

**统一 Provider Adapter 接口**（`src/adapters.ts`）：`buildPlan(input) → DispatchPlan`（argv/env 在场性/步骤/护栏备注）+ 可选 `execute`（本轮仅 MockAdapter 实现）。dispatch 的闸门链：授权 → 状态可调度（review→审查 / executable→执行）→ 通道解析（`--channel` 显式或 `modelRouting` 角色路由，审查任务走 `reviewer` 固定路由）→ 授权状态 → 适配器在场 → prompt/review 既有依赖与文档闸门 →（`--run`）执行白名单。

**硬护栏**（任务权限要求逐条落地）：
- 仅采用官方支持接口；OpenCode 计划采用 HARNESS-010 已验证的 `--standalone --agent plan --archived` 只读形态（绕开后台常驻服务缺 `ZHIPU_API_KEY` 缺口、拒绝 edit/bash、覆盖 `orchestrator` 防多次调用），不含 `--auto`，notes 明示「不自动批准工具权限」；常规任务优先 `zhipuai-coding-plan/glm-5.3-flash`（复杂工程可按需在 `harness.config.json` 覆盖为 `zhipuai-coding-plan/glm-5.3`）；
- 环境变量只查**在场性**（`process.env[k] !== undefined`），绝不读取/展示值，更不碰各应用登录凭据文件；
- 不自动重试、不并发、不执行后续任务；不更新 TASK_QUEUE；不写任何文件；
- `--run` 白名单 `EXECUTABLE_ADAPTERS = ['mock']` 为**代码级硬闸**——配置改不动，真实通道调用一律 `DISPATCH_EXEC_NOT_OPEN`。

**OpenCode-GLM 上下文开销与精简建议（HARNESS-011）**：
- HARNESS-010 实测在中性目录（无仓库 `AGENTS.md`、26 字题面）下输入消耗 15001 tokens，主要来自 OpenCode 系统提示词、只读工具 schema、plan agent 指令及全局配置注入（`cost=0`，走套餐额度）。
- 人工执行精简建议：① 轻任务/纯文本审查在中性目录运行，避免自动吞入整份仓库 `AGENTS.md`；② 仅将本任务必需片段落盘传入；③ 常规任务优先 `glm-5.3-flash`，复杂工程再切 `glm-5.3`；④ 未来高频单发场景可通过独立精简 profile 隔离非必需 MCP/插件（不改使用方全局配置）。详细拆解见 `docs/tasks/HARNESS-011.md`。

**配置硬化（HARNESS-008-R1，含复核批修订）**：
- **通道词元校验（F2，加载期 fail-closed）**：api 通道的 `command`/`modelRef` 必须是**单个命令词元**（仅限 `字母/数字/_@%+=:,./-`，禁止空白与 shell 元字符、禁止前导「-」与「=」），`envKeys` 必须是合法环境变量名（`[A-Za-z_][A-Za-z0-9_]*`）——夹带空格旗标（如 `modelRef: '… --auto'`）即 `CONFIG_INVALID` 拒绝加载，配置不得向渲染命令行注入参数。**「=」开头词元拒绝（R1-R3 复审批）**：zsh 在**任意词位**（含参数位与 `--model` 值位）对 `=cmd` 做**等号展开**、改写为命令绝对路径（`zsh -f` 实测 `=printf` → `/usr/bin/printf`）——`command`/`modelRef` 以 `=` 开头即拒绝（中置「=」如 `a=b` 无展开语义，放行）；渲染层 `renderArgv` 同样对任意位的 `=` 开头词元加引号，参数按字面值往返。**命令首位（argv[0]）另有语法校验（复核批，R1-R2 补 `NAME+=`/`repeat`、R1-R3 补 `foreach`/`nocorrect`、R1-R4 按声明支持的 shell 语法全量对照）**：`command` 不得是 shell 歧义词——`NAME=` 与 `NAME+=` 赋值形态（含追加赋值；bash/zsh 实测首位均按变量赋值解析，命令名不执行）、**语法保留字**（`if`/`while`/`case`/`repeat`/`foreach`/`end`/`nocorrect`/`in` 等：首位被按语法解析而非运行命令——bash·sh 实测 syntax error，`while`/`until` 裸词还会令 zsh 挂起等待补全输入（比 parse error 更糟）；引号可中和此类，zshmisc(1) 明文保留字 unless quoted）与**引号不中和的内建**（R1-R4 复审批新类：zsh 前置修饰符 `noglob` 与 `exec`/`command`/`builtin`/`eval`/`source`/`.` 及 zsh 声明族 `declare`/`export`/`float`/`integer`/`local`/`readonly`/`typeset`——zshmisc(1) PRECOMMAND MODIFIERS 明示前置修饰符除 `nocorrect`（保留字）外都是内建命令，内建不受「保留字引号内不识别」约束，实测 `'noglob' print -r -- marker` 加引号仍吞下一词执行：渲染层引号仅提供文本引用，配置层必须承担拒绝）与**`%` 开头的作业控制词**（R1-R5 复审批：首位是 job spec——`%99999` 实测三 shell 裸词均进 fg 路径返回「no job control」（exit 1，非字面命令名查找的 127），bash/sh 加引号仍走 fg、仅 zsh 引号可中和，配置层必须拒绝；参数位 `%` 词元三 shell 实测字面保留，`modelRef` 值位不受影响）一律拒绝；`:` 是唯一放行的同名内建（空操作、丢弃参数、引号前后行为一致，无载荷吞并）；保留字区分大小写（`IF`/`REPEAT`/`ENDZONE` 是合法命令名）；`modelRef` 走 `--model` 值位（参数位是字面字符串），不做首位检查。**命令展示面向 POSIX sh / bash / zsh**：quoting 与首位校验以这三类 shell 的命令语法为准（首位词表 = 三类 shell 手册源对照 + 真 shell 实测维护，表驱动回归锁定错误码与实际首词行为）。argv 始终保持**结构化数组**；`dispatch` 渲染「命令计划」时逐元素 quoting（`renderArgv`：安全词元原样、其余单引号包裹转义，首位歧义词与「=」开头词元恒加引号兜底），占位符 `<PROMPT_FILE>` 等带引号呈现，复制回 shell 不改变语义、注入词元必然显形。
- **任务授权锚点（F3，加载期 fail-closed）**：`statuses.pendingAuth` 默认成员（`proposed`）是协议级待授权状态——仍登记在 `known` 时**必须保留在 pendingAuth**，把它移入其他分组即 `CONFIG_INVALID` 全命令停机。**可调度入口锚点（复核批，封堵复核实证的自定义状态旁路）**：`statuses.executable` 与 `statuses.reviewable` 是仅有的两个调度入口分组（dispatch 对前者发执行、对后者发审查，prompt/review 提示词闸门同口径），其成员**锚定为协议级字面量**（`executable` = ready/changes_requested、`reviewable` = review/fix-done）——配置只能收紧（缩减成员），不能把自定义状态（如 draft）定义为可调度，队列与任务卡不动即获调度资格的路径已关闭。**待授权侧锚点（R1-R2 复审批，封堵复核实证的授权翻转旁路）**：协议可调度字面量（ready/changes_requested/review/fix-done）**不得被配置标为待授权**——分类判定 pendingAuth 优先于一切分组，若可把它们塞进 pendingAuth，同一队列行（用户已人工写 ready）会随配置往返在可调度与不可调度间翻转，队列的人工授权语义即被配置改写。任务授权唯一正路 = 用户在 `TASK_QUEUE.md` 人工流转状态（proposed→ready）；配置变更不得使待授权任务自动获得执行资格。收紧方向的扩展（往 pendingAuth/非调度分组增加**自定义**状态）与整体换状态词汇表不受影响（可调度入口的语义词固定，其余分组可换名）——换词汇表后旧字面量行归「未知状态」，照旧 fail-closed。

**模型路由配置化**（P3-9 落地，替换 M3 的 src 内硬编码 MODEL_RULES）：`modelRouting.rules[]`（`rolePattern`/`channel`/`model`/`app`/`kind`/`duty`，按序匹配、大小写不敏感）+ `fallback` + `reviewer`。加载期 fail-closed 校验：坏正则、指向未注册通道、坏 kind、providers 形态不配对（如 manual 通道带 command）、api×opencode-glm 缺 command/modelRef——一律 `CONFIG_INVALID` 拒绝加载（与 statuses 分组互斥同款纪律）。缺省配置 = 内置六通道 + 内置分工路由（可整体覆盖），`resolveModel(role, cfg?)` 省略 cfg 时行为与 M3 等价。

## 配置：适配其他仓库

复制本仓库的 [`templates/harness.config.example.json`](templates/harness.config.example.json) 到目标仓库根、改名 `harness.config.json` 并修改（这是**项目配置**——业务仓库只需保留本文件 + 任务队列 + 研发规范，harness 源码零项目预设）：

```jsonc
{
  "project": "my-repo",                        // 缺省 = 项目根目录名（目录即身份，可不写）
  "queuePath": "docs/workflow/TASK_QUEUE.md",  // 队列文件（根相对）
  "tasksDir": "docs/workflow/tasks",           // 无链接时任务文档的推导目录
  "workflowDoc": "docs/AI_WORKFLOW.md",        // 提示词引用的协议入口
  "repoDirs": ["app-react", "supabase"],       // 可选：审查证据启发式的项目专属顶层目录（单段名，追加到内置通用集）
  "idPattern": "^[A-Z][A-Z0-9]*-[0-9]{3,}$",   // 任务 ID 形制
  "statuses": {
    "known": ["proposed", "ready", "...", "fix-done"],  // 新增状态先登记这里
    "done": ["accepted"],
    "reviewable": ["review", "fix-done"],
    "executable": ["ready", "changes_requested"],
    "pendingAuth": ["proposed"],
    "inProgress": ["doing"],
    "blocked": ["blocked"]
  }
}
```

- 发现顺序：`--config` > `--root`（读 `<root>/harness.config.json`，无则默认布局）> 自 cwd 逐级向上 > git 根。
- `project` 缺省 = 项目根目录名（HARNESS-012：目录即身份，零业务预设）；配置显式给出时优先。
- `repoDirs`（HARNESS-012，可选）：审查证据启发式（review 提示词的证据索引）在**内置通用顶层目录集**（docs/tests/scripts/tools/assets/src/public/dist/build/config/.github/node_modules/js/css）之外，把项目专属单段目录名追加进「像仓库路径」白名单——只影响反引号/裸文本命中的缺失证据候选的保留与否，不决定存在性核对。并集语义（不可移除通用项）；成员必须是单段目录名（不含 `/`/`\`/空白），多段写法在加载期 `CONFIG_INVALID` 拒绝（启发式只按首段匹配，多段配置属静默失效面）。
- 队列行内 markdown 链接按 markdown 语义相对**队列所在目录**解析，也兼容根相对写法；两者都不存在时报错。链接允许带 `#锚点`（自动剥离，只取路径部分）。
- 新增状态必须同时登记 `known` 与对应分组，否则该任务归「未知状态」：`status`/`next` 告警，`prompt`/`review` 拒绝——这是有意的（不猜测）。
- **状态分组互斥**（fail-closed）：同一状态出现在两个分组（如既在 `pendingAuth` 又在 `executable`）会令授权判定歧义，加载配置时直接 `CONFIG_INVALID` 拒绝；分类判定也把待授权检查放在最前作纵深防御。
- **待授权锚点**（HARNESS-008-R1 F3）：`proposed` 等默认 pendingAuth 成员不可被配置移出待授权组（详见上文「配置硬化」）——授权级决策只能由用户在 TASK_QUEUE.md 作出。
- **可调度入口锚点**（R1 复核批）：`executable`/`reviewable` 成员锚定为协议级字面量（ready/changes_requested、review/fix-done）——自定义状态只能登记进非调度分组（pendingAuth/blocked/done/inProgress 等），配置不得把它定义为可调度；授权正路 = 用户在 TASK_QUEUE.md 人工流转队列状态。
- **可调度字面量不得标为待授权**（R1-R2 复审批）：协议可调度字面量（ready/changes_requested/review/fix-done）不可登记进 `pendingAuth`——它们出现在队列即用户已明确授权/送审，配置只能收紧调度入口分组，不得把已授权字面量重新定义为「待用户批准」（否则同一队列行随配置往返翻转调度结果）。
- **依赖字段校验**（fail-closed）：依赖单元格中形似任务 ID（字母-数字连字）却不符合 `idPattern` 的词元（如大小写/位数笔误），或非「无/空」却解析不出任何 ID 的单元格——不再静默忽略：`status` 带行号告警 + 任务标 ⚠依赖字段异常，`next` 不推荐，`prompt` 报 `TASK_DEPS_INVALID`（`--force` 不可越过，数据错误不属授权范畴）。

## 测试与检查

```bash
cd /path/to/ai-harness
npm install --no-audit --no-fund   # 首次：装本地 devDependencies（typecheck 用）
npm test                           # 或：node --test tests/*.test.mjs（197 用例，含快照、看板与权限回归）
npm run typecheck                  # 本地 typescript（零运行时依赖不变）
```

- `npm test` 的 test 脚本用 `tests/*.test.mjs` **glob 形式**——`node --test tests/`（裸目录参数）在 Node 22 会把目录当模块加载（MODULE_NOT_FOUND，P2-1 实录）。
- `tests/decouple.test.mjs`（HARNESS-012）：解耦守门——按文件扫描 `src/*.ts` + `harness.ts`，任何业务专属字样（项目名/产品名/项目专属目录/依赖）命中即失败，防解耦回退。
- 集成测试真实子进程跑 CLI（`tests/fixtures/mini`、`tests/fixtures/locked` 两个假仓库，覆盖全部状态/依赖环/文档冲突/缺失路径/依赖字段异常）。
- `tests/provider.test.mjs`（HARNESS-006）：通道注册表/路由校验、三个适配器计划形态（含「计划不含 `--auto`」「env 只查在场性值不外泄」权限锚）、dispatch 全闸门矩阵与 CLI 集成（未授权不进调度 / 未确认授权不可用 / 非 mock `--run` 拒绝 / 配置异常停机）。
- `tests/hardening.test.mjs`（HARNESS-008-R1，含复核批、R1-R2 与 R1-R3 复审批）：F2/F3 回归——通道词元/envKeys 注入拒绝（C1/D1 回放）、「=」开头词元任意位拒绝（R1-R3：zsh 等号展开，命令位与参数位）与渲染层任意位加引号（含渲染文本经 zsh/bash 重新解析按字面值往返的实测锚）、命令首位歧义拒绝（保留字/`NAME=`/`NAME+=` 赋值形态、zsh `repeat`/`foreach`/`end`/`nocorrect`/`in`；R1-R4 复审批新增引号不中和内建类 `noglob`/`exec`/`command`/`builtin`/`eval`/`source`/`.`/zsh 声明族，`: ` 放行锚；R1-R5 复审批新增 `%` 开头作业控制类——首位 job spec 三 shell 实测进 fg 路径、bash/sh 引号不中和，CLI 停机 + 参数位字面往返锚）与首词 quoting 兜底、表驱动首词行为实测（真 shell 裸词/引号中和性探针——含 `while`/`until` 令 zsh 挂起的实证与 `'noglob' print` 加引号仍吞下一词的复审原例回放）、shell 探针自身硬化（R1-R5 复审批：恒传最小环境——父进程合成标记不进子进程、分类探针 stdout stdio ignore 丢弃不进 Node 缓冲，零凭据读取约束下探针可跑裸 `export`/`declare`/`typeset`）、argv 展示逐元素 quoting、执行白名单与「无 execute」能力锚、待授权锚点（E1 回放全命令停机 / 收紧扩展与换词汇表放行但闸门不松 / 授权正路不受影响）、可调度入口锚点（复核批：同一队列两次配置加载，draft 移入 executable/reviewable 的配置编辑被拒、模拟执行不得发生）、pendingAuth 侧锚点（复审批：ready 标为待授权的配置往返被拒，删覆盖后同队列按人工授权正路调度；四字面量逐一拒绝）；`tests/config.test.mjs` 的「合法新增状态」用例已随锚点契约改写（自定义状态走 known+非调度分组）。
- 本工程测试与任何使用方仓库的测试网互不可见，零干扰。

## 独立工程拆分（HARNESS-013，2026-12-03 已完成）

HARNESS-012 完成**源码级解耦**并通过 GPT 验收后，HARNESS-013 按用户架构决策执行**复制式拆分**：

- **源码零业务预设**：`src/*.ts` + `harness.ts` 不出现任何使用方项目的目录/依赖/产品术语（`tests/decouple.test.mjs` 守门）；项目专属布局全部经使用方仓库根 `harness.config.json` 提供（`project` 缺省 = 根目录名；`repoDirs` 追加项目专属证据目录）。
- **工具链自持**：`npm run typecheck` 用本地 devDependencies（`typescript` + `@types/node`）；**运行时零依赖不变**（纯 Node 原生能力 + TS 直跑）。
- **入口中立**：CLI 文案与渲染指引走 bin 形态（`harness prompt <ID>`），不含 harness 在任何仓库内的物理路径。
- **拆分和入口切换分批完成**：HARNESS-013 先复制源码，HARNESS-015 在最后一次双端对照后完成语林旧入口的本地退役，见 [验收记录](docs/tasks/HARNESS-015.md)。
- **兼容性锚定**：HARNESS-012 已以使用方仓库为对照做六命令逐字节 diff（prompt 类仅时间戳行差异）；HARNESS-013 以 `--root` 指向使用方仓库复核七命令行为（见 `docs/tasks/HARNESS-013.md`）。
- **历史沿革随迁**：harness 自身任务文档（HARNESS-001~012）复制至 `docs/tasks/`。跨项目业务任务仍在各使用方队列登记。

## 已知限制（M4 口径）

- 队列表单元格内不可含未转义的 `|`（转义 `\|` 可用）。
- 队列表内须连续排布工单行。遇到空行隔开的无表头工单时，CLI 报行号，移除表内空行后可继续使用。
- `priorityPattern` 的第一个捕获组须提取有限数字，例如 `^P([0-9]+)$`。未匹配的优先级按默认排序值 `99` 处理。
- 状态机只看队列+直接依赖；不做传递依赖深度推导（直接依赖的 accepted 判定已覆盖协议「依赖已完成」口径）。
- `prompt` 不包含模型私有的会话注入（AGENTS.md 等由应用自行读取；提示词内已提醒）。
- 证据索引为启发式提取：链接全收；反引号/裸文本命中的**缺失**项须像仓库路径（已知顶层目录或带扩展名）才保留，文档内简写引用可能误报缺失——标注供审查者核对，不作为事实断言。
- **真实模型调用未开放**（M4 权限边界）：`opencode-glm` 通道只生成调用计划（命令含 `<PROMPT_FILE>` 占位——提示词由人工运行 `prompt`/`review` 输出落盘，harness 不写文件）；`auth` 置 `confirmed` 属授权决策，由用户/GPT 在使用方 `harness.config.json` 显式作出。
- mock 通道的「执行」是本地占位结果（验证调度管道贯通），不构成任何审查/执行结论。
