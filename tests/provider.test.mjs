// T-provider（HARNESS-006 · M4 调度框架）：通道注册表/路由配置化校验、Provider Adapter 接口、
// dispatch 调度闸门（授权/通道/执行白名单）与 providers/dispatch CLI 集成。
// 权限口径测试锚：未授权任务不进调度；未确认授权通道不可用；仅 mock 可 --run；计划不含 --auto。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

import { loadConfig, DEFAULT_CONFIG, DEFAULT_PROVIDERS, DEFAULT_MODEL_ROUTING } from '../src/config.ts';
import { loadQueue } from '../src/queue.ts';
import { buildViews, resolveModel, reviewerModelOf, REVIEWER_MODEL } from '../src/model.ts';
import { MockAdapter, OpenCodeGLMAdapter, ManualAdapter, adapterFor } from '../src/adapters.ts';
import { buildDispatch, EXECUTABLE_ADAPTERS } from '../src/dispatch.ts';
import { HarnessError } from '../src/types.ts';

const HARNESS = fileURLToPath(new URL('../harness.ts', import.meta.url));
const fixturesRoot = fileURLToPath(new URL('./fixtures', import.meta.url));
const miniRoot = join(fixturesRoot, 'mini');
const miniCfg = loadConfig({ root: miniRoot });
const miniQueue = loadQueue(miniCfg);
const miniViews = buildViews(miniQueue, miniCfg);
const byId = (id) => miniViews.find((v) => v.row.id === id);

function expectCode(fn, code) {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof HarnessError, `应抛 HarnessError，实际 ${e}`);
    assert.equal(e.code, code, `错误码应为 ${code}，实际 ${e.code}（${e.message}）`);
    return e;
  }
  assert.fail(`应抛 ${code}，实际未抛出`);
}

/** 跑 CLI：返回 { code, out, err }。 */
function cli(args, opts = {}) {
  const r = spawnSync(process.execPath, [HARNESS, ...args], { encoding: 'utf8', cwd: opts.cwd ?? miniRoot });
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
}

/** 建自包含临时仓库：opencode-glm 授权置 confirmed + 可执行/待审查任务各一。 */
function makeConfirmedFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'harness-m4-'));
  writeFileSync(
    join(dir, 'harness.config.json'),
    JSON.stringify({
      project: 'm4',
      queuePath: 'Q.md',
      tasksDir: 'cards',
      workflowDoc: 'W.md',
      idPattern: '^A-[0-9]{3}$',
      providers: { 'opencode-glm': { auth: 'confirmed' } },
    }),
  );
  writeFileSync(
    join(dir, 'Q.md'),
    [
      '# m4 · 队列',
      '',
      '| ID | 优先级 | 角色 / 应用 | 状态 | 依赖 | 任务/产出 |',
      '|---|---|---|---|---|---|',
      '| A-001 | P0 | GLM / ZCode | ready | 无 | [任务卡](cards/A-001.md) |',
      '| A-002 | P1 | Qwen / OpenCode | review | 无 | [审查卡](cards/A-002.md) |',
      '',
    ].join('\n'),
  );
  mkdirSync(join(dir, 'cards'), { recursive: true });
  writeFileSync(join(dir, 'cards', 'A-001.md'), '# A-001 · 任务\n\n- 状态：ready\n');
  writeFileSync(join(dir, 'cards', 'A-002.md'), '# A-002 · 审查\n\n- 状态：review\n');
  return { dir, cfg: loadConfig({ root: dir }), views: null };
}

function confirmedViews(cfg) {
  return buildViews(loadQueue(cfg), cfg);
}

/** 基础调度选项（dry-run）。 */
const DRY = { force: false, run: false };

// ---------- 配置：通道注册表与路由校验 ----------

test('DEFAULT_PROVIDERS：六通道齐备，形态/授权/适配器配对（HARNESS-005 事实锚）', () => {
  assert.deepEqual(Object.keys(DEFAULT_PROVIDERS), ['mock', 'opencode-glm', 'zcode', 'qwen', 'codex', 'volc-ark']);
  assert.equal(DEFAULT_PROVIDERS.mock.adapter, 'mock');
  assert.equal(DEFAULT_PROVIDERS.mock.auth, 'none');
  assert.equal(DEFAULT_PROVIDERS['opencode-glm'].mode, 'api');
  assert.equal(DEFAULT_PROVIDERS['opencode-glm'].auth, 'unconfirmed'); // 授权待确认 → 不可调度
  assert.deepEqual(DEFAULT_PROVIDERS['opencode-glm'].envKeys, ['ZHIPU_API_KEY']);
  assert.equal(DEFAULT_PROVIDERS.zcode.adapter, 'manual'); // ZCode 人工接续
  assert.equal(DEFAULT_PROVIDERS.qwen.adapter, 'manual'); // Qwen 人工接续（条款）
  assert.equal(DEFAULT_PROVIDERS.codex.adapter, 'none'); // 本轮无适配器
  assert.equal(DEFAULT_PROVIDERS['volc-ark'].adapter, 'none');
  assert.equal(DEFAULT_PROVIDERS['volc-ark'].auth, 'unconfirmed');
  assert.equal(DEFAULT_CONFIG.providers, DEFAULT_PROVIDERS);
});

test('providers 逐键合并：只改 auth 不丢 command/modelRef，未提通道保持默认', () => {
  const { cfg } = makeConfirmedFixture();
  try {
    assert.equal(cfg.providers['opencode-glm'].auth, 'confirmed');
    assert.equal(cfg.providers['opencode-glm'].command, 'opencode'); // 默认值仍在（合并非替换）
    assert.equal(cfg.providers['opencode-glm'].modelRef, 'zhipuai-coding-plan/glm-5.3-flash');
    assert.equal(cfg.providers.qwen.adapter, 'manual'); // 其余通道不受影响
  } finally {
    rmSync(cfg.root, { recursive: true, force: true });
  }
});

test('providers 配置异常 → CONFIG_INVALID 拒绝加载（mode/配对/manual 越权/envKeys）', () => {
  // 注意：这里放的是 providers 的「值」（通道 id → 配置），拼装时再挂键名——双层包裹会令校验读到 undefined 走默认值（首版测试自身 bug 实录）。
  const cases = [
    { mock: { mode: 'telnet' } }, // 非法 mode（合并后其余字段来自默认）
    { qwen: { mode: 'api', adapter: 'manual' } }, // adapter 与 mode 不配对
    { 'opencode-glm': { auth: 'confirmed', command: '', modelRef: '' } }, // api 形态缺 command/modelRef
    { zcode: { command: 'zcode-cli' } }, // manual 通道不适用 command
    { 'opencode-glm': { envKeys: [123] } }, // envKeys 须字符串数组
  ];
  for (const providers of cases) {
    const dir = mkdtempSync(join(tmpdir(), 'harness-pv-'));
    try {
      writeFileSync(join(dir, 'harness.config.json'), JSON.stringify({ queuePath: 'Q.md', providers }));
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('modelRouting 配置异常 → CONFIG_INVALID（未知通道/坏正则/空 rules/坏 kind）', () => {
  // 同上：放 modelRouting 的「值」，拼装时再挂键名。
  const cases = [
    { rules: [{ rolePattern: 'glm', channel: 'nonexistent', model: 'M', app: 'A', kind: 'exec', duty: 'D' }] },
    { rules: [{ rolePattern: 'glm(', channel: 'zcode', model: 'M', app: 'A', kind: 'exec', duty: 'D' }] },
    { rules: [] },
    { rules: [{ rolePattern: 'glm', channel: 'zcode', model: 'M', app: 'A', kind: 'wild', duty: 'D' }] },
  ];
  for (const modelRouting of cases) {
    const dir = mkdtempSync(join(tmpdir(), 'harness-mr-'));
    try {
      writeFileSync(join(dir, 'harness.config.json'), JSON.stringify({ queuePath: 'Q.md', modelRouting }));
      expectCode(() => loadConfig({ root: dir }), 'CONFIG_INVALID');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

// ---------- 路由配置化 ----------

test('resolveModel：默认路由行为与 M3 等价 + channel 指向（含兜底与审查路由）', () => {
  assert.equal(resolveModel('GPT / ChatGPT').channel, 'codex');
  assert.equal(resolveModel('Qwen / OpenCode').model, 'Qwen4-Max');
  assert.equal(resolveModel('GLM Flash / ZCode').model, 'GLM-5.3 Flash'); // flash 先于 glm
  assert.equal(resolveModel('GLM Flash / ZCode').channel, 'zcode');
  assert.equal(resolveModel('GLM-5.3 / ZCode').model, 'GLM-5.3');
  assert.equal(resolveModel('火山方舟').channel, 'volc-ark');
  const fb = resolveModel('神秘角色');
  assert.equal(fb.model, '（未能识别）');
  assert.equal(fb.channel, 'zcode');
  assert.equal(reviewerModelOf().app, 'OpenCode');
  assert.equal(reviewerModelOf(miniCfg).channel, 'qwen');
  assert.equal(REVIEWER_MODEL.model, DEFAULT_MODEL_ROUTING.reviewer.model);
});

test('resolveModel：自定义路由走配置（可测试性/适配其他仓库）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-rt-'));
  try {
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({
        queuePath: 'Q.md',
        modelRouting: {
          rules: [{ rolePattern: 'glx', channel: 'mock', model: 'GLX-1', app: 'Anywhere', kind: 'exec', duty: '自定义角色' }],
        },
      }),
    );
    const cfg = loadConfig({ root: dir });
    assert.equal(resolveModel('GLX 工程师', cfg).channel, 'mock');
    assert.equal(resolveModel('GLX 工程师', cfg).model, 'GLX-1');
    assert.equal(resolveModel('GLM / ZCode', cfg).model, '（未能识别）'); // 自定义 rules 整组替换默认
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- 适配器 ----------

const mockInput = {
  taskId: 'T-002',
  op: 'exec',
  model: { channel: 'mock', model: 'GLM-5.3 Flash', app: 'ZCode', kind: 'exec', duty: 'x' },
  channelId: 'mock',
  provider: DEFAULT_PROVIDERS.mock,
  root: '/repo',
  promptCommand: 'harness prompt T-002',
  promptHeading: '执行提示词 · T-002（GLM-5.3 Flash / ZCode）',
};

test('MockAdapter：计划形态 + execute 纯本地模拟（不触网/不写文件/不含真实结论）', () => {
  const a = new MockAdapter();
  const plan = a.buildPlan(mockInput);
  assert.equal(plan.mode, 'api');
  assert.deepEqual(plan.argv, ['harness-mock', 'dispatch', 'T-002']);
  assert.deepEqual(plan.env, []);
  const result = a.execute(mockInput, plan);
  assert.equal(result.ok, true);
  assert.ok(result.summary.includes('T-002'));
  assert.ok(result.summary.includes('模拟'));
  assert.ok(result.notes.some((n) => n.includes('TASK_QUEUE')));
});

test('OpenCodeGLMAdapter：调用计划与 HARNESS-010 已验证形态一致（--standalone/--agent plan/glm-5.3-flash/--archived/无 --auto）', () => {
  const a = new OpenCodeGLMAdapter();
  const input = { ...mockInput, channelId: 'opencode-glm', provider: DEFAULT_PROVIDERS['opencode-glm'] };
  const plan = a.buildPlan(input);
  assert.deepEqual(plan.argv, [
    'opencode',
    'run',
    '--standalone',
    '--agent',
    'plan',
    '--model',
    'zhipuai-coding-plan/glm-5.3-flash',
    '--format',
    'json',
    '--archived',
    '--file',
    '<PROMPT_FILE>',
  ]);
  assert.ok(!plan.argv.includes('--auto')); // 权限红线：不自动批准
  assert.equal(a.execute, undefined); // 本轮不开放真实执行
  assert.ok(plan.notes.some((n) => n.includes('--auto'))); // 且在护栏里明说不含
  assert.ok(plan.notes.some((n) => n.includes('--standalone') && n.includes('ZHIPU_API_KEY'))); // 运行环境要求
  assert.ok(plan.notes.some((n) => n.includes('--agent plan') && n.includes('glm-5.3-flash'))); // 只读 + Flash 优先
  assert.ok(plan.notes.some((n) => n.includes('/api/coding/paas/v4') && n.includes('/api/paas/v4'))); // 计费边界
  assert.ok(plan.notes.some((n) => n.includes('harness prompt T-002'))); // 提示词来源=人工落盘
  assert.deepEqual(plan.env.map((e) => e.key), ['ZHIPU_API_KEY']);
});

test('HARNESS-011 回归：opencode-glm 默认优先 glm-5.3-flash，复杂工程可按需覆盖为 glm-5.3 且边界不松动', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-h011-'));
  try {
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({
        project: 'h011',
        queuePath: 'Q.md',
        tasksDir: 'cards',
        workflowDoc: 'W.md',
        idPattern: '^A-[0-9]{3}$',
        providers: { 'opencode-glm': { auth: 'confirmed', modelRef: 'zhipuai-coding-plan/glm-5.3' } },
      }),
    );
    writeFileSync(
      join(dir, 'Q.md'),
      ['# h011', '', '| ID | 优先级 | 角色 / 应用 | 状态 | 依赖 | 任务/产出 |', '|---|---|---|---|---|---|', '| A-001 | P0 | GLM-5.3 / ZCode | ready | 无 | [卡](cards/A-001.md) |', ''].join('\n'),
    );
    mkdirSync(join(dir, 'cards'), { recursive: true });
    writeFileSync(join(dir, 'cards', 'A-001.md'), '# A-001 · 复杂工程\n\n- 状态：ready\n');
    const cfg = loadConfig({ root: dir });
    const views = confirmedViews(cfg);
    const oc = buildDispatch(views[0], loadQueue(cfg), cfg, { ...DRY, channel: 'opencode-glm' });
    assert.deepEqual(oc.plan.argv, [
      'opencode',
      'run',
      '--standalone',
      '--agent',
      'plan',
      '--model',
      'zhipuai-coding-plan/glm-5.3',
      '--format',
      'json',
      '--archived',
      '--file',
      '<PROMPT_FILE>',
    ]);
    assert.equal(oc.result, null);
    expectCode(() => buildDispatch(views[0], loadQueue(cfg), cfg, { ...DRY, channel: 'opencode-glm', run: true }), 'DISPATCH_EXEC_NOT_OPEN');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OpenCodeGLMAdapter：env 在场性只查名字不读值（值绝不出现）', () => {
  const a = new OpenCodeGLMAdapter();
  const input = { ...mockInput, channelId: 'opencode-glm', provider: DEFAULT_PROVIDERS['opencode-glm'] };
  const before = process.env.ZHIPU_API_KEY;
  try {
    delete process.env.ZHIPU_API_KEY;
    const absent = a.buildPlan(input);
    assert.equal(absent.env[0].present, false);
    process.env.ZHIPU_API_KEY = 'SECRET-VALUE-SHOULD-NEVER-LEAK';
    const present = a.buildPlan(input);
    assert.equal(present.env[0].present, true);
    assert.ok(!JSON.stringify(present).includes('SECRET-VALUE-SHOULD-NEVER-LEAK')); // 只查在场性
  } finally {
    if (before === undefined) delete process.env.ZHIPU_API_KEY;
    else process.env.ZHIPU_API_KEY = before;
  }
});

test('ManualAdapter：人工接续三步（生成提示词→人工发起→人工归档）', () => {
  const a = new ManualAdapter();
  const plan = a.buildPlan(mockInput);
  assert.equal(plan.mode, 'manual');
  assert.equal(plan.argv, null);
  assert.equal(plan.steps.length, 3);
  assert.ok(plan.steps[0].includes('harness prompt T-002'));
  assert.ok(plan.steps[1].includes('人工'));
  assert.ok(plan.steps[2].includes('TASK_QUEUE'));
  const reviewPlan = a.buildPlan({ ...mockInput, taskId: 'T-004', op: 'review', promptCommand: 'harness review T-004' });
  assert.ok(reviewPlan.steps[0].includes('harness review T-004'));
});

test('adapterFor：none 通道 fail-closed 拒绝并指明人工路径', () => {
  expectCode(() => adapterFor(DEFAULT_PROVIDERS.codex, 'codex'), 'PROVIDER_NOT_DISPATCHABLE');
  expectCode(() => adapterFor(DEFAULT_PROVIDERS['volc-ark'], 'volc-ark'), 'PROVIDER_NOT_DISPATCHABLE');
  assert.equal(adapterFor(DEFAULT_PROVIDERS.mock, 'mock').kind, 'mock');
  assert.equal(adapterFor(DEFAULT_PROVIDERS.zcode, 'zcode').kind, 'manual');
});

test('EXECUTABLE_ADAPTERS：本轮执行白名单恒为 mock（代码级硬闸锚）', () => {
  assert.deepEqual([...EXECUTABLE_ADAPTERS], ['mock']);
});

// ---------- dispatch 闸门（mini 夹具 · 默认注册表） ----------

test('dispatch：未授权（proposed）任务不得进入调度——--force/--channel 均不可越过', () => {
  expectCode(() => buildDispatch(byId('T-005'), miniQueue, miniCfg, DRY), 'TASK_NOT_AUTHORIZED');
  expectCode(() => buildDispatch(byId('T-005'), miniQueue, miniCfg, { ...DRY, force: true }), 'TASK_NOT_AUTHORIZED');
  expectCode(() => buildDispatch(byId('T-005'), miniQueue, miniCfg, { ...DRY, channel: 'mock' }), 'TASK_NOT_AUTHORIZED');
});

test('dispatch：未知状态/进行中/阻塞/已完成各有明确拒绝码', () => {
  expectCode(() => buildDispatch(byId('T-007'), miniQueue, miniCfg, DRY), 'TASK_STATUS_UNKNOWN');
  expectCode(() => buildDispatch(byId('T-006'), miniQueue, miniCfg, DRY), 'TASK_NOT_DISPATCHABLE');
  expectCode(() => buildDispatch(byId('T-008'), miniQueue, miniCfg, DRY), 'TASK_NOT_DISPATCHABLE');
  expectCode(() => buildDispatch(byId('T-001'), miniQueue, miniCfg, DRY), 'TASK_ALREADY_DONE');
});

test('dispatch（T-002 执行类·默认路由 zcode）：人工接续计划，dry-run 无结果', () => {
  const oc = buildDispatch(byId('T-002'), miniQueue, miniCfg, DRY);
  assert.equal(oc.op, 'exec');
  assert.equal(oc.channelId, 'zcode');
  assert.equal(oc.plan.mode, 'manual');
  assert.ok(oc.plan.steps[0].includes('harness prompt T-002'));
  assert.equal(oc.result, null);
});

test('dispatch（T-004 审查类·固定路由 qwen）：人工接续计划 + review 提示词', () => {
  const oc = buildDispatch(byId('T-004'), miniQueue, miniCfg, DRY);
  assert.equal(oc.op, 'review');
  assert.equal(oc.channelId, 'qwen');
  assert.ok(oc.plan.steps[0].includes('harness review T-004'));
});

test('dispatch --channel mock：生成 api 计划；--run 走模拟执行', () => {
  const dry = buildDispatch(byId('T-002'), miniQueue, miniCfg, { ...DRY, channel: 'mock' });
  assert.equal(dry.plan.mode, 'api');
  assert.deepEqual(dry.plan.argv, ['harness-mock', 'dispatch', 'T-002']);
  assert.equal(dry.result, null);
  const run = buildDispatch(byId('T-002'), miniQueue, miniCfg, { ...DRY, channel: 'mock', run: true });
  assert.ok(run.result && run.result.ok);
  assert.ok(run.result.summary.includes('T-002'));
});

test('dispatch：未确认订阅授权通道不可用（opencode-glm / volc-ark 默认 unconfirmed）', () => {
  expectCode(() => buildDispatch(byId('T-002'), miniQueue, miniCfg, { ...DRY, channel: 'opencode-glm' }), 'PROVIDER_AUTH_UNCONFIRMED');
  expectCode(() => buildDispatch(byId('T-004'), miniQueue, miniCfg, { ...DRY, channel: 'volc-ark' }), 'PROVIDER_AUTH_UNCONFIRMED');
});

test('dispatch：codex 本轮无适配器 → PROVIDER_NOT_DISPATCHABLE；未知通道 → PROVIDER_UNKNOWN', () => {
  expectCode(() => buildDispatch(byId('T-004'), miniQueue, miniCfg, { ...DRY, channel: 'codex' }), 'PROVIDER_NOT_DISPATCHABLE');
  expectCode(() => buildDispatch(byId('T-002'), miniQueue, miniCfg, { ...DRY, channel: 'nope' }), 'PROVIDER_UNKNOWN');
});

test('dispatch 复用提示词闸门：依赖未就绪/依赖字段异常/文档缺失', () => {
  expectCode(() => buildDispatch(byId('T-003'), miniQueue, miniCfg, DRY), 'TASK_DEPS_INCOMPLETE');
  expectCode(() => buildDispatch(byId('T-010'), miniQueue, miniCfg, { ...DRY, force: true }), 'TASK_DEPS_INVALID');
  expectCode(() => buildDispatch(byId('T-009'), miniQueue, miniCfg, DRY), 'TASKDOC_MISSING');
  // 用户明示跨依赖（force）+ mock 通道：计划可生成（与 prompt --force 同口径）
  const oc = buildDispatch(byId('T-003'), miniQueue, miniCfg, { ...DRY, force: true, channel: 'mock' });
  assert.equal(oc.plan.taskId, 'T-003');
});

// ---------- dispatch（confirmed 夹具：授权确认后的 opencode-glm 调用计划） ----------

test('dispatch（auth=confirmed）：opencode-glm 生成调用计划（dry-run 不执行、无 --auto）', () => {
  const { cfg } = makeConfirmedFixture();
  try {
    const views = confirmedViews(cfg);
    const oc = buildDispatch(views[0], loadQueue(cfg), cfg, { ...DRY, channel: 'opencode-glm' });
    assert.equal(oc.op, 'exec');
    assert.equal(oc.plan.mode, 'api');
    assert.deepEqual(oc.plan.argv, [
      'opencode',
      'run',
      '--standalone',
      '--agent',
      'plan',
      '--model',
      'zhipuai-coding-plan/glm-5.3-flash',
      '--format',
      'json',
      '--archived',
      '--file',
      '<PROMPT_FILE>',
    ]);
    assert.ok(!oc.plan.argv.includes('--auto'));
    assert.equal(oc.result, null); // dry-run：即使授权确认也不执行
    const review = buildDispatch(views[1], loadQueue(cfg), cfg, { ...DRY, channel: 'opencode-glm' });
    assert.equal(review.op, 'review');
    assert.equal(review.result, null);
  } finally {
    rmSync(cfg.root, { recursive: true, force: true });
  }
});

test('dispatch --run：非 mock 通道即使授权确认也拒绝（本轮只允许 MockAdapter 执行）', () => {
  const { cfg } = makeConfirmedFixture();
  try {
    const views = confirmedViews(cfg);
    expectCode(() => buildDispatch(views[0], loadQueue(cfg), cfg, { ...DRY, channel: 'opencode-glm', run: true }), 'DISPATCH_EXEC_NOT_OPEN');
    expectCode(() => buildDispatch(byId('T-002'), miniQueue, miniCfg, { ...DRY, run: true }), 'DISPATCH_EXEC_NOT_OPEN'); // zcode 人工通道同样拒绝
  } finally {
    rmSync(cfg.root, { recursive: true, force: true });
  }
});

// ---------- CLI 集成 ----------

test('--help 退出码 0 且含七命令', () => {
  const r = cli(['--help']);
  assert.equal(r.code, 0);
  for (const cmd of ['status', 'next', 'task', 'prompt', 'review', 'providers', 'dispatch']) assert.ok(r.out.includes(cmd), `help 应含 ${cmd}`);
});

test('providers：六通道齐备，可用/人工/待授权三态如实展示 + 路由表 + 护栏', () => {
  const r = cli(['providers']);
  assert.equal(r.code, 0);
  for (const id of ['mock', 'opencode-glm', 'zcode', 'qwen', 'codex', 'volc-ark']) assert.ok(r.out.includes(id), `应列出通道 ${id}`);
  assert.ok(r.out.includes('✅ 可执行')); // mock
  assert.ok(r.out.includes('👤 人工接续')); // zcode/qwen
  assert.ok(r.out.includes('⛔ 不可用（授权待确认）')); // opencode-glm/volc-ark
  assert.ok(r.out.includes('⛔ 不入调度')); // codex
  assert.ok(r.out.includes('gpt|chatgpt|codex')); // 路由表
  assert.ok(r.out.includes('仅在场性检查，不读取值'));
  assert.ok(r.out.includes('真实模型调用未开放'));
});

test('dispatch（mini T-002）：dry-run 输出人工接续计划，退出码 0', () => {
  const r = cli(['dispatch', 'T-002']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('# 调度计划 · T-002'));
  assert.ok(r.out.includes('DRY-RUN'));
  assert.ok(r.out.includes('人工接续'));
  assert.ok(r.out.includes('harness prompt T-002'));
  assert.ok(!r.out.includes('模拟执行结果')); // 未 --run 不得出现执行结果
});

test('dispatch（T-005 proposed）：退出码 1 + TASK_NOT_AUTHORIZED', () => {
  const r = cli(['dispatch', 'T-005']);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('TASK_NOT_AUTHORIZED'));
  assert.ok(r.err.includes('不可越过授权'));
});

test('dispatch --channel mock --run：模拟执行结果落屏，退出码 0', () => {
  const r = cli(['dispatch', 'T-002', '--channel', 'mock', '--run']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('模拟执行结果'));
  assert.ok(r.out.includes('真实模型调用本轮未开放'));
});

test('dispatch --run（非 mock）：退出码 1 + DISPATCH_EXEC_NOT_OPEN', () => {
  const r = cli(['dispatch', 'T-002', '--run']);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('DISPATCH_EXEC_NOT_OPEN'));
});

test('dispatch --channel 未知通道：退出码 1 + PROVIDER_UNKNOWN；缺 ID → ARG_MISSING', () => {
  assert.equal(cli(['dispatch', 'T-002', '--channel', 'nope']).code, 1);
  assert.ok(cli(['dispatch', 'T-002', '--channel', 'nope']).err.includes('PROVIDER_UNKNOWN'));
  assert.equal(cli(['dispatch']).code, 1);
  assert.ok(cli(['dispatch']).err.includes('ARG_MISSING'));
});

test('providers/dispatch 参数纪律：providers 不吃位置参数与新选项', () => {
  assert.equal(cli(['providers', 'extra']).code, 1);
  assert.ok(cli(['providers', 'extra']).err.includes('ARG_EXTRA'));
  assert.equal(cli(['providers', '--run']).code, 1);
  assert.ok(cli(['providers', '--run']).err.includes('ARG_UNKNOWN'));
});

test('配置异常时拒绝执行：坏路由令任意命令 CONFIG_INVALID 停机（fail-closed）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-badrt-'));
  try {
    writeFileSync(
      join(dir, 'harness.config.json'),
      JSON.stringify({
        queuePath: 'Q.md',
        modelRouting: { rules: [{ rolePattern: 'glm', channel: 'ghost', model: 'M', app: 'A', kind: 'exec', duty: 'D' }] },
      }),
    );
    const r = cli(['status', '--root', dir], { cwd: tmpdir() });
    assert.equal(r.code, 1);
    assert.ok(r.err.includes('CONFIG_INVALID'));
    const d = cli(['dispatch', 'A-001', '--root', dir], { cwd: tmpdir() });
    assert.equal(d.code, 1);
    assert.ok(d.err.includes('CONFIG_INVALID'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
