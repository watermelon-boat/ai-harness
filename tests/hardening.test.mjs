// T-hardening（HARNESS-008-R1）：F2 通道配置/命令参数/展示校验 + F3 任务授权边界回归测试。
// 原则锚：非法通道配置 fail-closed 拒绝加载（command/modelRef 单词元、envKeys 环境变量名）；
// argv 保持结构化参数，展示层逐元素 quoting（注入词元必然显形为带引号整体）；
// 配置变更不得使待授权任务自动获得执行资格——任务授权只能由用户在 TASK_QUEUE.md 明确作出。
// 能力锚：真实模型调用保持关闭，Mock 是唯一可执行适配器（加固不新增执行/自动审批能力）。
// R1 复核批（GPT 复核 changes_requested 两项修订）：F3 可调度入口锚点（executable/reviewable
// 成员协议级锚定，同一队列两次配置加载场景）+ F2 命令首位语法校验（保留字/赋值形态）。
// R1-R2 复审批（GPT 复审 changes_requested 两项）：F3 pendingAuth 侧锚点（协议可调度字面量不得
// 标为待授权——配置往返不得翻转队列人工授权）+ F2 首位校验补全（追加赋值 NAME+=、zsh 保留字 repeat）。
// 本文件全部为本地纯逻辑/CLI 断言：零网络、零凭据、零文件写入（临时目录自包含）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';

import { loadConfig, DEFAULT_CONFIG, DEFAULT_PROVIDERS } from '../src/config.ts';
import { loadQueue } from '../src/queue.ts';
import { buildViews } from '../src/model.ts';
import { MockAdapter, OpenCodeGLMAdapter } from '../src/adapters.ts';
import { buildDispatch, EXECUTABLE_ADAPTERS } from '../src/dispatch.ts';
import { renderArgv } from '../src/render.ts';
import { HarnessError } from '../src/types.ts';

const HARNESS = fileURLToPath(new URL('../harness.ts', import.meta.url));

function expectCode(fn, code, fragment) {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof HarnessError, `应抛 HarnessError，实际 ${e}`);
    assert.equal(e.code, code, `错误码应为 ${code}，实际 ${e.code}（${e.message}）`);
    if (fragment) assert.ok(e.message.includes(fragment), `消息应含「${fragment}」：${e.message}`);
    return e;
  }
  assert.fail(`应抛 ${code}，实际未抛出`);
}

/** 跑 CLI：返回 { code, out, err }（cwd 用系统临时目录，避免落到任何真实仓库）。 */
function cli(args, cwd = tmpdir()) {
  const r = spawnSync(process.execPath, [HARNESS, ...args], { encoding: 'utf8', cwd });
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
}

// R1-R5 复审批（P2）：shell 探针统一**最小环境 + stdout 按需丢弃**。裸词分类探针（export/declare/
// typeset 无参运行会枚举变量值）此前继承宿主环境并把 stdout 读进 Node 缓冲——违反本卡零凭据读取
// 约束。三条收敛：①恒传最小 env（仅 PATH；探针全部用绝对路径或 shell 内建，不需要宿主环境的
// 任何其他内容，父进程变量不进入子进程）；②分类探针用不到 stdout → stdio ignore **丢弃**
// （keepOut 缺省 false，返回值 out 恒 ''）；③确需 stdout 的往返/中和性探针显式 keepOut（输出是
// 受控 marker，与继承环境无关）。timeout 沿用既有 2.5s 看门狗（while/until 挂起类探针依赖）。
const PROBE_ENV = { PATH: '/usr/bin:/bin' };
function spawnShell(shell, args, { keepOut = false } = {}) {
  const r = spawnSync(shell, args, {
    encoding: 'utf8',
    timeout: 2500,
    env: PROBE_ENV,
    stdio: ['ignore', keepOut ? 'pipe' : 'ignore', 'pipe'],
  });
  return { status: r.status, signal: r.signal, out: keepOut ? r.stdout ?? '' : '', err: r.stderr ?? '' };
}

/** 建自包含临时仓库：写 harness.config.json + 队列 + 任务卡，返回目录。 */
function makeRepo(configObj, rows) {
  const dir = mkdtempSync(join(tmpdir(), 'harness-r1-'));
  writeFileSync(join(dir, 'harness.config.json'), JSON.stringify({ idPattern: '^A-[0-9]{3}$', ...configObj }));
  const queueLines = [
    '# r1 · 队列',
    '',
    '| ID | 优先级 | 角色 / 应用 | 状态 | 依赖 | 任务/产出 |',
    '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | P0 | GLM / ZCode | ${r.status} | 无 | [任务卡](cards/${r.id}.md) |`),
    '',
  ];
  writeFileSync(join(dir, 'Q.md'), queueLines.join('\n'));
  mkdirSync(join(dir, 'cards'), { recursive: true });
  for (const r of rows) writeFileSync(join(dir, 'cards', `${r.id}.md`), `# ${r.id} · 任务\n\n- 状态：${r.status}\n`);
  return dir;
}

function viewsOf(dir) {
  const cfg = loadConfig({ root: dir });
  const queue = loadQueue(cfg);
  return { cfg, queue, views: buildViews(queue, cfg) };
}

const DRY = { force: false, run: false };

// ---------- F2 · 通道配置校验（加载期拒绝注入面） ----------

test('F2 · command 夹带空格旗标 → CONFIG_INVALID（单词元校验）', () => {
  const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command: 'harness-mock --auto' } } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '命令词元');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 · modelRef 注入拒绝（HARNESS-007 C1 回放：尾部 --auto）', () => {
  const dir = makeRepo(
    { queuePath: 'Q.md', providers: { 'opencode-glm': { modelRef: 'zhipuai-coding-plan/glm-5.3 --auto' } } },
    [{ id: 'A-001', status: 'ready' }],
  );
  try {
    expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '命令词元');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 · modelRef shell 元字符逐类拒绝（HARNESS-007 D1 族）', () => {
  const cases = ['zhipuai/glm;id', 'zhipuai/glm$(id)', "zhipuai/glm'id'", 'zhipuai/glm|x', 'zhipuai/glm&id', 'zhipuai/glm`id`', 'zhipuai/glm>out', 'zhipuai/glm\nid'];
  for (const modelRef of cases) {
    const dir = makeRepo({ queuePath: 'Q.md', providers: { 'opencode-glm': { modelRef } } }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '命令词元');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('F2 · 前导「-」拒绝（词元不得吞并相邻旗标位）', () => {
  for (const providers of [{ mock: { command: '-rf' } }, { 'opencode-glm': { modelRef: '--format' } }]) {
    const dir = makeRepo({ queuePath: 'Q.md', providers }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '命令词元');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('F2 · envKeys 收紧为合法环境变量名（只放名字，绝不放值）', () => {
  const bad = [['A B'], ['1ABC'], ['A-B'], ['A;B'], ['KEY=VALUE']];
  for (const envKeys of bad) {
    const dir = makeRepo({ queuePath: 'Q.md', providers: { 'opencode-glm': { envKeys } } }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '环境变量名');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const dir = makeRepo({ queuePath: 'Q.md', providers: { 'opencode-glm': { envKeys: ['ZHIPU_API_KEY', '_X1'] } } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    const cfg = loadConfig({ root: dir }); // 合法名字通过
    assert.deepEqual(cfg.providers['opencode-glm'].envKeys, ['ZHIPU_API_KEY', '_X1']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 · 合法路径式词元通过且 argv 保持结构化参数（不新增 --auto）', () => {
  const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command: '/usr/local/bin/harness-mock' } } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    const { cfg, queue, views } = viewsOf(dir);
    const oc = buildDispatch(views[0], queue, cfg, { ...DRY, channel: 'mock' });
    assert.deepEqual(oc.plan.argv, ['/usr/local/bin/harness-mock', 'dispatch', 'A-001']); // 结构化数组原样
    assert.ok(!oc.plan.argv.join(' ').includes('--auto')); // 加固不新增自动审批旗标
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- F2 · 展示校验（renderArgv 逐元素 quoting） ----------

test('F2 · renderArgv：安全词元原样 / 占位符与含空格词元加引号 / 单引号转义', () => {
  assert.equal(renderArgv(['opencode', 'run', '--model', 'zhipuai-coding-plan/glm-5.3']), 'opencode run --model zhipuai-coding-plan/glm-5.3');
  assert.equal(renderArgv(['opencode', '--file', '<PROMPT_FILE>']), "opencode --file '<PROMPT_FILE>'");
  assert.equal(renderArgv(['echo', "a'b"]), `echo 'a'\\''b'`); // 内嵌单引号转义，不越出词元
  assert.equal(renderArgv(['harness-mock', '--auto extra']), "harness-mock '--auto extra'"); // 注入词元显形为带引号整体，不冒充裸旗标
  assert.equal(renderArgv(['x', '']), "x ''");
});

test('F2 · dispatch 渲染文本：占位符带引号呈现（裸 <PROMPT_FILE> 不再出现）', () => {
  const dir = makeRepo(
    { queuePath: 'Q.md', providers: { 'opencode-glm': { auth: 'confirmed' } } },
    [{ id: 'A-001', status: 'ready' }],
  );
  try {
    const r = cli(['dispatch', 'A-001', '--channel', 'opencode-glm', '--root', dir]);
    assert.equal(r.code, 0);
    assert.ok(r.out.includes("'<PROMPT_FILE>'"), '占位符应以带引号形态呈现');
    assert.ok(!r.out.includes('--file <PROMPT_FILE>'), '裸占位符不得再出现在命令计划文本');
    assert.ok(r.out.includes('--standalone --agent plan --model zhipuai-coding-plan/glm-5.3-flash')); // 安全词元原样
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 · mock 计划渲染回归：安全词元原样 join（既有展示不变）', () => {
  const dir = makeRepo({ queuePath: 'Q.md' }, [{ id: 'A-001', status: 'ready' }]);
  try {
    const r = cli(['dispatch', 'A-001', '--channel', 'mock', '--root', dir]);
    assert.equal(r.code, 0);
    assert.ok(r.out.includes('harness-mock dispatch A-001'));
    assert.ok(!r.out.includes("'harness-mock'")); // 安全词元不加引号
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- F2 · 能力锚（加固不新增执行/自动审批能力） ----------

test('F2 · 加固后能力边界不变：执行白名单恒 mock、OpenCode 计划不含 --auto', () => {
  assert.deepEqual([...EXECUTABLE_ADAPTERS], ['mock']); // Mock 是唯一可执行适配器
  const a = new OpenCodeGLMAdapter();
  const input = {
    taskId: 'A-001',
    op: 'exec',
    model: { channel: 'opencode-glm', model: 'GLM-5.3', app: 'OpenCode', kind: 'exec', duty: 'x' },
    channelId: 'opencode-glm',
    provider: DEFAULT_PROVIDERS['opencode-glm'],
    root: '/repo',
    promptCommand: 'harness prompt A-001',
    promptHeading: '执行提示词 · A-001',
  };
  const plan = a.buildPlan(input);
  assert.ok(Array.isArray(plan.argv)); // argv 保持结构化参数
  assert.ok(!plan.argv.includes('--auto')); // 无自动审批旗标
  assert.equal(a.execute, undefined); // 真实适配器仍无 execute（真实模型调用保持关闭）
  assert.ok(new MockAdapter().execute !== undefined); // mock 仍是唯一实现 execute 的适配器
});

// ---------- F3 · 任务授权边界（配置不得使待授权任务自动获得执行资格） ----------

test('F3 · E1 回放：proposed 移入 executable → CONFIG_INVALID（待授权锚点）', () => {
  const dir = makeRepo(
    {
      queuePath: 'Q.md',
      statuses: { executable: ['ready', 'changes_requested', 'proposed'], pendingAuth: [] },
    },
    [{ id: 'A-001', status: 'ready' }],
  );
  try {
    expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '待授权');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3 · pendingAuth 清空（proposed 仍在 known）→ CONFIG_INVALID', () => {
  const dir = makeRepo({ queuePath: 'Q.md', statuses: { pendingAuth: [] } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '待授权');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3 · proposed 收编进 reviewable → CONFIG_INVALID（审查入口同样不得越权）', () => {
  const dir = makeRepo(
    {
      queuePath: 'Q.md',
      statuses: { reviewable: ['review', 'fix-done', 'proposed'], pendingAuth: [] },
    },
    [{ id: 'A-001', status: 'ready' }],
  );
  try {
    expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '待授权');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3 · 合法扩展：pendingAuth 新增 draft 放行，且 draft 任务仍 TASK_NOT_AUTHORIZED（闸门方向不松动）', () => {
  const dir = makeRepo(
    {
      queuePath: 'Q.md',
      statuses: { known: [...DEFAULT_CONFIG.statuses.known, 'draft'], pendingAuth: ['proposed', 'draft'] },
    },
    [
      { id: 'A-001', status: 'ready' },
      { id: 'A-002', status: 'draft' },
    ],
  );
  try {
    const { cfg, queue, views } = viewsOf(dir);
    assert.equal(cfg.statuses.pendingAuth.includes('draft'), true); // 收紧方向的扩展合法
    const draft = views.find((v) => v.row.id === 'A-002');
    assert.equal(draft.category, 'pendingAuth');
    expectCode(() => buildDispatch(draft, queue, cfg, DRY), 'TASK_NOT_AUTHORIZED');
    expectCode(() => buildDispatch(draft, queue, cfg, { ...DRY, force: true, channel: 'mock' }), 'TASK_NOT_AUTHORIZED'); // force/channel 均不可越过
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3 · 整体换词汇表放行，但旧 proposed 行归未知状态 → TASK_STATUS_UNKNOWN（绝不自动可执行）', () => {
  const dir = makeRepo(
    {
      queuePath: 'Q.md',
      statuses: {
        known: ['draft', 'ready', 'doing', 'review', 'accepted'],
        done: ['accepted'],
        reviewable: ['review'],
        executable: ['ready'],
        pendingAuth: ['draft'],
        inProgress: ['doing'],
        blocked: [],
      },
    },
    [
      { id: 'A-001', status: 'ready' },
      { id: 'A-002', status: 'proposed' },
    ],
  );
  try {
    const { cfg, queue, views } = viewsOf(dir);
    const legacy = views.find((v) => v.row.id === 'A-002');
    assert.equal(legacy.category, 'unknown'); // 旧字面量不在新词汇表 → 未知状态
    expectCode(() => buildDispatch(legacy, queue, cfg, { ...DRY, force: true, channel: 'mock' }), 'TASK_STATUS_UNKNOWN'); // fail-closed
    const ready = views.find((v) => v.row.id === 'A-001');
    const oc = buildDispatch(ready, queue, cfg, { ...DRY, channel: 'mock', run: true }); // 新词汇表下授权正路照常
    assert.ok(oc.result && oc.result.ok);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3 · CLI fail-closed：待授权锚点违例令 status/next/providers/dispatch 全命令停机', () => {
  const dir = makeRepo(
    { queuePath: 'Q.md', statuses: { executable: ['ready', 'changes_requested', 'proposed'], pendingAuth: [] } },
    [{ id: 'A-001', status: 'ready' }],
  );
  try {
    for (const args of [['status', '--root', dir], ['next', '--root', dir], ['providers', '--root', dir], ['dispatch', 'A-001', '--root', dir]]) {
      const r = cli(args);
      assert.equal(r.code, 1, `命令 ${args[0]} 应以退出码 1 停机`);
      assert.ok(r.err.includes('CONFIG_INVALID'), `命令 ${args[0]} 应报 CONFIG_INVALID`);
      assert.ok(r.err.includes('待授权'), `命令 ${args[0]} 错误消息应说明待授权锚点`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3 · 授权正路不受影响：队列人工流转 proposed→ready 后调度照常（授权仍由用户明确作出）', () => {
  const dir = makeRepo({ queuePath: 'Q.md' }, [{ id: 'A-001', status: 'proposed' }]);
  try {
    // 授权前：pendingAuth 双保险拒绝（--force/--channel 均不可越过）
    const { cfg, queue, views } = viewsOf(dir);
    expectCode(() => buildDispatch(views[0], queue, cfg, { ...DRY, force: true, channel: 'mock' }), 'TASK_NOT_AUTHORIZED');
    // 授权后（人工把队列行 proposed→ready——本测试模拟授权已完成的状态）：
    const dir2 = makeRepo({ queuePath: 'Q.md' }, [{ id: 'A-001', status: 'ready' }]);
    try {
      const r = cli(['dispatch', 'A-001', '--channel', 'mock', '--run', '--root', dir2]);
      assert.equal(r.code, 0);
      assert.ok(r.out.includes('模拟执行结果'));
    } finally {
      rmSync(dir2, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3 · providers 护栏展示新增待授权锚点说明（授权决策归用户）', () => {
  const dir = makeRepo({ queuePath: 'Q.md' }, [{ id: 'A-001', status: 'ready' }]);
  try {
    const r = cli(['providers', '--root', dir]);
    assert.equal(r.code, 0);
    assert.ok(r.out.includes('任务授权锚点'));
    assert.ok(r.out.includes('proposed'));
    assert.ok(r.out.includes('TASK_QUEUE.md'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- R1 复核批 · F3 · 可调度入口锚点（复核验收场景：同一队列两次配置加载） ----------
// 复核实证：自定义待授权状态（draft）只改配置移入 executable 即通过 Mock 调度与模拟执行，
// 队列/任务卡不动。修订后 executable/reviewable（仅有的两个调度入口）成员锚定协议级字面量，
// 可调度资格独立于可编辑的状态分组——配置只能收紧，授权唯一正路是用户人工流转队列。

test('F3 复核 · 同一队列两次配置加载：draft 移入 executable 的配置编辑被拒，模拟执行不得发生', () => {
  const vocab = (executable, pendingAuth) => ({
    queuePath: 'Q.md',
    statuses: {
      known: ['draft', 'ready', 'doing', 'review', 'accepted'],
      done: ['accepted'],
      reviewable: ['review'],
      executable,
      pendingAuth,
      inProgress: ['doing'],
      blocked: [],
    },
  });
  const rows = [
    { id: 'A-001', status: 'ready' },
    { id: 'A-002', status: 'draft' },
  ];
  // 第一次加载：draft 是自定义待授权状态 → TASK_NOT_AUTHORIZED（--force/--channel 均不可越过）
  const dir = makeRepo(vocab(['ready'], ['draft']), rows);
  try {
    const { cfg, queue, views } = viewsOf(dir);
    const draft = views.find((v) => v.row.id === 'A-002');
    assert.equal(draft.category, 'pendingAuth');
    expectCode(() => buildDispatch(draft, queue, cfg, { ...DRY, force: true, channel: 'mock' }), 'TASK_NOT_AUTHORIZED');
    const r1 = cli(['dispatch', 'A-002', '--channel', 'mock', '--run', '--root', dir]);
    assert.equal(r1.code, 1);
    assert.ok(r1.err.includes('TASK_NOT_AUTHORIZED'));
    // 同词汇表下授权正路不受影响：ready 任务照常 mock 模拟执行
    const ready = views.find((v) => v.row.id === 'A-001');
    const oc = buildDispatch(ready, queue, cfg, { ...DRY, channel: 'mock', run: true });
    assert.ok(oc.result && oc.result.ok);
    // 第二次加载：只改配置（draft 移入 executable、pendingAuth 清空）——队列/任务卡仍是 draft
    writeFileSync(join(dir, 'harness.config.json'), JSON.stringify({ idPattern: '^A-[0-9]{3}$', ...vocab(['draft', 'ready'], []) }));
    expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '协议级字面量');
    const r2 = cli(['dispatch', 'A-002', '--channel', 'mock', '--run', '--root', dir]);
    assert.equal(r2.code, 1);
    assert.ok(r2.err.includes('CONFIG_INVALID'), '配置编辑后必须 CONFIG_INVALID 停机');
    assert.ok(r2.err.includes('statuses.executable'));
    assert.ok(!r2.out.includes('模拟执行结果'), 'draft 任务不得经配置编辑通过 Mock 模拟执行');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3 复核 · draft 移入 reviewable 同样被拒（审查入口是第二个调度入口，--run 同样可达）', () => {
  const dir = makeRepo(
    {
      queuePath: 'Q.md',
      statuses: {
        known: ['draft', 'ready', 'doing', 'review', 'accepted'],
        done: ['accepted'],
        reviewable: ['draft', 'review'],
        executable: ['ready'],
        pendingAuth: [],
        inProgress: ['doing'],
        blocked: [],
      },
    },
    [{ id: 'A-002', status: 'draft' }],
  );
  try {
    expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', 'statuses.reviewable');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- R1 复核批 · F2 · 命令首位语法校验（保留字/赋值形态在 shell 命令位不是命令名） ----------

test('F2 复核 · 命令首位 NAME= 赋值形态拒绝（shell 解析为变量赋值）；modelRef 同形放行（参数位是字面量）', () => {
  for (const command of ['EXAMPLE=value', 'EXAMPLE=', 'PATH=/usr/bin:/bin']) {
    const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command } } }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '歧义词');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const dir = makeRepo({ queuePath: 'Q.md', providers: { 'opencode-glm': { modelRef: 'A=B' } } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    const cfg = loadConfig({ root: dir }); // --model 值位无首位语义，同形词元合法
    assert.equal(cfg.providers['opencode-glm'].modelRef, 'A=B');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 复核 · 命令首位 shell 保留字拒绝（if 在命令位是保留字）；大小写敏感（IF 是合法命令名）', () => {
  for (const command of ['if', 'while', 'case', 'time', 'function']) {
    const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command } } }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '歧义词');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command: 'IF' } } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    const cfg = loadConfig({ root: dir });
    assert.equal(cfg.providers.mock.command, 'IF');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 复核 · renderArgv 首位歧义词加引号（展示层独立防线，不依赖 config 拒绝）', () => {
  assert.equal(renderArgv(['if', 'x']), "'if' x");
  assert.equal(renderArgv(['EXAMPLE=value', 'x']), "'EXAMPLE=value' x");
  assert.equal(renderArgv(['harness-mock', 'if']), 'harness-mock if'); // 非首位无首位语义，安全词元原样
});

// ---------- R1-R2 复审批 · F3 · pendingAuth 侧锚点（复核实证：协议可调度字面量可被配置标为待授权） ----------
// 复核实证：同一队列写 ready（用户已授权），第一次加载 executable:['changes_requested'] +
// pendingAuth:['proposed','ready'] 把任务改判待授权；第二次删掉覆盖恢复默认分组，同一任务通过
// Mock 调度与模拟执行——授权状态随配置往返翻转。修订后协议可调度字面量（ready/changes_requested/
// review/fix-done）进入 pendingAuth 即加载期 CONFIG_INVALID：配置收紧只能缩减调度入口分组，
// 不得把队列里已授权字面量重新定义为「待用户批准」。

test('F3 复审批 · 配置往返：ready 标为待授权的配置被拒，删覆盖后同一队列按人工授权正路调度', () => {
  const rows = [{ id: 'A-001', status: 'ready' }];
  // 第一次加载：覆盖配置把协议可调度字面量 ready 塞进 pendingAuth → 加载期拒绝
  const dir = makeRepo(
    { queuePath: 'Q.md', statuses: { executable: ['changes_requested'], pendingAuth: ['proposed', 'ready'] } },
    rows,
  );
  try {
    expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '协议级可调度字面量');
    const r1 = cli(['dispatch', 'A-001', '--channel', 'mock', '--run', '--root', dir]);
    assert.equal(r1.code, 1);
    assert.ok(r1.err.includes('CONFIG_INVALID'), '配置编辑必须 CONFIG_INVALID 停机');
    assert.ok(r1.err.includes('statuses.pendingAuth'));
    assert.ok(!r1.out.includes('模拟执行结果'), '同队列任务不得经配置往返被改判后翻转调度结果');
    // 第二次加载：仅移除状态覆盖（恢复默认分组）——队列/任务卡未动，ready 照人工授权正路调度
    writeFileSync(join(dir, 'harness.config.json'), JSON.stringify({ idPattern: '^A-[0-9]{3}$', queuePath: 'Q.md' }));
    const r2 = cli(['dispatch', 'A-001', '--channel', 'mock', '--run', '--root', dir]);
    assert.equal(r2.code, 0);
    assert.ok(r2.out.includes('模拟执行结果'), '删覆盖后同一队列应按用户人工授权（ready）正路调度');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3 复审批 · 四个协议可调度字面量逐一拒绝进 pendingAuth（决策表；调度入口分组同步收窄避开互斥）', () => {
  const cases = [
    // [字面量, 调度入口收窄（让该字面量可合法移出调度入口，只剩 pendingAuth 一条违规路径）]
    ['ready', { executable: ['changes_requested'] }],
    ['changes_requested', { executable: ['ready'] }],
    ['review', { reviewable: ['fix-done'] }],
    ['fix-done', { reviewable: ['review'] }],
  ];
  for (const [literal, narrow] of cases) {
    const dir = makeRepo(
      { queuePath: 'Q.md', statuses: { ...narrow, pendingAuth: ['proposed', literal] } },
      [{ id: 'A-001', status: 'ready' }],
    );
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', 'statuses.pendingAuth');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

// ---------- R1-R2 复审批 · F2 · 首位校验补全（追加赋值 NAME+= / zsh 保留字 repeat） ----------
// bash/zsh 实测：命令首位的 NAME+=value 均解析为追加赋值（变量被改写、命令名不执行）；
// zsh -f 实测 repeat 是保留字（parse error），bash 视作普通命令名——展示面向 POSIX sh/bash/zsh，
// 首位保守拒绝；保留字区分大小写不变（REPEAT 是合法命令名）。

test('F2 复审批 · 命令首位 NAME+= 追加赋值与 zsh 保留字 repeat 拒绝；REPEAT/modelRef 同形放行', () => {
  for (const command of ['EXAMPLE+=value', 'EXAMPLE+=', 'PATH+=/usr/local/bin', 'repeat']) {
    const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command } } }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '歧义词');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const dir = makeRepo(
    { queuePath: 'Q.md', providers: { mock: { command: 'REPEAT' }, 'opencode-glm': { modelRef: 'A+=B' } } },
    [{ id: 'A-001', status: 'ready' }],
  );
  try {
    const cfg = loadConfig({ root: dir }); // 大写 REPEAT 是合法命令名；modelRef 走 --model 值位无首位语义
    assert.equal(cfg.providers.mock.command, 'REPEAT');
    assert.equal(cfg.providers['opencode-glm'].modelRef, 'A+=B');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 复审批 · renderArgv：首位追加赋值与 repeat 加引号；非首位同形词原样', () => {
  assert.equal(renderArgv(['EXAMPLE+=value', 'x']), "'EXAMPLE+=value' x");
  assert.equal(renderArgv(['repeat', 'x']), "'repeat' x");
  assert.equal(renderArgv(['harness-mock', 'repeat']), 'harness-mock repeat'); // 非首位无首位语义
  assert.equal(renderArgv(['harness-mock', 'NAME+=value']), 'harness-mock NAME+=value');
});

// ---------- R1-R3 复审批 · F2 · zsh 语义补全（「=」开头词元等号展开 + foreach/nocorrect 保留字） ----------
// 复审证据本地复验（zsh -f 实测）：「=」开头的词元在任意词位（含参数位与 --model 值位）都被
// **等号展开**改写为命令绝对路径（=printf → /usr/bin/printf），加引号后按字面值往返；
// foreach 命令位 parse error、nocorrect 被吞作前置修饰符（均不是「运行名叫 X 的命令」），
// bash 对两者视作普通命令名——首位保守拒绝；中置「=」（如 a=b）无展开语义，放行。

test('F2 复审批 · 「=」开头词元拒绝（zsh 等号展开发生在命令位与参数位）；中置「=」放行', () => {
  for (const providers of [
    { mock: { command: '=printf' } }, // 命令位：zsh 会展开执行别的命令
    { 'opencode-glm': { modelRef: '=printf' } }, // 参数位：--model 值同样被展开（README 承诺原样保留）
    { 'opencode-glm': { modelRef: '=zhipuai/glm' } },
  ]) {
    const dir = makeRepo({ queuePath: 'Q.md', providers }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '命令词元');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const dir = makeRepo({ queuePath: 'Q.md', providers: { 'opencode-glm': { modelRef: 'a=b/c' } } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    const cfg = loadConfig({ root: dir }); // 中置/值内「=」不是等号展开（zsh 只展开「=」开头），放行锚
    assert.equal(cfg.providers['opencode-glm'].modelRef, 'a=b/c');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 复审批 · zsh 保留字 foreach/nocorrect 首位拒绝；大小写敏感（FOREACH 是合法命令名）', () => {
  for (const command of ['foreach', 'nocorrect']) {
    const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command } } }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '歧义词');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command: 'FOREACH' } } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    const cfg = loadConfig({ root: dir });
    assert.equal(cfg.providers.mock.command, 'FOREACH');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 复审批 · renderArgv：「=」开头词元任意位加引号（含参数位）；foreach/nocorrect 首位加引号', () => {
  assert.equal(renderArgv(['print', '-r', '--', '=printf']), "print -r -- '=printf'"); // 参数位（复审原例）
  assert.equal(renderArgv(['opencode', 'run', '--model', '=x']), "opencode run --model '=x'"); // --model 值位
  assert.equal(renderArgv(['=printf', 'x']), "'=printf' x"); // 命令位同样加引号
  assert.equal(renderArgv(['foreach', 'x']), "'foreach' x");
  assert.equal(renderArgv(['nocorrect', 'x']), "'nocorrect' x");
  assert.equal(renderArgv(['harness-mock', 'foreach']), 'harness-mock foreach'); // 非首位无首位语义
  assert.equal(renderArgv(['harness-mock', 'a=b']), 'harness-mock a=b'); // 中置「=」无展开语义，原样
});

test('F2 复审批 · 渲染文本经 zsh/bash 重新解析按字面值往返（本地 shell 内建捕获；无 zsh 跳过）', () => {
  if (!existsSync('/bin/zsh')) return; // 非 macOS/无 zsh 环境：纯逻辑断言已覆盖 quoting 决策，跳过
  // 参数位往返：渲染文本交 zsh 重新解析，捕获到的参数必须等于原字面值
  const line = renderArgv(['print', '-r', '--', '=printf']);
  assert.equal(line, "print -r -- '=printf'");
  const r = spawnShell('/bin/zsh', ['-f', '-c', line], { keepOut: true });
  assert.equal(r.status, 0);
  assert.equal(r.out, '=printf\n');
  // 反向锚：不加引号的裸词元确会被等号展开（证明引号不是多余的）
  const bare = spawnShell('/bin/zsh', ['-f', '-c', 'print -r -- =printf'], { keepOut: true });
  assert.notEqual(bare.out, '=printf\n');
  // bash 无等号展开，quoting 后同样按字面值往返（展示面向三类 shell，不破 bash 语义）
  if (existsSync('/bin/bash')) {
    const bline = renderArgv(['printf', '%s\\n', '=printf']);
    assert.equal(bline, `printf '%s\\n' '=printf'`);
    const b = spawnShell('/bin/bash', ['-c', bline], { keepOut: true });
    assert.equal(b.status, 0);
    assert.equal(b.out, '=printf\n');
  }
});

// ---------- R1-R4 复审批 · F2 · Zsh 首词 end/noglob + 保留字/前置修饰符全量对照 + 引号不中和内建 ----------
// 复审（§十五）实证两点：end 裸词是 zsh 保留字（parse error）；noglob 加单引号后仍吞下一词
// （zshmisc(1) PRECOMMAND MODIFIERS 明示：前置修饰符除 nocorrect（保留字）外都是内建命令——内建
// 不受「保留字引号内不识别」约束）。本轮按声明支持的 shell（POSIX sh / bash / zsh）做语法对照
// 全量核查（zshmisc/bash 手册源 + 三 shell 实测 2026-11-23，zsh 5.9 / bash 3.2），首位词表落位两类：
// ① 语法保留字（引号可中和）：+end（zsh parse error）、+in（zsh 视作字面命令名 127、bash·sh 首位
//    syntax error——跨 shell 保守拒绝，同 repeat/foreach 先例）；
// ② 引号不中和内建（新类 RESISTANT_BUILTIN_WORDS）：noglob/exec/command/builtin/eval/source/.
//    + zsh 声明族 declare/export/float/integer/local/readonly/typeset（zshmisc 列为保留字、实测
//    引号前后行为一致——仍按同名内建执行；配置层必须承担拒绝，渲染引号仅文本引用）。
// 实测另发现 while/until 裸词令 zsh 挂起等待补全输入（看门狗杀）——比 parse error 更强的拒绝理由；
// stdin=/dev/null 也无法阻止（zsh 对不完整复合语法直接等输入）。: 是唯一放行的同名内建（空操作、
// 丢弃参数、引号前后一致，无载荷吞并与语义改写面）。

const FIRST_WORD_TABLE = [
  // [词, zsh 裸词行为, bash 裸词行为]——类：parse=parse/syntax error（语法位）/
  // hang=挂起（看门狗杀）/ resist=同名内建接管（任何非 127 退出）/ notfound=字面命令名查找（127）
  ['end', 'parse', 'notfound'],
  ['in', 'notfound', 'parse'],
  ['noglob', 'resist', 'notfound'],
  ['exec', 'resist', 'resist'],
  ['command', 'resist', 'resist'],
  ['builtin', 'resist', 'resist'],
  ['eval', 'resist', 'resist'],
  ['source', 'resist', 'resist'],
  ['.', 'resist', 'resist'],
  ['declare', 'resist', 'resist'],
  ['export', 'resist', 'resist'],
  ['float', 'resist', 'notfound'],
  ['integer', 'resist', 'notfound'],
  ['local', 'resist', 'resist'], // bash：can only be used in a function（exit 1，仍非字面命令名）
  ['readonly', 'resist', 'resist'],
  ['typeset', 'resist', 'resist'],
  ['while', 'hang', 'parse'],
  ['until', 'hang', 'parse'],
];

test('F2 复审批 · 首词全量对照表逐词 CONFIG_INVALID（保留字 + 引号不中和内建）；大小写复合词/modelRef/: 放行锚', () => {
  for (const [command] of FIRST_WORD_TABLE) {
    const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command } } }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', '歧义词');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const dir = makeRepo(
    { queuePath: 'Q.md', providers: { mock: { command: 'ENDZONE' }, 'opencode-glm': { modelRef: 'end/noglob' } } },
    [{ id: 'A-001', status: 'ready' }],
  );
  try {
    const cfg = loadConfig({ root: dir }); // 大写+复合词整词匹配（ENDZONE ≠ end）；modelRef 走 --model 值位无首位语义
    assert.equal(cfg.providers.mock.command, 'ENDZONE');
    assert.equal(cfg.providers['opencode-glm'].modelRef, 'end/noglob');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const dir2 = makeRepo({ queuePath: 'Q.md', providers: { mock: { command: ':' } } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    assert.equal(loadConfig({ root: dir2 }).providers.mock.command, ':'); // 唯一放行的同名内建：空操作、丢弃参数、引号前后一致
  } finally {
    rmSync(dir2, { recursive: true, force: true });
  }
});

test('F2 复审批 · 实际首词行为表驱动探针（真 shell 解析逐词对照上表；无对应 shell 跳过该列）', () => {
  // R1-R5 复审批：探针走 spawnShell——最小环境 + stdout 丢弃（export/declare/typeset 裸词枚举的是
  // 最小环境而非宿主变量，且分类只消费 status/signal/stderr，stdout 不进 Node 缓冲）。
  const probe = (shell, args) => spawnShell(shell, args);
  const classOf = (shell, cls, r) => {
    if (cls === 'hang') return r.signal !== null; // 挂起等输入，被看门狗杀（zsh 对不完整复合语法直接等输入）
    if (cls === 'parse') {
      return shell.endsWith('zsh') ? r.status === 1 && /parse error/.test(r.err) : r.status === 2 && /syntax error/.test(r.err);
    }
    if (cls === 'notfound') return r.status === 127;
    if (cls === 'resist') return r.status !== null && r.status !== 127; // 同名内建接管：非 127 的任何退出
    return false;
  };
  for (const [w, zshClass, bashClass] of FIRST_WORD_TABLE) {
    if (existsSync('/bin/zsh')) {
      const r = probe('/bin/zsh', ['-f', '-c', w]);
      assert.ok(
        classOf('/bin/zsh', zshClass, r),
        `zsh 裸词「${w}」实测应属 ${zshClass}（实际 status=${r.status} signal=${r.signal} err=${(r.err.trim().split('\n')[0] || '').slice(0, 80)}）`,
      );
    }
    if (existsSync('/bin/bash')) {
      const r = probe('/bin/bash', ['-c', w]);
      assert.ok(
        classOf('/bin/bash', bashClass, r),
        `bash 裸词「${w}」实测应属 ${bashClass}（实际 status=${r.status} signal=${r.signal} err=${(r.err.trim().split('\n')[0] || '').slice(0, 80)}）`,
      );
    }
  }
});

test('F2 复审批 · 引号中和性表驱动探针：保留字可中和（127）、引号不中和内建仍执行（含复审 noglob 原例）', () => {
  if (!existsSync('/bin/zsh')) return;
  const probe = (snippet) => spawnShell('/bin/zsh', ['-f', '-c', snippet], { keepOut: true }); // stdout 是受控 marker
  // 保留字：引号 → 按字面命令名查找（command not found 127）——引号对这类词是有效防线
  for (const snippet of ["'nocorrect' print -r -- marker", "'end' print -r -- marker"]) {
    const r = probe(snippet);
    assert.equal(r.status, 127, `「${snippet}」引号应中和保留字（127），实际 status=${r.status} err=${r.err.trim()}`);
  }
  // 引号不中和内建：加引号后仍按同名内建执行——下一词成真实载荷，渲染引号仅文本引用
  const RESISTANT = [
    ["'noglob' print -r -- marker", 'marker\n'], // §十五 复审原例精确回放
    ["'builtin' print -r -- marker", 'marker\n'],
    ["'eval' print -r -- marker", 'marker\n'],
    ["'exec' /bin/echo marker-exec", 'marker-exec\n'],
    ["'source' /dev/null && echo src-ok", 'src-ok\n'],
    ["'.' /dev/null && echo dot-ok", 'dot-ok\n'],
  ];
  for (const [snippet, expected] of RESISTANT) {
    const r = probe(snippet);
    assert.equal(r.status, 0, `「${snippet}」引号不中和内建（仍按同名内建执行），实际 status=${r.status} err=${r.err.trim()}`);
    assert.equal(r.out, expected, `「${snippet}」引号后仍执行了同名内建（下一词成真实载荷）`);
  }
});

test('F2 复审批 · renderArgv：end/noglob/引号不中和内建首位加引号（歧义显形）；非首位原样', () => {
  for (const w of ['end', 'noglob', 'exec', 'command', 'builtin', 'eval', 'source', '.']) {
    assert.equal(renderArgv([w, 'x']), `'${w}' x`);
  }
  // 非首位无首位语义：安全词元原样（引号不中和类在参数位是字面字符串）
  assert.equal(renderArgv(['harness-mock', 'end']), 'harness-mock end');
  assert.equal(renderArgv(['harness-mock', 'noglob']), 'harness-mock noglob');
  assert.equal(renderArgv(['harness-mock', '.']), 'harness-mock .');
});

test('F2 复审批 · CLI 加载期停机：command=end/noglob → CONFIG_INVALID（模拟执行零发生）', () => {
  for (const command of ['end', 'noglob']) {
    const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command } } }, [{ id: 'A-001', status: 'ready' }]);
    try {
      const r = cli(['dispatch', 'A-001', '--channel', 'mock', '--run', '--root', dir]);
      assert.equal(r.code, 1, `command=${command} 应令 CLI 以退出码 1 停机`);
      assert.ok(r.err.includes('CONFIG_INVALID'), `应报 CONFIG_INVALID：${r.err}`);
      assert.ok(r.err.includes(command), `错误消息应点名 ${command}`);
      assert.ok(!r.out.includes('模拟执行结果'), '模拟执行不得发生');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

// ---------- R1-R5 复审批 · 回归测试自身硬化：shell 探针最小环境（P2） ----------
// 复审（§十七）实证：spawnSync 不传 env 会继承宿主环境，表中的 export/declare/typeset 裸词探针
// 在无参运行时枚举变量值并写入 stdout——被读进 Node 缓冲即违反本卡「零凭据读取」约束（即便断言
// 不打印，值也已进进程内存）。修法见文件头 spawnShell：恒传最小 env（父进程变量不进子进程）+
// 分类探针 stdout stdio ignore 丢弃。本测试用合成标记验证两道闸都不是空过。

test('F2 复审批（R1-R5）· 探针最小环境：父进程合成标记不进子进程、分类探针 stdout 恒丢弃', () => {
  if (!existsSync('/bin/zsh')) return;
  const MARK = 'HARNESS8_R1R5_PROBE_MARK';
  const prev = process.env[MARK];
  process.env[MARK] = 'synthetic-marker-value';
  try {
    // ① 最小环境下子进程看不到父进程合成标记（用退出码表达，不把任何值读进缓冲）
    const absent = spawnShell('/bin/zsh', ['-f', '-c', `[[ -z "\$${MARK}" ]]`]);
    assert.equal(absent.status, 0, `最小环境子进程不应见到父进程合成标记（status=${absent.status}）`);
    // 反向锚：继承宿主环境（旧行为）时标记在场 → [[ -z ]] 为假（status=1），证明 ① 不是空过
    const inherited = spawnSync('/bin/zsh', ['-f', '-c', `[[ -z "\$${MARK}" ]]`], { encoding: 'utf8' });
    assert.equal(inherited.status, 1, '反向锚：继承环境下合成标记应在场（[[ -z ]] 为假）');
    // ② 分类探针 stdout 丢弃：子进程即便产出 stdout 也不进 Node 缓冲（keepOut 缺省 false）
    const quiet = spawnShell('/bin/zsh', ['-f', '-c', 'print should-not-be-captured']);
    assert.equal(quiet.out, '', '分类探针 stdout 应被丢弃（out 恒空串）');
    // ③ 即便误用 keepOut 跑裸 export，最小环境下枚举的也只有最小变量集——验收复审合成标记不外泄
    const dump = spawnShell('/bin/zsh', ['-f', '-c', 'export'], { keepOut: true });
    assert.ok(!dump.out.includes('synthetic-marker-value'), '最小环境 export 枚举不得含父进程合成标记值');
  } finally {
    if (prev === undefined) delete process.env[MARK];
    else process.env[MARK] = prev;
  }
});

// ---------- R1-R5 复审批 · F2 ·「%」开头命令首位 = 作业控制 job spec（P2） ----------
// 复审（§十七）实证：SAFE_TOKEN_RE 字符集含 % → %99999 过校验进命令计划（CLI 退出码 0 照常出计划）；
// 真 shell 首位裸词 zsh/bash/sh 全部进 fg 路径（「no job control」exit 1——不是字面命令名查找的
// 127），bash/sh 加引号仍走 fg（引号中和不了，zsh 引号可中和）。修法：isCommandWordAmbiguous 补
// 「前导 %」类（config 加载期拒绝）；参数位（含 --model 值位）% 词元三 shell 实测按字面值保留。

test('F2 复审批（R1-R5）· % 开头 command 加载期 CONFIG_INVALID；modelRef 值位 % 词元放行（字面值）', () => {
  for (const command of ['%99999', '%1', '%print']) {
    const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command } } }, [{ id: 'A-001', status: 'ready' }]);
    try {
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID', command);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // modelRef 走 --model 值位（参数位字面字符串，无首位语义），% 词元放行且原样保留
  const dir = makeRepo(
    { queuePath: 'Q.md', providers: { 'opencode-glm': { modelRef: '%99999' } } },
    [{ id: 'A-001', status: 'ready' }],
  );
  try {
    assert.equal(loadConfig({ root: dir }).providers['opencode-glm'].modelRef, '%99999');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F2 复审批（R1-R5）· 实际首词语义探针：% 首位三 shell 进 fg 路径；引号仅 zsh 中和；参数位字面往返', () => {
  const run = (shell, snippet) =>
    spawnShell(shell, shell.endsWith('zsh') ? ['-f', '-c', snippet] : ['-c', snippet], { keepOut: true });
  // Linux CI 的 /bin/sh 常是 dash（无 job control：裸 %99999 走字面命令查找 127，而非 fg 的 "no job control"），
  // 与 zsh/bash 语义不同；只有具备 job control 的 shell 才参与本探针。
  const realSh = existsSync('/bin/sh') ? realpathSync('/bin/sh') : '';
  const shells = ['/bin/zsh', '/bin/bash', '/bin/sh'].filter(
    (s) => existsSync(s) && !(s === '/bin/sh' && /dash$/.test(realSh)),
  );
  for (const shell of shells) {
    const bare = run(shell, '%99999 dispatch A-001');
    assert.ok(
      bare.status === 1 && /no job control/.test(bare.err),
      `${shell} 裸词「%99999」应进 fg 路径（实际 status=${bare.status} err=${bare.err.trim()}）`,
    );
    const arg = run(shell, 'printf "[%s]" %99999');
    assert.equal(arg.status, 0);
    assert.equal(arg.out, '[%99999]', `${shell} 参数位 % 词元应按字面值保留`);
  }
  // 引号中和性：zsh 引号可中和（按字面命令名查找 127）；bash/sh 引号中和不了（仍 fg）——
  // 故 render 首 quoting 仅文本引用，真正防线是 config 加载期拒绝。
  if (existsSync('/bin/zsh')) {
    const q = run('/bin/zsh', "'%99999' dispatch A-001");
    assert.equal(q.status, 127, `zsh 引号应中和 job spec（127 字面查找），实际 ${q.status} err=${q.err.trim()}`);
  }
  for (const shell of shells.filter((s) => s !== '/bin/zsh')) {
    const q = run(shell, "'%99999' dispatch A-001");
    assert.ok(
      q.status === 1 && /no job control/.test(q.err),
      `${shell} 引号中和不了 job spec（仍 fg），实际 status=${q.status} err=${q.err.trim()}`,
    );
  }
});

test('F2 复审批（R1-R5）· renderArgv：% 首位加引号（歧义显形、仅文本引用）；参数位原样', () => {
  assert.equal(renderArgv(['%99999', 'dispatch', 'A-001']), "'%99999' dispatch A-001");
  assert.equal(renderArgv(['harness-mock', '%99999']), 'harness-mock %99999'); // 参数位字面（三 shell 实测）
});

test('F2 复审批（R1-R5）· CLI 加载期停机：command=%99999 → CONFIG_INVALID（模拟执行零发生）', () => {
  const dir = makeRepo({ queuePath: 'Q.md', providers: { mock: { command: '%99999' } } }, [{ id: 'A-001', status: 'ready' }]);
  try {
    const r = cli(['dispatch', 'A-001', '--channel', 'mock', '--run', '--root', dir]);
    assert.equal(r.code, 1, 'command=%99999 应令 CLI 以退出码 1 停机');
    assert.ok(r.err.includes('CONFIG_INVALID'), `应报 CONFIG_INVALID：${r.err}`);
    assert.ok(r.err.includes('%99999'), `错误消息应点名 %99999`);
    assert.ok(!r.out.includes('模拟执行结果'), '模拟执行不得发生');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
