'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kiku', {
  getState: function () {
    return ipcRenderer.invoke('state:get');
  },
  saveState: function (partial) {
    return ipcRenderer.invoke('state:save', partial);
  },
  setAutostart: function (enabled) {
    return ipcRenderer.invoke('autostart:set', enabled);
  },
  getAutostart: function () {
    return ipcRenderer.invoke('autostart:get');
  },
  getInfo: function () {
    return ipcRenderer.invoke('app:info');
  },

  // Голосовой ввод
  startVoice: function () {
    return ipcRenderer.invoke('voice:start');
  },
  stopVoice: function () {
    return ipcRenderer.invoke('voice:stop');
  },
  sendAudio: function (samples) {
    ipcRenderer.send('voice:audio', samples);
  },
  onVoiceEvent: function (callback) {
    const listener = function (event, payload) {
      callback(payload);
    };
    ipcRenderer.on('voice:event', listener);
    return function () {
      ipcRenderer.removeListener('voice:event', listener);
    };
  },

  // Действия и озвучка
  runAction: function (text) {
    return ipcRenderer.invoke('action:run', text);
  },
  speak: function (text, preset) {
    return ipcRenderer.invoke('tts:speak', text, preset);
  },

  // Локальные «мозги» (Ollama)
  askLlm: function (text) {
    return ipcRenderer.invoke('llm:ask', text);
  },
  getLlmStatus: function () {
    return ipcRenderer.invoke('llm:status');
  }
});
