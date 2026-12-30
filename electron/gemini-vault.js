'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_VAULT_DIR = path.join(os.homedir(), '.vaanilens');
const DEFAULT_VAULT_FILE = path.join(DEFAULT_VAULT_DIR, 'credentials.enc');

function maskApiKey(rawKey) {
  const k = String(rawKey || '').trim();
  if (!k) return '';
  if (k.length <= 10) return '••••' + k.slice(-2);
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

function redactSecret(text, secret) {
  let out = String(text ?? '');
  const s = String(secret || '').trim();
  if (s && s.length >= 6) {
    out = out.split(s).join('[REDACTED_KEY]');
  }
  // Catch any Google API key pattern defensively
  out = out.replace(/AIza[0-9A-Za-z_\-]{20,}/g, '[REDACTED_KEY]');
  out = out.replace(/([?&](?:key|access_token)=)[^&\s"']+/gi, '$1[REDACTED]');
  return out;
}

/**
 * Creates a main-process credential vault that stores the Gemini API key
 * encrypted via Electron safeStorage whenever available (DPAPI on Windows,
 * Keychain on macOS, libsecret on Linux), falling back to a 0600 local file
 * only if the OS keychain is unavailable. Never returns the raw key to IPC.
 */
function createCredentialVault({ safeStorage = null, vaultDir = DEFAULT_VAULT_DIR } = {}) {
  const vaultFile = path.join(vaultDir, 'credentials.enc');
  let cachedKey = '';
  let cachedMode = 'none';

  function canEncrypt() {
    try {
      return !!(safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  function load() {
    if (cachedKey) return cachedKey;
    try {
      if (!fs.existsSync(vaultFile)) return '';
      const raw = fs.readFileSync(vaultFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.payload !== 'string' || !parsed.payload) return '';
      if (parsed.mode === 'safeStorage') {
        if (!canEncrypt()) return '';
        const buf = Buffer.from(parsed.payload, 'base64');
        cachedKey = String(safeStorage.decryptString(buf) || '').trim();
        cachedMode = cachedKey ? 'os-keychain' : 'none';
      } else if (parsed.mode === 'file-b64') {
        cachedKey = Buffer.from(parsed.payload, 'base64').toString('utf8').trim();
        cachedMode = cachedKey ? 'local-file-0600' : 'none';
      }
      return cachedKey;
    } catch {
      cachedKey = '';
      cachedMode = 'none';
      return '';
    }
  }

  function save(newKey) {
    const clean = String(newKey || '').trim();
    if (!clean) {
      clear();
      return getStatus();
    }
    if (clean.length < 10) {
      return { ok: false, error: 'That API key looks too short. Copy the full key from Google AI Studio.', ...getStatus() };
    }
    fs.mkdirSync(vaultDir, { recursive: true });
    let record;
    if (canEncrypt()) {
      const enc = safeStorage.encryptString(clean);
      record = { v: 1, mode: 'safeStorage', payload: enc.toString('base64'), updatedAt: new Date().toISOString() };
      cachedMode = 'os-keychain';
    } else {
      record = { v: 1, mode: 'file-b64', payload: Buffer.from(clean, 'utf8').toString('base64'), updatedAt: new Date().toISOString() };
      cachedMode = 'local-file-0600';
    }
    fs.writeFileSync(vaultFile, JSON.stringify(record), { encoding: 'utf8', mode: 0o600 });
    cachedKey = clean;
    return { ok: true, ...getStatus() };
  }

  function clear() {
    cachedKey = '';
    cachedMode = 'none';
    try {
      if (fs.existsSync(vaultFile)) fs.unlinkSync(vaultFile);
    } catch {
      /* ignore */
    }
    return { ok: true, configured: false, masked: '', storageMode: 'none' };
  }

  function getStatus() {
    const key = load();
    return {
      configured: key.length >= 10,
      masked: key ? maskApiKey(key) : '',
      storageMode: key ? cachedMode : (canEncrypt() ? 'os-keychain-ready' : 'local-file-0600-ready'),
    };
  }

  return {
    getKey: load,
    hasKey: () => load().length >= 10,
    saveKey: save,
    clearKey: clear,
    getStatus,
    vaultFile,
  };
}

module.exports = {
  createCredentialVault,
  maskApiKey,
  redactSecret,
};
