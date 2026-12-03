# HARNESS-012 · Harness 通用化解耦（面向独立工程 ai-harness 拆分）

- **状态**：review（未登记 TASK_QUEUE——沿 HARNESS-005/007/010/011 口径，队列登记与审批归用户/GPT，不代行）
- **优先级**：高（架构决策：harness 最终以独立工程 `ai-harness` 存在，不再长期耦合在 yuwen-game）
- **责任角色**：执行工程师（GLM-5.3 Flash / ZCode）
- **依赖**：HARNESS-001~011（harness v0.2.0 基线，`main` @ `64550ad` + 工作树既有 HARNESS-011 未提交改动）
- **仓库/基线**：`tools/harness/`（源码本轮不移动）
- **纪律声明**：本轮只做解耦与兼容性验证；不移动现有源码、不创建独立工程目录、不修改其他真实项目；不开放真实模型调用（`EXECUTABLE_ADAPTERS` 白名单与授权边界原样保留）；不提交/推送/部署；不改部署流程与业务代码。

## 用户架构决策（2026-12-03，原文口径）

1. Harness 最终将作为独立工程 `ai-harness` 存在，不再长期耦合在 yuwen-game 中。
2. HARNESS-012 必须以独立工程拆分为目标进行通用化，消除对语林目录、依赖、产品术语的硬编码。
3. 业务项目仅保留项目配置、任务队列及研发规范。
4. 本轮先完成解耦与兼容性验证，暂不移动现有源码，不修改其他真实项目。
5. 待 GPT 验收后执行独立工程拆分。

## 任务定义（规划者）

- **授权范围**：`tools/harness/**`（源码/测试/夹具/README/package.json/tsconfig）、仓库根 `harness.config.json`（项目配置补键）、根 `.gitignore`（harness 本地 node_modules）、本任务文档。
- **目标**：harness 源码零「语林目录/依赖/产品术语」硬编码；项目专属布局全部经仓库根 `harness.config.json` 提供（该文件已存在，本轮补键）；构建/检查链自持（不再借用 app-react 的 tsc 与 @types）；真实仓库行为与基线逐字节一致（兼容性验证）。
- **非目标**：独立工程目录拆分（GPT 验收后另行执行）；真实模型调用开放；适配器 notes 中 HARNESS-001~011 考证出处改写（属 harness 自身任务沿革，随拆分带走，非业务耦合）；CI/部署流程变更。
- **停止条件**：真实仓库基线 diff 出现非预期差异即暂停核对，不静默接受。
- **验收条件**：
  1. `tools/harness/src/` 源码无 `yuwen`/`语林`/`闯关`/`app-react` 等业务专属字样（守门测试固化）；
  2. 真实仓库（yuwen 根）六命令输出与基线 diff 为空（prompt 类命令仅时间戳行差异）；
  3. 中性目录（无配置、非 git）可运行，缺省行为不含 yuwen 字样；
  4. `cd tools/harness && npm test` 全绿、`npm run typecheck` 用**本地** devDependencies 通过（不触 app-react）；
  5. 新增配置键 `repoDirs`（证据目录启发式）有配置校验与回归测试。

## 领取与交付（执行者）

- **实际模型/应用**：GLM-5.3 Flash / ZCode；**时间**：2026-12-03；**HEAD**：`64550ad`（harness v0.2.0 基线）；**工作区初态**：含并行工作流未提交文件（tools/harness 内 HARNESS-011 五件未提交改动 = README/adapters/config/hardening.test/provider.test——本轮在之上叠加，adapters.ts 与 hardening/provider 两测试本轮零触碰）。
- **拆批实录**：批0 基线采集 → 批1 身份中立化 → 批2 repoDirs 配置化 → 批3 渲染层去路径/模型名 → 批4 工具链自持 → 批5 根配置+README+守门 → 批6 全量验证；每批测试全绿后进下一批。

### 变更文件（本轮新增改动）

| 文件 | 改动 |
|---|---|
| `tools/harness/package.json` | name `yuwen-hybrid-harness`→**`ai-harness`**；version 0.2.0→0.3.0；description 去任务编号；新增 devDependencies `typescript@^5.9.3` + `@types/node@^22.10.2`（版本对齐使用方工程，typecheck 行为零漂移；**运行时零依赖不变**） |
| `tools/harness/src/config.ts` | `DEFAULT_CONFIG.project`('yuwen-game') **删除**——`defaultProjectOf(root)` 缺省取项目根目录名（目录即身份）；注释「语林现状」→「通用缺省布局」；新增 `DEFAULT_REPO_DIRS`（通用顶层目录集，零业务目录）+ `repoDirs` 校验（单段目录名，多段/含空白/含路径分隔符 → `CONFIG_INVALID`，防静默失效面） |
| `tools/harness/src/types.ts` | `HarnessConfig` 增可选 `repoDirs?: string[]`（项目专属证据目录追加项，并集语义） |
| `tools/harness/src/taskdoc.ts` | 硬编码 `KNOWN_ROOT_DIRS`（含 app-react/supabase）**删除**——通用集改从 config 导入；`extractEvidence` 增可选 `repoDirs` 参（ReadonlySet） |
| `tools/harness/src/prompt.ts` | 审查证据提取传 `cfg.repoDirs`（缺省仅通用集） |
| `tools/harness/src/render.ts` | `next` 提示 `node tools/harness/harness.ts prompt <ID>` → **`harness prompt <ID>`**（bin 形态，与 dispatch promptCommand 同款，去仓库物理路径）；「建议独立审查（Qwen4-Max / OpenCode）」→ 从 `cfg.modelRouting.reviewer` 派生 |
| `tools/harness/src/cli.ts` | VERSION 0.2.0→0.3.0；帮助文案「缺省用内置语林布局」→「内置通用布局」；用法行去 `node tools/harness/harness.ts` 物理路径（bin 形态 + 源码形态双写） |
| `tools/harness/tsconfig.json` | typeRoots `../../app-react/node_modules/@types` → 本地 `./node_modules/@types`（**去业务工程依赖**） |
| `tools/harness/.gitignore`（根 `.gitignore`） | 增 `tools/harness/node_modules/`（devDeps 本地安装产物不入库；package-lock.json 入库） |
| `harness.config.json`（仓库根 = 项目配置） | 增 `"repoDirs": ["app-react", "supabase"]`（业务专属目录收进项目配置，与通用缺省集并集后**逐项还原**升级前行为）；$comment 更新解耦口径 |
| `tools/harness/tests/decouple.test.mjs`（新） | **解耦守门**：扫描 `src/*.ts` + `harness.ts`，业务专属字样（yuwen/语林/闯关/app-react/supabase/tinychild）命中即失败——防解耦回退 |
| `tools/harness/tests/config.test.mjs` | +5 用例：project 缺省=根目录名（显式配置优先）/defaultProjectOf 边界/--root 无配置 project 同口径/repoDirs 合法并入/repoDirs 非法拒绝 |
| `tools/harness/tests/prompt.test.mjs` | +1 用例：extractEvidence repoDirs 追加语义（不传=通用集过滤缺失项、传=缺失项保留、链接层全收不受影响） |
| `tools/harness/tests/cli.test.mjs` | next 提示指引断言同步 bin 形态 + 负断言（输出不含 `tools/harness/harness.ts`） |
| `tools/harness/README.md` | 改版：独立工程拆分目标节（决策/解耦清单/拆分机械步骤）、配置节增 project 缺省与 repoDirs 文档、测试节改本地 typecheck 与 163 用例、语林示例改「使用方示范」框架 |

**非变更范围**：`src/adapters.ts`、`src/queue.ts`、`src/model.ts`、`src/dispatch.ts`（零触碰；adapters.ts 的 M 态为 HARNESS-011 既有未提交改动）；`hardening.test.mjs`/`provider.test.mjs`（同前）；适配器 notes 中 HARNESS-001~011 考证出处（harness 自身任务沿革，随拆分带走，非业务耦合——经复核无业务专属字样，守门测试放行）；任何业务代码、CI、部署流程；**不提交/不推送/不部署**。

### 兼容性验证实录（批0 基线 → 批6 对照）

基线于任何改动前采集（`/tmp/harness012/baseline/`），验收后重跑同命令（`/tmp/harness012/after/`）逐文件 diff：

| 命令（真实仓库根） | 结果 |
|---|---|
| `status` | **逐字节一致** |
| `providers` | **逐字节一致** |
| `task FLOW-016`（成功路径）/`task FLOW-012`（文档缺失错误路径） | **逐字节一致** |
| `prompt FLOW-012`（TASKDOC_MISSING）/`dispatch FLOW-012`（同） | **逐字节一致** |
| `review FLOW-001`（含证据索引，走 repoDirs 链路） | 仅「只读生成于 <时间戳>」行差异 |
| `next` | 仅提示指引行差异：`node tools/harness/harness.ts prompt FLOW-012` → `harness prompt FLOW-012`（批3 有意变更，即解耦点本身） |
| mini/locked 夹具六命令 | 全部仅时间戳/提示指引行差异，无其他差异 |
| 中性目录（`/tmp` 非 git 无配置） | 正常运行：项目名=目录名（零配置 zero-config 可用）；错误信息与输出零 yuwen 字样 |
| 使用方仓库子目录（`tools/`、`app-react/`） | cwd 逐级向上发现根配置正常，输出与根目录运行一致 |

### 测试与检查原始结果

```
cd tools/harness && npm test
# ℹ tests 163  ℹ pass 163  ℹ fail 0（基线 145 → 163：+config 5 / +prompt 1 / +decouple 12）

cd tools/harness && npm run typecheck   # ./node_modules/.bin/tsc -p tsconfig.json（本地 devDeps）
# exit 0（TYPECHECK_OK；tsconfig 已不引用 app-react——唯一性核验：rg "app-react" tsconfig.json = 0 条）

node --test tests/decouple.test.mjs      # 12/12（src 10 文件 + harness.ts × 6 类黑名单）
```

### 证据路径

- 基线/对照输出：`/tmp/harness012/baseline/`、`/tmp/harness012/after/`（16 文件，diff 实录见上表；临时目录，验收后可清）
- 解耦决策与契约：本文件 + `tools/harness/README.md`「独立工程拆分目标」节
- 守门测试：`tools/harness/tests/decouple.test.mjs`

### 回滚建议 / 剩余风险 / 状态

- **回滚**：本轮全部改动位于工作树未提交 diff（候选=工作树未提交状态，无 SHA），`git checkout -- tools/harness/ harness.config.json .gitignore && rm tools/harness/package-lock.json tools/harness/tests/decouple.test.mjs docs/workflow/tasks/HARNESS-012.md` 即回到 v0.2.0 基线（注意：该命令会连同 HARNESS-011 未提交改动一并回退，若需保留 HARNESS-011 请按文件粒度回退本轮新增 hunk）。
- **剩余风险**（已知、可接受）：① `next` 提示行变更会让依赖旧行文本的脚本/文档少一处精确匹配（README 示例已同步）；② `project` 缺省变化只影响无配置场景（真实仓库经根配置固定为 yuwen-game，不受影响）；③ 适配器 notes 仍引 HARNESS-001~011 出处——属 harness 自身任务沿革文档，拆分时随迁，不构成业务耦合。
- **状态**：review（未登记 TASK_QUEUE——沿 HARNESS-005/007/010/011 口径，登记与审批归用户/GPT）。
- **下一责任角色**：GPT/用户验收本解耦批；验收通过后执行独立工程拆分（机械步骤清单见 README「独立工程拆分目标」节），届时另开任务登记队列。
