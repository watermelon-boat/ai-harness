// HARNESS-017：snapshot v1 JSON 契约与 CLI 行为回归测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toRootRelativePath } from '../src/snapshot.ts';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const entry = join(repoRoot, 'harness.ts');
const miniFixture = join(repoRoot, 'tests/fixtures/mini');
const lockedFixture = join(repoRoot, 'tests/fixtures/locked');

function runCli(args, cwd = repoRoot) {
  return spawnSync(process.execPath, [entry, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('--help 包含 snapshot 命令', () => {
  const res = runCli(['--help']);
  assert.equal(res.status, 0);
  assert.match(res.stdout, /\bsnapshot\b/);
});

test('snapshot（mini）：推荐 T-002，依赖未就绪/待授权不入推荐，T-009 独立报告文档缺失，异常与冲突可定位', () => {
  const res = runCli(['--root', miniFixture, 'snapshot']);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '');
  assert.ok(res.stdout.endsWith('\n'), 'stdout 应以换行结束');

  const snap = JSON.parse(res.stdout);

  // 顶层白名单
  assert.deepEqual(Object.keys(snap).sort(), ['generatedAt', 'next', 'project', 'schemaVersion', 'tasks', 'warnings']);
  assert.equal(snap.schemaVersion, 1);
  assert.match(snap.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.deepEqual(Object.keys(snap.project).sort(), ['name', 'queuePath']);
  assert.equal(typeof snap.project.name, 'string');
  assert.equal(typeof snap.project.queuePath, 'string');
  assert.ok(!snap.project.queuePath.includes('\\'), 'queuePath 统一用 / 分隔');

  // next 推荐 T-002
  assert.equal(snap.next.kind, 'execute');
  assert.deepEqual(Object.keys(snap.next).sort(), ['alternativeIds', 'kind', 'model', 'taskId']);
  assert.equal(snap.next.taskId, 'T-002');
  assert.deepEqual(Object.keys(snap.next.model).sort(), ['app', 'channel', 'duty', 'kind', 'model']);
  assert.equal(snap.next.model.model, 'GLM-5.3 Flash');
  assert.ok(!snap.next.alternativeIds.includes('T-003'), 'T-003 依赖未就绪不入推荐');
  assert.ok(!snap.next.alternativeIds.includes('T-005'), 'T-005 待授权不入推荐');

  const byId = new Map(snap.tasks.map((t) => [t.id, t]));

  // 字段白名单核对
  const t2 = byId.get('T-002');
  assert.ok(t2);
  assert.deepEqual(Object.keys(t2).sort(), [
    'blocker',
    'category',
    'dependencies',
    'diagnosticCodes',
    'document',
    'id',
    'priority',
    'queueLine',
    'queueReady',
    'role',
    'status',
    'statusRaw',
    'summary',
  ]);
  assert.equal(t2.queueReady, true);
  assert.equal(t2.blocker, null);
  assert.deepEqual(t2.diagnosticCodes, []);
  assert.deepEqual(Object.keys(t2.document).sort(), ['exists', 'path', 'statusConflict']);
  assert.equal(t2.document.exists, true);
  assert.equal(t2.document.statusConflict, false);
  assert.ok(t2.dependencies.length > 0);
  assert.deepEqual(Object.keys(t2.dependencies[0]).sort(), ['category', 'id', 'missing', 'ok', 'status']);

  // T-003 依赖未就绪、T-005 待授权
  const t3 = byId.get('T-003');
  assert.ok(t3);
  assert.equal(t3.queueReady, false);
  assert.ok(typeof t3.blocker === 'string' && t3.blocker.length > 0);

  const t5 = byId.get('T-005');
  assert.ok(t5);
  assert.equal(t5.category, 'pendingAuth');
  assert.equal(t5.queueReady, false);
  assert.ok(t5.diagnosticCodes.includes('TASKDOC_MISSING'));

  // T-009 队列就绪但文档缺失独立报告
  const t9 = byId.get('T-009');
  assert.ok(t9);
  assert.equal(t9.queueReady, true);
  assert.equal(t9.document.exists, false);
  assert.ok(t9.diagnosticCodes.includes('TASKDOC_MISSING'));

  // T-004 文档状态冲突、T-007 未知状态、T-010 依赖字段异常
  const t4 = byId.get('T-004');
  assert.ok(t4);
  assert.equal(t4.document.statusConflict, true);
  assert.ok(t4.diagnosticCodes.includes('TASKDOC_STATUS_CONFLICT'));

  const t7 = byId.get('T-007');
  assert.ok(t7);
  assert.equal(t7.category, 'unknown');
  assert.ok(t7.diagnosticCodes.includes('TASK_STATUS_UNKNOWN'));

  const t10 = byId.get('T-010');
  assert.ok(t10);
  assert.equal(t10.queueReady, false);
  assert.ok(t10.diagnosticCodes.includes('TASK_DEPS_INVALID'));
});

test('snapshot（locked）：返回 next.kind = none', () => {
  const res = runCli(['--root', lockedFixture, 'snapshot']);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '');
  const snap = JSON.parse(res.stdout);
  assert.equal(snap.schemaVersion, 1);
  assert.deepEqual(snap.next, { kind: 'none' });
  assert.ok(snap.tasks.every((t) => t.queueReady === false));
});

test('snapshot：两次读取同一输入，除 generatedAt 外 JSON 内容一致', () => {
  const res1 = runCli(['--root', miniFixture, 'snapshot']);
  const res2 = runCli(['--root', miniFixture, 'snapshot']);
  assert.equal(res1.status, 0);
  assert.equal(res2.status, 0);
  const s1 = JSON.parse(res1.stdout);
  const s2 = JSON.parse(res2.stdout);
  delete s1.generatedAt;
  delete s2.generatedAt;
  assert.deepEqual(s1, s2);
});

test('snapshot：依赖环可定位（TASK_DEP_CYCLE）且不进入推荐', () => {
  const dir = makeTempDir('harness-snap-cycle-');
  try {
    mkdirSync(join(dir, 'docs/workflow/tasks'), { recursive: true });
    writeFileSync(
      join(dir, 'docs/workflow/TASK_QUEUE.md'),
      [
        '# 队列',
        '',
        '| ID | 优先级 | 角色 / 应用 | 状态 | 依赖 | 任务 / 产出 |',
        '| --- | --- | --- | --- | --- | --- |',
        '| T-101 | P0 | GLM-5.3 / ZCode | ready | T-102 | 环 A |',
        '| T-102 | P0 | GLM-5.3 / ZCode | ready | T-101 | 环 B |',
        '',
      ].join('\n'),
    );
    const res = runCli(['--root', dir, 'snapshot']);
    assert.equal(res.status, 0, res.stderr);
    const snap = JSON.parse(res.stdout);
    assert.deepEqual(snap.next, { kind: 'none' });
    assert.equal(snap.tasks.length, 2);
    for (const t of snap.tasks) {
      assert.equal(t.queueReady, false);
      assert.ok(t.diagnosticCodes.includes('TASK_DEP_CYCLE'));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('snapshot：合法空队列返回 JSON（tasks 为空，next.kind = none）', () => {
  const dir = makeTempDir('harness-snap-empty-');
  try {
    mkdirSync(join(dir, 'docs/workflow'), { recursive: true });
    writeFileSync(
      join(dir, 'docs/workflow/TASK_QUEUE.md'),
      [
        '# 空队列',
        '',
        '| ID | 优先级 | 角色 / 应用 | 状态 | 依赖 | 任务 / 产出 |',
        '| --- | --- | --- | --- | --- | --- |',
        '',
      ].join('\n'),
    );
    const res = runCli(['--root', dir, 'snapshot']);
    assert.equal(res.status, 0, res.stderr);
    const snap = JSON.parse(res.stdout);
    assert.equal(snap.schemaVersion, 1);
    assert.deepEqual(snap.tasks, []);
    assert.deepEqual(snap.next, { kind: 'none' });
    assert.ok(snap.warnings.length > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('toRootRelativePath：根内路径统一 /，根外路径返回 null', () => {
  assert.equal(toRootRelativePath('/tmp/proj', 'docs/workflow/TASK_QUEUE.md'), 'docs/workflow/TASK_QUEUE.md');
  assert.equal(toRootRelativePath('/tmp/proj', '/tmp/proj/tasks/T-001.md'), 'tasks/T-001.md');
  assert.equal(toRootRelativePath('/tmp/proj', '../outside.md'), null);
  assert.equal(toRootRelativePath('/tmp/proj', '/tmp/other/file.md'), null);
  assert.equal(toRootRelativePath('/tmp/proj', '/tmp/proj'), null);
});

test('toRootRelativePath：字面反斜杠不投影为其他路径（HARNESS-017 返修）', () => {
  // POSIX 文件名允许字面 `\`：它不是分隔符，无法无损映射到 `/` 约定 → null；
  // win32 上 `\` 恰是平台分隔符 → 正常归一为 `/`。
  if (sep === '/') {
    assert.equal(toRootRelativePath('/tmp/proj', 'cards\\T-001.md'), null);
    assert.equal(toRootRelativePath('/tmp/proj', 'TASK\\QUEUE.md'), null);
  } else {
    assert.equal(toRootRelativePath('C:/proj', 'cards\\T-001.md'), 'cards/T-001.md');
  }
});

test('snapshot：文件名含字面反斜杠的来源不会被投影为其他路径（HARNESS-017 返修）', () => {
  const dir = makeTempDir('harness-snap-bslash-');
  try {
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({
        project: 'bslash',
        queuePath: 'TASK\\QUEUE.md',
        tasksDir: 'cards\\special',
        idPattern: '^T-[0-9]{3}$',
      }),
    );
    // POSIX：`\` 是文件名字面字符，真实来源是单个文件；win32：`\` 即分隔符，写入路径与配置一致。
    const queueFile = join(dir, 'TASK\\QUEUE.md');
    mkdirSync(dirname(queueFile), { recursive: true });
    writeFileSync(
      queueFile,
      [
        '# 队列',
        '',
        '| ID | 优先级 | 角色 / 应用 | 状态 | 依赖 | 任务 / 产出 |',
        '| --- | --- | --- | --- | --- | --- |',
        '| T-002 | P0 | GLM-5.3 / ZCode | ready | 无 | 反斜杠路径任务 |',
        '',
      ].join('\n'),
    );
    const res = runCli(['--root', dir, 'snapshot']);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
    const snap = JSON.parse(res.stdout);
    assert.equal(snap.tasks.length, 1);
    if (sep === '/') {
      // 无法按 v1 契约无损表示 → null，而不是改写成 TASK/QUEUE.md 等其他位置
      assert.equal(snap.project.queuePath, null);
      assert.equal(snap.tasks[0].document.path, null);
      assert.ok(!res.stdout.includes('TASK/QUEUE.md'), '不得出现被改写的队列路径');
      assert.ok(!res.stdout.includes('cards/special/T-002.md'), '不得出现被改写的文档路径');
    } else {
      assert.equal(snap.project.queuePath, 'TASK/QUEUE.md');
      assert.equal(snap.tasks[0].document.path, 'cards/special/T-002.md');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('snapshot 错误契约：队列缺失、断表、非法配置、位置参数与禁用参数均 exit 1 且 stdout 为空', () => {
  // 1. 队列缺失
  const emptyDir = makeTempDir('harness-snap-noqueue-');
  try {
    const res = runCli(['--root', emptyDir, 'snapshot']);
    assert.equal(res.status, 1);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /QUEUE_MISSING/);
  } finally {
    rmSync(emptyDir, { recursive: true, force: true });
  }

  // 2. 断表（无合法队列表）
  const brokenDir = makeTempDir('harness-snap-broken-');
  try {
    mkdirSync(join(brokenDir, 'docs/workflow'), { recursive: true });
    writeFileSync(join(brokenDir, 'docs/workflow/TASK_QUEUE.md'), '# 没有表格的队列\n\n纯文本\n');
    const res = runCli(['--root', brokenDir, 'snapshot']);
    assert.equal(res.status, 1);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /QUEUE_PARSE/);
  } finally {
    rmSync(brokenDir, { recursive: true, force: true });
  }

  // 3. 非法配置
  const badCfgDir = makeTempDir('harness-snap-badcfg-');
  try {
    writeFileSync(join(badCfgDir, 'harness.config.json'), '{ invalid json');
    const res = runCli(['--root', badCfgDir, 'snapshot']);
    assert.equal(res.status, 1);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /CONFIG_INVALID/);
  } finally {
    rmSync(badCfgDir, { recursive: true, force: true });
  }

  // 4. 位置参数与禁用选项
  for (const badArgs of [
    ['--root', miniFixture, 'snapshot', 'T-002'],
    ['--root', miniFixture, 'snapshot', '--force'],
    ['--root', miniFixture, 'snapshot', '--channel', 'mock'],
    ['--root', miniFixture, 'snapshot', '--run'],
  ]) {
    const res = runCli(badArgs);
    assert.equal(res.status, 1, `应拒绝：${badArgs.join(' ')}`);
    assert.equal(res.stdout, '', `失败时 stdout 必须为空：${badArgs.join(' ')}`);
    assert.match(res.stderr, /ARG_EXTRA|ARG_UNKNOWN/);
  }
});
