#!/usr/bin/env node
/**
 * VaaniLens Live Command Terminal (zero dependencies)
 * Type plain-English or Hinglish requirement changes and the open VaaniLens Studio
 * desktop app updates immediately.
 *
 * Examples:
 *   role Data Analyst at Google
 *   round hr
 *   difficulty hard
 *   lang hinglish
 *   wpm 120
 *   avatar arjun
 *   focus k,g,p
 *   add word potassium
 *   rule Ask 2 short questions first, then system design
 *   mere interview ko TCS Data Analyst mock bana do, Hinglish me feedback do
 *   status
 *   help
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const readline = require('node:readline');
const { spawn } = require('node:child_process');

const RUNTIME_PATH = path.join(os.homedir(), '.vaanilens', 'runtime.json');
const PROJECT_DIR = path.resolve(__dirname, '..');

function readRuntime() {
  try {
    if (!fs.existsSync(RUNTIME_PATH)) return null;
    const data = JSON.parse(fs.readFileSync(RUNTIME_PATH, 'utf8'));
    if (!data || !data.port || !data.token) return null;
    return data;
  } catch {
    return null;
  }
}

function httpJson(rt, method, route, payload, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const body = payload ? JSON.stringify(payload) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: rt.port,
        path: route,
        method,
        timeout: timeoutMs,
        headers: {
          'x-vaani-token': rt.token,
          ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}),
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          try {
            const parsed = raw ? JSON.parse(raw) : {};
            resolve({ status: res.statusCode, data: parsed });
          } catch {
            resolve({ status: res.statusCode, data: { message: raw } });
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function isAlive(rt) {
  if (!rt) return false;
  try {
    const r = await httpJson(rt, 'GET', '/api/health', null, 1500);
    return r.status === 200 && r.data?.ok === true;
  } catch {
    return false;
  }
}

function findElectronBinary() {
  const candidates = process.platform === 'win32'
    ? [
        path.join(PROJECT_DIR, 'node_modules', 'electron', 'dist', 'electron.exe'),
        path.join(PROJECT_DIR, 'node_modules', '.bin', 'electron.cmd'),
      ]
    : process.platform === 'darwin'
      ? [
          path.join(PROJECT_DIR, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron'),
          path.join(PROJECT_DIR, 'node_modules', '.bin', 'electron'),
        ]
      : [
          path.join(PROJECT_DIR, 'node_modules', 'electron', 'dist', 'electron'),
          path.join(PROJECT_DIR, 'node_modules', '.bin', 'electron'),
        ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (found) return found;
  try {
    const resolved = require(path.join(PROJECT_DIR, 'node_modules', 'electron'));
    if (typeof resolved === 'string' && fs.existsSync(resolved)) return resolved;
  } catch { /* ignore */ }
  return null;
}

function launchApp() {
  const bin = findElectronBinary();
  if (!bin) {
    console.log('  [!] Electron not found. Run "npm.cmd install" inside:');
    console.log('      ' + PROJECT_DIR);
    return false;
  }
  const useShell = bin.endsWith('.cmd');
  const child = spawn(bin, [PROJECT_DIR], {
    cwd: PROJECT_DIR,
    detached: true,
    stdio: 'ignore',
    shell: useShell,
    windowsHide: false,
  });
  child.unref();
  return true;
}

async function waitForApp(maxWaitMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const rt = readRuntime();
    if (await isAlive(rt)) return rt;
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

function printBanner() {
  console.log('');
  console.log('  ==============================================================');
  console.log('   VaaniLens Studio v4 — Live Quick-Change Terminal');
  console.log('  ==============================================================');
  console.log('  Type ANY requirement change in English or Hinglish:');
  console.log('    • role Data Analyst at TCS');
  console.log('    • round hr   |  difficulty hard   |  avatar arjun');
  console.log('    • lang hinglish   |  wpm 120   |  dark  |  light');
  console.log('    • focus k,g,p   |  add word potassium   |  animated / photo');
  console.log('    • rule Ask 2 easy questions first, then system design');
  console.log('    • save tcs   |  load tcs   |  status   |  update   |  help   |  exit');
  console.log('');
  console.log('  (If your Gemini key is saved in the app, free-form sentences');
  console.log('   like "mere interview ko Amazon SDE mock bana do" also work!)');
  console.log('  --------------------------------------------------------------');
  console.log('');
}

async function ensureConnected(autoLaunch = true) {
  let rt = readRuntime();
  if (await isAlive(rt)) return rt;
  if (!autoLaunch) return null;
  console.log('  [~] VaaniLens Studio is not open — launching it now...');
  if (!launchApp()) return null;
  rt = await waitForApp(16000);
  if (rt) {
    console.log('  [✓] Connected to VaaniLens Studio live!');
    return rt;
  }
  console.log('  [!] App did not finish starting yet. Try typing "open" in a few seconds.');
  return null;
}

async function runSingleCommand(line) {
  const trimmed = line.trim();
  if (!trimmed) return true;
  const low = trimmed.toLowerCase();

  if (low === 'exit' || low === 'quit' || low === 'q') {
    console.log('  Bye! Happy practicing.');
    return false;
  }
  if (low === 'clear' || low === 'cls') {
    console.clear();
    printBanner();
    return true;
  }
  if (low === 'update' || low === 'pull' || low === 'git pull') {
    const { runUpdate } = require('./update.js');
    console.log('  [~] Checking GitHub for updates…');
    const res = runUpdate();
    const prefix = res.ok ? '  [✓] ' : '  [!] ';
    String(res.message || '').split('\n').forEach((l, i) => console.log((i === 0 ? prefix : '      ') + l));
    if (res.ok && res.updated && !res.needsRestart) {
      const rt = readRuntime();
      if (await isAlive(rt)) {
        try { await httpJson(rt, 'POST', '/api/reload', {}, 5000); } catch { /* ignore */ }
      }
    }
    return true;
  }
  if (low === 'shortcuts' || low === 'shortcut') {
    const scriptPath = path.join(__dirname, 'create-shortcuts.js');
    const child = spawn(process.execPath, [scriptPath], { stdio: 'inherit' });
    await new Promise((res) => child.on('close', res));
    return true;
  }
  if (low === 'open' || low === 'launch' || low === 'start app') {
    await ensureConnected(true);
    return true;
  }

  const rt = await ensureConnected(true);
  if (!rt) return true;

  try {
    const res = await httpJson(rt, 'POST', '/api/command', { text: trimmed }, 25000);
    if (res.status === 200 && res.data) {
      const prefix = res.data.ok === false ? '  [!] ' : '  [✓] ';
      const msg = String(res.data.message || 'Done.');
      msg.split('\n').forEach((l, i) => console.log((i === 0 ? prefix : '      ') + l));
    } else {
      console.log('  [!] Error:', res.data?.error || `HTTP ${res.status}`);
    }
  } catch (err) {
    console.log('  [!] Could not reach VaaniLens Studio:', err.message);
  }
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 0) {
    await runSingleCommand(args.join(' '));
    return;
  }

  printBanner();
  const rt = readRuntime();
  if (await isAlive(rt)) {
    console.log('  [✓] Connected to running VaaniLens Studio window.');
  } else {
    console.log('  [i] Tip: Type any command below (or "open") and the app opens automatically.');
  }
  console.log('');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: 'vaani> ',
  });

  rl.prompt();
  rl.on('line', async (line) => {
    rl.pause();
    const keepGoing = await runSingleCommand(line);
    if (!keepGoing) {
      rl.close();
      process.exit(0);
      return;
    }
    rl.resume();
    rl.prompt();
  });

  rl.on('close', () => {
    process.exit(0);
  });
}

main();
