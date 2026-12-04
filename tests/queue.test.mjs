// T-queue：TASK_QUEUE.md 解析器单元测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQueue, normalizeStatus, parseDeps } from '../src/queue.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { HarnessError } from '../src/types.ts';

const cfg = { ...DEFAULT_CONFIG, root: '/tmp/unused', idPattern: '^T-[0-9]{3}$' };

const SAMPLE = `# mini · 看板

说明一行。

| ID | 优先级 | 角色 / 应用 | 状态 | 依赖 | 任务/产出 |
|---|---|---|---|---|---|
| T-001 | P1 | GLM / ZCode | accepted | 无 | [地基](cards/T-001.md) |
| T-002 | P0 | GLM Flash / ZCode | review（待复核） | T-001、T-003 | 完成某事 |

表尾说明。
`;

test('parseQueue：表头/数据行/前后说明各就各位', () => {
  const doc = parseQueue(SAMPLE, '/tmp/BOARD.md', cfg);
  assert.equal(doc.title, 'mini · 看板');
  assert.equal(doc.tasks.length, 2);
  assert.equal(doc.tasks[0].id, 'T-001');
  assert.equal(doc.tasks[0].status, 'accepted');
  assert.equal(doc.tasks[0].priorityRank, 1);
  assert.equal(doc.tasks[0].taskDocPath, 'cards/T-001.md');
  assert.equal(doc.tasks[1].deps.join(','), 'T-001,T-003');
  assert.equal(doc.tasks[1].summary, '完成某事');
  assert.ok(doc.intro.some((l) => l.includes('说明一行')));
  assert.ok(doc.footer.some((l) => l.includes('表尾说明')));
});

test('normalizeStatus：带中文括注只取首词元', () => {
  assert.equal(normalizeStatus('review（待复核）'), 'review');
  assert.equal(normalizeStatus(' fix-done '), 'fix-done');
  assert.equal(normalizeStatus('changes_requested'), 'changes_requested');
});

test('parseDeps：无/多分隔符/混合', () => {
  const re = /^T-[0-9]{3}$/;
  assert.deepEqual(parseDeps('无', re).ids, []);
  assert.deepEqual(parseDeps('', re).ids, []);
  assert.deepEqual(parseDeps('T-001, T-002、T-003', re).ids, ['T-001', 'T-002', 'T-003']);
  assert.deepEqual(parseDeps('T-001；T-002/T-003', re).ids, ['T-001', 'T-002', 'T-003']);
});

test('parseDeps：非法词元形似 ID → suspicious，非空零解析 → unparsed（P2-4 回归）', () => {
  const re = /^T-[0-9]{3}$/;
  // 小写笔误：形似 ID 但不符合 idPattern → suspicious（旧实现静默丢弃）
  const typo = parseDeps('a-001', re);
  assert.deepEqual(typo.ids, []);
  assert.deepEqual(typo.suspicious, ['a-001']);
  // 混合：合法 ID 照常解析，坏词元不混入
  const mixed = parseDeps('T-001、A-01', re);
  assert.deepEqual(mixed.ids, ['T-001']);
  assert.deepEqual(mixed.suspicious, ['A-01']);
  // 纯散文：零解析 unparsed
  const prose = parseDeps('见备注', re);
  assert.deepEqual(prose.ids, []);
  assert.deepEqual(prose.suspicious, []);
  assert.equal(prose.unparsed, true);
  // 含错位数字的脏词元也算形似
  assert.deepEqual(parseDeps('T-001x', re).suspicious, ['T-001x']);
  // 非依赖形状的词元（日期/分支名）不算 suspicious，但零解析仍标 unparsed
  const date = parseDeps('2026-11-22', re);
  assert.deepEqual(date.suspicious, []);
  assert.equal(date.unparsed, true);
  const branch = parseDeps('feat/adventure-map', re);
  assert.deepEqual(branch.suspicious, []);
  // 无/空 恒不标异常
  assert.equal(parseDeps('无', re).unparsed, false);
  assert.equal(parseDeps('', re).unparsed, false);
});

test('parseQueue：无表格 → QUEUE_PARSE 明确报错', () => {
  assert.throws(() => parseQueue('# 只有标题\n没有表\n', '/tmp/x.md', cfg), (e) => e instanceof HarnessError && e.code === 'QUEUE_PARSE');
});

test('parseQueue：表头后缺分隔行 → 报错', () => {
  const bad = '| ID | 状态 |\n| T-001 | ready |\n';
  assert.throws(() => parseQueue(bad, '/tmp/x.md', cfg), (e) => e.code === 'QUEUE_PARSE');
});

test('parseQueue：缺 ID/状态列 → 报错', () => {
  const bad = '| 名称 | 优先级 |\n|---|---|\n| a | P0 |\n';
  assert.throws(() => parseQueue(bad, '/tmp/x.md', cfg), (e) => e.code === 'QUEUE_PARSE');
});

test('parseQueue：不符合 idPattern 的行跳过并告警', () => {
  const bad = SAMPLE.replace('| T-002 |', '| bad-id |');
  const doc = parseQueue(bad, '/tmp/x.md', cfg);
  assert.equal(doc.tasks.length, 1);
  assert.ok(doc.warnings.some((w) => w.includes('bad-id')));
});

test('parseQueue：重复 ID 保留首次并告警', () => {
  // 重复行必须紧贴表格末行插入（表格与表尾之间的空行即表的边界）。
  const dup = SAMPLE.replace('| 完成某事 |', '| 完成某事 |\n| T-001 | P9 | X | doing | 无 | 又一行 |');
  const doc = parseQueue(dup, '/tmp/x.md', cfg);
  assert.equal(doc.tasks.length, 2);
  assert.ok(doc.warnings.some((w) => w.includes('重复')));
});

test('parseQueue：单元格内转义竖线 \\| 不劈列', () => {
  const esc = SAMPLE.replace('| 完成某事 |', '| 完成\\|某事 |');
  const doc = parseQueue(esc, '/tmp/x.md', cfg);
  assert.equal(doc.tasks[1].summary, '完成|某事');
});

test('parseQueue：markdown 链接锚点被剥离，文档路径照常解析（P2-2 回归）', () => {
  const anchored = SAMPLE.replace('[地基](cards/T-001.md)', '[地基](cards/T-001.md#验收)');
  const doc = parseQueue(anchored, '/tmp/BOARD.md', cfg);
  assert.equal(doc.tasks[0].taskDocPath, 'cards/T-001.md');
  // 纯锚点链接（页内跳转）不算文档链接，回退 tasksDir/<id>.md 缺省
  const hashOnly = SAMPLE.replace('[地基](cards/T-001.md)', '[地基](#验收)');
  const doc2 = parseQueue(hashOnly, '/tmp/BOARD.md', cfg);
  assert.equal(doc2.tasks[0].taskDocPath, null);
});

test('parseQueue：依赖笔误行 → 带行号告警 + depParseError（P2-4 回归）', () => {
  const bad = SAMPLE.replace('| T-001、T-003 |', '| t-001、T-003 |');
  const doc = parseQueue(bad, '/tmp/BOARD.md', cfg);
  const t2 = doc.tasks.find((t) => t.id === 'T-002');
  assert.ok(t2.depParseError.includes('t-001'));
  assert.ok(t2.depParseError.includes('idPattern'));
  assert.deepEqual(t2.deps, ['T-003']); // 合法部分照常解析
  assert.ok(doc.warnings.some((w) => w.includes('第 ') && w.includes('T-002') && w.includes('t-001')));
});

test('parseQueue：依赖单元格纯散文 → 零解析告警（P2-4 回归）', () => {
  const prose = SAMPLE.replace('| T-001、T-003 |', '| 见备注 |');
  const doc = parseQueue(prose, '/tmp/BOARD.md', cfg);
  const t2 = doc.tasks.find((t) => t.id === 'T-002');
  assert.ok(t2.depParseError.includes('未解析出任何任务 ID'));
  assert.deepEqual(t2.deps, []);
});

test('parseQueue：表格只有表头 → 空表警告', () => {
  const empty = '# t\n\n| ID | 状态 |\n|---|---|\n';
  const doc = parseQueue(empty, '/tmp/x.md', cfg);
  assert.equal(doc.tasks.length, 0);
  assert.ok(doc.warnings.some((w) => w.includes('没有任何合法任务行')));
});

test('parseQueue：匹配优先级但首个捕获组为空或非数字时拒绝配置', () => {
  for (const priorityPattern of ['^P(?:([0-9]+)X|[0-9]+)$', '^(P[0-9]+)$']) {
    assert.throws(() => parseQueue(SAMPLE, '/tmp/BOARD.md', { ...cfg, priorityPattern }), {
      code: 'CONFIG_INVALID', message: /T-001.*priorityPattern/,
    });
  }
});

test('parseQueue：队列表内空行导致遗漏任务时报告空行与遗漏项', () => {
  const interrupted = SAMPLE.replace('\n| T-002', '\n \n\n| T-002');
  assert.throws(() => parseQueue(interrupted, '/tmp/BOARD.md', cfg), {
    code: 'QUEUE_PARSE', message: /第 8 行.*空行.*第 10 行（T-002）/,
  });
});

test('parseQueue：空行后的独立附表不会当作队列残片', () => {
  const withAppendix = SAMPLE.replace('表尾说明。', '| ID | 状态 |\n|---|---|\n| T-003 | proposed |\n\n表尾说明。');
  const doc = parseQueue(withAppendix, '/tmp/BOARD.md', cfg);
  assert.deepEqual(doc.tasks.map((task) => task.id), ['T-001', 'T-002']);
  assert.deepEqual(doc.footer, ['表尾说明。']);
});
