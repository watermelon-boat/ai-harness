// HARNESS-018：本地只读看板回归。
// 两层口径：① app.js 纯逻辑经 vm 加载直接断言（校验/筛选/标识/依赖/交接短句）；
// ② 静态入口结构守门（挂钩齐全、零外部资源可离线、外部文本不经 innerHTML）。
// 另含一条 CLI 全环：真实 snapshot 输出必须通过看板校验——契约漂移在测试期暴露。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runInThisContext } from 'node:vm';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const appJs = readFileSync(join(repoRoot, 'viewer/app.js'), 'utf8');
const html = readFileSync(join(repoRoot, 'viewer/index.html'), 'utf8');
const css = readFileSync(join(repoRoot, 'viewer/app.css'), 'utf8');

// app.js 以经典脚本编写（file:// 直开不受模块 CORS 限制）；无 document 环境下只暴露纯逻辑。
// 在当前 realm 执行：跨 realm 对象会让 deepStrictEqual 按原型判异，故不使用独立 vm 上下文。
function loadViewer() {
  delete globalThis.HarnessViewer;
  runInThisContext(appJs, { filename: 'viewer/app.js' });
  return globalThis.HarnessViewer;
}

function minimalSnapshot(overrides = {}) {
  return {
    schemaVersion: 1,
    generatedAt: '2026-12-04T08:00:00.000Z',
    project: { name: 'demo', queuePath: 'queue/BOARD.md' },
    tasks: [],
    next: { kind: 'none' },
    warnings: [],
    ...overrides,
  };
}

function task(overrides = {}) {
  return {
    id: 'T-100',
    status: 'ready',
    statusRaw: 'ready',
    category: 'executable',
    priority: 'P1',
    role: 'GLM / ZCode',
    summary: '示例任务',
    queueLine: 9,
    queueReady: true,
    blocker: null,
    dependencies: [],
    document: { path: 'cards/T-100.md', exists: true, statusConflict: false },
    diagnosticCodes: [],
    ...overrides,
  };
}

test('app.js 在无 DOM 环境可加载并暴露纯逻辑', () => {
  const hv = loadViewer();
  assert.ok(hv, '应暴露 HarnessViewer');
  for (const fn of ['validateSnapshot', 'formatTime', 'markersFor', 'filterTasks', 'canExecuteHandoff', 'canReviewHandoff', 'handoffExecuteText', 'handoffReviewText', 'dependencyEntries', 'nextNoneReason']) {
    assert.equal(typeof hv[fn], 'function', `缺少纯函数 ${fn}`);
  }
});

test('validateSnapshot：接受最小合法 v1 与含任务的快照', () => {
  const hv = loadViewer();
  assert.deepEqual(hv.validateSnapshot(minimalSnapshot()), { ok: true });
  assert.deepEqual(hv.validateSnapshot(minimalSnapshot({ tasks: [task()] })), { ok: true });
});

test('validateSnapshot：区分非对象 / 未知 schema / 字段缺失', () => {
  const hv = loadViewer();
  for (const bad of ['str', 42, null, [1, 2], true]) {
    const r = hv.validateSnapshot(bad);
    assert.equal(r.ok, false);
    assert.match(r.reason, /顶层不是 JSON 对象/);
  }
  const schema = hv.validateSnapshot(minimalSnapshot({ schemaVersion: 2 }));
  assert.equal(schema.ok, false);
  assert.match(schema.reason, /未知 schema 版本：2/);

  const missing = hv.validateSnapshot({ schemaVersion: 1 });
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /字段缺失：/);
  for (const field of ['generatedAt', 'project', 'tasks', 'next', 'warnings']) {
    assert.match(missing.reason, new RegExp(`\\b${field}\\b`), `应点名缺失字段 ${field}`);
  }

  const badTask = hv.validateSnapshot(minimalSnapshot({ tasks: [{ status: 'ready' }] }));
  assert.equal(badTask.ok, false);
  assert.match(badTask.reason, /tasks\[0\]\.id/);

  const badNext = hv.validateSnapshot(minimalSnapshot({ next: {} }));
  assert.match(badNext.reason, /next\.kind/);
});

test('markersFor：可执行 / 待授权 / 依赖阻塞（含字段异常、成环）/ 文档缺失 / 状态未知', () => {
  const hv = loadViewer();
  const texts = (t) => hv.markersFor(t).map((m) => m.text);

  assert.deepEqual(texts(task()), ['可执行']);
  assert.deepEqual(texts(task({ category: 'pendingAuth', queueReady: false })), ['待授权']);
  assert.deepEqual(texts(task({ queueReady: false, dependencies: [{ id: 'T-005', status: 'proposed', category: 'pendingAuth', ok: false, missing: false }] })), ['依赖阻塞']);
  assert.deepEqual(texts(task({ queueReady: false, dependencies: [], diagnosticCodes: ['TASK_DEPS_INVALID'] })), ['依赖字段异常']);
  assert.deepEqual(texts(task({ queueReady: false, dependencies: [], diagnosticCodes: ['TASK_DEP_CYCLE'] })), ['依赖成环']);
  assert.deepEqual(texts(task({ queueReady: true, document: { path: null, exists: false, statusConflict: false } })), ['可执行', '文档缺失']);
  assert.deepEqual(texts(task({ category: 'unknown', status: 'weird', statusRaw: 'weird', queueReady: false, document: { path: null, exists: false, statusConflict: false }, diagnosticCodes: ['TASK_STATUS_UNKNOWN', 'TASKDOC_MISSING'] })), ['状态未知', '文档缺失']);
});

test('filterTasks：状态分类 + 关键词（ID / 摘要，大小写不敏感）', () => {
  const hv = loadViewer();
  const tasks = [
    task({ id: 'T-101', summary: '登录页改版' }),
    task({ id: 'T-102', summary: '登录接口压测', category: 'reviewPending', queueReady: false }),
    task({ id: 'FLOW-9', summary: '结算流程', category: 'done', queueReady: false }),
  ];
  assert.equal(hv.filterTasks(tasks, { category: '', query: '' }).length, 3);
  assert.equal(hv.filterTasks(tasks, { category: 'reviewPending', query: '' }).length, 1);
  assert.equal(hv.filterTasks(tasks, { category: '', query: 't-10' }).length, 2);
  assert.equal(hv.filterTasks(tasks, { category: '', query: '登录' }).length, 2);
  assert.equal(hv.filterTasks(tasks, { category: 'executable', query: '压测' }).length, 0);
  assert.equal(hv.filterTasks(tasks, { category: '', query: '  T-101  ' }).length, 1);
});

test('交接条件：执行=队列就绪且文档在位；审查=待审查且文档在位', () => {
  const hv = loadViewer();
  assert.equal(hv.canExecuteHandoff(task()), true);
  assert.equal(hv.canExecuteHandoff(task({ queueReady: false })), false);
  assert.equal(hv.canExecuteHandoff(task({ document: { path: 'a.md', exists: false, statusConflict: false } })), false);
  assert.equal(hv.canReviewHandoff(task({ category: 'reviewPending', queueReady: false })), true);
  assert.equal(hv.canReviewHandoff(task({ category: 'reviewPending', document: { path: 'a.md', exists: false, statusConflict: false } })), false);
  assert.equal(hv.canReviewHandoff(task()), false);
});

test('交接短句：纯文本含项目名 / 任务 ID / 动作 / 快照时间与来源定位；路径不可用时有明确文案', () => {
  const hv = loadViewer();
  const meta = { generatedAtText: '2026-12-04 16:00（本地）', queuePath: 'queue/BOARD.md' };
  const execText = hv.handoffExecuteText('demo', task(), meta);
  assert.match(execText, /^【harness 执行交接】项目「demo」任务 T-100/);
  assert.match(execText, /队列就绪、任务文档在位/);
  assert.match(execText, /快照 2026-12-04 16:00（本地），队列 queue\/BOARD\.md 第 9 行/);
  assert.match(execText, /harness task T-100.*harness prompt T-100/);
  assert.doesNotMatch(execText, /<[^>]+>/);

  const reviewText = hv.handoffReviewText('demo', task({ category: 'reviewPending', status: 'review', statusRaw: 'review', queueReady: false }), meta);
  assert.match(reviewText, /^【harness 审查交接】/);
  assert.match(reviewText, /harness review T-100/);

  const na = hv.handoffUnavailableReason(task({ category: 'pendingAuth', queueReady: false, document: { path: null, exists: false, statusConflict: false } }));
  assert.match(na, /待授权任务不提供交接短句/);
  assert.match(hv.handoffUnavailableReason(task({ queueReady: false })), /队列未就绪/);

  const nullPath = hv.sourceLocator(null, 9);
  assert.match(nullPath, /队列路径不可用/);
  const noLine = hv.sourceLocator('queue/BOARD.md', undefined);
  assert.equal(noLine, '，队列 queue/BOARD.md');
});

test('dependencyEntries：一层直接依赖，缺失保留占位并给原因，resolved 可切换', () => {
  const hv = loadViewer();
  const dep = task({ id: 'T-001', category: 'done', status: 'accepted' });
  const byId = new Map([
    ['T-001', dep],
    ['T-005', task({ id: 'T-005', category: 'pendingAuth', queueReady: false })],
  ]);
  const entries = hv.dependencyEntries(
    task({
      dependencies: [
        { id: 'T-001', status: 'accepted', category: 'done', ok: true, missing: false },
        { id: 'T-005', status: 'proposed', category: 'pendingAuth', ok: false, missing: false },
        { id: 'T-999', status: '—', category: 'unknown', ok: false, missing: true },
      ],
    }),
    byId,
  );
  assert.equal(entries.length, 3);
  assert.equal(entries[0].stateText, '已完成');
  assert.equal(entries[0].resolved.id, 'T-001');
  assert.equal(entries[1].stateText, '未完成（proposed）');
  assert.equal(entries[1].resolved.id, 'T-005');
  assert.equal(entries[2].missing, true);
  assert.equal(entries[2].resolved, null);
  assert.match(entries[2].stateText, /不在队列中/);
});

test('nextNoneReason：合法空队列 / 可执行未就绪 / 无可执行任务', () => {
  const hv = loadViewer();
  assert.match(hv.nextNoneReason([]), /合法空队列/);
  assert.match(hv.nextNoneReason([task({ queueReady: false })]), /均未就绪/);
  assert.match(hv.nextNoneReason([task({ category: 'pendingAuth', queueReady: false })]), /没有可执行状态/);
});

test('CLI 全环：mini 与 locked 的真实 snapshot 输出必须通过看板校验', () => {
  const hv = loadViewer();
  for (const fixture of ['mini', 'locked']) {
    const res = spawnSync(process.execPath, [join(repoRoot, 'harness.ts'), '--root', join(repoRoot, 'tests/fixtures', fixture), 'snapshot'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr);
    const snap = JSON.parse(res.stdout);
    assert.deepEqual(hv.validateSnapshot(snap), { ok: true }, `${fixture} 快照应可被看板接受`);
  }
});

// ---- 静态入口结构守门 ----

test('index.html：挂钩 id 齐全（app.js 引用的每个元素都存在）', () => {
  const hv = loadViewer();
  assert.ok(Array.isArray(hv.ELEMENT_IDS) && hv.ELEMENT_IDS.length >= 20);
  for (const id of hv.ELEMENT_IDS) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html 缺少挂钩 #${id}`);
  }
});

test('index.html：中文语言标记 + 窄视口 viewport + 相对资源引用', () => {
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /name="viewport" content="width=device-width/);
  assert.match(html, /<link rel="stylesheet" href="\.\/app\.css">/);
  assert.match(html, /<script src="\.\/app\.js"><\/script>/);
});

test('离线约束：html/css/js 零外部网络资源引用', () => {
  for (const [name, text] of [['index.html', html], ['app.css', css], ['app.js', appJs]]) {
    assert.doesNotMatch(text, /(src|href)\s*=\s*["']https?:\/\//i, `${name} 不得引用外部资源`);
    assert.doesNotMatch(text, /@import\b/, `${name} 不得使用 CSS @import`);
    assert.doesNotMatch(text, /url\(\s*["']?https?:\/\//i, `${name} 不得引用外部 URL`);
    assert.doesNotMatch(text, /https?:\/\/(?!www\.w3\.org)[a-z0-9.-]+\.[a-z]{2,}/i, `${name} 不得出现外链字样`);
  }
});

test('渲染安全约定：外部文本一律 textContent，不使用 innerHTML', () => {
  // 只检查代码本身——注释里讨论该约定属正常。
  const codeOnly = appJs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(codeOnly, /innerHTML/, 'app.js 代码不得使用 innerHTML（外部字符串全部经 textContent 渲染）');
  assert.doesNotMatch(codeOnly, /document\.write/, 'app.js 不得使用 document.write');
  assert.doesNotMatch(codeOnly, /insertAdjacentHTML/, 'app.js 不得使用 insertAdjacentHTML');
});

test('使用说明在场：入口页含快照生成与导入说明', () => {
  assert.match(html, /harness\.ts.*snapshot/s);
  assert.match(html, /刷新即回到导入入口/);
  assert.match(html, /剪贴板不可用/);
});
