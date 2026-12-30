# VaaniLens Studio `v8.5.0` — Audit, Fixes & Honest Validation Report

**Based on:** User live feedback + `VaaniLens_v8.4.1_Review_Findings_and_Validation_Plan.md`  
**Repository:** [swastikverse/vaanilens-studio](https://github.com/swastikverse/vaanilens-studio) (`main` branch)  
**Target:** Windows Desktop App (Electron) — `v8.5.0`

---

## 1. What Changed in `v8.5.0` (Exact Code Paths)

### A. Real Human 60fps Avatar Installed Inside Simple Voice Assistant
- **User request:** *"simple voice assistant is good you just have to install that with that avatar."*
- **Files:** `build_v3.py` → `app/index.html` (`renderVoice()`, `vaEnqueuePcm24()`, `vaFlushAudioQueue()`, `render()`, `bindEvents()`).
- **Changes:**
  - Embedded `#real-av-canvas` directly inside the **Voice Assistant** tab (`state.settings.vaAvatarView !== false`, default **ON**).
  - Added 1-click **`👤 Avatar` / `◎ Orb`** view toggle and **Interviewer selector** (`Meera` / `Arjun` / `Elena`).
  - Wired `vaEnqueuePcm24()` and `vaFlushAudioQueue()` to drive live lip-sync, breathing, blinking, and listening states when `state.tab === 'voice'` as well as `state.liveIvActive`.
  - Users can now run **Job Interview**, **Spoken English**, **Intro & Pitch**, **Difficult Words**, **Confidence Coach**, or **Natural Chat** on the exact Simple Voice Assistant engine with the Real Human Avatar.

### B. Audio-Clock–Synced Avatar Subtitles (No More Racing Ahead / Lagging)
- **User request:** *"subtitles jo avatar ke saath hai vo aage piche bhot ho rahe hai."*
- **Root cause:** Gemini Live streams `output-transcript` chunks **1–3 seconds ahead** of the scheduled Web Audio playback queue (`vaOutNextTime`). Writing chunks straight into `#av-cap` made text jump ahead of speech.
- **Fix (`build_v3.py`):**
  - Added `vaCaptionQueue`, `vaQueueSyncedCaption()`, `vaStartCaptionPump()` (`65ms` interval tied to `vaOutCtx.currentTime`), and `vaClearCaptionQueue()`.
  - Each chunk is revealed **only** when `vaOutCtx.currentTime >= item.showAt` (tracked against `vaOutNextTime - 0.16`), and `triggerAvatarWordVisemes()` fires at that exact moment.
  - Displayed captions smoothly window to the last ~26 words on both `#va-av-cap` (Voice Assistant) and `#av-cap` (Interview Lab).
  - `vaFlushAudioQueue()` clears `vaCaptionQueue` immediately on interrupt/stop so stale words never linger.

### C. Unbiased, Non-Jumping Interviewer Prompt (`electron/gemini-live.js`)
- **User request:** *"meri taraf biased hai, sidha question par jump karra hai."*
- **Root cause:** `COACH_MODE_INSTRUCTIONS.interview` encouraged praising `"what worked briefly, and ask the next natural follow-up"` without explicit neutrality, anti-flattery, or pause-check rules.
- **Fix (`electron/gemini-live.js`):**
  - Updated `COACH_MODE_INSTRUCTIONS.interview` and `buildVoiceCoachSystemPrompt()` to:
    - **Not flatter** weak, vague, or incomplete answers automatically.
    - **Separate content accuracy from speech delivery** (never penalize stammering/blocks/pauses as lack of knowledge).
    - **Never jump straight to the next question** after a partial fragment or pause — check gently first (`"Take your time — do you want to add more to that?"`).
    - **Ask to clarify** unclear technical/finance terms (`DCF`, `WACC`, `FCFF`, `EBITDA`, `EV/EBITDA`) instead of inventing words.

### D. Aligned Live Interview Audio Startup & Bounded/Smoothed/Toggleable Mic Gain
- **Addressing Review MD Section B (`Quiet-microphone adaptive gain`)**:
  - Previously (`v8.4.1`), `rms > 0.002` risked boosting laptop fan/room hiss by up to `3.2x`, with no smoothing or user disable toggle.
  - **Fix (`build_v3.py` — `vaFloatToPcm16Base64()`):**
    - Raised noise-floor gate: **`0.002` → `0.008`** (fan/room noise stays at `1.0x`).
    - Bounded cap lowered: **`3.2x` → `2.8x`**.
    - Added exponential gain smoothing (`0.72 * prev + 0.28 * target`) so audio levels don't jump suddenly.
    - Added **`Soft-Voice Mic Boost`** checkbox toggle (`state.settings.liveMicGainBoost`, `#va-gain-tog`) so users can turn it OFF in noisy rooms.
    - Guarded global references (`typeof state !== 'undefined'`) so unit tests execute cleanly.
- **Aligned `startLiveInterviewSession()`:**
  - Switched from hardcoded persona voice overrides to Simple Voice Assistant's reliable `voiceName: state.settings.liveVoiceName || 'auto'` and `lang: state.settings.liveLanguage || state.config.feedbackLang || 'Hinglish'`.
  - Delayed `startLiveIvVideoRecording()` by **`450ms`** after `vaStartMicCapture()` stabilizes to avoid Windows `MediaRecorder` / Web Audio startup contention.

### E. Privacy & Non-Clinical Limitations Disclosure (Review MD Sections F & H)
- Added visible plain-language disclosure inside **Voice Assistant** (`.va-privacy-note`):
  - Audio streams to Google Gemini API **only** while the user actively clicks **Start Voice**.
  - No camera frames are uploaded in Voice Assistant mode.
  - API keys and local recordings stay on disk under `~/.vaanilens/` (OS keychain encryption when available).
  - Practice scores and feedback are **estimates only** — **not** a medical diagnosis, treatment, or validated stuttering severity measure.

---

## 2. Honest Verification Matrix (Mocked vs Live vs Untested)

| Check / Test | Type | Environment | Result |
| :--- | :--- | :--- | :--- |
| `node --check` on all 6 `electron/*.js` + extracted inline JS | Static syntax | Linux devbox (Node 22) | **PASS** |
| `test_v71.js` (SSE streaming, early TTS, Smart VAD, barge-in, no leaked keys) | Unit / Mocked | Linux devbox | **7/7 PASS** |
| `test_v7.js` (vault encryption, Live WS protocol, PCM math, prompt checks) | Unit / Mocked | Linux devbox | **13/13 PASS** |
| `v8.5.0` prompt check (`DO NOT flatter`, `NEVER jump straight`, `Separate CONTENT accuracy`, `ask briefly to clarify`) | Unit | Linux devbox | **PASS** |
| `v8.5.0` mic gain check (`rms=0.003` fan → `98` unboosted; `rms=0.025` soft → `2088` smoothed boost; toggle OFF → `819` natural) | Unit (VM) | Linux devbox | **PASS** |
| `v8.5.0` HTML/wiring check (Avatar/Orb toggle, persona select, `#va-av-cap`, `#va-gain-tog`, `vaQueueSyncedCaption`, `vaClearCaptionQueue`, privacy note) | Static HTML | Linux devbox | **PASS** |
| Live Job Search (`Valuation Analyst`, `India`, public ATS + feeds) | Live HTTP (from `v8.4.1`) | Linux devbox | **271 matches / 64 India / 4+ companies up front** |
| Physical Windows mic / speakers / AEC / webcam | Real hardware | **NOT tested in sandbox** | **Requires user validation on Windows** |
| Live Gemini Live WS audio transcription quality (Indian EN / Hinglish / Finance terms) | Live external API | **NOT tested in sandbox (no key)** | **Requires user validation on Windows** |
| Live Gemini Google Search Grounding / JSearch / Jooble API responses | Live external API | **NOT tested in sandbox (no key)** | **Requires user validation on Windows** |
| Packaged `.exe` installer build test | Packaging | **NOT run (dev-mode Electron)** | Pending |

---

## 3. Known Limitations & Remaining Risks

1. **Subtitle sync precision:** Subtitles are timed against `vaOutCtx.currentTime` / `vaOutNextTime`, which removes the 1–3s ahead-of-audio jump, **but** Gemini Live `outputTranscription` chunks do not include exact per-word phoneme timestamps — slight ±150–300ms drift within a long chunk is still possible.
2. **Real Windows AEC / speaker bleed:** Acoustic echo cancellation depends on the laptop audio driver. Headphones give noticeably cleaner barge-in and transcription than open speakers.
3. **Speech recognition vs coaching quality:** System prompt rules improve *how* Gemini responds (less bias, fewer premature jumps, asking for clarification), but cannot guarantee zero transcription errors from Gemini's underlying audio model for accented Hinglish or blocks.
4. **Data retention clarity:** Transcripts/history remain in local browser `localStorage` and recordings in IndexedDB until deleted via **My Recordings** or **Clear**. Raw audio streamed during a live session is processed by Google Gemini per your API account's terms.

---

## 4. Recommended Windows Hardware Validation Checklist (From Review MD)

After pulling and restarting (`npm.cmd start`), please test and report any row that fails:

1. **Voice Assistant → `👤 Avatar` View:** Click **Start Voice**, speak a short English answer, then a Hinglish answer — check subtitle sync against lip movement and audio.
2. **Soft-Voice Mic Boost:** Try one turn with **Soft-Voice Mic Boost ON** and one with it **OFF** in your normal room noise.
3. **Finance terms:** Say `"DCF, EBITDA, WACC, FCFF, valuation"` and check whether Gemini transcribes or asks to clarify instead of guessing wrong terms.
4. **Pause / Stammer safety:** Pause for 2.5–3.5 seconds mid-sentence — check if it waits calmly instead of jumping to the next question.
5. **Unbiased feedback:** Deliberately give a vague/incomplete answer — confirm it honestly points out what's missing instead of praising automatically.
6. **Wait / Stop / Barge-in:** Say `"wait"` or `"ruko"` while AI speaks — confirm audio stops and mic stays live (no freeze).
7. **10-turn stop/start:** Restart Voice Assistant / Interview Lab cleanly without stuck buttons or duplicate audio.

---

## 5. Update & Restart Command (Windows `cmd`)

```cmd
cd /d C:\Users\swast\VaaniLens && git pull origin main && npm.cmd start
```
*(Close any running VaaniLens Studio window before running `npm.cmd start` so `electron/gemini-live.js` and `electron/preload.js` reload cleanly.)*
