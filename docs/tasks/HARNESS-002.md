# HARNESS-002 · Hybrid Harness M3 独立验收（Qwen4-Max / OpenCode）

- 状态：review（独立审查完成 2026-11-22，待 GPT/用户终验；**未登记进 TASK_QUEUE**——队列登记与授权由用户/GPT 决定，本报告不代行）；优先级 P0（用户直接指派）；责任：Qwen4-Max / OpenCode（独立审查者）；依赖 HARNESS-001（review）。
- 审查对象：`tools/harness/`（入口 + src 8 模块 + tests 5 文件 + 2 夹具仓库）与根级 `harness.config.json`，即 HARNESS-001 全部交付物（均为未跟踪新增文件）。
- 基线：`feat/v2-polish` @ `12c01522dd866639889173e9fe8e29b19de3ad1a`（与队列启动快照一致）；工作区含其他在飞工作流的 351 项未提交改动，审查全程未触碰。
- 纪律声明：**只读审查**。未修改任何业务/Harness 实现代码；未合并、未推送、未部署、未触云；未运行根测试网与 app-react 构建（避免覆写在飞 FLOW 验收所依赖的 dist 快照）；探针夹具全部写入系统临时目录并已清理。唯一新增文件 = 本报告。

## 总体结论

**PASS（HARNESS-001 验收条件 7/7 全部复核通过）**，但独立审查发现 **4 项 P2 缺陷 + 11 项 P3 观察项 + 12 处测试覆盖缺口**。

**建议：accepted 之前走 changes_requested 修复 4 项 P2**（均为小改动，不动架构）；P3 可留 M4。本 PASS 仅针对 HARNESS-001 既定验收条件，**不构成 accepted、不构成发布授权**——终验归 GPT/用户。

授权硬边界在**现行配置与真实队列下实测成立**（proposed 永不推荐、`--force` 不可越过授权/环/审查闸门）；只读纪律经静态审计 + 运行前后 git 状态逐字节比对证实。P2 缺陷均属「异常输入/错误配置/未来数据」下的健壮性缺口，不影响当前语林队列的正确性。

## 验证环境与方法

| 项 | 值 |
|---|---|
| 主验证 Node | v22.20.0（`~/.nvm/versions/node/v22.20.0/bin`，任务指定版本） |
| 对照 Node | v26.10.0（本机默认）；v18.20.0 仅测降级形态 |
| typecheck | `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json` → **exit 0**（strict） |
| 方法 | 全量测试双版本实跑 + 五命令真队列实跑 + 17 项独立边界探针（临时目录假仓库）+ 模块级取证 + 静态只读审计 + git 前后比对 |

## 一、九个重点逐项结论

### 1. 五个 CLI 命令的正确性与可用性 — PASS

Node 22 真队列实跑（退出码均实测）：

| 命令 | 结果 |
|---|---|
| `status` | exit 0；5 任务分类正确，快照/进度引自队列不重算，检出 2 处真实文档冲突（见第 5 项） |
| `next` | exit 0；「当前没有可执行任务」+ 待审查 4 项（FLOW-001/002/003/005）+ 待授权 FLOW-004 分列，与协议角色分工一致 |
| `task FLOW-003` | exit 0；队列登记 + 文档全文 + 依赖/阻塞原因齐备 |
| `prompt FLOW-004`（±`--force`） | 均 exit 1 `TASK_NOT_AUTHORIZED`（授权闸门，见第 3 项） |
| `review FLOW-003` | exit 0；开场指令/状态核对/基线/证据索引（存在性已核对）/审查要点/文档全文六节齐备 |
| `--help` / `--version` / `-v` | exit 0；单独 `--version` 正确输出版本号（HARNESS-001 声称修复的 bug② 实测成立，**但无回归测试锚定**，见覆盖缺口 G1） |
| shebang 直跑 `./tools/harness/harness.ts --version` | exit 0（+x 权限在位） |

错误路径（真队列，全部 exit 1 + 明确错误码走 stderr）：`task NOPE-999`/`task HARNESS-001` → `TASK_NOT_FOUND`（列出全部已知 ID；HARNESS-001 未登记队列故查无此任务=设计使然，复核属实）；`task FLOW-004` → 输出队列已知信息 + 缺失路径，exit 1；`status --root <空目录>` → `QUEUE_MISSING`；`review FLOW-004` → `TASK_NOT_REVIEWABLE`；`review FLOW-003 --force` → `ARG_UNKNOWN`；`prompt`（缺 ID）/`--root`（缺值）→ `ARG_MISSING`；`--bogus` → `ARG_UNKNOWN`；`frobnicate` → `COMMAND_UNKNOWN`。

**例外缺陷**：`package.json` 的 `test` 脚本在 Node 22 下损坏（P2-1）——CLI 本体五命令不受影响，但交付物自带的测试入口不可用。

### 2. 任务状态机、依赖关系与授权判断 — PASS（附 P2-3 / P2-4）

- 状态分类全表实测正确：accepted→done、review/fix-done→reviewPending、ready/changes_requested→executable、doing→inProgress、proposed→pendingAuth、blocked→blocked、未知→unknown（夹具 + 探针 P11/P12）。
- 依赖判定：仅 accepted 算完成（`DepState.ok`）；缺失依赖 ID 标 `missing` 且默认拒绝 prompt（探针 P9：`Z-999（（不在队列））` → `TASK_DEPS_INCOMPLETE`，`--force` 放行且提示词含「✗ 不在队列中」）；环检测 DFS 正确（双节点环 T-101↔T-102、自依赖环探针 P8 均 `TASK_DEP_CYCLE`，`--force` 不可越过）。
- 归一化 fail-closed：emoji 前缀状态「✅ accepted」→ unknown 而非猜测（探针 P11）；未知状态 prompt/review 双拒绝（P12）。
- **缺口**：配置分组重叠时授权 fail-open（P2-3）；坏依赖词元静默丢弃可致提前推荐（P2-4）。现行配置无重叠、真队列依赖干净，当前行为正确。

### 3. 未授权任务是否会被错误推荐 — PASS（现行配置下硬边界成立）

- 真队列：FLOW-004（proposed）在 `next` 中只出现在「待授权（不可执行）」节，明示「harness 不推荐未授权任务为可执行」；`prompt FLOW-004` 与 `prompt FLOW-004 --force` 均 exit 1 `TASK_NOT_AUTHORIZED`。
- 夹具：T-005（proposed）双 force 态拒绝（测试锚定）；locked 仓库 L-002 只列待授权。
- 代码层双保险：`assertPromptable` 先查 `statusUnknown` 再查 `row.status === 'proposed' || category === 'pendingAuth'`，均在 deps/force 分支之前。
- **保留意见**：该硬边界依赖配置正确性——若他仓库把自定义待授权状态同时误登记进 `executable`，闸门失效（P2-3，已复现）。建议按「fail-closed」补配置互斥校验后才称得上「任何情况下」。

### 4. --force 是否存在超出设计范围的授权放宽 — PASS

实测 `--force` 的全部作用域：
- 可越过：仅「依赖未 accepted」一项（T-003 默认 `TASK_DEPS_INCOMPLETE` → force exit 0，提示词第 20 行含「⚠ 本提示词经 --force 生成…仅当用户已明示授权跨依赖执行时使用」警示）。
- 不可越过：授权（P2-3 的配置漏洞除外）、依赖环（T-101 force → `TASK_DEP_CYCLE`）、未知状态、非可执行状态、文档缺失（T-009 force 仍 `TASKDOC_MISSING`）。
- `review --force` 显式拒绝（`ARG_UNKNOWN`）；`next`/`status`/`task` 无 force 语义。
- 观察项：`status --force` 等被静默接受但无任何效果（P3-8），与 USAGE「仅 prompt」口径不完全一致，无副作用。
- force 生成的提示词不改变任何状态、不执行任何命令，警示行把授权责任明确留给人工——与 FLOW-003 跨依赖先例的设计口径一致。

### 5. 任务文档与队列状态不一致的处理 — PASS

- 口径正确：队列唯一事实源，文档「- 状态：」行仅交叉核对，冲突→告警不覆盖（`buildViews.statusConflict`）。
- **真实检出两例**（审查期间队列被并行工作流更新，harness 每次重读如实反映）：
  - FLOW-001：文档 ready vs 队列 review（HARNESS-001 已记录的实例，复核仍在）；
  - FLOW-005：文档 doing vs 队列 review（**审查期间新出现**，status/task/review 三处均告警「以队列为准」）。
- 冲突告警贯穿 status/next/task/prompt/review 五命令（prompt/review 内嵌「开工/审查前先人工核对」行）。
- 文档状态行缺失→null→不误报冲突；读取失败降级不阻断 status/next（`loadDocStatus` try/catch）。

### 6. 文件缺失、异常输入、循环依赖的容错 — PASS（附 P2-2 与多项 P3）

已验证的明确报错（不静默、不猜测）：队列缺失 `QUEUE_MISSING`、队列无表/缺分隔行/缺 ID·状态列 `QUEUE_PARSE`、配置缺失 `CONFIG_MISSING`、非法 JSON/状态越界 `CONFIG_INVALID`、文档缺失 `TASKDOC_MISSING`、无效 ID `TASK_NOT_FOUND`、环 `TASK_DEP_CYCLE`、坏行/重复 ID/空表→告警。

**实测偏离（详见问题清单）**：
- P2-2：带 `#锚点` 的 markdown 链接未剥锚点 → 文档误判缺失、证据误报缺失（正则贪婪组吞掉锚点，可选锚点组是死代码）。
- P3-1：`priorityPattern` 无捕获组 → `priorityRank=NaN` → **推荐排序实害已复现**（P2 行序在前时压过 P0）。
- P3-2：`statuses.known` 非数组 → 裸 TypeError「内部错误」而非 `CONFIG_INVALID`。
- P3-3：合法 GFM 单横线分隔行 `| - | - |` 被拒（要求 `-{3,}`）。
- P3-4：表格中间空行 → 后续任务行**静默丢弃无告警**（与 GFM 语义一致但对「唯一事实源」是危险的部分解析）。
- P3-5：BOM 位于首行表头前 → `QUEUE_PARSE`（标题在前时不受影响）。
- P3-6：Node 18 直跑 → 裸 `ERR_UNKNOWN_FILE_EXTENSION`（engines 声明无运行时闸门）。
- P3-11：队列路径是目录 → 报「未找到任务队列」（EISDIR 被归入 MISSING，文案误导但 fail-closed）。

### 7. 跨项目配置与迁移能力 — PASS（机制可用，附 P3-9 硬编码清单）

实测通过：mini 夹具自定义路径（queue/BOARD.md + cards/）+ 自定义 ID 形制（T-###）全命令可用；locked 夹具第二仓库形态；`--config` > `--root` 优先级（探针 P17）；子目录向上发现（P16，app-react/src 下跑真队列成功）；无配置非 git 目录 cwd 兜底 + `QUEUE_MISSING`（P14）；新增状态 known+分组双登记可接入（测试锚定）；队列链接「相对队列目录 + 根相对」双解析（T-004 的 `../cards/T-004.md` 实测）。

迁移限制（P3-9，M3 口径可接受、M4 建议配置化）：模型路由 `MODEL_RULES`/`REVIEWER_MODEL` 硬编码语林五角色；提示词纪律行硬编码「先读 AGENTS.md」；证据降噪 `KNOWN_ROOT_DIRS` 硬编码语林顶层目录；typecheck 依赖 `app-react/node_modules`（他仓库无此路径则 typecheck 不可用，运行时 CLI 本身零依赖不受影响）；`--config` 的 root=配置文件所在目录这一语义未在 README 说明（P3-10）。

### 8. 现有 56 个测试用例是否存在覆盖遗漏 — 存在遗漏（12 处，见缺口清单）

56/56 全绿复核属实（Node 22.20.0 与 26.10.0 双版本；分组 cli 17 / config 8 / model 9 / prompt 12 / queue 10）。主干闸门覆盖质量好（授权双 force 态、环 force、未知状态、文档缺失、审查闸门、配置发现、证据降噪均有锚定）。但**本次发现的 4 项 P2 中 3 项（锚点/分组重叠/坏依赖）恰好都无测试覆盖**，且 HARNESS-001 声称修复的 bug②（--version）无回归锚定。缺口清单见下文 G1~G12。

### 9. 只读纪律 — PASS（静态审计 + 运行前后比对双重证实）

- 静态审计：`grep -rn` 全部写/网络/进程 API 于 src+入口，**唯一命中** = `config.ts:51 execSync('git rev-parse --show-toplevel')`——只读 git plumbing，仅在「向上找不到配置文件」时作根发现兜底（本仓库根有配置，真队列运行全程不触发）；无任何 writeFileSync/appendFile/mkdir/rm/unlink/fetch/http/net/spawn 模型调用。输出仅 process.stdout/stderr。
- 测试基建的 spawnSync（跑 CLI 子进程）与临时目录写入属测试自身行为，不在 CLI 运行路径。
- 运行前后比对：全部测试 + 五命令 + 17 探针跑完后 `git status --porcelain`（351 项）与跑前**逐字节 diff 为空**；HEAD 不变（`12c0152…`）；队列/配置/入口 SHA1 留档（见证据节）。
- 未触发模型、付费 API、凭据读取、提交/合并/部署。`git rev-parse` 属只读查询而非状态变更 Git 操作，如实披露供终验裁定。

## 二、HARNESS-001 验收条件复核（7/7 PASS）

| 验收条件 | 复核结论 | 证据 |
|---|---|---|
| 五命令均可本地运行 | PASS | Node 22 真队列 + 双夹具全命令实跑（第一节） |
| 正确识别语林现有 FLOW 任务 | PASS | status/next 识别 FLOW-001~005（含并行新增的 005 状态更新） |
| 识别已完成/待审查/阻塞/待授权状态 | PASS | 真队列分类汇总 + 夹具全状态 + 探针 P11/P12 |
| 不将未授权任务推荐为可执行 | PASS | 真队列 FLOW-004 ±force 双拒 + 夹具 T-005/L-002（配置漏洞保留意见见 P2-3） |
| 无效 ID/缺失文件/状态冲突明确提示 | PASS | 第一节错误路径表 + FLOW-001/005 双冲突检出 |
| 单元测试、README、真实命令运行示例 | PASS（附 P2-1） | 56/56 双版本绿；README 实录与本次输出一致；**package.json test 脚本损坏另计** |
| 不影响现有构建产物和业务代码 | PASS | 交付物全为未跟踪新增；git 前后比对为空；未跑构建/dist 未动 |

HARNESS-001 声称的规模与权限复核：src+入口 1246 行 ✓、测试 555 行 ✓、`harness.ts` +x ✓、tsc strict exit 0 ✓、「未登记队列故 task HARNESS-001 报 NOT_FOUND」✓。

## 三、问题清单（按优先级）

### P2（建议 accepted 前修复，均为小改动）

**P2-1 · package.json test 脚本在 Node 22 损坏**
- 位置：`tools/harness/package.json:14` `"test": "node --test tests/"`。
- 现象：`cd tools/harness && node --test tests/` → exit 1，`MODULE_NOT_FOUND: …/tools/harness/tests`（目录被当模块加载）。正是 AGENTS.md 验证纪律记载的 Node 22 目录参数陷阱；HARNESS-001 验证用 glob 形式故漏检。
- 影响：`npm test`/`pnpm test` 这一交付物自带入口在项目强制 Node 版本下不可用。
- 修复：改 `"test": "node --test tests/*.test.mjs"`（与 README/AGENTS 口径一致）。

**P2-2 · markdown 链接锚点未剥离 → 文档/证据误判缺失**
- 位置：`src/queue.ts:59` `extractDocLink` 与 `src/taskdoc.ts:56` `MD_LINK`，正则 `\(([^)\s]+)(?:#[^)\s]*)?\)`。
- 根因：`[^)\s]+` 贪婪吞掉 `#锚点`，可选锚点组恒空匹配=死代码。
- 复现（探针 P1）：队列行 `[卡](cards/A-001.md#验收)`，文档真实存在 → `task A-001` exit 1「任务文档缺失：cards/A-001.md#验收」、`prompt` 拒绝。模块级取证：`extractEvidence('见 [报告](docs/a.md#结论)…')` → ref 保留 `docs/a.md#结论` 且 kind=missing。
- 影响：现行真队列无锚点链接故未爆发；但锚点是标准 markdown 写法，跨项目迁移/后续队列编辑即触发，且把「存在」误报为「缺失」会误导审查追问。
- 修复：路径组改 `[^)#\s]+`（两处同改），补锚点链接回归测试。

**P2-3 · 配置分组重叠时授权闸门 fail-open**
- 位置：`src/model.ts:9-17` `categorize`（executable 先于 pendingAuth 判定）+ `src/config.ts:59-80` `validateStatuses`（只查 known 登记、不查分组互斥）+ `src/prompt.ts:29`（硬编码字面量 `'proposed'` 兜底只保得住字面量）。
- 复现（探针 P2）：配置 `pendingAuth:['draft']` 且 `executable:['ready','changes_requested','draft']`（known 已登记 draft，校验通过）→ 队列 draft 任务被 `next` 推荐为可执行、`prompt` exit 0 生成执行提示词。
- 影响：现行语林配置无重叠，当前安全；但「授权硬边界…任何情况下」的设计声称在配置错误下失效，跨项目自定义待授权状态名时最易踩中。
- 修复（任选其一或叠加，建议全做）：① `validateStatuses` 拒绝任意跨分组重复状态（fail-closed）；② `categorize` 把 pendingAuth 判定提到 executable 之前；③ `assertPromptable` 用 `cfg.statuses.pendingAuth.includes(view.row.status)` 替代字面量+category 推断。补重叠配置回归测试。

**P2-4 · 坏依赖词元静默丢弃 → 依赖闸门可被笔误绕过**
- 位置：`src/queue.ts:48-55` `parseDeps`（不合 idPattern 的词元直接 filter，无告警）。
- 复现（探针 P4）：A-001 doing；A-002 依赖写 `a-001`（小写）、A-003 依赖写 `A-01`（typo）→ 两者依赖被静默清空，`next` 推荐 A-002 为可执行（上游实际未 accepted），status 无任何告警。
- 影响：依赖闸门是推荐正确性的一部分；队列手维护场景下大小写/位数笔误即可造成「提前推荐执行」。授权闸门不受影响（状态仍须 ready），故定 P2 而非 P1。
- 修复：丢弃词元若形似 ID（如 `/[A-Za-z]+-[0-9]+/`）→ 推入 `queue.warnings`（status 已渲染警告节）；或更严格：依赖单元格非「无/空」却解析出 0 个 ID 时告警。补回归测试。

### P3（观察项/低风险，可留 M4）

| # | 位置 | 现象与证据 | 建议 |
|---|---|---|---|
| P3-1 | config.ts priorityPattern 校验 | 无捕获组（如 `^P[0-9]+$`）通过校验 → `priorityRank=NaN`；模块级复现：P2 行在前时 next 推荐 P2 压过 P0（NaN 比较器被 V8 当 0，退化为行序） | 加载时校验 pattern 含捕获组（或对 'P0' 试匹配取 [1]） |
| P3-2 | config.ts:68 `new Set(merged.known)` | `known:42` → 裸 TypeError「harness 内部错误：number 42 is not iterable」（探针 P6），非 CONFIG_INVALID | known 与其他分组同做字符串数组校验 |
| P3-3 | queue.ts:37 `-{3,}` | 合法 GFM 单横线分隔行 `\| - \| - \|` 被拒 QUEUE_PARSE（探针 P3） | 放宽 `^:?-+:?$` |
| P3-4 | queue.ts:117 空行断表 | 表中空行后的任务行静默丢弃、无告警（探针 P7：A-002 消失）；与 GFM 一致但对唯一事实源是危险的部分解析 | 表结束后若再遇 `\|` 行，告警「疑似空行拆表，N 行未纳入」 |
| P3-5 | queue.ts 读侧 | BOM 在首行表头前 → QUEUE_PARSE（探针 P10b）；标题在前时正常（P10） | 读入后剥 `\uFEFF` |
| P3-6 | 入口无版本闸门 | Node 18 直跑 → 裸 ERR_UNKNOWN_FILE_EXTENSION；engines 仅 npm install 时生效（零安装场景不校验） | README 已写明 ≥22.18；可选 .mjs 薄壳做友好版本报错 |
| P3-7 | prompt.ts:144 | review 提示词「任务：FLOW-005 · FLOW-005 · …」ID 重复（doc.title 已含 ID；renderTask 有去重、此处没有） | 复用 renderTask 的去重逻辑 |
| P3-8 | cli.ts parseArgs | `status/next/task --force` 静默接受但无效（探针 P13），与 USAGE「仅 prompt」口径不一致 | 非 prompt 命令显式拒绝 --force，或 USAGE 注明 |
| P3-9 | model.ts/prompt.ts/taskdoc.ts/tsconfig | 跨项目硬编码：五角色路由、REVIEWER_MODEL、纪律行「AGENTS.md」、KNOWN_ROOT_DIRS、typecheck 依赖 app-react | M4 配置化（modelRouting/agentsDoc/knownRootDirs 入 config） |
| P3-10 | config.ts:122 | `--config` 的 root=配置文件所在目录；配置放项目外时 queuePath 须绝对路径，README 未说明 | README 补一句语义说明 |
| P3-11 | queue.ts:174 | 队列路径是目录 → EISDIR 归入「未找到任务队列」（探针 P15），文案误导但 fail-closed | 区分 EISDIR/ENOENT 文案 |

另披露两项**设计内行为**（非缺陷，供终验知悉）：emoji 前缀状态归 unknown（fail-closed，探针 P11）；`git rev-parse --show-toplevel` 只读兜底（第 9 项已述）。

## 四、测试覆盖缺口清单（G1~G12）

| # | 缺口 | 关联 |
|---|---|---|
| G1 | `--version`/`-v` 无回归测试（HARNESS-001 声称修复的 bug② 无锚定，本次人工实测通过） | 第一节 |
| G2 | `review --force` 拒绝、`task/review/prompt` 缺 ID、`--root/--config` 缺值等 ARG 路径无 CLI 测试 | 第一节 |
| G3 | 锚点链接（队列链接 + 证据链接）无测试 | P2-2 |
| G4 | 配置分组重叠无测试 | P2-3 |
| G5 | 坏依赖词元丢弃无测试 | P2-4 |
| G6 | 缺失依赖 ID（depStates.missing/「不在队列中」渲染）无夹具/测试 | 探针 P9 |
| G7 | 自依赖环无测试（夹具只有双节点环） | 探针 P8 |
| G8 | 非法正则 idPattern/priorityPattern（safeRegExp 路径）、priorityPattern 无捕获组、known 非数组均无测试 | P3-1/2 |
| G9 | 表中空行/BOM/单横线分隔行/CRLF 队列无测试 | P3-3/4/5 |
| G10 | queue.warnings（重复 ID/坏行）经 status CLI 渲染的集成断言缺失（只有 parseQueue 单元断言） | render.ts:74 |
| G11 | next 推荐「文档缺失的可执行任务」告警路径无测试（T-009 恒被 T-002 压过，renderNext:93 分支未覆盖）；extractEvidence 的 dir 类型与 maxEntries 上限未覆盖 | render/taskdoc |
| G12 | `--config`+`--root` 优先级、子目录向上发现（CLI 级）无集成测试（单元级有） | 探针 P16/P17 |

## 五、可核验证据留档

- 测试：Node 22.20.0 `node --test tools/harness/tests/*.test.mjs` → `# tests 56 / # pass 56 / # fail 0`（duration 2237ms）；Node 26.10.0 同命令 → 56 pass。typecheck exit 0。
- 损坏脚本：`cd tools/harness && node --test tests/` → exit 1，TAP `not ok 1 - tests`，`MODULE_NOT_FOUND …/tools/harness/tests`（完整输出存临时文件 h2-dirarg.txt）。
- 探针脚本：系统临时目录 `h2-probe.mjs`（18 项断言，11 符合设计期望 / 7 偏离；偏离=P1/P2/P3/P4/P6/P7/P10b，逐项输出已录）。探针夹具均在 tmpdir 建/删，仓库零残留。
- 模块级取证：无捕获组 `priorityRank=NaN`；NaN 排序实害推荐 A-001(P2) 压过 A-002(P0)；证据锚点 ref 保留 `docs/a.md#结论` kind=missing。
- 只读比对：跑前/跑后 `git status --porcelain` 各 351 项，diff 为空（GIT-STATUS-UNCHANGED）；HEAD 恒 `12c01522dd866639889173e9fe8e29b19de3ad1a`；SHA1 留档：TASK_QUEUE.md=`5ed0b5852aa05feeee3d66cda2adb077ed7805de`、harness.config.json=`4eff82700e09c8e0903db4208922f83c275e68e8`、harness.ts=`f4854cec0acf9b13566b097bb3f9b9877c52c8fd`。
- 静态审计：写/网络/进程 API grep 全 src 唯一命中 config.ts:51（git rev-parse 只读）。
- 真队列冲突检出：FLOW-001（ready vs review）、FLOW-005（doing vs review，审查期间并行更新后新检出）。
- 临时证据文件（系统临时目录，非仓库）：h2-status.txt / h2-next.txt / h2-task003.txt / h2-task004.txt / h2-review003.txt / h2-t003force.txt / h2-help.txt / h2-dirarg.txt / harness002-git-{before,after}.txt。

## 六、边界与下一步

- 本报告不修改任何实现代码；P2/P3 修复建议交原执行者（GLM-5.3 / ZCode，HARNESS-001 责任方）按 changes_requested 流程处置；修复后需复跑双版本测试 + 本清单 P2 四项的针对性回归。
- 未运行根测试网（`tests/*.test.mjs`）与 app-react 构建：harness 测试与根网目录隔离互不可见（已核），且根网 headless 套件会覆写 dist——在飞 FLOW 验收依赖当前 dist 快照，不得混跑（AGENTS 并行纪律）。
- HARNESS-001/002 的队列登记、状态流转与 accepted/发布授权均留用户/GPT；本报告仅审查记录。
- **整体进度（固定工作包口径，引自队列/MASTER-PROGRESS）：6/10 里程碑验收（60%），2 进行中、2 待完成**——本审查不改变该分母与计数（HARNESS 属协作基建，不在固定精修工作包内）。
- 下一步建议：GPT/用户对本报告终验 → 若采纳 P2 清单，HARNESS-001 转 changes_requested 由 ZCode 修复（预计 ≤4 改动点/批，符合批次纪律）→ 复审 → accepted。当前真队列无可执行任务，FLOW-001/002/003/005 待 GPT/用户复核，FLOW-004 待授权。