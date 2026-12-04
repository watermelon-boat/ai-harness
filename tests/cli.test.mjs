// T-cli：真实子进程跑五命令 + 错误路径集成测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const HARNESS = fileURLToPath(new URL('../harness.ts', import.meta.url));
const miniRoot = fileURLToPath(new URL('./fixtures/mini', import.meta.url));
const lockedRoot = fileURLToPath(new URL('./fixtures/locked', import.meta.url));

/** 跑 CLI：返回 { code, out, err }。 */
function cli(args, opts = {}) {
  const r = spawnSync(process.execPath, [HARNESS, ...args], { encoding: 'utf8', cwd: opts.cwd ?? miniRoot });
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
}

test('--help 退出码 0 且含五命令', () => {
  const r = cli(['--help']);
  assert.equal(r.code, 0);
  for (const cmd of ['status', 'next', 'task', 'prompt', 'review']) assert.ok(r.out.includes(cmd));
});

test('--version / -v 与 package.json 版本一致', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const flag of ['--version', '-v']) {
    assert.deepEqual(cli([flag]), { code: 0, out: `harness ${pkg.version}\n`, err: '' });
  }
});

test('package.json test 脚本用 glob 形式，不得以裸目录参数结尾（P2-1 回归）', () => {
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'));
  const script = pkg.scripts?.test;
  assert.equal(typeof script, 'string');
  // Node 22 目录参数陷阱：`node --test tests/` 会把目录当模块加载（MODULE_NOT_FOUND）。
  assert.ok(!/node\s+--test\s+(["'])?tests\/\1?\s*$/.test(script), `test 脚本不得以裸目录 tests/ 结尾：${script}`);
  assert.ok(/tests\/\*\.test\.mjs/.test(script), `test 脚本须用 tests/*.test.mjs glob 形式：${script}`);
});

test('status（cwd 自动发现配置）：状态分类/冲突/缺文档/未知状态齐备', () => {
  const r = cli(['status']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('T-002'));
  assert.ok(r.out.includes('待授权（proposed）：T-005'));
  assert.ok(r.out.includes('待审查（review/fix-done）：T-004'));
  assert.ok(r.out.includes('未知状态：T-007'));
  assert.ok(r.out.includes('文档状态「ready」与队列「review」不一致'));
  assert.ok(r.out.includes('任务文档缺失'));
  assert.ok(r.out.includes('依赖成环'));
  assert.ok(r.out.includes('进度口径：1/9')); // 整体进度引自队列
});

test('next（mini）：推荐 T-002 + GLM-5.3 Flash + prompt 指引', () => {
  const r = cli(['next']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('推荐执行：T-002'));
  assert.ok(r.out.includes('GLM-5.3 Flash / ZCode'));
  // HARNESS-012 解耦：指引走 bin 形态（与 dispatch 的 promptCommand 同款），不含 harness 在任何仓库内的物理路径
  assert.ok(r.out.includes('harness prompt T-002'));
  assert.ok(!r.out.includes('tools/harness/harness.ts'));
});

test('next（mini）：依赖字段异常的任务不被推荐（P2-4 回归）', () => {
  const r = cli(['next']);
  assert.equal(r.code, 0);
  // 存在可执行任务时 next 走 execute 分支（只列推荐+备选）：T-010/T-011 依赖字段异常，
  // 不得出现在推荐/备选序列里（对照：T-009 ready 无依赖但 P9，会进备选）。
  assert.ok(r.out.includes('推荐执行：T-002'));
  assert.ok(r.out.includes('T-009'));
  assert.ok(!r.out.includes('T-010'));
  assert.ok(!r.out.includes('T-011'));
});

test('status（mini）：依赖笔误/零解析告警带行号与任务 ID（P2-4 回归）', () => {
  const r = cli(['status']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('t-002'));
  assert.ok(r.out.includes('未解析出任何任务 ID'));
  assert.ok(r.out.includes('⚠依赖字段异常'));
});

test('next（locked）：无可执行，待授权与依赖未就绪如实分列', () => {
  const r = cli(['next'], { cwd: lockedRoot });
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('当前没有可执行任务'));
  assert.ok(r.out.includes('L-002'));
  assert.ok(r.out.includes('L-001'));
  assert.ok(r.out.includes('harness 不推荐未授权任务'));
});

test('task（T-002）：队列登记 + 文档全文 + 验收条件', () => {
  const r = cli(['task', 'T-002']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('## 队列登记（唯一状态事实源）'));
  assert.ok(r.out.includes('验收条件：prompt 输出含开场指令'));
  assert.ok(r.out.includes('依赖：T-001:✓'));
});

test('task（T-005 无文档）：输出缺失说明且退出码 1', () => {
  const r = cli(['task', 'T-005']);
  assert.equal(r.code, 1);
  assert.ok(r.out.includes('⚠ 任务文档缺失'));
  assert.ok(r.out.includes('cards/T-005.md'));
});

test('task（无效 ID）：stderr 明确列出已知任务', () => {
  const r = cli(['task', 'NOPE-001']);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('未知任务 ID「NOPE-001」'));
  assert.ok(r.err.includes('T-001'));
});

test('prompt（T-002）：生成完整执行提示词', () => {
  const r = cli(['prompt', 'T-002']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('# 执行提示词 · T-002'));
  assert.ok(r.out.includes('按 WORKFLOW.md 执行 T-002'));
  assert.ok(r.out.includes('T-001 · ✓ accepted'));
});

test('prompt（T-005 proposed）：拒绝且退出码 1，--force 同样拒绝', () => {
  const r1 = cli(['prompt', 'T-005']);
  assert.equal(r1.code, 1);
  assert.ok(r1.err.includes('TASK_NOT_AUTHORIZED'));
  const r2 = cli(['prompt', 'T-005', '--force']);
  assert.equal(r2.code, 1);
  assert.ok(r2.err.includes('不可越过授权'));
});

test('prompt（T-003 依赖未就绪）：默认拒绝，--force 放行（有卡）', () => {
  const r1 = cli(['prompt', 'T-003']);
  assert.equal(r1.code, 1);
  assert.ok(r1.err.includes('TASK_DEPS_INCOMPLETE'));
  const r2 = cli(['prompt', 'T-003', '--force']);
  assert.equal(r2.code, 0);
  assert.ok(r2.out.includes('# 执行提示词 · T-003'));
  assert.ok(r2.out.includes('--force'));
});

test('prompt（T-010 依赖笔误）：TASK_DEPS_INVALID 拒绝，--force 不可越过（P2-4 回归）', () => {
  const r1 = cli(['prompt', 'T-010']);
  assert.equal(r1.code, 1);
  assert.ok(r1.err.includes('TASK_DEPS_INVALID'));
  const r2 = cli(['prompt', 'T-010', '--force']);
  assert.equal(r2.code, 1);
  assert.ok(r2.err.includes('TASK_DEPS_INVALID'));
});

test('prompt（T-009 无卡可执行）：文档缺失拦下', () => {
  const r = cli(['prompt', 'T-009']);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('任务文档不存在'));
});

test('prompt（T-007 未知状态）：明确报错不猜', () => {
  const r = cli(['prompt', 'T-007']);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('TASK_STATUS_UNKNOWN'));
});

test('review（T-004）：审查提示词 + 证据索引存在性核对', () => {
  const r = cli(['review', 'T-004']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('# 独立审查提示词 · T-004'));
  assert.ok(r.out.includes('按 WORKFLOW.md 独立审查 T-004'));
  assert.ok(r.out.includes('✓ 文件　docs/report.md'));
  assert.ok(r.out.includes('✗ 缺失　docs/missing.log'));
});

test('review（不可审状态）：拒绝并给出原因', () => {
  const r = cli(['review', 'T-002']);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('TASK_NOT_REVIEWABLE'));
  const r2 = cli(['review', 'T-001']);
  assert.equal(r2.code, 1);
  assert.ok(r2.err.includes('TASK_ALREADY_DONE'));
});

test('缺队列（--root 指向空目录）：明确报错不静默', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-empty-'));
  try {
    const r = cli(['status', '--root', dir]);
    assert.equal(r.code, 1);
    assert.ok(r.err.includes('未找到任务队列'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--config 显式指定也能跑（与 --root 等价入口）', () => {
  const r = cli(['status', '--config', join(miniRoot, 'harness.config.json')], { cwd: tmpdir() });
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('T-002'));
});

test('task（队列链接带锚点）：文档正常定位不误报缺失（P2-2 回归）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-anchor-'));
  try {
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({ project: 'anchor', queuePath: 'Q.md', tasksDir: 'cards', workflowDoc: 'W.md', idPattern: '^A-[0-9]{3}$' }),
    );
    writeFileSync(
      join(dir, 'Q.md'),
      [
        '# anchor · 锚点链接队列',
        '',
        '| ID | 优先级 | 角色 / 应用 | 状态 | 依赖 | 任务/产出 |',
        '|---|---|---|---|---|---|',
        '| A-001 | P0 | GLM Flash / ZCode | ready | 无 | [任务卡](cards/A-001.md#验收) |',
        '',
      ].join('\n'),
    );
    mkdirSync(join(dir, 'cards'), { recursive: true });
    writeFileSync(join(dir, 'cards', 'A-001.md'), '# A-001 · 锚点任务\n\n- 状态：ready\n');
    // 旧实现把 cards/A-001.md#验收 整个当路径 → 存在的文档被误报缺失（exit 1）
    const t = cli(['task', 'A-001'], { cwd: dir });
    assert.equal(t.code, 0);
    assert.ok(t.out.includes('锚点任务'));
    const p = cli(['prompt', 'A-001'], { cwd: dir });
    assert.equal(p.code, 0);
    assert.ok(p.out.includes('# 执行提示词 · A-001'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('配置分组重叠：CONFIG_INVALID 拒绝加载，安全停止（P2-3 回归）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-overlap-'));
  try {
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({
        queuePath: 'Q.md',
        statuses: {
          // known 须覆盖默认各分组状态（draft 追加）；executable 与 pendingAuth 交叠于 draft。
          known: ['proposed', 'ready', 'doing', 'review', 'changes_requested', 'accepted', 'blocked', 'fix-done', 'draft'],
          executable: ['ready', 'draft'],
          pendingAuth: ['proposed', 'draft'],
        },
      }),
    );
    const r = cli(['status', '--root', dir], { cwd: tmpdir() });
    assert.equal(r.code, 1);
    assert.ok(r.err.includes('CONFIG_INVALID'));
    assert.ok(r.err.includes('draft'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('未知命令/多余参数：退出码 1 + 用法提示', () => {
  assert.equal(cli(['frobnicate']).code, 1);
  assert.ok(cli(['frobnicate']).err.includes('未知命令'));
  assert.equal(cli(['status', 'extra']).code, 1);
});
