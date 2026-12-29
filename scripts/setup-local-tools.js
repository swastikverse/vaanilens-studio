#!/usr/bin/env node
/**
 * VaaniLens Studio — Free Open-Source Local Speech Tools Detector & Setup Helper
 * Checks which optional local tools (zero cloud upload) are installed on this machine:
 *   - Sherpa-ONNX (live/offline ASR)
 *   - Whisper.cpp (recorded audio transcription)
 *   - Vosk (lightweight offline ASR)
 *   - Silero VAD (speech/silence segmentation)
 *   - Praat (acoustic pitch/intensity/spectrogram)
 *   - ONNX Runtime (local model runtime)
 *   - Ollama (local coaching LLM)
 *
 * Run via:  npm.cmd run tools
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const PROJECT_DIR = path.resolve(__dirname, '..');
const MODELS_DIR = path.join(PROJECT_DIR, 'local_models');

function hasBinary(names) {
  const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
  for (const name of names) {
    try {
      const out = execFileSync(cmd, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (out) return out.split(/\r?\n/)[0];
    } catch { /* not found */ }
  }
  return null;
}

function hasModelFile(pattern) {
  if (!fs.existsSync(MODELS_DIR)) return null;
  try {
    const files = fs.readdirSync(MODELS_DIR);
    const hit = files.find((f) => pattern.test(f));
    return hit ? path.join(MODELS_DIR, hit) : null;
  } catch {
    return null;
  }
}

function detectLocalTools() {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  return [
    {
      id: 'sherpa-onnx',
      name: 'Sherpa-ONNX',
      purpose: 'Live & offline speech recognition (Apache-2.0)',
      installed: !!(hasBinary(['sherpa-onnx', 'sherpa-onnx-offline']) || hasModelFile(/sherpa/i)),
      location: hasBinary(['sherpa-onnx', 'sherpa-onnx-offline']) || hasModelFile(/sherpa/i) || '',
      installType: 'url',
      url: 'https://github.com/k2-fsa/sherpa-onnx/releases',
      installHint: 'Download Windows release & extract model into local_models/',
    },
    {
      id: 'whisper-cpp',
      name: 'Whisper.cpp',
      purpose: 'Recorded audio transcription & post-session comparison (MIT)',
      installed: !!(hasBinary(['whisper-cli', 'whisper-cpp', 'main']) || hasModelFile(/^ggml-.*\.bin$/i)),
      location: hasBinary(['whisper-cli', 'whisper-cpp', 'main']) || hasModelFile(/^ggml-.*\.bin$/i) || '',
      installType: 'url',
      url: 'https://github.com/ggml-org/whisper.cpp/releases',
      installHint: 'Download release + ggml-base.bin into local_models/',
    },
    {
      id: 'vosk',
      name: 'Vosk',
      purpose: 'Lightweight offline ASR for lower-spec PCs (Apache-2.0)',
      installed: !!hasModelFile(/vosk/i),
      location: hasModelFile(/vosk/i) || '',
      installType: 'url',
      url: 'https://alphacephei.com/vosk/models',
      installHint: 'Download English/Hindi model folder into local_models/',
    },
    {
      id: 'silero-vad',
      name: 'Silero VAD',
      purpose: 'Neural speech/silence pause segmentation (MIT)',
      installed: !!hasModelFile(/silero.*onnx$/i),
      location: hasModelFile(/silero.*onnx$/i) || '',
      installType: 'url',
      url: 'https://github.com/snakers4/silero-vad',
      installHint: 'Place silero_vad.onnx into local_models/',
    },
    {
      id: 'praat',
      name: 'Praat',
      purpose: 'Deep acoustic pitch (F0), intensity & spectrogram analysis',
      installed: (() => {
        if (hasBinary(['praat', 'Praat.exe'])) return true;
        if (process.platform === 'win32') {
          const paths = [
            path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Praat', 'Praat.exe'),
            path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Praat', 'Praat.exe'),
            path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Praat', 'Praat.exe'),
            path.join(process.env.LOCALAPPDATA || '', 'Praat', 'Praat.exe'),
          ];
          return paths.some((p) => p && fs.existsSync(p));
        }
        return false;
      })(),
      location: hasBinary(['praat', 'Praat.exe']) || '',
      installType: 'winget',
      wingetId: 'Praat.Praat',
      url: 'https://praat.org/',
      installHint: 'winget install --id Praat.Praat -e',
    },
    {
      id: 'onnxruntime',
      name: 'ONNX Runtime',
      purpose: 'Local runtime for Silero VAD & speech ONNX models',
      installed: fs.existsSync(path.join(PROJECT_DIR, 'node_modules', 'onnxruntime-node')),
      location: fs.existsSync(path.join(PROJECT_DIR, 'node_modules', 'onnxruntime-node')) ? 'node_modules/onnxruntime-node' : '',
      installType: 'npm',
      npmPkg: 'onnxruntime-node',
      url: 'https://github.com/microsoft/onnxruntime',
      installHint: 'npm.cmd install onnxruntime-node',
    },
    {
      id: 'ollama',
      name: 'Ollama',
      purpose: 'Free local coaching LLM (127.0.0.1:11434 — zero cloud upload)',
      installed: !!hasBinary(['ollama', 'ollama.exe']),
      location: hasBinary(['ollama', 'ollama.exe']) || '',
      installType: 'winget',
      wingetId: 'Ollama.Ollama',
      url: 'https://ollama.com/download',
      installHint: 'winget install --id Ollama.Ollama -e  then: ollama pull llama3.2:3b',
    },
  ];
}

if (require.main === module) {
  const tools = detectLocalTools();
  console.log('\n  VaaniLens Studio — Local Open-Source Speech Tools Status');
  console.log('  Models folder:', MODELS_DIR);
  console.log('  --------------------------------------------------------------');
  tools.forEach((t) => {
    console.log(`  [${t.installed ? '✓ INSTALLED' : '  OPTIONAL '}] ${t.name} — ${t.purpose}`);
    if (!t.installed) console.log(`                Install: ${t.installHint}`);
  });
  console.log('');
}

module.exports = { detectLocalTools, MODELS_DIR };
