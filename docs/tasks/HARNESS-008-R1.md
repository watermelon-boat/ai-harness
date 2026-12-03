# HARNESS-008-R1 · F2 通道/参数/展示校验加固 + F3 任务授权边界（GLM Flash / ZCode）

- **状态**：accepted（§十八 GPT 本地复核通过，§十七两项 P2 均已关闭）。`-R1` 任务编号以本卡记录
- **优先级**：高（HARNESS-007 遗留加固项中用户本轮点名的两项；真实执行开放前的硬边界收口）
- **责任角色**：GLM-5.3-Flash / ZCode（HARNESS-007 §九.4 指定的修复批执行者同一链路）
- **依赖**：HARNESS-006（M4 实现，被加固对象）、HARNESS-007（独立审查，F2/F3 出处）、HARNESS-008（F1 修复批——**已通过 GPT 验收，本轮零重复改动**）
- **仓库/基线**：`feat/v2-polish` @ `12c0152`，工作树 351 个 porcelain 行（并行工作流资产，本任务零触碰）。
- **纪律声明**：**零真实模型调用**（全部验证为本地纯逻辑测试 + 真实仓库只读 CLI dry-run + 临时目录夹具；opencode-glm 通道仍 `auth:'unconfirmed'`，mock 仍是唯一可执行适配器）；**零凭据读取**（env 仅在场性展示，全程未读任何变量值）；**零触碰语林业务（js/、app-react/src/、css/、根 tests/）与 dist**；**零全局配置改动**（根 `harness.config.json` 未动）；**零提交/零推送/零部署**。写入范围 = `tools/harness/` 3 文件 + 本报告。

---

## 一、任务定义（用户指令口径）

> 执行 HARNESS-008-R1。F1 已通过 GPT 验收，不重复修改。本轮仅两项：
> 1. **F2**：加强通道配置、命令参数和展示校验。非法配置安全拒绝，保持结构化参数，不新增自动审批或真实执行能力。
> 2. **F3**：加强任务授权边界。配置变更不得使待授权任务自动获得执行权限，授权状态必须由用户明确决定。
>
> 补充针对性回归测试，保留原 103 项测试。Mock 仍是唯一可执行适配器。

对应 HARNESS-007 缺陷清单：F2 = §六 F2（C1/D1 实证渲染命令行可被注入 `--auto` 等旗标），F3 = §六 F3（E1 实证 statuses 配置可把 `proposed` 移入 executable 使待授权任务获得调度资格）。审查原建议 F3「文档化+告警」——本轮按 R1 指令**收紧为加载期硬闸**（fail-closed）。

## 二、改动清单（3 个源文件 + 测试 + 文档）

| 文件 | 改动 | 说明 |
| --- | --- | --- |
| `tools/harness/src/config.ts` | **F2**：`validateProviderEntry` api 分支新增 `assertSafeToken`（command/modelRef 单词元白名单）+ `envKeys` 收紧为环境变量名正则；**F3**：`validateStatuses` 尾部新增「待授权锚点」守卫 | 加载期 fail-closed，全部 `CONFIG_INVALID` 拒绝加载 |
| `tools/harness/src/render.ts` | **F2**：新增导出 `renderArgv(argv)`（逐元素 quoting，安全词元原样），`renderDispatch` 命令计划行改用它；**F3**：`renderProviders` 护栏区新增「任务授权锚点」说明行 | 展示层不信任任何元素；**plan.argv 结构化数组零改动**（红线 12 同款「契约不动，展示加固」） |
| `tools/harness/tests/hardening.test.mjs` | 新建 18 用例（F2 ×10 + F3 ×8） | 原 6 测试文件 103 用例**零改动零删除**，全量 121/121 |
| `tools/harness/README.md` | 硬护栏区新增「配置硬化（F2/F3）」两段；配置章节新增待授权锚点条目；测试账目 103→121、6 组→7 组 | 契约文档与代码同步 |
| `docs/workflow/tasks/HARNESS-008-R1.md` | 本报告 | 逐文件增量落盘 |

非变更范围：`src/adapters.ts`/`dispatch.ts`/`model.ts`/`cli.ts`/`prompt.ts`/`queue.ts`/`taskdoc.ts`/`types.ts`（零改动——`EXECUTABLE_ADAPTERS=['mock']` 硬闸、授权闸门链、适配器结构化 argv 全部原样）；`harness.config.json`、TASK_QUEUE.md、业务代码、dist、CI。

## 三、设计要点

### F2 · 通道配置/命令参数/展示校验

1. **单词元白名单（config 加载期）**：`SAFE_TOKEN_RE = /^[\w@%+=:,./-]+$/`（POSIX shlex 安全字符集：禁一切空白、禁 `|&;<>()$`\\"*?[]{}#~` 等元字符）+ **显式前导「-」排除**。首版只写白名单，测试即抓到 `modelRef:'--format'` 漏网——集内字符全合法 ≠ 整词元合法，前导「-」会让词元在渲染命令行冒充旗标吃掉 `--model` 的值位，已补独立检查（测试先行的实录）。envKeys 收紧为 `^[A-Za-z_][A-Za-z0-9_]*$`（只放变量名，杜绝 `KEY=VALUE` 带值形态）。
2. **展示 quoting（render 层）**：`renderArgv` 与 config 共用同一安全集合判定；集合外元素单引号包裹 + 内嵌单引号 `'\''` 转义。效果：`<PROMPT_FILE>` 占位符渲染为 `'<PROMPT_FILE>'`（复制回 shell 不再可能被读作重定向）；假想的注入词元（如含空格的 `--auto extra`）显形为带引号整体而非裸旗标。**argv 始终保持结构化数组**，适配器与 dispatch 契约零变化。
3. **能力面零扩大（对齐「不新增自动审批或真实执行能力」）**：无新增任何旗标/命令；`EXECUTABLE_ADAPTERS` 恒 `['mock']`；OpenCodeGLMAdapter 仍无 `execute`（测试新增 `a.execute === undefined` 锚）；计划仍不含 `--auto`。

### F3 · 任务授权边界

1. **待授权锚点（config 加载期硬闸）**：默认 `statuses.pendingAuth` 成员（`proposed`）是协议级授权语义——仍登记在 `statuses.known` 时必须保留在 pendingAuth；移入 executable/reviewable 或清空 pendingAuth 即 `CONFIG_INVALID`，status/next/providers/dispatch **全命令停机**（错误消息明示「任务授权只能由用户在 TASK_QUEUE.md 明确作出」）。
2. **正路不受影响（授权仍由用户明确决定）**：①收紧方向扩展合法——pendingAuth 可新增状态（如 `draft`），新成员任务照旧 `TASK_NOT_AUTHORIZED`（`--force`/`--channel` 均不可越过）；②整体换状态词汇表合法（适配其他仓库的 M3 既定设计）——但旧字面量行退出 known 后归「未知状态」，照旧 `TASK_STATUS_UNKNOWN` fail-closed，绝不自动可执行；③真正的授权动作 = 用户人工流转队列 `proposed→ready`，该路径测试锚实证照常可调度。R1 语义落地：**配置只能收紧或换词汇，不能把「待授权」重新定义成「可执行」**。
3. **provider auth 边界澄清（不在本批改动面）**：`auth: unconfirmed→confirmed` 的 config 翻转仍按 HARNESS-007 §七.2 设计归用户/GPT 显式作出，且仅解锁计划生成、不解锁执行（`--run` 硬闸与适配器 `execute` 缺席双保险不变）——属「用户明确决定授权」的既定正路，未触碰。

## 四、回归测试（新增 18 用例，原 103 保留）

`tests/hardening.test.mjs`（自包含临时夹具，零仓库写入）：

- **F2 config（6）**：command 夹带 `--auto` / modelRef 尾注 `--auto`（**C1 回放**）/ modelRef 八类 shell 元字符逐类拒绝（**D1 族**：`;` `$()` 引号 `|` `&` 反引号 `>` 换行）/ 前导「-」（`-rf`、`--format`）/ envKeys 五种坏名 + 合法名通过 / 合法路径式词元（`/usr/local/bin/harness-mock`）通过且 argv 保持结构化。
- **F2 展示（3）**：`renderArgv` 决策表（安全原样/占位符带引号/单引号转义/含空格词元显形/空串）；CLI `dispatch` 渲染文本 `'<PROMPT_FILE>'` 带引号且裸占位符零命中；mock 计划渲染回归（安全词元不加引号，既有展示不变）。
- **F2 能力锚（1）**：`EXECUTABLE_ADAPTERS` 恒 `['mock']`、OpenCode 计划无 `--auto`、真实适配器 `execute === undefined`、mock 仍是唯一 execute 实现。
- **F3（8）**：E1 精确回放（proposed→executable）/ pendingAuth 清空 / proposed 收编 reviewable——三路全 `CONFIG_INVALID`；合法扩展（+draft）放行且 draft 任务双参数不可越过 `TASK_NOT_AUTHORIZED`；整体换词汇表放行且旧 proposed 行 `TASK_STATUS_UNKNOWN`（同夹具内 ready 行 mock `--run` 照常）；CLI 四命令 fail-closed 停机；授权正路（队列 proposed→ready）不受影响；providers 护栏新增锚点说明行展示锚。

## 五、验收与验证（实测 2026-11-23，全部通过）

- [x] 基线（改动前）：103/103 全绿（Node v26.10.0，HEAD `12c0152`）
- [x] `cd tools/harness && node --test tests/*.test.mjs`：**tests 121 / pass 121 / fail 0**（2.3s；账目 cli 23 + config 9 + model 11 + prompt 15 + queue 14 + provider 31 + hardening 18 = 121）
- [x] `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json`：零输出零错误（复用既有 tsc，零新装）
- [x] 真实仓库只读 CLI 实跑：`providers` 护栏区新增「任务授权锚点（F3）」行；`dispatch FLOW-004`（proposed）仍 `TASK_NOT_AUTHORIZED`；`dispatch FLOW-003 --channel opencode-glm` 仍 `PROVIDER_AUTH_UNCONFIRMED`；`dispatch FLOW-003 --channel mock --run` 模拟执行正常，命令计划渲染 `harness-mock dispatch FLOW-003`（安全词元原样）
- [x] 对抗回放（临时目录，跑后清理）：HARNESS-007 曾放行的 C1（modelRef 尾注 `--auto`）、D1（command 夹带 `--auto`）、E1（proposed 移入 executable）+ 补充探针（envKeys `KEY=VALUE` 带值形态）**四路全部改为加载期 `CONFIG_INVALID` 拒绝**，错误消息含「HARNESS-008-R1 F2/F3」溯源
- [x] git 卫生：HEAD 恒 `12c0152`；`git status --porcelain` 351→351（`tools/`、`docs/workflow/` 整目录未跟踪且非 ignore，本批文件全部落在未跟踪目录内，被跟踪文件零扰动）
- [x] 行数前后对比：`config.ts` 375→415、`render.ts` 260→274、`hardening.test.mjs` 新建 350、`README.md` 158→163——增量与改动清单逐条对得上，无静默截断

## 六、范围纪律回执

- F1 零触碰（已验收项）；F4（非适用命令静默忽略的一致性）、F5（promptCommand 缺 `--force`）为 HARNESS-007 LOW 级观察，**不在本轮授权范围**，维持挂账。
- 首次真实调用准入清单（HARNESS-007 §七）未动：订阅授权确认、只读权限姿态验证、执行白名单扩白（须独立任务审批）均归用户/GPT；真实模型调用保持关闭，**Mock 仍是唯一可执行适配器**。
- 唯一仓库写入：`tools/harness/` 3 文件 + 本报告；零提交、零推送、零部署。

## 七、回滚建议

单 revert 即可：`config.ts` 删 `SAFE_TOKEN_RE`/`ENV_KEY_RE`/`assertSafeToken` 与两处校验接线 + `validateStatuses` 尾部锚点守卫；`render.ts` 删 `renderArgv` 并还原命令计划行 `join(' ')` 与护栏行；删 `tests/hardening.test.mjs`。无数据面、无云端、无业务面影响。

## 八、对用户回传要点

1. F2/F3 已按 R1 口径落地为**加载期硬闸**（比 HARNESS-007 建议的文档化+告警更收紧）：注入配置（C1/D1 回放）与「proposed 移出待授权组」（E1 回放）现在全命令 `CONFIG_INVALID` 停机，非法配置安全拒绝、永不静默放行。
2. 参数保持结构化：argv 数组契约零变化，仅展示层逐元素 quoting（`<PROMPT_FILE>` 渲染为带引号形态，复制回 shell 语义不变）。
3. 能力面零扩大：无新增旗标/命令，`--run` 白名单恒 mock，真实适配器仍无 execute，真实模型调用保持关闭。
4. 授权语义收口：配置只能收紧待授权组或整体换词汇表，不能把待授权状态重定义为可执行；任务授权唯一正路仍是用户在 TASK_QUEUE.md 人工流转（测试双向锚定）。
5. 测试 103→121（新增 18，原 103 逐条保留全绿）+ tsc 零错误 + CLI 实跑/对抗回放/git 卫生全过（§五）。
6. 待授权事项不变：opencode-glm 订阅侧别与 auth 确认、只读权限姿态验证、执行白名单扩白独立任务（HARNESS-007 §七清单）；F4/F5 低危观察仍挂账。

## 九、GPT 本地复核（2026-11-23）

结论为 `changes_requested`。复核对象为 `feat/v2-polish` @ `12c0152` 的未提交候选。复核记录保存在本任务卡，当前队列的 `idPattern` 无法识别带 `-R1` 后缀的任务编号。

### F3 · 自定义待授权状态仍可仅靠配置获得调度资格（阻塞验收）

`tools/harness/src/config.ts:184` 仅保护默认 `pendingAuth` 的成员 `proposed`。临时夹具用 `draft` 表示同一条任务的待授权状态。首次调度返回 `TASK_NOT_AUTHORIZED`（退出码 1）。只修改夹具的状态配置，将 `draft` 移入 `executable` 后，同一任务通过了 Mock 调度与模拟执行（退出码 0），队列和任务卡仍写着 `draft`。现有测试只验证配置新增 `draft` 时会被拦截，缺少下一次配置修改的回归。

修复验收应覆盖同一份队列的两次配置加载，要求配置编辑后仍只能通过用户明确修改队列获得授权。可调度资格需要独立于可编辑的状态分组。

### F2 · 命令首词仍存在 shell 语法歧义

`tools/harness/src/config.ts:212` 与 `tools/harness/src/render.ts:193` 接受并原样展示 `EXAMPLE=value` 和 `if`。在 POSIX shell 的命令首位，前者被解析为变量赋值，后者被解析为保留字。复核只读取配置和渲染文本。应按命令首位的语法校验或引用首词，并为赋值形态与保留字补回归。

### 本地验证

- Node `v26.10.0` 复跑 `node --test tests/*.test.mjs`，121/121 通过。首次运行命中了 Node `v18.18.2`，因不支持直接加载 `.ts` 失败。
- `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json` 通过。真实队列中的 `FLOW-004` 仍返回 `TASK_NOT_AUTHORIZED`，`opencode-glm` 仍返回 `PROVIDER_AUTH_UNCONFIRMED`，Mock 模拟正常。
- 后续修订由原执行者 GLM Flash / ZCode 接续。真实通道保持关闭，固定产品工作包进度为 6/10。

## 十、复核修订（R1-R2 · GLM Flash / ZCode，2026-11-23）

针对 §九 两项 changes_requested 的修订。基线 `12c0152` 不变；零真实模型调用、零凭据读取、零业务面（js/、app-react/src/、css/、根 tests/）、零提交/推送/部署不变。

### 改动清单（4 文件 + 本节）

| 文件 | 改动 |
| --- | --- |
| `tools/harness/src/config.ts` | **F3**：`validateStatuses` 尾部新增**可调度入口锚点**——`statuses.executable`/`statuses.reviewable`（仅有的两个调度入口分组）成员必须 ∈ 协议级字面量（`DEFAULT_CONFIG.statuses.executable`/`.reviewable`），配置只能收紧不能扩充，违例 `CONFIG_INVALID` 全命令停机；**F2**：新增 `isCommandWordAmbiguous`（导出，单源）+ `assertSafeCommandWord`——`command`（argv 首位）拒绝 shell 保留字（`if/then/else/elif/fi/do/done/case/esac/while/until/for/function/select/time/coproc`，大小写敏感）与 `NAME=` 赋值形态 |
| `tools/harness/src/render.ts` | **F2**：`renderArgv` 首位歧义词恒加引号（引号使 shell 按字面命令名查找而非语法解析——展示语义不变、歧义显形）；config 加载期已拒绝，此为展示层独立防线；`renderProviders` 任务授权锚点行扩为「待授权+可调度入口双锚定」口径 |
| `tools/harness/tests/hardening.test.mjs` | 新增 5 用例（F3 ×2 + F2 ×3，见下）；原 18 用例零改动 |
| `tools/harness/tests/config.test.mjs` | **契约改写 1 用例**：「合法新增状态：known+executable 同时登记可通过」钉住的正是复核判定为阻塞的行为（配置可把自定义字面量直接加进 executable）——改写为「known+非调度分组（pendingAuth）可通过；executable 扩充自定义字面量 → CONFIG_INVALID」，并在用例头注明改写缘由。其余 8 用例零改动 |
| `tools/harness/README.md` | 配置硬化两段（F2 首位校验/F3 入口锚点）、配置章节新增可调度入口锚点条目、七命令表 review 行口径、测试账目 121→126 |

### 设计要点

1. **F3 修法 = 可调度资格锚定协议级字面量（「独立于可编辑的状态分组」的落地）**。调度入口穷举：`dispatch`（exec←executable / review←reviewable）、`prompt`（须 executable）、`review` 提示词（须 reviewable）——三个入口全部由这两个分组推导，是复核旁路的根因。把两组成员锚定后，任意自定义状态（draft 等）的可达分类只剩 pendingAuth/inProgress/blocked/done/unknown：pendingAuth→`TASK_NOT_AUTHORIZED`、unknown→`TASK_STATUS_UNKNOWN`、其余→不可调度拒绝，**没有任何配置编辑能让它进入调度面**；`done` 分组未锚定是有意的（只影响依赖排序与「已验收」拒绝，不构成任何调度入口，保留换词汇表灵活性）。复核验收场景（同一队列两次配置加载）实测：第 1 次加载 draft=待授权 → `TASK_NOT_AUTHORIZED`；仅改配置 draft→executable → 第 2 次加载 `CONFIG_INVALID`（消息含 `statuses.executable`/「协议级字面量」/「HARNESS-008-R1 F3 复核批」），Mock 模拟执行零发生。
2. **F2 修法 = 首位语法校验（config）+ 首词引用（render）双防线**，即复核建议「校验或引用」两取其一的全取。`EXAMPLE=value`/`if` 均为「字符集内合法、首位语义非法」：前者首位被 shell 解析为变量赋值、后者被解析为保留字，照单执行时语义被改写。仅约束 `command`（argv[0]）；`modelRef` 走 `--model` 值位、参数位是字面字符串，不做首位检查（测试锚同形放行）。保留字大小写敏感（大写 `IF` 是合法命令名，测试锚）。`renderArgv` 对首位歧义词加引号——引号使 shell 按字面命令名查找，复制回 shell 不改变语义。
3. **能力面零扩大**：无新增旗标/命令，`EXECUTABLE_ADAPTERS` 恒 `['mock']`，真实适配器仍无 `execute`，Mock 仍是唯一可执行适配器；合法正路不受影响（默认配置、pendingAuth 收紧扩展、整体换词汇表+可调度入口语义词固定、队列人工流转 proposed→ready）。

### 新增回归（hardening.test.mjs +5；总计 121→126）

- **F3 复核（2）**：同一队列两次配置加载（复核验收场景精确回放：第 1 次 TASK_NOT_AUTHORIZED + 同词汇表 ready 正路 mock 照常 + 第 2 次仅改配置 `CONFIG_INVALID` + CLI 停机 + `模拟执行结果` 零命中）；draft 移入 reviewable 同样被拒（审查入口是第二个调度入口，`--run` 同样可达）。
- **F2 复核（3）**：命令首位 `NAME=` 赋值形态三例拒绝 + modelRef 同形放行（参数位字面量锚）；保留字五例拒绝 + 大写 `IF` 放行（大小写敏感锚）；`renderArgv` 首位歧义词加引号 + 非首位同形词原样（无首位语义锚）。

### 验证（实测 2026-11-23，全部通过）

- [x] 基线（改动前）复核复跑：121/121 全绿（Node v26.10.0）
- [x] 改动后全量：`cd tools/harness && node --test tests/*.test.mjs` → **tests 126 / pass 126 / fail 0**（2.6s）
- [x] `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json`：零输出零错误
- [x] 对抗回放（临时目录夹具，跑后清理）：§九 F3 场景两次配置加载——draft 移入 executable 被加载期拒绝，exit 1，模拟执行零发生；§九 F2 场景——`EXAMPLE=value`/`if` 加载期 `CONFIG_INVALID`（消息含「歧义词」）
- [x] 真实仓库只读 CLI 实跑：`providers` 锚点行更新为双锚定口径；`dispatch FLOW-004`（proposed）仍 `TASK_NOT_AUTHORIZED`；`dispatch FLOW-003 --channel mock --run` 模拟正常，命令计划渲染 `harness-mock dispatch FLOW-003`（安全词元原样不加引号）
- [x] git 卫生：HEAD 恒 `12c0152`；`git status --porcelain` 351→351 行（`tools/`、`docs/workflow/` 零跟踪文件，本批写入全部落在未跟踪目录，被跟踪文件零扰动）
- [x] 行数前后对比：`config.ts` 415→470、`render.ts` 274→280、`hardening.test.mjs` 350→468、`config.test.mjs` 111→122、`README.md` 163→166——增量与改动清单逐条对得上，无静默截断

### 遗留与边界

- §六 原挂账不变：F4（非适用命令静默忽略的一致性）、F5（promptCommand 缺 `--force`）LOW 级观察；真实通道准入清单（HARNESS-007 §七）未动。
- 队列 `idPattern`（`^[A-Z][A-Z0-9]*-[0-9]{3,}$`）无法识别 `-R1` 后缀——§九已记录，**不在本轮授权范围**，维持现状（本任务卡仍以文件形式承载复核状态）。
- 换词汇表能力语义收窄（可调度入口语义词固定、其余分组可换名）属复核裁定「可调度资格独立于可编辑分组」的直接结果，README 已同步；如需支持其他仓库异名可调度词，须另立任务显式设计映射机制。

## 十一、GPT 本地复审（2026-11-23）

结论为 `changes_requested`。复审对象为 `feat/v2-polish` @ `12c0152` 的工作树候选。Harness 文件仍未跟踪，`12c0152` 仅为基线。原复核的 `draft`、`if`、`EXAMPLE=value` 案例已通过，以下两项边界仍需修订。

### F3 · 协议可调度状态仍可被配置标为待授权（P1）

`tools/harness/src/config.ts:199` 限制了 `executable` 和 `reviewable` 的成员，但允许把协议可调度字面量从对应分组移出并放进 `pendingAuth`。同一临时队列和任务卡均写 `ready`。第一次加载时，配置以 `executable: ['changes_requested']` 和 `pendingAuth: ['proposed', 'ready']` 将任务判为待授权，Mock 调度返回 `TASK_NOT_AUTHORIZED`（退出码 1）。第二次仅移除状态覆盖，恢复默认分组，同一任务通过 Mock 调度并产生模拟执行结果（退出码 0）。前后核对队列和任务卡内容相同。

验收应覆盖这组配置往返，并明确协议可调度字面量在自定义待授权分组中的处理。建议配置加载时拒绝把 `ready`、`changes_requested`、`review`、`fix-done` 用作待授权字面量，并继续验证队列人工流转后的调度正路。

### F2 · 首词校验遗漏追加赋值与 Zsh 保留字（P2）

`tools/harness/src/config.ts:244` 的保留字表遗漏 `repeat`，第 248 行的赋值正则仅识别 `NAME=`。配置加载接受 `EXAMPLE+=value` 和 `repeat`，`tools/harness/src/render.ts:199` 将两者原样渲染在命令首位。Bash 和 Zsh 的独立变量实验均将 `NAME+=value` 解析为追加赋值。`zsh -f` 将 `repeat` 识别为保留字。

验收应补充 `NAME+=` 和 `repeat` 的配置与首词渲染回归，并明确命令展示面向的 shell 语法。验证继续使用临时夹具与无副作用的 shell 语义检查。

### 本地验证与交接

- 使用 Node `v26.10.0` 跑完 Harness 全量测试，126/126 通过，TypeScript 检查通过。首次运行命中 `v18.18.2`，因无法直接加载 `.ts` 失败，已用指定版本复跑。
- 真实队列中 `FLOW-004` 仍返回 `TASK_NOT_AUTHORIZED`，`FLOW-003` 的 OpenCode 通道仍返回 `PROVIDER_AUTH_UNCONFIRMED`，Mock 模拟成功。验证限于 Harness 与本地 shell，未调用真实模型。复审写入限本卡，零提交、零推送。
- 由 GLM Flash / ZCode 接续修订上述两项。固定产品工作包进度为 6/10。

## 十二、复核修订（R1-R3 执行批 · GLM Flash / ZCode，2026-11-23）

针对 §十一 两项 changes_requested 的修订。基线 `12c0152` 不变；零真实模型调用、零凭据读取、零业务面（js/、app-react/src/、css/、根 tests/）、零提交/推送/部署不变。

### 改动清单（4 文件 + 本节）

| 文件 | 改动 |
| --- | --- |
| `tools/harness/src/config.ts` | **F3**：`validateStatuses` 尾部新增**待授权侧锚点**——协议可调度字面量（`DEFAULT_CONFIG.statuses.executable ∪ .reviewable` = ready/changes_requested/review/fix-done，恰为复审建议清单）出现在 `statuses.pendingAuth` 即 `CONFIG_INVALID` 全命令停机；**F2**：`SHELL_RESERVED_WORDS` 增 zsh 保留字 `repeat`、`ASSIGNMENT_FORM_RE` 扩为 `NAME[+]=`（追加赋值形态），`assertSafeCommandWord` 错误消息同步 |
| `tools/harness/src/render.ts` | 「任务授权锚点」护栏行扩为三段口径（待授权锚点 + 可调度入口锚点 + 协议可调度字面量不得标为待授权）——纯文案单行改写，渲染结构不变 |
| `tools/harness/tests/hardening.test.mjs` | 新增 4 用例（F3 ×2 + F2 ×2，见下）；原 126 用例零改动 |
| `tools/harness/README.md` | 配置硬化两段补全（`NAME+=`/`repeat` + 命令展示面向 POSIX sh / bash / zsh 声明；待授权侧锚点）；配置章节新增「可调度字面量不得标为待授权」条目；测试账目 126→130 |

### 设计要点

1. **F3 修法 = 待授权侧锚点（「明确协议可调度字面量在待授权分组中的处理」的落地）**。复审旁路机制：`categorize` 里 pendingAuth 判定优先于一切分组（model.ts 首位检查），§十 的可调度入口锚点只锁了 executable/reviewable 的**成员**、没锁 pendingAuth——配置把 `ready` 移出 executable（合法收紧）并塞进 pendingAuth 仍能通过全部校验，队列里用户已人工写好的 `ready` 即被改判「待授权」；删掉覆盖恢复默认分组又回到可调度：同一队列行随配置往返在两个状态间翻转，人工授权语义被配置改写。锚定后四个协议可调度字面量进入 pendingAuth 即加载期拒绝。**合法正路全部保留**：默认配置、收紧方向自定义状态扩展（draft 等）、整体换词汇表（可调度字面量整体退出 known 归「未知状态」fail-closed 仍合法——语义矛盾仅存在于「重新定义为待授权」）、队列人工流转 proposed→ready。
2. **F2 修法 = 首位校验单源补全**。`isCommandWordAmbiguous` 同时被 config `assertSafeCommandWord`（加载期拒绝）与 render `renderArgv`（首位 quoting 兜底）消费——补一处两处生效。`repeat` 仅 zsh 保留字（`zsh -f` 实测 parse error；bash 视作普通命令名）——首位保守拒绝，命令名叫 repeat 的场景本就需引号；`NAME+=value` 追加赋值 bash/zsh 实测均按变量赋值解析（变量被改写、命令名不执行）。**命令展示面向 POSIX sh / bash / zsh** 已在 README 声明。大小写敏感不变（`REPEAT` 合法命令名锚）；`modelRef` 仍不做首位检查（`--model` 值位是字面字符串，`A+=B` 放行锚）。
3. **能力面零扩大**：无新增旗标/命令，`EXECUTABLE_ADAPTERS` 恒 `['mock']`，真实适配器仍无 `execute`，Mock 仍是唯一可执行适配器。

### 新增回归（hardening.test.mjs +4；总计 126→130）

- **F3 复审批（2）**：配置往返（复审验收场景精确回放——第 1 次加载 ready 标为待授权的覆盖配置 → `CONFIG_INVALID` + CLI 停机 + `模拟执行结果` 零命中；第 2 次仅删覆盖恢复默认分组 → 同一队列按人工授权正路 mock `--run` 退出码 0）；四字面量决策表（ready/changes_requested/review/fix-done 逐一进 pendingAuth、调度入口分组同步收窄避开互斥 → 全部 `CONFIG_INVALID` 且消息含 `statuses.pendingAuth`）。
- **F2 复审批（2）**：命令首位 `EXAMPLE+=value`/`EXAMPLE+=`/`PATH+=…`/`repeat` 四例拒绝 + `REPEAT`/modelRef `A+=B` 同形放行（大小写与值位锚）；`renderArgv` 首位追加赋值与 repeat 加引号、非首位同形词原样。

### 验证（实测 2026-11-23，全部通过）

- [x] 基线复核复跑：126/126 全绿（Node v22.20.0——本机默认 node 即 v22，未命中 §九/§十一 的 v18 陷阱）
- [x] 改动后全量：`cd tools/harness && node --test tests/*.test.mjs` → **tests 130 / pass 130 / fail 0**（4.1s）
- [x] `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json`：零输出零错误
- [x] shell 语义独立复现（复审证据本地复验）：bash/zsh 命令首位 `EXAMPLE+=value` 均按追加赋值解析（`[$EXAMPLE]` 输出证明变量被创建、命令名不执行）；`zsh -f -c 'repeat'` → parse error（保留字）、`bash -c 'repeat'` → command not found（非保留字）
- [x] 对抗回放（临时目录夹具，跑后清理）：§十一 F3 场景——第 1 次加载 exit 1 `CONFIG_INVALID`、无模拟执行；第 2 次删覆盖 exit 0、模拟执行正常（队列人工授权正路）；§十一 F2 场景——`EXAMPLE+=value`/`repeat` 作 command 均加载期 `CONFIG_INVALID`（消息含「NAME=/NAME+= 赋值形态」）
- [x] 真实仓库只读 CLI 实跑：`providers` 锚点行更新为三段口径（含「协议可调度字面量……不得被配置标为待授权」）；`dispatch FLOW-004`（proposed）仍 `TASK_NOT_AUTHORIZED`；`dispatch FLOW-003 --channel mock --run` 模拟正常，命令计划渲染 `harness-mock dispatch FLOW-003`（安全词元原样）
- [x] git 卫生：HEAD 恒 `12c0152`；`git status --porcelain` 351→351 行（`tools/`、`docs/workflow/` 零跟踪文件，本批写入全部落在未跟踪目录，被跟踪文件零扰动）
- [x] 行数对账：`config.ts` 470→492、`render.ts` 280→280（护栏行原位改写）、`hardening.test.mjs` 468→556、`config.test.mjs` 122→122（零改动）、`README.md` 165（净 +1 行新增条目；§十 记录的 166 与 wc 口径差 1、初读显示即 165 行——内容完整性已逐节 grep 核对无缺失，无静默截断）

### 遗留与边界

- §六/§十 原挂账不变：F4（非适用命令静默忽略的一致性）、F5（promptCommand 缺 `--force`）LOW 级观察；真实通道准入清单（HARNESS-007 §七）未动；队列 `idPattern` 不识别 `-R1` 后缀维持现状。
- 首位保留字表按「能通过字符集的纯字母词」口径维护：`repeat` 补齐后，如需面向 fish 等其他 shell 语法须另立任务显式扩展（当前展示面向 POSIX sh / bash / zsh 已在 README 声明）。
- `done`/`inProgress`/`blocked` 分组仍未锚定（有意，§十 既定）：不构成任何调度入口，配置把可调度字面量移入这些分组属 fail-closed 收紧方向，与 pendingAuth 的语义矛盾（用「待用户批准」改写已授权事实）性质不同——复审建议的验收范围（pendingAuth 侧）已闭合；如需全分组语义锚定须另立任务显式设计。

## 十三、GPT 本地复审（R1-R3，2026-11-23）

结论为 `changes_requested`。候选为 `feat/v2-polish` @ `12c0152` 的未提交工作树。F3 通过。F2 的 §十一 两个例子已修复，声明支持的 Zsh 仍会改写部分渲染词元。

### F3 · 待授权分组校验通过

复跑覆盖同一队列两次加载。把 `ready` 移入 `pendingAuth` 的配置返回 `CONFIG_INVALID`，无 Mock 执行结果。恢复默认配置后，原有 `ready` 行产生 Mock 模拟结果。`ready`、`changes_requested`、`review`、`fix-done` 分别移入待授权组的回归均通过，原有人工流转回归也通过。

### F2 · Zsh 会展开裸露的等号词元，首词仍遗漏保留字（P2）

`tools/harness/src/config.ts:255` 接受以 `=` 开头的 `command` 与 `modelRef`，`tools/harness/src/render.ts:192` 将其原样输出。独立用本地 Zsh 内建 `print` 检查 `renderArgv(['print', '-r', '--', '=printf'])` 的输出，收到 `/usr/bin/printf`。单引号包裹该参数后，收到原始值 `=printf`。这发生在参数位，也影响 Markdown 中承诺保留原义的 `--model` 值。另实测 `foreach` 和 `nocorrect` 均被配置接受、裸露在首位，`zsh -f` 将它们识别为保留字。

§十一 的 `EXAMPLE+=value` 和 `repeat` 已验证加载时返回 `CONFIG_INVALID`，且直接渲染时首词有引号。继续验收时应覆盖 Zsh 参数按字面值往返，至少在首位与参数位各验证一次以 `=` 开头的词元，并补齐已实测的首词保留字。测试可使用本地 shell 内建命令捕获参数。

### README 对账与验证

- 当前 README 经 `wc -l` 与 LF 计数均为 165 行，有末尾换行，逐节核对覆盖配置、测试与已知限制。README 在工作树中未跟踪，上一轮历史行数及净增量沿用 §十二 的对账记录。
- Node `v22.20.0` 运行 Harness 130/130 通过，TypeScript 检查通过。真实队列中的 `FLOW-004` 仍为 `TASK_NOT_AUTHORIZED`，`FLOW-003` 的 OpenCode 通道仍为 `PROVIDER_AUTH_UNCONFIRMED`，Mock 模拟正常。
- 按协作协议由 GLM-5.3 / ZCode 接续修订 F2。固定产品工作包进度为 6/10，F4/F5 继续挂账。本轮仅更新本卡，零真实模型调用、零提交、零推送。

## 十四、复核修订（R1-R4 执行批 · GLM Flash / ZCode，2026-11-23）

针对 §十三 遗留的 F2 修订（F3 通过、零改动）。基线 `12c0152` 不变；零真实模型调用、零凭据读取、零业务面（js/、app-react/src/、css/、根 tests/）、零提交/推送/部署不变。

### 改动清单（3 文件 + 本节）

| 文件 | 改动 |
| --- | --- |
| `tools/harness/src/config.ts` | **F2**：①`assertSafeToken` 新增**前导「=」排除**（`LEADING_EQUALS_RE` 单源，导出 `isEqualsExpansionWord`）——`command` 与 `modelRef` 同判：zsh 等号展开在**任意词位**发生（含参数位/`--model` 值位），错误消息扩为「禁止前导「-」与「=」」；②`SHELL_RESERVED_WORDS` 补 zsh 保留字 `foreach`、`nocorrect`（zsh -f 实测：foreach 首位 parse error、nocorrect 被吞作前置修饰符，均不是「运行名叫 X 的命令」），`assertSafeCommandWord` 消息同步 |
| `tools/harness/src/render.ts` | **F2**：`renderArgv` 新增「=」开头词元**任意位加引号**（消费 config 单源 `isEqualsExpansionWord`；不限于首位——引号使 zsh 等号展开不发生、参数按字面值往返）；首位歧义词 quoting 经共用保留字表自动覆盖 foreach/nocorrect |
| `tools/harness/tests/hardening.test.mjs` | 新增 4 用例（见下）；原 130 用例零改动 |
| `tools/harness/README.md` | 配置硬化 F2 段补全（「=」开头拒绝 + foreach/nocorrect）、测试账目 130→134、hardening 描述行同步（三处均为原位行改写，行数 165→165） |

### 设计要点

1. **「=」开头修法 = 加载期任意位拒绝 + 展示层任意位 quoting 双防线**。§十三 复核实证：`renderArgv(['print','-r','--','=printf'])` 原样输出 `=printf`，zsh 在参数位做等号展开收到 `/usr/bin/printf`，且「也影响 Markdown 中承诺保留原义的 `--model` 值」。据此：①config `assertSafeToken` 对 command 与 modelRef 统一拒绝前导「=」（区别于前导「-」只吞旗标位——等号展开连参数位都改写，故不分首位/参数位）；②render `renderArgv` 对任意位的「=」开头词元加引号（首位歧义 quoting 只覆盖 argv[0]，等号展开需要独立的全位规则）。中置「=」（`a=b`）无展开语义，放行锚保留（zsh 只展开「=」开头的词）。
2. **保留字补全按「实测清单」口径**：`foreach`（zsh csh 式循环，首位 parse error）与 `nocorrect`（前置修饰符，吞词后静默 exit 0）均经 `zsh -f` 实测为保留字语义；bash 对两者视作普通命令名（实测 foreach → command not found）——展示面向 POSIX sh / bash / zsh 已声明，首位保守拒绝策略与 `repeat` 同款；大小写敏感不变（`FOREACH` 合法命令名锚）。
3. **能力面零扩大**：无新增旗标/命令，`EXECUTABLE_ADAPTERS` 恒 `['mock']`，真实适配器仍无 `execute`，Mock 仍是唯一可执行适配器；合法正路（默认配置、中置「=」词元、大写命令名、队列人工流转）不受影响。

### 新增回归（hardening.test.mjs +4；总计 130→134，hardening 27→31）

- **「=」开头（2）**：配置决策表（command `=printf` / modelRef `=printf` / modelRef `=zhipuai/glm` → `CONFIG_INVALID`）+ 中置「=」放行锚（modelRef `a=b/c`）；`renderArgv` 任意位加引号（参数位 `print -r -- '=printf'` 复审原例、`--model '=x'` 值位、命令位 `'=printf' x`）+ foreach/nocorrect 首位加引号 + 非首位/中置「=」原样。
- **保留字（1）**：command `foreach`/`nocorrect` → `CONFIG_INVALID`（消息含「歧义词」+ 溯源扩 R1-R3 复审批）+ `FOREACH` 放行（大小写锚）。
- **字面值往返（1）**：渲染文本交本地 shell 重新解析实测（无 zsh 环境跳过）——`print -r -- '=printf'` 经 `zsh -f` 解析捕获参数 = 原字面值；反向锚：裸 `=printf` 确被展开（≠字面值，证明引号非多余）；bash 侧 `printf '%s\n' '=printf'` 往返同样字面值（不破 bash 语义）。

### 验证（实测 2026-11-23，全部通过）

- [x] 全量：`cd tools/harness && node --test tests/*.test.mjs` → **tests 134 / pass 134 / fail 0**（3.0s，Node v26.10.0；hardening 单跑 31/31）
- [x] `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json`：零输出零错误
- [x] shell 语义独立复现（§十三 复审证据本地复验）：`zsh -f -c 'print -r -- =printf'` → `/usr/bin/printf`（等号展开）、加引号 → 字面值；`--model =printf` → `--model /usr/bin/printf`（参数位同样发生）；`zsh -f -c 'foreach'` → parse error、`zsh -f -c 'nocorrect'` → 静默吞词 exit 0（保留字语义）、引号包裹后 `'nocorrect'` → command not found（字面命令名查找）；`bash -c foreach` → command not found（非保留字）
- [x] 对抗回放（临时目录夹具，跑后清理）：§十三 F2 场景四路——command `=printf` / modelRef `=printf` / command `foreach` / command `nocorrect` 全部加载期 `CONFIG_INVALID` exit 1（消息分别含「前导「-」与「=」」「歧义词」+ R1-R3 复审批溯源），模拟执行零发生；恢复默认配置后同队列 mock `--run` 正常（正路无伤）
- [x] 真实仓库只读 CLI 实跑：`dispatch FLOW-004`（proposed）仍 `TASK_NOT_AUTHORIZED`；`dispatch FLOW-003 --channel opencode-glm` 仍 `PROVIDER_AUTH_UNCONFIRMED`；`dispatch FLOW-003 --channel mock --run` 模拟正常，命令计划渲染 `harness-mock dispatch FLOW-003`（安全词元原样不加引号）；`providers` 护栏三段口径不变（F3 通过项零改动）
- [x] git 卫生：HEAD 恒 `12c0152`；`git status --porcelain` 351→351 行（`tools/`、本卡均在未跟踪目录，被跟踪文件零扰动）
- [x] 行数对账：`config.ts` 492→507（+15）、`render.ts` 280→289（+9）、`hardening.test.mjs` 556→633（+77）、`config.test.mjs` 122→122（零改动）、`README.md` 165→165（三处原位行改写）——增量与改动清单逐条对得上，无静默截断

### 遗留与边界

- §十三 复审验收三要素全闭合：①Zsh 参数按字面值往返（首位与参数位各一，实测锚）；②「=」开头词元首位+参数位配置与渲染回归；③已实测首词保留字（foreach/nocorrect）补齐。
- §六/§十/§十二 原挂账不变：F4（非适用命令静默忽略的一致性）、F5（promptCommand 缺 `--force`）LOW 级观察；真实通道准入清单（HARNESS-007 §七）未动；队列 `idPattern` 不识别 `-R1` 后缀维持现状。
- 首位保留字表仍按「实测清单」维护：其他 shell（fish/nushell 等）语法不属声明面向，如需支持须另立任务显式扩展；`nocorrect` 在 bash 非保留字（首位拒绝系跨 shell 保守策略，README 已声明）。

## 十五、GPT 本地复审（R1-R4，2026-11-23）

结论为 `changes_requested`。候选为 `feat/v2-polish` @ `12c0152` 的未提交工作树。§十四 列举用例通过，F3 回归通过。上一轮首词复审只列出 `foreach` 和 `nocorrect`，本轮补验同一 Zsh 环境的另外两种首词行为。

### F2 · Zsh 仍会改变两个通过校验的命令首词（P2）

`tools/harness/src/config.ts:278` 的首词校验接受 `end` 和 `noglob`，`tools/harness/src/render.ts:202` 将两者原样渲染。默认 `zsh -f` 将 `end` 识别为保留字并报解析错误。无副作用的本地探针 `noglob print -r -- marker` 打印了 `marker`，证明 Zsh 将 `noglob` 当作前置修饰符，把下一词作为实际命令。给 `noglob` 加单引号后仍观察到相同行为。复现仅使用本地内建命令，未执行调度计划。

建议在通道配置加载时拒绝 `end`、`noglob`，用声明支持的 shell 语法对照核查其余保留字与前置修饰符，并用一组表驱动测试验证错误码和实际首词行为。对于 Zsh 仍会执行的同名内建命令，渲染层的引号仅提供文本引用，配置层须承担拒绝。

### §十四 回归与账目

- `command` 或 `modelRef` 以 `=` 开头，以及 `foreach`、`nocorrect` 作命令，均加载为 `CONFIG_INVALID`。临时的 `=harness_review_probe` 文件在 Zsh 按字面命令名命中，参数位 `=printf` 也按字面值往返。
- Node `v26.10.0` 全量 Harness 134/134 通过，零跳过，TypeScript 检查通过。README 仍为 165 行，记载 134 项测试，与实测一致。
- 实际队列的 `FLOW-004` 仍为 `TASK_NOT_AUTHORIZED`，`FLOW-003` 的 OpenCode 通道仍为 `PROVIDER_AUTH_UNCONFIRMED`，Mock 模拟正常。F4/F5 继续挂账，固定产品工作包进度为 6/10。建议由 GLM-5.3 / ZCode 接续 F2。本轮仅更新任务卡，零真实模型调用、零提交、零推送。

## 十六、复核修订（R1-R5 执行批 · GLM Flash / ZCode，2026-11-23）

针对 §十五 遗留的 F2 修订（F3 通过、零改动）。基线 `12c0152` 不变；零真实模型调用、零凭据读取、零业务面（js/、app-react/src/、css/、根 tests/）、零提交/推送/部署不变。

### 改动清单（3 文件 + 本节）

| 文件 | 改动 |
| --- | --- |
| `tools/harness/src/config.ts` | **F2**：①`SHELL_RESERVED_WORDS` 补 `end`（zsh 保留字，裸词 parse error——复审点名）与 `in`（zsh 127 视作字面命令名、bash·sh 首位 syntax error——跨 shell 保守拒绝，同 repeat/foreach 先例）；②新增 **`RESISTANT_BUILTIN_WORDS` 引号不中和内建类**：`noglob`（zshmisc(1) PRECOMMAND MODIFIERS 明示「These modifiers are shell builtin commands with the exception of nocorrect which is a reserved word」——内建不受「保留字引号内不识别」约束，复审原例 `'noglob' print -r -- marker` 加单引号仍吞下一词，引号中和不了、配置层必须拒绝）+ `exec`/`command`/`builtin`/`eval`/`source`/`.` + zsh 声明族 `declare`/`export`/`float`/`integer`/`local`/`readonly`/`typeset`（zshmisc RESERVED WORDS 列为保留字、实测引号前后行为一致——仍按同名内建执行）；`isCommandWordAmbiguous` 单源扩为「保留字 ∪ 引号不中和内建 ∪ 赋值形态」，`assertSafeCommandWord` 错误消息同步（溯源补 R1-R4 复审批） |
| `tools/harness/src/render.ts` | **F2**：注释边界声明——保留字类引号可中和（zshmisc unless quoted）；引号不中和类（RESISTANT_BUILTIN_WORDS 经共用单源）渲染引号**仅提供文本引用**、不构成执行语义保证，真正防线是 config 加载期拒绝；`renderArgv` 代码逻辑零改动（新词经单源自动覆盖首位 quoting） |
| `tools/harness/tests/hardening.test.mjs` | 新增 5 用例（表驱动，见下）；原 134 用例零改动 |
| `tools/harness/README.md` | 配置硬化 F2 段补全（保留字/引号不中和两类全表 + `:` 放行锚 + 手册源对照声明）、测试账目 134→139、hardening 描述行同步（三处原位行改写，行数 165→165） |

### 设计要点（§十五 复审三建议的落地）

1. **「加载时拒绝 end、noglob」**：end 进保留字表（引号可中和——实测 `'end' print` → 127）；noglob 进引号不中和内建表（实测加单引号仍吞下一词，复审原例精确复现并归因：上一轮把 nocorrect 归「前置修饰符」，手册源澄清 nocorrect 是保留字型（引号可中和、实测 127），noglob 才是内建型（引号不可中和）——两类 henceforth 分表管理，render 注释同步修正）。
2. **「用声明支持的 shell 语法对照核查其余保留字与前置修饰符」**：词表按 zshmisc(1) RESERVED WORDS / PRECOMMAND MODIFIERS 与 bash(1) RESERVED WORDS 手册源对照 + 三 shell（zsh 5.9 / bash 3.2 / macOS /bin/sh）逐一实测维护：保留字全表收口（新增实测发现：`while`/`until` 裸词令 zsh **挂起等待补全输入**，stdin=/dev/null 不阻止、alarm 看门狗才杀——比 parse error 更强的拒绝理由；`function`/`time`/`coproc` 裸词 zsh 静默接受，均已在表）+ 声明族 7 词（declare/export/float/integer/local/readonly/typeset，zshmisc 列为保留字、实测引号前后行为一致）。`:` 唯一放行（空操作、丢弃参数、引号前后一致——行为就是「运行名叫 : 的命令」，无载荷吞并与语义改写面）；符号型保留字（`!`/`[[`/`{`/`}`）不可过字符集、`-`（zsh 修饰符）已被前导「-」排除，均不可达。
3. **「表驱动测试验证错误码和实际首词行为」+「同名内建配置层须承担拒绝」**：18 词×2 shell 决策表逐词断言 config `CONFIG_INVALID` + **真 shell 裸词行为探针**（parse/hang/resist/notfound 四类逐词核对）+ **引号中和性探针**（保留字 `'end'`/`'nocorrect'` → 127；不中和内建 `'noglob'`/`'builtin'`/`'eval'`/`'exec'`/`'source'`/`'.'` → 照常执行，复审原例回放）+ renderArgv 首位加引号/非首位原样 + CLI 停机（模拟执行零发生）。

### 新增回归（hardening.test.mjs +5；总计 134→139，hardening 31→36）

- 首词全量对照表逐词 `CONFIG_INVALID`（18 词）+ 放行锚三件（`ENDZONE` 大小写·整词匹配 / modelRef `end/noglob` 值位无首位语义 / `:` 唯一放行同名内建）。
- 实际首词行为表驱动探针（18 词 × zsh/bash 真解析，parse/hang/resist/notfound 四类逐词核对；无对应 shell 跳过该列；hang 探针带 2.5s 看门狗）。
- 引号中和性表驱动探针（保留字可中和 ×2 → 127；引号不中和内建 ×6 → 照常执行，含 §十五 复审原例 `'noglob' print -r -- marker` 精确回放）。
- renderArgv：end/noglob/exec/command/builtin/eval/source/. 首位加引号（歧义显形）、非首位同形词原样。
- CLI 加载期停机：command=end/noglob → `CONFIG_INVALID` 点名词元、模拟执行零发生。

### 验证（实测 2026-11-23，全部通过）

- [x] 全量：`cd tools/harness && node --test tests/*.test.mjs` → **tests 139 / pass 139 / fail 0**（7.5s，Node v26.10.0）
- [x] `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json`：零输出零错误
- [x] shell 语义独立复现（§十五 复审证据本地复验 + 归因）：`zsh -f -c 'end'` → parse error、加引号 → command not found（引号可中和）；`zsh -f -c 'noglob print -r -- marker'` → marker、**加单引号仍 marker**（引号不中和——noglob 是内建型修饰符）；`'builtin'/'eval' print` → marker、`'exec' /bin/echo` → 进程替换、`'source'/'.' /dev/null` → 文件读入；`while`/`until` 裸词 → zsh 挂起（alarm 杀，stdin=/dev/null 不阻止）
- [x] 对抗回放（临时目录夹具，跑后清理）：§十五 F2 场景——command=end/noglob 两路全部加载期 `CONFIG_INVALID` exit 1（消息点名违规词元）、providers 同步停机、模拟执行零发生；正路无伤（默认配置 mock `--run` 照常、安全词元原样渲染）——9/9
- [x] 真实仓库只读 CLI 实跑：`dispatch FLOW-004`（proposed）仍 `TASK_NOT_AUTHORIZED`；`dispatch FLOW-003 --channel opencode-glm` 仍 `PROVIDER_AUTH_UNCONFIRMED`；`dispatch FLOW-003 --channel mock --run` 模拟正常（`harness-mock dispatch FLOW-003` 安全词元原样）；`providers` 护栏 F3 三段口径不变
- [x] git 卫生：HEAD 恒 `12c0152`；`git status --porcelain` 351→**352**（+1 为并行工作流新增未跟踪截图 `app-react/src/assets/images/batch-world-v1/review/bw-game-s28-attempt2.jpg`，逐项核对非本批产物；本批写入全部落在未跟踪目录 `tools/`、`docs/workflow/`，被跟踪文件零扰动）
- [x] 行数对账：`config.ts` 507→523（+16）、`render.ts` 289→295（+6）、`hardening.test.mjs` 633→782（+149）、`config.test.mjs` 122→122（零改动）、`README.md` 165→165（三处原位行改写）——增量与改动清单逐条对得上，无静默截断

### 遗留与边界

- §十五 复审三建议全闭合：①end/noglob 加载期拒绝；②声明支持的 shell 语法对照全量核查（手册源 + 三 shell 实测，词表两类落位）；③表驱动测试锁错误码与实际首词行为（含引号中和性）。
- 首位词表按「手册源对照 + 实测」维护：`:` 放行与普通内建（cd/echo/printf 等无载荷吞并、引号前后行为一致）放行为既定边界——如需全内建保守化须另立任务显式设计；其他 shell（fish/nushell 等）不属声明面向。
- §六/§十/§十二/§十四 原挂账不变：F4（非适用命令静默忽略的一致性）、F5（promptCommand 缺 `--force`）LOW 级观察；真实通道准入清单（HARNESS-007 §七）未动；队列 `idPattern` 不识别 `-R1` 后缀维持现状。
- 能力面零扩大：无新增旗标/命令，`EXECUTABLE_ADAPTERS` 恒 `['mock']`，真实适配器仍无 `execute`，Mock 仍是唯一可执行适配器；F3 通过项零改动。

## 十七、GPT 本地复审（R1-R5，2026-11-23）

结论为 `changes_requested`。候选为 `feat/v2-polish` @ `12c0152` 的未提交工作树，Harness 文件仍未被 Git 跟踪。临时队列的实际 CLI 对 `command=end` 和 `command=noglob` 均返回 `CONFIG_INVALID`，普通 `harness-mock` 照常生成计划。F3 回归通过。

### F2 · `%` 开头的命令会触发 shell 作业控制（P2）

`tools/harness/src/config.ts:301` 的首词检查接受 `%99999`。在临时队列中配置 `providers.mock.command` 为 `%99999`，CLI 以退出码 0 输出 `%99999 dispatch A-001`。在独立、无运行作业的本地 Zsh 5.9、Bash 3.2 和 macOS `/bin/sh` 中，等形文本进入 `fg` 路径并返回「no job control」。加单引号后，Bash 和 macOS `/bin/sh` 仍走 `fg`。作参数使用的 `%99999` 在三种实测 shell 中均按字面值保留。资料见 [GNU Bash 作业控制手册](https://www.gnu.org/software/bash/manual/bash.html#Job-Control-Basics) 和 [Zsh 用户指南的作业控制章节](https://zsh.sourceforge.io/Guide/zshguide03.html)。

验收需覆盖 `%` 开头的命令在加载期返回 `CONFIG_INVALID`，以及参数位的字面值往返。用独立 shell 实测首词语义，保留结构化 `argv`、普通命令路径与现有调度边界。

### 回归测试 · 声明命令的 shell 探针捕获继承环境的值（P2）

`tools/harness/tests/hardening.test.mjs:702` 的 `spawnSync` 继承宿主环境并捕获 stdout。表中的 `export`、`declare` 和 `typeset` 无参数运行时会列出变量值。用只含固定 `PATH` 和一个合成环境变量的子进程独立复验，Bash 和 Zsh 对这三个命令均把合成值写入 stdout。现有测试会把这些值读入 Node 缓冲区，违反本卡的零凭据读取约束。当前断言输出不包含 stdout，未观察到值被打印到测试日志。

验收需让 shell 探针显式使用最小测试环境，丢弃只用于分类探针的 stdout，并确认父进程中的合成环境标记不进入该子进程。首次真实调用准入仍走既定流程。

### 验证与交接

- 首次命令在 Harness 子目录解析到 Node `v18.18.2`，低于声明的 `>=22.18.0`。改用 Node `v26.10.0` 的绝对路径并清空继承环境后，全量 Harness **139/139 通过**，零失败、零跳过。TypeScript 检查通过。README 实测 165 行，记载的 139 项与复跑一致。
- 实际队列中 `FLOW-004` 返回 `TASK_NOT_AUTHORIZED`，`FLOW-003` 的 OpenCode 通道返回 `PROVIDER_AUTH_UNCONFIRMED`，Mock 模拟成功。
- 交由 GLM-5.3 / ZCode 修订上述两项。F4/F5 继续挂账，固定产品工作包为 6/10。本轮仅更新任务卡，未发起真实模型调用，未提交、推送或部署。

## 十八、R1-R5 复审批修订（GLM-5.3 / ZCode，2026-11-23）

针对 §十七 两项 P2 的修订。基线 `12c0152` 不变；零真实模型调用、零凭据读取、零业务面（js/、app-react/src/、css/、根 tests/）、零提交/推送/部署不变。修前先独立实测复验 §十七 口径（本地 zsh 5.9 / bash 3.2 / macOS /bin/sh）：裸 `%99999` 首词三 shell 全部进 fg 路径（「no job control」exit 1——非字面命令名查找的 127）；**bash/sh 加引号仍走 fg**（仅 zsh 引号可中和 127）→ 归「引号不中和」类，防线必须落在 config 加载期；参数位 `%99999` 三 shell 均字面保留。

### 改动清单（3 文件 + README + 本节）

| 文件 | 改动 |
| --- | --- |
| `tools/harness/src/config.ts` | **P2-①**：新增 `JOB_SPEC_LEADING_RE = /^%/`（前导 % = 作业控制 job spec 类），`isCommandWordAmbiguous` 单源扩为「保留字 ∪ 引号不中和内建 ∪ 赋值形态 ∪ 前导 %」；`assertSafeCommandWord` 错误消息补 `%` 作业控制句与 R1-R5 溯源；词表头注释同步。**仅约束 command（argv 首位）**——`SAFE_TOKEN_RE` 字符集不动（`%` 在参数位合法），modelRef 值位/渲染参数位不受影响 |
| `tools/harness/src/render.ts` | **P2-①**：注释边界声明——`%` 首位 quoting 仅 zsh 可中和、bash/sh 仍走 fg，与引号不中和内建同款「引号仅文本引用、真正防线是 config 拒绝」；参数位 % 词元字面保留原样渲染。`renderArgv` 代码逻辑零改动（新词经 `isCommandWordAmbiguous` 单源自动覆盖首位 quoting） |
| `tools/harness/tests/hardening.test.mjs` | **P2-② + P2-①**：①新增 `spawnShell` 探针助手（恒传最小 env `{PATH:/usr/bin:/bin}` + 分类探针 stdout `stdio ignore` 丢弃、`keepOut` 显式保留受控 marker 输出；2.5s 看门狗沿用）并改造文件内全部 5 处 shell 探针调用点（等号展开往返/首词行为表/引号中和性）；②新增回归 ×5（见下） |
| `tools/harness/README.md` | F2 段补 `%` 开头作业控制类（三 shell 实测口径 + 参数位放行边界）、hardening 描述行补 R1-R5 两项、测试账目 139→144（165→165 行，原位改写） |

### 设计要点

1. **P2-①（% 作业控制）落位「引号不中和」家族**：`%99999` 过 `SAFE_TOKEN_RE`（字符集含 `%`）且旧 `isCommandWordAmbiguous` 三类全不命中——本轮补第四类「前导 %」。首词语义跨 shell 分裂（zsh 引号可中和 / bash·sh 引号不中和）与 RESISTANT_BUILTIN_WORDS 同款保守口径：按最坏 shell 拒绝，渲染 quoting 只作歧义显形。**字符集刻意不动**：`printf '%s\n'` 的 `%s` 词元、`--model %99999` 值位都是合法字面值（三 shell 实测往返），收紧字符集会误伤参数位。
2. **P2-②（探针最小环境）三闸合一**：`spawnShell` 助手把「最小 env + stdout 按需丢弃 + 看门狗」收敛为单点——裸 `export`/`declare`/`typeset` 分类探针在最小环境下枚举的只有 `PATH`，且 stdout 经 stdio ignore 根本不进 Node 缓冲（返回值 `out` 恒 `''`）；确需 stdout 的往返/中和性探针显式 `keepOut`（输出为受控 marker）。反向锚证明两道闸都不是空过：继承宿主环境时合成标记在场（`[[ -z ]]` 为假）、keepOut 误用时 `export` 枚举也不含宿主值。
3. **测试自证边界**：本轮在父进程临时注入合成标记 `HARNESS8_R1R5_PROBE_MARK` 验证隔离（finally 恢复）——标记值只以退出码/布尔断言出现，测试日志与断言消息零打印任何环境值，与「零凭据读取」约束一致。

### 新增回归（hardening.test.mjs +5；总计 139→144，hardening 36→41）

- 探针最小环境：最小 env 下子进程见不到父进程合成标记（`[[ -z ]]` 退出码 0）+ 继承环境反向锚（status 1）+ 分类探针 stdout 恒空串 + 误用 keepOut 跑裸 `export` 也不含宿主合成值。
- `%` 开头 command（`%99999`/`%1`/`%print`）加载期 `CONFIG_INVALID`（消息点名词元）；modelRef `%99999` 值位放行且原样保留。
- 实际首词语义探针：裸 `%99999 dispatch A-001` 三 shell 全部 status 1 + 「no job control」（fg 路径）；引号中和性 zsh 127 / bash·sh 仍 fg；参数位 `printf "[%s]" %99999` 字面往返。
- renderArgv：`%99999` 首位加引号（歧义显形）；`harness-mock %99999` 参数位原样。
- CLI 加载期停机：command=`%99999` → `CONFIG_INVALID` 点名词元、退出码 1、模拟执行零发生。

### 验证（实测 2026-11-23，全部通过）

- [x] 全量：Node `v26.10.0` 绝对路径 `node --test tests/*.test.mjs` → **tests 144 / pass 144 / fail 0 / skipped 0**（8.4s；§十七 实录的 harness 子目录默认 Node 18 坑已规避）
- [x] `app-react/node_modules/.bin/tsc -p tools/harness/tsconfig.json`：零输出零错误
- [x] shell 语义独立复验（修前探针，见本节首段）：三 shell 裸词/引号/参数位九格口径与 §十七 一致
- [x] 真实队列只读 CLI 回放：`dispatch FLOW-004` → `TASK_NOT_AUTHORIZED`、`dispatch FLOW-003 --channel opencode-glm` → `PROVIDER_AUTH_UNCONFIRMED`、`dispatch FLOW-003 --channel mock --run` 模拟执行 ok——真实配置命令（harness-mock/opencode）无前导 `%`，正路零影响
- [x] 行数对账：`config.ts` 523→533（+10）、`render.ts` 295→299（+4）、`hardening.test.mjs` 782→900（+118）、`config.test.mjs` 122→122（零改动）、`README.md` 165→165（原位改写）——增量与改动清单逐条对得上
- [x] git 卫生：HEAD 恒 `12c0152`；`git status --porcelain` 352（与 §十七 相同，零新增条目）；本批写入全部落在未跟踪 `tools/` 与 `docs/workflow/`，被跟踪文件零扰动

### 遗留与边界

- §十七 两项 P2 全闭合（% 作业控制加载期拒绝 + 探针最小环境）。F3 授权边界零改动（真实队列回放三段口径不变）。
- §六/§十/§十二/§十四 原挂账不变：F4（非适用命令静默忽略的一致性）、F5（promptCommand 缺 `--force`）LOW 级观察；固定产品工作包 6/10。
- 能力面零扩大：无新增旗标/命令，`EXECUTABLE_ADAPTERS` 恒 `['mock']`；探针硬化只收紧测试自身的信息面，不改变任何产品行为。

### GPT 本地复核与落账（2026-11-23）

- **P2-① 已关闭**。`%` 开头的命令首词在配置加载时返回 `CONFIG_INVALID`。Zsh、Bash 和 `/bin/sh` 的参数位回归通过，`%` 开头的参数保留字面值。
- **P2-② 已关闭**。分类探针使用仅含固定 `PATH` 的环境并丢弃 stdout。父进程合成标记隔离及继承环境反向对照均通过。
- 在 `feat/v2-polish` @ `12c0152` 的未提交工作树上，用 Node `v26.10.0` 在清空继承环境后复跑 Harness 全量，**144/144 通过，零失败、零跳过**。TypeScript 检查通过。实际队列回放中，`FLOW-004` 返回 `TASK_NOT_AUTHORIZED`，`FLOW-003` 的 OpenCode 通道返回 `PROVIDER_AUTH_UNCONFIRMED`，Mock 模拟成功。
- **验收结论为 `accepted`**。固定产品工作包为 6/10，F4/F5 继续挂账。真实模型调用准入仍待独立授权。本次复核及落账仅写本任务卡，未提交、推送或发布。
