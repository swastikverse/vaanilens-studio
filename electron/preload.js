const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vaaniLensDesktop', {
  isDesktop: true,
  platform: process.platform,
  appVersion: '4.0.0',
  getMediaStatus: () => ipcRenderer.invoke('vaanilens:media-status'),
  openCameraSettings: () => ipcRenderer.invoke('vaanilens:open-privacy', 'camera'),
  openMicSettings: () => ipcRenderer.invoke('vaanilens:open-privacy', 'mic'),
  createShortcuts: () => ipcRenderer.invoke('vaanilens:create-shortcuts'),
  openSystemTerminal: () => ipcRenderer.invoke('vaanilens:open-terminal'),
  updateApp: () => ipcRenderer.invoke('vaanilens:update-app'),
  checkLocalTools: () => ipcRenderer.invoke('vaanilens:check-local-tools'),
  openModelsFolder: () => ipcRenderer.invoke('vaanilens:open-models-folder'),
  installLocalTool: (toolId) => ipcRenderer.invoke('vaanilens:install-local-tool', toolId),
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
