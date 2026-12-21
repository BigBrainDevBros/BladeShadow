#!/usr/bin/env node
/** @module tools/tests/test-ai.mjs — Test Ai module. */

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// --- Constants & State ---
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const args = process.argv.slice(2);
const isSerial = args.includes('--serial');
const doTrain = args.includes('--train');
const doLadder = args.includes('--ladder');
const doFrames = args.includes('--frames');

// --- Internal Helpers ---
async function runStep(name, cmd, cmdArgs = [], { buffered = false } = {}) {
  const t0 = Date.now();
  const title = `\n\x1b[36m▶ [AI Suite] ${name}...\x1b[0m\n`;
  if (!buffered) process.stdout.write(title);
  return new Promise((resolve, reject) => {
    const chunks = [];
    const p = spawn('node', [path.join(ROOT, cmd), ...cmdArgs], { stdio: buffered ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
    if (buffered) { p.stdout.on('data', d => chunks.push(d)); p.stderr.on('data', d => chunks.push(d)); }
    p.on('close', code => {
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      if (buffered) { process.stdout.write(title); process.stdout.write(Buffer.concat(chunks)); }
      if (code === 0) {
        console.log(`\x1b[32m✔ ${name} passed (${sec}s)\x1b[0m`);
        resolve();
      } else {
        console.error(`\x1b[31m✘ ${name} failed with exit code ${code} (${sec}s)\x1b[0m`);
        reject(new Error(`${name} failed`));
      }
    });
  });
}

async function runParallel(steps) {
  if (isSerial) { for (const st of steps) await runStep(...st); return; }
  const results = await Promise.allSettled(steps.map(([name, cmd, cmdArgs = []]) => runStep(name, cmd, cmdArgs, { buffered: true })));
  const failed = results.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
}

async function main() {
  const start = Date.now();
  console.log('======================================================');
  console.log('  RenYing AI Simulation & Training Suite (test-ai.mjs) ');
  console.log('======================================================');

  try {
    if (doFrames) {
      await runStep('Re-measure Hit Frame Data', 'tools/ai/ai-framedata.mjs');
    }

    await runParallel([
      ['Hero Combo & Difficulty Separation Test', 'tools/tests/ai-lingque-test.mjs', ['--n', '2']],
      ['Hero Tactics, Scroll Draft & Mode Adaptation Test', 'tools/tests/ai-tactics-test.mjs'],
      ['TianDao Hero Win-Rate Matrix & Report', 'tools/ai/trainer.mjs', ['--n', '2', '--level', 'god']],
    ]);

    if (doLadder) {
      await runStep('AI Ladder Benchmark', 'tools/ai/ai-ladder-report.mjs', ['--n', '2']);
    }

    if (doTrain) {
      await runStep('Genetic Self-Play Policy Training', 'tools/ai/ai-train.mjs', ['--stage', 'hero', '--sweeps', '1']);
    }

    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    console.log(`\n\x1b[32m======================================================`);
    console.log(`  ALL AI CHECKS COMPLETED SUCCESSFULLY (${elapsed}s)`);
    console.log(`======================================================\x1b[0m\n`);
  } catch (err) {
    console.error(`\n\x1b[31mAI suite failed: ${err.message}\x1b[0m`);
    process.exit(1);
  }
}

// --- Module Execution ---
main();
