// 提示词组装。授权硬边界：
//   - pendingAuth（proposed）任务拒绝生成执行提示词，--force 也不能越过；
//   - --force 仅允许越过「依赖未 accepted」（真实协作中存在用户明示授权跨依赖执行的先例）。

import { resolve } from 'node:path';
import { HarnessError, type HarnessConfig, type ModelRec, type QueueDoc, type TaskView } from './types.ts';
import { loadTaskDoc, extractEvidence } from './taskdoc.ts';

/** AI_WORKFLOW §5 最短入口（路径走配置，适配其他仓库）。 */
export function entryFor(kind: ModelRec['kind'], id: string, cfg: HarnessConfig): string {
  const wf = cfg.workflowDoc;
  switch (kind) {
    case 'exec':
      return `按 ${wf} 执行 ${id}，先核对基线，完成后回传证据和状态。`;
    case 'review':
      return `按 ${wf} 独立审查 ${id}，只读业务代码，给出证据和结论。`;
    case 'plan':
      return `按 ${wf} 规划下一轮，更新任务队列；不实施业务代码。`;
    case 'art':
      return `按 ${wf} 以获批 brief 生产候选素材：调用前确认授权，候选不直接覆盖生产素材。`;
  }
}

/** 执行提示词生成闸门：不可执行/未授权 → 明确报错。 */
function assertPromptable(view: TaskView, force: boolean, cfg: HarnessConfig): void {
  if (view.statusUnknown) {
    throw new HarnessError('TASK_STATUS_UNKNOWN', `${view.row.id} 状态未知（「${view.row.statusRaw}」），拒绝生成执行提示词——请先人工核对队列与配置 statuses.known`);
  }
  // 授权判定双保险（P2-3）：既看分类（categorize 已把 pendingAuth 放最前），也直接查配置
  // pendingAuth 成员资格——不依赖硬编码字面量 'proposed'，自定义待授权状态名同样拦得住。
  if (cfg.statuses.pendingAuth.includes(view.row.status) || view.category === 'pendingAuth') {
    throw new HarnessError(
      'TASK_NOT_AUTHORIZED',
      `${view.row.id} 状态为 ${view.row.status}（待授权）：未获用户批准的任务不得生成执行提示词，--force 亦不可越过授权边界。`,
    );
  }
  if (view.category === 'executable' && view.row.depParseError) {
    throw new HarnessError(
      'TASK_DEPS_INVALID',
      `${view.row.id} 依赖字段异常：${view.row.depParseError}。这是队列数据错误（非授权问题），--force 不能越过；请人工核对依赖单元格后重试。`,
    );
  }
  if (view.category === 'executable' && !view.depsOk && !force) {
    const failed = view.depStates.filter((d) => !d.ok).map((d) => `${d.id}（${d.status}）`).join('、');
    throw new HarnessError(
      'TASK_DEPS_INCOMPLETE',
      `${view.row.id} 依赖未完成：${failed}。如用户已明示授权跨依赖执行，可用 --force 生成（只读操作，不改变任何状态）。`,
    );
  }
  if (view.category === 'executable' && view.depCycle) {
    throw new HarnessError('TASK_DEP_CYCLE', `${view.row.id} 依赖成环：数据错误需人工拆解，--force 不能越过。`);
  }
  if (view.category !== 'executable') {
    throw new HarnessError(
      'TASK_NOT_EXECUTABLE',
      `${view.row.id} 当前状态 ${view.row.status}（${view.category}）不可执行：${view.blocker ?? '详见任务文档'}。`,
    );
  }
}

function depSection(view: TaskView, force: boolean): string {
  if (view.row.deps.length === 0) return '- 无依赖';
  const lines = view.depStates.map((d) => {
    const mark = d.ok ? '✓ accepted' : d.missing ? '✗ 不在队列中' : `✗ ${d.status}（未 accepted）`;
    return `- ${d.id} · ${mark}`;
  });
  if (!view.depsOk && force) {
    lines.push('', '⚠ 本提示词经 --force 生成：存在未 accepted 依赖。仅当用户已明示授权跨依赖执行时使用；否则先补齐依赖验收。');
  }
  return lines.join('\n');
}

export function buildExecPrompt(view: TaskView, queue: QueueDoc, cfg: HarnessConfig, model: ModelRec, force: boolean): string {
  assertPromptable(view, force, cfg);
  const doc = loadTaskDoc(resolve(cfg.root, view.docPath), view.row.id);
  const baseline = [...queue.intro, ...queue.footer].map((l) => `- ${l}`).join('\n');
  return [
    `# 执行提示词 · ${view.row.id}（${model.model} / ${model.app}）`,
    '',
    `> 由 harness 只读生成于 ${new Date().toISOString()}：不自动启动模型、不执行命令、不改状态。`,
    `> 复制到 ${model.app} 在项目根开启会话即可使用。`,
    '',
    '## 1. 开场指令（协作协议最短入口）',
    '',
    entryFor(model.kind, view.row.id, cfg),
    '',
    '## 2. 基线与队列快照（领取前须复核实际 HEAD 与工作区）',
    '',
    baseline || '- （队列无快照说明）',
    '',
    '## 3. 依赖状态',
    '',
    depSection(view, force),
    '',
    `## 4. 任务文档全文（${view.docPath}）`,
    '',
    doc.body.trimEnd(),
    '',
    '---',
    '',
    '## 5. 纪律提醒（只读边界）',
    '',
    `- 先读 AGENTS.md 与 ${cfg.workflowDoc}；工程红线与既有审批优先。`,
    '- harness 不启动模型、不修改任务状态、不执行任何命令；完成后由人工更新 TASK_QUEUE.md。',
    '- 状态流转须走协议（doing → review 等），一次只领一个写入任务。',
    '- 未提交工作树须如实标明 diff 范围，不假称存在 SHA；不合并、不推送、不发布（均须另行授权）',
    view.statusConflict ? `- ⚠ 任务文档状态「${view.docStatus}」与队列「${view.row.status}」不一致，以队列为准，开工前先人工核对` : null,
  ]
    .filter((l): l is string => l !== null)
    .join('\n');
}

/** 审查提示词生成闸门：仅待审查状态可审。 */
function assertReviewable(view: TaskView): void {
  if (view.statusUnknown) {
    throw new HarnessError('TASK_STATUS_UNKNOWN', `${view.row.id} 状态未知（「${view.row.statusRaw}」），拒绝生成审查提示词——请先人工核对`);
  }
  if (view.category === 'done') {
    throw new HarnessError('TASK_ALREADY_DONE', `${view.row.id} 已验收（accepted），无需独立审查。`);
  }
  if (view.category !== 'reviewPending') {
    throw new HarnessError(
      'TASK_NOT_REVIEWABLE',
      `${view.row.id} 当前状态 ${view.row.status}（${view.category}）不可审查：${
        view.category === 'executable' ? '尚未交付，没有可审查的候选' : view.blocker ?? '详见任务文档'
      }。审查入口只对 review / fix-done（或配置 statuses.reviewable）开放。`,
    );
  }
}

export function buildReviewPrompt(view: TaskView, queue: QueueDoc, cfg: HarnessConfig, reviewer: ModelRec): string {
  assertReviewable(view);
  const docAbs = resolve(cfg.root, view.docPath);
  const doc = loadTaskDoc(docAbs, view.row.id);
  const evidence = extractEvidence(doc.body, cfg.root, 40, cfg.repoDirs ? new Set(cfg.repoDirs) : undefined);
  const evLines = evidence.map((e) => {
    const mark = e.kind === 'missing' ? '✗ 缺失' : e.kind === 'dir' ? '✓ 目录' : '✓ 文件';
    return `- ${mark}　${e.ref}`;
  });
  const baseline = [...queue.intro, ...queue.footer].map((l) => `- ${l}`).join('\n');
  return [
    `# 独立审查提示词 · ${view.row.id}（${reviewer.model} / ${reviewer.app}）`,
    '',
    `> 由 harness 只读生成于 ${new Date().toISOString()}：审查者只读业务代码与证据，不修复、不批准上线。`,
    '',
    '## 1. 开场指令（协作协议最短入口）',
    '',
    entryFor('review', view.row.id, cfg),
    '',
    '## 2. 审查对象与状态',
    '',
    `- 任务：${view.row.id} · ${doc.title ?? view.row.summary}`,
    `- 队列状态：${view.row.statusRaw || view.row.status}（第 ${view.row.queueLine} 行，状态以队列为唯一事实源）`,
    view.statusConflict ? `- ⚠ 状态冲突：任务文档写「${view.docStatus}」、队列写「${view.row.status}」——以队列为准，审查前先核实交付口径。` : `- 任务文档状态：${view.docStatus ?? '（未标注）'}（一致）`,
    '',
    '## 3. 基线与队列快照',
    '',
    baseline || '- （队列无快照说明）',
    '',
    '## 4. 证据索引（自动提取自任务文档，存在性已核对——缺失项优先追问）',
    '',
    ...(evLines.length > 0 ? evLines : ['- （文档中未提取到仓库内路径）']),
    '',
    '## 5. 审查要点（协议摘录）',
    '',
    '- 只读核对同一候选与验收条件；逐项给 PASS / FAIL / UNVERIFIED，证据不足明确 UNVERIFIED。',
    '- 缺陷给：严重度、可核验位置、实际现象、建议；不自行修复，不在受审工作树改代码。',
    `- 结论限 accepted / changes_requested / blocked / 待产品终审；需 GPT/用户终验的任务不得由工程测试代替。`,
    `- 报告格式参照 ${cfg.templateDoc}「独立审查」节；审查记录追加到任务文档，勿复制长报告进队列。`,
    '',
    `## 6. 任务文档全文（${view.docPath}）`,
    '',
    doc.body.trimEnd(),
    ''
  ].join('\n');
}
