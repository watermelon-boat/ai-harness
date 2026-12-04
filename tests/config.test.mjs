// T-config：配置加载/根目录发现/校验测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, DEFAULT_CONFIG, defaultProjectOf } from '../src/config.ts';
import { HarnessError } from '../src/types.ts';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixturesRoot = fileURLToPath(new URL('./fixtures', import.meta.url));
const miniRoot = join(fixturesRoot, 'mini');

test('--config 显式指定：读 mini 自定义路径', () => {
  const cfg = loadConfig({ config: join(miniRoot, 'harness.config.json') });
  assert.equal(cfg.project, 'mini');
  assert.equal(cfg.root, miniRoot);
  assert.equal(cfg.queuePath, 'queue/BOARD.md');
  assert.equal(cfg.tasksDir, 'cards');
  assert.equal(cfg.workflowDoc, 'WORKFLOW.md');
  // 未覆盖的字段落默认（通用缺省布局，HARNESS-012 解耦）
  assert.equal(cfg.templateDoc, DEFAULT_CONFIG.templateDoc);
});

// HARNESS-012 解耦：无显式 project 配置时缺省名 = 项目根目录名（目录即身份，零业务预设）。
test('配置文件未写 project：缺省名取项目根目录名', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-proj-'));
  try {
    mkdirSync(join(dir, 'wf'), { recursive: true });
    writeFileSync(join(dir, 'wf', 'Q.md'), '| ID | 状态 |\n|---|---|\n');
    writeFileSync(join(dir, 'harness.config.json'), JSON.stringify({ queuePath: 'wf/Q.md' }));
    const cfg = loadConfig({ root: dir });
    assert.equal(cfg.project, defaultProjectOf(dir));
    assert.ok(cfg.project.startsWith('harness-proj-'));
    // 显式 project 仍优先
    writeFileSync(join(dir, 'harness.config.json'), JSON.stringify({ queuePath: 'wf/Q.md', project: 'my-proj' }));
    assert.equal(loadConfig({ root: dir }).project, 'my-proj');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('defaultProjectOf：目录名即身份；无名形态（/ 等）退回占位', () => {
  assert.equal(defaultProjectOf('/tmp/some-repo'), 'some-repo');
  assert.equal(defaultProjectOf('/tmp/some-repo/'), 'some-repo');
  assert.equal(defaultProjectOf('/'), 'project');
});

test('--root 显式指定且无配置文件：project 同样取目录名', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-rootname-'));
  try {
    const cfg = loadConfig({ root: dir });
    assert.equal(cfg.root, dir);
    assert.equal(cfg.queuePath, DEFAULT_CONFIG.queuePath);
    assert.equal(cfg.project, defaultProjectOf(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--root 显式指定且无配置文件：用默认布局', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-root-'));
  try {
    const cfg = loadConfig({ root: dir });
    assert.equal(cfg.root, dir);
    assert.equal(cfg.queuePath, DEFAULT_CONFIG.queuePath);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('自 cwd 向上发现配置文件（mini 深处目录）', () => {
  const deep = join(miniRoot, 'queue');
  const cfg = loadConfig({}, deep);
  assert.equal(cfg.root, miniRoot);
  assert.equal(cfg.project, 'mini');
});

test('配置缺文件 → CONFIG_MISSING', () => {
  assert.throws(() => loadConfig({ config: '/tmp/definitely-not-exist-harness.json' }), (e) => e.code === 'CONFIG_MISSING');
});

test('配置非法 JSON → CONFIG_INVALID', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-bad-'));
  try {
    writeFileSync(join(dir, 'harness.config.json'), '{ not json');
    assert.throws(() => loadConfig({ root: dir }), (e) => e.code === 'CONFIG_INVALID');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('priorityPattern 必须有捕获组，也支持命名捕获组', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-priority-'));
  try {
    const file = join(dir, 'harness.config.json');
    writeFileSync(file, JSON.stringify({ priorityPattern: '^P(?:[0-9]+)$' }));
    assert.throws(() => loadConfig({ root: dir }), { code: 'CONFIG_INVALID', message: /priorityPattern.*捕获组/ });
    const priorityPattern = '^P(?<rank>[0-9]+)$';
    writeFileSync(file, JSON.stringify({ priorityPattern }));
    assert.equal(loadConfig({ root: dir }).priorityPattern, priorityPattern);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('状态集越界：known 外的状态 → CONFIG_INVALID（新增状态必须登记 known）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-st-'));
  try {
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({ statuses: { executable: ['ready', 'mystery'] } }),
    );
    assert.throws(() => loadConfig({ root: dir }), (e) => e.code === 'CONFIG_INVALID' && e.message.includes('mystery'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// R1 复核批改写（原「known+executable 同时登记可通过」）：executable/reviewable 自本批起是
// 协议级锚定的调度入口分组，配置不得扩充自定义字面量——旧用例钉住的正是复核判定为阻塞的行为。
// 合法扩展路径 = known + 非调度入口分组（收紧方向，如 pendingAuth/blocked/done）。
test('合法新增状态：known+非调度分组（pendingAuth）可通过；executable 扩充自定义字面量 → CONFIG_INVALID', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-ok-'));
  try {
    mkdirSync(join(dir, 'wf'), { recursive: true });
    writeFileSync(join(dir, 'wf', 'Q.md'), '| ID | 状态 |\n|---|---|\n');
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({ queuePath: 'wf/Q.md', statuses: { known: [...DEFAULT_CONFIG.statuses.known, 're-open'], pendingAuth: [...DEFAULT_CONFIG.statuses.pendingAuth, 're-open'] } }),
    );
    const cfg = loadConfig({ root: dir });
    assert.ok(cfg.statuses.pendingAuth.includes('re-open'));
    // 可调度入口锚点：自定义字面量进 executable 即 CONFIG_INVALID（draft 移入 executable 不再放行）
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({ queuePath: 'wf/Q.md', statuses: { known: [...DEFAULT_CONFIG.statuses.known, 're-open'], executable: ['ready', 're-open'] } }),
    );
    assert.throws(
      () => loadConfig({ root: dir }),
      (e) => e.code === 'CONFIG_INVALID' && e.message.includes('re-open') && e.message.includes('协议级字面量'),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('分组互斥：同一状态跨分组 → CONFIG_INVALID 拒绝加载（P2-3 回归）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-mutex-'));
  try {
    // draft 同时在 pendingAuth 与 executable：旧实现校验通过、授权闸门 fail-open。
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({
        statuses: {
          known: [...DEFAULT_CONFIG.statuses.known, 'draft'],
          executable: ['ready', 'draft'],
          pendingAuth: ['proposed', 'draft'],
        },
      }),
    );
    assert.throws(() => loadConfig({ root: dir }), (e) => e.code === 'CONFIG_INVALID' && e.message.includes('draft') && e.message.includes('互斥'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('HarnessError 是 Error 子类且带 code', () => {
  const e = new HarnessError('X', 'msg');
  assert.ok(e instanceof Error);
  assert.equal(e.code, 'X');
});

// ---- HARNESS-012：repoDirs（项目专属证据目录，降噪白名单追加项） ----

test('repoDirs：合法单段目录名并入配置；缺省不带该键', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-rd-'));
  try {
    // 缺省：无 repoDirs 键（通用缺省集内置于源码，配置无需携带）
    mkdirSync(join(dir, 'wf'), { recursive: true });
    writeFileSync(join(dir, 'wf', 'Q.md'), '| ID | 状态 |\n|---|---|\n');
    writeFileSync(join(dir, 'harness.config.json'), JSON.stringify({ queuePath: 'wf/Q.md' }));
    assert.equal(loadConfig({ root: dir }).repoDirs, undefined);
    // 追加项目专属目录
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({ queuePath: 'wf/Q.md', repoDirs: ['app-react', 'supabase', '.monorepo'] }),
    );
    assert.deepEqual(loadConfig({ root: dir }).repoDirs, ['app-react', 'supabase', '.monorepo']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('repoDirs：多段/含空白成员 → CONFIG_INVALID（启发式只按首段匹配，多段写法属静默失效面）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-rdbad-'));
  try {
    for (const bad of [['packages/app'], ['has space'], ['back\\slash'], 'app-react']) {
      writeFileSync(join(dir, 'harness.config.json'), JSON.stringify({ repoDirs: bad }));
      assert.throws(
        () => loadConfig({ root: dir }),
        (e) => e.code === 'CONFIG_INVALID' && e.message.includes('repoDirs'),
        `repoDirs=${JSON.stringify(bad)} 应被拒绝`,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
