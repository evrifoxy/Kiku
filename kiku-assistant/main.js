'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, Menu, session } = require('electron');

// Озвучка запускается голосом/автоматически, без клика пользователя.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const speech = require('./src/speech');
const actions = require('./src/actions');
const tts = require('./src/tts');
const ollama = require('./src/ollama');

const ROOT = __dirname;
const STATE_PATH = path.join(ROOT, 'config', 'app-state.json');
const DEFAULT_STATE = {
  mode: 'full',
  autostart: false,
  devices: { input: '', output: '' },
  avatar: '',
  wakeRequired: true,
  ttsEnabled: true,
  voicePreset: 'anime'
};
const MODES = ['full', 'ask', 'min'];
const VOICE_PRESETS = ['anime', 'soft', 'natural'];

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
    avatar: typeof src.avatar === 'string' ? src.avatar : '',
    wakeRequired: src.wakeRequired === undefined ? true : Boolean(src.wakeRequired),
    ttsEnabled: src.ttsEnabled === undefined ? true : Boolean(src.ttsEnabled),
    voicePreset: VOICE_PRESETS.includes(src.voicePreset) ? src.voicePreset : DEFAULT_STATE.voicePreset
  };
}

function publicState(state) {
  return {
    mode: state.mode,
    autostart: state.autostart,
    devices: state.devices,
    avatar: state.avatar,
    wakeRequired: state.wakeRequired,
    ttsEnabled: state.ttsEnabled,
    voicePreset: state.voicePreset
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
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'Кику',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#040b10',
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.once('ready-to-show', function () {
    if (mainWindow) mainWindow.show();
  });
  mainWindow.on('closed', function () {
    mainWindow = null;
  });

  const loadOptions = process.env.KIKU_TEST_HOOKS === '1' ? { query: { test: '1' } } : undefined;
  mainWindow.loadFile(path.join(ROOT, 'app', 'index.html'), loadOptions);
}

function registerIpc() {
  ipcMain.handle('state:get', function () {
    const state = loadState();
    state.autostart = isAutostartEnabled();
    return publicState(state);
  });

  ipcMain.handle('state:save', function (event, partial) {
    const current = loadState();
    const p = partial && typeof partial === 'object' ? partial : {};
    const merged = sanitizeState({
      mode: p.mode !== undefined ? p.mode : current.mode,
      autostart: p.autostart !== undefined ? p.autostart : current.autostart,
      devices: Object.assign({}, current.devices, p.devices || {}),
      avatar: p.avatar !== undefined ? p.avatar : current.avatar,
      wakeRequired: p.wakeRequired !== undefined ? p.wakeRequired : current.wakeRequired,
      ttsEnabled: p.ttsEnabled !== undefined ? p.ttsEnabled : current.ttsEnabled,
      voicePreset: p.voicePreset !== undefined ? p.voicePreset : current.voicePreset
    });
    writeState(merged);
    return publicState(merged);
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

  // Голосовой ввод: загрузка офлайн-модели распознавания речи.
  ipcMain.handle('voice:start', function () {
    try {
      speech.ensureReady();
      speech.reset();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('voice:stop', function () {
    try { speech.reset(); } catch (err) { /* ignore */ }
    return { ok: true };
  });

  // Поток PCM-кадров из renderer (Float32Array, 16 кГц, 512 сэмплов).
  ipcMain.on('voice:audio', function (event, samples) {
    if (!speech.isReady() || !samples) return;
    let texts = [];
    try {
      texts = speech.feed(samples);
    } catch (err) {
      return;
    }
    if (!texts.length) return;
    const sender = event.sender;
    for (const text of texts) {
      if (!sender.isDestroyed()) {
        sender.send('voice:event', { type: 'heard', text: text });
      }
    }
  });

  // Выполнение системных действий (открыть приложение/сайт, звук, скриншот и т.д.).
  ipcMain.handle('action:run', async function (event, text) {
    try {
      return await actions.execute(text);
    } catch (err) {
      return { ok: false, reply: 'Ошибка выполнения команды: ' + (err.message || String(err)) };
    }
  });

  // Озвучка ответа: офлайн-нейроголос Piper (пресет голоса Кику) с резервом SAPI.
  ipcMain.handle('tts:speak', function (event, text, preset) {
    return tts.synthesize(text, preset);
  });

  // «Мозги» Кику: локальная бесплатная модель в Ollama (без облака и API-ключей).
  ipcMain.handle('llm:ask', async function (event, text) {
    try {
      return await ollama.ask(text);
    } catch (err) {
      return { ok: false, error: err.message || String(err), code: 'chat-error' };
    }
  });

  ipcMain.handle('llm:status', async function () {
    try {
      return await ollama.status();
    } catch (err) {
      return { ok: false, url: '', model: '', models: [], installed: false, error: err.message || String(err) };
    }
  });
}

function configurePermissions() {
  const allowed = new Set(['media', 'audioCapture', 'speaker-selection']);
  session.defaultSession.setPermissionRequestHandler(function (webContents, permission, callback) {
    callback(allowed.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler(function (webContents, permission) {
    return allowed.has(permission);
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', function () {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(function () {
    app.setAppUserModelId('kiku-assistant');
    Menu.setApplicationMenu(null);
    configurePermissions();
    registerIpc();
    try { tts.cleanupOld(); } catch (err) { /* ignore */ }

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
