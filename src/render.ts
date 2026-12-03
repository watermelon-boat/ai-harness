// status / next / task / providers / dispatch 只读视图的文本渲染（纯函数：组字符串，不打印）。

import type { HarnessConfig, ProviderAuth, ProviderConfig, QueueDoc, TaskView } from './types.ts';
import { CATEGORY_LABEL, isActionable, type NextResult } from './model.ts';
import { DEFAULT_CONFIG, isCommandWordAmbiguous, isEqualsExpansionWord } from './config.ts';
import type { TaskDoc } from './taskdoc.ts';
import type { DispatchOutcome } from './dispatch.ts';
import { EXECUTABLE_ADAPTERS } from './dispatch.ts';

const CATEGORY_MARK: Record<string, string> = {
  done: '✅',
  reviewPending: '🔍',
  executable: '▶️',
  inProgress: '🔨',
  pendingAuth: '🔒',
  blocked: '⏸️',
  unknown: '⚠️',
};

function depsText(view: TaskView): string {
  if (view.row.deps.length === 0) return '无';
  return view.depStates.map((d) => `${d.id}:${d.ok ? '✓' : d.status}`).join(' ');
}

/** 队列 intro/footer 中含「进度」且形如 a/b 的行（整体进度口径，原样引用不重算）。 */
function progressLines(queue: QueueDoc): string[] {
  return [...queue.intro, ...queue.footer].filter((l) => /进度/.test(l) && /\d+\s*\/\s*\d+/.test(l));
}

export function renderStatus(queue: QueueDoc, views: TaskView[], cfg: HarnessConfig): string {
  const out: string[] = [];
  out.push(`${queue.title ?? cfg.project + ' · 协作队列'} —— harness 只读汇总`);
  out.push(`事实源：${cfg.queuePath}（TASK_QUEUE.md 为唯一状态真源，本命令不写任何文件）`);
  out.push('');
  out.push('## 队列快照');
  const snapshot = queue.intro.filter((l) => !/进度/.test(l) || !/\d+\s*\/\s*\d+/.test(l));
  for (const l of snapshot.slice(0, 6)) out.push(`- ${l}`);
  const prog = progressLines(queue);
  for (const l of prog) out.push(`- 整体进度（引自队列）：${l}`);
  if (snapshot.length === 0 && prog.length === 0) out.push('- （队列无快照说明）');
  out.push('');
  out.push(`## 任务总览（${views.length}）`);
  for (const v of views) {
    const marks: string[] = [];
    if (v.statusConflict) marks.push(`⚠文档状态冲突(${v.docStatus})`);
    if (!v.docExists) marks.push('⚠任务文档缺失');
    if (v.depCycle) marks.push('⚠依赖成环');
    if (v.row.depParseError) marks.push('⚠依赖字段异常');
    const tag = marks.length > 0 ? `  ${marks.join(' ')}` : '';
    out.push(
      `  ${CATEGORY_MARK[v.category] ?? '·'} ${v.row.id}  ${v.row.priority || 'P?'}  ${v.row.role || '—'}  → ${v.row.status}` +
        `  依赖:${depsText(v)}${tag}`,
    );
  }
  out.push('');
  const by = (cat: string): TaskView[] => views.filter((v) => v.category === cat);
  const ids = (vs: TaskView[]): string => (vs.length > 0 ? vs.map((v) => v.row.id).join('、') : '0');
  const actionable = views.filter(isActionable);
  out.push('## 分类汇总');
  out.push(`- 待授权（proposed）：${ids(by('pendingAuth'))}`);
  out.push(`- 进行中（doing）：${ids(by('inProgress'))}`);
  out.push(`- 待审查（${cfg.statuses.reviewable.join('/')}）：${ids(by('reviewPending'))}`);
  out.push(`- 可执行且依赖就绪（${cfg.statuses.executable.join('/')}）：${ids(actionable)}${by('executable').length !== actionable.length ? `（另有 ${by('executable').length - actionable.length} 项依赖未完成/成环）` : ''}`);
  out.push(`- 阻塞（blocked）：${ids(by('blocked'))}`);
  out.push(`- 已完成（${cfg.statuses.done.join('/')}）：${ids(by('done'))}`);
  out.push(`- 未知状态：${ids(by('unknown'))}`);
  out.push('');
  out.push('## 阻塞与待决事项');
  const issues: string[] = [];
  for (const v of views) {
    if (v.statusUnknown) issues.push(`- ⚠ ${v.row.id}：${v.blocker}`);
    else if (v.statusConflict) issues.push(`- ⚠ ${v.row.id}：任务文档状态「${v.docStatus}」与队列「${v.row.status}」不一致——以队列为准，请人工核对后修正文档`);
    if (!v.docExists) issues.push(`- ⚠ ${v.row.id}：任务文档缺失（${v.docPath}）——task/prompt/review 命令将拒绝该任务`);
    if (v.depCycle) issues.push(`- ⚠ ${v.row.id}：依赖成环，需人工拆解`);
    if (v.category === 'pendingAuth') issues.push(`- 🔒 ${v.row.id}：待授权（proposed）——未获用户批准不得执行；依赖 ${depsText(v)}`);
    if (v.category === 'blocked') issues.push(`- ⏸️ ${v.row.id}：阻塞——解锁条件见任务文档`);
  }
  for (const w of queue.warnings) issues.push(`- ⚠ 队列解析警告：${w}`);
  if (issues.length === 0) out.push('- 无（各任务状态明确，无冲突/缺失）');
  else out.push(...issues);
  out.push('');
  out.push('下一步：`harness next` 查看推荐；`harness prompt <ID>` 生成执行提示词。');
  return out.join('\n');
}

export function renderNext(result: NextResult, cfg: HarnessConfig): string {
  const out: string[] = [];
  if (result.type === 'execute') {
    const v = result.view;
    out.push(`▶️ 推荐执行：${v.row.id}（${v.row.priority || 'P?'} · ${result.model.model} / ${result.model.app}）`);
    out.push('');
    out.push(`- 职责匹配：${result.model.duty}`);
    out.push(`- 状态：${v.row.status}（已授权、依赖全部 accepted）`);
    out.push(`- 依赖：${depsText(v)}`);
    out.push(`- 任务：${v.row.summary || '—'}`);
    if (v.statusConflict) out.push(`- ⚠ 任务文档状态「${v.docStatus}」与队列「${v.row.status}」不一致，以队列为准，开工前先核对`);
    if (!v.docExists) out.push(`- ⚠ 任务文档缺失（${v.docPath}）`);
    out.push('');
    out.push('生成执行提示词：');
    out.push(`  harness prompt ${v.row.id}`);
    if (result.alternatives.length > 0) {
      out.push('');
      out.push(`备选（同优先级较低/顺序靠后）：${result.alternatives.map((a) => `${a.row.id}（${a.row.priority}）`).join('、')}`);
    }
    return out.join('\n');
  }
  out.push('当前没有可执行任务（须同时满足：已授权 + 依赖全部 accepted）。');
  out.push('');
  const sections: string[] = [];
  if (result.reviewPending.length > 0) {
    const rv = cfg.modelRouting.reviewer;
    const lines = result.reviewPending.map((v) => `  - ${v.row.id}（${v.row.status}）→ 建议独立审查（${rv.model} / ${rv.app}）或 GPT/用户终验：harness review ${v.row.id}`);
    sections.push(['最接近的下一步：待审查/复核', ...lines].join('\n'));
  }
  if (result.pendingAuth.length > 0) {
    const lines = result.pendingAuth.map(
      (v) => `  - ${v.row.id}（依赖 ${depsText(v)}）→ 等待用户/GPT 批准；harness 不推荐未授权任务为可执行`,
    );
    sections.push(['待授权（不可执行）', ...lines].join('\n'));
  }
  if (result.depBlocked.length > 0) {
    const lines = result.depBlocked.map((v) => `  - ${v.row.id}（${v.row.status}）→ ${v.blocker}`);
    sections.push(['已授权但依赖未就绪', ...lines].join('\n'));
  }
  if (result.doing.length > 0) {
    const lines = result.doing.map((v) => `  - ${v.row.id} → 等待执行者交付（交付后转 review）`);
    sections.push(['进行中', ...lines].join('\n'));
  }
  if (result.blocked.length > 0) {
    const lines = result.blocked.map((v) => `  - ${v.row.id} → ${v.blocker}`);
    sections.push(['阻塞', ...lines].join('\n'));
  }
  if (result.unknown.length > 0) {
    const lines = result.unknown.map((v) => `  - ${v.row.id} → ${v.blocker}`);
    sections.push(['状态未知（需人工核对）', ...lines].join('\n'));
  }
  out.push(sections.join('\n\n'));
  out.push('');
  out.push(`状态口径：可执行 = ${cfg.statuses.executable.join('/')} 且依赖全部 ${cfg.statuses.done.join('/')}；待授权 = ${cfg.statuses.pendingAuth.join('/')}（永不推荐）。`);
  return out.join('\n');
}

export function renderTask(view: TaskView, doc: TaskDoc | null, cfg: HarnessConfig): string {
  const v = view;
  const out: string[] = [];
  const docTitle = doc?.title?.replace(/^#\s*/, '') ?? '';
  const heading = docTitle.startsWith(v.row.id) ? docTitle : [v.row.id, docTitle].filter(Boolean).join(' · ');
  out.push(`# ${heading}`);
  out.push('');
  out.push('## 队列登记（唯一状态事实源）');
  out.push(`- 状态：${v.row.statusRaw || v.row.status}　→　分类：${CATEGORY_LABEL[v.category]}`);
  out.push(`- 优先级：${v.row.priority || '—'}　角色/应用：${v.row.role || '—'}`);
  out.push(`- 依赖：${depsText(v)}`);
  out.push(`- 任务文档：${v.docPath}${v.docExists ? '' : '（⚠ 缺失）'}`);
  if (v.docStatus !== null) out.push(`- 文档状态行：${v.docStatus}${v.statusConflict ? '　⚠ 与队列不一致——以队列为准' : '（一致）'}`);
  if (v.blocker) out.push(`- 推进阻塞：${v.blocker}`);
  out.push('');
  if (!doc) {
    out.push(`⚠ 任务文档缺失：${v.docPath}。队列行仅有摘要：「${v.row.summary}」。`);
    out.push(`请先创建任务文档（参照 ${cfg.templateDoc}），或修正队列行内链接。`);
    return out.join('\n');
  }
  out.push(`## 任务文档全文（${v.docPath}）`);
  out.push('');
  out.push(doc.body.trimEnd());
  return out.join('\n');
}

// ---- HARNESS-006：providers / dispatch 视图 ----

const AUTH_LABEL: Record<ProviderAuth, string> = {
  none: '无需',
  confirmed: '✅ 已确认',
  unconfirmed: '⚠️ 待确认',
};

/** 通道可调度性标记（providers 展示与审批要求的单源推导）。 */
function schedulabilityOf(p: ProviderConfig): string {
  if (p.auth === 'unconfirmed') return '⛔ 不可用（授权待确认）';
  if (p.adapter === 'none') return '⛔ 不入调度（本轮无适配器）';
  if (p.adapter === 'mock') return '✅ 可执行（--run，本轮唯一）';
  if (p.adapter === 'opencode-glm') return '⏸ 仅生成调用计划（本轮不执行）';
  return '👤 人工接续';
}

// ---- HARNESS-008-R1 · F2：命令计划展示校验（逐元素 quoting） ----
// config 层已把 command/modelRef 收紧为单词元并拒绝命令首位歧义词（保留字/NAME= 赋值形态），
// 但计划 argv 还含适配器注入的占位符（如 <PROMPT_FILE>）与队列来源的任务 ID——展示层不信任任何
// 元素：安全集合外的元素单引号包裹并转义内嵌单引号，保证渲染文本逐元素无歧义、
// 复制回 shell 不改变语义；注入词元若存在必然显形为带引号整体而非裸旗标。
// 首位兜底（F2 复核批）：argv[0] 若是保留字/赋值形态，加引号渲染——引号使 shell 按字面命令名
// 查找而非做语法解析（zshmisc 明文保留字 unless quoted），展示语义不变、首位歧义无处遁形
// （config 加载期已拒绝，此处是展示层独立防线）。
// 引号不中和的内建（R1-R4 复审批）：zsh 前置修饰符 noglob 与 exec/command/builtin/eval/source/.
// 及声明族（config RESISTANT_BUILTIN_WORDS，共用单源）是内建而非保留字——zshmisc PRECOMMAND
// MODIFIERS 明示修饰符除 nocorrect 外都是内建命令，内建不受「保留字引号内不识别」约束，实测
// 'noglob' print 加引号仍吞下一词执行。对这类词渲染层引号**仅提供文本引用**、不构成执行语义
// 保证——真正的防线是 config 加载期拒绝；首位 quoting 仍是防御纵深（歧义显形，不冒充安全词元）。
// 「=」开头词元（R1-R3 复审批）：zsh 在**任意词位**（含参数位与 --model 值位）都做等号展开
// （=printf → /usr/bin/printf，zsh -f 实测），故不限于首位——任意位的 = 开头词元加引号，
// 引号使参数按字面值往返（quoted '=printf' 经 zsh 重新解析仍得字面值，实测）。
// 「%」开头词元（R1-R5 复审批）：命令首位是作业控制 job spec（%99999 实测三 shell 裸词均进 fg
// 路径），引号仅 zsh 可中和、bash/sh 加引号仍走 fg——与引号不中和内建同款边界：首位 quoting 仅
// 提供文本引用（歧义显形），真正防线是 config 加载期拒绝；参数位 % 词元三 shell 实测字面保留、
// 原样渲染不加引号。
const ARGV_SAFE_RE = /^[\w@%+=:,./-]+$/;

function quoteArg(token: string): string {
  return `'${token.split("'").join(`'\\''`)}'`;
}

/** argv → 单行展示文本：安全词元原样，其余逐元素单引号（shlex 同款转义）；首位歧义词与「=」开头词元恒加引号。argv 结构本身不动。 */
export function renderArgv(argv: string[]): string {
  return argv
    .map((a, i) => {
      if (i === 0 && isCommandWordAmbiguous(a)) return quoteArg(a); // 首位语法歧义（保留字/赋值形态）
      if (isEqualsExpansionWord(a)) return quoteArg(a); // zsh 等号展开（任意词位，含参数位）
      return ARGV_SAFE_RE.test(a) ? a : quoteArg(a);
    })
    .join(' ');
}

export function renderProviders(cfg: HarnessConfig): string {
  const out: string[] = [];
  out.push(`${cfg.project} · 模型通道一览 —— harness 只读汇总（M4 调度框架）`);
  out.push('本轮权限边界：仅 mock 可执行（--run）；真实模型调用未开放；未确认授权通道不可调度。');
  out.push('');
  out.push('## 通道注册表（providers · 配置化）');
  for (const [id, p] of Object.entries(cfg.providers)) {
    out.push(`- ${id} · ${p.label}`);
    out.push(`    接入：${p.mode === 'api' ? 'API（官方接口调用计划）' : '人工接续'}　授权：${AUTH_LABEL[p.auth]}　调度：${schedulabilityOf(p)}`);
    if (p.envKeys && p.envKeys.length > 0) {
      const env = p.envKeys.map((k) => `${k}${process.env[k] !== undefined ? ' ✓在场' : ' ⚠未设置'}`).join('、');
      out.push(`    环境变量（仅在场性检查，不读取值）：${env}`);
    }
    out.push(`    说明：${p.note}`);
  }
  out.push('');
  out.push('## 角色路由（modelRouting · 配置化，HARNESS-005 §2 分工）');
  for (const r of cfg.modelRouting.rules) {
    out.push(`  /${r.rolePattern}/i → ${r.channel}（${r.model} · ${r.app}）`);
  }
  out.push(`  审查固定路由 → ${cfg.modelRouting.reviewer.channel}（${cfg.modelRouting.reviewer.model} / ${cfg.modelRouting.reviewer.app}）`);
  out.push(`  兜底 → ${cfg.modelRouting.fallback.channel}（${cfg.modelRouting.fallback.model}）`);
  out.push('');
  out.push('## 审批与护栏（本轮硬约束）');
  out.push(`- dispatch --run 执行白名单 = ${EXECUTABLE_ADAPTERS.join('/')}（代码级硬闸，配置不可放开）；真实模型调用未开放`);
  out.push(`- 未确认订阅授权（auth=unconfirmed）的通道不可调度：${Object.entries(cfg.providers).filter(([, p]) => p.auth === 'unconfirmed').map(([id]) => id).join('、') || '（无）'}`);
  out.push(`- 任务授权锚点（F3）：待授权（${DEFAULT_CONFIG.statuses.pendingAuth.join('/')}）与可调度入口（executable=${DEFAULT_CONFIG.statuses.executable.join('/')} / reviewable=${DEFAULT_CONFIG.statuses.reviewable.join('/')}）均为协议级字面量锚定，协议可调度字面量（${[...DEFAULT_CONFIG.statuses.executable, ...DEFAULT_CONFIG.statuses.reviewable].join('/')}）不得被配置标为待授权——配置变更不会让待授权任务自动获得执行资格、也不会改写队列里的人工授权，可调度资格只能来自用户在 TASK_QUEUE.md 的人工状态流转`);
  out.push('- 仅采用官方支持的接口；不读取/转移登录凭据（环境变量只查在场性）；不启用 --auto 自动批准工具权限');
  out.push('- 不自动重试、不并发、不执行后续任务；不更新 TASK_QUEUE；不自动修改业务代码或发布');
  out.push('');
  out.push('下一步：`harness dispatch <ID>` 生成调度计划（默认 dry-run，不发起模型调用）。');
  return out.join('\n');
}

export function renderDispatch(outcome: DispatchOutcome, view: TaskView): string {
  const { plan, result } = outcome;
  const out: string[] = [];
  out.push(`# 调度计划 · ${plan.taskId}（${result ? 'DRY-RUN · 已模拟执行' : 'DRY-RUN'} · 真实模型调用未发起）`);
  out.push('');
  out.push(`- 任务：${plan.taskId} · ${view.row.summary || '—'}（状态 ${view.row.status} · ${outcome.op === 'review' ? '独立审查' : '执行'}类）`);
  out.push(`- 通道：${outcome.channelId}（${plan.providerLabel}）· 模型：${plan.model} / ${plan.app}`);
  out.push(`- 授权：${AUTH_LABEL[plan.auth]}　接入：${plan.mode === 'api' ? 'API（官方接口调用计划）' : '人工接续'}　工作目录：${plan.cwd}`);
  if (view.statusConflict) out.push(`- ⚠ 任务文档状态「${view.docStatus}」与队列「${view.row.status}」不一致，以队列为准`);
  out.push('');
  if (plan.mode === 'api') {
    out.push('## 命令计划（本轮不执行 · 仅供人工审阅）');
    out.push('');
    out.push(`    ${plan.argv ? renderArgv(plan.argv) : ''}`);
    if (plan.env.length > 0) {
      out.push('');
      for (const e of plan.env) out.push(`- 环境 ${e.key}：${e.present ? '✓ 在场（不读取值）' : '⚠ 未设置'}`);
    }
  } else {
    out.push('## 人工接续步骤');
    out.push('');
    plan.steps.forEach((s, i) => out.push(`${i + 1}. ${s}`));
  }
  out.push('');
  if (plan.notes.length > 0) {
    out.push('## 通道说明与护栏');
    out.push('');
    for (const n of plan.notes) out.push(`- ${n}`);
    out.push('');
  }
  out.push('## 提示词（生成命令与标题预览）');
  out.push('');
  out.push(`- ${plan.promptCommand}`);
  out.push(`- ${plan.promptHeading}`);
  if (result) {
    out.push('');
    out.push('## 模拟执行结果（mock · 本地，无网络无凭据不写文件）');
    out.push('');
    out.push(`- 状态：${result.ok ? 'ok' : 'failed'}`);
    out.push(`- ${result.summary}`);
    for (const n of result.notes) out.push(`- ${n}`);
  }
  return out.join('\n');
}
