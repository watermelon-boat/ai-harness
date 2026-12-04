// HARNESS-017：可视化协作台 JSON 快照（v1 契约）投影。
// 严格字段白名单：仅投影现有只读视图与推荐结果，不附加原始配置、任务全文、提示词、调度命令或环境变量。

import { isAbsolute, relative, resolve, sep } from 'node:path';
import { isActionable, nextAction } from './model.ts';
import type {
  HarnessConfig,
  QueueDoc,
  SnapshotDependency,
  SnapshotDiagnosticCode,
  SnapshotNext,
  SnapshotTask,
  SnapshotV1,
  TaskView,
} from './types.ts';

/**
 * 将路径规范为项目根内相对路径（统一使用 `/` 分隔符）；
 * 若路径位于项目根外，或含无法按 `/` 分隔约定无损表示的字面反斜杠（如 POSIX 文件名中的 `\`），返回 null。
 */
export function toRootRelativePath(root: string, targetPath: string): string | null {
  const absRoot = resolve(root);
  const absTarget = resolve(absRoot, targetPath);
  const rel = relative(absRoot, absTarget);
  if (!rel || rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) {
    return null;
  }
  // 只把平台真实路径分隔符（win32 的 `\`）归一为 `/`；
  // POSIX 文件名允许字面 `\`，改写会让快照指到另一位置——此时按契约返回 null。
  const normalized = rel.replaceAll(sep, '/');
  if (normalized.includes('\\')) {
    return null;
  }
  return normalized;
}

function projectDiagnosticCodes(view: TaskView): SnapshotDiagnosticCode[] {
  const codes: SnapshotDiagnosticCode[] = [];
  if (view.statusUnknown) codes.push('TASK_STATUS_UNKNOWN');
  if (!view.docExists) codes.push('TASKDOC_MISSING');
  if (view.statusConflict) codes.push('TASKDOC_STATUS_CONFLICT');
  if (view.depCycle) codes.push('TASK_DEP_CYCLE');
  if (view.row.depParseError) codes.push('TASK_DEPS_INVALID');
  return codes;
}

function projectTask(view: TaskView, cfg: HarnessConfig): SnapshotTask {
  const dependencies: SnapshotDependency[] = view.depStates.map((d) => ({
    id: d.id,
    status: d.status,
    category: d.category,
    ok: d.ok,
    missing: d.missing,
  }));

  return {
    id: view.row.id,
    status: view.row.status,
    statusRaw: view.row.statusRaw,
    category: view.category,
    priority: view.row.priority,
    role: view.row.role,
    summary: view.row.summary,
    queueLine: view.row.queueLine,
    queueReady: isActionable(view),
    blocker: view.blocker,
    dependencies,
    document: {
      path: toRootRelativePath(cfg.root, view.docPath),
      exists: view.docExists,
      statusConflict: view.statusConflict,
    },
    diagnosticCodes: projectDiagnosticCodes(view),
  };
}

/** 从现有队列文档、任务视图与配置组装 v1 JSON 快照。 */
export function buildSnapshot(queue: QueueDoc, views: TaskView[], cfg: HarnessConfig, now: Date = new Date()): SnapshotV1 {
  const nextRes = nextAction(views, cfg);
  const next: SnapshotNext =
    nextRes.type === 'execute'
      ? {
          kind: 'execute',
          taskId: nextRes.view.row.id,
          model: {
            channel: nextRes.model.channel,
            model: nextRes.model.model,
            app: nextRes.model.app,
            kind: nextRes.model.kind,
            duty: nextRes.model.duty,
          },
          alternativeIds: nextRes.alternatives.map((v) => v.row.id),
        }
      : { kind: 'none' };

  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    project: {
      name: cfg.project,
      queuePath: toRootRelativePath(cfg.root, queue.sourcePath),
    },
    tasks: views.map((v) => projectTask(v, cfg)),
    next,
    warnings: [...queue.warnings],
  };
}
