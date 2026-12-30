const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vaaniLensDesktop', {
  isDesktop: true,
  platform: process.platform,
  appVersion: '8.5.0',
  getMediaStatus: () => ipcRenderer.invoke('vaanilens:media-status'),
  openCameraSettings: () => ipcRenderer.invoke('vaanilens:open-privacy', 'camera'),
  openMicSettings: () => ipcRenderer.invoke('vaanilens:open-privacy', 'mic'),
  createShortcuts: () => ipcRenderer.invoke('vaanilens:create-shortcuts'),
  openSystemTerminal: () => ipcRenderer.invoke('vaanilens:open-terminal'),
  updateApp: () => ipcRenderer.invoke('vaanilens:update-app'),
  checkLocalTools: () => ipcRenderer.invoke('vaanilens:check-local-tools'),
  openModelsFolder: () => ipcRenderer.invoke('vaanilens:open-models-folder'),
  installLocalTool: (toolId) => ipcRenderer.invoke('vaanilens:install-local-tool', toolId),

  // Secure main-process Gemini credential vault (raw key NEVER returned to renderer)
  getGeminiKeyStatus: () => ipcRenderer.invoke('vaanilens:key-status'),
  saveGeminiKey: (key) => ipcRenderer.invoke('vaanilens:key-save', key),
  clearGeminiKey: () => ipcRenderer.invoke('vaanilens:key-clear'),

  // Secure main-process Gemini REST proxy (discover, chat/JSON analysis, SSE streaming, neural TTS)
  geminiDiscover: () => ipcRenderer.invoke('vaanilens:gemini-discover'),
  geminiGenerate: (payload) => ipcRenderer.invoke('vaanilens:gemini-generate', payload),
  geminiStream: (payload) => ipcRenderer.invoke('vaanilens:gemini-stream', payload),
  geminiStreamCancel: (reqId) => ipcRenderer.invoke('vaanilens:gemini-stream-cancel', reqId),

  // Secure main-process Gemini Live API (BidiGenerateContent WebSocket)
  liveStart: (opts) => ipcRenderer.invoke('vaanilens:live-start', opts),
  liveSendAudio: (base64Pcm16) => ipcRenderer.send('vaanilens:live-audio', base64Pcm16),
  liveSendAudioEnd: () => ipcRenderer.send('vaanilens:live-audio-end'),
  liveActivity: (phase) => ipcRenderer.invoke('vaanilens:live-activity', phase),
  liveInterrupt: (enterHold) => ipcRenderer.invoke('vaanilens:live-interrupt', !!enterHold),
  liveResume: () => ipcRenderer.invoke('vaanilens:live-resume'),
  liveSendText: (text) => ipcRenderer.invoke('vaanilens:live-text', text),
  liveStop: () => ipcRenderer.invoke('vaanilens:live-stop'),
  liveFeedback: (payload) => ipcRenderer.invoke('vaanilens:live-feedback', payload),
  onLiveEvent: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('vaanilens:live-event', listener);
    return () => ipcRenderer.removeListener('vaanilens:live-event', listener);
  },

  // Job Search, Auto-JD Fetch, Vacancy Verification, ATS Boards, Career DB & PDF/DOCX Resume Export
  jobsSearch: (opts) => ipcRenderer.invoke('vaanilens:jobs-search', opts),
  jobsFetchJd: (url) => ipcRenderer.invoke('vaanilens:jobs-fetch-jd', url),
  jobsVerify: (url, isOfficialAts) => ipcRenderer.invoke('vaanilens:jobs-verify', { url, isOfficialAts }),
  jobsTestAtsBoard: (board) => ipcRenderer.invoke('vaanilens:jobs-test-ats', board),
  jobsSources: () => ipcRenderer.invoke('vaanilens:jobs-sources'),
  adzunaSaveKeys: (keys) => ipcRenderer.invoke('vaanilens:adzuna-save', keys),
  jobKeysSave: (patch) => ipcRenderer.invoke('vaanilens:job-keys-save', patch),
  careerDbLoad: () => ipcRenderer.invoke('vaanilens:career-db-load'),
  careerDbSave: (patch) => ipcRenderer.invoke('vaanilens:career-db-save', patch),
  exportResumePdf: (payload) => ipcRenderer.invoke('vaanilens:export-resume-pdf', payload),
  exportResumeDocx: (payload) => ipcRenderer.invoke('vaanilens:export-resume-docx', payload),
  openExternalUrl: (url) => ipcRenderer.invoke('vaanilens:open-external', url),

  sendCommandResult: (payload) => ipcRenderer.send('vaanilens:command-result', payload),
  onExternalCommand: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('vaanilens:external-command', listener);
    return () => ipcRenderer.removeListener('vaanilens:external-command', listener);
  },
  onOpenTerminal: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = () => cb();
    ipcRenderer.on('vaanilens:open-in-app-terminal', listener);
    return () => ipcRenderer.removeListener('vaanilens:open-in-app-terminal', listener);
  },
});
