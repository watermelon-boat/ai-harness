# HARNESS-004 · Hybrid Harness M3 最终独立复验（Qwen4-Max / OpenCode）

- 状态：review（独立复验完成 2026-11-23；**未登记进 TASK_QUEUE**——队列登记与授权由用户/GPT 决定，本报告不代行）；优先级 P0（用户直接指派）；责任：Qwen4-Max / OpenCode（独立审查者）；依赖 HARNESS-002（review）、HARNESS-003（review）。
- 复验对象：HARNESS-003 对四项 P2 的定向修复（`tools/harness/` src 8 模块 + 入口 + tests 5 文件 + 夹具 + package.json + README）。**范围严格限定四项 P2 + 回归核对**，未扩大审查；P3-1~P3-11 与覆盖缺口 G1/G2/G6~G12 继续挂账 M4，不作 M3 阻塞条件。
- 基线：`feat/v2-polish` @ `12c01522dd866639889173e9fe8e29b19de3ad1a`（与 HARNESS-001/002/003 同基线）；工作区 351 项在飞改动全程未触碰。
- 纪律声明：**只读复验**。未修改任何实现代码；未运行语林根测试网、未构建 app-react（dist 零接触）；未合并、未推送、未发布、未触云。探针夹具全部写入系统临时目录并已清理。唯一新增文件 = 本报告。

## 总体结论

**四项 P2 逐项 PASS（4/4），回归核对无异常。M3 最终验收建议：通过独立复验，建议 GPT/用户终验后 accepted。**

本报告不构成 accepted、不构成发布授权——终验归 GPT/用户（AI_WORKFLOW §3.6）。

## 验证环境

| 项 | 值 |
|---|---|
| 主验证 Node | v22.20.0（`~/.nvm/versions/node/v22.20.0/bin`，项目强制版本） |
| 对照 Node | v26.10.0（本机默认） |
| typecheck | `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json` → **exit 0**（strict） |
| 方法 | 源码逐项取证 + 双版本 72 项复跑 + Node 22 真实 `npm test` 入口 + 五命令真队列实跑（含 `--force` 补验）+ 36 项独立探针（临时目录假仓库 + 模块级伪造视图）+ 只读审计与 git 前后逐字节比对 |

## 一、四项 P2 逐项结论

### P2-1 · Node 22 正式 npm test 入口 — **PASS**

- 源码取证：`tools/harness/package.json` `"test": "node --test tests/*.test.mjs"`（glob 形式，裸目录参数已消除）；version 0.1.0 与 CLI `--version` 输出一致。
- 真实入口实跑（Node 22.20.0）：`cd tools/harness && npm test` → **exit 0，72/72 全绿**（TAP `# tests 72 / # pass 72 / # fail 0`）。修复前该命令在 Node 22 为 MODULE_NOT_FOUND（HARNESS-002 已复现），本入口现已可用。
- 回归锚定：`tests/cli.test.mjs:26` 静态契约测试——断言 test 脚本不得以裸目录 `tests/` 结尾且须含 `tests/*.test.mjs` glob，防回退。

### P2-2 · Markdown 锚点解析 — **PASS**

- 源码取证：`src/queue.ts:81` `extractDocLink` 与 `src/taskdoc.ts:57` `MD_LINK` 路径捕获组均已改 `([^)#\s]+)`，锚点交还可选组——HARNESS-002 指认的「贪婪组吞锚点、可选组死代码」根因已消除，两处同改。
- 独立探针（临时仓库，5 项全过）：
  - 队列链接 `[卡](cards/T-001.md#验收)` 且文档真实存在 → `task`/`prompt` 均 exit 0（旧版误报 TASKDOC_MISSING 的场景已修复），输出文档路径不含锚点；
  - 证据链接 `[报告](docs/a.md#结论)` → review 提示词证据索引按真实路径核对为「✓ 文件　docs/a.md」（锚点已剥；索引节不含 `#`，文档全文内嵌保留原文属预期）；
  - 纯锚点链接 `[页内](#锚点)` 语义保持：队列侧回退 `tasksDir/<id>.md` 缺省，实测 exit 0。
- 回归锚定 ×4：queue 单元（锚点剥离 + 纯锚点回退）、taskdoc 单元（证据存在性）、CLI 集成（锚点链接 task exit 0）均在 72 项内通过。

### P2-3 · 状态分组互斥与授权校验 — **PASS**

三层修复全部在位并实测（HARNESS-002 建议的 ①②③ 全做）：

1. **配置层 fail-closed**：`src/config.ts:79-93` `validateStatuses` 新增分组互斥校验。探针：`draft` 同在 `pendingAuth` 与 `executable`（known 完整登记）→ `status`/`next`/`prompt` 三命令均 exit 1 `CONFIG_INVALID`，消息指明「draft」与互斥要求——配置错误在根上拒绝加载，不再依赖判定顺序兜底。
2. **分类层纵深**：`src/model.ts:12` `categorize` 把 `pendingAuth` 判定提到最前。模块级探针：手工构造重叠规则（绕过 loadConfig）→ `categorize('draft') === 'pendingAuth'`，授权压过 executable。
3. **提示词层双保险**：`src/prompt.ts:31` `assertPromptable` 改查 `cfg.statuses.pendingAuth.includes(status) || category === 'pendingAuth'`，不再依赖硬编码字面量 `'proposed'`。探针双证：
   - 自定义待授权状态名 `draft`（合法无重叠配置）→ `prompt` ±`--force` 双拒 `TASK_NOT_AUTHORIZED`；`next` 只列待授权不推荐；
   - 伪造视图（category=executable 而 status∈pendingAuth）模块级直调 `buildExecPrompt` ±force → 双拒 `TASK_NOT_AUTHORIZED`。
- 真队列授权硬边界保持：`prompt FLOW-004`（proposed）与 `prompt FLOW-004 --force` 均 exit 1 `TASK_NOT_AUTHORIZED`（**--force 态本轮独立补跑**，HARNESS-003 未另行复跑该项）。
- 回归锚定 ×4：config 单元（重叠 CONFIG_INVALID）、model 单元（pendingAuth 优先）、prompt 单元（伪造视图 ±force）、CLI 集成（重叠配置安全停止）。

### P2-4 · 异常依赖校验与任务推荐 — **PASS**

强语义落地（不只告警，还拒绝推荐与执行，符合验收「非法依赖不能被静默忽略后继续推荐任务」）：

- 源码取证：`parseDeps` 返回 `{ids, suspicious, unparsed}`（`src/queue.ts:59-76`）；形似 ID（`/[A-Za-z]-[0-9]/`）不合 idPattern → suspicious，非「无/空」零解析 → unparsed；`parseQueue` 挂 `row.depParseError` + 带行号带 ID 告警（`types.ts:59` 新字段）；`isActionable` 增 `!row.depParseError` 闸（`model.ts:125`）；`TASK_DEPS_INVALID` 新错误码且位于 force 分支之前（`prompt.ts:37-42`）；status 渲染「⚠依赖字段异常」标记（`render.ts:45`）。
- 独立探针（临时仓库 6 任务 + 模块级，13 项全过）：
  - 小写笔误 `t-001` / 纯散文「见备注」/ 混合「T-001、t-001」/ 日期「2026-11-22」四类异常依赖 → `next` 一律不推荐（只推荐干净对照组 T-004），`prompt` ±`--force` 均 exit 1 `TASK_DEPS_INVALID`（8 组双 force 态全拒）；
  - `status` 告警带行号与任务 ID（`第 N 行（T-002）…t-001`）+ 任务行 ⚠依赖字段异常 标记；
  - 干净对照组 prompt exit 0——新校验对合法依赖零误报（真队列 5 任务依赖单元格全部合法，status/next 无新增告警，见回归节）；
  - 模块级决策表：日期/分支名（`feat/adventure-map`）不误报 suspicious；日期单元格零解析仍标 unparsed（fail-closed 强语义，与回归测试断言一致）；「无/空」恒不标异常。
- 常驻夹具：mini BOARD.md 新增 T-010（小写笔误）/T-011（纯散文）两行 + 对应任务卡，既有 11 行断言零破坏（72 项全绿含原 mini 集成断言）。
- 回归锚定 ×7：queue 单元 ×3 / model 单元 ×1 / prompt 单元 ×1（±force）/ CLI 集成 ×2（next 不推荐 + status 告警渲染）。

## 二、复跑与回归核对

| 验证项 | 命令 | 结果 |
|---|---|---|
| 全量测试 Node 22.20.0 | `node --test tools/harness/tests/*.test.mjs` | **72/72 全绿**（exit 0，TAP，duration ~3.0s） |
| 正式入口 Node 22.20.0 | `cd tools/harness && npm test` | **exit 0，72/72**（P2-1 修复后的真实入口） |
| 全量测试 Node 26.10.0 | 同 glob 命令 | **72/72 全绿**（exit 0，spec reporter） |
| TypeScript strict | `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json` | **exit 0 零错误** |
| `status`（真队列，Node 22） | exit 0 | 5 任务分类与修复前一致；FLOW-001（ready vs review）/FLOW-005（doing vs review）双冲突照常检出；FLOW-004 待授权 + 文档缺失告警在位 |
| `next`（真队列） | exit 0 | 「当前没有可执行任务」+ 待审查 4 项（FLOW-001/002/003/005）+ 待授权 FLOW-004 分列，与 HARNESS-002 记录口径一致 |
| `task FLOW-003` | exit 0 | 队列登记 + 文档全文 + 依赖/阻塞齐备，文档状态行「review（一致）」 |
| `prompt FLOW-004` ±`--force` | 均 exit 1 | `TASK_NOT_AUTHORIZED`（授权硬边界，force 态本轮独立补跑） |
| `review FLOW-003` | exit 0 | 六节齐备（开场/状态核对/基线/证据索引/审查要点/全文） |
| `--help` / `--version` | exit 0 | 版本输出 `harness 0.1.0` 与 package.json 一致 |

**测试账目核对**：72 = 原 56 + 新 16（P2-1×1 / P2-2×4 / P2-3×4 / P2-4×7，逐文件计数 cli 23=17+6 / config 9=8+1 / model 11=9+2 / prompt 15=12+3 / queue 14=10+4，与 HARNESS-003 清单吻合）。HARNESS-003 声称「原 56 中 55 零改动、唯一 parseDeps 单元测试随返回结构迁移到 `.ids`」——交付物为未跟踪文件无 git 前版可逐字节 diff，本轮以计数算术 + 该测试源码检视（断言语义等价、无放宽）核实，**如实标注此为检视级而非 diff 级证据**。

**既有闸门回归探针（6 项全过）**：依赖未 accepted 默认拒 `TASK_DEPS_INCOMPLETE`、`--force` 仍可越过（设计内唯一放宽项，警示行在位）、自依赖环 force 不可越过、缺失依赖 ID（合法形制不在队列）默认拒 + force 放行且标注「不在队列中」——`--force` 作用域未扩大。

**一处语义变化如实披露（设计内，非回归）**：不符合 idPattern 的依赖词元（如 T-### 配置下的 `Z-999`）旧版按「缺失依赖」处理可被 `--force` 越过（HARNESS-002 探针 P9 场景）；新版被 P2-4 suspicious 闸拦下，`--force` 亦拒 `TASK_DEPS_INVALID`（探针 REG-f 实证）。这是「数据错误不属授权范畴」强语义的预期覆盖；默认 idPattern 下合法形制的缺失依赖行为不变（REG-d/e 实证）。

## 三、只读纪律与范围核对

- 静态审计：写/网络/进程 API grep 全 src + 入口，**唯一命中仍是 `config.ts:51` `git rev-parse --show-toplevel`**（只读 git plumbing 根发现兜底，真队列运行不触发）——与 HARNESS-002 审计结果一致，本批无新增写/网络/进程 API。
- 运行前后比对：全部测试 + 五命令 + 36 探针跑完后 `git status --porcelain`（351 项）与跑前**逐字节 diff 为空**（GIT-STATUS-UNCHANGED）；HEAD 恒 `12c0152…`。
- SHA1 留档：TASK_QUEUE.md=`5ed0b5852aa05feeee3d66cda2adb077ed7805de`、harness.config.json=`4eff82700e09c8e0903db4208922f83c275e68e8`、harness.ts=`f4854cec0acf9b13566b097bb3f9b9877c52c8fd`（三件与 HARNESS-002 留档完全一致=队列/配置/入口零改动）；package.json=`21b78010a4d4d027103c018d1b696fd516aa9709`（test 脚本修复后的新值）。
- 规模复核：src 8 模块 + 入口 **1,312 行**、测试 5 文件 **780 行**（wc -l 实测，合计 2,092），与 HARNESS-003 声称一致。
- 零新依赖：package.json 无 dependencies 字段；未运行根测试网与 app-react 构建，业务 dist 零接触。
- 探针实录：首轮 36 项中 3 项 FAIL 均为**探针自身缺陷**（P2-2d 误把文档全文内嵌的原始锚点链接当证据索引断言对象；REG-d/e 误用不合 T-### 形制的 Z-999 作「缺失依赖」——恰被 P2-4 新闸正确拦下），修正探针后 **36/36 全过**；修正过程未触碰任何实现代码。探针脚本与输出留系统临时目录（h4-probe.mjs / h4-probe-out.txt），夹具临时目录已清理，仓库零残留。

## 四、挂账项（不作 M3 阻塞，移交 M4）

- P3-1~P3-11（HARNESS-002 清单）全部继续挂账：priorityPattern 无捕获组 NaN、known 非数组裸 TypeError、GFM 单横线分隔行、表中空行静默拆表、BOM、Node 18 版本闸门、review 标题 ID 重复（本轮 review FLOW-003 输出中「FLOW-003 · FLOW-003 · …」仍在，P3-7 未修属预期）、非 prompt 命令静默接受 --force、跨项目硬编码配置化、--config root 语义说明、EISDIR 文案。
- 覆盖缺口 G3/G4/G5 已随本批回归关闭（本轮逐项核实锚定存在且通过）；G1/G2/G6~G12 仍开放。

## 五、M3 最终验收建议

1. **四项 P2 修复独立复验 4/4 PASS**，72 项测试双版本全绿、typecheck strict 通过、五命令真队列行为与修复前一致（授权/冲突检出/分类零回归），`--force` 作用域未扩大，只读纪律双重证实。
2. **建议：HARNESS-001/003 经 GPT/用户终验后转 accepted**；P3 与剩余覆盖缺口留 M4。accepted 不等于 released，发布授权另议。
3. 队列登记与状态流转（HARNESS-001~004）仍归用户/GPT——本报告不代行。
4. **整体进度（固定工作包口径，引自队列/MASTER-PROGRESS）：6/10 里程碑验收（60%），2 进行中、2 待完成**——本复验不改变该分母与计数（HARNESS 属协作基建，不在固定精修工作包内）。

## 六、证据留档（系统临时目录，非仓库）

- h4-git-before.txt / h4-git-after.txt（351 项逐字节一致）
- h4-npmtest22.txt（Node 22 npm test TAP 72/72）、h4-test26.txt（Node 26 spec 72/72）
- h4-status.txt / h4-next.txt / h4-task003.txt / h4-prompt004.txt / h4-prompt004-force.txt / h4-review003.txt / h4-help.txt
- h4-probe.mjs / h4-probe-out.txt（36 项探针脚本与全绿输出）