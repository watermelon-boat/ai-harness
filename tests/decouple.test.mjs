// HARNESS-012 解耦守门：harness 源码零业务专属字样。
// 架构决策（2026-12-03）：harness 最终以独立工程 ai-harness 拆分——源码不得硬编码任何
// 具体项目的目录、依赖或产品术语；项目专属信息只活在项目根 harness.config.json（项目配置）、
// 任务队列与研发规范里。本测试按文件扫描 src/ 与入口，命中即失败（防止解耦回退）。
// HARNESS-018：viewer/（只读看板静态入口）同属 harness 自有源码，纳入同一守门。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const FILES = [
  ...readdirSync(join(root, 'src')).filter((f) => f.endsWith('.ts')).map((f) => join('src', f)),
  'harness.ts',
  ...(existsSync(join(root, 'viewer')) ? readdirSync(join(root, 'viewer')).map((f) => join('viewer', f)) : []),
];

// 业务专属字样黑名单：项目名/产品名/项目专属目录/项目专属依赖。
// 注：HARNESS-xxx 任务编号是 harness 自身的任务沿革（随拆分带走），不在黑名单。
const FORBIDDEN = [
  [/yuwen/i, '项目名 yuwen'],
  [/语林/, '产品名「语林」'],
  [/闯关/, '产品术语「闯关」'],
  [/app-react/i, '业务专属目录 app-react'],
  [/supabase/i, '业务专属依赖 supabase'],
  [/tinychild/i, '业务域名 tinychild'],
  [/cat-ai/i, '项目名 cat-ai'],
  [/喵懂/, '产品名「喵懂」'],
];

test('守门对象覆盖全部源码文件（≥10 个 .ts）', () => {
  assert.ok(FILES.length >= 10, `src/*.ts + harness.ts 应全覆盖，实际 ${FILES.length} 个：${FILES.join('、')}`);
});

for (const f of FILES) {
  test(`零业务专属字样：${f}`, () => {
    const text = readFileSync(join(root, f), 'utf8');
    for (const [re, what] of FORBIDDEN) {
      assert.doesNotMatch(
        text,
        re,
        `${f} 命中业务专属字样「${what}」（/${re.source}/${re.flags}）——harness 源码不得硬编码任何具体项目的目录、依赖或产品术语（HARNESS-012）；项目专属信息走 harness.config.json`,
      );
    }
  });
}
