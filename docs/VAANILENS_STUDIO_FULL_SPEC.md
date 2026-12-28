# VaaniLens Studio — Full Technical Specification & v6 Blueprint

> **Repository:** `https://github.com/swastikverse/vaanilens-studio`
> **Current Commit:** `34fe90b` (v5 — Precision Clinical Edition)
> **Local Project Folder (Windows):** `%USERPROFILE%\VaaniLens` (`C:\Users\swast\VaaniLens`)
> **Status:** v5 live on GitHub • **v6 planned only (no code started yet)**
> **Last Updated:** 2026-12-28 (IST)

---

## 1. Problem Statement & Core Mission

VaaniLens Studio is a **real-life interview speech, expression, gesture, and stammer-coaching desktop application** built to help speakers who:
- Stammer or block on **high-pressure plosives** (`/p/`, `/b/`, `/t/`, `/d/`), **plosive clusters** (`pr-`, `st-`, `tr-`, `dr-`, `br-`), **back-of-mouth velar sounds** (`/k/`, `/g/`, `/ŋ/`), and **spoken numbers** (e.g., `2021` → *"twenty twenty-one"* containing double `/t/` pressure).
- Need **honest, clinical, non-sugar-coated diagnosis** rather than generic motivational feedback.
- Want **realistic cross-questioning** for any role, company, or college viva (with resume upload).
- Want to **see and hear themselves back** (video + audio replay) alongside synchronized facial, lip, jaw, eye-contact, posture, and hand-gesture analysis.

---

## 2. Current Architecture (v5 — `34fe90b`)

### 2.1 Repository Layout

```text
vaanilens-desktop/
├── app/
│   └── index.html              # Self-contained v5 SPA (318,593 bytes; embedded SVG/photo avatars)
├── assets/
│   ├── icon.ico                # Windows desktop shortcut & app icon
│   └── icon.png                # Cross-platform icon
├── electron/
│   ├── main.js                 # Electron 45.8.2 main process, 127.0.0.1 loopback server, IPC bridge
│   └── preload.js              # contextBridge exposing window.vaaniLensDesktop safely
├── scripts/
│   ├── create-shortcuts.js     # Generates Windows .lnk icons (no .bat, zero SmartScreen block)
│   ├── update.js               # GitHub `git pull --ff-only` updater + conditional npm install
│   └── vaani-cli.js            # Zero-dependency live companion CLI (`vaani>` prompt)
├── .gitignore                  # Excludes node_modules/, release/, dist/, logs
├── package.json                # v4.0.0 desktop scripts (`start`, `terminal`, `shortcut`, `update`)
├── package-lock.json
└── README.md
```

### 2.2 Process & Security Architecture

```mermaid
flowchart LR
  CLI["VaaniLens Terminal (vaani-cli.js)"] -->|"POST /api/command + x-vaani-token"| SRV["Electron Loopback Server (127.0.0.1:0)"]
  CLI -->|"POST /api/reload + x-vaani-token"| SRV
  SRV -->|"IPC: vaanilens:external-command"| REND["Renderer SPA (app/index.html)"]
  REND -->|"IPC: vaanilens:command-result"| SRV
  REND -->|"Local Video Blobs"| IDB["IndexedDB (vaanilens_media_v5)"]
  REND -->|"Config / History / Key"| LS["localStorage"]
  REND -->|"HTTPS (user key)"| GEM["Gemini API (Audio + TTS + ListModels)"]
  REND -->|"HTTPS (no key)"| FREE["LanguageTool • Free Dictionary • Datamuse"]
```

- **Ephemeral Auth Token:** On startup, `electron/main.js` generates a random 24-byte hex token and writes `~/.vaanilens/runtime.json` (`0o600`), deleting it on exit.
- **No Shell `eval` / No API Key Leak:** External terminal commands only produce structured, validated JSON patches; the Gemini API key is never logged or written to `runtime.json`.
- **Single-Instance Lock:** Double-clicking `VaaniLens Studio` focuses the existing window instead of spawning duplicates.

### 2.3 Version History (GitHub)

| Commit | Summary |
| :--- | :--- |
| `5e92366` | **v4.0.0** — Animated avatars, Gemini `ListModels` auto-discovery, in-app `Ctrl+K` Live Terminal, companion CLI, Desktop `.lnk` shortcuts, and GitHub self-updater |
| `ec54875` | Auto-download Electron 45 binary in `create-shortcuts.js` + fix `cmd.exe /k` path quoting with spaces |
| `452477c` | Fix solid black webcam overlay by making `canvas.ov` `background: transparent` with `pointer-events: none` |
| `34fe90b` | **v5 Precision Clinical Edition** — `2021` number-to-spoken detection, plosive cluster classification, `pressureMoments` red highlights, repetitions/multi-word fillers, IndexedDB video recording/download, Gemini Neural TTS + waveform lip-sync, full biometric mesh HUD, LanguageTool API, Camera On/Off toggles, strict clinical grading |

---

## 3. Complete Feature Matrix (Currently Built in v5)

| Module | What Exists Today |
| :--- | :--- |
| **Interviewer Avatars** | 3 personas (`Meera Nair`, `Arjun Mehta`, `Elena Brooks`) with both **Animated SVG** (blinking + waveform lip-sync + head nods) and **photorealistic base64 portraits** (`Photo ↔ Animated` toggle) |
| **Voice Output (TTS)** | Auto-discovers Gemini Neural TTS (`*-tts`) models (`Kore`, `Charon`, `Aoede`), decodes PCM → WAV (`pcmToWavBlob`), drives mouth shape via real-time `AnalyserNode` amplitude; falls back to ranked `Natural` / `Online (Natural)` browser voices |
| **Voice & Pressure Detection** | Acoustic RMS energy, burst/spike ratio, silence blocks (`>1.75s`), `numberToSpoken()` (`2021` → `"twenty twenty-one"` `/t/`), plosive clusters (`pr-`, `st-`, etc.), back-of-mouth velars (`/k/ /g/ /ŋ/`), immediate repetitions (`in in`, `and and`), multi-word fillers (`you know`, `i mean`), and Gemini-heard `pressureMoments` |
| **Grammar & Phrasing** | Free LanguageTool Public API (`api.languagetool.org/v2/check`) flagging repetitions, missing articles, and verb tense slips |
| **Video Recording** | Simultaneous compact **audio-only recorder** (for Gemini) + **video+audio `.webm` recorder** (saved in IndexedDB, `<video controls>` replay + `.webm` download in both Instant Feedback and Report) |
| **Face / Body Analyzer** | MediaPipe CPU mode (`disable-accelerated-video-decode`), full diagnostic HUD (`Full / Min / Off`): face oval, jawline tension glow, eyebrow furrow glow, eye contours + iris gaze crosshairs, outer/inner lips compression glow, nose-bridge head tilt (`±°`), shoulder posture line, 21-point hand skeleton + face-touch warning ring |
| **Clinical Event Telemetry** | Tracks `jawEvents`, `lipEvents`, `browEvents`, `gazeDrops (>1.5s)`, `closedBlocks` (mic energy high while mouth nearly shut), `tiltDeg`, `touches`, `blink/min`, and second-by-second **Biometric & Voice Timeline SVG** |
| **Psychology Scoring** | `3×2` balanced grid: Assertive Confidence, Composure & Regulation, Emotional Valence (VADER + AFINN), Ownership & Agency (`I` vs `we`, passive voice), Warmth & Rapport, Cognitive Ease |
| **Articulation Lab** | Velar / Plosive / Cluster / Openers / Resume / Custom word decks, Airflow Pressure Meter, 4-2-4 Breath Pacer, Free Dictionary IPA + audio + Datamuse softer swaps |
| **Live Quick-Change Terminal** | In-app (`>_ Terminal` / `Ctrl+K`) + Windows Desktop icon (`VaaniLens Terminal`); 25+ instant offline commands (`role`, `company`, `round`, `difficulty`, `lang hinglish`, `wpm`, `focus`, `add word`, `rule`, `save/load`, `status`, `update`) + Gemini natural-language Hinglish/English parser |
| **Camera Controls** | Persistent `Turn Off` pill on camera HUD + dedicated `Camera On / Camera Off` button in main control bar (no page reload required) |
| **Strict Clinical Mode** | Default ON — removes fake cheerleading/motivation and inflated score floor (`20–96` honest range factoring blocks, spikes, reps, fillers, heard pressure, closed-mouth blocks, pace error, and Gemini `voiceScore` / `contentScore`) |

---

## 4. Free APIs Integrated (Zero Unnecessary APIs)

| API | Key Needed? | Purpose |
| :--- | :---: | :--- |
| **Gemini `ListModels` + `generateContent`** | Free AI Studio key | Auto-discovers best active Flash model (no HTTP 404), listens to recorded audio, returns verbatim transcript, `pressureMoments`, strict clinical diagnosis, cross-question, and model answer |
| **Gemini Neural TTS (`*-tts`)** | Same key | Natural human-like Voice Mode (`Kore`, `Charon`, `Aoede`) synced to live audio waveform |
| **LanguageTool Public API** | No | Real grammar, missing article, verb tense, and repeated-word detection |
| **Free Dictionary API** | No | Real IPA phonetic transcription + native audio pronunciation |
| **Datamuse API** | No | Softer-onset synonym swaps for tricky trigger words |

> **Intentionally excluded:** Paid TTS/STT APIs (ElevenLabs, Deepgram paid tiers, OpenAI Realtime paid), redundant sentiment APIs (handled locally), and unused vision SaaS APIs (MediaPipe runs 100% locally and privately on CPU).

---

## 5. Key Engineering Fixes & Lessons Learned

1. **Windows SmartScreen blocking `.bat` files:** Replaced all `.bat` launchers with locally generated `.lnk` shortcuts (`scripts/create-shortcuts.js` using `WScript.Shell`), eliminating the Mark of the Web.
2. **PowerShell `npm.ps1` execution policy:** Standardized all Windows instructions to **`cmd`** and **`npm.cmd`**.
3. **Antigravity 20 MB download limit + zip fatigue:** Eliminated repeated zip downloads completely via GitHub (`swastikverse/vaanilens-studio`) + `scripts/update.js` (`git pull --ff-only` + `/api/reload` hot-reload).
4. **Electron 45 lazy binary download:** `npm install` no longer pre-fetches `dist/electron.exe`. Fixed `create-shortcuts.js` and `vaani-cli.js` to resolve via `require('electron')`, triggering automatic first-time binary download.
5. **Gemini `HTTP 404` on hardcoded model:** Replaced hardcoded `gemini-2.5-flash` with live `ListModels` discovery, ranking active Flash models and auto-falling back on `404`/`429`/`5xx` (stopping early on `401`/`403`).
6. **Black webcam behind live MediaPipe dots:** `canvas.ov` previously shared `background: #10191f` with `<video>`. Separated CSS so `video` sits at `z-index: 1` and `canvas.ov` sits at `z-index: 2` with `background: transparent; pointer-events: none`.
7. **Green/blank webcam during recording:** Added `disable-accelerated-video-decode` in `main.js`, switched MediaPipe to `CPU` delegate, kept `<video>` DOM persistent across state updates, and used separate audio-only capture for Gemini.
8. **Hidden numbers (`2021`) & cluster mislabeling (`prepared`, `start`):** Added `numberToSpoken()` converter and `PLOSIVE_CLUSTERS` map so spoken numbers and plosive clusters are accurately surfaced.
9. **Disappearing `Camera Off` button:** Kept `#cam-off` and `#cam-hud-mode` permanently in the DOM and toggled visibility via `updateCamHud()`, plus added `#btn-cam-toggle` in the main control bar.
10. **Honest hardware boundary (tongue visibility):** Standard RGB webcams cannot see the back of the tongue inside a closed mouth. Back-of-tongue velar blocks (`/k/ /g/ /ŋ/`) are inferred honestly from **audio pressure + lip/jaw/brow tension + phonetic mapping**, never fabricated as direct tongue imaging.

---

## 6. Root-Cause Diagnosis: Why v5 Voice Analysis Is Slow

Right now, when you finish answering a question, analysis waits because of **3 stacked bottlenecks**:

1. **Zero live subtitles inside Electron**
   - Electron does **not** ship Google's proprietary Web Speech API key, so `webkitSpeechRecognition` is disabled inside the desktop app.
   - Nothing is transcribed *while* you speak — **100% of transcription happens after you stop recording**.
2. **Large post-hoc upload + single monolithic JSON call**
   - Clicking **Finish Answer** uploads the entire recorded audio clip to Gemini and blocks until Gemini returns *transcript + pressureMoments + voiceScore + contentScore + diagnosis + advice + betterAnswer + nextQuestion* in one large response.
3. **Sequential extra round-trips**
   - `checkLanguageTool()` currently executes **after** Gemini completes instead of running in parallel.
   - `fetchGeminiTtsWav()` runs as **another** sequential network call before the avatar starts speaking.

---

## 7. v6 Blueprint — Real-Time Subtitles + Multimodal Voice/Face Fusion

> **Status:** Planned for tomorrow (not coded yet).

### 7.1 Target Pipeline (Low-Latency & Parallel)

```mermaid
sequenceDiagram
  participant User as Speaker (Mic + Cam)
  participant STT as Real-Time STT (Live Subtitles)
  participant Audio as Web Audio Telemetry (20ms frames)
  participant MP as MediaPipe Face/Body (100ms frames)
  participant Fusion as Local Fusion Engine (<1s)
  participant Cloud as Parallel: Gemini + LanguageTool
  participant TTS as Neural TTS (Overlapped)

  loop While Speaking
    User->>STT: Audio stream chunks
    STT-->>User: Live subtitles + word timestamps
    User->>Audio: RMS, spectral flux, pauses, spikes
    User->>MP: Lip press, mouth aperture, jaw, brow, gaze, tilt, hands
  end

  User->>Fusion: Click Finish Answer
  Fusion-->>User: Instant Verdict (<1s): Exact word + timestamp + mouth/lip/jaw proof
  par Background Parallel Calls
    Fusion->>Cloud: Targeted transcript + compact audio/spike timestamps
    Fusion->>Cloud: LanguageTool grammar/rep check
  end
  Cloud-->>User: Cross-question + strict clinical coaching
  Cloud->>TTS: Generate natural voice reply immediately
  TTS-->>User: Avatar speaks (waveform lip-sync)
```

### 7.2 Real-Time STT Options for Electron (Pick One Tomorrow)

| Option | Live Subtitles? | Offline / Private? | Latency | Trade-offs |
| :--- | :---: | :---: | :---: | :--- |
| **A. Local `whisper.cpp` / `@huggingface/transformers` (Whisper-tiny/base)** | Yes (chunked 1.5–2.5s) | 100% local & free | ~0.5–1.5s per chunk | One-time model download (~40–140 MB); uses laptop CPU |
| **B. Vosk / Sherpa-ONNX streaming model** | Yes (true word-by-word) | 100% local & free | ~150–300ms | Very fast & tiny (~40 MB), slightly weaker Hinglish accuracy than Whisper |
| **C. Gemini Live API (WebSocket audio streaming)** | Yes (true real-time) | Needs internet + API key | ~300–600ms | Best English/Hinglish + native voice-mode feel, zero local model download; depends on free-tier WebSocket quota |
| **D. Hybrid (Recommended)** | **Yes** | Fallback-safe | **Best** | **Live local streaming captions (Vosk/Whisper-tiny)** during speech + **fast targeted Gemini deep audit** on Finish |

### 7.3 True Multimodal Voice + Mouth / Lip / Jaw / Body Fusion Engine

Every frame captured during recording is stored in a **shared monotonic clock (`tMs = performance.now() - aStart`)**:

```json
{
  "audioFrames": [
    { "tMs": 8120, "energy": 64, "hfRatio": 0.41, "deltaE": 38, "silenceMs": 420 }
  ],
  "visionFrames": [
    {
      "tMs": 8100,
      "mouthAperture": 4,
      "lipPress": 78,
      "jawTension": 66,
      "browFurrow": 58,
      "eyeContact": 42,
      "headTiltDeg": 9.4,
      "handNearFace": false
    }
  ],
  "wordSegments": [
    { "word": "2021", "spoken": "twenty twenty-one", "startMs": 7980, "endMs": 8840 }
  ]
}
```

#### Deterministic Fusion Rules (Clinical Evidence — Not Guessing!)

| Detected Event | Audio Signal | Matched Vision Signal (±350ms window) | Clinical Diagnosis Output |
| :--- | :--- | :--- | :--- |
| **Confirmed Lip/Plosive Block** (`/p/ /b/ /t/ /d/`) | Pre-word silence `≥ 280ms` OR sudden `deltaE ≥ 26` burst | `mouthAperture ≤ 9` AND `lipPress ≥ 50` | *"0:08 on **`2021`** (`twenty twenty-one`): lips pressed 420ms with pressure spike — true `/t/` block"* |
| **Confirmed Velar / Jaw Struggle** (`/k/ /g/ /ŋ/`) | Hesitation gap `≥ 300ms` or prolongation before velar word | `jawTension ≥ 52` OR `browFurrow ≥ 48` | *"0:14 on **`completed`**: jaw tension jumped to 68% + brow furrow before `/k/` onset"* |
| **Struggle Avoidance Marker** | Any block / repetition / spike | `eyeContact` drops `≥ 20` pts OR `headTiltDeg` jumps `≥ 7°` OR `handNearFace = true` | *"Gaze dropped away during hesitation on **`prepared`**"* |
| **Closed-Mouth Push** | `energy ≥ 25` while speech isn't advancing | `mouthAperture ≤ 7` AND `lipPress ≥ 45` | *"Vocal energy pushed against closed lips — exhale lightly before releasing"* |
| **Acoustic Repetition** | Identical adjacent tokens (`in in`, `and and`) | Optional jaw/lip reset | *"Immediate repetition flagged with exact timestamp"* |
| **Hidden Number Pressure** | Digit token mapped via `numberToSpoken()` | Matched to spike/tension in same time window | *"Spoken number pressure confirmed acoustically & visually"* |

### 7.4 Clickable Video Timestamp Jump UX
- Every **fused pressure moment** badge in Instant Feedback & Report displays its exact timestamp (e.g., `0:08 • 2021 • /t/ block`).
- Clicking any flagged word or badge runs:
  ```js
  videoEl.currentTime = Math.max(0, (moment.startMs - 500) / 1000);
  videoEl.play();
  ```
  so the user **immediately sees their own face, lips, jaw, and hears the exact sound** half a second before the block!

### 7.5 Report Additions for v6
- **Multimodal Evidence Table:** `Time | Word | Sound | Audio Proof | Lip/Jaw/Eye Proof | Mechanical Fix | Jump`
- **Event Markers on Biometric Timeline SVG:** vertical red dots showing exact words along the Voice Energy / Lip Press / Jaw Tension / Eye Contact graph.
- **Latency Badge:** shows `Local Fusion: 0.2s | Gemini Deep Audit: 2.8s` so speed improvements are measurable.

---

## 8. Windows Setup, Update & Terminal Reference

### One-Time Setup (`cmd`)
```cmd
cd /d %USERPROFILE% && git clone https://github.com/swastikverse/vaanilens-studio.git VaaniLens && cd VaaniLens && npm.cmd install && npm.cmd run shortcut
```
*(If `git` is missing, install once via `winget install --id Git.Git -e --source winget`, reopen `cmd`, and run the command above.)*

### Updating Anytime (Zero Zip Downloads)
Pick any one:
- In **`VaaniLens Terminal`** or **`Ctrl + K`**: type **`update`**
- In app menu: **File → Check & Install Updates (GitHub)**
- In `cmd`: `cd /d %USERPROFILE%\VaaniLens && npm.cmd run update`

### Live Terminal Commands (`vaani>`)
```text
role Data Analyst at TCS          # Sets role & company
round technical | behavioral | viva | system-design | case-study | screening
difficulty supportive | balanced | challenging   (aliases: easy/medium/hard/strict)
avatar meera | arjun | elena
animated | photo
lang english | hinglish | hindi
wpm 115                           # Target calm pace (95–165)
focus k,g,p                       # Custom stammer focus sounds
add word potassium, architecture  # Adds words to Articulation Lab
rule <custom instruction>         # Custom interviewer coaching rule
question <opening question>       # Overrides Q1
dark | light | voice on/off | pose on/off | cues on/off
save <preset> | load <preset> | presets
status | help | reset | shortcuts | update | exit
```
*(With a Gemini API key saved, free-form Hinglish/English sentences also update requirements live.)*

---

## 9. Tomorrow's v6 Implementation Checklist

- [ ] Choose real-time STT path (**Option A/B Local Whisper/Vosk**, **Option C Gemini Live WebSocket**, or **Option D Hybrid**).
- [ ] Add live streaming subtitles box updating *during* recording inside Electron.
- [ ] Capture synchronized `tMs` clock across `audioFrames`, `visionFrames`, and `wordSegments`.
- [ ] Build `fuseSpeechAndVision()` deterministic engine + clinical evidence table.
- [ ] Parallelize `checkLanguageTool()` with Gemini (remove sequential wait).
- [ ] Overlap Gemini deep audit / TTS so you see instant local verdict in `< 1s`.
- [ ] Add clickable timestamp jump (`videoEl.currentTime`) on every flagged pressure word in both Instant Feedback and Report.
- [ ] Add event marker dots onto the Biometric Timeline SVG.
- [ ] Run syntax checks + Node fusion unit tests, commit, and push to `swastikverse/vaanilens-studio` so the user gets v6 via a single **`update`** command.
