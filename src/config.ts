// 配置加载与项目根发现。
// 优先级：--config <file> > --root <dir>（读 <dir>/harness.config.json）> 自 cwd 向上发现 > git 根 + 默认。

import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { execSync } from 'node:child_process';
import {
  HarnessError,
  type HarnessConfig,
  type ModelKind,
  type ModelRouteRule,
  type ModelRoutingConfig,
  type ProviderAdapterKind,
  type ProviderAuth,
  type ProviderConfig,
  type ProviderMode,
  type StatusRules,
} from './types.ts';

const CONFIG_FILENAME = 'harness.config.json';

/**
 * 内置通道注册表（HARNESS-006，事实依据 HARNESS-005 调查）：
 * - mock：本地模拟，本轮唯一允许 dispatch --run 执行的通道（代码级硬闸，见 dispatch.ts）；
 * - opencode-glm：官方 CLI + GLM Coding Plan 指定工具内使用；订阅授权待用户确认（auth=unconfirmed）；
 * - zcode：无外部驱动面（§4.2），人工接续；
 * - qwen：Token Plan 条款禁止非交互/自动化批量调用（§4.5），人工接续；
 * - codex：本轮未实现调用适配器；登录态在 ~/.codex，harness 不读取；
 * - volc-ark：超额按量计费风险且订阅授权未确认（§4.6），不入调度面。
 */
export const DEFAULT_PROVIDERS: Record<string, ProviderConfig> = {
  mock: {
    mode: 'api',
    label: 'Mock · 本地测试',
    auth: 'none',
    adapter: 'mock',
    note: '本地模拟通道：无网络、无凭据、不写文件——本轮唯一允许执行的通道（HARNESS-006 权限要求）',
    command: 'harness-mock',
  },
  'opencode-glm': {
    mode: 'api',
    label: 'OpenCode CLI × GLM Coding Plan',
    auth: 'unconfirmed',
    adapter: 'opencode-glm',
    note: '官方 CLI（opencode run --standalone --agent plan）+ GLM Coding Plan 套餐端点（HARNESS-010 已验证）；常规任务优先 glm-5.3-flash（复杂工程可按需覆盖为 glm-5.3）；订阅授权待用户确认，确认前不可调度',
    command: 'opencode',
    // HARNESS-008（F1）核实中国侧 provider 为 zhipuai-coding-plan（Z.AI 国际侧为 zai-coding-plan，可 harness.config.json 覆盖）；
    // HARNESS-010/011 收口：默认常规任务优先模型 glm-5.3-flash，复杂工程可按需在 harness.config.json 覆盖为 zhipuai-coding-plan/glm-5.3。
    modelRef: 'zhipuai-coding-plan/glm-5.3-flash',
    envKeys: ['ZHIPU_API_KEY'],
  },
  zcode: {
    mode: 'manual',
    label: 'ZCode 桌面（人工接续）',
    auth: 'confirmed',
    adapter: 'manual',
    note: '无外部驱动面（HARNESS-005 §4.2）——沿用 M1 人工启动 + 文件交接',
  },
  qwen: {
    mode: 'manual',
    label: 'OpenCode × Qwen Token Plan（人工接续）',
    auth: 'confirmed',
    adapter: 'manual',
    note: 'Token Plan 条款禁止非交互式/自动化批量调用（HARNESS-005 §4.5）——harness 只拼上下文，人工在 OpenCode 交互式发起',
  },
  codex: {
    mode: 'manual',
    label: 'ChatGPT / Codex（本轮无适配器）',
    auth: 'confirmed',
    adapter: 'none',
    note: '本轮未实现调用适配器（HARNESS-006 首批范围）；登录态在 ~/.codex，harness 不读取',
  },
  'volc-ark': {
    mode: 'manual',
    label: '火山方舟 Agent Plan（不入调度）',
    auth: 'unconfirmed',
    adapter: 'none',
    note: '超额按量计费风险且订阅授权未确认（HARNESS-005 §4.6）——不入调度面，维持获批 brief 人工触发',
  },
};

/** 内置角色路由（与 M3 MODEL_RULES 行为等价 + 通道指向；审查/兜底沿用协议 §2 分工）。 */
export const DEFAULT_MODEL_ROUTING: ModelRoutingConfig = {
  rules: [
    { rolePattern: 'gpt|chatgpt|codex', channel: 'codex', model: 'GPT-6.2 Sol', app: 'ChatGPT / Codex', kind: 'plan', duty: '产品取舍、设计、关键验收与终审' },
    { rolePattern: 'qwen|opencode', channel: 'qwen', model: 'Qwen4-Max', app: 'OpenCode', kind: 'review', duty: '只读独立审查、需求覆盖、第二意见' },
    { rolePattern: 'flash', channel: 'zcode', model: 'GLM-5.3 Flash', app: 'ZCode', kind: 'exec', duty: '明确范围的常规工程任务' },
    { rolePattern: 'glm|zcode', channel: 'zcode', model: 'GLM-5.3', app: 'ZCode', kind: 'exec', duty: '复杂工程与疑难根因' },
    { rolePattern: '火山|方舟|volc', channel: 'volc-ark', model: '火山方舟（Agent Plan）', app: '火山方舟', kind: 'art', duty: '获批美术资产候选生产' },
  ],
  fallback: { rolePattern: '', channel: 'zcode', model: '（未能识别）', app: '—', kind: 'exec', duty: '角色列无法匹配已知模型分工，请人工指派' },
  reviewer: { rolePattern: '', channel: 'qwen', model: 'Qwen4-Max', app: 'OpenCode', kind: 'review', duty: '只读独立审查、需求覆盖、第二意见；终验/发布授权归 GPT/用户' },
};

/** 无显式 project 配置时的缺省项目名：取项目根目录名（目录即身份，零业务预设；HARNESS-012 解耦）。
 * 根为文件系统根等无名字形态时退回「project」占位。 */
export function defaultProjectOf(root: string): string {
  const base = basename(root);
  return base.length > 0 && base !== '/' && base !== '.' ? base : 'project';
}

/** 默认配置 = 通用缺省布局（项目专属布局一律由项目根 harness.config.json 提供；HARNESS-012 解耦）。 */
export const DEFAULT_CONFIG: Omit<HarnessConfig, 'root' | 'project'> = {
  queuePath: 'docs/workflow/TASK_QUEUE.md',
  tasksDir: 'docs/workflow/tasks',
  workflowDoc: 'docs/AI_WORKFLOW.md',
  templateDoc: 'docs/workflow/TASK_TEMPLATE.md',
  idPattern: '^[A-Z][A-Z0-9]*-[0-9]{3,}$',
  priorityPattern: '^P([0-9]+)$',
  statuses: {
    known: ['proposed', 'ready', 'doing', 'review', 'changes_requested', 'accepted', 'blocked', 'fix-done'],
    done: ['accepted'],
    reviewable: ['review', 'fix-done'],
    executable: ['ready', 'changes_requested'],
    pendingAuth: ['proposed'],
    inProgress: ['doing'],
    blocked: ['blocked'],
  },
  providers: DEFAULT_PROVIDERS,
  modelRouting: DEFAULT_MODEL_ROUTING,
};

export interface LoadConfigOpts {
  root?: string;
  config?: string;
}

/** 自 start 逐级向上寻找 harness.config.json，返回其绝对路径或 null。 */
function discoverConfig(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    const candidate = join(dir, CONFIG_FILENAME);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** git 根（失败返回 null——不在 git 仓库内不算错误）。 */
function gitRoot(cwd: string): string | null {
  try {
    const out = execSync('git rev-parse --show-toplevel', { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const trimmed = out.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function validateStatuses(statuses: Partial<StatusRules>, where: string): StatusRules {
  const merged: StatusRules = { ...DEFAULT_CONFIG.statuses, ...statuses };
  const groups: (keyof StatusRules)[] = ['done', 'reviewable', 'executable', 'pendingAuth', 'inProgress', 'blocked'];
  for (const g of groups) {
    const arr = merged[g];
    if (!Array.isArray(arr) || arr.some((s) => typeof s !== 'string')) {
      throw new HarnessError('CONFIG_INVALID', `${where}：statuses.${g} 必须是字符串数组`);
    }
  }
  const known = new Set(merged.known);
  for (const g of groups) {
    for (const s of merged[g]) {
      if (!known.has(s)) {
        throw new HarnessError(
          'CONFIG_INVALID',
          `${where}：状态「${s}」出现在 statuses.${g} 但不在 statuses.known 中（新增状态须同时登记 known）`,
        );
      }
    }
  }
  // 分组互斥（P2-3）：同一状态出现在两个分组会让授权判定 fail-open（如 draft 同时在
  // pendingAuth 与 executable），这里 fail-closed 拒绝加载，不靠判定顺序兜底。
  const firstGroup = new Map<string, string>();
  for (const g of groups) {
    for (const s of merged[g]) {
      const prev = firstGroup.get(s);
      if (prev !== undefined && prev !== g) {
        throw new HarnessError(
          'CONFIG_INVALID',
          `${where}：状态「${s}」同时出现在 statuses.${prev} 与 statuses.${g}——分组必须互斥（授权/完成/可执行等判定不允许歧义）`,
        );
      }
      if (prev === undefined) firstGroup.set(s, g);
    }
  }
  // 待授权锚点（HARNESS-008-R1 F3）：默认 pendingAuth 字面量（proposed）是协议级授权语义——
  // 仍登记在 known 的前提下把它移入其他分组（如 executable/reviewable），会让队列里的待授权任务
  // 随一次配置变更自动获得执行资格。授权只能由用户在 TASK_QUEUE.md 明确作出（proposed→ready），
  // 配置不得代行：fail-closed 在加载期拒绝（较 HARNESS-007 F3 建议的「文档化+告警」按 R1 指令收紧为硬闸）。
  for (const s of DEFAULT_CONFIG.statuses.pendingAuth) {
    if (known.has(s) && !merged.pendingAuth.includes(s)) {
      throw new HarnessError(
        'CONFIG_INVALID',
        `${where}：状态「${s}」是协议级待授权状态，仍登记在 statuses.known 时必须保留在 statuses.pendingAuth——` +
          `把它移出待授权组会让待授权任务不经用户批准自动获得执行资格；任务授权只能由用户在 TASK_QUEUE.md 明确作出（HARNESS-008-R1 F3）`,
      );
    }
  }
  // 可调度入口锚点（HARNESS-008-R1 F3 复核批）：executable 与 reviewable 是仅有的两个调度入口分组
  // （dispatch 对前者发执行、对后者发审查，prompt/review 提示词闸门同口径；--run 在 mock 上通吃两类）。
  // 若其成员可由配置任意增删，自定义待授权状态（如 draft）会被一次配置编辑直接送进调度面——
  // 队列与任务卡不动即获调度资格（复核实证）。故成员锚定为协议级字面量：配置只能收紧（缩减成员、
  // 或把字面量退出 known 归「未知状态」fail-closed），不能把新字面量定义为可调度；
  // 待授权任务获得执行资格的唯一正路 = 用户在 TASK_QUEUE.md 人工流转队列状态。
  const scheduleAnchors: [keyof StatusRules, readonly string[]][] = [
    ['executable', DEFAULT_CONFIG.statuses.executable],
    ['reviewable', DEFAULT_CONFIG.statuses.reviewable],
  ];
  for (const [group, anchor] of scheduleAnchors) {
    for (const s of merged[group]) {
      if (!anchor.includes(s)) {
        throw new HarnessError(
          'CONFIG_INVALID',
          `${where}：statuses.${group} 的成员必须是协议级字面量（${anchor.join('/')}），收到「${s}」——` +
            `${group} 是调度入口分组，成员可被配置扩充时，任何自定义状态都能经一次配置编辑获得调度资格` +
            `（队列不动即获执行资格）。配置只能收紧本分组，不能把新字面量定义为可调度；` +
            `任务授权只能由用户在 TASK_QUEUE.md 明确作出（人工流转队列状态），配置不得代行（HARNESS-008-R1 F3 复核批）`,
        );
      }
    }
  }
  // 可调度字面量不得标为待授权（HARNESS-008-R1 F3 R1-R2 复审批）：分类判定里 pendingAuth 优先于
  // 一切分组（model.ts categorize 首位检查），上一道锚点只锁了 executable/reviewable 的成员、没锁
  // pendingAuth——配置把协议可调度字面量（ready/changes_requested/review/fix-done）移出调度入口并
  // 塞进 pendingAuth 仍能通过校验，同一队列行（用户已人工写 ready）就随一次配置编辑被改判「待授权」，
  // 再删掉覆盖又回到可调度：授权状态在配置往返间翻转，队列的人工授权语义被配置改写。协议可调度
  // 字面量出现在队列 = 用户已明确授权/送审，其语义由协议固定；配置收紧只能缩减可调度分组，
  // 不得把已授权字面量重新定义为「待用户批准」。
  const schedulableLiterals = [...DEFAULT_CONFIG.statuses.executable, ...DEFAULT_CONFIG.statuses.reviewable];
  for (const s of merged.pendingAuth) {
    if (schedulableLiterals.includes(s)) {
      throw new HarnessError(
        'CONFIG_INVALID',
        `${where}：statuses.pendingAuth 不得包含协议级可调度字面量「${s}」——` +
          `${schedulableLiterals.join('/')} 的语义由协议固定（出现在队列即用户已明确授权/送审），` +
          `把它标为待授权等于用配置改写用户已作出的授权决定，同一队列行会随配置往返在可调度与不可调度间翻转；` +
          `收紧只能缩减 executable/reviewable 成员，不得重释队列字面量语义；` +
          `任务授权只能由用户在 TASK_QUEUE.md 明确作出（HARNESS-008-R1 F3 R1-R2 复审批）`,
      );
    }
  }
  return merged;
}

// ---- HARNESS-006：通道注册表与角色路由校验（fail-closed，加载期拒绝歧义配置） ----

const PROVIDER_MODES: readonly ProviderMode[] = ['api', 'manual'];
const PROVIDER_AUTHS: readonly ProviderAuth[] = ['none', 'confirmed', 'unconfirmed'];
const PROVIDER_ADAPTERS: readonly ProviderAdapterKind[] = ['mock', 'opencode-glm', 'manual', 'none'];
const MODEL_KINDS: readonly ModelKind[] = ['plan', 'exec', 'review', 'art'];

function isNonEmptyStr(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

// ---- HARNESS-008-R1 · F2：通道配置/命令参数硬化（fail-closed，加载期拒绝注入面） ----
// command/modelRef 会整体进 argv（结构化参数，不经 shell 解析），但「命令计划」会渲染成一行
// 供人工审阅照单执行的文本——夹带空白/shell 元字符即可向该行注入旗标（HARNESS-007 F2 C1/D1 实证）。
// 白名单取 POSIX shlex 安全字符集：禁一切空白、禁 |&;<>()$`\\'"*?[]{}#~ 等元字符、禁前导「-」
// （防词元吞并相邻旗标）。合法词元示例：opencode、harness-mock、/usr/local/bin/tool、zhipuai-coding-plan/glm-5.3。
const SAFE_TOKEN_RE = /^[\w@%+=:,./-]+$/;
// envKeys 只放环境变量「名」（仅在场性检查），按 POSIX 环境变量命名规则收紧。
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
// 「=」开头的词元（HARNESS-008-R1 F2 R1-R3 复审批）在 zsh 的**任意词位**（含命令位与参数位/
// --model 值位）都会被等号展开改写为命令绝对路径（zsh -f 实测 =printf → /usr/bin/printf）——
// README 承诺 modelRef 原样保留，故任意位置的 = 词元都拒绝加载；中置「=」（如 a=b）无展开语义，放行。
const LEADING_EQUALS_RE = /^=/;

/** 「=」开头词元判定（zsh 等号展开面；config 加载校验与 render 任意位 quoting 共用单源）。 */
export function isEqualsExpansionWord(token: string): boolean {
  return LEADING_EQUALS_RE.test(token);
}

// 命令首位歧义词（HARNESS-008-R1 F2 复核批；R1-R2 复审批补 repeat/NAME+=；R1-R3 复审批补
// foreach/nocorrect；R1-R4 复审批按「声明支持的 shell 语法对照」全量核查并新增引号不中和内建类；
// R1-R5 复审批补 % 开头作业控制类——见下方 JOB_SPEC_LEADING_RE 注释）：
// SAFE_TOKEN_RE 的字符集判定拦不住「集内字符、集外语义」的词元——首位必须是「运行名叫 X 的命令」，
// 否则人工照单执行渲染命令行时语义被 shell 改写。词表按 POSIX sh / bash / zsh 三类声明 shell 的
// 手册源（zshmisc(1) RESERVED WORDS / PRECOMMAND MODIFIERS、bash(1) RESERVED WORDS）对照 +
// 三 shell 实测（2026-11-23，zsh 5.9 / bash 3.2）维护，符号型保留字（! [[ { }）已由字符集排除；
// 保留字区分大小写（IF/ENDZONE 是合法命令名）。
// 一、语法保留字（首位被按语法解析，引号可中和——zshmisc 明文 unless quoted；实测 'end'/'nocorrect'
// → command not found）：POSIX/bash 全表（bash·sh 实测首位 syntax error）+ zsh 全表中能通过字符集的
// 纯字母词（repeat/foreach/end 仅 zsh 保留字，bash 视作普通命令名 127——跨 shell 保守拒绝；in 相反：
// zsh 127、bash·sh syntax error，同样保守拒绝）。实测 while/until 裸词还会令 zsh **挂起等待补全输入**
// （alarm 看门狗杀；比 parse error 更糟——照单粘贴会挂死 shell），同属此类。
const SHELL_RESERVED_WORDS: ReadonlySet<string> = new Set([
  'if', 'then', 'else', 'elif', 'fi', 'in', 'do', 'done', 'case', 'esac',
  'while', 'until', 'for', 'function', 'select', 'time', 'coproc',
  'repeat', 'foreach', 'end', 'nocorrect',
]);
// 二、引号不中和的内建（加引号后 builtin lookup 照样拦截，行为与裸词一致——引号仅文本引用，
// 配置层必须承担拒绝；R1-R4 复审批新增此类）：zshmisc PRECOMMAND MODIFIERS 明示「These modifiers
// are shell builtin commands with the exception of nocorrect which is a reserved word」——前置修饰符
// noglob 是内建而非保留字，不受「保留字引号内不识别」约束，实测 `'noglob' print -r -- marker`
// 加单引号仍打印 marker（下一词被当作实际命令）；exec/command/builtin/eval 同理（'builtin'/'eval'
// print → marker、'exec' /bin/echo → 进程替换）；source/. 读入文件执行；zsh 声明族
// declare/export/float/integer/local/readonly/typeset（zshmisc 列为保留字、实测引号前后行为一致
// ——仍按同名内建执行，首位同样不是「运行名叫 X 的命令」）。: 是唯一放行的同名内建（空操作、
// 丢弃参数、引号前后行为一致——行为就是「运行名叫 : 的命令」，无载荷吞并与语义改写面）。
const RESISTANT_BUILTIN_WORDS: ReadonlySet<string> = new Set([
  'noglob', 'exec', 'command', 'builtin', 'eval', 'source', '.',
  'declare', 'export', 'float', 'integer', 'local', 'readonly', 'typeset',
]);
const ASSIGNMENT_FORM_RE = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;
// 「%」开头词元（HARNESS-008-R1 F2 R1-R5 复审批）在命令首位是作业控制 job spec：zsh/bash/sh 实测
// 裸词 %99999 即进 fg 路径（「no job control」exit 1——不是字面命令名查找的 127）；bash/sh 加引号
// 仍走 fg（引号中和不了；zsh 引号可中和，按跨 shell 保守拒绝）——与引号不中和内建同类，配置层必须
// 承担拒绝。参数位（含 --model 值位）的 % 词元三 shell 实测均按字面值保留，不受此检查影响。
const JOB_SPEC_LEADING_RE = /^%/;

/** 命令首位歧义判定（config 加载校验与 render 首词 quoting 共用单源）。 */
export function isCommandWordAmbiguous(token: string): boolean {
  return (
    SHELL_RESERVED_WORDS.has(token) || RESISTANT_BUILTIN_WORDS.has(token) ||
    ASSIGNMENT_FORM_RE.test(token) || JOB_SPEC_LEADING_RE.test(token)
  );
}

function assertSafeToken(v: unknown, field: string, id: string, where: string): void {
  const s = v as string;
  // 白名单集内的字符全部合法不等于整个词元合法：前导「-」会让词元在渲染命令行里冒充旗标
  // （如 modelRef='--format' 会吃掉 --model 的值位）；前导「=」会被 zsh 等号展开改写为命令绝对路径
  // （参数位同样发生）——字符集约束拦不住它们，需单独排除。
  if (/^-/.test(s) || LEADING_EQUALS_RE.test(s) || !SAFE_TOKEN_RE.test(s)) {
    throw new HarnessError(
      'CONFIG_INVALID',
      `${where}：providers.${id}.${field} 必须是单个命令词元（仅限字母/数字/_@%+=:,./-，禁止空白与 shell 元字符、禁止前导「-」与「=」），收到 ${JSON.stringify(s)}——多段参数请逐元素拆分，配置不得向渲染命令行注入旗标（HARNESS-008-R1 F2）`,
    );
  }
}

/** 命令首位（argv[0]）专用校验：单词元之上再加 shell 首位语法检查（保留字/引号不中和内建/赋值形态）。 */
function assertSafeCommandWord(v: unknown, id: string, where: string): void {
  const s = v as string;
  if (isCommandWordAmbiguous(s)) {
    throw new HarnessError(
      'CONFIG_INVALID',
      `${where}：providers.${id}.command 不能是 shell 歧义词（保留字、引号不中和的修饰符/内建、NAME=/NAME+= 赋值形态、或 % 开头的作业控制词），收到 ${JSON.stringify(s)}——` +
        `命令首位必须是真实命令名：EXAMPLE=value/EXAMPLE+=value 在 shell 命令位（bash/zsh 实测）是变量赋值；` +
        `if/end/repeat/foreach/in 等保留字在首位被按语法解析（bash·sh 实测 syntax error，while/until 裸词还会令 zsh 挂起等输入）；` +
        `noglob/exec/command/builtin/eval/source/. 等同名内建加引号也中和不了（'noglob' print 实测仍吞下一词执行）；` +
        `% 开头的词元在首位是 job spec（%99999 实测三 shell 均进 fg 路径、bash/sh 加引号仍如此，参数位才是字面值）——` +
        `照单执行时语义会被 shell 改写（HARNESS-008-R1 F2 复核批/R1-R2/R1-R3/R1-R4/R1-R5 复审批）`,
    );
  }
}

/** 校验单个通道条目（已含默认值合并后的完整形态）。 */
function validateProviderEntry(id: string, entry: Record<string, unknown>, where: string): ProviderConfig {
  const { mode, auth, adapter } = entry;
  if (!PROVIDER_MODES.includes(mode as ProviderMode)) {
    throw new HarnessError('CONFIG_INVALID', `${where}：providers.${id}.mode 必须是 ${PROVIDER_MODES.join('/')}（收到 ${JSON.stringify(mode)}）`);
  }
  if (!PROVIDER_AUTHS.includes(auth as ProviderAuth)) {
    throw new HarnessError('CONFIG_INVALID', `${where}：providers.${id}.auth 必须是 ${PROVIDER_AUTHS.join('/')}（收到 ${JSON.stringify(auth)}）`);
  }
  if (!PROVIDER_ADAPTERS.includes(adapter as ProviderAdapterKind)) {
    throw new HarnessError('CONFIG_INVALID', `${where}：providers.${id}.adapter 必须是 ${PROVIDER_ADAPTERS.join('/')}（收到 ${JSON.stringify(adapter)}）`);
  }
  if (!isNonEmptyStr(entry.label) || !isNonEmptyStr(entry.note)) {
    throw new HarnessError('CONFIG_INVALID', `${where}：providers.${id} 的 label/note 必须是非空字符串`);
  }
  // 形态配对：mock/opencode-glm 适配器走 api（生成调用计划）；manual/none 走人工接续。
  const isApiAdapter = adapter === 'mock' || adapter === 'opencode-glm';
  if (isApiAdapter !== (mode === 'api')) {
    throw new HarnessError(
      'CONFIG_INVALID',
      `${where}：providers.${id} 的 adapter「${String(adapter)}」与 mode「${String(mode)}」不配对（mock/opencode-glm 须 api，manual/none 须 manual）`,
    );
  }
  if (mode === 'api') {
    if (!isNonEmptyStr(entry.command)) {
      throw new HarnessError('CONFIG_INVALID', `${where}：providers.${id}（api 形态）必须提供非空 command（官方 CLI 命令名，仅生成调用计划）`);
    }
    // F2：单词元校验——命令名/模型串夹带空格或 shell 元字符即拒绝加载。
    assertSafeToken(entry.command, 'command', id, where);
    // F2 复核批：命令首位语法校验（保留字/NAME= 赋值形态）——仅约束 command（argv 首位）；
    // modelRef 走 --model 值位，参数位是字面字符串，无首位语义，不做此检查。
    assertSafeCommandWord(entry.command, id, where);
    if (adapter === 'opencode-glm' && !isNonEmptyStr(entry.modelRef)) {
      throw new HarnessError('CONFIG_INVALID', `${where}：providers.${id}（api × opencode-glm）必须提供非空 modelRef（provider/model 形态）`);
    }
    if (entry.modelRef !== undefined && !isNonEmptyStr(entry.modelRef)) {
      throw new HarnessError('CONFIG_INVALID', `${where}：providers.${id}.modelRef 必须是非空字符串`);
    }
    if (entry.modelRef !== undefined) assertSafeToken(entry.modelRef, 'modelRef', id, where);
    if (entry.envKeys !== undefined) {
      if (!Array.isArray(entry.envKeys) || entry.envKeys.some((k) => !isNonEmptyStr(k) || !ENV_KEY_RE.test(k as string))) {
        throw new HarnessError(
          'CONFIG_INVALID',
          `${where}：providers.${id}.envKeys 必须是合法环境变量名数组（[A-Za-z_][A-Za-z0-9_]*，只放变量名，绝不放值）`,
        );
      }
    }
  } else if (entry.command !== undefined || entry.modelRef !== undefined || entry.envKeys !== undefined) {
    throw new HarnessError('CONFIG_INVALID', `${where}：providers.${id} 是 manual 通道，不适用 command/modelRef/envKeys`);
  }
  return {
    mode: mode as ProviderMode,
    auth: auth as ProviderAuth,
    adapter: adapter as ProviderAdapterKind,
    label: entry.label as string,
    note: entry.note as string,
    command: entry.command as string | undefined,
    modelRef: entry.modelRef as string | undefined,
    envKeys: entry.envKeys as string[] | undefined,
  };
}

/** providers 校验 + 逐键合并（配置键优先，可覆盖内置通道字段或新增通道；结构错拒绝加载）。 */
function validateProviders(raw: unknown, where: string): Record<string, ProviderConfig> {
  const src: Record<string, Record<string, unknown>> = {};
  for (const [id, p] of Object.entries(DEFAULT_PROVIDERS)) src[id] = p as unknown as Record<string, unknown>;
  if (raw !== undefined) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new HarnessError('CONFIG_INVALID', `${where}：providers 必须是「通道 id → 配置」对象`);
    }
    for (const [id, val] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof val !== 'object' || val === null || Array.isArray(val)) {
        throw new HarnessError('CONFIG_INVALID', `${where}：providers.${id} 必须是对象`);
      }
      src[id] = { ...(src[id] ?? {}), ...(val as Record<string, unknown>) };
    }
  }
  const merged: Record<string, ProviderConfig> = {};
  for (const [id, entry] of Object.entries(src)) merged[id] = validateProviderEntry(id, entry, where);
  return merged;
}

function validateRouteRule(rule: unknown, what: string, where: string, providers: Record<string, ProviderConfig>, compilePattern: boolean): ModelRouteRule {
  if (typeof rule !== 'object' || rule === null || Array.isArray(rule)) {
    throw new HarnessError('CONFIG_INVALID', `${where}：${what} 必须是对象`);
  }
  const r = rule as Record<string, unknown>;
  for (const k of ['model', 'app', 'duty'] as const) {
    if (!isNonEmptyStr(r[k])) throw new HarnessError('CONFIG_INVALID', `${where}：${what}.${k} 必须是非空字符串`);
  }
  if (typeof r.rolePattern !== 'string') {
    throw new HarnessError('CONFIG_INVALID', `${where}：${what}.rolePattern 必须是字符串`);
  }
  if (compilePattern && r.rolePattern.trim()) safeRegExp(r.rolePattern, `${what}.rolePattern`);
  if (typeof r.channel !== 'string' || !providers[r.channel]) {
    throw new HarnessError('CONFIG_INVALID', `${where}：${what}.channel「${String(r.channel)}」不在 providers 注册表中（路由不得指向未知通道）`);
  }
  if (!MODEL_KINDS.includes(r.kind as ModelKind)) {
    throw new HarnessError('CONFIG_INVALID', `${where}：${what}.kind 必须是 ${MODEL_KINDS.join('/')}`);
  }
  return { rolePattern: r.rolePattern, channel: r.channel, model: r.model as string, app: r.app as string, kind: r.kind as ModelKind, duty: r.duty as string };
}

function validateModelRouting(raw: unknown, providers: Record<string, ProviderConfig>, where: string): ModelRoutingConfig {
  if (raw === undefined) return DEFAULT_MODEL_ROUTING;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new HarnessError('CONFIG_INVALID', `${where}：modelRouting 必须是对象（rules/fallback/reviewer）`);
  }
  const obj = raw as Record<string, unknown>;
  let rules = DEFAULT_MODEL_ROUTING.rules;
  if (obj.rules !== undefined) {
    if (!Array.isArray(obj.rules) || obj.rules.length === 0) {
      throw new HarnessError('CONFIG_INVALID', `${where}：modelRouting.rules 必须是非空数组`);
    }
    rules = obj.rules.map((r, i) => validateRouteRule(r, `modelRouting.rules[${i}]`, where, providers, true));
  }
  const fallback = obj.fallback !== undefined ? validateRouteRule(obj.fallback, 'modelRouting.fallback', where, providers, false) : DEFAULT_MODEL_ROUTING.fallback;
  const reviewer = obj.reviewer !== undefined ? validateRouteRule(obj.reviewer, 'modelRouting.reviewer', where, providers, false) : DEFAULT_MODEL_ROUTING.reviewer;
  return { rules, fallback, reviewer };
}

// ---- HARNESS-012：项目专属证据目录（repoDirs，审查启发式的降噪白名单） ----

/** 审查证据启发式的通用顶层目录缺省集（源码零业务目录；项目专属经配置 repoDirs 并集追加）。
 * 成员裁剪纪律（HARNESS-012 兼容性验证）：缺省集 + 任一项目 config 的 repoDirs 必须**逐项可复现**
 * 该项目升级前的行为——不随手扩成员，新增通用目录须评估既有项目 review 输出的 diff 影响。 */
export const DEFAULT_REPO_DIRS: ReadonlySet<string> = new Set([
  'docs', 'tests', 'scripts', 'tools', 'assets', 'src',
  'public', 'dist', 'build', 'config', '.github', 'node_modules',
  'js', 'css',
]);

// 启发式只按首段目录名匹配（p.split('/')[0]），repoDirs 必须是单段目录名：
// 含「/」「\」或空白即配置错误（多段写法在此永远不生效，属静默失效面，fail-closed 拒绝）。
const REPO_DIR_RE = /^[^\s/\\]+$/;

function validateRepoDirs(raw: unknown, where: string): string[] {
  if (!Array.isArray(raw) || raw.some((d) => typeof d !== 'string')) {
    throw new HarnessError('CONFIG_INVALID', `${where}：repoDirs 必须是字符串数组（单段顶层目录名，如 ["pkg-ui", "infra"]）`);
  }
  for (const d of raw as string[]) {
    if (!REPO_DIR_RE.test(d)) {
      throw new HarnessError(
        'CONFIG_INVALID',
        `${where}：repoDirs 成员「${JSON.stringify(d)}」必须是单段顶层目录名（不含「/」「\\」与空白）——` +
          '证据启发式只按路径首段匹配，多段写法不会生效；如需子目录粒度请拆分为多行首段目录名',
      );
    }
  }
  return raw as string[];
}

/** 读入 JSON 配置并合并默认值。root 参数为该配置所属目录。 */
function readConfigFile(file: string, root: string): HarnessConfig {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (e) {
    throw new HarnessError('CONFIG_UNREADABLE', `无法读取配置文件 ${file}：${(e as Error).message}`);
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch (e) {
    throw new HarnessError('CONFIG_INVALID', `配置文件不是合法 JSON：${file}（${(e as Error).message}）`);
  }
  const where = `配置 ${file}`;
  for (const key of ['queuePath', 'tasksDir', 'workflowDoc'] as const) {
    if (parsed[key] !== undefined && typeof parsed[key] !== 'string') {
      throw new HarnessError('CONFIG_INVALID', `${where}：${key} 必须是字符串`);
    }
  }
  const priorityPattern = parsed.priorityPattern ?? DEFAULT_CONFIG.priorityPattern;
  if (typeof priorityPattern !== 'string') {
    throw new HarnessError('CONFIG_INVALID', `${where}：priorityPattern 必须是字符串`);
  }
  const priorityRe = safeRegExp(priorityPattern, 'priorityPattern');
  // 空分支保证探测能匹配，同时保留原表达式的捕获组。
  if (new RegExp(`(?:${priorityRe.source})|`).exec('')?.length === 1) {
    throw new HarnessError('CONFIG_INVALID', `${where}：priorityPattern 必须提供捕获组，第 1 组用于提取数字优先级`);
  }
  const statuses = validateStatuses((parsed.statuses ?? {}) as Partial<StatusRules>, where);
  const providers = validateProviders(parsed.providers, where);
  const modelRouting = validateModelRouting(parsed.modelRouting, providers, where);
  const repoDirs = parsed.repoDirs !== undefined ? validateRepoDirs(parsed.repoDirs, where) : undefined;
  return {
    project: typeof parsed.project === 'string' && parsed.project ? parsed.project : defaultProjectOf(root),
    root,
    queuePath: (parsed.queuePath as string | undefined) ?? DEFAULT_CONFIG.queuePath,
    tasksDir: (parsed.tasksDir as string | undefined) ?? DEFAULT_CONFIG.tasksDir,
    workflowDoc: (parsed.workflowDoc as string | undefined) ?? DEFAULT_CONFIG.workflowDoc,
    templateDoc: (parsed.templateDoc as string | undefined) ?? DEFAULT_CONFIG.templateDoc,
    idPattern: (parsed.idPattern as string | undefined) ?? DEFAULT_CONFIG.idPattern,
    priorityPattern,
    statuses,
    repoDirs,
    providers,
    modelRouting,
  };
}

export function loadConfig(opts: LoadConfigOpts = {}, cwd: string = process.cwd()): HarnessConfig {
  if (opts.config) {
    const configPath = isAbsolute(opts.config) ? opts.config : resolve(cwd, opts.config);
    if (!existsSync(configPath)) {
      throw new HarnessError('CONFIG_MISSING', `配置文件不存在：${configPath}`);
    }
    return readConfigFile(configPath, dirname(configPath));
  }
  if (opts.root) {
    const root = isAbsolute(opts.root) ? opts.root : resolve(cwd, opts.root);
    const candidate = join(root, CONFIG_FILENAME);
    if (existsSync(candidate)) return readConfigFile(candidate, root);
    // 显式 --root 但无配置文件：沿用默认布局（root 即项目根）。
    return { ...DEFAULT_CONFIG, root, project: defaultProjectOf(root) };
  }
  const found = discoverConfig(cwd);
  if (found) return readConfigFile(found, dirname(found));
  const git = gitRoot(cwd);
  const root = git ?? cwd;
  const candidate = join(root, CONFIG_FILENAME);
  if (existsSync(candidate)) return readConfigFile(candidate, root);
  return { ...DEFAULT_CONFIG, root, project: defaultProjectOf(root) };
}

/** 校验某路径是否可作为正则使用（提前暴露配置错误）。 */
export function safeRegExp(pattern: string, what: string): RegExp {
  try {
    return new RegExp(pattern);
  } catch (e) {
    throw new HarnessError('CONFIG_INVALID', `${what} 不是合法正则：${pattern}（${(e as Error).message}）`);
  }
}
