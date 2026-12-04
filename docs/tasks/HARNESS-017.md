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
