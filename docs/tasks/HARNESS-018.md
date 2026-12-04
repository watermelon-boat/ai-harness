# HARNESS-018 · 本地只读看板首版

- 计划日期：2026-12-04
- 状态：可派发。HARNESS-017 的 `schemaVersion: 1` 快照和 CLI 对照已于 2026-12-04 验收，开工基线为 v0.3.2（`3bbcc1b` 或包含该提交的当前 HEAD）。
- 执行：GLM-5.3 Flash / ZCode。Qwen 独立走查，GPT/用户验收，目标版本 v0.4.0。
- 工程：`/Users/baixuefeng01/spaces/ai-harness`。基线以 HARNESS-017 验收提交为准。开工先读 `AGENTS.md` 和 HARNESS-017 的最终数据契约。

## 目标和边界

提供一个可直接在本地浏览器打开的静态入口，建议放在 `viewer/index.html`。用户主动选择 `snapshot` 产出的 JSON 文件。页面会话持有导入的数据，首版即可演示不同项目的工单、依赖与下一步，并复制人可读的交接短句。

首版使用本地静态文件和相对资源。界面中的 Markdown 队列来源、任务文档与依赖均以快照字段呈现。文件只通过用户的导入操作读入，项目数据保留在当前页面会话。实时文件读取、模型执行、附件预览、历史与权限服务在后续独立任务中排期。

## 四个实施点

1. **导入与切换**。支持选择多份 v1 快照，分别展示项目名、文件名和快照时间，项目同名或工单 ID 相同时仍各自独立。导入错误显示文件名与原因，旧内容保持原快照时间且清楚呈现导入失败。刷新页面后回到导入入口。
2. **项目看板**。展示状态计数、CLI 推荐项和按状态、工单 ID 或关键词筛选的列表。使用快照中的 `category`、`queueReady`、`next` 和诊断。可执行、待授权、依赖阻塞与文件缺失各有文字标识。推荐区独立于列表筛选，点击推荐工单能打开详情。
3. **任务详情与交接**。定位队列来源、行号和任务文档路径。路径为 `null` 时显示「路径不可用」，文档是否存在单独使用 `document.exists`。选中工单后显示一层直接依赖图，节点可切换到同项目的依赖任务。缺失依赖保留占位并给出原因，环路以诊断或标签呈现，不递归展开。提供便于键盘操作的等价依赖列表。对队列就绪且文档存在的任务提供执行交接短句，对待审查且文档存在的任务提供审查交接短句。复制内容为项目名、任务 ID 和交接动作的纯文本，由人回到对应项目让 CLI 实时核对。剪贴板不可用时展示可选中文本。
4. **异常、使用说明与验收**。说明如何生成和导入快照。区分初始空态、合法空队列、无推荐、筛选无匹配、JSON 错误、未知 schema 和字段缺失。以文本渲染外部字段，视觉状态用文字和样式共同表达。桌面和窄视口均可完成导入、筛选、查看依赖和复制。

## 验收路径

- 从 `mini`、`locked` 生成两份快照。先验证 `T-003` 可以看到未完成的 `T-005`，待授权任务只有解释。切换到 `T-002` 可复制执行交接。`T-004` 可进入审查交接并看到文档状态冲突，`T-009` 显示缺文档。`locked` 明确显示无推荐。
- 导入两份实仓快照，切换前后核对工单、推荐和来源路径均属于当前项目。完成至少一条真实人工交接预演，保留项目、工单 ID、依赖和来源定位的证据。需要验证已知业务候选时可用其干净检出。
- 用坏 JSON、错误 schema、缺字段、合法空队列验证错误和空态。用含标记字符的摘要确认原样显示。测试同名项目和相同任务 ID 的独立性，确认打开页面和导入快照时可离线使用。
- 用桌面和窄视口各走完同一路径，回传页面截图、复现步骤、实际浏览器和未验项。运行 `npm test` 与 `npm run typecheck`。

## 回传

提交本地 commit、实际 SHA、打开入口、生成测试快照的命令和验收证据。Qwen 独立走查聚焦跨项目隔离、CLI 口径和交接闭环。证据预览、实时刷新与报告导出另行派发。

## 实施与回传 · 2026-12-04（GLM-5.3 Flash / ZCode）

- 候选：`f64449ed08a8cf81f7f7cb8cf98233881e2b3afe`（功能批，v0.4.0）+ 本 docs 批。开工基线 `5fd0a42`，工作区干净。
- 交付物：`viewer/index.html` + `viewer/app.css` + `viewer/app.js`（纯静态、经典脚本、相对资源、零外部请求）。纯逻辑挂 `HarnessViewer` 全局（校验/筛选/标识/依赖/交接短句），DOM 装配仅在浏览器执行——`tests/viewer.test.mjs` 经 `vm.runInThisContext` 直接断言。
- 四个实施点落位：
  1. 导入与切换：多文件一次导入，按「文件名 + 序号」成档；同名项目（`dup-name`×2）与相同工单 ID（`D-002`）互不影响；坏文件逐条报「文件名 + 原因」，已导入项目快照时间不变；刷新回到导入入口（无持久化）。
  2. 项目看板：状态计数（可点按联动筛选）、CLI 推荐项（`next`，含备选，点击进详情，独立于列表筛选）、状态/工单 ID/关键词三路筛选；`queueReady`/`category`/诊断码 → 文字标识（可执行/待授权/依赖阻塞/依赖字段异常/依赖成环/文档缺失/状态未知）。
  3. 任务详情与交接：队列来源 `queuePath#queueLine`、文档路径 `null` → 「路径不可用」、`document.exists` 独立呈现；一层直接依赖（节点=按钮可切同项目任务、缺失保留占位+原因、`TASK_DEP_CYCLE` 标签、不递归展开、列表键盘可操作）；执行交接 = `queueReady && document.exists`，审查交接 = `reviewPending && document.exists`，短句为「项目名 + 任务 ID + 动作 + 快照时间与来源定位」纯文本并提示回项目以 `harness task <ID>` 实时核对；剪贴板不可用时展示可手动选中的文本（降级路径实测：提示语 + 自动选中全文）。
  4. 异常与说明：初始空态 / 合法空队列 / 无推荐（区分三种成因文案）/ 筛选无匹配（带清除按钮）/ JSON 解析错误 / 未知 schema / 字段缺失（点名缺失字段）各自独立呈现；含标记字符摘要原样按文本显示；使用说明含生成与导入步骤。桌面 1440×900 与窄视口 390×844 均走通导入、筛选、依赖查看与复制。
- 安全与离线：外部字符串一律 `textContent` 渲染（测试守门禁 `innerHTML`/`document.write`/`insertAdjacentHTML`）；`<img onerror>`、`<script>`、`**`、反引号实测原样显示且无元素注入；html/css/js 零外部 URL（测试守门）；看板零写文件。
- 测试：`npm test` 197/197（较 0.3.2 基线 179 +18：viewer 17 + decouple 扩展 3 文件入册），`npm run typecheck` exit 0。CLI 全环契约测试：`mini`/`locked` 真实 `snapshot` 输出必须通过看板校验。
- 夹具验收路径实录：`T-003` 见依赖 `T-005`（proposed·未完成）+「依赖阻塞」标识；依赖节点切换到 `T-005` 仅见解释（「待授权任务不提供交接短句」）；`T-002` 复制执行交接（成功分支按钮「已复制 ✓」+ 1.6s 复位，短句含 `queue/BOARD.md 第 9 行`）；`T-004` 审查交接 + `TASKDOC_STATUS_CONFLICT`（文档状态冲突=是，以队列为准）；`T-009` 「可执行」+「文档缺失」且不提供交接；`locked` 「无推荐。存在可执行任务但均未就绪…」。
- 真实交接预演（快照 → 看板 → CLI 实时核对闭环）：
  - 语林（yuwen-game）：16 项、推荐 `FLOW-012`；执行交接短句「…队列 docs/workflow/TASK_QUEUE.md 第 22 行…harness prompt FLOW-012 领取执行」；CLI 复核 `task FLOW-012`：ready→可执行、文档 `docs/workflow/tasks/FLOW-012.md`、状态行一致。
  - 喵懂（cat-ai-assistant）：42 项、推荐 `CLINIC-GENUI-APPETITE-001`；审查交接短句（`LIVE-001`，`docs/CURRENT_SPRINT.md` 第 106 行，文档 `docs/design-v1/LIVE-001_RUN_READY.md` 在位）；CLI 复核 `task LIVE-001`：REVIEW→待审查、文档路径一致。
  - 两仓 `snapshot` 均在业务仓外生成（`/tmp/h018/`），业务仓零写入。
- 打开方式与复现：
  ```bash
  cd /path/to/ai-harness
  node harness.ts --root tests/fixtures/mini snapshot > /tmp/mini.snapshot.json
  node harness.ts --root /path/to/project snapshot > /tmp/project.snapshot.json
  open viewer/index.html   # 或浏览器直接打开；选择上述 JSON（可多选）
  ```
  自动化验证走 `python3 -m http.server 8918 --bind 127.0.0.1` + `http://127.0.0.1:8918/viewer/index.html`（页面本身零网络请求，离线等价）。
- 截图（`docs/tasks/assets/`，桌面 1440×900 / 窄视口 390×844，均已目视核验）：`h018-desktop-mini-board.png`（看板全景）、`h018-desktop-t002-handoff.png`（执行交接）、`h018-desktop-miaodong-live001-review.png`（喵懂审查交接）、`h018-desktop-errors-markers.png`（三种导入错误 + 标记字符原样显示）、`h018-narrow-mini-board.png`、`h018-narrow-t002-handoff.png`（窄视口单列 + 整行宽复制按钮）。
- 实际浏览器：ZCode 内置浏览器（IAB，Chromium 内核），桌面 1440×900 与 390×844 视口。未验项：①`file://` 双击直开未在自动化中直接执行（IAB 不支持 file: 导航）——按「经典脚本 + 相对资源 + 零 fetch」构造保证，建议人工双击复核；②剪贴板「已复制 ✓」分支在 IAB 后台 guest 因无用户激活被 `NotAllowedError` 拒绝，成功分支以 stub 注入验证（按钮文案、短句原文、复位计时均符合），真实用户点击预期可用；③`fullPage` 截图在 IAB 超时，以滚动定位的视口截图替代；④Windows/Linux 浏览器未验。
- 开发中修正：项目切换时重置筛选（原实现保留上一项目关键词会让新项目首屏呈现「筛选无匹配」误导）。
