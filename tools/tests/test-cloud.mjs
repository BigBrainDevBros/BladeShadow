#!/usr/bin/env node
/** @module tools/tests/test-cloud.mjs — Test Cloud module. */

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// --- Constants & State ---
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const args = process.argv.slice(2);
const isSerial = args.includes('--serial');
const hasBundle = args.includes('--bundle');

// --- Internal Helpers ---
async function runStep(name, cmd, cmdArgs = [], { buffered = false } = {}) {
  const t0 = Date.now();
  const title = `\n\x1b[36m▶ [Cloud Suite] ${name}...\x1b[0m\n`;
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
  console.log('  RenYing Cloud & Backend Suite (test-cloud.mjs)       ');
  console.log('======================================================');

  try {
    await runStep('Pre-deploy & API Smoke Checks', 'tools/tests/predeploy-check.mjs');

    const syncArgs = hasBundle ? ['--bundle'] : [];
    const econArgs = hasBundle ? ['--bundle'] : [];
    await runParallel([
      ['Cloud Save Multi-Device Sync', 'tools/tests/sync-test.mjs', syncArgs],
      ['Open World Durable Object Simulation', 'tools/tests/world-test.mjs'],
      ['Economy & Armory System Verification', 'tools/tests/econ-test.mjs', econArgs],
    ]);

    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    console.log(`\n\x1b[32m======================================================`);
    console.log(`  ALL CLOUD & BACKEND CHECKS PASSED (${elapsed}s)`);
    console.log(`======================================================\x1b[0m\n`);
  } catch (err) {
    console.error(`\n\x1b[31mCloud suite failed: ${err.message}\x1b[0m`);
    process.exit(1);
  }
}

// --- Module Execution ---
main();
