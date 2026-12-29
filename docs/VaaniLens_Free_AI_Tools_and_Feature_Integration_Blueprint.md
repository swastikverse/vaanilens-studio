# VaaniLens Studio — Free AI Tools, APIs & Feature Integration Brief

## Product context
VaaniLens Studio is a Windows/Electron desktop app for people who stammer or have communication difficulties, with student interview and real-world speaking practice as major use cases. The goal is supportive speech-pattern awareness, practice and progress tracking—not diagnosis, guaranteed treatment or replacement of a speech-language pathologist.

## Principles
- Audit the current repository and v5 architecture before changing anything.
- Preserve Electron security: contextIsolation, secure preload/contextBridge, no renderer Node integration, narrow IPC.
- Prefer free, open-source, local/offline processing. Do not add paid services without approval.
- Recordings and reports local by default; explicit consent before cloud upload.
- Make detections user-correctable. Explain uncertainty; avoid diagnostic/severity claims and false precision.
- Check licenses for toolkit AND model weights before redistribution.
- Use one primary engine per capability; avoid redundant dependencies.
- Implement incrementally, test each phase, and provide a change log.

## Recommended free/open-source tools

### Sherpa-ONNX — primary local ASR candidate
Offline and streaming speech recognition, TTS, VAD integration, diarization and other speech functions; supports Windows, Node.js and many languages/platforms. Toolkit license Apache-2.0; verify each model's license and language coverage.
- Repo: https://github.com/k2-fsa/sherpa-onnx
- Docs: https://k2-fsa.github.io/sherpa/onnx/

### Whisper.cpp — recorded-audio transcription / fallback
Local multilingual transcription; useful for post-session analysis and comparison against streaming ASR. Project license MIT; check model weights and distribution terms.
- Repo: https://github.com/ggml-org/whisper.cpp

### Vosk — lightweight alternate ASR
Offline and streaming recognition; potentially useful on lower-spec PCs. Don't run as a second permanent recognizer unless benchmarking shows a clear advantage. Toolkit Apache-2.0; check selected model license.
- Site: https://alphacephei.com/vosk/
- Repo: https://github.com/alphacep/vosk-api

### Silero VAD — speech/silence segmentation
Helps locate speech activity, silence and pause boundaries. VAD is not a stuttering detector and cannot reliably identify blocks by itself. License MIT.
- Repo: https://github.com/snakers4/silero-vad

### Praat — optional acoustic analysis
Pitch/F0, intensity, spectrogram and acoustic measurements. Optional advanced module, not a mandatory dependency.
- Site: https://praat.org/

### ONNX Runtime
Runtime for supported ONNX models locally; useful for model deployment. Confirm runtime compatibility, packaging footprint and model licenses.
- Repo: https://github.com/microsoft/onnxruntime

### Ollama — optional local coaching LLM
Runs supported models locally and exposes a local API. Can summarize sessions, generate practice prompts or coach from verified metrics. Do not let an LLM invent measured speech events. Model licenses vary.
- Site: https://ollama.com/
- API docs: https://github.com/ollama/ollama/blob/main/docs/api.md

## Free / freemium API options

### Gemini API
Optional cloud coaching, interview role-play, report summaries and question generation. Check current Google AI Studio/Gemini API free-tier quotas, region eligibility, model availability and data handling; terms/quotas can change. Never send audio or transcripts without clear opt-in. Keep local-only mode.
- Docs: https://ai.google.dev/gemini-api/docs

### LanguageTool
Grammar, spelling and style checks on transcripts or prepared interview answers—not fluency or stuttering detection. Public API has free limits; current docs list 20 requests/minute, 75,000 characters/minute and 20,000 characters/request, with daily limits depending on plan. Self-hosting may provide local control.
- API: https://languagetool.org/http-api/

### Free Dictionary API
Definitions and pronunciation/audio where available; useful for word practice. Check terms, uptime and usage policy.
- API: https://dictionaryapi.dev/

### Datamuse
Word suggestions by meaning, spelling and sound; useful for vocabulary and sentence building. Current documentation says free access up to 100,000 requests/day until Feb. 1, 2027; API key/limits change from that date. Query logs are temporarily retained and discarded daily per its privacy documentation.
- API: https://www.datamuse.com/api/

### Hugging Face
Explore open speech models, datasets and demos. Hosted inference may have quotas/costs, so don't rely on it for a no-budget production app. Prefer downloadable local models with compatible licenses.
- Site: https://huggingface.co/

## Existing capabilities to retain/audit
- Web Audio API: mic capture, waveform, audio energy and buffering.
- MediaRecorder: session recording.
- IndexedDB: local session and recording storage.
- MediaPipe Face Landmarker/Face Mesh and Pose/Holistic: optional camera-based face direction, landmarks and posture cues. Do not present these as objective eye-contact, confidence, employability or personality scores; make them opt-in and explain limitations.
- Electron secure preload/IPC.
- Audit existing Gemini, LanguageTool, Free Dictionary, Datamuse and MediaPipe integrations before adding duplicates.

## Feature modules

### Speech event annotation
- Timestamped ASR transcript, confidence if available, audio playback linked to text.
- Candidate labels: sound/syllable/word repetition, prolongation, possible block, filler/interjection, long pause, ordinary hesitation.
- Allow users to add/remove/relabel events and store corrections.
- Label automated results as “possible events” and show uncertainty.
- A silent pause alone does not prove a block; clinical/perceptual context may be needed.

### Fluency and speaking analytics
- Speech activity and pause duration from VAD.
- Speaking rate and estimated syllables/words per minute, with language-aware caveats.
- Repetitions and fillers from transcript patterns, with audio review.
- Compare sessions across reading, conversation, presentation and mock interview.
- Track trends; don't make lower stuttering frequency the sole definition of success.

### Supportive practice
- Optional educational exercises: easy onset, light contact, pausing, paced speech, gentle airflow, reading aloud and voluntary-stuttering practice.
- Interview answers, phone calls, presentations and conversation role-play.
- Avoid prescriptive clinical treatment plans; suggest an SLP for clinical advice.
- Focus on participation and user-defined goals, not “perfect fluency.”

### Progress and reports
- User goals, practice time, situation tags and perceived effort/anxiety ratings.
- Annotated timeline, optional CSV/PDF export.
- Distinguish measured metrics, automated estimates, user annotations and AI-generated suggestions.

### Interview Lab
- Configurable AI interviewer for HR, behavioral, finance and placement questions.
- Give users time to answer; don't interrupt or penalize stuttering.
- Feedback on answer structure, relevance, clarity, pacing and user-selected goals.
- Separate answer-content feedback from speech-fluency feedback.

## Suggested architecture
1. Microphone → Web Audio/MediaRecorder.
2. VAD → speech/silence segments.
3. Local streaming ASR (Sherpa-ONNX candidate) → transcript/timestamps.
4. Whisper.cpp fallback/comparison for post-session analysis if justified.
5. Event detector → candidate repetition/filler/long-pause/prolongation annotations + manual correction UI.
6. Metrics engine → deterministic calculations with unit tests.
7. Local storage → sessions, corrections, metrics and preferences.
8. Optional local Ollama or consent-based Gemini → coaching, role-play and summaries.
9. Reports → waveform/transcript, confidence, user corrections and progress history.

## Phased build plan
### Phase 0 — Repository audit
Inspect v5 code, package.json, APIs, Electron security, storage and UI. Report existing functionality, gaps, duplication, risks and integration points. Don't rewrite before auditing.

### Phase 1 — Offline audio foundation
Reliable recorder, waveform, session save/load and Silero VAD or equivalent local VAD. Test clean speech, pauses, noise and different microphones.

### Phase 2 — ASR benchmark
Benchmark Sherpa-ONNX, Whisper.cpp and optionally Vosk on the same English/Hindi/Hinglish clips. Compare accuracy, latency, RAM/CPU, model size and packaging. Select one primary live engine and a fallback only if justified.

### Phase 3 — Transcript and event annotation
Timestamped transcript, linked playback, candidate event detection, user correction and export. Track false positives/negatives during testing.

### Phase 4 — Practice and progress
Guided practice, mock interviews, user goals, session history and accessible reports. Add camera cues only after consent and validation.

### Phase 5 — AI coaching
Local Ollama where feasible; optional Gemini with explicit consent and quota checks. AI receives verified metrics and selected transcript context, not raw audio by default. Label AI-generated feedback; no diagnosis.

## Testing requirements
- English, Hindi and code-switching Hinglish samples.
- Reading, spontaneous conversation, interview answers and phone-style speech.
- Different microphones, noise, speaking rates and stuttering patterns.
- Evaluate repetitions, prolongations, blocks, fillers and pauses separately; ASR word error rate alone is not a stuttering detection metric.
- Human-reviewed test set, event-level precision/recall, correction rates and latency.
- Low-spec Windows laptop performance.
- No-internet mode, permissions, delete/export and crash recovery.

## Privacy and ethical language
- Local processing by default; explicit consent for cloud APIs.
- Visible mic/camera status and recording controls.
- Easy deletion and export.
- Avoid “diagnosis,” “severity score,” “cure,” “clinical-grade,” “confidence from face” or “employability score” claims unless independently validated and legally appropriate.
- Camera cues are optional; gaze/head pose is not a reliable measure of confidence or engagement.
- Encourage qualified speech-language pathologist assessment when clinical advice is needed.

## Antigravity instruction
First audit the current VaaniLens Studio repository and v5 implementation. Then propose a minimal, license-safe integration plan with exact files, dependencies, IPC contracts, model sizes, packaging impact and tests. Do not add paid services, duplicate ASR engines or unverified clinical claims. Implement one phase at a time, preserve existing functionality, and provide a concise change log plus reproducible test steps.
