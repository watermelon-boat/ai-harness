#!/usr/bin/env node
// HARNESS-001 · Hybrid Harness M3 CLI 入口。
// 运行：node tools/harness/harness.ts <command>（须 Node ≥22.18，原生 TypeScript 剥离）。
import { run } from './src/cli.ts';

process.exitCode = run(process.argv.slice(2));
