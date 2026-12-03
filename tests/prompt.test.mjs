// T-prompt：提示词组装与授权/依赖/审查闸门测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExecPrompt, buildReviewPrompt, entryFor } from '../src/prompt.ts';
import { buildViews, resolveModel, REVIEWER_MODEL } from '../src/model.ts';
import { loadConfig } from '../src/config.ts';
import { loadQueue } from '../src/queue.ts';
import { extractEvidence, extractDocStatus } from '../src/taskdoc.ts';
import { HarnessError } from '../src/types.ts';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const fixturesRoot = fileURLToPath(new URL('./fixtures', import.meta.url));
const miniCfg = loadConfig({ root: join(fixturesRoot, 'mini') });
const miniQueue = loadQueue(miniCfg);
const views = buildViews(miniQueue, miniCfg);
const byId = (id) => views.find((v) => v.row.id === id);

test('buildExecPrompt：T-002 全要素（开场指令/基线/依赖/文档全文/纪律）', () => {
  const text = buildExecPrompt(byId('T-002'), miniQueue, miniCfg, resolveModel(byId('T-002').row.role), false);
  assert.ok(text.includes('# 执行提示词 · T-002（GLM-5.3 Flash / ZCode）'));
  assert.ok(text.includes(entryFor('exec', 'T-002', miniCfg)));
  assert.ok(text.includes('按 WORKFLOW.md 执行 T-002')); // workflowDoc 走配置
  assert.ok(text.includes('T-001 · ✓ accepted'));
  assert.ok(text.includes('用户授权范围：2026-11-22 用户批准开工')); // 文档全文内嵌
  assert.ok(text.includes('不合并、不推送、不发布'));
  assert.ok(!text.includes('--force')); // 未强制时不应出现 force 字样
});

test('buildExecPrompt：proposed 任务拒绝，--force 也不可越过授权', () => {
  assert.throws(() => buildExecPrompt(byId('T-005'), miniQueue, miniCfg, resolveModel('GPT'), false), (e) => e.code === 'TASK_NOT_AUTHORIZED');
  assert.throws(() => buildExecPrompt(byId('T-005'), miniQueue, miniCfg, resolveModel('GPT'), true), (e) => e.code === 'TASK_NOT_AUTHORIZED');
});

test('buildExecPrompt：授权判定查配置 pendingAuth 成员资格，不依赖硬编码字面量（P2-3 回归）', () => {
  // 伪造 category=executable 但 status 在配置 pendingAuth 集中的视图（绕过 categorize 的假设路径）。
  const base = byId('T-002');
  const forged = {
    ...base,
    row: { ...base.row, status: 'proposed', statusRaw: 'proposed' },
    category: 'executable',
    statusUnknown: false,
    blocker: null,
  };
  assert.throws(() => buildExecPrompt(forged, miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), false), (e) => e.code === 'TASK_NOT_AUTHORIZED');
  assert.throws(() => buildExecPrompt(forged, miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), true), (e) => e.code === 'TASK_NOT_AUTHORIZED');
});

test('buildExecPrompt：依赖未 accepted 默认拒绝，--force 放行并带警示', () => {
  assert.throws(() => buildExecPrompt(byId('T-003'), miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), false), (e) => e.code === 'TASK_DEPS_INCOMPLETE');
  const text = buildExecPrompt(byId('T-003'), miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), true);
  assert.ok(text.includes('--force'));
  assert.ok(text.includes('未 accepted 依赖'));
});

test('buildExecPrompt：依赖字段异常 → TASK_DEPS_INVALID，--force 不可越过（P2-4 回归）', () => {
  // T-010：ready、依赖 t-002（笔误）——数据错误不属授权范畴，force 同样拒绝。
  assert.throws(() => buildExecPrompt(byId('T-010'), miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), false), (e) => e.code === 'TASK_DEPS_INVALID');
  assert.throws(() => buildExecPrompt(byId('T-010'), miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), true), (e) => e.code === 'TASK_DEPS_INVALID');
  assert.throws(() => buildExecPrompt(byId('T-011'), miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), true), (e) => e.code === 'TASK_DEPS_INVALID');
});

test('buildExecPrompt：依赖成环拒绝，--force 不可越过', () => {
  assert.throws(() => buildExecPrompt(byId('T-101'), miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), false), (e) => e.code === 'TASK_DEPS_INCOMPLETE' || e.code === 'TASK_DEP_CYCLE');
  assert.throws(() => buildExecPrompt(byId('T-101'), miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), true), (e) => e.code === 'TASK_DEP_CYCLE');
});

test('buildExecPrompt：未知状态/非可执行状态拒绝', () => {
  assert.throws(() => buildExecPrompt(byId('T-007'), miniQueue, miniCfg, resolveModel('X'), false), (e) => e.code === 'TASK_STATUS_UNKNOWN');
  assert.throws(() => buildExecPrompt(byId('T-004'), miniQueue, miniCfg, resolveModel('X'), false), (e) => e.code === 'TASK_NOT_EXECUTABLE');
  assert.throws(() => buildExecPrompt(byId('T-006'), miniQueue, miniCfg, resolveModel('X'), false), (e) => e.code === 'TASK_NOT_EXECUTABLE');
});

test('buildExecPrompt：任务文档缺失 → TASKDOC_MISSING（闸门通过后仍拦）', () => {
  // T-009：ready、依赖无、无任务卡——授权/依赖闸门均通过，卡在文档缺失。
  assert.throws(() => buildExecPrompt(byId('T-009'), miniQueue, miniCfg, resolveModel('GLM Flash / ZCode'), false), (e) => e.code === 'TASKDOC_MISSING');
});

test('buildReviewPrompt：T-004 含证据索引与冲突告警', () => {
  const text = buildReviewPrompt(byId('T-004'), miniQueue, miniCfg, REVIEWER_MODEL);
  assert.ok(text.includes('# 独立审查提示词 · T-004（Qwen4-Max / OpenCode）'));
  assert.ok(text.includes(entryFor('review', 'T-004', miniCfg)));
  assert.ok(text.includes('✓ 文件　docs/report.md'));
  assert.ok(text.includes('✗ 缺失　docs/missing.log'));
  // 降噪断言只针对证据索引节（文档全文原样内嵌，自然含分支名字样）。
  const evSection = text.split('## 4. 证据索引')[1]?.split('## 5.')[0] ?? '';
  assert.ok(!evSection.includes('feat/mini-test'));
  assert.ok(text.includes('状态冲突'));
  assert.ok(text.includes('PASS / FAIL / UNVERIFIED'));
});

test('buildReviewPrompt：状态闸门（ready 不可审 / accepted 已完成 / doing 不可审）', () => {
  assert.throws(() => buildReviewPrompt(byId('T-002'), miniQueue, miniCfg, REVIEWER_MODEL), (e) => e.code === 'TASK_NOT_REVIEWABLE');
  assert.throws(() => buildReviewPrompt(byId('T-001'), miniQueue, miniCfg, REVIEWER_MODEL), (e) => e.code === 'TASK_ALREADY_DONE');
  assert.throws(() => buildReviewPrompt(byId('T-006'), miniQueue, miniCfg, REVIEWER_MODEL), (e) => e.code === 'TASK_NOT_REVIEWABLE');
});

test('entryFor：四类入口都引用配置的 workflowDoc', () => {
  for (const kind of ['exec', 'review', 'plan', 'art']) {
    assert.ok(entryFor(kind, 'T-002', miniCfg).includes('WORKFLOW.md'));
  }
});

test('extractEvidence：链接全收、反引号/裸文本降噪、缺失须像仓库路径', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-ev-'));
  try {
    mkdirSync(join(dir, 'docs'), { recursive: true });
    writeFileSync(join(dir, 'docs', 'a.md'), 'x');
    const body = '看 [报告](docs/a.md) 与 `docs/b.md`，分支 `feat/x`，行号 841/1080，另见 docs/c.log 与 `tests/t9`。';
    const ev = extractEvidence(body, dir);
    const refs = ev.map((e) => e.ref);
    assert.ok(refs.includes('docs/a.md'));
    assert.equal(ev.find((e) => e.ref === 'docs/a.md').kind, 'file');
    assert.ok(refs.includes('docs/b.md')); // 带 .md 扩展名的缺失项保留
    assert.equal(ev.find((e) => e.ref === 'docs/b.md').kind, 'missing');
    assert.ok(refs.includes('docs/c.log'));
    assert.ok(refs.includes('tests/t9')); // 已知顶层目录前缀
    assert.ok(!refs.includes('feat/x'));
    assert.ok(!refs.some((r) => /^\d+\/\d+$/.test(r))); // 纯行号被过滤
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extractEvidence：链接锚点剥离后按真实路径核对存在性（P2-2 回归）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-anc-'));
  try {
    mkdirSync(join(dir, 'docs'), { recursive: true });
    writeFileSync(join(dir, 'docs', 'a.md'), 'x');
    // 旧实现把 docs/a.md#结论 整个当路径 → 真实存在的文件被误报缺失
    const ev = extractEvidence('结论见 [报告](docs/a.md#审查) ；另见 [旁证](docs/gone.md#附表)。', dir);
    assert.deepEqual(ev.map((e) => e.ref), ['docs/a.md', 'docs/gone.md']);
    assert.equal(ev.find((e) => e.ref === 'docs/a.md').kind, 'file');
    assert.equal(ev.find((e) => e.ref === 'docs/gone.md').kind, 'missing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// HARNESS-012 解耦：源码通用目录集不含任何具体项目目录；项目专属目录经配置 repoDirs 追加。
test('extractEvidence：repoDirs 追加项目专属顶层目录；不传则按通用缺省集过滤', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-evrd-'));
  try {
    mkdirSync(join(dir, 'pkg-src'), { recursive: true });
    writeFileSync(join(dir, 'pkg-src', 'real'), 'x');
    // 无扩展名路径才会走到「顶层目录集」判定（带扩展名的缺失项恒保留，与目录集无关）；
    // 存在项走 markdown 链接（链接是作者显式引用，照单全收），缺失项走反引号（受降噪过滤）。
    const body = '见 [实现](pkg-src/real)；另见 `pkg-src/gone`。';
    // 缺省（不传 repoDirs）：pkg-src 不在通用缺省集 → 缺失项被降噪过滤（存在项不受影响）
    const evDefault = extractEvidence(body, dir);
    assert.ok(evDefault.some((e) => e.ref === 'pkg-src/real' && e.kind === 'file'));
    assert.ok(!evDefault.some((e) => e.ref === 'pkg-src/gone'));
    // 传 repoDirs：pkg-src 认作仓库路径 → 缺失项保留（审查者需要看见缺口）
    const evCfg = extractEvidence(body, dir, 40, new Set(['pkg-src']));
    assert.ok(evCfg.some((e) => e.ref === 'pkg-src/gone' && e.kind === 'missing'));
    assert.ok(evCfg.some((e) => e.ref === 'pkg-src/real' && e.kind === 'file'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extractDocStatus：- 状态：行归一化', () => {
  assert.equal(extractDocStatus('- 状态：review（待复核）；优先级 P0'), 'review');
  assert.equal(extractDocStatus('- 状态: Fix-Done'), 'fix-done');
  assert.equal(extractDocStatus('没有状态行'), null);
});

test('HarnessError 可被 instanceof 捕获（闸门统一出口）', () => {
  try {
    buildExecPrompt(byId('T-005'), miniQueue, miniCfg, resolveModel('GPT'), false);
    assert.fail('应当抛错');
  } catch (e) {
    assert.ok(e instanceof HarnessError);
  }
});
