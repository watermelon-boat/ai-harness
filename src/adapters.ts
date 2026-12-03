// HARNESS-006 · 统一 Provider Adapter 接口与首批适配器（M4 最小调度框架）。
// 「适配器」本轮只负责生成调度计划（将来怎么调、需要什么、有什么护栏）；除 Mock 外不实现真实调用：
//   - MockAdapter：本地测试通道，唯一实现 execute（纯本地模拟：无网络、无凭据、不写文件）；
//   - OpenCodeGLMAdapter：OpenCode CLI × GLM Coding Plan 的调用计划（官方 CLI/端点，本轮不执行）；
//   - ManualAdapter：人工接续（ZCode/Qwen）——harness 只拼上下文，调用由人工交互式发起；
//   - adapter 'none'（Codex/火山方舟）：本轮未实现，dispatch 拒绝路由（adapterFor 抛错）。
// 纪律：计划不含任何凭据值（envKeys 只做在场性检查）；OpenCode 计划不使用 --auto（不自动批准工具权限）。

import { HarnessError, type ModelRec, type ProviderAdapterKind, type ProviderAuth, type ProviderConfig, type ProviderMode } from './types.ts';

export type DispatchOp = 'exec' | 'review';

/** 适配器输入：dispatch 闸门全部通过后组装（含提示词标题，供计划展示与 mock 模拟）。 */
export interface DispatchInput {
  taskId: string;
  op: DispatchOp;
  /** 路由解析出的模型分工（含 channel）。 */
  model: ModelRec;
  channelId: string;
  provider: ProviderConfig;
  /** 项目根（api 计划的工作目录）。 */
  root: string;
  /** 提示词生成命令（如 `harness prompt T-002`；manual 计划给人工复制用）。 */
  promptCommand: string;
  /** 提示词首行标题（去掉 # 前缀，如「执行提示词 · T-002（GLM-5.3 Flash / ZCode）」）。 */
  promptHeading: string;
}

export interface EnvPresence {
  key: string;
  /** 在场性检查结果（只看变量名是否在 process.env，绝不读取值）。 */
  present: boolean;
}

export interface DispatchPlan {
  taskId: string;
  op: DispatchOp;
  channelId: string;
  providerLabel: string;
  model: string;
  app: string;
  mode: ProviderMode;
  auth: ProviderAuth;
  /** api 形态：命令行计划（本轮永不执行，仅供人工审阅）；manual 形态为 null。 */
  argv: string[] | null;
  env: EnvPresence[];
  cwd: string;
  /** 人工接续步骤（manual 形态）。 */
  steps: string[];
  /** 通道说明与护栏备注。 */
  notes: string[];
  promptCommand: string;
  promptHeading: string;
}

/** Mock 通道的模拟执行结果（真实通道本轮无结果——调用未开放）。 */
export interface DispatchResult {
  channel: string;
  taskId: string;
  ok: boolean;
  summary: string;
  notes: string[];
}

export interface ProviderAdapter {
  readonly kind: ProviderAdapterKind;
  buildPlan(input: DispatchInput): DispatchPlan;
  /** 执行调度：本轮仅 MockAdapter 实现（dispatch 层另有 mock 白名单硬闸）。 */
  execute?(input: DispatchInput, plan: DispatchPlan): DispatchResult;
}

function envPresenceOf(keys: string[] | undefined): EnvPresence[] {
  return (keys ?? []).map((key) => ({ key, present: process.env[key] !== undefined }));
}

/** ---------- MockAdapter：本地模拟通道（唯一可执行） ---------- */

export class MockAdapter implements ProviderAdapter {
  readonly kind = 'mock' as const;

  buildPlan(input: DispatchInput): DispatchPlan {
    return {
      taskId: input.taskId,
      op: input.op,
      channelId: input.channelId,
      providerLabel: input.provider.label,
      model: input.model.model,
      app: input.model.app,
      mode: 'api',
      auth: input.provider.auth,
      argv: [input.provider.command ?? 'harness-mock', 'dispatch', input.taskId],
      env: [],
      cwd: input.root,
      steps: [],
      notes: ['本地模拟通道：无网络、无凭据、不写文件；本轮唯一允许 --run 执行的通道（代码级白名单，配置不可放开）'],
      promptCommand: input.promptCommand,
      promptHeading: input.promptHeading,
    };
  }

  /** 模拟执行：不发起任何模型调用、不写文件——只回填结构化占位结果，验证调度管道贯通。 */
  execute(input: DispatchInput): DispatchResult {
    return {
      channel: input.channelId,
      taskId: input.taskId,
      ok: true,
      summary: `模拟完成：${input.op === 'review' ? '独立审查' : '执行'} ${input.taskId}（${input.promptHeading}）——真实模型调用本轮未开放`,
      notes: [
        '本结果为本地模拟占位，不构成任何审查/执行结论',
        'TASK_QUEUE 状态流转与结果归档仍由人工完成（harness 不代改）',
      ],
    };
  }
}

/** ---------- OpenCodeGLMAdapter：OpenCode CLI × GLM Coding Plan 调用计划 ---------- */

export class OpenCodeGLMAdapter implements ProviderAdapter {
  readonly kind = 'opencode-glm' as const;

  buildPlan(input: DispatchInput): DispatchPlan {
    const command = input.provider.command ?? 'opencode';
    const modelRef = input.provider.modelRef ?? '';
    // HARNESS-010 已验证的非交互只读形态（HARNESS-011 收口）：
    // - --standalone：绕开 OpenCode 后台常驻服务缺 ZHIPU_API_KEY 的环境缺口（须在含 ZHIPU_API_KEY 的 shell 下人工执行）；
    // - --agent plan：内建只读 agent（拒绝 edit/bash），同时覆盖 default_agent=orchestrator 防多次模型调用；
    // - --archived：归档会话，不污染交互式会话列表；
    // - 刻意不拼 --auto：不自动批准工具权限；提示词经 --file 传入（harness 本轮不写文件，占位符见 notes）。
    const argv = [
      command,
      'run',
      '--standalone',
      '--agent',
      'plan',
      '--model',
      modelRef,
      '--format',
      'json',
      '--archived',
      '--file',
      '<PROMPT_FILE>',
    ];
    return {
      taskId: input.taskId,
      op: input.op,
      channelId: input.channelId,
      providerLabel: input.provider.label,
      model: input.model.model,
      app: input.model.app,
      mode: 'api',
      auth: input.provider.auth,
      argv,
      env: envPresenceOf(input.provider.envKeys),
      cwd: input.root,
      steps: [],
      notes: [
        '<PROMPT_FILE> = 人工运行 `' + input.promptCommand + '` 后把输出落盘的提示词文件路径（harness 本轮不写文件）',
        '运行环境（HARNESS-010 验证）：--standalone 绕开后台常驻服务缺 ZHIPU_API_KEY 缺口，人工执行须在含 ZHIPU_API_KEY 的 shell（如 zsh -ic）下触发',
        '模型与权限：常规任务优先 zhipuai-coding-plan/glm-5.3-flash（复杂工程可按需覆盖为 glm-5.3）；--agent plan 为只读模式（拒绝 edit/bash 且防 orchestrator 多调），不含 --auto',
        '计费与安全边界：仅官方 CLI + zhipuai-coding-plan（/api/coding/paas/v4 套餐端点），禁止通用 /api/paas/v4（按量计费）及其他付费通道；单次触发、失败即停、不自动重试、不并发',
      ],
      promptCommand: input.promptCommand,
      promptHeading: input.promptHeading,
    };
  }
}

/** ---------- ManualAdapter：人工接续（ZCode / Qwen） ---------- */

export class ManualAdapter implements ProviderAdapter {
  readonly kind = 'manual' as const;

  buildPlan(input: DispatchInput): DispatchPlan {
    const opLabel = input.op === 'review' ? '独立审查' : '执行';
    return {
      taskId: input.taskId,
      op: input.op,
      channelId: input.channelId,
      providerLabel: input.provider.label,
      model: input.model.model,
      app: input.model.app,
      mode: 'manual',
      auth: input.provider.auth,
      argv: null,
      env: [],
      cwd: input.root,
      steps: [
        `${input.promptCommand}　# 生成${opLabel}提示词（harness 只拼上下文，不发起调用）`,
        `人工复制输出，到 ${input.model.app} 在项目根开启会话粘贴发起（人工接续）`,
        `结论/交付人工归档；TASK_QUEUE 状态人工流转（harness 不代改）`,
      ],
      notes: [input.provider.note],
      promptCommand: input.promptCommand,
      promptHeading: input.promptHeading,
    };
  }
}

const MOCK_ADAPTER = new MockAdapter();
const OPENCODE_GLM_ADAPTER = new OpenCodeGLMAdapter();
const MANUAL_ADAPTER = new ManualAdapter();

/** 通道 → 适配器。adapter 'none'（本轮未实现）fail-closed 拒绝，指明人工路径。 */
export function adapterFor(provider: ProviderConfig, channelId: string): ProviderAdapter {
  switch (provider.adapter) {
    case 'mock':
      return MOCK_ADAPTER;
    case 'opencode-glm':
      return OPENCODE_GLM_ADAPTER;
    case 'manual':
      return MANUAL_ADAPTER;
    case 'none':
      throw new HarnessError(
        'PROVIDER_NOT_DISPATCHABLE',
        `通道「${channelId}」本轮未接入适配器（${provider.note}）。请沿用人工启动（M1 模式）；harness prompt/review 可代拼上下文。`,
      );
  }
}
