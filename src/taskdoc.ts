// 任务文档（docs/workflow/tasks/<ID>.md）读取：详情、状态行交叉核对、证据路径提取。
// 文档不是状态事实源——状态以 TASK_QUEUE.md 为准，不一致时仅告警。

import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { HarnessError } from './types.ts';
import { DEFAULT_REPO_DIRS } from './config.ts';

export interface EvidenceEntry {
  /** 根相对路径（原文形态，未解析） */
  ref: string;
  kind: 'file' | 'dir' | 'missing';
}

export interface TaskDoc {
  id: string;
  /** 绝对路径 */
  absPath: string;
  title: string | null;
  /** 文档「- 状态：」行归一化值；无该行为 null */
  status: string | null;
  /** 全文（提示词组装直接内嵌） */
  body: string;
}

/** 「- 状态：review（待复核）」→ review。 */
export function extractDocStatus(body: string): string | null {
  const m = body.match(/^[-*]\s*状态\s*[：:]\s*([^\n]+)/m);
  if (!m) return null;
  const token = m[1].match(/^[A-Za-z][A-Za-z0-9_-]*/);
  return token ? token[0].toLowerCase() : m[1].trim().split(/[（(，,；;。\s]/)[0] || null;
}

export function loadTaskDoc(absPath: string, id: string): TaskDoc {
  if (!existsSync(absPath)) {
    throw new HarnessError(
      'TASKDOC_MISSING',
      `任务文档不存在：${absPath}。队列行只有摘要——请先按 ${absPath} 创建任务定义（参照 TASK_TEMPLATE），或修正队列行内的链接。`,
    );
  }
  let body: string;
  try {
    body = readFileSync(absPath, 'utf8');
  } catch (e) {
    throw new HarnessError('TASKDOC_UNREADABLE', `任务文档无法读取：${absPath}（${(e as Error).message}）`);
  }
  const titleMatch = body.match(/^#\s+(.+)$/m);
  return {
    id,
    absPath,
    title: titleMatch ? titleMatch[1].trim() : null,
    status: extractDocStatus(body),
    body,
  };
}

// 路径组排除 #：锚点由可选组消化（P2-2 同款修正——否则贪婪组把 #锚点 带进路径致证据误报缺失）。
const MD_LINK = /\[[^\]\n]*\]\(([^)#\s]+)(?:#[^)\s]*)?\)/g;
const BACKTICK = /`([^`\n]+)`/g;
const BARE_PATH = /(^|[\s（(【\[，,；;:'"])((?:[\w.-]+\/)+[\w.@-]+)/g;

const FILE_EXT = /\.(md|log|json|jsonl|ts|tsx|mjs|cjs|js|jsx|css|html|sql|jpg|jpeg|png|webp|svg|gif|txt|csv|ya?ml|sh)$/i;

function looksLikeRepoPath(p: string, repoDirs?: ReadonlySet<string>): boolean {
  if (p.startsWith('~')) return false;
  if (FILE_EXT.test(p)) return true;
  const first = p.split('/')[0];
  return DEFAULT_REPO_DIRS.has(first) || (repoDirs?.has(first) ?? false);
}

/** 从文档正文提取证据/材料路径候选（md 链接、反引号路径、裸路径），并核对存在性。
 * repoDirs：配置追加的项目专属顶层目录（HARNESS-012；缺省仅用通用目录集）。 */
export function extractEvidence(body: string, root: string, maxEntries = 40, repoDirs?: ReadonlySet<string>): EvidenceEntry[] {
  const refs: string[] = [];
  const push = (raw: string, fromLink: boolean): void => {
    let p = raw.trim();
    if (p === '' || /^https?:\/\//i.test(p) || /^mailto:/i.test(p) || p.startsWith('#')) return;
    p = p.replace(/^\.\//, '').replace(/[）)】\]'"，,；;：:。]+$/, '');
    if (!p.includes('/') || p.includes(' ') || p.includes('*') || p.includes('(')) return;
    // 链接是作者显式引用，照单全收；反引号/裸文本命中的缺失项须「像仓库路径」才保留（降噪）。
    if (!fromLink && !looksLikeRepoPath(p, repoDirs)) return;
    if (!refs.includes(p)) refs.push(p);
  };
  for (const m of body.matchAll(MD_LINK)) push(m[1], true);
  for (const m of body.matchAll(BACKTICK)) push(m[1], false);
  for (const m of body.matchAll(BARE_PATH)) push(m[2], false);
  const seen = new Set<string>();
  const out: EvidenceEntry[] = [];
  for (const ref of refs) {
    const abs = resolve(root, ref);
    if (seen.has(abs)) continue;
    seen.add(abs);
    try {
      const st = statSync(abs);
      out.push({ ref, kind: st.isDirectory() ? 'dir' : 'file' });
    } catch {
      if (!looksLikeRepoPath(ref, repoDirs)) continue; // 双保险：清理后不再像路径的缺失项
      out.push({ ref, kind: 'missing' });
    }
    if (out.length >= maxEntries) break;
  }
  // 存在的排前面，缺失的紧随（审查者最需要看见缺口）。
  const rank = (k: EvidenceEntry['kind']): number => (k === 'missing' ? 1 : 0);
  return out.sort((a, b) => rank(a.kind) - rank(b.kind));
}
