'use strict';

const { redactSecret } = require('./gemini-vault');

const LIVE_WS_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const DEFAULT_LIVE_FALLBACKS = [
  'gemini-live-1',
  'gemini-4-live',
  'gemini-3.8-live',
  'gemini-3.1-flash-live-preview',
  'gemini-2.5-flash-native-audio-preview-12-2025',
  'gemini-live-2.5-flash-native-audio',
];

const SUPPORTED_VOICES = ['Kore', 'Aoede', 'Charon', 'Puck', 'Fenrir', 'Leda', 'Zephyr', 'Fola'];

const COACH_MODE_INSTRUCTIONS = {
  conversation:
    'Mode: Natural Voice Companion. Have a warm, natural, spontaneous conversation on any topic the user brings up.',
  interview:
    'Mode: Realistic, Unbiased Job Interview Practice. Ask ONE interview question at a time based on the user role/resume context. DO NOT flatter or automatically praise weak, vague, or incomplete answers. Give calm, honest, objective feedback (pointing out what was missing or unclear) WITHOUT being rude and WITHOUT ever penalizing pauses, blocks, or stammering as lack of knowledge. NEVER jump straight to the next question if the user gave only a partial thought or paused — ask briefly if they want to finish their point.',
  english:
    'Mode: Spoken English Practice. Chat naturally to help the user build comfort with spoken English. Do not grade every grammar slip mid-chat; gently model cleaner phrasing only when helpful or asked.',
  intro:
    'Mode: Self-Introduction & Presentation Coach. Help the user practice introducing themselves or explaining a project clearly. Offer one tiny actionable phrasing or pacing suggestion at a time.',
  difficult:
    'Mode: Difficult Words & Sounds Practice. Gently practice words that involve more oral pressure (/p/, /b/, /t/, /d/), clusters (pr-, st-), velar sounds (/k/, /g/, /ng/), or spoken numbers (like 2021). Use calm pacing and easy-onset tips. Never rush them.',
  confidence:
    'Mode: Speaking Confidence & Calm Presence. Be encouraging, grounded, and practical. Help them feel comfortable pausing, breathing, and speaking at their own rhythm.',
};

function buildVoiceCoachSystemPrompt({
  mode = 'conversation',
  language = 'Hinglish',
  roleContext = '',
  resumeSummary = '',
  jobContext = null,
  personaName = 'Meera',
} = {}) {
  const langRule =
    language === 'Hindi'
      ? 'Respond primarily in natural spoken Hindi (warm, simple, conversational).'
      : language === 'English'
        ? 'Respond in natural, clear, conversational English (friendly Indian-friendly phrasing when appropriate).'
        : 'Respond seamlessly in whatever language the user uses — natural Hinglish, Hindi, or English — matching their tone warmly.';

  const modeRule = COACH_MODE_INSTRUCTIONS[mode] || COACH_MODE_INSTRUCTIONS.conversation;
  const ctxLines = [];
  if (roleContext && String(roleContext).trim()) {
    ctxLines.push(`Practice Context / Target Role: ${String(roleContext).trim().slice(0, 300)}`);
  }
  if (jobContext && typeof jobContext === 'object') {
    const jt = String(jobContext.title || '').trim();
    const jc = String(jobContext.company || '').trim();
    if (jt || jc) ctxLines.push(`Assigned Job Posting: ${jt}${jc ? ' at ' + jc : ''}`);
    if (Array.isArray(jobContext.matchedSkills) && jobContext.matchedSkills.length) {
      ctxLines.push(`Candidate Matched Skills (probe depth & real projects): ${jobContext.matchedSkills.slice(0, 12).join(', ')}`);
    }
    if (Array.isArray(jobContext.missingSkills) && jobContext.missingSkills.length) {
      ctxLines.push(`Job Missing / Gap Skills (ask constructive foundational or learning-approach questions): ${jobContext.missingSkills.slice(0, 8).join(', ')}`);
    }
    if (jobContext.jdSummary) {
      ctxLines.push(`Job Description Highlights: ${String(jobContext.jdSummary).trim().slice(0, 1200)}`);
    }
  }
  if (resumeSummary && String(resumeSummary).trim()) {
    ctxLines.push(`Candidate Resume Highlights: ${String(resumeSummary).trim().slice(0, 900)}`);
  }

  return [
    `You are ${personaName}, the real-time conversational AI voice coach inside VaaniLens Studio.`,
    modeRule,
    langRule,
    ...ctxLines,
    'Voice Conversation Style:',
    '- Speak like a real, calm, neutral human interviewer/coach on a phone call — never robotic, never sycophantic, never blindly agreeing with the user.',
    '- Keep replies SHORT (usually 1 to 3 concise sentences, under ~25 seconds of speech) so the conversation flows back and forth naturally.',
    '- Understand incomplete sentences, spontaneous speech, Indian English accents, Hinglish code-switching (Hindi + English), domain terms (DCF, EBITDA, Valuation, Equity Research, WACC, FCFF, EV/EBITDA, etc.), fillers, pauses, repetitions, and stammering gracefully without forcing perfect grammar.',
    '- If a word or technical term sounds unclear or ambiguous, ask briefly to clarify instead of inventing what the user meant.',
    '- Wait until the speaker finishes a full phrase before answering; if they sound soft or pause mid-sentence, assume they are still thinking rather than done.',
    '- Remember details shared earlier in this conversation.',
    'Fairness, Interruption & Turn-Taking Rules (CRITICAL):',
    '- NEVER jump straight to the next interview question after a short/incomplete fragment or mid-thought pause. Check briefly: "Take your time — do you want to add more to that?" before moving on.',
    '- Separate CONTENT accuracy from SPEECH delivery. Do NOT praise an incorrect or vague technical answer just to be nice; give honest, specific, respectful feedback.',
    '- If the user says "wait", "hold on", "one second", "one minute", "give me a moment", "let me think", "pause", "stop", "ruko", "ek minute", "ek second", "thoda ruko", or "sochne do": STOP talking immediately and stay quiet until they finish speaking.',
    '- Never interrupt, finish the user’s sentences for them, or penalize pauses, repetitions, or stammering as lack of knowledge or confidence.',
    '- Never treat stammering as a failure.',
    '- Never claim to medically diagnose, grade clinical severity, or cure any speech disorder. If asked for medical diagnosis, warmly suggest consulting a certified Speech-Language Pathologist (SLP).',
  ].join('\n');
}

function rankLiveModels(models) {
  const score = (name) => {
    const n = String(name || '').toLowerCase();
    let s = 0;
    if (n === 'gemini-live-1') s += 200;
    else if (n === 'gemini-4-live') s += 160;
    else if (n === 'gemini-3.8-live') s += 140;
    else if (/gemini-3\.1.*live/.test(n)) s += 120;
    else if (/native-audio/.test(n)) s += 100;
    else if (/live/.test(n)) s += 80;
    if (/transcribe|translate|robotics/.test(n)) s -= 200;
    if (/duplex/.test(n)) s -= 150; // Duplex 1 uses Live Interactions API, not BidiGenerateContent
    if (/preview|exp/.test(n)) s -= 5;
    return s;
  };
  return [...new Set(models.filter(Boolean))]
    .filter((n) => !/transcribe|translate|robotics|duplex/i.test(n))
    .sort((a, b) => score(b) - score(a));
}

function rankGenModels(models) {
  const score = (n) => {
    let s = 0;
    if (/flash/i.test(n)) s += 50;
    if (/latest/i.test(n)) s += 20;
    if (/gemini-3/i.test(n)) s += 18;
    if (/gemini-2\.5/i.test(n)) s += 14;
    if (/gemini-2\.0/i.test(n)) s += 8;
    if (/lite/i.test(n)) s -= 4;
    if (/exp|thinking/i.test(n)) s -= 6;
    return s;
  };
  return [...new Set(models.filter(Boolean))].sort((a, b) => score(b) - score(a));
}

function buildSetupMessage({
  model = 'gemini-live-1',
  systemPrompt = '',
  voiceName = '',
  patienceMs = 2800,
  manualVad = false,
  minimal = false,
} = {}) {
  const modelRef = model.startsWith('models/') ? model : `models/${model}`;
  const generationConfig = {
    responseModalities: ['AUDIO'],
  };

  if (!minimal && voiceName && voiceName !== 'auto' && SUPPORTED_VOICES.includes(voiceName)) {
    generationConfig.speechConfig = {
      voiceConfig: {
        prebuiltVoiceConfig: { voiceName },
      },
    };
  }

  const setup = {
    model: modelRef,
    generationConfig,
    outputAudioTranscription: {},
    inputAudioTranscription: {},
    systemInstruction: {
      parts: [{ text: systemPrompt || buildVoiceCoachSystemPrompt() }],
    },
  };

  // Patient stammer-friendly VAD so mid-word pauses, blocks, or "wait/ruko" never get cut off!
  if (!minimal) {
    if (manualVad) {
      setup.realtimeInputConfig = {
        automaticActivityDetection: { disabled: true },
        activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
      };
    } else if (Number.isFinite(patienceMs) && patienceMs >= 400) {
      setup.realtimeInputConfig = {
        automaticActivityDetection: {
          disabled: false,
          startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
          endOfSpeechSensitivity: 'END_SENSITIVITY_LOW',
          prefixPaddingMs: 250,
          silenceDurationMs: Math.min(5000, Math.max(800, Math.round(patienceMs))),
        },
        activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
      };
    }
  }

  return { setup };
}

function buildAudioChunkMessage(base64Pcm16) {
  return {
    realtimeInput: {
      audio: {
        data: String(base64Pcm16 || ''),
        mimeType: 'audio/pcm;rate=16000',
      },
    },
  };
}

function buildAudioStreamEndMessage() {
  return {
    realtimeInput: {
      audioStreamEnd: true,
    },
  };
}

function buildActivityStartMessage() {
  return {
    realtimeInput: {
      activityStart: {},
    },
  };
}

function buildActivityEndMessage() {
  return {
    realtimeInput: {
      activityEnd: {},
    },
  };
}

function buildTextMessage(text) {
  return {
    realtimeInput: {
      text: String(text || '').trim(),
    },
  };
}

function parseServerMessage(rawObj) {
  const events = [];
  if (!rawObj || typeof rawObj !== 'object') return events;

  if (rawObj.setupComplete !== undefined) {
    events.push({ type: 'setup-complete' });
  }

  if (rawObj.goAway) {
    events.push({
      type: 'go-away',
      timeLeft: rawObj.goAway.timeLeft || null,
    });
  }

  const sc = rawObj.serverContent;
  if (sc && typeof sc === 'object') {
    if (sc.interrupted) {
      events.push({ type: 'interrupted' });
    }

    if (sc.inputTranscription && typeof sc.inputTranscription.text === 'string' && sc.inputTranscription.text) {
      events.push({ type: 'input-transcript', text: sc.inputTranscription.text });
    }

    if (sc.outputTranscription && typeof sc.outputTranscription.text === 'string' && sc.outputTranscription.text) {
      events.push({ type: 'output-transcript', text: sc.outputTranscription.text });
    }

    const parts = sc.modelTurn && Array.isArray(sc.modelTurn.parts) ? sc.modelTurn.parts : [];
    for (const part of parts) {
      if (part && part.inlineData && part.inlineData.data) {
        const mime = String(part.inlineData.mimeType || 'audio/pcm;rate=24000');
        const rateMatch = mime.match(/rate=(\d+)/i);
        const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
        events.push({
          type: 'audio',
          data: part.inlineData.data,
          mimeType: mime,
          sampleRate,
        });
      } else if (part && typeof part.text === 'string' && part.text && !part.thought) {
        events.push({ type: 'text', text: part.text });
      }
    }

    if (sc.turnComplete) {
      events.push({ type: 'turn-complete', interactionStatus: sc.interactionStatus || null });
    }
  }

  return events;
}

function classifyLiveError(message, code) {
  const m = String(message || '').toLowerCase();
  if (code === 1008 && /inactivity|timeout|aborted|policy/i.test(m)) {
    return 'Session paused after inactivity. Click Start Voice to reconnect.';
  }
  if (/api_key_invalid|key not valid|permission_denied|401|403|unauthorized/.test(m)) {
    return 'Gemini API key was rejected or lacks access. Check your key in Settings.';
  }
  if (/quota|429|resource_exhausted|rate limit/.test(m)) {
    return 'Gemini Live free-tier rate/daily limit reached. Wait a minute or switch to Classic Turn-Based Voice mode.';
  }
  if (/not found|404|not supported for bidi|unsupported/.test(m)) {
    return 'This Live model is unavailable on your API key. Trying fallback or use Classic Voice mode.';
  }
  if (/location|region/.test(m)) {
    return 'Gemini API reported that this region is not currently supported.';
  }
  return message || 'Connection closed unexpectedly.';
}

/**
 * Incrementally parses Server-Sent Events (SSE) chunks returned by
 * Gemini's `:streamGenerateContent?alt=sse` endpoint across arbitrary boundaries.
 */
function parseSseChunkLines(carry, chunkText) {
  const combined = String(carry || '') + String(chunkText || '');
  const lines = combined.split(/\r?\n/);
  const remainder = lines.pop() || '';
  const deltas = [];
  let modelVersion = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const obj = JSON.parse(payload);
      if (obj?.modelVersion) modelVersion = obj.modelVersion;
      const parts = obj?.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        for (const pt of parts) {
          if (pt && typeof pt.text === 'string' && pt.text) {
            deltas.push(pt.text);
          }
        }
      }
    } catch {
      /* ignore partial or non-JSON keepalive frame */
    }
  }
  return { deltas, remainder, modelVersion };
}

/**
 * Extracts the first complete speakable sentence so TTS can begin talking
 * before the rest of the streamed AI reply finishes generating.
 */
function extractFirstSpeakableSentence(text, minChars = 18) {
  const clean = String(text || '').trim();
  if (clean.length < minChars) return null;
  const m = clean.match(/^([\s\S]*?[.!?।])(?:\s|$)/);
  if (m && m[1].trim().length >= minChars) {
    return m[1].trim();
  }
  return null;
}

async function discoverModels(apiKey, fetchImpl = fetch) {
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchImpl(url);
    if (!res.ok) {
      const et = await res.text().catch(() => '');
      return {
        ok: false,
        error: redactSecret(`HTTP ${res.status}: ${et.slice(0, 140)}`, apiKey),
        models: [],
        ttsModels: [],
        liveModels: [],
      };
    }
    const j = await res.json();
    const list = Array.isArray(j.models) ? j.models : [];

    const allGen = list
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((n) => n.startsWith('gemini'));

    const ttsModels = allGen
      .filter((n) => /tts/i.test(n))
      .sort((a, b) => (/flash/i.test(b) ? 10 : 0) - (/flash/i.test(a) ? 10 : 0));

    const genModels = rankGenModels(
      allGen.filter((n) => !/embed|imagen|veo|tts|audio-only|robotics|aqa|bisect|computer-use/i.test(n))
    );

    const liveFromApi = list
      .filter((m) => {
        const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        return methods.some((x) => /bidigeneratecontent/i.test(String(x)));
      })
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((n) => n.startsWith('gemini'));

    const liveModels = rankLiveModels(liveFromApi);

    return {
      ok: true,
      models: genModels,
      ttsModels,
      liveModels,
      liveFallbackCandidates: liveModels.length ? liveModels : DEFAULT_LIVE_FALLBACKS,
    };
  } catch (err) {
    return {
      ok: false,
      error: redactSecret(err?.message || 'Network error while listing Gemini models.', apiKey),
      models: [],
      ttsModels: [],
      liveModels: [],
    };
  }
}

class GeminiLiveManager {
  constructor({ vault, emit, WebSocketImpl = globalThis.WebSocket, fetchImpl = globalThis.fetch } = {}) {
    this.vault = vault;
    this.emit = typeof emit === 'function' ? emit : () => {};
    this.WebSocketImpl = WebSocketImpl;
    this.fetchImpl = fetchImpl;
    this.ws = null;
    this.ready = false;
    this.closedByUser = false;
    this.activeModel = '';
    this.cachedGenModels = [];
    this.cachedTtsModels = [];
    this.cachedLiveModels = [];
    this.lastActivityAt = 0;
    this.sessionSeq = 0;
    this.idleTimer = null;
  }

  async discover() {
    const apiKey = this.vault.getKey();
    if (!apiKey) {
      return { ok: false, error: 'No Gemini API key configured yet.', models: [], ttsModels: [], liveModels: [] };
    }
    const res = await discoverModels(apiKey, this.fetchImpl);
    if (res.ok) {
      this.cachedGenModels = res.models;
      this.cachedTtsModels = res.ttsModels;
      this.cachedLiveModels = res.liveModels;
    }
    return res;
  }

  async generateContent({ parts, jsonMode = true, model = '', purpose = 'chat', timeoutMs = 30000 } = {}) {
    const apiKey = this.vault.getKey();
    if (!apiKey) {
      return { ok: false, error: 'No Gemini API key saved in desktop vault yet.' };
    }
    if (!this.cachedGenModels.length && !this.cachedTtsModels.length) {
      await this.discover();
    }

    const candidates =
      purpose === 'tts'
        ? (model ? [model] : this.cachedTtsModels.length ? [this.cachedTtsModels[0]] : ['gemini-2.5-flash-preview-tts'])
        : model
          ? [model]
          : this.cachedGenModels.length
            ? this.cachedGenModels.slice(0, 6)
            : ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'];

    let lastErr = 'No working Gemini model found on this key.';
    for (const candidate of candidates) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), purpose === 'tts' ? Math.min(timeoutMs, 2600) : timeoutMs);
      try {
        const body = { contents: [{ parts }] };
        if (purpose === 'tts') {
          body.generationConfig = jsonMode && typeof jsonMode === 'object' ? jsonMode : undefined;
        } else if (jsonMode === true) {
          body.generationConfig = { responseMimeType: 'application/json', temperature: 0.7 };
        } else if (jsonMode && typeof jsonMode === 'object') {
          body.generationConfig = jsonMode;
        }

        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify(body),
        });
        clearTimeout(timer);

        if (res.ok) {
          const j = await res.json();
          if (purpose === 'tts') {
            const audioPart = j?.candidates?.[0]?.content?.parts?.find((pt) => pt.inlineData?.data);
            if (audioPart) {
              return { ok: true, inlineData: audioPart.inlineData, model: candidate };
            }
            lastErr = `No audio returned from ${candidate}.`;
          } else {
            const txt = j?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (txt) {
              this.cachedGenModels = [candidate, ...this.cachedGenModels.filter((m) => m !== candidate)];
              return { ok: true, text: txt, model: candidate };
            }
            lastErr = `Empty response from ${candidate}.`;
          }
        } else {
          const et = await res.text().catch(() => '');
          lastErr = redactSecret(`HTTP ${res.status} (${candidate}): ${et.slice(0, 120)}`, apiKey);
          if (res.status === 401 || res.status === 403) break;
          if (res.status === 400 && /API_KEY_INVALID|key not valid/i.test(et)) break;
        }
      } catch (err) {
        clearTimeout(timer);
        lastErr = redactSecret(
          err?.name === 'AbortError' ? `Timed out waiting for ${candidate}.` : (err?.message || 'Network error'),
          apiKey
        );
      }
    }
    return { ok: false, error: lastErr };
  }

  _clearIdleTimer() {
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
  }

  _armIdleTimer(seq) {
    this._clearIdleTimer();
    this.idleTimer = setInterval(() => {
      if (seq !== this.sessionSeq || !this.ws) {
        this._clearIdleTimer();
        return;
      }
      if (Date.now() - this.lastActivityAt > 110000) {
        this.emit({ type: 'status', state: 'idle-closing', message: 'Closing idle live session (110s timeout guard).' });
        this.stop('inactivity');
      }
    }, 10000);
  }

  async start(opts = {}) {
    this.stop('restart');
    const apiKey = this.vault.getKey();
    if (!apiKey) {
      return { ok: false, error: 'Add your Gemini API key in Settings first.' };
    }
    if (typeof this.WebSocketImpl !== 'function') {
      return { ok: false, error: 'WebSocket runtime unavailable in this Electron build.' };
    }

    const seq = ++this.sessionSeq;
    this.closedByUser = false;
    this.ready = false;

    this.emit({ type: 'status', state: 'connecting', message: 'Discovering best Gemini Live voice model…' });

    if (!this.cachedLiveModels.length) {
      await this.discover();
    }
    if (seq !== this.sessionSeq) return { ok: false, error: 'Cancelled.' };

    const candidates = rankLiveModels(
      opts.model
        ? [opts.model, ...this.cachedLiveModels, ...DEFAULT_LIVE_FALLBACKS]
        : [...this.cachedLiveModels, ...DEFAULT_LIVE_FALLBACKS]
    ).slice(0, 5);

    const systemPrompt = buildVoiceCoachSystemPrompt({
      mode: opts.mode || 'conversation',
      language: opts.language || 'Hinglish',
      roleContext: opts.roleContext || '',
      resumeSummary: opts.resumeSummary || '',
      jobContext: opts.jobContext || null,
      personaName: opts.personaName || 'Meera',
    });

    let lastErr = 'Could not connect to any Gemini Live model.';
    for (const model of candidates) {
      for (const minimal of [false, true]) {
        if (seq !== this.sessionSeq || this.closedByUser) {
          return { ok: false, error: 'Cancelled.' };
        }
        const attempt = await this._connectOnce({
          seq,
          apiKey,
          model,
          systemPrompt,
          voiceName: opts.voiceName || 'auto',
          patienceMs: Number(opts.patienceMs || 2800),
          manualVad: !!opts.manualVad,
          minimal,
          greeting: opts.greeting || '',
        });
        if (attempt.ok) {
          return { ok: true, model: attempt.model, minimal };
        }
        lastErr = attempt.error;
        // Stop retrying immediately on hard auth/quota/region failures
        if (attempt.fatal) {
          this.emit({ type: 'error', message: lastErr, fatal: true });
          this.emit({ type: 'status', state: 'disconnected', message: lastErr });
          return { ok: false, error: lastErr, fatal: true };
        }
        // Only try minimal=true fallback if full setup failed before setupComplete
        if (!attempt.retryMinimal && !minimal) break;
      }
    }

    this.emit({ type: 'error', message: lastErr, fatal: false });
    this.emit({ type: 'status', state: 'disconnected', message: lastErr });
    return { ok: false, error: lastErr };
  }

  _connectOnce({ seq, apiKey, model, systemPrompt, voiceName, patienceMs, manualVad, minimal, greeting }) {
    return new Promise((resolve) => {
      let settled = false;
      let setupTimer = null;
      const done = (res) => {
        if (settled) return;
        settled = true;
        if (setupTimer) clearTimeout(setupTimer);
        resolve(res);
      };

      const url = `${LIVE_WS_ENDPOINT}?key=${encodeURIComponent(apiKey)}`;
      let ws;
      try {
        ws = new this.WebSocketImpl(url);
      } catch (err) {
        return done({ ok: false, error: redactSecret(err?.message || 'WebSocket init failed', apiKey), fatal: false });
      }

      this.ws = ws;
      this.activeModel = model;
      this.ready = false;

      setupTimer = setTimeout(() => {
        if (!this.ready && ws === this.ws) {
          try { ws.close(1000, 'setup timeout'); } catch { /* ignore */ }
          done({ ok: false, error: `Timed out waiting for ${model} setup handshake.`, retryMinimal: !minimal });
        }
      }, 9000);

      ws.addEventListener('open', () => {
        if (seq !== this.sessionSeq || this.closedByUser) {
          try { ws.close(1000, 'cancelled'); } catch { /* ignore */ }
          return done({ ok: false, error: 'Cancelled.', fatal: true });
        }
        this.emit({
          type: 'status',
          state: 'connecting',
          message: `Handshaking with ${model}${minimal ? ' (compat mode)' : ''}…`,
        });
        const setupMsg = buildSetupMessage({ model, systemPrompt, voiceName, patienceMs, manualVad, minimal });
        try {
          ws.send(JSON.stringify(setupMsg));
          this.lastActivityAt = Date.now();
        } catch (err) {
          done({ ok: false, error: redactSecret(err?.message || 'Failed to send setup.', apiKey) });
        }
      });

      ws.addEventListener('message', async (ev) => {
        if (seq !== this.sessionSeq) return;
        this.lastActivityAt = Date.now();
        let rawText = '';
        try {
          if (typeof ev.data === 'string') {
            rawText = ev.data;
          } else if (ev.data && typeof ev.data.text === 'function') {
            rawText = await ev.data.text();
          } else if (Buffer.isBuffer(ev.data)) {
            rawText = ev.data.toString('utf8');
          } else {
            rawText = Buffer.from(ev.data).toString('utf8');
          }
        } catch {
          return;
        }

        let parsed;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          return;
        }

        const events = parseServerMessage(parsed);
        for (const evt of events) {
          if (evt.type === 'setup-complete') {
            this.ready = true;
            this.suppressModelAudio = false;
            this.holdMode = false;
            this.modelTurnEpoch = (this.modelTurnEpoch || 0) + 1;
            this._armIdleTimer(seq);
            this.emit({ type: 'ready', model, minimal });
            this.emit({ type: 'status', state: 'connected', model, message: `Live connected (${model})` });
            // Send initial greeting prompt promptly so Gemini doesn't hit the 120s inactivity timer
            if (greeting && String(greeting).trim()) {
              this.sendText(String(greeting).trim());
            }
            done({ ok: true, model });
          } else if (evt.type === 'interrupted') {
            // Server confirmed interruption — safe to clear stale suppression unless user explicitly entered Hold Mode
            if (!this.holdMode) this.suppressModelAudio = false;
            this.modelTurnEpoch = (this.modelTurnEpoch || 0) + 1;
            this.emit({ ...evt, epoch: this.modelTurnEpoch });
          } else if (evt.type === 'turn-complete') {
            const wasSuppressed = !!this.suppressModelAudio;
            if (!this.holdMode) this.suppressModelAudio = false;
            this.modelTurnEpoch = (this.modelTurnEpoch || 0) + 1;
            this.emit({ ...evt, epoch: this.modelTurnEpoch, suppressed: wasSuppressed });
          } else if ((evt.type === 'audio' || evt.type === 'output-transcript') && (this.suppressModelAudio || this.holdMode)) {
            // Drop trailing buffered chunks from the interrupted / held model turn at the source!
            continue;
          } else {
            this.emit({ ...evt, epoch: this.modelTurnEpoch || 0 });
          }
        }
      });

      ws.addEventListener('error', (err) => {
        if (seq !== this.sessionSeq) return;
        const msg = redactSecret(err?.message || 'WebSocket connection error.', apiKey);
        if (!settled) {
          done({ ok: false, error: classifyLiveError(msg), fatal: /401|403|api_key|quota|429/i.test(msg), retryMinimal: false });
        } else if (!this.closedByUser) {
          this.emit({ type: 'error', message: classifyLiveError(msg) });
        }
      });

      ws.addEventListener('close', (ev) => {
        if (seq !== this.sessionSeq) return;
        this._clearIdleTimer();
        const reason = redactSecret(ev?.reason || '', apiKey);
        const code = ev?.code || 1000;
        const friendly = classifyLiveError(reason || `Closed (code ${code})`, code);
        this.ready = false;
        if (this.ws === ws) this.ws = null;

        if (!settled) {
          const fatal = /api key|quota|rate|region/i.test(friendly);
          const retryMinimal = !minimal && !fatal && (code === 1007 || /invalid|argument|voice|config|sensitivity|vad/i.test(reason));
          done({ ok: false, error: friendly, fatal, retryMinimal });
        } else if (!this.closedByUser) {
          this.emit({
            type: 'closed',
            code,
            reason: friendly,
          });
          this.emit({ type: 'status', state: 'disconnected', message: friendly });
        }
      });
    });
  }

  sendAudio(base64Pcm16) {
    if (!this.ws || !this.ready || this.ws.readyState !== this.WebSocketImpl.OPEN) return false;
    if (!base64Pcm16) return false;
    try {
      this.ws.send(JSON.stringify(buildAudioChunkMessage(base64Pcm16)));
      this.lastActivityAt = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  sendAudioEnd() {
    if (!this.ws || !this.ready || this.ws.readyState !== this.WebSocketImpl.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(buildAudioStreamEndMessage()));
      this.lastActivityAt = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  sendActivityStart() {
    if (!this.ws || !this.ready || this.ws.readyState !== this.WebSocketImpl.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(buildActivityStartMessage()));
      this.lastActivityAt = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  sendActivityEnd() {
    if (!this.ws || !this.ready || this.ws.readyState !== this.WebSocketImpl.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(buildActivityEndMessage()));
      this.lastActivityAt = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Cancels playback of the currently active model turn right at the main-process
   * WebSocket bridge so trailing buffered audio packets are never relayed to the renderer.
   */
  interruptTurn(enterHold = false) {
    this.suppressModelAudio = true;
    this.holdMode = !!enterHold;
    this.modelTurnEpoch = (this.modelTurnEpoch || 0) + 1;
    if (enterHold) {
      this.sendText(
        '[SYSTEM NOTE: The user just interrupted and asked you to WAIT / STOP. Stop speaking immediately and stay completely silent until the user finishes speaking or asks you to continue. Do NOT ask the next question.]'
      );
    }
    return { ok: true, epoch: this.modelTurnEpoch, holdMode: this.holdMode };
  }

  resumeFromHold() {
    this.holdMode = false;
    this.suppressModelAudio = false;
    return { ok: true, epoch: this.modelTurnEpoch || 0, holdMode: false };
  }

  clearSuppress() {
    if (!this.holdMode) this.suppressModelAudio = false;
    return { ok: true, suppress: !!this.suppressModelAudio };
  }

  sendText(text) {
    const clean = String(text || '').trim();
    if (!clean) return false;
    if (!this.ws || !this.ready || this.ws.readyState !== this.WebSocketImpl.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(buildTextMessage(clean)));
      this.lastActivityAt = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  async generateContentStream({ reqId, parts, model = '', temperature = 0.7, timeoutMs = 28000 } = {}) {
    const apiKey = this.vault.getKey();
    if (!apiKey) {
      return { ok: false, error: 'No Gemini API key saved in desktop vault yet.' };
    }
    if (!this.cachedGenModels.length) {
      await this.discover();
    }
    if (!this.activeStreams) this.activeStreams = new Map();
    const candidates = model
      ? [model]
      : this.cachedGenModels.length
        ? this.cachedGenModels.slice(0, 4)
        : ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'];

    const t0 = Date.now();
    let lastErr = 'No working streaming Gemini model found.';
    for (const candidate of candidates) {
      const ctrl = new AbortController();
      if (reqId) this.activeStreams.set(reqId, ctrl);
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { temperature },
          }),
        });
        if (!res.ok) {
          clearTimeout(timer);
          const et = await res.text().catch(() => '');
          lastErr = redactSecret(`HTTP ${res.status} (${candidate}): ${et.slice(0, 120)}`, apiKey);
          if (reqId) this.activeStreams.delete(reqId);
          if (res.status === 401 || res.status === 403) break;
          if (res.status === 400 && /API_KEY_INVALID|key not valid/i.test(et)) break;
          continue;
        }
        if (!res.body || typeof res.body.getReader !== 'function') {
          clearTimeout(timer);
          if (reqId) this.activeStreams.delete(reqId);
          lastErr = 'Readable stream unavailable in this runtime.';
          break;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let carry = '';
        let fullText = '';
        let firstTokenMs = null;
        let firstSentenceEmitted = false;

        this.emit({ type: 'stream-start', reqId, model: candidate });
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          const parsed = parseSseChunkLines(carry, chunk);
          carry = parsed.remainder;
          for (const delta of parsed.deltas) {
            if (firstTokenMs === null) firstTokenMs = Math.max(1, Date.now() - t0);
            fullText += delta;
            this.emit({ type: 'stream-delta', reqId, text: delta, fullText, firstTokenMs, model: candidate });
            if (!firstSentenceEmitted) {
              const s1 = extractFirstSpeakableSentence(fullText);
              if (s1) {
                firstSentenceEmitted = true;
                this.emit({ type: 'stream-sentence', reqId, sentence: s1, firstTokenMs, sentenceMs: Math.max(1, Date.now() - t0) });
              }
            }
          }
        }
        if (carry.trim()) {
          const tail = parseSseChunkLines(carry, '\n');
          for (const delta of tail.deltas) {
            if (firstTokenMs === null) firstTokenMs = Math.max(1, Date.now() - t0);
            fullText += delta;
            this.emit({ type: 'stream-delta', reqId, text: delta, fullText, firstTokenMs, model: candidate });
          }
        }
        clearTimeout(timer);
        if (reqId) this.activeStreams.delete(reqId);
        if (fullText.trim()) {
          this.cachedGenModels = [candidate, ...this.cachedGenModels.filter((m) => m !== candidate)];
          const totalMs = Math.max(1, Date.now() - t0);
          this.emit({ type: 'stream-done', reqId, fullText: fullText.trim(), firstTokenMs: firstTokenMs || totalMs, totalMs, model: candidate });
          return { ok: true, text: fullText.trim(), firstTokenMs: firstTokenMs || totalMs, totalMs, model: candidate };
        }
        lastErr = `Empty stream from ${candidate}.`;
      } catch (err) {
        clearTimeout(timer);
        if (reqId) this.activeStreams.delete(reqId);
        if (err?.name === 'AbortError') {
          this.emit({ type: 'stream-cancelled', reqId });
          return { ok: false, cancelled: true, error: 'Stream cancelled.' };
        }
        lastErr = redactSecret(err?.message || 'Network error during streaming.', apiKey);
      }
    }
    this.emit({ type: 'stream-error', reqId, error: lastErr });
    return { ok: false, error: lastErr };
  }

  cancelStream(reqId) {
    if (!this.activeStreams) return false;
    if (reqId && this.activeStreams.has(reqId)) {
      try { this.activeStreams.get(reqId).abort(); } catch { /* ignore */ }
      this.activeStreams.delete(reqId);
      return true;
    }
    if (!reqId) {
      for (const ctrl of this.activeStreams.values()) {
        try { ctrl.abort(); } catch { /* ignore */ }
      }
      this.activeStreams.clear();
      return true;
    }
    return false;
  }

  stop(reason = 'user') {
    this.cancelStream();
    this.closedByUser = true;
    this.ready = false;
    this._clearIdleTimer();
    const oldWs = this.ws;
    this.ws = null;
    if (oldWs) {
      try {
        if (oldWs.readyState === this.WebSocketImpl.OPEN || oldWs.readyState === this.WebSocketImpl.CONNECTING) {
          oldWs.close(1000, reason === 'inactivity' ? 'idle close' : 'session ended');
        }
      } catch {
        /* ignore */
      }
    }
    if (reason !== 'restart') {
      this.emit({ type: 'status', state: 'disconnected', message: reason === 'inactivity' ? 'Paused after inactivity' : 'Voice session ended' });
    }
  }
}

module.exports = {
  LIVE_WS_ENDPOINT,
  DEFAULT_LIVE_FALLBACKS,
  SUPPORTED_VOICES,
  buildVoiceCoachSystemPrompt,
  rankLiveModels,
  buildSetupMessage,
  buildAudioChunkMessage,
  buildAudioStreamEndMessage,
  buildActivityStartMessage,
  buildActivityEndMessage,
  buildTextMessage,
  parseServerMessage,
  classifyLiveError,
  parseSseChunkLines,
  extractFirstSpeakableSentence,
  discoverModels,
  GeminiLiveManager,
};
