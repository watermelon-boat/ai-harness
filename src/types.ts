// 领域类型。TASK_QUEUE.md 是唯一状态事实源——本 CLI 全程只读，不写任何文件。

/** harness 统一错误：code 供脚本判断，message 面向人。 */
export class HarnessError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'HarnessError';
    this.code = code;
  }
}

/** 状态规则集：新增状态走配置扩展（兼容既有任务协议），未知状态永不推荐。 */
export interface StatusRules {
  known: string[];
  done: string[];
  reviewable: string[];
  executable: string[];
  pendingAuth: string[];
  inProgress: string[];
  blocked: string[];
}

export interface HarnessConfig {
  project: string;
  /** 项目根（绝对路径，加载时解析注入，不来自 JSON） */
  root: string;
  queuePath: string;
  tasksDir: string;
  workflowDoc: string;
  templateDoc: string;
  idPattern: string;
  priorityPattern: string;
  statuses: StatusRules;
  /**
   * 项目专属顶层目录（可选，HARNESS-012 解耦）：审查证据启发式在通用缺省目录集之外，
   * 额外把这些**单段顶层目录名**认作「像仓库路径」（缺失证据候选的降噪白名单）。
   * 语义 = 并集追加（不可移除通用缺省项）；单段目录名，不含「/」与空白。
   */
  repoDirs?: string[];
  /** 模型通道注册表（HARNESS-006；缺省用内置六通道，可逐键覆盖/新增）。 */
  providers: Record<string, ProviderConfig>;
  /** 角色路由（HARNESS-006/P3-9；缺省用内置规则，替换 src 内硬编码）。 */
  modelRouting: ModelRoutingConfig;
}

/** 队列表中的一行任务。 */
export interface TaskRow {
  id: string;
  /** 原始优先级单元格（如 P0），无法解析时原样保留 */
  priority: string;
  /** 数值优先级：P0→0，数字越大优先级越低；未知→99 */
  priorityRank: number;
  /** 原始「角色 / 应用」单元格 */
  role: string;
  /** 归一化状态（取首个 ASCII 词元并小写，如 review（待复核）→ review） */
  status: string;
  /** 原始状态单元格全文 */
  statusRaw: string;
  deps: string[];
  /** 「任务/产出」单元格纯文本（保留链接文字） */
  summary: string;
  /** 从摘要中提取的任务文档相对路径（根相对），无链接时为 null */
  taskDocPath: string | null;
  /**
   * 依赖字段异常描述（形似任务 ID 但不符合 idPattern 的词元 / 非空单元格未解析出任何 ID）。
   * 非 null 时依赖闸门拒绝推荐与执行提示词（fail-closed——非法依赖不得静默忽略后继续推荐）。
   */
  depParseError: string | null;
  /** 该行在队列文件中的行号（1 起） */
  queueLine: number;
}

export interface QueueDoc {
  title: string | null;
  /** 表格前的非空说明行（含快照/进度口径） */
  intro: string[];
  /** 表格后的非空说明行 */
  footer: string[];
  tasks: TaskRow[];
  /** 解析过程中的非致命警告（坏行/重复 ID/空表等） */
  warnings: string[];
  sourcePath: string;
}

export type StatusCategory =
  | 'done' // 已完成
  | 'reviewPending' // 待审查/待复核
  | 'executable' // 可执行（尚需依赖检查）
  | 'inProgress' // 进行中
  | 'pendingAuth' // 待授权——永不推荐执行
  | 'blocked' // 阻塞
  | 'unknown'; // 未知状态——明确报错，永不推荐

export interface DepState {
  id: string;
  status: string;
  category: StatusCategory;
  /** accepted 才算完成 */
  ok: boolean;
  /** 依赖 ID 在队列中不存在时为 true */
  missing: boolean;
}

/** 任务全景视图：队列行 + 状态分类 + 依赖 + 文档核对结果。 */
export interface TaskView {
  row: TaskRow;
  category: StatusCategory;
  /** 状态不在配置 known 集内时为 true（category=unknown） */
  statusUnknown: boolean;
  depStates: DepState[];
  /** 所有直接依赖均 accepted */
  depsOk: boolean;
  /** 依赖图成环 */
  depCycle: boolean;
  docPath: string; // 根相对路径（链接优先，缺省 tasksDir/<id>.md）
  docExists: boolean;
  /** 任务文档「- 状态：」行的归一化值，无则为 null */
  docStatus: string | null;
  /** 文档状态与队列不一致（以队列为准，需人工核对） */
  statusConflict: boolean;
  /** 不可推进时的原因（可推进为 null） */
  blocker: string | null;
}

export type ModelKind = 'plan' | 'exec' | 'review' | 'art';

/** 由「角色 / 应用」单元格推导的模型分工（AI_WORKFLOW §2）。 */
export interface ModelRec {
  /** 模型通道 id（providers 注册表键；dispatch 按此解析通道）。 */
  channel: string;
  model: string;
  app: string;
  kind: ModelKind;
  /** 角色职责一句话（用于推荐理由） */
  duty: string;
}

// ---- HARNESS-006 · M4 调度框架：通道与路由 ----

/** 通道接入形态：api=可生成官方接口调用计划；manual=人工接续（harness 只拼上下文）。 */
export type ProviderMode = 'api' | 'manual';

/** 订阅授权状态：none=无需授权（本地模拟）；confirmed=已确认；unconfirmed=待确认（不可调度）。 */
export type ProviderAuth = 'none' | 'confirmed' | 'unconfirmed';

/** 通道绑定的适配器形态；none=本轮未实现（dispatch 拒绝路由，请人工启动）。 */
export type ProviderAdapterKind = 'mock' | 'opencode-glm' | 'manual' | 'none';

export interface ProviderConfig {
  mode: ProviderMode;
  label: string;
  auth: ProviderAuth;
  adapter: ProviderAdapterKind;
  /** 通道说明（providers 展示 + 拒绝理由；含授权/条款/计费依据，引用 HARNESS-005 章节）。 */
  note: string;
  /** api 形态：官方 CLI 命令名（仅生成调用计划，本轮不执行）。 */
  command?: string;
  /** api 形态：模型串（provider/model 形态，随通道配置）。 */
  modelRef?: string;
  /** api 形态：所需环境变量名（仅在场性检查，绝不读取值）。 */
  envKeys?: string[];
}

/** 角色路由规则（modelRouting.rules 成员；fallback/reviewer 复用同构，rolePattern 可为空）。 */
export interface ModelRouteRule {
  /** 「角色 / 应用」单元格匹配正则源串（大小写不敏感）。 */
  rolePattern: string;
  /** 目标通道 id（须在 providers 注册表内，加载期校验）。 */
  channel: string;
  model: string;
  app: string;
  kind: ModelKind;
  duty: string;
}

export interface ModelRoutingConfig {
  rules: ModelRouteRule[];
  /** 兜底路由（规则全不匹配时）。 */
  fallback: ModelRouteRule;
  /** 审查任务固定路由（review/fix-done 状态的 dispatch 目标）。 */
  reviewer: ModelRouteRule;
}

// ---- HARNESS-017 · 可视化协作台 JSON 快照契约 v1 ----

export type SnapshotDiagnosticCode =
  | 'TASK_STATUS_UNKNOWN'
  | 'TASKDOC_MISSING'
  | 'TASKDOC_STATUS_CONFLICT'
  | 'TASK_DEP_CYCLE'
  | 'TASK_DEPS_INVALID';

export interface SnapshotDependency {
  id: string;
  status: string;
  category: StatusCategory;
  ok: boolean;
  missing: boolean;
}

export interface SnapshotDocument {
  path: string | null;
  exists: boolean;
  statusConflict: boolean;
}

export interface SnapshotTask {
  id: string;
  status: string;
  statusRaw: string;
  category: StatusCategory;
  priority: string;
  role: string;
  summary: string;
  queueLine: number;
  queueReady: boolean;
  blocker: string | null;
  dependencies: SnapshotDependency[];
  document: SnapshotDocument;
  diagnosticCodes: SnapshotDiagnosticCode[];
}

export type SnapshotNext =
  | {
      kind: 'execute';
      taskId: string;
      model: ModelRec;
      alternativeIds: string[];
    }
  | {
      kind: 'none';
    };

export interface SnapshotV1 {
  schemaVersion: 1;
  generatedAt: string;
  project: {
    name: string;
    queuePath: string | null;
  };
  tasks: SnapshotTask[];
  next: SnapshotNext;
  warnings: string[];
}
