# ROADMAP — ai-harness

> 路线以「权限边界不动摇」为前提：真实模型调用的开放、执行白名单的扩大，均属授权级决策，
> 只能由用户显式批准后另开任务实施（见 AGENTS.md 红线 2/3）。

## v0.3.0（2026-12-03，当前）

- 独立工程拆分（HARNESS-013）：自 yuwen-game `tools/harness/` 复制落位；源码/测试/锁文件零差异迁移；
  历史 HARNESS 任务文档随迁 `docs/tasks/`；`--root` 跨仓库验证通过；163 测试全绿。
- 继承基线：HARNESS-012 通用化解耦（源码零业务预设 + 工具链自持 + 配置硬化锚点 + 163 用例）。

## v0.3.x（并存期维护）

- **双端一致性维护**：yuwen-game `tools/harness/` 退役前，bug 修复两端同步，六命令输出保持逐字节一致（prompt 类仅时间戳行差异）。
- **旧版退役**（独立任务，须用户批准）：删除使用方仓库内 `tools/harness/`，使用方 README/工作流文档指向本工程；退役前做最后一次双端 diff 存档。
- 使用方接入支持：新使用方仓库按 `templates/harness.config.example.json` 配置接入，必要时补 README 示例。

## v0.4 候选（按优先级排序，均未排期）

1. **真实通道启用流程**（须用户批准 `auth: confirmed` 后）：`opencode-glm` 通道按 HARNESS-010 验证形态走通首次真实 dry-run→单发验证；`<PROMPT_FILE>` 落盘规范（harness 仍不写文件，由人工/使用方脚本落盘）。
2. **HARNESS-002 挂账 P3 清单消化**（以 docs/tasks/HARNESS-002.md 为准，部分已在此后批次消化，实施前逐项复核现行代码）：P3-1 priorityPattern 无捕获组校验、P3-3 GFM 单横线分隔行、P3-5 BOM 剥离、P3-7 review 提示词 ID 重复、P3-8 非 prompt 命令的 `--force` 显式拒绝等。
3. **测试覆盖缺口回补**：HARNESS-002 G1~G12（`--version` 回归锚、ARG 错误路径、锚点链接、自依赖环等）。
4. **精简 profile**（HARNESS-011 建议）：高频单发场景隔离非必需注入的调用形态。
5. **传递依赖深度推导**（可选）：现状只看直接依赖已覆盖协议口径；若多级依赖使用方出现再评估。
6. **CI（可选）**：若建远程仓库，配 GitHub Actions 跑 `npm test` + `npm run typecheck`；无远程前不建。

## 明确不做（架构否决项）

- ❌ harness 写 TASK_QUEUE / 自动流转状态（唯一事实源哲学）。
- ❌ 放开 `EXECUTABLE_ADAPTERS` 至任何真实通道而不经用户显式批准的独立任务。
- ❌ 计划包含 `--auto` 或任何自动批准工具权限的旗标。
- ❌ 读取/展示环境变量值或任何凭据文件。
- ❌ 往 `src/` 塞任何使用方项目专属字样/布局（decouple 守门）。
