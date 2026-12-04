// TASK_QUEUE.md 解析器——唯一状态事实源的读侧。
// 表格契约：首列为 ID 的 markdown 表，列为 ID/优先级/角色/状态/依赖/任务（名称可用「任务/产出」等变体）。

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HarnessError, type HarnessConfig, type QueueDoc, type TaskRow } from './types.ts';
import { safeRegExp } from './config.ts';

/** 按 | 切单元格，支持 \| 转义；剥掉首尾外框空单元格。 */
function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && line[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '|') {
      cells.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur);
  if (cells.length > 0 && cells[0].trim() === '') cells.shift();
  if (cells.length > 0 && cells[cells.length - 1].trim() === '') cells.pop();
  return cells.map((c) => c.trim());
}

function isSeparatorRow(line: string): boolean {
  if (!line.startsWith('|')) return false;
  const cells = splitRow(line);
  if (cells.length === 0) return false;
  return cells.every((c) => /^:?-{3,}:?$/.test(c));
}

/** 归一化状态：取首个 ASCII 词元（字母/数字/-/_）并小写；取不到则保留原文（将归类 unknown）。 */
export function normalizeStatus(cell: string): string {
  const m = cell.match(/^[ \t]*([A-Za-z][A-Za-z0-9_-]*)/);
  if (m) return m[1].toLowerCase();
  return cell.trim();
}

export interface DepsParseResult {
  /** 符合 idPattern 的依赖 ID */
  ids: string[];
  /** 形似任务 ID（字母-数字，如 a-001）但不符合 idPattern 的词元——依赖闸门据此拒绝 */
  suspicious: string[];
  /** 单元格非「无/空」却未解析出任何任务 ID */
  unparsed: boolean;
}

/** 依赖单元格解析：「无」/空 → 全空；支持逗号/顿号/分号/斜杠/空白分隔。
 * 非法词元不再静默丢弃（P2-4）：形似 ID 但不符合 idPattern 的词元进 suspicious，
 * 非空却零解析 → unparsed——两者都让依赖闸门 fail-closed 拒绝该任务。 */
export function parseDeps(cell: string, idRe: RegExp): DepsParseResult {
  const trimmed = cell.trim();
  if (trimmed === '' || trimmed === '无' || trimmed === '-' || trimmed === '—') {
    return { ids: [], suspicious: [], unparsed: false };
  }
  const tokens = trimmed
    .split(/[,，、;；/]+|\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  const ids: string[] = [];
  const suspicious: string[] = [];
  for (const t of tokens) {
    if (idRe.test(t)) ids.push(t);
    // 形状启发式：字母-数字连字（a-001 / A-01 / T-001x）= 大概率是笔误的 ID；日期/分支名等不含「字母-数字」不误报。
    else if (/[A-Za-z]-[0-9]/.test(t)) suspicious.push(t);
  }
  return { ids, suspicious, unparsed: ids.length === 0 && tokens.length > 0 };
}

/** 从「任务/产出」单元格提取首个仓库内 markdown 链接目标（根相对；剥离 #锚点）。 */
function extractDocLink(cell: string): string | null {
  // 路径组排除 #，锚点交给可选组：([^)\s]+) 贪婪吞锚点是实测缺陷（P2-2，链接 [卡](a.md#x) 会把锚点带进路径）。
  const m = cell.match(/\[[^\]]*\]\(([^)#\s]+)(?:#[^)\s]*)?\)/);
  if (!m) return null;
  const target = m[1];
  if (/^(https?:|mailto:|#)/i.test(target)) return null;
  return target.replace(/^\.\//, '');
}

/** 单元格纯文本（去掉 markdown 链接语法，保留文字）。 */
function cellText(cell: string): string {
  return cell.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
}

export function parseQueue(text: string, sourcePath: string, cfg: HarnessConfig): QueueDoc {
  const lines = text.split(/\r?\n/);
  const idRe = safeRegExp(cfg.idPattern, 'idPattern');
  const warnings: string[] = [];

  // 1. 定位表头行：以 | 开头且首列为 ID。
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('|')) continue;
    const first = splitRow(line)[0];
    if (first !== undefined && first.toLowerCase() === 'id') {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    throw new HarnessError(
      'QUEUE_PARSE',
      `任务队列 ${sourcePath} 中未找到任务表（需要以「| ID | …」开头且首列为 ID 的 markdown 表格）。` +
        '队列是唯一状态事实源，无法解析即停止——不猜测。',
    );
  }
  const header = splitRow(lines[headerIdx]);
  if (headerIdx + 1 >= lines.length || !isSeparatorRow(lines[headerIdx + 1])) {
    throw new HarnessError('QUEUE_PARSE', `任务队列 ${sourcePath} 第 ${headerIdx + 2} 行应为表头分隔行（|---|---|…）`);
  }

  // 2. 列映射：按表头关键词识别，宽松匹配列名变体。
  const colOf = (pred: (h: string) => boolean): number => header.findIndex(pred);
  const idCol = colOf((h) => h.toLowerCase() === 'id');
  const prioCol = colOf((h) => h.includes('优先'));
  const roleCol = colOf((h) => h.includes('角色') || h.includes('应用'));
  const statusCol = colOf((h) => h.includes('状态'));
  const depCol = colOf((h) => h.includes('依赖'));
  const summaryCol = colOf((h) => h.includes('任务') || h.includes('产出'));
  if (idCol === -1 || statusCol === -1) {
    throw new HarnessError('QUEUE_PARSE', `任务队列 ${sourcePath} 表头缺少 ID 或状态列：${header.join(' | ')}`);
  }

  // 3. 解析数据行。
  const prioRe = safeRegExp(cfg.priorityPattern, 'priorityPattern');
  const tasks: TaskRow[] = [];
  const seen = new Set<string>();
  let tableEnd = headerIdx + 2;
  for (; tableEnd < lines.length && lines[tableEnd].startsWith('|'); tableEnd++) {
    const i = tableEnd;
    const line = lines[i];
    if (isSeparatorRow(line)) continue;
    const cells = splitRow(line);
    const at = (col: number): string => (col >= 0 && col < cells.length ? cells[col] : '');
    const id = at(idCol);
    if (id === '') continue; // 空行残片
    if (!idRe.test(id)) {
      warnings.push(`第 ${i + 1} 行 ID「${id}」不符合 idPattern（${cfg.idPattern}），已跳过`);
      continue;
    }
    if (seen.has(id)) {
      warnings.push(`任务 ID「${id}」在第 ${i + 1} 行重复出现，保留首次定义`);
      continue;
    }
    seen.add(id);
    const prioRaw = at(prioCol);
    const prioMatch = prioRaw.match(prioRe);
    const priorityRank = prioMatch ? Number(prioMatch[1]?.trim() || NaN) : 99;
    if (!Number.isFinite(priorityRank)) {
      throw new HarnessError('CONFIG_INVALID', `任务队列 ${sourcePath} 第 ${i + 1} 行（${id}）：priorityPattern 第 1 个捕获组须提取有限数字`);
    }
    const depRes = parseDeps(at(depCol), idRe);
    // 依赖字段异常：带行号告警 + 挂到行上（依赖闸门据此拒绝推荐/提示词，P2-4）。
    let depParseError: string | null = null;
    if (depRes.suspicious.length > 0) {
      depParseError = `依赖字段含不符合 idPattern（${cfg.idPattern}）的疑似任务 ID：${depRes.suspicious.join('、')}——已忽略且不推荐执行，请人工核对`;
      warnings.push(`第 ${i + 1} 行（${id}）${depParseError}`);
    } else if (depRes.unparsed) {
      depParseError = `依赖单元格「${at(depCol).trim()}」未解析出任何任务 ID——按无依赖处理且不推荐执行，请人工核对`;
      warnings.push(`第 ${i + 1} 行（${id}）${depParseError}`);
    }
    tasks.push({
      id,
      priority: prioRaw,
      priorityRank,
      role: at(roleCol),
      status: normalizeStatus(at(statusCol)),
      statusRaw: at(statusCol),
      deps: depRes.ids,
      depParseError,
      summary: cellText(at(summaryCol === -1 ? cells.length - 1 : summaryCol)),
      taskDocPath: extractDocLink(at(summaryCol === -1 ? cells.length - 1 : summaryCol)),
      queueLine: i + 1,
    });
  }

  if (tasks.length === 0) {
    warnings.push('队列表已找到，但没有任何合法任务行');
  }

  // 4. 表前/表后说明（快照、进度口径、领取纪律）。
  const before = lines.slice(0, headerIdx);
  const titleLine = before.find((l) => /^#\s+/.test(l)) ?? null;
  const intro = before.filter((l) => l.trim() !== '' && !l.startsWith('#'));
  let afterIdx = tableEnd - 1;
  let inAppendixTable = false;
  for (let i = tableEnd; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    if (!line.startsWith('|')) break;
    if (!inAppendixTable && !isSeparatorRow(lines[i + 1] ?? '')) {
      // 空行后的无表头任务行意味着队列被截断。
      const id = splitRow(line)[idCol];
      if (id && idRe.test(id)) {
        throw new HarnessError('QUEUE_PARSE', `任务队列 ${sourcePath} 第 ${tableEnd + 1} 行的空行截断了队列表，第 ${i + 1} 行（${id}）未被纳入。请删除表内空行后重试。`);
      }
    } else {
      inAppendixTable = true;
    }
    afterIdx = i;
  }
  const footer = lines.slice(afterIdx + 1).filter((l) => l.trim() !== '');

  return { title: titleLine ? titleLine.replace(/^#\s+/, '') : null, intro, footer, tasks, warnings, sourcePath };
}

/** 读取并解析队列文件（缺文件/不可读 → 明确报错）。 */
export function loadQueue(cfg: HarnessConfig): QueueDoc {
  const abs = resolve(cfg.root, cfg.queuePath);
  let text: string;
  try {
    text = readFileSync(abs, 'utf8');
  } catch (e) {
    throw new HarnessError(
      'QUEUE_MISSING',
      `未找到任务队列：${abs}（配置 queuePath=${cfg.queuePath}，root=${cfg.root}）。` +
        '请检查 --root/--config 指向，或在队列位置创建 TASK_QUEUE.md。',
    );
  }
  return parseQueue(text, abs, cfg);
}
