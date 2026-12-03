# HARNESS-008 · F1 修复批：opencode-glm 默认 modelRef 订正（GLM Flash / ZCode）

- **状态**：review（未登记 TASK_QUEUE——登记与授权由用户/GPT 决定，不代行）
- **优先级**：高（HARNESS-007 F1 必要修复；阻塞 opencode-glm 通道启用与首次真实调用准入）
- **责任角色**：GLM Flash / ZCode（沿 HARNESS-007 §九.4 指定的修复批执行者）
- **依赖**：HARNESS-006（M4 实现，被修对象）、HARNESS-007（独立审查，F1 出处）
- **仓库/基线**：`feat/v2-polish` @ `12c0152`，工作树 351 个未提交文件（与 HARNESS-006/007 基线一致，本任务零触碰）。
- **纪律声明**：**零真实模型调用**（opencode-glm 通道仍 `auth:'unconfirmed'`，dispatch 在计划生成前即拒；本轮仅跑测试/typecheck/CLI dry-run）；**零凭据读取**（`opencode models` 为本机模型注册表元数据枚举，与 HARNESS-005/007 同口径）；**零触碰语林业务（js/、app-react/src/、css/、根 tests/）与 dist**；**零触碰 harness.config.json**（根配置未覆盖 providers，内置默认即生效值，无需改动）。写入范围 = `tools/harness/src/config.ts`（1 行）+ `tools/harness/tests/provider.test.mjs`（3 处锚）+ 本报告。

---

## 一、任务定义（用户指令口径）

> 执行 HARNESS-008。

HARNESS-008 此前无任务文档；按 HARNESS-007 §九.4 指定的下一步即 **F1 修复批（GLM Flash/ZCode，≤4 改动点）**领取本编号并建文档。范围 = F1 一项，**不含** F2（渲染注入加固，审查定级「真实执行开放前完成」，属后续独立批）、不含 §七清单其余准入步骤（订阅授权确认、只读权限姿态验证、执行白名单扩白——均归用户/GPT）。

**修复内容（HARNESS-007 §六 F1 原文要求）**：`tools/harness/src/config.ts:47` `DEFAULT_PROVIDERS['opencode-glm'].modelRef` 的 provider id `zhipu-coding-plan` 在本机 opencode 注册表零命中，改为经 `opencode models` 核实的 id，同步三处测试锚。

## 二、侧别裁定记录（审查要求「由用户按实际订阅裁定」）

本机 opencode v2.3.0 模型注册表实测（2026-11-23，`opencode models` 元数据枚举）：`zhipuai-coding-plan/glm-5.3`（中国 BigModel 侧）与 `zai-coding-plan/glm-5.3`（Z.AI 国际侧）**双槽位在场**，`zhipu-coding-plan` 零命中。

- 已向用户提问确认侧别，**用户未作答**（非否决）；按 HARNESS-007 建议取**中国侧 `zhipuai-coding-plan/glm-5.3`** 落默认值，依据：本机 ZCode 运行账号即 `bigmodel-individual-coding-plan`（BigModel 中国个人编码计划，同一生态）。
- **若实际订阅为 Z.AI 国际侧**：无需改代码——在仓库根 `harness.config.json` 覆盖 `providers['opencode-glm'].modelRef: 'zai-coding-plan/glm-5.3'` 即可（M4 逐键覆盖机制，HARNESS-006）；届时三处测试锚（锁的是内置默认值）须同步复验。
- 侧别与 `auth` 授权确认互不捆绑：本批**不改** `auth`（仍 `unconfirmed`），通道仍不可调度。

## 三、改动清单（3 处，≤4 改动点纪律）

| 文件 | 改动 | 说明 |
| --- | --- | --- |
| `tools/harness/src/config.ts:47` | `modelRef: 'zhipu-coding-plan/glm-5.3'` → `'zhipuai-coding-plan/glm-5.3'` | 唯一事实源；测试锚与计划生成均单源于此 |
| `tools/harness/tests/provider.test.mjs:105/219/337` | 三处精确字符串断言同步 | HARNESS-007 §六 F1 指出的「测试绿但契约错」——锚改为锁核实后的 id |
| `docs/workflow/tasks/HARNESS-008.md` | 本报告 | 逐文件增量落盘 |

非变更范围：`src/adapters.ts`/`dispatch.ts`/`render.ts`/`model.ts`/`cli.ts`/`types.ts`（零改动——modelRef 由 config 单源透传，无第二处硬编码）、`README.md`（grep 证实未出现 `zhipu-coding-plan` 字面量，无需同步）、`harness.config.json`、TASK_QUEUE.md、业务代码、dist。

## 四、验收与验证（实测 2026-11-23，全部通过）

- [x] `cd tools/harness && node --test tests/*.test.mjs`：**tests 103 / pass 103 / fail 0**（Node v26.10.0，2.2s；账目与 HARNESS-006/007 一致，仅锚字符串更新）
- [x] `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json`：零输出零错误
- [x] 真实仓库 CLI 实跑：`providers` opencode-glm 三态展示不变（授权 ⚠️待确认 / 调度 ⛔不可用）；`dispatch FLOW-003 --channel opencode-glm` 仍 `PROVIDER_AUTH_UNCONFIRMED` exit 1（授权闸在计划生成前，行为不变）；`dispatch FLOW-003 --channel mock --run` 模拟执行正常 exit 0。环境观察：本环境 `ZHIPU_API_KEY` ⚠未设置（HARNESS-007 环境为 ✓在场——在场性检查动态如实，仅在场性展示、值恒不读取）
- [x] `git status --porcelain` 351→351：`tools/` 与 `docs/workflow/` 整目录未入库（`git check-ignore` 证实非 ignore），本批 3 文件全部落在未跟踪目录内，被跟踪文件零扰动，HEAD 恒 `12c0152`
- [x] grep 断言：`rg -c "zhipu-coding-plan" tools/harness/` = **0**（旧 id 全仓清零，源码注释亦不含该字面量）；`zhipuai-coding-plan/glm-5.3` 恰 4 处（config 1 + 锚 3）

## 五、领取与交付

- 实际模型/应用：GLM-5.3-Flash / ZCode（账号 `bigmodel-individual-coding-plan`）
- 时间：2026-11-23；HEAD：`12c0152`（零提交）；工作区初态/终态：351 个 porcelain 行（并行工作流资产零触碰；本批文件均在未跟踪目录内）
- 变更文件：`tools/harness/src/config.ts`（1 行默认值 + 2 行注释）、`tools/harness/tests/provider.test.mjs`（3 处锚字符串）、本报告（新建）
- 回滚建议： revert config.ts 一行 + 三处锚即可（无数据/无云端/无业务面）；剩余风险仅「订阅侧别若为 Z.AI 国际侧」→ `harness.config.json` 覆盖 modelRef 即可，无需改代码（见 §二）
- 下一责任角色：用户/GPT（侧别终裁、opencode-glm auth 授权确认、F2 加固批次与 §七清单其余准入步骤）

## 六、对用户回传要点

1. F1 已修：默认 modelRef → `zhipuai-coding-plan/glm-5.3`（经 `opencode models` 核实在场；`zhipu-coding-plan` 全仓清零）。
2. 侧别取中国侧（ZCode 同生态证据）；若订阅实为 Z.AI 国际侧，`harness.config.json` 一键覆盖即可，无需改代码。
3. 测试/typecheck/CLI 复验结果（见 §四）；auth 仍 unconfirmed，通道仍不可调度——授权确认、F2 加固、白名单扩白仍按 HARNESS-007 §七清单挂账归用户/GPT。
