# VaaniLens Studio — Full Changelog & Audit (`v8.0.0` → `v8.4.1`)

**Repository:** [swastikverse/vaanilens-studio](https://github.com/swastikverse/vaanilens-studio) (`main` branch)  
**Latest Release:** `v8.4.1`  
**Platform:** Windows Desktop App (Electron) + Standalone HTML (`app/index.html`)

---

## 1. Root Causes Found & Fixed (`v8.4.0` & `v8.4.1`)

### A. `Web Search (Gemini): err (no-key)` (Critical Bug — FIXED in `v8.4.1`)
- **Root Cause:** `electron/job-search.js` called `geminiLive.vault?.hasKey?.()`, which **did not exist** on `createCredentialVault()` in `electron/gemini-vault.js`. Even with a valid saved Gemini API key (`● Gemini Live Ready`), Google Search Grounding was **skipped 100% of the time** with `err (no-key)`.
- **Fix:**
  - Added `hasKey: () => load().length >= 10` to `electron/gemini-vault.js`.
  - Updated `searchJobsWithGemini()` in `electron/job-search.js` to read `geminiLive?.vault?.getKey?.()` directly.
  - Added multi-model fallback (`cachedGenModels[0]` → `gemini-2.5-flash` → `gemini-2.0-flash`), bumped timeout `12.5s → 20s`, stripped markdown fences, added grounding-chunk fallback, and surfaced exact error tooltips in the UI.

### B. Only Razorpay Showing Up in Find Jobs (FIXED in `v8.4.1`)
- **Root Cause:** `electron/main.js` passed stale renderer `opts.atsBoards` (cached in `localStorage`) directly into `searchJobs()` without merging `DEFAULT_ATS_BOARDS`. Additionally, a single company with many listings could crowd out top cards when not interleaved.
- **Fix:**
  - Exported `mergeDefaultBoards()` from `electron/resume-store.js`.
  - `electron/main.js` now **always** merges `DEFAULT_ATS_BOARDS` (including all new India & Finance boards) with user custom boards and preserves disabled toggles.
  - Removed stale `atsBoards` override from `runLiveJobSearch()` in `build_v3.py`.
  - Added **company-diversity interleaving** (max 3 per company in the first wave) so **Paytm, Stripe, Meesho, Groww, Razorpay, CRED, Coinbase, Carta, Databricks, Gemini Web** appear up front.
  - Added a **`↺ Reset Filters`** button in Find Jobs so hidden filters (`companyFilter`, `verifiedOnly`, etc.) can never silently hide jobs.

### C. Live Voice Assistant Speech Recognition Not Working Well (FIXED in `v8.4.1`)
- **Root Causes:**
  1. **Hold-mode mic freeze deadlock:** Saying `"wait"`, `"ruko"`, or `"one second"` triggered `vaTriggerInterrupt('wait_phrase', true)`, turning on `vaHoldMode = true` — which **stopped sending all mic audio to Gemini** (`if (state.vaHoldMode) return;`). Candidates then couldn't be heard or resume by voice.
  2. **Quiet Windows laptop mics (`1–4%` RMS):** Raw quiet PCM16 audio caused Gemini Live to drop syllables and miss words.
  3. **Transcript chunk joining & Indian English / Hinglish context:** Missing prompt guidance for Indian accents, Hinglish code-switching, and finance terms (`DCF`, `EBITDA`, `WACC`, `Valuation`, `Equity Research`).
- **Fixes:**
  - Changed `"wait"`/`"ruko"` voice trigger to `enterHold = false`: stops AI speech immediately while **keeping the mic live & listening**. (Manual `⏸ Hold` button still pauses outbound audio when clicked.)
  - Added **adaptive soft-voice gain boost** (up to `3.2x` when RMS is between `0.002` and `0.08`, with `Math.tanh` soft limiter above `0.92`) inside `vaFloatToPcm16Base64()` so quiet laptop mics arrive crisp without clipping loud speech.
  - Added `joinTranscriptChunk()` to cleanly merge Gemini Live chunks without breaking sub-words or creating double spaces.
  - Enhanced `buildVoiceCoachSystemPrompt()` in `electron/gemini-live.js` for Indian English accents, Hinglish code-switching, finance terminology, and patient mid-thought pauses.

### D. `Start Answering` Disabled / Stuck (FIXED in `v8.4.0`)
- **Root Cause:** Stopping Live Voice did not reset `state.analyzing`, `state.loadingQ`, `audioStarting`, `convState`, or `sttModeLabel`; `finishAnswer()` and `New Question` lacked `try/finally`.
- **Fix:** Clean flag resets on `stopLiveInterviewSession()`, `try/finally` around `finishAnswer()` and `btn-skip`, hiding `#btn-rec` during Live Voice, auto-generating a starter question if missing, and showing explicit labels (`Analyzing Answer…` / `Loading Question…` / `All Questions Done` / `Start Answering`).

### E. Intermittent Camera Failure on Windows Electron (FIXED in `v8.4.0`)
- **Root Cause:** `openCameraFallback()` requested `audio + video` even though `enableLiveCamera()` immediately stopped & discarded audio tracks — causing `NotReadableError` / `AbortError` when the mic was busy.
- **Fix:** Added `videoOnly = true` mode (`audio: false`), `320ms` retry on `NotReadableError`/`AbortError`, live-track reuse, and `vTrack.onended` disconnect alert.

### F. Light Frosted Glass Contrast & Topbar Clipping (FIXED in `v8.4.0`)
- **Root Cause:** `:root[data-theme="light"] .sb-item:hover` out-specified `.sb-item.active`, producing white text on near-white fill; topbar lacked shrink/tight spacing so `VL` clipped near 1280px.
- **Fix:** High-specificity gradient + crisp white text for `.sb-item.active` in both dark & light themes; tightened topbar spacing with `flex-shrink: 0` on right-side actions and `VL` badge.

---

## 2. Why Naukri / JobHai / LinkedIn / Indeed Don't Return Direct Unauthenticated Results

VaaniLens **never** bypasses login walls, CAPTCHAs, or anti-bot protections, and **never** injects fake/mock job listings.

| Source | Status | Auth Required | How It Works |
| :--- | :--- | :--- | :--- |
| **Greenhouse Official ATS** (`Groww India`, `Razorpay India`, `Coinbase`, `Carta`, `Robinhood`, `Brex`, `Stripe`, `Databricks`, `GitLab`) | **LIVE FREE** | None | Public official JSON API (`verified_open`) |
| **Lever Official ATS** (`Paytm India`, `Meesho India`, `CRED India`) | **LIVE FREE** | None | Public official JSON API (`verified_open`) |
| **Remotive / Arbeitnow / Jobicy / RemoteOK / Himalayas** | **LIVE FREE** | None | Public remote job feeds (mostly tech/global) |
| **Gemini Google Search Grounding** | **LIVE (Fixed in `v8.4.1`)** | Existing Gemini key | Searches India career pages, Big 4, Naukri, LinkedIn, Indeed, JobHai, Foundit via Google Search grounding |
| **RapidAPI JSearch** | **OPTIONAL FREE TIER** | RapidAPI key (200 req/mo free) | Authorized aggregator covering **LinkedIn, Indeed, Glassdoor & Google Jobs India** |
| **Jooble India API** | **OPTIONAL FREE TIER** | Free key from `jooble.org/api/about` | Strong coverage for India Finance, Valuation, Equity Research & non-tech roles |
| **Adzuna India API** | **OPTIONAL FREE TIER** | Free `app_id` & `app_key` from `developer.adzuna.com` | Official India jobs API |
| **Naukri / JobHai / LinkedIn / Indeed / Foundit / Glassdoor (Direct)** | **LINK ONLY** | Restricted / Anti-bot | Opens filtered search in your browser + supports **Fetch & Verify URL** / **Paste JD Manually** |

> All optional API keys are saved **encrypted locally** via OS keychain (`~/.vaanilens/`) and never stored in frontend JS, GitHub, or logs.

---

## 3. Finance, Valuation & Equity Research Expansion

- **New Verified Official Boards Auto-Merged:** `Groww (India • Finance)`, `Paytm (India • FinTech)`, `Coinbase (Finance • India)`, `Carta (Equity & Valuation)`, `Robinhood (Finance)`, `Brex (FinTech • Finance)`.
- **Expanded `SKILL_TAXONOMY`:** `Financial Modeling`, `Valuation / DCF / Comps`, `Equity Research`, `Corporate Finance / M&A`, `Bloomberg / Capital IQ`, `Accounting / GAAP / IFRS / Tally`, `CFA / FRM / CA`.
- **Precision Filtering:** Domain synonyms now match **title/department tags only** (so `"equity compensation"` boilerplate in software engineer JDs does not inflate finance counts).

---

## 4. Verification Summary (`v8.4.1`)

- **Syntax (`node --check`):** Passed on `electron/main.js`, `electron/preload.js`, `electron/gemini-live.js`, `electron/gemini-vault.js`, `electron/job-search.js`, `electron/docx-builder.js`, `electron/resume-store.js`, and extracted inline frontend JS.
- **Unit & Regression Tests:**
  - `test_v71.js`: **7/7 passed** (SSE streaming, early TTS, Smart VAD, barge-in, no leaked keys).
  - `test_v7.js`: **13/13 passed** (vault encryption, Live WebSocket protocol, PCM16 math, coaching rules).
  - `v8.4.0` checks: **6/6 passed** (`videoOnly` camera retry, `syncCallButtons` states, `JobHai` link, light-mode active CSS).
  - `v8.4.1` checks: **5/5 passed** (`vault.hasKey()`, `mergeDefaultBoards()` expanding stale Razorpay-only list to 13 boards, soft-voice adaptive gain boost without clipping, wait-phrase non-freeze, live multi-company interleaving).
- **Live Job Search Test (`Valuation Analyst`, `India`, no optional keys):**
  - Scanned **1,580+ real jobs** → **271 genuine Finance/Analyst matches** (**64 in India**).
  - Top 10 spanned **Paytm, Stripe, Meesho, Databricks** (e.g. *Credit Risk Analyst @ Paytm Noida*, *Treasury & Capital Markets @ Paytm Money Mumbai*, *Data Analyst- Finance @ Paytm Bengaluru*, *Accounting Analyst @ Stripe Bengaluru*, *AM/ Manager - Risk & Decision Science @ Meesho Bengaluru*).
- **Not tested in this sandbox:** Live Gemini Google Search Grounding HTTP response, JSearch API, and Jooble API (require user's local encrypted API keys on Windows). Also cannot test physical Windows webcam/mic hardware here.

---

## 5. Previous Recent Releases (Summary)

- **`v8.3.0`** (`f846fb9`): Electron `t=0` Gemini Fast Stream, lowered soft-voice thresholds (`sttChunkPeak >= 0.006`, VAD `startThreshold: 5`), `START_SENSITIVITY_HIGH`, always-parallel reply streaming, and `WAIT_PHRASE_RE` guard.
- **`v8.2.0`** (`35f6641`): Matte Frosted Glass UI (`blur(34px)`, SVG micro-grain overlay, calm icy dark/light palettes).
- **`v8.1.0`** (`eb6124d`): Liquid Glass curved dock, pill topbar, mobile dock, and aurora ambient backdrop.
- **`v8.0.0`** (`5ac5080`): Full India Career Intelligence Platform (zero-dependency OOXML `.docx` exporter, atomic `career-db.json`, 5-tab Career Studio, 14-category interview prep plan, dynamic skill roadmap, non-facial Job Readiness score).

---

## 6. How to Update & Restart on Windows (`cmd`)

Because `electron/` backend files changed, **close and reopen the app** after pulling:

```cmd
cd /d C:\Users\swast\VaaniLens && git pull origin main && npm.cmd start
```

After reopening:
1. Open **Jobs & Resume → Find Jobs**, click **`↺ Reset Filters`**, and search **`Valuation Analyst`** or **`Equity Research`**.
2. Notice **`Web Search (Gemini)`** chip now runs using your saved Gemini key (instead of `err (no-key)`), and multiple companies appear right at the top.
3. For direct **LinkedIn / Indeed / Glassdoor / Naukri** results inside Find Jobs, open **`⚙ Sources & Official ATS Boards`** and save a free **RapidAPI JSearch** or **Jooble India** key.
4. For Live Voice Interview, speak normally — soft laptop mics are now boosted safely, and saying `"wait"`/`"ruko"` stops AI audio without freezing your mic.
