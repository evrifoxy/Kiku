'use strict';

(function () {
  const MODE_LABELS = {
    full: 'полный',
    ask: 'запрос разрешения',
    min: 'минимальный'
  };
  const BASIC_COMMANDS = ['привет', 'помощь', 'выход'];
  const DEFAULT_AVATAR = '../assets/avatar.png';

  const els = {
    avatar: document.getElementById('avatar'),
    modeBadge: document.getElementById('mode-badge'),
    modeButtons: Array.from(document.querySelectorAll('.mode-btn')),
    inputDevice: document.getElementById('input-device'),
    outputDevice: document.getElementById('output-device'),
    refreshDevices: document.getElementById('refresh-devices'),
    devicesStatus: document.getElementById('devices-status'),
    autostart: document.getElementById('autostart'),
    autostartStatus: document.getElementById('autostart-status'),
    log: document.getElementById('log'),
    command: document.getElementById('command'),
    send: document.getElementById('send')
  };

  let state = {
    mode: 'full',
    autostart: false,
    devices: { input: '', output: '' },
    avatar: ''
  };
  let foundDevices = { inputs: [], outputs: [] };

  function normalizeState(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const devices = src.devices && typeof src.devices === 'object' ? src.devices : {};
    return {
      mode: Object.prototype.hasOwnProperty.call(MODE_LABELS, src.mode) ? src.mode : 'full',
      autostart: Boolean(src.autostart),
      devices: {
        input: typeof devices.input === 'string' ? devices.input : '',
        output: typeof devices.output === 'string' ? devices.output : ''
      },
      avatar: typeof src.avatar === 'string' ? src.avatar : ''
    };
  }

  function appendMessage(kind, text) {
    const msg = document.createElement('div');
    msg.className = 'msg ' + kind;
    msg.textContent = text;
    els.log.appendChild(msg);
    els.log.scrollTop = els.log.scrollHeight;
  }

  function updateModeUi(mode) {
    els.modeButtons.forEach(function (btn) {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    els.modeBadge.textContent = 'Режим: ' + MODE_LABELS[mode];
  }

  function updateAutostartUi() {
    els.autostart.checked = state.autostart;
    els.autostartStatus.textContent = state.autostart
      ? 'Автозапуск включён: «Кику» будет открываться при входе в систему'
      : 'Автозапуск выключен';
  }

  function updateAvatarUi() {
    if (state.avatar) {
      els.avatar.src = state.avatar;
    } else {
      els.avatar.src = DEFAULT_AVATAR;
    }
  }

  function onAvatarError() {
    if (!els.avatar.dataset.fallback) {
      els.avatar.dataset.fallback = '1';
      els.avatar.src = DEFAULT_AVATAR;
    }
  }

  async function chooseMode(mode) {
    if (!Object.prototype.hasOwnProperty.call(MODE_LABELS, mode) || state.mode === mode) return;
    state.mode = mode;
    updateModeUi(mode);
    try {
      await window.kiku.saveState({ mode: mode });
    } catch (err) {
      appendMessage('error', 'Не удалось сохранить режим: ' + err.message);
    }
    appendMessage('system', 'Режим доступности: ' + MODE_LABELS[mode] + '.');
  }

  async function onAutostartChange() {
    const want = els.autostart.checked;
    els.autostart.disabled = true;
    try {
      const actual = await window.kiku.setAutostart(want);
      state.autostart = Boolean(actual);
      updateAutostartUi();
      appendMessage('system', state.autostart ? 'Автозапуск включён.' : 'Автозапуск выключен.');
    } catch (err) {
      els.autostart.checked = !want;
      appendMessage('error', 'Не удалось изменить автозапуск: ' + err.message);
    } finally {
      els.autostart.disabled = false;
    }
  }

  function canEnumerateDevices() {
    return Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function');
  }

  async function enumerateAudio(requestPermission) {
    if (!canEnumerateDevices()) {
      throw new Error('интерфейс доступа к устройствам недоступен');
    }
    if (requestPermission && typeof navigator.mediaDevices.getUserMedia === 'function') {
      let stream = null;
      try {
        const constraints = {
          audio: state.devices.input
            ? { deviceId: { exact: state.devices.input } }
            : true,
          video: false
        };
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (firstErr) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch (secondErr) {
          // Нет доступа к микрофону — всё равно попробуем получить список устройств.
        }
      } finally {
        if (stream) stream.getTracks().forEach(function (track) { track.stop(); });
      }
    }
    const all = await navigator.mediaDevices.enumerateDevices();
    return {
      inputs: all.filter(function (d) { return d.kind === 'audioinput'; }),
      outputs: all.filter(function (d) { return d.kind === 'audiooutput'; })
    };
  }

  function populateSelect(select, list, savedId, kind) {
    const isInput = kind === 'input';
    select.innerHTML = '';

    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = isInput ? 'По умолчанию (системный микрофон)' : 'По умолчанию (системные динамики)';
    select.appendChild(defaultOpt);

    const seen = new Set();
    list.forEach(function (device, index) {
      const id = device.deviceId || '';
      if (seen.has(id)) return;
      seen.add(id);
      const opt = document.createElement('option');
      opt.value = id;
      const fallbackLabel = isInput
        ? 'Микрофон ' + (index + 1)
        : 'Устройство вывода ' + (index + 1);
      opt.textContent = device.label || fallbackLabel;
      select.appendChild(opt);
    });

    if (savedId && !seen.has(savedId)) {
      const savedOpt = document.createElement('option');
      savedOpt.value = savedId;
      savedOpt.textContent = isInput
        ? 'Сохранённый микрофон (не найден)'
        : 'Сохранённое устройство вывода (не найдено)';
      select.appendChild(savedOpt);
    }
    select.value = savedId || '';
  }

  function renderDeviceSelects() {
    populateSelect(els.inputDevice, foundDevices.inputs, state.devices.input, 'input');
    populateSelect(els.outputDevice, foundDevices.outputs, state.devices.output, 'output');
  }

  async function refreshDevices() {
    els.refreshDevices.disabled = true;
    els.devicesStatus.textContent = 'Проверяю доступные устройства…';
    try {
      const result = await enumerateAudio(true);
      foundDevices = result;
      renderDeviceSelects();
      const inputCount = new Set(result.inputs.map(function (d) { return d.deviceId; })).size;
      const outputCount = new Set(result.outputs.map(function (d) { return d.deviceId; })).size;
      els.devicesStatus.textContent = 'Найдено: микрофонов — ' + inputCount + ', устройств вывода — ' + outputCount + '.';
    } catch (err) {
      foundDevices = { inputs: [], outputs: [] };
      renderDeviceSelects();
      els.devicesStatus.textContent = 'Не удалось получить список устройств: ' + err.message + '.';
    } finally {
      els.refreshDevices.disabled = false;
    }
  }

  function selectedLabel(select) {
    const opt = select.options[select.selectedIndex];
    return opt ? opt.textContent : 'не выбрано';
  }

  async function onDeviceChange(kind) {
    const select = kind === 'input' ? els.inputDevice : els.outputDevice;
    state.devices[kind] = select.value;
    try {
      await window.kiku.saveState({ devices: { input: state.devices.input, output: state.devices.output } });
    } catch (err) {
      appendMessage('error', 'Не удалось сохранить выбор устройства: ' + err.message);
      return;
    }
    appendMessage('system', (kind === 'input' ? 'Вход звука: ' : 'Выход звука: ') + selectedLabel(select) + '.');
  }

  function normalizeCommand(text) {
    return text
      .trim()
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[.!?]+$/g, '')
      .trim();
  }

  function helpText() {
    const lines = [
      'Что я умею:',
      '• «привет» — поздороваться;',
      '• «помощь» — показать эту справку;',
      '• «выход» — закрыть приложение.'
    ];
    if (state.mode === 'full') {
      lines.push('• любая другая команда — выполнить действие (полный режим).');
    } else if (state.mode === 'ask') {
      lines.push('• любая другая команда — выполнить действие после вашего подтверждения.');
    } else {
      lines.push('В минимальном режиме другие действия недоступны.');
    }
    return lines.join('\n');
  }

  function performAction(text) {
    appendMessage('assistant', 'Выполняю действие: «' + text + '».');
  }

  async function handleCommand(rawText) {
    const cmd = normalizeCommand(rawText);

    if (cmd === 'привет') {
      appendMessage('assistant', 'Привет! Я Кику, твой голосовой помощник. Чем могу помочь?');
      return;
    }
    if (cmd === 'помощь' || cmd === 'help') {
      appendMessage('assistant', helpText());
      return;
    }
    if (cmd === 'выход' || cmd === 'exit' || cmd === 'quit') {
      appendMessage('assistant', 'До свидания! До встречи.');
      setTimeout(function () { window.close(); }, 700);
      return;
    }

    if (state.mode === 'min') {
      appendMessage('error', 'В минимальном режиме доступны только базовые команды: привет, помощь, выход.');
      return;
    }

    if (state.mode === 'ask') {
      const approved = window.confirm('Выполнить действие «' + rawText.trim() + '»?');
      if (!approved) {
        appendMessage('system', 'Действие отменено.');
        return;
      }
    }

    performAction(rawText.trim());
  }

  function sendCommand() {
    const text = els.command.value.trim();
    if (!text) return;
    els.command.value = '';
    appendMessage('user', text);
    handleCommand(text);
  }

  function wireEvents() {
    els.modeButtons.forEach(function (btn) {
      btn.addEventListener('click', function () { chooseMode(btn.dataset.mode); });
    });
    els.autostart.addEventListener('change', onAutostartChange);
    els.refreshDevices.addEventListener('click', refreshDevices);
    els.inputDevice.addEventListener('change', function () { onDeviceChange('input'); });
    els.outputDevice.addEventListener('change', function () { onDeviceChange('output'); });
    els.send.addEventListener('click', sendCommand);
    els.command.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        sendCommand();
      }
    });
    els.avatar.addEventListener('error', onAvatarError);
  }

  async function init() {
    wireEvents();

    if (!window.kiku) {
      appendMessage('error', 'Мост с приложением недоступен. Запустите приложение через Electron (npm start).');
      return;
    }

    try {
      state = normalizeState(await window.kiku.getState());
    } catch (err) {
      appendMessage('error', 'Не удалось загрузить настройки: ' + err.message);
    }

    updateModeUi(state.mode);
    updateAutostartUi();
    updateAvatarUi();
    renderDeviceSelects();

    appendMessage('assistant', 'Привет! Я Кику. Напишите «помощь», чтобы узнать, что я умею.');

    await refreshDevices();
  }

  init();
})();
