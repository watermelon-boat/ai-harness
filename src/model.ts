// 状态分类、依赖解析（含环检测）、模型路由与「下一项推荐」。
// 授权硬边界：pendingAuth（proposed）状态的任务在任何情况下不得被推荐为可执行。

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import type { DepState, HarnessConfig, ModelRec, ModelRouteRule, QueueDoc, StatusCategory, StatusRules, TaskRow, TaskView } from './types.ts';
import { HarnessError } from './types.ts';
import { extractDocStatus } from './taskdoc.ts';
import { DEFAULT_MODEL_ROUTING } from './config.ts';

export function categorize(status: string, rules: StatusRules): StatusCategory {
  // 授权硬边界优先（P2-3）：pendingAuth 判定放最前——即便配置把同一状态误登记进多个分组
  // （loadConfig 已拒绝重叠，此处是纵深防御），授权判定也压过一切可执行/完成分类。
  if (rules.pendingAuth.includes(status)) return 'pendingAuth';
  if (rules.done.includes(status)) return 'done';
  if (rules.reviewable.includes(status)) return 'reviewPending';
  if (rules.executable.includes(status)) return 'executable';
  if (rules.inProgress.includes(status)) return 'inProgress';
  if (rules.blocked.includes(status)) return 'blocked';
  return 'unknown';
}

export const CATEGORY_LABEL: Record<StatusCategory, string> = {
  done: '已完成',
  reviewPending: '待审查',
  executable: '可执行',
  inProgress: '进行中',
  pendingAuth: '待授权',
  blocked: '阻塞',
  unknown: '未知状态',
};

/** 依赖图环检测：返回处于环上的任务 ID 集合。 */
function findCycleIds(tasks: TaskRow[]): Set<string> {
  const color = new Map<string, number>(); // 0=未访 1=在栈 2=完成
  const inCycle = new Set<string>();
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const dfs = (id: string, stack: string[]): void => {
    color.set(id, 1);
    stack.push(id);
    for (const dep of byId.get(id)?.deps ?? []) {
      if (!byId.has(dep)) continue;
      const c = color.get(dep) ?? 0;
      if (c === 1) {
        // dep 在当前栈上 → 栈中自 dep 起构成环。
        const at = stack.indexOf(dep);
        for (let i = at; i < stack.length; i++) inCycle.add(stack[i]);
      } else if (c === 0) {
        dfs(dep, stack);
      }
    }
    stack.pop();
    color.set(id, 2);
  };
  for (const t of tasks) {
    if ((color.get(t.id) ?? 0) === 0) dfs(t.id, []);
  }
  return inCycle;
}

/** 读文档「- 状态：」行做交叉核对（读取失败只降级不阻断 status/next）。 */
function loadDocStatus(absPath: string): string | null {
  try {
    if (!existsSync(absPath)) return null;
    const body = readFileSync(absPath, 'utf8');
    return extractDocStatus(body);
  } catch {
    return null;
  }
}

/** 组装任务全景视图（含依赖状态、文档核对、阻塞原因）。 */
export function buildViews(queue: QueueDoc, cfg: HarnessConfig): TaskView[] {
  const byId = new Map(queue.tasks.map((t) => [t.id, t]));
  const cycleIds = findCycleIds(queue.tasks);
  return queue.tasks.map((row) => {
    const category = categorize(row.status, cfg.statuses);
    const statusUnknown = !cfg.statuses.known.includes(row.status);
    const depStates: DepState[] = row.deps.map((dep) => {
      const depRow = byId.get(dep);
      const depCategory = depRow ? categorize(depRow.status, cfg.statuses) : 'unknown';
      return {
        id: dep,
        status: depRow ? depRow.status : '（不在队列）',
        category: depCategory,
        ok: depCategory === 'done',
        missing: !depRow,
      };
    });
    const depsOk = depStates.every((d) => d.ok);
    const depCycle = cycleIds.has(row.id);
    // 队列行内链接按 markdown 语义相对「队列文件所在目录」解析；不存在时退回根相对（两种写法都兼容）。
    // 无链接时回退 tasksDir/<id>.md（根相对）。
    const docPath = row.taskDocPath
      ? relative(
          cfg.root,
          (() => {
            const byQueue = resolve(dirname(queue.sourcePath), row.taskDocPath as string);
            const byRoot = resolve(cfg.root, row.taskDocPath as string);
            if (existsSync(byQueue)) return byQueue;
            return existsSync(byRoot) ? byRoot : byQueue; // 都不存在时按 markdown 语义报错
          })(),
        )
      : join(cfg.tasksDir, `${row.id}.md`);
    const docAbs = resolve(cfg.root, docPath);
    const docExists = existsSync(docAbs);
    const docStatus = loadDocStatus(docAbs);
    const statusConflict = docStatus !== null && docStatus !== row.status;

    let blocker: string | null = null;
    if (statusUnknown) blocker = `未知状态「${row.statusRaw || row.status}」：不在配置 statuses.known 中，需人工核对（不猜测、不推荐）`;
    else if (category === 'pendingAuth') blocker = `待授权（${row.status}）：未获用户批准，不得推荐执行`;
    else if (category === 'blocked') blocker = `阻塞（${row.status}）：解锁条件见任务文档`;
    else if (category === 'inProgress') blocker = '进行中：已由执行者领取，等待交付';
    else if (category === 'reviewPending') blocker = '待审查/复核：下一步归独立审查者或 GPT/用户';
    else if (category === 'executable') {
      if (depCycle) blocker = '依赖成环：与依赖任务互相等待，需人工拆解';
      else if (row.depParseError) blocker = `依赖字段异常：${row.depParseError}`;
      else if (!depsOk) blocker = `依赖未完成：${depStates.filter((d) => !d.ok).map((d) => `${d.id}（${d.status}）`).join('、')}`;
    }
    return { row, category, statusUnknown, depStates, depsOk, depCycle, docPath, docExists, docStatus, statusConflict, blocker };
  });
}

/** 全部就绪（可执行且依赖完成、无环、依赖字段无异常）。 */
export function isActionable(view: TaskView): boolean {
  return view.category === 'executable' && view.depsOk && !view.depCycle && !view.row.depParseError;
}

/** 路由规则 → ModelRec（HARNESS-006：规则来自配置 modelRouting，加载期已校验）。 */
function ruleToRec(rule: ModelRouteRule): ModelRec {
  return { channel: rule.channel, model: rule.model, app: rule.app, kind: rule.kind, duty: rule.duty };
}

/** 「角色 / 应用」单元格 → 模型分工 + 通道（AI_WORKFLOW §2；匹配顺序即优先级；规则走配置，缺省内置）。
 * cfg 省略时用内置路由（等价 M3 行为）——既有调用方/测试零迁移。 */
export function resolveModel(role: string, cfg?: Pick<HarnessConfig, 'modelRouting'>): ModelRec {
  const routing = cfg?.modelRouting ?? DEFAULT_MODEL_ROUTING;
  for (const rule of routing.rules) {
    // 配置加载期已编译校验；此处防御性 fail-closed（坏正则属配置错误，不静默跳过）。
    let re: RegExp;
    try {
      re = new RegExp(rule.rolePattern, 'i');
    } catch (e) {
      throw new HarnessError('CONFIG_INVALID', `modelRouting 规则 /${rule.rolePattern}/ 不是合法正则（${(e as Error).message}）`);
    }
    if (rule.rolePattern.trim() && re.test(role)) return ruleToRec(rule);
  }
  return ruleToRec(routing.fallback);
}

/** 审查任务固定路由（协议 §2：审查归 Qwen4-Max / OpenCode，终验归 GPT/用户；走配置可覆盖）。 */
export function reviewerModelOf(cfg?: Pick<HarnessConfig, 'modelRouting'>): ModelRec {
  return ruleToRec((cfg?.modelRouting ?? DEFAULT_MODEL_ROUTING).reviewer);
}

export const REVIEWER_MODEL: ModelRec = reviewerModelOf();

export type NextResult =
  | { type: 'execute'; view: TaskView; model: ModelRec; alternatives: TaskView[] }
  | {
      type: 'none';
      reviewPending: TaskView[];
      pendingAuth: TaskView[];
      depBlocked: TaskView[];
      doing: TaskView[];
      blocked: TaskView[];
      unknown: TaskView[];
    };

/** 推荐下一项：可执行（授权+依赖满足）里取优先级最高、次按队列顺序。cfg 供路由解析（省略用内置）。 */
export function nextAction(views: TaskView[], cfg?: HarnessConfig): NextResult {
  const actionable = views.filter(isActionable);
  if (actionable.length > 0) {
    const sorted = [...actionable].sort((a, b) => a.row.priorityRank - b.row.priorityRank || a.row.queueLine - b.row.queueLine);
    const best = sorted[0];
    return { type: 'execute', view: best, model: resolveModel(best.row.role, cfg), alternatives: sorted.slice(1) };
  }
  const pick = (cat: StatusCategory): TaskView[] => views.filter((v) => v.category === cat);
  return {
    type: 'none',
    reviewPending: pick('reviewPending'),
    pendingAuth: pick('pendingAuth'),
    depBlocked: views.filter((v) => v.category === 'executable' && !isActionable(v)),
    doing: pick('inProgress'),
    blocked: pick('blocked'),
    unknown: pick('unknown'),
  };
}
