import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';
import { contextBridge, ipcRenderer } from 'electron';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('neodbNimiHost', {
  connect: (payload: { serverUrl: string; accessToken: string }) =>
    ipcRenderer.invoke('neodb:connect', payload),
  disconnect: () => ipcRenderer.invoke('neodb:disconnect'),
  getConnection: () => ipcRenderer.invoke('neodb:get-connection'),
  getReconnectHint: () => ipcRenderer.invoke('neodb:get-reconnect-hint'),
  testConnection: (payload: { serverUrl: string; accessToken: string }) =>
    ipcRenderer.invoke('neodb:test-connection', payload),
});
