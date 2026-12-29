#!/usr/bin/env node
/**
 * VaaniLens Studio Auto-Updater (zero dependencies)
 * Pulls the latest changes directly from GitHub with `git pull --ff-only`,
 * installs npm packages ONLY if package.json/package-lock.json changed,
 * and tells you whether the running window can hot-reload or needs a restart.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const PROJECT_DIR = path.resolve(__dirname, '..');

function runGit(args) {
  return execFileSync('git', args, {
    cwd: PROJECT_DIR,
    encoding: 'utf8',
    timeout: 30000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function runUpdate() {
  if (!fs.existsSync(path.join(PROJECT_DIR, '.git'))) {
    return {
      ok: false,
      updated: false,
      needsRestart: false,
      message:
        'This folder was extracted from a zip, not cloned from GitHub.\n' +
        'Run the 1-time clone command so auto-update works forever:\n' +
        '  git clone https://github.com/swastikverse/vaanilens-studio.git %USERPROFILE%\\VaaniLens',
    };
  }

  let beforeHead = '';
  try {
    beforeHead = runGit(['rev-parse', 'HEAD']);
  } catch (err) {
    return { ok: false, updated: false, needsRestart: false, message: 'Git error: ' + (err.stderr || err.message).trim() };
  }

  let pullOut = '';
  try {
    pullOut = runGit(['pull', '--ff-only']);
  } catch (err) {
    const errTxt = String(err.stderr || err.message || '');
    const onlyPkgDirty = (() => {
      try {
        const dirty = runGit(['diff', '--name-only']).split(/\r?\n/).filter(Boolean);
        return dirty.length > 0 && dirty.every((f) => f === 'package.json' || f === 'package-lock.json');
      } catch {
        return false;
      }
    })();
    if (onlyPkgDirty && /overwritten by merge/i.test(errTxt)) {
      try {
        runGit(['checkout', '--', 'package.json', 'package-lock.json']);
        pullOut = runGit(['pull', '--ff-only']);
      } catch (retryErr) {
        return {
          ok: false,
          updated: false,
          needsRestart: false,
          message: 'Could not pull update from GitHub.\n' + (retryErr.stderr || retryErr.message).trim(),
        };
      }
    } else {
      return {
        ok: false,
        updated: false,
        needsRestart: false,
        message: 'Could not pull update from GitHub.\n' + errTxt.trim(),
      };
    }
  }

  const afterHead = runGit(['rev-parse', 'HEAD']);
  if (beforeHead === afterHead) {
    return {
      ok: true,
      updated: false,
      needsRestart: false,
      message: 'Already up to date! (' + afterHead.slice(0, 7) + ')',
    };
  }

  let changedFiles = [];
  try {
    changedFiles = runGit(['diff', '--name-only', beforeHead, afterHead])
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    /* ignore */
  }

  const depsChanged = changedFiles.some((f) => f === 'package.json' || f === 'package-lock.json');
  const needsRestart = changedFiles.some((f) => f.startsWith('electron/') || depsChanged);
  let npmNote = '';

  if (depsChanged) {
    try {
      const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      execFileSync(npmBin, ['install'], {
        cwd: PROJECT_DIR,
        stdio: 'pipe',
        timeout: 180000,
        shell: process.platform === 'win32',
      });
      npmNote = '\n• Dependencies updated (npm install done).';
    } catch (err) {
      npmNote = '\n• WARNING: package.json changed — please run "npm.cmd install" manually.';
    }
  }

  const shortList = changedFiles.slice(0, 6).join(', ') + (changedFiles.length > 6 ? ` (+${changedFiles.length - 6} more)` : '');
  return {
    ok: true,
    updated: true,
    needsRestart,
    changedFiles,
    message:
      `Updated ${beforeHead.slice(0, 7)} → ${afterHead.slice(0, 7)}!\n` +
      `• Changed: ${shortList || pullOut}` +
      npmNote +
      (needsRestart ? '\n• Please close & reopen VaaniLens Studio to apply desktop updates.' : '\n• Reloading window automatically…'),
  };
}

if (require.main === module) {
  const res = runUpdate();
  console.log((res.ok ? '[✓] ' : '[!] ') + res.message);
  process.exit(res.ok ? 0 : 1);
}

module.exports = { runUpdate };
