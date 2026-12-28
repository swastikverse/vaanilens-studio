# VaaniLens Studio — AI Avatar Interview, Speech & Psychology Coach

Real-time interview practice desktop app designed especially for speakers working on high-pressure plosives (`/p/`, `/b/`, `/t/`, `/d/`) and back-of-mouth velar sounds (`/k/`, `/g/`, `/ŋ/`).

## Features
- **Animated Lip-Sync & Blinking AI Avatars** (`Meera`, `Arjun`, `Elena`) with `Photo ↔ Animated` toggle.
- **Gemini API Auto-Discovery (`ListModels`)**: Zero hardcoded model HTTP 404s; listens directly to recorded microphone audio (`MediaRecorder`), transcribes verbatim (English/Hinglish), gives realistic cross-questioning, psychology coaching, and improved model answers.
- **MediaPipe Face, Eye Contact, Jaw, Lip, Posture & Hand Tracking** (CPU delegate + `disable-accelerated-video-decode` to avoid green/blank webcam frames on Windows).
- **Articulation Lab** with free Dictionary API (IPA + audio) and Datamuse softer-onset word swaps.
- **Psychology Profile** (`3×2` balanced grid: Assertive Confidence, Composure & Regulation, Emotional Valence, Ownership & Agency, Warmth & Rapport, Cognitive Ease).
- **Double-Click Desktop Icons & Live Quick-Change Terminal** (`Ctrl+K` inside the app or `VaaniLens Terminal` on Desktop).
- **1-Command GitHub Auto-Update** — zero zip downloads ever again!

## One-Time Setup on Windows (`cmd`)
```cmd
cd /d %USERPROFILE% && git clone https://github.com/swastikverse/vaanilens-studio.git VaaniLens && cd VaaniLens && npm.cmd install && npm.cmd run shortcut
```
This creates **2 double-click icons on your Desktop**:
- **VaaniLens Studio** → opens the app directly (no SmartScreen block, no black terminal window).
- **VaaniLens Terminal** → type plain-English/Hinglish requirement changes live, or type `update` to pull the latest version from GitHub.

## Updating Later (No more zip downloads!)
Pick any one:
1. Inside **VaaniLens Terminal** or **`Ctrl+K`**, type **`update`**.
2. In the app menu bar: **File → Check & Install Updates (GitHub)**.
3. Or in `cmd`: `cd /d %USERPROFILE%\VaaniLens && npm.cmd run update`

## Live Terminal Examples
```text
role Data Analyst at TCS
round behavioral
difficulty hard
lang hinglish
wpm 115
focus k,g,p
add word potassium, architecture
rule Ask 2 easy questions first, then SQL
save tcs
load tcs
status
update
help
```
