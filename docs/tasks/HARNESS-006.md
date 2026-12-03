# HARNESS-006 · M4 最小调度框架及模型适配器

- **状态**：review（未登记 TASK_QUEUE——登记与授权由用户/GPT 决定，不代行）
- **优先级**：高（M4 首批实现；依赖 HARNESS-005 调查结论）
- **责任角色**：高级工程师（GLM-5.3 / ZCode）
- **依赖**：HARNESS-005（接入能力矩阵与 M4 最小方案提案，本轮按任务指令收敛实施）
- **仓库/基线**：`feat/v2-polish` @ `12c0152`（与 HARNESS-005 同基线）。工作树含 351 个未提交文件（并行工作流/评审资产，本任务零触碰）。
- **纪律声明**：本轮**零真实模型调用**（dispatch 默认 dry-run；`--run` 代码级白名单仅 mock，mock 为纯本地模拟——无网络、不读凭据、不写文件）；未读取/导出任何登录凭据（环境变量仅 `process.env[k] !== undefined` 在场性检查，值绝不读取/展示）；未改全局配置；未改语林业务代码、未部署。写入范围 = `tools/harness/`（src/tests/README/package.json）+ 本报告。

---

## 一、任务定义（用户指令口径）

> 执行 HARNESS-006：M4 最小调度框架及模型适配器。保留 M3 五命令与任务状态体系；新增 `harness providers`（模型通道、接入方式、可用状态及人工审批要求）与 `harness dispatch <ID>`（读取任务生成调度计划，默认 dry-run 不发起模型调用）。首批：①统一 Provider Adapter 接口 ②MockAdapter ③OpenCode-GLM 调用计划 ④模型路由配置化 ⑤ZCode/Qwen 人工接续 ⑥Codex/火山方舟不实现实际调用适配器。权限：仅官方接口；未确认订阅授权通道标记不可用；不读/转移登录凭据；不启用自动批准；不自动切按量付费；不自动重试/并发/后续任务；不自动更新 TASK_QUEUE；不自动改业务代码/发布；**本轮只允许 MockAdapter 执行，真实模型调用暂不开放**。

与 HARNESS-005 §7 提案的取舍差异（按本任务指令收敛）：
1. **Codex 通道本轮不实现**（提案为通道 A 试点，任务指令第 6 条明确「暂不实现实际调用适配器」）→ 注册表保留通道但 `adapter: 'none'`，dispatch 拒绝并指明人工路径。
2. **OpenCode 计划不含 `--auto`**（提案通道 B 草案含 `--auto`；任务权限要求「不启用自动批准工具权限」覆盖之）——适配器计划与 notes 均明示。
3. **`--run` 执行白名单硬编码 `['mock']`**（提案的 `--yes` 显式执行改为更保守形态：真实通道即使 auth=confirmed 也拒绝执行，`DISPATCH_EXEC_NOT_OPEN`）。
4. **结果归档 `docs/workflow/reviews/` 未建**——真实调用未开放，无真实结果可归档；mock 模拟结果只落屏不落盘，留待开放真实调用批次再定产物目录。

## 二、实现清单（tools/harness/，全部新文件 + 定向编辑）

| 文件 | 改动 | 要点 |
| --- | --- | --- |
| `src/adapters.ts` | **新增** | 统一 `ProviderAdapter` 接口（`buildPlan` + 可选 `execute`）+ `DispatchPlan`/`DispatchInput`/`DispatchResult` 类型；`MockAdapter`（唯一实现 execute：本地模拟结果）、`OpenCodeGLMAdapter`（调用计划 `opencode run --model <modelRef> --format json --file <PROMPT_FILE>`，**不含 `--auto`**，env 在场性映射）、`ManualAdapter`（人工接续三步：拼提示词→人工发起→人工归档流转）；`adapterFor` 对 `none` fail-closed 抛 `PROVIDER_NOT_DISPATCHABLE` |
| `src/dispatch.ts` | **新增** | `buildDispatch` 闸门链：未知状态 → **授权（proposed 不可进调度，--force/--channel 均不可越过）** → 状态可调度（reviewPending→审查 / executable→执行 / done→TASK_ALREADY_DONE / 其余 TASK_NOT_DISPATCHABLE）→ 通道解析（`--channel` 显式或角色路由；审查走 reviewer 固定路由）→ **`PROVIDER_UNKNOWN` → auth=unconfirmed 拒绝（`PROVIDER_AUTH_UNCONFIRMED`）** → 适配器 → 复用 prompt/review 依赖/文档闸门 →（`--run`）**`EXECUTABLE_ADAPTERS=['mock']` 代码级白名单（`DISPATCH_EXEC_NOT_OPEN`）**；导出白名单常量供测试锚 |
| `src/config.ts` | 编辑 | 内置 `DEFAULT_PROVIDERS` 六通道（mock/opencode-glm/zcode/qwen/codex/volc-ark，事实依据 HARNESS-005 §4）+ `DEFAULT_MODEL_ROUTING`（与 M3 MODEL_RULES 行为等价 + channel 指向）；`validateProviders`（逐键合并、mode/auth/adapter 值域、adapter×mode 配对、api 形态 command/modelRef 必填、manual 通道禁 command、envKeys 字符串数组）+ `validateModelRouting`（规则非空、rolePattern 可编译、channel 须在注册表、kind 值域）——异常一律 `CONFIG_INVALID` 加载期拒绝（与 statuses 分组互斥同款 fail-closed 纪律） |
| `src/types.ts` | 编辑 | `ProviderMode`/`ProviderAuth`/`ProviderAdapterKind`/`ProviderConfig`/`ModelRouteRule`/`ModelRoutingConfig`；`ModelRec` 增 `channel`；`HarnessConfig` 增 `providers`/`modelRouting` |
| `src/model.ts` | 编辑 | **MODEL_RULES/FALLBACK_MODEL 硬编码退役（P3-9 落地）**：`resolveModel(role, cfg?)` 走 `modelRouting`（省略 cfg = 内置路由，M3 行为等价、既有测试零迁移）；新增 `reviewerModelOf(cfg?)`；`REVIEWER_MODEL` 改由内置 reviewer 派生（值不变）；`nextAction(views, cfg?)` 透传 |
| `src/render.ts` | 编辑 | `renderProviders`（通道注册表/接入/授权/可调度性三态标记 + env 在场性 + 路由表 + 审批护栏；可调度性单源推导 `schedulabilityOf`）+ `renderDispatch`（DRY-RUN 头、命令计划或人工接续步骤、通道护栏、提示词预览、mock 模拟结果节） |
| `src/cli.ts` | 编辑 | 七命令分发（+`providers`/`dispatch`）；`--channel`/`--run` 参数；VERSION 0.1.0→0.2.0；USAGE 边界段更新（M4 权限口径）；`prompt` 路由传 cfg；`review` 拒绝新选项 |
| `tests/provider.test.mjs` | **新增** | 31 用例（见 §四） |
| `README.md` / `package.json` | 编辑 | M4 章节（通道表/接口/硬护栏/路由配置化）、七命令表、103 用例账目；版本 0.2.0 |

## 三、权限要求逐条对照（任务指令 → 实现锚）

| 权限要求 | 落地 |
| --- | --- |
| 仅采用官方支持的接口 | OpenCode 计划只用官方 CLI（`opencode run`）+ 配置化 command/modelRef；notes 明示「官方端点、不用通用 /api/paas/v4（按量计费）」 |
| 未确认订阅授权的通道标记为不可用 | `auth: 'unconfirmed'`（opencode-glm、volc-ark）→ providers 显示「⛔ 不可用（授权待确认）」+ dispatch `PROVIDER_AUTH_UNCONFIRMED`；置 `confirmed` 属授权决策，报告错误信息明示「由用户在 harness.config.json 显式作出，不代行」 |
| 不读取或转移其他应用的登录凭据 | 全程不碰 `~/.codex`/`~/.config/opencode`/`~/.zcode`；api 通道 envKeys 仅 `process.env[k] !== undefined` 在场性检查，测试锚「值绝不外泄」（注入 SECRET 后断言 plan 序列化不含） |
| 不启用自动批准工具权限 | OpenCode 计划 argv **不含 `--auto`**，notes 明示；测试双锚（argv 不含 + notes 说明在场） |
| 不自动切换到按量付费接口 | 计划经配置 command/modelRef 单源（Coding 专用端点形态）；notes 明示不用通用 paas/v4；volc-ark 因超额后付费不入调度（HARNESS-005 §4.6） |
| 不自动重试、并发执行或执行后续任务 | dispatch 单次同步、零重试逻辑、零并发原语；mock execute 单次本地调用 |
| 不自动更新 TASK_QUEUE | 全程零写文件（M3 纪律不变）；manual 计划步骤 3 与 mock 结果 notes 均写明「TASK_QUEUE 状态人工流转（harness 不代改）」 |
| 不自动修改业务代码或发布 | 只读 CLI；mock 执行不写文件；本轮零触碰 `js/`/`app-react/src/` 业务代码 |
| 本轮只允许 MockAdapter 执行 | `EXECUTABLE_ADAPTERS = ['mock']` **代码级硬闸**（dispatch.ts 导出，配置不可覆盖）——auth=confirmed 的真实通道 `--run` 同样 `DISPATCH_EXEC_NOT_OPEN`；测试锚（常量 deepEqual + confirmed 夹具拒绝 + zcode 人工通道拒绝） |

## 四、测试账目与验收对照

**原有 72 项全部通过 + 新增 31 项 = 103/103 全绿**（`node --test tests/*.test.mjs`，2026-11-23 实测；typecheck `tsc -p tools/harness/tsconfig.json` 零错误）。

新增 `tests/provider.test.mjs` 分组：
- **配置校验（5）**：六通道默认注册表字段锚；逐键合并不丢默认；providers 五类异常（mode 值/adapter×mode 不配对/api 缺 command+modelRef/manual 带 command/envKeys 非字符串数组）→ CONFIG_INVALID；modelRouting 四类异常（未知通道/坏正则/空 rules/坏 kind）→ CONFIG_INVALID。
- **路由配置化（2）**：默认路由与 M3 行为等价 + channel 指向 + 兜底 + 审查路由；自定义 rules 整组替换生效（适配其他仓库/可测试性）。
- **适配器（6）**：Mock 计划形态+execute 模拟结果（不触网/不含真实结论）；OpenCode 计划 argv 精确断言 + **无 `--auto`** + notes 护栏 + 提示词人工落盘说明；**env 在场性只查名字不读值**（注入 SECRET 断言不外泄）；Manual 三步（prompt/review 命令分叉）；adapterFor none 拒绝；EXECUTABLE_ADAPTERS 恒 ['mock'] 锚。
- **dispatch 闸门（8）**：proposed 三路拒绝（--force/--channel 均不可越过）＝**未授权任务不能进入调度**；doing/blocked/accepted/未知状态各自错误码；T-002 默认 zcode 人工接续 dry-run；T-004 审查固定路由 qwen；mock 计划+--run 模拟执行；**未确认授权通道不可用**（opencode-glm/volc-ark）；codex 无适配器/未知通道；依赖三闸复用（DEPS_INCOMPLETE/INVALID/TASKDOC_MISSING）+ force+mock 放行。
- **confirmed 夹具（2）**：授权确认后 opencode-glm 生成调用计划（exec+review 双形态、dry-run 不执行、无 --auto）；**auth=confirmed 的真实通道 --run 仍拒绝**。
- **CLI 集成（8）**：--help 七命令；providers 三态展示+路由表+护栏文案；dispatch dry-run 人工接续计划（无模拟结果节）；proposed 退出码 1；mock --run 落屏；非 mock --run 拒绝；未知通道/缺 ID；providers 参数纪律；**坏路由配置令 status/dispatch 全部 CONFIG_INVALID 停机（配置异常时拒绝执行）**。

**验收逐条**：①72 原测全过 ✓（router/接线处 prompt/next/review 行为零变化，REVIEWER_MODEL 值不变）②新增适配器/路由/审批约束测试 ✓③providers 正确显示可用与人工通道 ✓（真实仓库实跑：mock ✅/zcode·qwen 👤/opencode-glm·volc-ark ⛔/codex ⛔）④dispatch 默认只生成计划 ✓（DRY-RUN 头 + result=null）⑤未授权任务不能进入调度 ✓⑥配置异常拒绝执行 ✓⑦不影响语林业务工程 ✓（写入仅 tools/harness + 本报告；`git status` 范围核对见 §六）。

## 五、真实仓库演示（2026-11-23，feat/v2-polish 工作区）

- `node tools/harness/harness.ts providers`：六通道 + ZHIPU_API_KEY「⚠未设置」在场性如实展示；
- `dispatch FLOW-003`（队列 review 态）：qwen 人工接续计划三步 + 条款边界说明，exit 0；
- `dispatch FLOW-003 --channel mock --run`：模拟执行结果落屏（「真实模型调用本轮未开放」）；
- `dispatch FLOW-003 --channel opencode-glm`：`PROVIDER_AUTH_UNCONFIRMED` exit 1；
- `dispatch FLOW-004`（proposed）：`TASK_NOT_AUTHORIZED` exit 1。

## 六、范围纪律与边界回执

- 唯一写入：`tools/harness/src/{adapters,dispatch}.ts`（新增）、`tools/harness/src/{types,config,model,render,cli}.ts`、`tools/harness/tests/provider.test.mjs`（新增）、`tools/harness/README.md`、`tools/harness/package.json`、本报告。
- 零触碰：`js/`、`app-react/src/`、`css/`、根 `tests/`、`harness.config.json`（内置默认在代码内单源，仓库配置无需改动——避免双源漂移，README 已文档化）、TASK_QUEUE.md、全局配置、云端。
- 未提交、未推送、未部署；未发起任何真实模型调用、未读取任何凭据值。
- **测试实录（供审查者参考）**：本批测试首版有两处**测试侧 bug**（源码正确）：①两处「值包装」笔误——cases 数组元素已含 `{modelRouting:…}` 外壳、循环拼装时又包一层，令校验读到 `undefined` 静默走默认值（providers 用例因此「误绿」、modelRouting 用例「误红」）；教训已写入用例注释。②providers 断言文案与渲染文案一字之差。修正后 103/103。
- 开放真实调用需另行授权：用户/GPT 确认 opencode-glm 订阅授权后在 harness.config.json 置 `auth: 'confirmed'`（仅解锁**调用计划**生成），并把 `EXECUTABLE_ADAPTERS` 扩白名单属代码变更 + 独立任务审批（本轮不代行、不建议自动放开）。

## 七、挂账与建议下一步（不代行）

1. **opencode-glm 授权确认**（用户）：确认 GLM Coding Plan 经 OpenCode 使用的订阅授权与 `ZHIPU_API_KEY` 注入方式后置 `auth: 'confirmed'`；届时 `dispatch <ID> --channel opencode-glm` 可产出完整调用计划供人工审阅/试运行（仍不自动执行）。
2. **真实执行批次**（GPT 裁决）：若试点「只读二意见」形态（HARNESS-005 §7 建议），需独立任务开放执行白名单 + 结果归档目录 `docs/workflow/reviews/` 设计 + 前后 git 只读比对复用。
3. **Codex 适配器**（后续批）：npm 正式版迁移（HARNESS-005 §八挂账①）后可实现 `codex exec --json -C <repo> -s read-only` 调用计划/执行。
4. Qwen/方舟维持现状：Qwen 条款未变前不评估；方舟订阅状态仍待用户确认。
