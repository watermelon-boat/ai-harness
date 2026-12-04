// CLI 参数解析与命令分发。只读纪律：全程无写文件、无网络、无模型调用（mock 模拟执行亦不触网不落盘）。

import { loadConfig } from './config.ts';
import { loadQueue } from './queue.ts';
import { buildViews, nextAction, resolveModel, reviewerModelOf } from './model.ts';
import { buildExecPrompt, buildReviewPrompt } from './prompt.ts';
import { renderNext, renderStatus, renderTask, renderProviders, renderDispatch } from './render.ts';
import { loadTaskDoc } from './taskdoc.ts';
import { buildDispatch } from './dispatch.ts';
import { buildSnapshot } from './snapshot.ts';
import { HarnessError, type TaskView } from './types.ts';
import { resolve } from 'node:path';

export const VERSION = '0.3.2';

const USAGE = `harness ${VERSION} · Hybrid Harness M4（多模型协作只读 CLI + 最小调度框架）

用法：harness <命令> [参数] [选项]（源码形态：node harness.ts <命令>；随所在工程入口而定）

命令：
  status                 队列总览：进度快照、任务状态分类、阻塞与待决事项
  next                   下一项可执行任务 + 推荐模型（授权+依赖双闸门）
  task <ID>              任务详情：队列登记 + 任务文档全文 + 边界与验收
  prompt <ID> [--force]  组装执行上下文与对应模型的执行提示词
  review <ID>            独立审查：证据索引（存在性核对）+ 审查提示词
  providers              模型通道一览：接入方式、授权状态、可调度性与审批要求
  dispatch <ID>          调度计划（默认 dry-run 不发起模型调用；本轮仅 mock 可 --run）
  snapshot               输出 v1 JSON 快照（stdout 仅含单个 JSON 对象，供界面消费）

选项：
  --root <目录>    项目根目录（默认：自 cwd 向上发现 harness.config.json / git 根）
  --config <路径>  指定配置文件（默认：<根>/harness.config.json，缺省用内置通用布局）
  --force          仅 prompt/dispatch：越过「依赖未 accepted」检查（不可越过授权）
  --channel <通道> 仅 dispatch：显式指定模型通道（默认按角色路由；通道清单见 providers）
  --run            仅 dispatch：执行调度——本轮硬性仅 mock 通道可用，其余一律拒绝
  --help, --version

边界（M4 调度框架）：仍全程只读（mock 模拟执行不联网、不写文件）；真实模型调用未开放；
仅采用官方支持接口，不读取/转移登录凭据（环境变量只查在场性）；不启用自动批准（--auto）；
不自动重试、不并发、不执行后续任务；不更新 TASK_QUEUE；不自动修改业务代码或发布。
状态更新永远由人工在 TASK_QUEUE.md 完成。`;

interface Args {
  command: string | null;
  positionals: string[];
  root?: string;
  config?: string;
  force: boolean;
  channel?: string;
  run: boolean;
  help: boolean;
  version: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { command: null, positionals: [], force: false, run: false, help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '--help':
      case '-h':
        args.help = true;
        break;
      case '--version':
      case '-v':
        args.version = true;
        break;
      case '--force':
        args.force = true;
        break;
      case '--run':
        args.run = true;
        break;
      case '--root':
      case '--config':
      case '--channel': {
        const val = argv[++i];
        if (!val) throw new HarnessError('ARG_MISSING', `${a} 需要一个参数（${a} <值>）`);
        if (a === '--root') args.root = val;
        else if (a === '--config') args.config = val;
        else args.channel = val;
        break;
      }
      default:
        if (a.startsWith('--')) throw new HarnessError('ARG_UNKNOWN', `未知选项：${a}（--help 查看用法）`);
        if (args.command === null) args.command = a;
        else args.positionals.push(a);
    }
  }
  return args;
}

function mustFindTask(views: TaskView[], id: string): TaskView {
  const view = views.find((v) => v.row.id === id);
  if (!view) {
    const known = views.map((v) => v.row.id).join('、');
    throw new HarnessError('TASK_NOT_FOUND', `未知任务 ID「${id}」。队列现有任务：${known || '（空）'}。ID 大小写与连字符须与队列表完全一致。`);
  }
  return view;
}

/** 执行 CLI；返回退出码。输出走 stdout，错误走 stderr。 */
export function run(argv: string[]): number {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    if (e instanceof HarnessError) {
      process.stderr.write(`harness 错误 [${e.code}]：${e.message}\n\n${USAGE}\n`);
      return 1;
    }
    throw e;
  }
  if (args.version) {
    process.stdout.write(`harness ${VERSION}\n`);
    return 0;
  }
  if (args.help || args.command === null || args.command === 'help') {
    process.stdout.write(USAGE + '\n');
    return args.command === null && !args.help ? 1 : 0;
  }

  try {
    const cfg = loadConfig({ root: args.root, config: args.config });
    const queue = loadQueue(cfg);
    const views = buildViews(queue, cfg);

    switch (args.command) {
      case 'status': {
        if (args.positionals.length > 0) throw new HarnessError('ARG_EXTRA', 'status 不接受位置参数');
        process.stdout.write(renderStatus(queue, views, cfg) + '\n');
        return 0;
      }
      case 'next': {
        if (args.positionals.length > 0) throw new HarnessError('ARG_EXTRA', 'next 不接受位置参数');
        const result = nextAction(views, cfg);
        process.stdout.write(renderNext(result, cfg) + '\n');
        return 0;
      }
      case 'task': {
        const id = args.positionals[0];
        if (!id) throw new HarnessError('ARG_MISSING', '用法：harness task <ID>（--help 查看用法）');
        if (args.positionals.length > 1) throw new HarnessError('ARG_EXTRA', 'task 只接受一个任务 ID');
        const view = mustFindTask(views, id);
        // 文档缺失不算队列错：渲染队列已知信息 + 明确缺失提示，退出码 1 提示脚本。
        let doc = null;
        if (view.docExists) {
          doc = loadTaskDoc(resolve(cfg.root, view.docPath), view.row.id);
        }
        process.stdout.write(renderTask(view, doc, cfg) + '\n');
        return view.docExists ? 0 : 1;
      }
      case 'prompt': {
        const id = args.positionals[0];
        if (!id) throw new HarnessError('ARG_MISSING', '用法：harness prompt <ID> [--force]');
        if (args.positionals.length > 1) throw new HarnessError('ARG_EXTRA', 'prompt 只接受一个任务 ID');
        const view = mustFindTask(views, id);
        const model = resolveModel(view.row.role, cfg);
        const text = buildExecPrompt(view, queue, cfg, model, args.force);
        process.stdout.write(text + '\n');
        return 0;
      }
      case 'review': {
        const id = args.positionals[0];
        if (!id) throw new HarnessError('ARG_MISSING', '用法：harness review <ID>');
        if (args.positionals.length > 1) throw new HarnessError('ARG_EXTRA', 'review 只接受一个任务 ID');
        if (args.force) throw new HarnessError('ARG_UNKNOWN', 'review 不支持 --force（审查入口只认待审查状态）');
        if (args.run || args.channel) throw new HarnessError('ARG_UNKNOWN', 'review 不支持 --run/--channel（审查入口只认待审查状态）');
        const view = mustFindTask(views, id);
        const text = buildReviewPrompt(view, queue, cfg, reviewerModelOf(cfg));
        process.stdout.write(text + '\n');
        return 0;
      }
      case 'providers': {
        if (args.positionals.length > 0) throw new HarnessError('ARG_EXTRA', 'providers 不接受位置参数');
        if (args.force || args.run || args.channel) throw new HarnessError('ARG_UNKNOWN', 'providers 不支持 --force/--channel/--run（只读一览）');
        process.stdout.write(renderProviders(cfg) + '\n');
        return 0;
      }
      case 'dispatch': {
        const id = args.positionals[0];
        if (!id) throw new HarnessError('ARG_MISSING', '用法：harness dispatch <ID> [--channel <通道>] [--run] [--force]');
        if (args.positionals.length > 1) throw new HarnessError('ARG_EXTRA', 'dispatch 只接受一个任务 ID');
        const view = mustFindTask(views, id);
        const outcome = buildDispatch(view, queue, cfg, { channel: args.channel, force: args.force, run: args.run });
        process.stdout.write(renderDispatch(outcome, view) + '\n');
        return 0;
      }
      case 'snapshot': {
        if (args.positionals.length > 0) throw new HarnessError('ARG_EXTRA', 'snapshot 不接受位置参数');
        if (args.force || args.run || args.channel) throw new HarnessError('ARG_UNKNOWN', 'snapshot 不支持 --force/--channel/--run（只读快照）');
        const snap = buildSnapshot(queue, views, cfg);
        process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
        return 0;
      }
      default:
        throw new HarnessError('COMMAND_UNKNOWN', `未知命令：${args.command}（--help 查看用法）`);
    }
  } catch (e) {
    if (e instanceof HarnessError) {
      process.stderr.write(`harness 错误 [${e.code}]：${e.message}\n`);
      return 1;
    }
    const msg = e instanceof Error ? e.message : String(e);
    process.stderr.write(`harness 内部错误：${msg}\n`);
    return 1;
  }
}
