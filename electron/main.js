const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, session, shell, systemPreferences } = require('electron');
const crypto = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { createCredentialVault } = require('./gemini-vault');
const { GeminiLiveManager } = require('./gemini-live');
const { searchJobs, fetchJobDescription, verifyJobVacancy, testAtsBoard, isSafePublicUrl, SOURCE_POLICY_CATALOG } = require('./job-search');
const { buildResumeDocxBuffer } = require('./docx-builder');
const { createCareerStore, mergeDefaultBoards } = require('./resume-store');

const PROJECT_DIR = path.join(__dirname, '..');
const APP_DIR = path.join(PROJECT_DIR, 'app');
const SCRIPTS_DIR = path.join(PROJECT_DIR, 'scripts');
const ICON_PATH = path.join(PROJECT_DIR, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const RUNTIME_DIR = path.join(os.homedir(), '.vaanilens');
const RUNTIME_FILE = path.join(RUNTIME_DIR, 'runtime.json');

const BRIDGE_TOKEN = crypto.randomBytes(24).toString('hex');
const pendingCommands = new Map();
const geminiVault = createCredentialVault({ safeStorage, vaultDir: RUNTIME_DIR });
const careerStore = createCareerStore(RUNTIME_DIR);
const ADZUNA_FILE = path.join(RUNTIME_DIR, 'adzuna.enc');
function saveAdzunaKeys(appId, appKey) {
  try {
    fs.mkdirSync(RUNTIME_DIR, { recursive: true });
    if (!appId || !appKey) {
      if (fs.existsSync(ADZUNA_FILE)) fs.unlinkSync(ADZUNA_FILE);
      return { ok: true, configured: false };
    }
    const payload = JSON.stringify({ appId: String(appId).trim(), appKey: String(appKey).trim() });
    const enc = safeStorage?.isEncryptionAvailable?.() ? safeStorage.encryptString(payload) : Buffer.from(payload, 'utf8');
    fs.writeFileSync(ADZUNA_FILE, enc, { mode: 0o600 });
    return { ok: true, configured: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Could not save Adzuna credentials.' };
  }
}
function loadAdzunaKeys() {
  try {
    if (!fs.existsSync(ADZUNA_FILE)) return null;
    const raw = fs.readFileSync(ADZUNA_FILE);
    const str = safeStorage?.isEncryptionAvailable?.() ? safeStorage.decryptString(raw) : raw.toString('utf8');
    const obj = JSON.parse(str);
    return (obj?.appId && obj?.appKey) ? obj : null;
  } catch { return null; }
}
const JOB_KEYS_FILE = path.join(RUNTIME_DIR, 'job-keys.enc');
function loadJobApiKeys() {
  try {
    if (!fs.existsSync(JOB_KEYS_FILE)) return { rapidApiKey: '', joobleKey: '' };
    const raw = fs.readFileSync(JOB_KEYS_FILE);
    const str = safeStorage?.isEncryptionAvailable?.() ? safeStorage.decryptString(raw) : raw.toString('utf8');
    const obj = JSON.parse(str);
    return {
      rapidApiKey: String(obj?.rapidApiKey || '').trim(),
      joobleKey: String(obj?.joobleKey || '').trim(),
    };
  } catch { return { rapidApiKey: '', joobleKey: '' }; }
}
function saveJobApiKeys(patch = {}) {
  try {
    fs.mkdirSync(RUNTIME_DIR, { recursive: true });
    const cur = loadJobApiKeys();
    const next = {
      rapidApiKey: patch.rapidApiKey !== undefined ? String(patch.rapidApiKey || '').trim() : cur.rapidApiKey,
      joobleKey: patch.joobleKey !== undefined ? String(patch.joobleKey || '').trim() : cur.joobleKey,
    };
    if (!next.rapidApiKey && !next.joobleKey) {
      if (fs.existsSync(JOB_KEYS_FILE)) fs.unlinkSync(JOB_KEYS_FILE);
    } else {
      const payload = JSON.stringify(next);
      const enc = safeStorage?.isEncryptionAvailable?.() ? safeStorage.encryptString(payload) : Buffer.from(payload, 'utf8');
      fs.writeFileSync(JOB_KEYS_FILE, enc, { mode: 0o600 });
    }
    return { ok: true, jsearchConfigured: !!next.rapidApiKey, joobleConfigured: !!next.joobleKey };
  } catch (err) {
    return { ok: false, error: err?.message || 'Could not save job API keys.' };
  }
}
let geminiLive = null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

let mainWindow = null;
let localServer = null;
let localUrl = null;
let localPort = null;

// Fix green/blank webcam frames on Windows Intel/AMD/Nvidia GPUs when MediaPipe runs alongside live <video>
app.commandLine.appendSwitch('disable-accelerated-video-decode');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Single-instance lock so double-clicking focuses the existing desktop window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function writeRuntimeFile(port) {
  try {
    fs.mkdirSync(RUNTIME_DIR, { recursive: true });
    const data = JSON.stringify(
      { port, url: `http://127.0.0.1:${port}/`, token: BRIDGE_TOKEN, pid: process.pid, startedAt: new Date().toISOString() },
      null,
      2
    );
    fs.writeFileSync(RUNTIME_FILE, data, { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.log('[VaaniLens] Could not write runtime.json:', err?.message);
  }
}

function removeRuntimeFile() {
  try {
    if (fs.existsSync(RUNTIME_FILE)) fs.unlinkSync(RUNTIME_FILE);
  } catch {
    /* ignore */
  }
}

function checkToken(req) {
  const got = String(req.headers['x-vaani-token'] || '');
  if (!got || got.length !== BRIDGE_TOKEN.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(BRIDGE_TOKEN));
  } catch {
    return false;
  }
}

function dispatchExternalCommand(text) {
  return new Promise((resolve) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      resolve({ ok: false, message: 'VaaniLens window is not open right now.' });
      return;
    }
    const id = crypto.randomUUID();
    const timer = setTimeout(() => {
      pendingCommands.delete(id);
      resolve({ ok: false, message: 'Timed out waiting for app response. Try again.' });
    }, 22000);
    pendingCommands.set(id, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
    mainWindow.webContents.send('vaanilens:external-command', { id, text });
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

// Built-in in-process loopback HTTP server + secure Live Terminal Command Bridge
function startInternalServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];

      // ===== Live Terminal Bridge API (loopback + ephemeral token only) =====
      if (reqPath.startsWith('/api/')) {
        if (!checkToken(req)) {
          sendJson(res, 401, { ok: false, error: 'Unauthorized local bridge token.' });
          return;
        }
        if (reqPath === '/api/health' && req.method === 'GET') {
          sendJson(res, 200, { ok: true, app: 'VaaniLens Studio', version: '4.0.0' });
          return;
        }
        if (reqPath === '/api/reload' && req.method === 'POST') {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.reload();
          sendJson(res, 200, { ok: true, message: 'Reloaded app.' });
          return;
        }
        if (reqPath === '/api/command' && req.method === 'POST') {
          let raw = '';
          let tooBig = false;
          req.on('data', (chunk) => {
            raw += chunk;
            if (raw.length > 8192) {
              tooBig = true;
              req.destroy();
            }
          });
          req.on('end', async () => {
            if (tooBig) return;
            try {
              const body = JSON.parse(raw || '{}');
              const text = String(body.text || '').trim().slice(0, 2000);
              if (!text) {
                sendJson(res, 400, { ok: false, error: 'Empty command.' });
                return;
              }
              const result = await dispatchExternalCommand(text);
              sendJson(res, 200, result);
            } catch (err) {
              sendJson(res, 400, { ok: false, error: err?.message || 'Invalid JSON.' });
            }
          });
          return;
        }
        sendJson(res, 404, { ok: false, error: 'Unknown API route.' });
        return;
      }

      // ===== Static app files =====
      const safePath = path.normalize(reqPath === '/' ? '/index.html' : reqPath).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(APP_DIR, safePath);

      if (!filePath.startsWith(APP_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(APP_DIR, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(filePath).pipe(res);
    });

    const preferredPorts = [47821, 47822, 47823, 0];
    let pIdx = 0;

    const tryListen = () => {
      const portToTry = preferredPorts[pIdx];
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && pIdx < preferredPorts.length - 1) {
          pIdx++;
          tryListen();
        } else {
          reject(err);
        }
      });
      server.listen(portToTry, '127.0.0.1', () => {
        const addr = server.address();
        localPort = addr.port;
        localUrl = `http://127.0.0.1:${localPort}/`;
        writeRuntimeFile(localPort);
        console.log('[VaaniLens] Local desktop server ready at', localUrl);
        resolve(server);
      });
    };

    tryListen();
  });
}

function setupMediaPermissions() {
  const allowedPermissions = new Set([
    'media',
    'camera',
    'microphone',
    'audioCapture',
    'videoCapture',
    'speaker-selection',
    'mediaKeySystem',
    'display-capture',
    'clipboard-read',
    'clipboard-sanitized-write',
  ]);

  const ses = session.defaultSession;
  ses.setPermissionCheckHandler((_webContents, permission) => {
    const ok = allowedPermissions.has(permission);
    if (permission === 'media' || permission === 'camera' || permission === 'microphone') {
      console.log('[VaaniLens] Permission check:', permission, '->', ok);
    }
    return ok;
  });

  ses.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const ok = allowedPermissions.has(permission);
    console.log('[VaaniLens] Permission request:', permission, details?.mediaTypes || '', '->', ok);
    callback(ok);
  });

  if (typeof ses.setDevicePermissionHandler === 'function') {
    ses.setDevicePermissionHandler(() => true);
  }
}

function runCreateShortcuts() {
  const script = path.join(SCRIPTS_DIR, 'create-shortcuts.js');
  return new Promise((resolve) => {
    if (!fs.existsSync(script)) {
      resolve({ ok: false, message: 'Shortcut script not found.' });
      return;
    }
    const runner = process.platform === 'win32' ? 'node.exe' : 'node';
    execFile(runner, [script], { cwd: PROJECT_DIR, timeout: 15000 }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, message: (stderr || err.message || 'Shortcut creation failed').trim() });
      } else {
        resolve({ ok: true, message: (stdout || 'Desktop shortcuts created!').trim() });
      }
    });
  });
}

function openSystemTerminalWindow() {
  const cliScript = path.join(SCRIPTS_DIR, 'vaani-cli.js');
  if (!fs.existsSync(cliScript)) {
    return { ok: false, message: 'vaani-cli.js not found.' };
  }
  try {
    if (process.platform === 'win32') {
      // Open a visible Windows Command Prompt running the live terminal
      const child = spawn('cmd.exe', ['/k', `node "${cliScript}"`], {
        cwd: PROJECT_DIR,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return { ok: true, message: 'Opened Windows Live Terminal window.' };
    }
    return { ok: false, message: 'Use "npm run terminal" in your terminal app.' };
  } catch (err) {
    return { ok: false, message: err?.message || 'Could not open terminal.' };
  }
}

function runAppUpdate() {
  return new Promise((resolve) => {
    try {
      const { runUpdate } = require(path.join(SCRIPTS_DIR, 'update.js'));
      const res = runUpdate();
      if (res.ok && res.updated && !res.needsRestart && mainWindow && !mainWindow.isDestroyed()) {
        setTimeout(() => mainWindow?.reload(), 900);
      }
      resolve(res);
    } catch (err) {
      resolve({ ok: false, updated: false, needsRestart: false, message: err?.message || 'Update failed.' });
    }
  });
}

function setupDesktopIpc() {
  ipcMain.handle('vaanilens:media-status', () => {
    const status = { camera: 'unknown', microphone: 'unknown', platform: process.platform };
    try {
      if (typeof systemPreferences.getMediaAccessStatus === 'function') {
        status.camera = systemPreferences.getMediaAccessStatus('camera');
        status.microphone = systemPreferences.getMediaAccessStatus('microphone');
      }
    } catch (err) {
      console.log('[VaaniLens] getMediaAccessStatus error:', err?.message);
    }
    console.log('[VaaniLens] OS Media Access Status:', status);
    return status;
  });

  ipcMain.handle('vaanilens:open-privacy', (_event, kind) => {
    if (process.platform === 'win32') {
      const target = kind === 'mic' ? 'ms-settings:privacy-microphone' : 'ms-settings:privacy-webcam';
      return shell.openExternal(target);
    }
    return null;
  });

  ipcMain.handle('vaanilens:create-shortcuts', () => runCreateShortcuts());
  ipcMain.handle('vaanilens:open-terminal', () => openSystemTerminalWindow());
  ipcMain.handle('vaanilens:update-app', () => runAppUpdate());
  ipcMain.handle('vaanilens:check-local-tools', () => {
    try {
      const { detectLocalTools } = require(path.join(SCRIPTS_DIR, 'setup-local-tools.js'));
      return { ok: true, tools: detectLocalTools() };
    } catch (err) {
      return { ok: false, tools: [], error: err?.message || 'Could not inspect local tools.' };
    }
  });
  ipcMain.handle('vaanilens:open-models-folder', () => {
    try {
      const { MODELS_DIR } = require(path.join(SCRIPTS_DIR, 'setup-local-tools.js'));
      fs.mkdirSync(MODELS_DIR, { recursive: true });
      shell.openPath(MODELS_DIR);
      return { ok: true, path: MODELS_DIR };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not open local_models folder.' };
    }
  });
  ipcMain.handle('vaanilens:install-local-tool', (_event, toolId) => {
    try {
      const { detectLocalTools } = require(path.join(SCRIPTS_DIR, 'setup-local-tools.js'));
      const tool = detectLocalTools().find((t) => t.id === toolId);
      if (!tool) return { ok: false, message: 'Unknown tool.' };
      if (tool.installType === 'winget' && process.platform === 'win32') {
        const child = spawn('cmd.exe', ['/k', `winget install --id ${tool.wingetId} -e`], {
          cwd: PROJECT_DIR, detached: true, stdio: 'ignore',
        });
        child.unref();
        return { ok: true, message: `Opened CMD installer for ${tool.name}.` };
      }
      if (tool.installType === 'npm' && process.platform === 'win32') {
        const child = spawn('cmd.exe', ['/k', `npm.cmd install --no-save ${tool.npmPkg}`], {
          cwd: PROJECT_DIR, detached: true, stdio: 'ignore',
        });
        child.unref();
        return { ok: true, message: `Opened CMD installer for ${tool.name} (${tool.npmPkg}).` };
      }
      if (tool.url) {
        shell.openExternal(tool.url);
        return { ok: true, message: `Opened official download page for ${tool.name}. Place model files in local_models/.` };
      }
      return { ok: false, message: tool.installHint || 'See npm.cmd run tools' };
    } catch (err) {
      return { ok: false, message: err?.message || 'Install failed.' };
    }
  });

  // Secure main-process Gemini credential vault & Live Voice engine
  geminiLive = new GeminiLiveManager({
    vault: geminiVault,
    emit: (evt) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('vaanilens:live-event', evt);
      }
    },
  });

  ipcMain.handle('vaanilens:key-status', () => geminiVault.getStatus());
  ipcMain.handle('vaanilens:key-save', (_event, key) => {
    const res = geminiVault.saveKey(key);
    if (geminiLive) {
      geminiLive.cachedGenModels = [];
      geminiLive.cachedTtsModels = [];
      geminiLive.cachedLiveModels = [];
    }
    return res;
  });
  ipcMain.handle('vaanilens:key-clear', () => {
    if (geminiLive) {
      geminiLive.stop('user');
      geminiLive.cachedGenModels = [];
      geminiLive.cachedTtsModels = [];
      geminiLive.cachedLiveModels = [];
    }
    return geminiVault.clearKey();
  });

  ipcMain.handle('vaanilens:gemini-discover', () => geminiLive.discover());
  ipcMain.handle('vaanilens:gemini-generate', (_event, payload) => {
    if (!payload || !Array.isArray(payload.parts)) {
      return { ok: false, error: 'Invalid Gemini request payload.' };
    }
    return geminiLive.generateContent({
      parts: payload.parts,
      jsonMode: payload.jsonMode !== undefined ? payload.jsonMode : true,
      model: String(payload.model || ''),
      purpose: String(payload.purpose || 'chat'),
      timeoutMs: Number(payload.timeoutMs || 30000),
    });
  });

  ipcMain.handle('vaanilens:gemini-stream', (_event, payload) => {
    if (!payload || !Array.isArray(payload.parts)) {
      return { ok: false, error: 'Invalid streaming request payload.' };
    }
    return geminiLive.generateContentStream({
      reqId: String(payload.reqId || crypto.randomUUID()),
      parts: payload.parts,
      model: String(payload.model || ''),
      temperature: Number.isFinite(payload.temperature) ? payload.temperature : 0.7,
      timeoutMs: Number(payload.timeoutMs || 28000),
    });
  });

  ipcMain.handle('vaanilens:gemini-stream-cancel', (_event, reqId) => ({
    ok: geminiLive.cancelStream(reqId ? String(reqId) : ''),
  }));

  ipcMain.handle('vaanilens:live-start', (_event, opts) => geminiLive.start(opts || {}));
  ipcMain.on('vaanilens:live-audio', (_event, base64Pcm16) => {
    geminiLive?.sendAudio(base64Pcm16);
  });
  ipcMain.on('vaanilens:live-audio-end', () => {
    geminiLive?.sendAudioEnd();
  });
  ipcMain.handle('vaanilens:live-activity', (_event, phase) => ({
    ok: phase === 'start' ? geminiLive.sendActivityStart() : geminiLive.sendActivityEnd(),
  }));
  ipcMain.handle('vaanilens:live-interrupt', (_event, enterHold) => geminiLive.interruptTurn(!!enterHold));
  ipcMain.handle('vaanilens:live-resume', () => geminiLive.resumeFromHold());
  ipcMain.handle('vaanilens:live-text', (_event, text) => ({ ok: geminiLive.sendText(text) }));
  ipcMain.handle('vaanilens:live-stop', () => {
    geminiLive.stop('user');
    return { ok: true };
  });
  ipcMain.handle('vaanilens:live-feedback', async (_event, payload) => {
    const turns = Array.isArray(payload?.turns) ? payload.turns : [];
    const language = String(payload?.language || 'Hinglish');
    if (!turns.length) return { ok: false, error: 'Have a short voice exchange first to get feedback.' };
    const transcript = turns
      .slice(-24)
      .map((t) => `${t.role === 'user' ? 'User' : 'Coach'}: ${String(t.text || '').trim()}`)
      .join('\n');
    const prompt = [
      `Give warm, brief, non-judgmental speaking feedback in natural ${language} on this short voice practice conversation.`,
      'Return JSON with keys: strengths (array of 2-3 short strings), gentleTips (array of 2-3 short actionable strings), practiceWords (array of up to 4 words/phrases worth practicing calmly), summary (1-2 supportive sentences).',
      'Rules: Do NOT criticize stammering, do NOT diagnose any speech disorder, do NOT claim to cure stammering. Acknowledge pauses/repetitions gently as normal parts of spontaneous speech.',
      `Conversation:\n${transcript}`,
    ].join('\n\n');
    const res = await geminiLive.generateContent({ parts: [{ text: prompt }], jsonMode: true, purpose: 'chat', timeoutMs: 22000 });
    return res;
  });

  ipcMain.handle('vaanilens:jobs-search', async (_event, opts) => {
    try {
      const db = careerStore.load();
      return await searchJobs({
        query: String(opts?.query || ''),
        location: String(opts?.location || 'India'),
        skills: String(opts?.skills || ''),
        workMode: String(opts?.workMode || 'all'),
        jobType: String(opts?.jobType || 'all'),
        experienceLevel: String(opts?.experienceLevel || 'all'),
        department: String(opts?.department || 'all'),
        companyFilter: String(opts?.companyFilter || ''),
        postedDays: Number(opts?.postedDays || 0),
        verifiedOnly: !!opts?.verifiedOnly,
        remoteOnly: !!opts?.remoteOnly,
        useGeminiWeb: opts?.useGeminiWeb !== false,
        limit: Number(opts?.limit || 40),
        atsBoards: mergeDefaultBoards(Array.isArray(opts?.atsBoards) && opts.atsBoards.length ? opts.atsBoards : db.atsBoards),
        adzuna: loadAdzunaKeys(),
        jsearch: (() => { const k = loadJobApiKeys(); return k.rapidApiKey ? { rapidApiKey: k.rapidApiKey } : null; })(),
        jooble: (() => { const k = loadJobApiKeys(); return k.joobleKey ? { apiKey: k.joobleKey } : null; })(),
        geminiLive,
      });
    } catch (err) {
      return { ok: false, error: err?.message || 'Job search failed.', jobs: [], sources: [] };
    }
  });

  ipcMain.handle('vaanilens:jobs-fetch-jd', async (_event, url) => {
    try {
      return await fetchJobDescription(String(url || ''));
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not fetch job description.' };
    }
  });

  ipcMain.handle('vaanilens:jobs-verify', async (_event, payload) => {
    try {
      return await verifyJobVacancy(String(payload?.url || ''), !!payload?.isOfficialAts);
    } catch (err) {
      return { ok: false, vacancyStatus: 'listed', note: err?.message || 'Verification failed.' };
    }
  });

  ipcMain.handle('vaanilens:jobs-test-ats', async (_event, board) => {
    try {
      return await testAtsBoard(board || {});
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not test ATS board.' };
    }
  });

  ipcMain.handle('vaanilens:jobs-sources', () => {
    const jk = loadJobApiKeys();
    return {
      ok: true,
      catalog: SOURCE_POLICY_CATALOG,
      geminiConfigured: !!geminiVault.getStatus?.().configured,
      adzunaConfigured: !!loadAdzunaKeys(),
      jsearchConfigured: !!jk.rapidApiKey,
      joobleConfigured: !!jk.joobleKey,
      dbPath: careerStore.dbPath,
    };
  });

  ipcMain.handle('vaanilens:adzuna-save', (_event, keys) => saveAdzunaKeys(keys?.appId, keys?.appKey));
  ipcMain.handle('vaanilens:job-keys-save', (_event, patch) => saveJobApiKeys(patch || {}));
  ipcMain.handle('vaanilens:career-db-load', () => ({ ok: true, db: careerStore.load(), dbPath: careerStore.dbPath }));
  ipcMain.handle('vaanilens:career-db-save', (_event, patch) => careerStore.save(patch));

  ipcMain.handle('vaanilens:export-resume-docx', async (_event, payload) => {
    try {
      const draft = payload?.draft;
      if (!draft || typeof draft !== 'object') return { ok: false, error: 'Resume data is missing.' };
      const suggestedName = String(payload?.fileName || 'VaaniLens-ATS-Resume.docx')
        .replace(/[^a-zA-Z0-9._ -]/g, '_')
        .replace(/\.docx$/i, '') + '.docx';
      const saveRes = await dialog.showSaveDialog(mainWindow, {
        title: 'Save ATS Resume DOCX (Microsoft Word)',
        defaultPath: suggestedName,
        filters: [{ name: 'Word Document (.docx)', extensions: ['docx'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return { ok: false, canceled: true, error: 'Save cancelled.' };
      }
      const buf = buildResumeDocxBuffer(draft, String(payload?.template || 'modern'));
      fs.writeFileSync(saveRes.filePath, buf);
      return { ok: true, filePath: saveRes.filePath, bytes: buf.length };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not export DOCX.' };
    }
  });

  ipcMain.handle('vaanilens:open-external', (_event, url) => {
    const raw = String(url || '').trim();
    if (!isSafePublicUrl(raw)) return { ok: false, error: 'Invalid or unsafe URL.' };
    shell.openExternal(raw);
    return { ok: true };
  });

  ipcMain.handle('vaanilens:export-resume-pdf', async (_event, payload) => {
    let pdfWin = null;
    try {
      const html = String(payload?.html || '').trim();
      const suggestedName = String(payload?.fileName || 'VaaniLens-ATS-Resume.pdf')
        .replace(/[^a-zA-Z0-9._ -]/g, '_')
        .replace(/\.pdf$/i, '') + '.pdf';
      if (!html) return { ok: false, error: 'Resume HTML is empty.' };

      const saveRes = await dialog.showSaveDialog(mainWindow, {
        title: 'Save ATS Resume PDF',
        defaultPath: suggestedName,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return { ok: false, canceled: true, error: 'Save cancelled.' };
      }

      pdfWin = new BrowserWindow({
        width: 794,
        height: 1123,
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          javascript: false,
        },
      });
      await pdfWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      const pdfBuf = await pdfWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { marginType: 'default' },
      });
      fs.writeFileSync(saveRes.filePath, pdfBuf);
      return { ok: true, filePath: saveRes.filePath, bytes: pdfBuf.length };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not export PDF.' };
    } finally {
      if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy();
    }
  });

  ipcMain.on('vaanilens:command-result', (_event, payload) => {
    if (!payload || !payload.id) return;
    const cb = pendingCommands.get(payload.id);
    if (cb) {
      pendingCommands.delete(payload.id);
      cb({ ok: payload.ok !== false, message: String(payload.message || 'Done.') });
    }
  });
}

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Open Quick-Change Terminal (In-App)',
          accelerator: 'CmdOrCtrl+K',
          click: () => mainWindow?.webContents.send('vaanilens:open-in-app-terminal'),
        },
        {
          label: 'Open Windows CMD Live Terminal',
          click: () => openSystemTerminalWindow(),
        },
        { type: 'separator' },
        {
          label: 'Check & Install Updates (GitHub)',
          click: async () => {
            const res = await runAppUpdate();
            dialog.showMessageBox(mainWindow, {
              type: res.ok ? 'info' : 'warning',
              title: 'VaaniLens Studio Updates',
              message: res.updated ? 'Update installed!' : res.ok ? 'Already up to date' : 'Update issue',
              detail: res.message,
            });
          },
        },
        {
          label: 'Create Double-Click Desktop Shortcuts',
          click: async () => {
            const res = await runCreateShortcuts();
            dialog.showMessageBox(mainWindow, {
              type: res.ok ? 'info' : 'error',
              title: 'Desktop Shortcuts',
              message: res.ok ? 'Desktop icons created!' : 'Could not create shortcuts',
              detail: res.message,
            });
          },
        },
        { type: 'separator' },
        {
          label: 'Reload App',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow?.reload(),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit VaaniLens Studio' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'togglefullscreen', label: 'Toggle Full Screen' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: 'Toggle Developer Tools' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Camera & Mic Setup Guide',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Camera & Microphone Setup',
              message: 'VaaniLens Studio automatically grants camera & mic permissions inside the app.',
              detail:
                'If your webcam still does not show:\n' +
                '1. Close Zoom, Google Meet, Teams, or the Windows Camera app.\n' +
                '2. Open Windows Settings → Privacy & security → Camera and turn ON "Let desktop apps access your camera".\n' +
                '3. Do the same for Microphone.\n' +
                '4. Click "Retry Camera & Mic" inside VaaniLens Studio.',
            });
          },
        },
        {
          label: 'Get Free Gemini API Key',
          click: () => shell.openExternal('https://aistudio.google.com/apikey'),
        },
        { type: 'separator' },
        {
          label: 'About VaaniLens Studio',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'About VaaniLens Studio',
              message: 'VaaniLens Studio Desktop v7.0.0',
              detail:
                'AI Avatar Video-Call Interview, Real-Time Gemini Live Voice Assistant, Speech & Fluency Coach & Live Quick-Change Terminal.\n\n' +
                'Your Gemini API key is encrypted inside the desktop main process.\n' +
                'Press Ctrl+K anytime to type changes in English or Hinglish.',
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 420,
    minHeight: 640,
    title: 'VaaniLens Studio v7 — AI Interview, Live Voice & Fluency Lab',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    backgroundColor: '#0b0d19',
    autoHideMenuBar: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Open external web links in user's default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      if (!url.startsWith('http://127.0.0.1')) {
        shell.openExternal(url);
        return { action: 'deny' };
      }
    }
    return { action: 'allow' };
  });

  mainWindow.loadURL(localUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  setupMediaPermissions();
  setupDesktopIpc();
  buildMenu();
  localServer = await startInternalServer();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  try { geminiLive?.stop('user'); } catch { /* ignore */ }
  removeRuntimeFile();
});

app.on('window-all-closed', () => {
  try { geminiLive?.stop('user'); } catch { /* ignore */ }
  removeRuntimeFile();
  if (localServer) {
    try { localServer.close(); } catch { /* ignore */ }
    localServer = null;
  }
  if (process.platform !== 'darwin') app.quit();
});
