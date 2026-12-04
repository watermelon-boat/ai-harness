# HARNESS-017 · 为可视化协作台提供 JSON 快照

- 计划日期：2026-12-04
- 执行：GLM-5.3 Flash / ZCode，GPT 验收。
- 工程：`/Users/baixuefeng01/spaces/ai-harness`。现有行为基线是 v0.3.1，代码提交 `91fe62f`，独立仓本地维护。开工先读 `AGENTS.md`，核对实际 HEAD、工作区、Node 版本，再按当前代码实现。
- 依赖：HARNESS-016。验收后才派发 HARNESS-018。

## 目标和边界

提供 `harness snapshot` 命令。从项目配置与 Markdown 队列生成一次可供界面消费的 JSON。沿用现有 `--root`、`--config` 和项目发现优先级。成功时通过 stdout 输出 JSON，调用方可显式重定向到文件。

`snapshot` 是新入口。保留七条现有命令的输出正文、退出码和调度闸门，帮助页新增命令，版本从 v0.3.1 升到 v0.3.2。复用 `loadConfig`、`loadQueue`、`buildViews`、`isActionable` 和 `nextAction`，状态分类、排序、依赖与模型路由沿用这些结果。此批范围限快照、CLI、用法与回归。前端、全文和证据附件在后续任务交付。现有 `mock` 执行白名单与只读规则按 `AGENTS.md` 执行。

## 数据契约 v1

| 字段 | 契约 |
| --- | --- |
| `schemaVersion` | 整数 `1`。界面用来判定是否支持该格式。 |
| `generatedAt` | UTC ISO 8601 时间。展示为生成时刻，任务状态来自该次读取。 |
| `project` | `{ name, queuePath }`。`queuePath` 为项目根相对的来源提示，无法表示为根内相对路径时为 `null`。 |
| `tasks[]` | 保持队列行序。每项包含 `id`、`status`、`statusRaw`、`category`、`priority`、`role`、`summary`、`queueLine`、`queueReady`、`blocker`、`dependencies`、`document` 和 `diagnosticCodes`。字符串与布尔值对应现有任务视图。`blocker` 可为 `null`。 |
| `tasks[].dependencies[]` | 直接依赖，项目内按 `id` 关联。每项含 `id`、`status`、`category`、`ok`、`missing`，对应现有依赖状态。 |
| `tasks[].document` | `{ path, exists, statusConflict }`。`path` 采用与 `queuePath` 一样的路径表示，`exists` 和 `statusConflict` 沿用 CLI 对该任务文档的检查结果。 |
| `tasks[].diagnosticCodes[]` | 由现有任务视图投影。v1 包含 `TASK_STATUS_UNKNOWN`、`TASKDOC_MISSING`、`TASKDOC_STATUS_CONFLICT`、`TASK_DEP_CYCLE`、`TASK_DEPS_INVALID`。多个问题可同时保留。 |
| `next` | `{ kind: "execute", taskId, model, alternativeIds }` 或 `{ kind: "none" }`。`model` 沿用 `{ channel, model, app, kind, duty }`，排序沿用 `nextAction`。 |
| `warnings[]` | 队列解析器现有的非致命警告文本。合法空队列仍返回 JSON，`tasks` 为空，`next.kind` 为 `none`。 |

`category` 沿用 `done`、`reviewPending`、`executable`、`inProgress`、`pendingAuth`、`blocked`、`unknown`。`queueReady` 表示现有 `isActionable` 的队列就绪结果。任务文档缺失独立报告，因此一个任务可以在队列层就绪，同时生成提示词时被拦截。浏览器按 `queueReady` 展示队列推荐，按 `document.exists` 和诊断显示缺口。

快照采用上述字段白名单。结构化路径统一用 `/` 作为分隔符，若相对路径指向项目根外，填 `null`。摘要仍是队列作者写入的文本。快照不附加原始配置、任务全文、提示词、调度命令、环境变量或凭据。JSON 成功时 stdout 仅含一个对象与换行。配置、队列、参数错误依据原契约写 stderr、退出 1，stdout 为空。`snapshot` 无位置参数，也不接受 `--force`、`--channel`、`--run`。

## 实施与验收

1. 增加快照数据投影和类型，复用现有结果，确保单次运行的文件读取行为与现有只读路径一致。
2. 接入 `snapshot` 命令与帮助，更新 README，给出 JSON 示例、字段含义与安全的重定向用法。
3. 用现有 `mini` 与 `locked` 夹具补回归。`mini` 推荐 `T-002`，`T-003` 因依赖未就绪、`T-005` 因待授权不进入推荐，`T-009` 独立体现文档缺失，依赖环与异常字段可定位。`locked` 返回 `next.kind=none`。额外确认队列缺失、断表、非法配置和禁用参数保持失败且 stdout 为空。两次读取同一份输入时，除 `generatedAt` 外 JSON 内容一致。
4. 用本地 Node ≥ 22.18 跑 `npm test`、`npm run typecheck`，在当轮可用的语林和喵懂项目上对照 `status`、`next` 与 `snapshot`。保持业务仓只读。真实仓缺席时说明未验范围，夹具回归照常执行。

```bash
node harness.ts --root tests/fixtures/mini snapshot
node harness.ts --root /path/to/local/project snapshot > /tmp/project.snapshot.json
```

## 回传

提交本地 commit 和实际 SHA。回传实现范围、JSON 示例、测试和两项目对照结果。保留一份可用于 HARNESS-018 的 `mini` 快照生成命令。验收到此批为止。

## GPT 验收 · 2026-12-04

- 候选：`6de3ff692b1c35a8ed9a1978dd09b0a9fb1dad4a`，v0.3.2。
- 结论：`changes_requested`。路径字段需准确定位来源后，HARNESS-018 才能按 v1 契约开工。
- Node 22.20.0 独立复跑，177/177 通过，类型检查通过。与 `3dbcc48` 对照，语林和喵懂的原七命令输出在去除提示词时间戳行后逐字节一致。语林 16 项、推荐 `FLOW-012`，喵懂 42 项、推荐 `FEEDING-UX-001`，均和 `snapshot` 一致。真实通道 `--run` 仍返回 `DISPATCH_EXEC_NOT_OPEN`。

### 返修要求

1. **P2 · 来源路径被改写。** 在 macOS 给测试项目创建一个文件名含反斜杠的队列文件，配置指向该真实文件。`snapshot` 成功，但当前 `toRootRelativePath` 把文件名中的反斜杠改成目录分隔符，输出会指到另一位置。使用平台的真实路径分隔符处理路径。无法以 v1 契约无损表示时，输出 `null`。补一个 CLI 回归，验证这类文件不会被投影为其他路径。
2. **P3 · 版本元数据未同步。** `package.json` 和 CLI 已是 `0.3.2`，`package-lock.json` 的顶层版本和 `packages[""]` 仍为 `0.3.1`。将这两处与包版本同步。
3. **P3 · 示例与真实夹具不一致。** README 的 `mini` 节选把队列路径、任务文档路径和行号写成了其他值。用实际 `snapshot` 生成的节选校准示例。HARNESS-018 演示直接使用完整导出，保留依赖工单和备选项。

## 返修回传 · 2026-12-04

- 候选：`f86d760`（返修批次）。版本维持 v0.3.2，返修不改变 v1 契约与用户可见命令行为。
- P2：`toRootRelativePath` 改为只把平台真实路径分隔符（win32 的 `\`）归一为 `/`；POSIX 文件名中的字面 `\` 不再被改写成目录分隔符，无法按 v1 契约无损表示时返回 `null`。补单测与 CLI 回归各一条（含 win32 分支语义），macOS 实测队列文件 `BOARD\x.md` 快照成功且 `queuePath: null`，stdout 不含被改写的 `BOARD/x.md`。
- P3：`package-lock.json` 顶层与 `packages[""]` 两处版本同步为 `0.3.2`。
- P3：README `mini` 节选按实际导出校准——`queue/BOARD.md`、`cards/T-002.md`、`queueLine: 9`、`role`/`duty` 与 `warnings` 均取真实值，保留依赖工单与 `alternativeIds`。
- 验证：`npm test` 179/179（较验收基线 +2），`npm run typecheck` exit 0。

## GPT 复验 · 2026-12-04

- 结论：`accepted`。v0.3.2 的 v1 快照可用于派发 HARNESS-018。
- 验收基线：`f86d760` 解决三项返修。`3bbcc1b` 补齐 Windows 分支测试所需的临时目录。Node 22.20.0 / macOS 独立复跑 179/179，类型检查通过。Windows 路径语义已用 `node:path.win32` 核对，Windows 原生运行未验。
- 语林和喵懂当前工作区均完成 `status`、`next`、`snapshot` 对照。语林 16 项、推荐 `FLOW-012`，喵懂 42 项、推荐 `CLINIC-GENUI-APPETITE-001`。两仓在同一次复验中与 `6de3ff6` 的完整快照对比，除 `generatedAt` 外完全一致。
- README 节选与实时 `mini` 导出逐字段一致，CLI、包与锁文件版本均为 0.3.2。看板验收用完整快照，并按 v1 契约呈现 `null` 来源路径。
