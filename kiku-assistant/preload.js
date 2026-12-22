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
  }
});
