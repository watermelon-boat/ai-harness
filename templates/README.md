# templates/ · 使用方项目配置模板

`harness.config.example.json` 是给**使用方仓库**（如 yuwen-game）的通用项目配置模板：

1. 复制到使用方仓库根，改名 `harness.config.json`；
2. 按该项目实际布局改 `queuePath` / `tasksDir` / `workflowDoc` / `repoDirs` 等键（全部可省略）；
3. 运行 harness 时 `--root <使用方仓库根>`（或在使用方仓库内运行，配置自 cwd 向上发现）。

要点：

- 本文件是**项目配置**，不是 harness 源码的一部分——harness 源码零项目预设（`tests/decouple.test.mjs` 守门）；
- 新增/调整 `statuses` 时遵守模板 `$comment` 里的三条 fail-closed 硬约束（分组互斥 / 可调度入口锚点 / 待授权锚点）；
- `repoDirs` 只接受**单段目录名**（不含 `/`、空白），多段写法在加载期 `CONFIG_INVALID` 拒绝；
- 队列与任务文档的形态示例见 `tests/fixtures/mini/`（合法最小仓库）与 `tests/fixtures/locked/`（配置硬化场景）。
