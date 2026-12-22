'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, Menu, session } = require('electron');

const ROOT = __dirname;
const STATE_PATH = path.join(ROOT, 'config', 'app-state.json');
const DEFAULT_STATE = {
  mode: 'full',
  autostart: false,
  devices: { input: '', output: '' },
  avatar: ''
};
const MODES = ['full', 'ask', 'min'];

let mainWindow = null;

function sanitizeState(input) {
  const src = input && typeof input === 'object' ? input : {};
  const devices = src.devices && typeof src.devices === 'object' ? src.devices : {};
  return {
    mode: MODES.includes(src.mode) ? src.mode : DEFAULT_STATE.mode,
    autostart: Boolean(src.autostart),
    devices: {
      input: typeof devices.input === 'string' ? devices.input : '',
      output: typeof devices.output === 'string' ? devices.output : ''
    },
    avatar: typeof src.avatar === 'string' ? src.avatar : ''
  };
}

function loadState() {
  try {
    const raw = fs.readFileSync(STATE_PATH, 'utf8');
    return sanitizeState(JSON.parse(raw));
  } catch (err) {
    return sanitizeState({});
  }
}

function writeState(state) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

// Аргументы запуска для автозагрузки: в режиме разработки Electron
// запускается как `electron.exe <папка проекта>`, в собранном — без аргументов.
function launchArgs() {
  return app.isPackaged ? [] : [ROOT];
}

function isAutostartEnabled() {
  try {
    const info = app.getLoginItemSettings({ path: process.execPath, args: launchArgs() });
    return Boolean(info.openAtLogin);
  } catch (err) {
    return false;
  }
}

function setAutostart(enabled) {
  app.setLoginItemSettings({
    openAtLogin: Boolean(enabled),
    path: process.execPath,
    args: launchArgs()
  });
  return isAutostartEnabled();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 940,
    height: 820,
    minWidth: 640,
    minHeight: 660,
    title: 'Кику',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f4f1fb',
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.once('ready-to-show', function () {
    if (mainWindow) mainWindow.show();
  });
  mainWindow.on('closed', function () {
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(ROOT, 'app', 'index.html'));
}

function registerIpc() {
  ipcMain.handle('state:get', function () {
    const state = loadState();
    state.autostart = isAutostartEnabled();
    return state;
  });

  ipcMain.handle('state:save', function (event, partial) {
    const current = loadState();
    const merged = sanitizeState({
      mode: partial && partial.mode !== undefined ? partial.mode : current.mode,
      autostart: partial && partial.autostart !== undefined ? partial.autostart : current.autostart,
      devices: Object.assign({}, current.devices, (partial && partial.devices) || {}),
      avatar: partial && partial.avatar !== undefined ? partial.avatar : current.avatar
    });
    writeState(merged);
    return merged;
  });

  ipcMain.handle('autostart:set', function (event, enabled) {
    const actual = setAutostart(enabled);
    const state = loadState();
    state.autostart = actual;
    writeState(state);
    return actual;
  });

  ipcMain.handle('autostart:get', function () {
    return isAutostartEnabled();
  });

  ipcMain.handle('app:info', function () {
    return {
      name: 'Кику',
      version: app.getVersion(),
      electron: process.versions.electron,
      packaged: app.isPackaged
    };
  });
}

function configurePermissions() {
  // Приложению нужен доступ к микрофону (вход звука) для работы помощника.
  session.defaultSession.setPermissionRequestHandler(function (webContents, permission, callback) {
    callback(permission === 'media' || permission === 'audioCapture');
  });
  session.defaultSession.setPermissionCheckHandler(function (webContents, permission) {
    return permission === 'media' || permission === 'audioCapture';
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', function () {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(function () {
    app.setAppUserModelId('kiku-assistant');
    Menu.setApplicationMenu(null);
    configurePermissions();
    registerIpc();

    // Приводим автозагрузку в соответствие с сохранённым состоянием.
    const state = loadState();
    if (isAutostartEnabled() !== state.autostart) {
      try {
        setAutostart(state.autostart);
      } catch (err) {
        // не критично: пользователь всё равно может переключить вручную
      }
    }

    createWindow();

    app.on('activate', function () {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
  });
}
