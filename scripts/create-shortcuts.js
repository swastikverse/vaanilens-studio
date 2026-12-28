#!/usr/bin/env node
/**
 * Creates double-click Desktop shortcuts for VaaniLens Studio v4:
 *   1. "VaaniLens Studio"   — opens the Desktop App directly (no cmd window, no SmartScreen block!)
 *   2. "VaaniLens Terminal" — opens the Live Quick-Change Terminal (type any change -> app updates live!)
 *
 * Zero external packages, zero .bat files.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const PROJECT_DIR = path.resolve(__dirname, '..');
const ICON_ICO = path.join(PROJECT_DIR, 'assets', 'icon.ico');
const ICON_PNG = path.join(PROJECT_DIR, 'assets', 'icon.png');
const CLI_SCRIPT = path.join(PROJECT_DIR, 'scripts', 'vaani-cli.js');
const ELECTRON_WIN = path.join(PROJECT_DIR, 'node_modules', 'electron', 'dist', 'electron.exe');

function psQuote(val) {
  return "'" + String(val).replace(/'/g, "''") + "'";
}

function resolveElectronExe() {
  if (fs.existsSync(ELECTRON_WIN)) return ELECTRON_WIN;
  try {
    console.log('  [~] Downloading Electron runtime binary (first time only)…');
    const resolved = require(path.join(PROJECT_DIR, 'node_modules', 'electron'));
    if (typeof resolved === 'string' && fs.existsSync(resolved)) return resolved;
  } catch (err) {
    console.error('  [!] Electron download helper error:', err.message);
  }
  if (fs.existsSync(ELECTRON_WIN)) return ELECTRON_WIN;
  return null;
}

function createWindowsShortcuts() {
  const electronExe = resolveElectronExe();
  if (!electronExe) {
    console.error('[!] Electron binary is still missing. Run "npm.cmd start" once inside:', PROJECT_DIR);
    process.exitCode = 1;
    return false;
  }

  const nodeExe = process.execPath;
  const cmdExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');

  const psScript = `
$desktop = [Environment]::GetFolderPath('Desktop')
if (-not $desktop -or -not (Test-Path $desktop)) {
  throw "Could not locate Desktop folder."
}
$shell = New-Object -ComObject WScript.Shell

# 1. VaaniLens Studio Desktop App shortcut (launches directly, zero SmartScreen warning)
$appLink = $shell.CreateShortcut((Join-Path $desktop 'VaaniLens Studio.lnk'))
$appLink.TargetPath = ${psQuote(electronExe)}
$appLink.Arguments = '"' + ${psQuote(PROJECT_DIR)} + '"'
$appLink.WorkingDirectory = ${psQuote(PROJECT_DIR)}
$appLink.Description = 'Launch VaaniLens Studio v4 — AI Avatar Interview & Speech Coach'
if (Test-Path ${psQuote(ICON_ICO)}) {
  $appLink.IconLocation = ${psQuote(ICON_ICO + ',0')}
}
$appLink.Save()

# 2. VaaniLens Live Terminal shortcut (double-click to type live changes or "update")
$termLink = $shell.CreateShortcut((Join-Path $desktop 'VaaniLens Terminal.lnk'))
$termLink.TargetPath = ${psQuote(cmdExe)}
$termLink.Arguments = '/k ""' + ${psQuote(nodeExe)} + '" "' + ${psQuote(CLI_SCRIPT)} + '""'
$termLink.WorkingDirectory = ${psQuote(PROJECT_DIR)}
$termLink.Description = 'Open VaaniLens Live Terminal — type any change or "update"'
if (Test-Path ${psQuote(ICON_ICO)}) {
  $termLink.IconLocation = ${psQuote(ICON_ICO + ',0')}
}
$termLink.Save()

Write-Output ("DESKTOP=" + $desktop)
Write-Output ("ELECTRON=" + ${psQuote(electronExe)})
Write-Output ("CREATED=" + (Join-Path $desktop 'VaaniLens Studio.lnk'))
Write-Output ("CREATED=" + (Join-Path $desktop 'VaaniLens Terminal.lnk'))
`.trim();

  try {
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { encoding: 'utf8' }
    );
    console.log('');
    console.log('  [✓] Desktop shortcuts created successfully!');
    out.split(/\r?\n/).filter(Boolean).forEach((line) => console.log('      ' + line));
    console.log('');
    console.log('  Now just double-click on your Desktop:');
    console.log('    • "VaaniLens Studio"   → Opens the app immediately');
    console.log('    • "VaaniLens Terminal" → Type any change & watch the app update live!');
    console.log('');
    return true;
  } catch (err) {
    console.error('[!] Could not create Windows shortcuts automatically:', err.message);
    process.exitCode = 1;
    return false;
  }
}

function createLinuxShortcuts() {
  const desktopDir = path.join(os.homedir(), 'Desktop');
  if (!fs.existsSync(desktopDir)) {
    console.log('[i] No ~/Desktop folder found. Run with: npm start  or  npm run terminal');
    return false;
  }
  const appFile = path.join(desktopDir, 'VaaniLens-Studio.desktop');
  const content = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=VaaniLens Studio',
    'Comment=AI Avatar Interview & Speech Coach',
    `Exec=${path.join(PROJECT_DIR, 'node_modules', '.bin', 'electron')} ${PROJECT_DIR}`,
    `Icon=${ICON_PNG}`,
    'Terminal=false',
    'Categories=Education;',
    '',
  ].join('\n');
  fs.writeFileSync(appFile, content, { mode: 0o755 });
  console.log('[✓] Created Linux desktop entry:', appFile);
  return true;
}

if (process.platform === 'win32') {
  createWindowsShortcuts();
} else if (process.platform === 'linux') {
  createLinuxShortcuts();
} else {
  console.log('[i] On macOS, launch via "npm start" or "npm run terminal" in:', PROJECT_DIR);
}
