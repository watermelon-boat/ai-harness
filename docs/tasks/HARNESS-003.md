# HARNESS-003 · Hybrid Harness M3 定向修复（GLM-5.3 Flash / ZCode）

- 状态：review（实现+测试+真实命令验证完成 2026-11-23，开工 2026-11-22；**未登记进 TASK_QUEUE**——队列登记与授权状态由用户/GPT 决定，本 CLI 与本任务都不代行）；优先级 P0（用户直接指派）；责任：GLM-5.3 Flash / ZCode；依赖 HARNESS-001（review）、HARNESS-002（review，GPT 已裁定认可其独立审查证据）。
- 仓库：`yuwen-game`；开工基线 `feat/v2-polish` @ `12c0152`（与 HARNESS-001/002 同基线，未提交工作树）。全程未合并、未推送、未发布、未触云；未运行语林根测试网、未构建 app-react（业务 dist 零接触）。

## 任务定义（用户指令原文口径）

GPT 裁定：认可 HARNESS-002 的独立审查证据；**仅修复四项 P2 问题**，其他 P3 观察项留待后续。

1. 修复 Node 22 下 package.json 的测试入口（P2-1）。
2. 正确处理 Markdown 链接中的锚点（P2-2）。
3. 加强状态分组互斥校验和授权判断，遇到异常配置必须安全拒绝（P2-3）。
4. 加强依赖字段校验，非法依赖不能被静默忽略后继续推荐任务（P2-4）。

禁止事项（全部遵守）：不重新设计 Harness 架构、不引入新依赖、不接入模型 API、不新增自动执行权限、不修改语林业务代码、不运行语林全量测试或覆盖业务 dist、不合并/不推送/不发布。

## 修改清单（按 P2 分项）

### P2-1 · package.json test 脚本 Node 22 修复

- `tools/harness/package.json`：`"test": "node --test tests/"` → `"test": "node --test tests/*.test.mjs"`（glob 形式，与 README/AGENTS 口径一致；实测 Node 22.20.0 对 `--test` 支持原生 glob，双形态均可用）。
- 版本字段保持 0.1.0 不动（与 `cli.ts` VERSION 常量同步；版本不在本批范围）。
- 回归测试：`tests/cli.test.mjs`「package.json test 脚本用 glob 形式，不得以裸目录参数结尾」——静态契约锚（防回退成裸目录）。

### P2-2 · Markdown 链接锚点剥离

- `src/queue.ts` `extractDocLink`：路径捕获组 `([^)\s]+)` → `([^)#\s]+)`，锚点交还可选组（原 `[^)\s]+` 贪婪吞掉 `#锚点`，可选锚点组是死代码——`[卡](cards/A-001.md#验收)` 曾把整串当路径 → 存在的文档误报缺失）。
- `src/taskdoc.ts` `MD_LINK`：同款修正（证据索引不再把 `docs/a.md#结论` 当路径误报缺失）。
- 语义保持：纯锚点链接 `[文](#锚点)` 两处行为与旧版一致（队列侧回退 tasksDir/<id>.md 缺省 / 证据侧按页内跳转过滤）。
- 回归测试 ×4：queue 单元（锚点剥离 + 纯锚点回退）、taskdoc 单元（证据存在性按真实路径核对）、CLI 集成（临时仓库 `task`/`prompt` 对锚点链接文档 exit 0）。

### P2-3 · 配置分组互斥 + 授权判定 fail-closed（三层，全做）

- `src/config.ts` `validateStatuses`：新增**分组互斥校验**——同一状态出现在两个分组（如 `draft` 同在 `pendingAuth` 与 `executable`）→ `CONFIG_INVALID` 拒绝加载，配置错误在根上 fail-closed。
- `src/model.ts` `categorize`：`pendingAuth` 判定提到最前（纵深防御——即便判定顺序被绕，授权也压过 executable/done 等分类）。
- `src/prompt.ts` `assertPromptable`：新增 `cfg` 参数，授权判定改为 `cfg.statuses.pendingAuth.includes(view.row.status) || view.category === 'pendingAuth'` 双保险——不再依赖硬编码字面量 `'proposed'`，自定义待授权状态名同样拦得住；`--force` 不可越过（授权分支仍在 force 分支之前）。
- 回归测试 ×4：config 单元（重叠配置 CONFIG_INVALID）、model 单元（重叠规则手工构造下 pendingAuth 优先）、prompt 单元（伪造 category=executable 而 status ∈ pendingAuth 的视图，±force 双拒）、CLI 集成（重叠配置 `status` exit 1 安全停止）。

### P2-4 · 依赖字段校验（非法依赖 fail-closed，不再静默丢弃）

设计口径（依验收「非法依赖不能被静默忽略后**继续推荐任务**」取强语义——不只告警，还拒绝推荐与执行）：

- `src/queue.ts` `parseDeps`：返回结构升级为 `{ ids, suspicious, unparsed }`——形似任务 ID（`/[A-Za-z]-[0-9]/` 启发式：字母-数字连字，如 `a-001`/`A-01`/`T-001x`）却不符合 `idPattern` 的词元进 `suspicious`（旧实现静默 filter 掉）；非「无/空」却零解析进 `unparsed`。日期（`2026-11-22`）、分支名（`feat/x`）等不含「字母-数字」的词元不误报。
- `src/queue.ts` `parseQueue`：异常挂到行上（`TaskRow.depParseError`，`src/types.ts` 新字段）+ 带行号、带任务 ID 的解析警告进 `queue.warnings`。
- `src/model.ts`：`isActionable` 增加 `!row.depParseError` 条件（异常任务不被 `next` 推荐）；executable 类 blocker 增加「依赖字段异常：…」分支。
- `src/prompt.ts`：`TASK_DEPS_INVALID` 新错误码——依赖字段异常拒绝生成执行提示词，**`--force` 不可越过**（与依赖环同理：数据错误不属授权范畴）。
- `src/render.ts`：status 任务行新增 `⚠依赖字段异常` 标记；警告经既有「队列解析警告」节渲染。
- 回归测试 ×7：queue 单元 ×3（parseDeps 决策表 / 带行号告警+depParseError / 纯散文零解析）、model 单元 ×1（blocker+不可执行）、prompt 单元 ×1（TASK_DEPS_INVALID ±force 双拒）、CLI 集成 ×2（next 不推荐 T-010/T-011 / status 告警渲染）。

### 夹具与文档

- `tests/fixtures/mini/`：BOARD.md 新增 T-010（依赖 `t-002` 小写笔误）与 T-011（依赖单元格纯散文）两行 + 对应任务卡——依赖异常路径的常驻夹具（既有 11 行断言零破坏）。
- `README.md`：标题补 HARNESS-003 引用、五命令闸门表更新（TASK_DEPS_INVALID）、配置节新增「状态分组互斥」「依赖字段校验」两条 fail-closed 说明、测试节更新 glob 形式实录与 72 用例计数。

## 验证记录（2026-11-22~23，真实执行）

| 验证项 | 命令 | 结果 |
|---|---|---|
| 全量测试（Node 26.10.0） | `node --test tools/harness/tests/*.test.mjs` | **72/72 全绿**（原 56 + 新 16） |
| 全量测试（Node 22.20.0） | `~/.nvm/…/v22.20.0/bin/node --test tools/harness/tests/*.test.mjs` | **72/72 全绿**（TAP） |
| npm test（Node 22.20.0） | `cd tools/harness && npm test` | **72/72 全绿**（P2-1 修复后的真实入口；修复前该命令在 Node 22 复现为 MODULE_NOT_FOUND） |
| typecheck（strict） | `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json` | exit 0 零错误 |
| 五命令真跑（Node 22，真队列） | `status` / `next` / `task FLOW-003` / `prompt FLOW-004` / `review FLOW-003` | 前 4+1 全部 exit 0（prompt FLOW-004 为预期拒绝见下行）；`--help`/`--version` 正常 |
| 未授权安全停止 | `prompt FLOW-004`（proposed） | exit 1 `TASK_NOT_AUTHORIZED`（`--force` 同拒，未另行复跑——由夹具 T-005 与伪造视图测试锚定） |
| 依赖异常安全停止 | `prompt T-010`（夹具笔误依赖） | exit 1 `TASK_DEPS_INVALID`，`--force` 亦 exit 1 |
| 配置冲突安全停止 | 重叠配置 `status --root <临时目录>` | exit 1 `CONFIG_INVALID`（消息指明「draft」与互斥要求） |
| 无效 ID | `task NOPE-999` | exit 1 `TASK_NOT_FOUND`，列出现有全部 ID |
| 真队列零回归 | `status`/`next` 输出比对 | 5 个 FLOW 任务分类/冲突检出（FLOW-001 ready vs review、FLOW-005 doing vs review）与修复前一致；真队列依赖单元格全部合法，新校验无误报 |

规模变化：src 8 模块 + 入口 1,246 → **1,312 行**；测试 5 文件 555 → **780 行**（`wc -l` 实测，合计 2,092）。

## 验收条件对照（用户清单逐项）

| 验收条件 | 结论 | 证据 |
|---|---|---|
| 原有 56 项测试全部通过 | ✅ | 72/72 含原 56；其中 55 个用例零改动通过，唯一改动是 `parseDeps` 单元测试——断言随返回结构升级迁移到 `.ids` 字段，验证语义等价（无一条断言放宽） |
| 四项 P2 均有针对性回归测试 | ✅ | 16 条新回归：P2-1 ×1 / P2-2 ×4 / P2-3 ×4 / P2-4 ×7（清单见修改清单各节） |
| Node 22 及 Node 26 兼容验证 | ✅ | 22.20.0 与 26.10.0 双版本 72/72 全绿 |
| package.json test 命令实际运行通过 | ✅ | Node 22 下 `npm test` 72/72（修复前复现 MODULE_NOT_FOUND） |
| TypeScript strict 检查通过 | ✅ | tsc -p exit 0 |
| 五个 CLI 命令真实运行正常 | ✅ | 真队列 status/next/task/review exit 0 + prompt 授权闸门按设计 exit 1；--help/--version 正常 |
| 未授权、依赖异常、配置冲突时安全停止 | ✅ | 上表后三行：TASK_NOT_AUTHORIZED / TASK_DEPS_INVALID（±force）/ CONFIG_INVALID 均 exit 1 + 明确错误码走 stderr |

## 过程实录（两处测试期望修正，均非实现缺陷）

1. P2-4 的 next 断言初版期望 T-010 出现在输出中——实际 `next` 在「存在可执行任务」时走 execute 分支（只列推荐+备选），依赖异常任务本就不渲染；修正断言为「不出现 T-010/T-011」（与既有 T-003 依赖阻塞同语义），异常可见性由 status（告警+标记）与 prompt（TASK_DEPS_INVALID）承担。
2. P2-3 的 CLI 集成初版配置只写 `known: ['proposed','ready','draft']`——合并语义下默认各分组状态（accepted 等）失去 known 登记，known 校验先于互斥校验触发（同为 CONFIG_INVALID，消息不同）；修正为完整 known 集，让用例精确命中互斥分支。

## 范围纪律与边界

- **业务代码零改动**：`git status` 核对，本批写入仅 `tools/harness/**` 与本报告；工作树中 app-react 的既有修改（WorldMap.tsx/styles.css 等 351 项）为并行在飞工作流所有，全程未触碰。未跑根测试网、未构建 app-react（遵守「不运行语林全量测试或覆盖业务 dist」）。
- 零新依赖：全部改动为纯函数逻辑与正则修正；`parseDeps` 返回结构升级是本仓库内部 API（唯一消费方 parseQueue 与测试同步更新）。
- 只读纪律保持：src 无新增写/网络/进程 API（grep 复核：唯一命中仍是 config.ts git rev-parse 只读兜底，真队列运行不触发）。
- **本任务未向 TASK_QUEUE.md 登记**（与 HARNESS-001/002 同口径：登记与状态流转归用户/GPT）。

## 剩余问题（移交后续，均不在本批范围）

- **P3-1~P3-11**（HARNESS-002 清单）：priorityPattern 无捕获组 NaN、known 非数组裸 TypeError、GFM 单横线分隔行、表中空行静默拆表、BOM、Node 18 版本闸门、review 标题 ID 重复、非 prompt 命令静默接受 --force、跨项目硬编码配置化、--config root 语义说明、EISDIR 文案——留 M4。
- **覆盖缺口**：G3（锚点）/G4（分组重叠）/G5（坏依赖）已随本批回归关闭；G1/G2/G6~G12 仍开放。
- 独立复验建议：Qwen 按本报告修改清单逐项核对 + 双版本复跑测试 + 五命令真队列复跑；accepted 前须 GPT/用户终验（本报告不构成发布授权）。
