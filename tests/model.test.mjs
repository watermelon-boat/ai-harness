// T-model：状态分类、依赖解析（含环）、模型路由、next 推荐测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categorize, buildViews, isActionable, nextAction, resolveModel, REVIEWER_MODEL, CATEGORY_LABEL } from '../src/model.ts';
import { loadConfig } from '../src/config.ts';
import { loadQueue } from '../src/queue.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const fixturesRoot = fileURLToPath(new URL('./fixtures', import.meta.url));
const miniCfg = loadConfig({ root: join(fixturesRoot, 'mini') });
const miniViews = buildViews(loadQueue(miniCfg), miniCfg);
const byId = (id) => miniViews.find((v) => v.row.id === id);

test('categorize：全状态分类表', () => {
  const rules = DEFAULT_CONFIG.statuses;
  assert.equal(categorize('accepted', rules), 'done');
  assert.equal(categorize('review', rules), 'reviewPending');
  assert.equal(categorize('fix-done', rules), 'reviewPending');
  assert.equal(categorize('ready', rules), 'executable');
  assert.equal(categorize('changes_requested', rules), 'executable');
  assert.equal(categorize('doing', rules), 'inProgress');
  assert.equal(categorize('proposed', rules), 'pendingAuth');
  assert.equal(categorize('blocked', rules), 'blocked');
  assert.equal(categorize('weird-state', rules), 'unknown');
  assert.equal(CATEGORY_LABEL.pendingAuth, '待授权');
});

test('categorize：状态误登记多分组时 pendingAuth 压过 executable（P2-3 回归纵深）', () => {
  // 正常配置已被 loadConfig 的互斥校验拦下；此处手工构造重叠规则验证判定顺序兜底。
  const rules = {
    ...DEFAULT_CONFIG.statuses,
    executable: [...DEFAULT_CONFIG.statuses.executable, 'draft'],
    pendingAuth: ['proposed', 'draft'],
  };
  assert.equal(categorize('draft', rules), 'pendingAuth');
});

test('buildViews（mini 夹具）：各类任务的判定', () => {
  assert.equal(byId('T-001').category, 'done');
  assert.ok(isActionable(byId('T-002'))); // ready + 依赖 accepted
  assert.equal(byId('T-002').category, 'executable');
  assert.equal(byId('T-003').category, 'executable');
  assert.ok(!byId('T-003').depsOk); // 依赖 T-005（proposed）
  assert.ok(byId('T-003').blocker.includes('依赖未完成'));
  assert.equal(byId('T-005').category, 'pendingAuth');
  assert.ok(byId('T-005').blocker.includes('待授权'));
  assert.equal(byId('T-007').statusUnknown, true);
  assert.equal(byId('T-007').category, 'unknown');
  assert.equal(byId('T-008').category, 'blocked');
  assert.equal(byId('T-006').category, 'inProgress');
});

test('buildViews：依赖环检测（T-101 ↔ T-102）', () => {
  assert.ok(byId('T-101').depCycle && byId('T-102').depCycle);
  assert.ok(byId('T-101').blocker.includes('依赖成环'));
});

test('buildViews：依赖字段异常 → blocker + 不可执行（P2-4 回归）', () => {
  const v10 = byId('T-010');
  assert.ok(v10.row.depParseError.includes('t-002'));
  assert.ok(!isActionable(v10)); // 依赖笔误的任务不得被 next 推荐
  assert.ok(v10.blocker.includes('依赖字段异常'));
  const v11 = byId('T-011');
  assert.ok(v11.row.depParseError.includes('未解析出任何任务 ID'));
  assert.ok(!isActionable(v11));
});

test('buildViews：文档状态冲突以队列为准并告警（T-004 看板 review / 文档 ready）', () => {
  const v = byId('T-004');
  assert.equal(v.row.status, 'review');
  assert.equal(v.docStatus, 'ready');
  assert.ok(v.statusConflict);
});

test('buildViews：缺文档任务标记 docExists=false（T-005 无卡）', () => {
  assert.equal(byId('T-005').docExists, false);
  assert.equal(byId('T-002').docExists, true);
});

test('resolveModel：角色路由（Flash 先于 GLM 匹配）', () => {
  assert.equal(resolveModel('GPT / ChatGPT').model, 'GPT-6.2 Sol');
  assert.equal(resolveModel('GPT / ChatGPT').kind, 'plan');
  assert.equal(resolveModel('Qwen / OpenCode').model, 'Qwen4-Max');
  assert.equal(resolveModel('GLM Flash / ZCode').model, 'GLM-5.3 Flash');
  assert.equal(resolveModel('GLM-5.3 / ZCode').model, 'GLM-5.3');
  assert.equal(resolveModel('火山方舟').model.startsWith('火山方舟'), true);
  assert.equal(resolveModel('神秘角色').model, '（未能识别）');
  assert.equal(REVIEWER_MODEL.app, 'OpenCode');
});

test('nextAction：mini → 推荐 T-002（P0 优先，唯一 actionable）', () => {
  const result = nextAction(miniViews);
  assert.equal(result.type, 'execute');
  assert.equal(result.view.row.id, 'T-002');
  assert.equal(result.model.model, 'GLM-5.3 Flash');
});

test('nextAction：locked 夹具 → 无可执行，待授权/依赖未就绪如实列出', () => {
  const cfg = loadConfig({ root: join(fixturesRoot, 'locked') });
  const views = buildViews(loadQueue(cfg), cfg);
  const result = nextAction(views);
  assert.equal(result.type, 'none');
  assert.deepEqual(result.pendingAuth.map((v) => v.row.id), ['L-002']);
  assert.deepEqual(result.depBlocked.map((v) => v.row.id), ['L-001']);
});

test('nextAction：优先级排序 P0 先于 P2，同优先按队列序', () => {
  // mini 中唯一 actionable 是 T-002；构造视图副本验证排序逻辑。
  const fake = [
    { ...byId('T-002'), row: { ...byId('T-002').row, id: 'T-900', priorityRank: 2, queueLine: 99 } },
    byId('T-002'),
    { ...byId('T-002'), row: { ...byId('T-002').row, id: 'T-901', priorityRank: 2, queueLine: 100 } },
  ];
  const r = nextAction(fake);
  assert.equal(r.type, 'execute');
  assert.equal(r.view.row.id, 'T-002'); // P0 最先
  assert.deepEqual(r.alternatives.map((a) => a.row.id), ['T-900', 'T-901']); // 同级按行序
});
