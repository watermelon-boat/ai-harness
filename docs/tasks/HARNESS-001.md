# HARNESS-001 · Hybrid Harness M3 最小可用版（GLM-5.3 / ZCode）

- 状态：review（实现+测试+真实命令验证完成 2026-11-22，待 GPT/用户复核；**未登记进 TASK_QUEUE**——队列登记与授权状态由用户/GPT 决定，本 CLI 与本任务都不代行）；优先级 P0（用户直接指派）；责任：GLM-5.3 / ZCode；依赖 无。
- 仓库：`yuwen-game`；开工基线 `feat/v2-polish` @ `12c0152`（与队列启动快照一致）。全程未合并、未推送、未发布、未触云。

## 任务定义（用户指令原文口径）

建立统一 CLI，减少人工「查找任务、选择模型、阅读上下文、复制提示词」操作。五个命令：`status` / `next` / `task <ID>` / `prompt <ID>` / `review <ID>`。

**第一版权限边界（全部遵守）**：默认只读；不自动启动模型；不自动修改任务状态；不自动执行模型生成的命令；不读取/复制/迁移应用登录凭据；不调用付费 API；不自动提交/合并/部署。

## 设计决策

1. **TASK_QUEUE.md = 唯一状态事实源**。harness 全部命令只读；任务文档提供详情，其「- 状态：」行与队列冲突时以队列为准并告警（现存实例：FLOW-001 文档 ready vs 队列 review，实测检出）。
2. **授权硬边界**：`proposed`（pendingAuth）任务在任何情况下不得被推荐为可执行、不得生成执行提示词；`--force` 只能越过「依赖未 accepted」（对应 FLOW-003 曾经用户明示授权跨依赖执行的真实先例），不能越过授权。
3. **状态兼容**：协议状态（proposed/ready/doing/review/changes_requested/accepted/blocked）+ 队列现存扩展 `fix-done`（归待审查）；未知状态→告警且拒绝 prompt/review，不猜测。新增状态经配置 `statuses.known` + 分组登记即可接入（配置校验会拦截漏登记）。
4. **零依赖 TypeScript**：Node ≥22.18 原生 type stripping 直跑 `.ts`；typecheck 复用 `app-react/node_modules` 的 tsc + @types/node（零新装、零 npm install）；测试用原生 `node:test`。
5. **仓库适配**：根级 `harness.config.json`（路径/ID 形制/状态集），发现顺序 `--config` > `--root` > cwd 向上 > git 根。

## 交付物（全部新增文件，零业务代码改动）

```
harness.config.json                        # 语林根配置（其他仓库适配样板）
tools/harness/
├── README.md                              # 使用文档 + 真实运行示例（2026-11-22 真队列）
├── package.json                           # {type:module} 零依赖，engines >=22.18
├── tsconfig.json                          # typecheck（typeRoots 指向 app-react/@types）
├── harness.ts                             # CLI 入口（#!/usr/bin/env node，已 chmod +x）
├── src/{types,config,queue,taskdoc,model,prompt,render,cli}.ts   # 8 个模块
└── tests/                                 # 56 用例：config/queue/model/prompt/cli 五组
    ├── fixtures/mini/                     # 假仓库 A：自定义路径+全状态+依赖环+文档冲突+缺卡
    └── fixtures/locked/                   # 假仓库 B：无可执行（待授权+依赖未就绪）
```

代码规模：src 8 模块 + 入口共 1,246 行；测试 5 文件 555 行 56 用例（`wc -l` 实测）。

## 验证记录（2026-11-22，真实执行）

| 验证项 | 命令 | 结果 |
|---|---|---|
| 单元+集成测试 | `node --test tools/harness/tests/*.test.mjs` | **56/56 全绿**（Node v26.10.0） |
| Node 22 兼容 | `~/.nvm/versions/node/v22.20.0/bin/node --test …` | **56/56 全绿**（TAP 输出） |
| typecheck | `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json` | exit 0，零错误（strict） |
| 五命令真跑 | `node tools/harness/harness.ts {status,next,task FLOW-003,review FLOW-003,--help,--version}` | 全部正常；输出实录见 README |
| 授权闸门 | `prompt FLOW-004`（proposed） | exit 1 `TASK_NOT_AUTHORIZED`，`--force` 同样拒绝 |
| 无效 ID | `task NOPE-999` | exit 1 `TASK_NOT_FOUND`，列出全部已知 ID |
| 缺失文件 | `task FLOW-004`（队列行存在、文档不存在） | exit 1，输出缺失路径与队列已知信息 |
| 缺失队列 | `status --root <空临时目录>` | exit 1 `QUEUE_MISSING`，不静默 |
| 状态冲突 | `status`（FLOW-001） | 「文档 ready vs 队列 review」告警，以队列为准 |
| 依赖未完成 | 夹具 T-003 | `TASK_DEPS_INCOMPLETE`；`--force` 放行且提示词含警示行 |
| 依赖成环 | 夹具 T-101↔T-102 | `TASK_DEP_CYCLE`，`--force` 不可越过 |
| 业务零影响 | `git status` | 仅新增 `tools/harness/`、`harness.config.json`、本文件；js/ css/ app-react/ index.html admin.html 零改动；ESLint 闸门只扫 `app-react/src`；harness 测试与根 `tests/*.test.mjs` 网互不可见 |

过程中实测修正的缺陷（均有测试锚定）：① 队列行内链接相对「队列所在目录」解析 + 根相对兜底双链；② 单独 `--version` 误入 help 分支；③ 审查证据索引降噪（分支名/行号不算路径，缺失项须像仓库路径）；④ 执行提示词排版空行被误删；⑤ prompt 环依赖闸门补齐。

## 真实环境观察

- 开发期间队列被并行工作流更新（新增 FLOW-005 doing）——harness 每次命令重读队列如实反映，验证了「无缓存、不与队列竞争」的设计。
- 当前真队列无可执行任务（FLOW-004 proposed / 其余 review·fix-done·doing），`next` 的「最接近下一步」输出与协议角色分工一致（FLOW-003 → 独立审查或 GPT/用户终验）。

## 验收条件对照（用户清单逐项）

| 验收条件 | 结论 | 证据 |
|---|---|---|
| 五个命令均可本地运行 | ✅ | 上表「五命令真跑」；README 实录 |
| 正确识别语林现有 FLOW 任务 | ✅ | status/next 识别 FLOW-001~005（含会话期间新增的 005） |
| 识别已完成/待审查/阻塞/待授权状态 | ✅ | 分类汇总节；夹具覆盖 accepted/review·fix-done/blocked/proposed/doing/unknown |
| 不将未授权任务推荐为可执行 | ✅ | `prompt FLOW-004` 与夹具 T-005 双重实测；`--force` 不可越过授权 |
| 无效任务 ID/缺失文件/状态冲突明确提示 | ✅ | TASK_NOT_FOUND/TASKDOC_MISSING·QUEUE_MISSING/状态冲突告警，均带人话信息与 exit 1 |
| 单元测试、README、真实命令运行示例 | ✅ | 56 用例全绿（双 Node 版本）；README 含 2026-11-22 真队列实录 |
| 不影响语林现有构建产物和业务代码 | ✅ | 全部为新增文件；未跑 app-react 构建（dist 未动）；未触碰 js/ 共享件 |

## 边界声明与剩余事项

- 本任务**未向 TASK_QUEUE.md 登记 HARNESS-001 行**：CLI 遵守「不自动修改任务状态」，任务登记同样留给用户/GPT 拍板（这也是 `harness task HARNESS-001` 会报 TASK_NOT_FOUND 的原因——设计使然）。
- 已知限制（README「已知限制」节）：单元格 `|` 须转义；直接依赖判定不深推传递链；证据索引为启发式（简写引用可能报缺失，已标注供核对而非断言）。
- 后续可议（不属本批）：`harness review` 对 changes_requested 的返修复查口径、队列解析对多表/子任务清单的支持、以及 M4 若引入受支持接口时的「读状态→人工触发」升级（协议 §5 预留方向）。
