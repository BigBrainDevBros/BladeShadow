#!/usr/bin/env node
/** @module tools/tests/test.mjs — Test module. */

import { spawn, spawnSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// --- Constants & State ---
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// --- Internal Helpers ---
function findPython() {
  for (const cmd of ['python3', 'python', 'py']) {
    const probe = spawnSync(cmd, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' });
    if (!probe.error && probe.status === 0 && String(probe.stdout).trim() === '3') return cmd;
  }
  return null;
}

// --- Constants & State ---
const PYTHON = findPython();

const args = process.argv.slice(2);
const isFull = args.includes('--full');
const isGit = args.includes('--git');
const doTrain = args.includes('--train');
const isSerial = args.includes('--serial');

// --- Internal Helpers ---
function runSync(cmd, options = {}) {
  try {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: 'pipe', ...options }).trim();
  } catch (err) {
    return null;
  }
}

async function runStep(name, cmd, cmdArgs = []) {
  const t0 = Date.now();
  process.stdout.write(`\n\x1b[35m▶ [Master Suite] ${name}...\x1b[0m\n`);
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit' });
    p.on('close', code => {
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      if (code === 0) {
        console.log(`\x1b[32m✔ ${name} completed (${sec}s)\x1b[0m`);
        resolve();
      } else {
        console.error(`\x1b[31m✘ ${name} failed with exit code ${code} (${sec}s)\x1b[0m`);
        reject(new Error(`${name} failed`));
      }
    });
  });
}

async function runStepBuffered(name, cmd, cmdArgs = []) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const chunks = [];
    const p = spawn(cmd, cmdArgs, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', d => chunks.push(d));
    p.stderr.on('data', d => chunks.push(d));
    p.on('close', code => {
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      process.stdout.write(`\n\x1b[35m▶ [Master Suite] ${name}...\x1b[0m\n`);
      process.stdout.write(Buffer.concat(chunks));
      if (code === 0) {
        console.log(`\x1b[32m✔ ${name} completed (${sec}s)\x1b[0m`);
        resolve();
      } else {
        console.error(`\x1b[31m✘ ${name} failed with exit code ${code} (${sec}s)\x1b[0m`);
        reject(new Error(`${name} failed`));
      }
    });
  });
}

async function handleGitLifecycle() {
  console.log('\n\x1b[36m======================================================');
  console.log('  Executing Git Lifecycle Check (tools/tests/test.mjs)       ');
  console.log('======================================================\x1b[0m');

  const branch = runSync('git rev-parse --abbrev-ref HEAD') || 'main';
  console.log(`Current branch: ${branch}`);

  console.log('Checking remote changes...');
  const fetchRes = runSync('git fetch origin main');
  const localRev = runSync('git rev-parse HEAD');
  const remoteRev = runSync('git rev-parse origin/main');

  if (localRev !== remoteRev) {
    const baseRev = runSync('git merge-base HEAD origin/main');
    if (baseRev === localRev) {
      console.log('Remote has newer commits. Performing autostash git pull --rebase origin main...');
      execSync('git pull --rebase --autostash origin main', { cwd: ROOT, stdio: 'inherit' });
    }
  } else {
    console.log('Local branch is up to date with origin/main.');
  }

  const status = runSync('git status --porcelain');
  if (status) {
    console.log('\nModified files detected:\n' + status);
    console.log('Staging changes and preparing commit...');
    execSync('git add -A', { cwd: ROOT, stdio: 'inherit' });

    const commitMsg = 'feat: add star skins';
    console.log(`Creating commit: "${commitMsg}"`);
    try {
      execSync(`git commit -m "${commitMsg}"`, { cwd: ROOT, stdio: 'inherit' });
    } catch {
      console.log('No new changes to commit.');
    }
  } else {
    console.log('Working tree is clean. No unstaged changes.');
  }

  const ahead = runSync('git rev-list @{u}..HEAD --count');
  if (ahead && parseInt(ahead, 10) > 0) {
    console.log(`Branch is ahead by ${ahead} commit(s). Pushing to origin ${branch}...`);
    execSync(`git push origin ${branch}`, { cwd: ROOT, stdio: 'inherit' });
    console.log('\x1b[32m✔ Git push complete!\x1b[0m');
  }
}

async function main() {
  const masterStart = Date.now();
  console.log('======================================================');
  console.log('      RenYing Unified Master Runner (test.mjs)        ');
  console.log('======================================================');

  try {
    if (!PYTHON) throw new Error('找不到 Python 3（试过 python3、python、py），网页没法重新生成');
    await runStep('Build Synchronization (build.py)', PYTHON, ['tools/build.py']);
    await runStep('Hero Completeness Check (hero-completeness.mjs)', 'node', ['tools/checks/hero-completeness.mjs']);
    await runStep('Style Check (style-check.mjs)', 'node', ['tools/checks/style-check.mjs']);

    const combatArgs = isFull ? [] : ['--fast'];
    await runStep('Combat, Netcode & Mechanics Suite', 'node', ['tools/tests/test-combat.mjs', ...combatArgs]);

    const aiArgs = doTrain ? ['--train'] : [];
    const aiStep = ['AI Behaviors & TianDao Matchup Suite', 'node', ['tools/tests/test-ai.mjs', ...aiArgs]];
    const cloudStep = ['Cloud, Economy & Worker Suite', 'node', ['tools/tests/test-cloud.mjs']];
    if (isSerial) {
      await runStep(...aiStep);
      await runStep(...cloudStep);
    } else {
      const results = await Promise.allSettled([runStepBuffered(...aiStep), runStepBuffered(...cloudStep)]);
      const failed = results.find(r => r.status === 'rejected');
      if (failed) throw failed.reason;
    }

    if (isGit) {
      await handleGitLifecycle();
    }

    const totalSec = ((Date.now() - masterStart) / 1000).toFixed(1);
    console.log(`\n\x1b[32m======================================================`);
    console.log(`  ALL SUITES FINISHED SUCCESSFULLY IN ${totalSec}s`);
    console.log(`======================================================\x1b[0m\n`);
    process.exit(0);
  } catch (err) {
    console.error(`\n\x1b[31mMaster test runner failed: ${err.message}\x1b[0m`);
    process.exit(1);
  }
}

// --- Module Execution ---
main();
