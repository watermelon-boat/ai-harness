# AGENTS.md — ai-harness 独立工程开发守则

> 本文件是给 AI Agent（及新加入的人类协作者）的**项目宪法**。动手改代码前必读；
> 与代码冲突时，以代码为准并回来修正本文件。
> 工具能力与用法见 `README.md`；任务沿革与验收报告见 `docs/tasks/HARNESS-*.md`。

## 项目一句话简介

**ai-harness**：多模型协作**只读 CLI + 最小调度框架 + 本地只读看板**（独立工程，v0.3.0 起自 yuwen-game `tools/harness/` 复制拆分而来）。`status`、`next`、`task`、`prompt`、`review` 支持人工交接，`providers`、`dispatch` 展示模型通道、授权状态与调度计划，`snapshot` 输出供界面使用的版本化 JSON，`viewer/` 静态页面导入该 JSON 呈现多项目看板与交接短句（v0.4.0，HARNESS-018）。**运行时零 npm 依赖**（纯 Node 原生能力 + TypeScript 直跑，Node ≥ 22.18；看板为纯静态文件零外部资源），devDependencies（typescript/@types/node）仅 typecheck 用。使用方项目（如 yuwen-game）只保留项目配置（`harness.config.json`）、任务队列（`TASK_QUEUE.md`）与研发规范，harness 源码零项目预设。

## 文件地图

| 文件 | 职责 |
| --- | --- |
| `harness.ts` | CLI 入口（bin 形态 `harness <command>`；Node ≥22.18 原生 TS 剥离直跑） |
| `src/cli.ts` | 参数解析与命令分发、错误输出契约（错误码 + 人话走 stderr，exit 1） |
| `src/config.ts` | 配置加载与项目根发现（`--config` > `--root` > cwd 向上 > git 根）、内置六通道、状态分组 fail-closed 校验、模型路由校验 |
| `src/queue.ts` | TASK_QUEUE.md 只读解析（表格行/链接/依赖列） |
| `src/model.ts` | `resolveModel` 角色路由（`modelRouting.rules[]` + fallback + reviewer） |
| `src/prompt.ts` / `src/taskdoc.ts` | prompt/review 提示词组装、任务文档读取、证据索引启发式提取（repoDirs 并集） |
| `src/dispatch.ts` | 调度闸门链 + dry-run 计划 + `--run` 执行白名单 |
| `src/adapters.ts` | 统一 Provider Adapter 接口（buildPlan/execute；本轮仅 MockAdapter 实现 execute） |
| `src/render.ts` | 终端渲染（status/next/task/providers/dispatch 文案） |
| `src/snapshot.ts` | 从现有任务视图投影 v1 JSON 快照 |
| `src/types.ts` | 全部类型定义 |
| `viewer/` | 本地只读看板静态入口（`index.html` + `app.css` + `app.js` 经典脚本：多快照导入、筛选、一层依赖、交接短句；外部字符串一律 textContent 渲染；tests/viewer.test.mjs 守结构锚） |
| `tests/*.test.mjs` | 197 用例 10 组（含 snapshot、viewer 与权限回归）+ fixtures（mini=合法最小仓库 / locked=配置硬化场景） |
| `templates/` | 使用方项目配置模板（`harness.config.example.json`） |
| `docs/tasks/` | harness 自身任务沿革与验收报告（HARNESS-001~…，拆分时自 yuwen-game 随迁） |

## 红线（改动前逐条自查）

以下任何一条被破坏，都会破坏**授权边界**或**跨项目契约**：

1. **只读哲学**：harness 绝不写任何文件、绝不更新 TASK_QUEUE——队列是唯一状态事实源，状态流转只能由人工在队列完成。任何「顺手帮你更新状态」的功能都是架构回退。
2. **授权边界是代码级硬闸**：`src/dispatch.ts` 的 `EXECUTABLE_ADAPTERS = ['mock']` 白名单**配置改不动**——真实通道（opencode-glm 等）调用一律 `DISPATCH_EXEC_NOT_OPEN`。放开真实执行 = 架构级决策，必须由用户显式批准并另开任务。
3. **`--force` 不可越过授权**：`proposed`（待授权）任务的 prompt/review/dispatch 拒绝不因 `--force`/`--channel` 放松（可越过 `--force` 的只有「依赖未完成」这一类用户明示授权场景，见 README 命令一览）。
4. **env 只查在场性**：`process.env[k] !== undefined`——绝不读取/展示环境变量的值，绝不碰任何应用的登录凭据文件。
5. **计划不含 `--auto`**：dispatch 生成的调用计划不得包含自动批准工具权限的旗标；OpenCode 形态恒为 `--standalone --agent plan --archived` 只读版（HARNESS-010 验证口径）。
6. **配置硬化锚点不得弱化**（`src/config.ts`，回归测试锁定在 hardening.test.mjs）：
   - 通道词元校验（F2）：`command`/`modelRef` 单词元、禁 shell 元字符与 `=` 开头（zsh 等号展开）、命令首位禁歧义词（保留字/赋值形态/引号不中和内建/`%` job spec）；
   - 待授权锚点（F3）：`proposed` 不可被配置移出 pendingAuth；协议可调度字面量（ready/changes_requested/review/fix-done）不可被配置塞进 pendingAuth；
   - 可调度入口锚点：`executable`/`reviewable` 成员锚定协议字面量，配置只能收紧；状态分组互斥 fail-closed。
   - 这些锚点保护的是「授权决策只能由人工在队列作出」——任何「让配置更灵活」的重构都不得放松它们。
7. **源码零业务预设**：`src/*.ts` + `harness.ts` 不出现任何使用方项目的名称/目录/依赖/产品术语（`tests/decouple.test.mjs` 守门）。使用方专属布局一律走其仓库根 `harness.config.json`。新增功能先问「这是 harness 的还是某个使用方的」——后者不进本仓库源码。
8. **运行时零 npm 依赖**：`dependencies` 恒空；新增 devDependencies 仅限构建/类型检查用途，且须评估锁文件影响。Node 最低版本 ≥ 22.18（原生 TS 剥离）不变。
9. **使用方接入纪律**：使用方保留项目配置、任务队列及研发规范，CLI 源码在本工程维护。语林旧版的本地退役、最终双端一致性与归档见 HARNESS-015。改动输入边界或命令行为时，在可用的真实使用方仓库复跑相关命令。
10. **测试纪律**：改动 src/ 或 tests/ 后必跑 `npm test` + `npm run typecheck`；test 脚本保持 `tests/*.test.mjs` **glob 形式**（裸目录参数在 Node 22 会 MODULE_NOT_FOUND，P2-1 实录）；权限/授权相关的任何改动必须同时补 hardening/provider 测试锚。

## 验证纪律（每次改动必跑）

```bash
npm install --no-audit --no-fund    # 首次 / 锁文件变更后
npm test                            # node --test tests/*.test.mjs
npm run typecheck                   # 本地 typescript，exit 0

# 跨仓库行为核对（使用方仓库在位时）：
node harness.ts --root <使用方仓库根> status|next|task <ID>|prompt <ID>|review <ID>|providers|dispatch <ID>|snapshot
# 期望：CLI 读取该项目配置与队列，行为符合任务状态、依赖和授权规则，快照与 status/next 口径一致。
```

## 任务与协作纪律

- harness 自身的任务/验收报告放 `docs/tasks/HARNESS-<NNN>.md`，编号顺延；沿用「状态登记与授权归用户/GPT，执行者不代行登记队列」的惯例（yuwen-game 队列仍是在飞跨项目任务的登记处）。
- 大批次会静默失败的历史教训沿用使用方仓库纪律：复杂任务拆 ≤4 个改动点的批次，逐批执行、逐批验证、逐批报告；报告可疑先用 `git status` 核实。
- 提交纪律：远程为公开仓库 `github.com/watermelon-boat/ai-harness`（2026-12-21 建立，2027-01-02 公开）——commit 仍是本地存档点，不部署；版本号随用户可见的行为变更递增（package.json `version`）。

*最后更新：2026-12-04（HARNESS-018 本地只读看板首版）*
