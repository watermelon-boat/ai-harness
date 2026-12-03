# mini · 任务看板

本看板是 harness 测试夹具：自定义路径（queue/BOARD.md + cards/）+ 自定义 ID 模式（T-###）+ 依赖字段异常（T-010/T-011，测 P2-4 fail-closed）。
进度口径：1/9 已完成。

| ID | 优先级 | 角色 / 应用 | 状态 | 依赖 | 任务/产出 |
|---|---|---|---|---|---|
| T-001 | P1 | GLM / ZCode | accepted | 无 | [地基任务](cards/T-001.md) |
| T-002 | P0 | GLM Flash / ZCode | ready | T-001 | [可执行任务](cards/T-002.md) |
| T-003 | P2 | GLM Flash / ZCode | ready | T-005 | 依赖未就绪（依赖 proposed 任务） |
| T-004 | P1 | Qwen / OpenCode | review | T-001 | [待审查任务](../cards/T-004.md) |
| T-005 | P1 | GPT / ChatGPT | proposed | T-002 | 待授权（故意不建文档，测缺失路径） |
| T-006 | P2 | GLM Flash / ZCode | doing | 无 | 进行中 |
| T-007 | P0 | GLM Flash / ZCode | weird-state | 无 | 未知状态（测 unknown 归类） |
| T-008 | P2 | 火山方舟 | blocked | T-001 | 阻塞任务 |
| T-009 | P9 | GLM Flash / ZCode | ready | 无 | 无卡可执行（测 TASKDOC_MISSING） |
| T-010 | P1 | GLM Flash / ZCode | ready | t-002 | [依赖笔误任务](cards/T-010.md) |
| T-011 | P1 | GLM Flash / ZCode | ready | 见备注（纯散文） | [零解析任务](cards/T-011.md) |
| T-101 | P3 | GLM Flash / ZCode | ready | T-102 | 依赖环 A |
| T-102 | P3 | GLM Flash / ZCode | ready | T-101 | 依赖环 B |

表尾说明：领取记录放任务卡；本看板只维护状态与依赖。
