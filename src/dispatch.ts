// HARNESS-006 · M4 最小调度：读取任务 → 解析通道 → 生成调度计划（默认 dry-run）。
// 硬边界（本轮权限要求，逐条对应任务指令）：
//   - 默认 dry-run：只生成计划，不发起任何模型调用；
//   - --run 执行仅对 mock 通道开放（EXECUTABLE_ADAPTERS 代码级白名单，配置不可放开）；
//   - 未授权（proposed）任务不得进入调度；未确认订阅授权的通道不可调度；
//   - 不自动重试、不并发、不执行后续任务；不更新 TASK_QUEUE；不写任何文件。

import type { HarnessConfig, ModelRec, ProviderConfig, QueueDoc, TaskView } from './types.ts';
import { HarnessError } from './types.ts';
import { resolveModel, reviewerModelOf } from './model.ts';
import { buildExecPrompt, buildReviewPrompt } from './prompt.ts';
import { adapterFor, type DispatchInput, type DispatchOp, type DispatchPlan, type DispatchResult } from './adapters.ts';

/** 本轮允许 --run 执行的适配器白名单：硬编码，不受配置影响（真实模型调用未开放）。 */
export const EXECUTABLE_ADAPTERS: readonly string[] = ['mock'];

export interface DispatchOpts {
  /** 显式通道（--channel）；缺省按角色路由（review 用 reviewer 固定路由）。 */
  channel?: string;
  /** 越过「依赖未 accepted」（与 prompt 同口径：不可越过授权/数据错误）。 */
  force: boolean;
  /** 执行调度（--run）；仅 mock 通道可用。 */
  run: boolean;
}

export interface DispatchOutcome {
  op: DispatchOp;
  model: ModelRec;
  channelId: string;
  provider: ProviderConfig;
  plan: DispatchPlan;
  /** --run 且 mock 通道时的模拟执行结果；dry-run 为 null。 */
  result: DispatchResult | null;
}

/** 调度闸门链：授权 → 状态可调度 → 通道解析 → 授权状态 → 适配器 → 提示词闸门 → （--run）执行白名单。 */
export function buildDispatch(view: TaskView, queue: QueueDoc, cfg: HarnessConfig, opts: DispatchOpts): DispatchOutcome {
  const id = view.row.id;
  if (view.statusUnknown) {
    throw new HarnessError('TASK_STATUS_UNKNOWN', `${id} 状态未知（「${view.row.statusRaw}」），拒绝调度——请先人工核对队列与配置 statuses.known`);
  }
  // 授权硬边界（与 prompt 同款双保险）：未授权任务不得进入调度，--force/--channel 均不可越过。
  if (cfg.statuses.pendingAuth.includes(view.row.status) || view.category === 'pendingAuth') {
    throw new HarnessError(
      'TASK_NOT_AUTHORIZED',
      `${id} 状态为 ${view.row.status}（待授权）：未获用户批准的任务不得进入调度，--force/--channel 亦不可越过授权边界。`,
    );
  }
  let op: DispatchOp;
  if (view.category === 'reviewPending') op = 'review';
  else if (view.category === 'executable') op = 'exec';
  else if (view.category === 'done') {
    throw new HarnessError('TASK_ALREADY_DONE', `${id} 已验收（accepted），无需调度。`);
  } else {
    throw new HarnessError(
      'TASK_NOT_DISPATCHABLE',
      `${id} 当前状态 ${view.row.status}（${view.category}）不可调度：${view.blocker ?? '详见任务文档'}。调度入口只对可执行（${cfg.statuses.executable.join('/')}）与待审查（${cfg.statuses.reviewable.join('/')}）状态开放。`,
    );
  }

  const model = op === 'review' ? reviewerModelOf(cfg) : resolveModel(view.row.role, cfg);
  const channelId = opts.channel ?? model.channel;
  const provider = cfg.providers[channelId];
  if (!provider) {
    throw new HarnessError(
      'PROVIDER_UNKNOWN',
      `未知通道「${channelId}」。已注册通道：${Object.keys(cfg.providers).join('、')}（--channel 指定或改 modelRouting 路由）。`,
    );
  }
  if (provider.auth === 'unconfirmed') {
    throw new HarnessError(
      'PROVIDER_AUTH_UNCONFIRMED',
      `通道「${channelId}」订阅授权未确认（${provider.note}）。本轮权限要求：未确认授权的通道不可调度；` +
        '确认后由用户在 harness.config.json 将该通道 auth 置为 confirmed（授权决策归用户/GPT，不代行）。',
    );
  }
  const adapter = adapterFor(provider, channelId);

  // 提示词闸门复用 prompt/review 现有口径（依赖未完成/依赖字段异常/成环/文档缺失在此拦截）。
  const promptText =
    op === 'review' ? buildReviewPrompt(view, queue, cfg, model) : buildExecPrompt(view, queue, cfg, model, opts.force);
  const input: DispatchInput = {
    taskId: id,
    op,
    model,
    channelId,
    provider,
    root: cfg.root,
    promptCommand: `harness ${op === 'review' ? 'review' : 'prompt'} ${id}`,
    promptHeading: promptText.split('\n', 1)[0].replace(/^#\s*/, ''),
  };
  const plan = adapter.buildPlan(input);

  let result: DispatchResult | null = null;
  if (opts.run) {
    // 代码级硬闸：本轮仅 mock 可执行——配置把真实通道指到任何适配器都拦在这里。
    if (!EXECUTABLE_ADAPTERS.includes(provider.adapter)) {
      throw new HarnessError(
        'DISPATCH_EXEC_NOT_OPEN',
        `通道「${channelId}」不在本轮执行白名单（仅 ${EXECUTABLE_ADAPTERS.join('/')}）。真实模型调用未开放（HARNESS-006）；上述调用计划仅供人工审阅。`,
      );
    }
    if (!adapter.execute) {
      throw new HarnessError('DISPATCH_INTERNAL', `通道「${channelId}」声明可执行但适配器缺少 execute（注册表损坏，请反馈）`);
    }
    result = adapter.execute(input, plan);
  }
  return { op, model, channelId, provider, plan, result };
}
