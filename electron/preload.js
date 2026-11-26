// Runs in an isolated context. It exposes ONE tiny, whitelisted bridge to the React app.
// (A sandboxed preload cannot require local files, so the channel lists are repeated here
//  and must match electron/ipcHandlers.js.)
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = [
  'app:info', 'db:status', 'db:test', 'db:saveConnection',
  'settings:get', 'settings:save', 'settings:saveCredentials', 'settings:clearCredentials',
  'dialog:pickDirectory', 'excel:pick', 'excel:preview', 'excel:import', 'excel:saveAlias', 'excel:template', 'categories:get', 'categories:sync',
  'listings:list', 'listings:get', 'listings:update', 'listings:delete', 'listings:deleteUnposted', 'listings:retry', 'listings:retryAllFailed',
  'stats:get', 'automation:state', 'automation:start', 'automation:pause', 'automation:resume', 'automation:stop',
  'automation:inspect', 'logs:list', 'history:list', 'history:get', 'files:screenshot', 'files:reveal',
];
const EVENTS = ['automation:state', 'automation:log', 'listings:changed', 'db:changed'];

contextBridge.exposeInMainWorld('api', {
  invoke(channel, payload) {
    if (!INVOKE.includes(channel)) return Promise.reject(new Error(`Blocked channel: ${channel}`));
    return ipcRenderer.invoke(channel, payload);
  },
  on(channel, callback) {
    if (!EVENTS.includes(channel)) throw new Error(`Blocked event: ${channel}`);
    const handler = (_event, data) => callback(data);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
