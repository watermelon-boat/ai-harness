# HARNESS-013 · AI Harness 独立工程拆分（复制式迁移）

- **状态**：review（本报告即交付物；TASK_QUEUE 登记与授权由用户/GPT 决定，不代行——沿 HARNESS-005/007/010/011/012 口径）
- **优先级**：高（HARNESS-012 架构决策的执行批次）
- **责任角色**：执行工程师（GLM-5.3 Flash / ZCode）
- **依赖**：HARNESS-012（通用化解耦，已通过 GPT 解耦验收）；基线 = `tools/harness/` v0.3.0（yuwen-game `main` @ `64550ad` + 工作树未提交的 HARNESS-011/012 改动，与本轮拆分时点实测状态一致）
- **仓库**：
  - 源：`/Users/baixuefeng01/spaces/yuwen-game/tools/harness/`（原样保留，本轮零触碰）
  - 新：`/Users/baixuefeng01/spaces/ai-harness/`（独立工程，与 yuwen-game 同级）
- **纪律声明**：本轮采用**复制**而非移动——yuwen-game 内原有 Harness 原样保留，待独立工程验收通过后另行执行旧版退役；不修改其他业务项目（唯一写入 = 本报告落入 yuwen-game `docs/workflow/tasks/` 沿用任务台账惯例，未登记 TASK_QUEUE）；不复制任何账号凭据；不开放真实自动执行权限（`EXECUTABLE_ADAPTERS=['mock']` 代码级白名单原样，验证仅走本地 mock 模拟通道）；不重新设计现有架构（源码/测试/夹具/锁文件逐字节零差异复制）；不创建远程仓库、不推送、不部署。

## 一、用户任务定义（原文口径）

1. 创建独立工程 ai-harness（`/Users/baixuefeng01/spaces/ai-harness`，与 yuwen-game 同级）。
2. 复制当前已验证的 `tools/harness/` v0.3.0 实现；保留源码、测试、锁文件和历史验收文档。
3. 建立独立 AGENTS.md、README.md、ROADMAP.md；提供通用项目配置模板。
4. 建立独立 Git 版本管理。
5. 验证不依赖 yuwen-game 也能完成构建及测试。
6. 使用 `--root` 指定 yuwen-game，验证 status、next、task 等现有命令。
7. 保证 163 项测试全部通过。

## 二、实施摘要（复制清单）

**逐字节复制**（`rsync -a` 排除 node_modules，`diff -r` 复核零差异）：

| 内容 | 明细 |
|---|---|
| 源码 | `harness.ts` + `src/`（adapters/cli/config/dispatch/model/prompt/queue/render/taskdoc/types 共 10 模块） |
| 测试 | `tests/` 8 组 163 用例 + 夹具（mini=合法最小仓库 / locked=配置硬化场景） |
| 工程件 | `package.json`（name=`ai-harness`·version=0.3.0）/ `package-lock.json` / `tsconfig.json` |
| 历史验收文档 | HARNESS-001~012 共 12 份（含 008-R1）自 `yuwen-game/docs/workflow/tasks/` 复制至 `ai-harness/docs/tasks/`——README 既定口径「harness 自身任务沿革随拆分带走」，复制式约束下原稿在源仓库保留 |

**新建工程面**（本批新写，不改架构）：

| 文件 | 内容 |
|---|---|
| `AGENTS.md` | 独立工程开发守则：一句话简介、文件地图、十条红线（只读哲学/授权代码级硬闸/--force 边界/env 在场性/计划不含 --auto/配置硬化锚点/零业务预设/零运行时依赖/双端并存纪律/测试纪律）、验证命令、任务与协作纪律 |
| `README.md` | 独立工程视角改写（内容继承 HARNESS-012 版）：拆分来源与基线声明、快速开始（独立路径 + `--root` 用法）、七命令表、M4 调度框架、配置硬化、配置节改指 `templates/harness.config.example.json`、「独立工程拆分（已完成）」节替换原「拆分目标」节、已知限制 |
| `ROADMAP.md` | v0.3.0 当前态 / v0.3.x 并存期维护（双端一致 + 旧版退役独立任务）/ v0.4 候选（真实通道启用流程、HARNESS-002 挂账 P3、G1~G12 覆盖缺口、精简 profile、CI）/ 架构否决项 |
| `templates/harness.config.example.json` + `templates/README.md` | 通用项目配置模板（全键含 $comment 注释 + 三条 fail-closed 硬约束提示；statuses 键序与内置默认一致） |
| `.gitignore` | `node_modules/`、`*.log`、`.DS_Store` |

**Git**：`git init` + 基线提交 `f1edeb1`（52 文件；node_modules 未入库，`git ls-files` 复核）；**无 remote**（`git remote -v` 为空）——不建远程、不推送。

## 三、验证实录

### 3.1 独立性验证（不依赖 yuwen-game 完成构建与测试）

```
环境：Node v22.20.0（engines ≥22.18；本机默认另有 v26.10.0 亦满足）
$ npm ci --no-audit --no-fund        # added 3 packages（typescript + @types/node + 传递依赖）
$ npm run typecheck                  # exit 0，零输出（本地 devDependencies，不触 app-react）
$ npm test                           # tests 163 / pass 163 / fail 0
```

- 迁移前基线：源位置 `tools/harness` 同套件 163/163 全绿（改动前实测）。
- 迁移后：ai-harness 内同套件 163/163 全绿——**163/163 达标**。
- 复制保真：`diff -r tools/harness ai-harness -x node_modules -x docs` = 零差异（源码/测试/夹具/锁文件逐字节一致）。
- 业务字样核查：`rg -in "yuwen|语林|闯关|app-react|tinychild|supabase" src tests harness.ts` 仅命中 tests 的**夹具数据与 decouple 黑名单本身**（测试故意内容，非耦合）；`src/` + `harness.ts` 由 `tests/decouple.test.mjs` 守门（12 断言，全绿）。

### 3.2 `--root` 跨仓库验证（ai-harness → yuwen-game）

全部命令从 `/Users/baixuefeng01/spaces/ai-harness/harness.ts` 发起、`--root` 指向 yuwen-game；同命令在旧副本（yuwen-game 内原位运行）对照采集，逐文件 diff（过滤「只读生成于 <时间戳>」行）：

| 命令 | 场景 | 结果 |
|---|---|---|
| `status` | 真实队列总览 | ✅ 与旧副本逐字节一致；头部确认读到语林队列 |
| `next` | 推荐下一项 | ✅ 一致；推荐 FLOW-012（ready·无依赖，队列唯一可执行项，语义正确） |
| `task FLOW-016` | 成功路径 | ✅ 一致 |
| `task FLOW-999` | 未知 ID 错误路径 | ✅ 一致；`TASK_NOT_FOUND`，exit 1 |
| `prompt FLOW-012` | 可执行任务提示词 | ✅ 一致 |
| `prompt FLOW-011` | blocked 拒绝路径 | ✅ 一致；`TASK_NOT_EXECUTABLE`，exit 1 |
| `review FLOW-010` | 审查提示词（走 repoDirs 证据索引链路） | ✅ 一致 |
| `providers` | 通道注册表 | ✅ 一致 |
| `dispatch FLOW-012` | dry-run 计划 | ✅ 一致 |
| `dispatch FLOW-012 --channel mock --run` | 模拟执行请求 | ✅ 一致；**在文档闸门处被拒**（`TASKDOC_MISSING`——FLOW-012 无任务文档，闸门链先于执行生效，fail-closed 语义正确） |

补充锚点：

- **mock 执行正例**：`--root tests/fixtures/mini dispatch T-002 --channel mock --run` → 「已模拟执行 · 真实模型调用未发起」，exit 0——本地模拟通道管线贯通（真实通道依旧 `DISPATCH_EXEC_NOT_OPEN` 白名单拦截，由 provider/hardening 测试锚定）。
- **中性目录零配置**：`/tmp` 下无配置目录运行 → `QUEUE_MISSING` 干净报错，输出零 yuwen 字样（`project` 缺省 = 目录名的通用化行为保持）。
- **零写入核验**：全部验证跑完后 `git -C ai-harness status --short` 为空、yuwen-game 业务文件零触碰——harness 只读哲学跨仓库成立。

## 四、约束遵守逐条核对

| 约束 | 落实 |
|---|---|
| 复制而非移动；暂不删除 yuwen-game 内原有 Harness | `rsync` 复制；源位置 `tools/harness/` 原样保留（未 commit 其任何文件） |
| 不修改其他业务项目 | yuwen-game 唯一写入 = 本报告文件（任务台账惯例，未登记 TASK_QUEUE）；业务代码/配置/队列/部署零触碰 |
| 不复制任何账号凭据 | 复制范围仅源码/测试/夹具/工程件/历史任务文档；src 运行时只查 env 在场性（红线 4），无凭据文件入仓 |
| 不开放真实自动执行权限 | `EXECUTABLE_ADAPTERS=['mock']` 代码级白名单原样（逐字节复制保证）；验证仅本地 mock 模拟通道 |
| 不重新设计现有架构 | 源码/测试/锁文件零差异；新文件仅工程面文档与模板 |
| 不创建远程仓库、不推送、不部署 | `git remote -v` 为空；仅本地 commit `f1edeb1` |

## 五、证据路径

- 独立工程：`/Users/baixuefeng01/spaces/ai-harness/`（git 基线 `f1edeb1`）
- 双端对照输出：`/tmp/harness013/{new,old}/`（20 文件，10 命令 × 双端；临时目录，验收后可清）
- 复制保真：`diff -r` 零差异（本报告 §3.1）
- 历史沿革：`ai-harness/docs/tasks/HARNESS-001~012.md`

## 六、回滚建议 / 剩余风险 / 后续

- **回滚**：删除 `/Users/baixuefeng01/spaces/ai-harness/` 即完全回退（独立目录，无外部引用）；yuwen-game 侧零改动无需回滚。
- **剩余风险**（已知、可接受）：① 并存期内 bug 修复须两端同步（AGENTS.md 红线 9 已固化纪律）；② 使用方仓库内的旧 README 仍指 `tools/harness/` 本地路径——退役批统一改写，本轮按约束不动。
- **后续（不在本轮范围）**：旧版退役（删除 yuwen-game `tools/harness/` + README/工作流指引切换）待本报告验收通过后另开任务执行，届时沿 AGENTS.md「双端一致性」口径做最后一次 diff 存档。
- **状态**：review（未登记 TASK_QUEUE——登记与审批归用户/GPT）。
