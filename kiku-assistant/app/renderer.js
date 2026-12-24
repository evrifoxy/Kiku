'use strict';

(function () {
  const Logic = window.KikuVoiceLogic;
  const MODE_LABELS = Logic.MODE_LABELS;
  const DEFAULT_AVATAR = '../assets/avatar.png';
  const GREETING_TEXT = 'Привет! Я Кику, твой голосовой помощник. Чем могу помочь?';
  const MIN_MODE_REPLY = 'В минимальном режиме доступны только команды: «привет», «помощь», «выход».';
  const MIN_HELP_TEXT = 'Минимальный режим. Доступны только команды: «привет», «помощь», «выход».';
  const HELP_SPEECH = 'Я умею открывать приложения, сайты и папки, искать информацию, включать музыку, управлять звуком и медиа, делать скриншот, записывать заметки и выключать компьютер, а ещё могу подумать и ответить на вопрос с помощью локальной нейросети. Подробный список показан в окне.';
  const UNKNOWN_FALLBACK = 'Пока не умею отвечать на такие вопросы — «мозги» мне ещё не подключили. Скажите «помощь», чтобы увидеть доступные команды.';
  const VOICE_PRESET_HINTS = {
    anime: 'Звонкий высокий тембр (+24% к тону и формантам)',
    soft: 'Нежный женственный тембр, чуть выше обычного (+12%)',
    natural: 'Базовый нейроголос без сдвига тона'
  };
  const VOICE_PRESET_LABELS = {
    anime: 'Аниме',
    soft: 'Мягкий',
    natural: 'Натуральный'
  };
  const MAX_LOG_MESSAGES = 200;

  const els = {
    avatar: document.getElementById('avatar'),
    hud: document.getElementById('hud'),
    modeBadge: document.getElementById('mode-badge'),
    modeButtons: Array.from(document.querySelectorAll('.mode-btn')),
    voicePill: document.getElementById('voice-pill'),
    voicePillText: document.getElementById('voice-pill-text'),
    voiceBig: document.getElementById('voice-big'),
    voiceToggle: document.getElementById('voice-toggle'),
    voiceStatus: document.getElementById('voice-status'),
    heardText: document.getElementById('heard-text'),
    wakeHint: document.getElementById('wake-hint'),
    wakeRequired: document.getElementById('wake-required'),
    ttsEnabled: document.getElementById('tts-enabled'),
    voicePreset: document.getElementById('voice-preset'),
    voicePresetHint: document.getElementById('voice-preset-hint'),
    autostart: document.getElementById('autostart'),
    autostartStatus: document.getElementById('autostart-status'),
    inputDevice: document.getElementById('input-device'),
    outputDevice: document.getElementById('output-device'),
    refreshDevices: document.getElementById('refresh-devices'),
    devicesStatus: document.getElementById('devices-status'),
    chatModeHint: document.getElementById('chat-mode-hint'),
    log: document.getElementById('log'),
    confirmBar: document.getElementById('confirm-bar'),
    confirmCommand: document.getElementById('confirm-command'),
    confirmYes: document.getElementById('confirm-yes'),
    confirmNo: document.getElementById('confirm-no'),
    command: document.getElementById('command'),
    send: document.getElementById('send'),
    ttsAudio: document.getElementById('tts-audio'),
    llmStatus: document.getElementById('llm-status'),
    llmDot: document.getElementById('llm-dot'),
    sessionClock: document.getElementById('session-clock')
  };

  let state = normalizeState({});
  let foundDevices = { inputs: [], outputs: [] };
  let capture = null;
  let listening = false;
  let starting = false;
  let exiting = false;
  let speaking = false;
  let thinking = false;
  let voiceError = '';
  let activeAudio = null;
  let awaitingUntil = 0;
  let awaitingTimer = null;
  let pendingConfirm = null;
  let ttsErrorShown = false;
  let speechChain = Promise.resolve();
  let commandChain = Promise.resolve();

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
      avatar: typeof src.avatar === 'string' ? src.avatar : '',
      wakeRequired: src.wakeRequired === undefined ? true : Boolean(src.wakeRequired),
      ttsEnabled: src.ttsEnabled === undefined ? true : Boolean(src.ttsEnabled),
      voicePreset: Object.prototype.hasOwnProperty.call(VOICE_PRESET_LABELS, src.voicePreset) ? src.voicePreset : 'anime'
    };
  }

  function appendMessage(kind, text) {
    const msg = document.createElement('div');
    msg.className = 'msg ' + kind;
    msg.textContent = String(text == null ? '' : text);
    els.log.appendChild(msg);
    while (els.log.children.length > MAX_LOG_MESSAGES) {
      els.log.removeChild(els.log.firstChild);
    }
    els.log.scrollTop = els.log.scrollHeight;
  }

  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function errorText(err) {
    return err && err.message ? err.message : String(err);
  }

  // ---------- Интерфейс ----------

  function updateModeUi(mode) {
    els.modeButtons.forEach(function (btn) {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    els.modeBadge.textContent = 'Режим: ' + MODE_LABELS[mode];
    els.chatModeHint.textContent = Logic.MODE_HINTS[mode];
  }

  function updateAutostartUi() {
    els.autostart.checked = state.autostart;
    els.autostartStatus.textContent = state.autostart
      ? 'Автозапуск включён: «Кику» будет открываться при входе в систему.'
      : 'Автозапуск выключен.';
  }

  function updateWakeHint() {
    els.wakeHint.textContent = state.wakeRequired
      ? 'Скажите: «Кику, который час» или «Кику, расскажи интересный факт».'
      : 'Можно говорить без имени: «который час», «расскажи интересный факт».';
  }

  function updateAvatarUi() {
    els.avatar.dataset.fallback = '';
    els.avatar.src = state.avatar || DEFAULT_AVATAR;
  }

  function onAvatarError() {
    if (!els.avatar.dataset.fallback) {
      els.avatar.dataset.fallback = '1';
      els.avatar.src = DEFAULT_AVATAR;
    }
  }

  function updateVoicePresetUi() {
    if (els.voicePreset) els.voicePreset.value = state.voicePreset;
    if (els.voicePresetHint) {
      els.voicePresetHint.textContent = VOICE_PRESET_HINTS[state.voicePreset] || VOICE_PRESET_HINTS.anime;
    }
  }

  function applyStateUi() {
    updateModeUi(state.mode);
    els.wakeRequired.checked = state.wakeRequired;
    els.ttsEnabled.checked = state.ttsEnabled;
    updateVoicePresetUi();
    updateWakeHint();
    updateAutostartUi();
    updateAvatarUi();
    updateVoiceUi();
  }

  function computeVoiceStatus() {
    if (speaking) {
      return { status: 'Говорю…', pill: 'Говорю', state: 'speaking', cls: 'speaking' };
    }
    if (thinking) {
      return { status: 'Думаю над ответом…', pill: 'Думаю', state: 'thinking', cls: 'thinking' };
    }
    if (starting && !listening) {
      return { status: 'Запускаю микрофон и модель распознавания…', pill: 'Запуск…', state: 'starting', cls: '' };
    }
    if (voiceError) {
      return { status: voiceError, pill: 'Ошибка микрофона', state: 'off', cls: 'error' };
    }
    if (!listening) {
      return { status: 'Микрофон выключен. Нажмите на кнопку, чтобы включить голосовой ввод.', pill: 'Микрофон выключен', state: 'off', cls: 'off' };
    }
    if (pendingConfirm) {
      return { status: 'Жду подтверждения: «да» или «нет»…', pill: 'Жду подтверждения', state: 'awaiting', cls: '' };
    }
    if (awaitingUntil && Date.now() < awaitingUntil) {
      return { status: 'Слушаю команду…', pill: 'Жду команду', state: 'awaiting', cls: '' };
    }
    return {
      status: state.wakeRequired ? 'Слушаю… Скажите «Кику» и команду.' : 'Слушаю… Просто скажите команду.',
      pill: 'Слушаю',
      state: 'listening',
      cls: ''
    };
  }

  function updateVoiceUi() {
    const info = computeVoiceStatus();
    els.voiceStatus.textContent = info.status;
    els.voiceStatus.className = 'voice-status' + (info.cls ? ' ' + info.cls : '');
    els.voicePill.dataset.state = info.state;
    els.voicePillText.textContent = info.pill;
    els.voiceToggle.classList.toggle('listening', listening && !exiting);
    els.voiceToggle.setAttribute('aria-pressed', listening ? 'true' : 'false');
    els.voiceToggle.title = listening ? 'Выключить голосовой ввод' : 'Включить голосовой ввод';
    if (els.hud) els.hud.dataset.state = info.state;
    document.body.dataset.voiceState = info.state;
    if (els.voiceBig) {
      els.voiceBig.textContent = info.state === 'listening' ? 'СЛУШАЮ'
        : info.state === 'speaking' ? 'ГОВОРЮ'
        : info.state === 'thinking' ? 'ДУМАЮ'
        : info.state === 'awaiting' ? 'ОЖИДАНИЕ'
        : info.state === 'starting' ? 'ЗАПУСК'
        : info.cls === 'error' ? 'ОШИБКА' : 'ПАУЗА';
    }
  }

  // ---------- Режим и настройки ----------

  function clearPendingState() {
    if (pendingConfirm) {
      if (pendingConfirm.timer) clearTimeout(pendingConfirm.timer);
      pendingConfirm = null;
    }
    els.confirmBar.hidden = true;
    els.confirmCommand.textContent = '';
  }

  function clearAwaitingTimer() {
    if (awaitingTimer) {
      clearTimeout(awaitingTimer);
      awaitingTimer = null;
    }
  }

  function scheduleAwaitClear() {
    clearAwaitingTimer();
    const deadline = awaitingUntil;
    if (!deadline) return;
    awaitingTimer = setTimeout(function () {
      awaitingTimer = null;
      if (awaitingUntil === deadline && Date.now() >= awaitingUntil) {
        awaitingUntil = 0;
        updateVoiceUi();
      }
    }, Math.max(0, deadline - Date.now()) + 60);
  }

  async function chooseMode(mode) {
    if (!Object.prototype.hasOwnProperty.call(MODE_LABELS, mode) || state.mode === mode) return;
    state.mode = mode;
    updateModeUi(mode);
    if (pendingConfirm) {
      clearPendingState();
      appendMessage('system', 'Режим изменён — подтверждение отменено.');
    }
    updateVoiceUi();
    try {
      const pub = await window.kiku.saveState({ mode: mode });
      state = normalizeState(pub);
      updateModeUi(state.mode);
    } catch (err) {
      appendMessage('error', 'Не удалось сохранить режим: ' + errorText(err));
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
      appendMessage('error', 'Не удалось изменить автозапуск: ' + errorText(err));
    } finally {
      els.autostart.disabled = false;
    }
  }

  async function onWakeRequiredChange() {
    const want = els.wakeRequired.checked;
    const prev = state.wakeRequired;
    state.wakeRequired = want;
    if (!want) {
      awaitingUntil = 0;
      clearAwaitingTimer();
    }
    updateWakeHint();
    updateVoiceUi();
    try {
      const pub = await window.kiku.saveState({ wakeRequired: want });
      state = normalizeState(pub);
      updateWakeHint();
    } catch (err) {
      state.wakeRequired = prev;
      els.wakeRequired.checked = prev;
      updateWakeHint();
      updateVoiceUi();
      appendMessage('error', 'Не удалось сохранить настройку: ' + errorText(err));
      return;
    }
    appendMessage('system', want
      ? 'Активация по имени «Кику» включена.'
      : 'Активация по имени «Кику» выключена — реагирую на любую распознанную фразу.');
  }

  async function onTtsEnabledChange() {
    const want = els.ttsEnabled.checked;
    const prev = state.ttsEnabled;
    state.ttsEnabled = want;
    try {
      const pub = await window.kiku.saveState({ ttsEnabled: want });
      state = normalizeState(pub);
    } catch (err) {
      state.ttsEnabled = prev;
      els.ttsEnabled.checked = prev;
      appendMessage('error', 'Не удалось сохранить настройку: ' + errorText(err));
      return;
    }
    appendMessage('system', want ? 'Озвучивание ответов включено.' : 'Озвучивание ответов выключено.');
  }

  async function onVoicePresetChange() {
    const want = els.voicePreset.value;
    if (!Object.prototype.hasOwnProperty.call(VOICE_PRESET_LABELS, want)) return;
    const prev = state.voicePreset;
    if (want === prev) return;
    state.voicePreset = want;
    updateVoicePresetUi();
    try {
      const pub = await window.kiku.saveState({ voicePreset: want });
      state = normalizeState(pub);
      updateVoicePresetUi();
    } catch (err) {
      state.voicePreset = prev;
      updateVoicePresetUi();
      appendMessage('error', 'Не удалось сохранить голос: ' + errorText(err));
      return;
    }
    appendMessage('system', 'Голос Кику: ' + VOICE_PRESET_LABELS[state.voicePreset] + '.');
  }

  // ---------- Устройства и захват микрофона ----------

  async function enumerateAudio(requestPermission) {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
      throw new Error('интерфейс доступа к устройствам недоступен');
    }
    if (requestPermission && typeof navigator.mediaDevices.getUserMedia === 'function') {
      let stream = null;
      try {
        const saved = state.devices.input;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: saved ? { deviceId: { exact: saved } } : true,
            video: false
          });
        } catch (firstErr) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        }
      } catch (err) {
        // Нет доступа к микрофону — всё равно пробуем получить список устройств.
      } finally {
        if (stream) stream.getTracks().forEach(function (track) { try { track.stop(); } catch (e) { /* ignore */ } });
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
      opt.textContent = device.label || (isInput ? 'Микрофон ' + (index + 1) : 'Устройство вывода ' + (index + 1));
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

  function selectedLabel(select) {
    const opt = select.options[select.selectedIndex];
    return opt ? opt.textContent : 'не выбрано';
  }

  async function refreshDevices() {
    els.refreshDevices.disabled = true;
    els.devicesStatus.textContent = 'Проверяю доступные устройства…';
    try {
      const result = await enumerateAudio(!listening);
      foundDevices = result;
      renderDeviceSelects();
      const inputCount = new Set(result.inputs.map(function (d) { return d.deviceId; })).size;
      const outputCount = new Set(result.outputs.map(function (d) { return d.deviceId; })).size;
      els.devicesStatus.textContent = 'Найдено: микрофонов — ' + inputCount + ', устройств вывода — ' + outputCount + '.';
    } catch (err) {
      foundDevices = { inputs: [], outputs: [] };
      renderDeviceSelects();
      els.devicesStatus.textContent = 'Не удалось получить список устройств: ' + errorText(err) + '.';
    } finally {
      els.refreshDevices.disabled = false;
    }
  }

  async function onDeviceChange(kind) {
    const select = kind === 'input' ? els.inputDevice : els.outputDevice;
    state.devices[kind] = select.value;
    try {
      const pub = await window.kiku.saveState({
        devices: { input: state.devices.input, output: state.devices.output }
      });
      state.devices = normalizeState(pub).devices;
    } catch (err) {
      appendMessage('error', 'Не удалось сохранить выбор устройства: ' + errorText(err));
      return;
    }
    appendMessage('system', (kind === 'input' ? 'Микрофон: ' : 'Устройство вывода: ') + selectedLabel(select) + '.');
    if (kind === 'input' && listening) {
      await stopListening();
      await startListening();
    } else if (kind === 'output') {
      await applyOutputDeviceToAudio();
    }
  }

  async function stopListening() {
    listening = false;
    clearAwaitingTimer();
    awaitingUntil = 0;
    if (capture) {
      const current = capture;
      capture = null;
      try { current.node.port.onmessage = null; } catch (err) { /* ignore */ }
      try { current.stream.getTracks().forEach(function (track) { track.onended = null; track.stop(); }); } catch (err) { /* ignore */ }
      try { current.source.disconnect(); current.node.disconnect(); current.gain.disconnect(); } catch (err) { /* ignore */ }
      try { await current.ctx.close(); } catch (err) { /* ignore */ }
    }
    try { await window.kiku.stopVoice(); } catch (err) { /* ignore */ }
    updateVoiceUi();
  }

  async function startListening() {
    if (listening || starting || exiting) return;
    if (!window.kiku) {
      voiceError = 'Приложение запущено не в Electron — голосовой ввод недоступен.';
      updateVoiceUi();
      return;
    }
    starting = true;
    voiceError = '';
    updateVoiceUi();

    let pendingStream = null;
    let pendingCtx = null;
    try {
      const started = await window.kiku.startVoice();
      if (!started || !started.ok) {
        throw new Error((started && started.error) || 'модель распознавания речи недоступна');
      }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw new Error('доступ к микрофону недоступен');
      }

      const savedInput = state.devices.input;
      if (savedInput) {
        try {
          pendingStream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: { exact: savedInput } },
            video: false
          });
        } catch (firstErr) {
          pendingStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        }
      } else {
        pendingStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }

      if (exiting) {
        pendingStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
        pendingStream = null;
        return;
      }

      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      pendingCtx = new AudioCtor({ sampleRate: 16000 });
      if (pendingCtx.sampleRate !== 16000) {
        throw new Error('аудиосистема запустилась на частоте ' + pendingCtx.sampleRate + ' Гц вместо 16000 Гц');
      }
      await pendingCtx.audioWorklet.addModule(new URL('pcm-worklet.js', window.location.href).href);

      const source = pendingCtx.createMediaStreamSource(pendingStream);
      const node = new AudioWorkletNode(pendingCtx, 'pcm-capture-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit'
      });
      const gain = pendingCtx.createGain();
      gain.gain.value = 0;
      source.connect(node);
      node.connect(gain);
      gain.connect(pendingCtx.destination);

      const stream = pendingStream;
      node.port.onmessage = function (event) {
        if (!listening || speaking || exiting) return;
        try { window.kiku.sendAudio(event.data); } catch (err) { /* ignore */ }
      };

      await pendingCtx.resume();
      if (exiting) {
        try { await pendingCtx.close(); } catch (e) { /* ignore */ }
        stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
        pendingCtx = null;
        pendingStream = null;
        return;
      }

      stream.getAudioTracks().forEach(function (track) {
        track.addEventListener('ended', function () {
          if (capture && capture.stream === stream) {
            voiceError = 'Микрофон отключён. Выберите другое устройство и включите ввод заново.';
            stopListening();
          }
        });
      });

      capture = { ctx: pendingCtx, stream: stream, source: source, node: node, gain: gain };
      pendingCtx = null;
      pendingStream = null;
      listening = true;
    } catch (err) {
      if (pendingStream) {
        pendingStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
      }
      if (pendingCtx) {
        try { await pendingCtx.close(); } catch (e) { /* ignore */ }
      }
      voiceError = 'Не удалось включить голосовой ввод: ' + errorText(err);
      try { await window.kiku.stopVoice(); } catch (e) { /* ignore */ }
      appendMessage('error', voiceError);
    } finally {
      starting = false;
      updateVoiceUi();
    }
  }

  async function onVoiceToggle() {
    if (exiting) return;
    els.voiceToggle.disabled = true;
    try {
      if (listening) {
        await stopListening();
        appendMessage('system', 'Голосовой ввод выключен.');
      } else {
        await startListening();
        if (listening) appendMessage('system', 'Голосовой ввод включён.');
      }
    } finally {
      els.voiceToggle.disabled = false;
    }
  }

  // ---------- Озвучка (TTS) ----------

  function reportTtsError(message) {
    if (ttsErrorShown) return;
    ttsErrorShown = true;
    appendMessage('error', 'Озвучивание недоступно: ' + message);
  }

  function playTtsFile(url, size) {
    return new Promise(function (resolve) {
      const audio = els.ttsAudio;
      if (!audio) {
        reportTtsError('аудиоэлемент не найден');
        resolve();
        return;
      }
      let settled = false;
      let timer = null;
      const finish = function () {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        audio.onended = null;
        audio.onerror = null;
        if (activeAudio === audio) activeAudio = null;
        resolve();
      };
      activeAudio = audio;
      audio.onended = finish;
      audio.onerror = function () {
        reportTtsError('не удалось воспроизвести файл озвучки');
        finish();
      };
      audio.src = new URL(url, window.location.href).href;

      (async function () {
        if (typeof audio.setSinkId === 'function') {
          try {
            await audio.setSinkId(state.devices.output || '');
          } catch (err) {
            console.warn('setSinkId:', err);
          }
        }
        if (settled) return;
        try {
          await audio.play();
        } catch (err) {
          reportTtsError(errorText(err));
          finish();
          return;
        }
        if (settled) return;
        const bytesPerSecond = 44100; // WAV 22,05 кГц, 16 бит, моно
        const estimatedMs = Math.max(8000, Math.min(120000, Math.round(((size || 0) / bytesPerSecond) * 1000) + 6000));
        timer = setTimeout(function () {
          try { audio.pause(); } catch (err) { /* ignore */ }
          finish();
        }, estimatedMs);
      })();
    });
  }

  async function speakOne(text) {
    speaking = true;
    updateVoiceUi();
    try {
      try { await window.kiku.stopVoice(); } catch (err) { /* ignore */ }
      const res = await window.kiku.speak(text, state.voicePreset);
      if (!res || !res.ok) {
        reportTtsError((res && res.error) || 'не удалось синтезировать речь');
        return;
      }
      await playTtsFile(res.url, res.size);
    } finally {
      try { await window.kiku.stopVoice(); } catch (err) { /* ignore */ }
      await delay(120);
      speaking = false;
      updateVoiceUi();
    }
  }

  function enqueueSpeech(text) {
    const clean = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!state.ttsEnabled || !clean) return Promise.resolve();
    speechChain = speechChain.then(function () {
      return speakOne(clean);
    }).catch(function (err) {
      console.warn('speech error:', err);
    });
    return speechChain;
  }

  async function applyOutputDeviceToAudio() {
    const audio = activeAudio || els.ttsAudio;
    if (!audio || typeof audio.setSinkId !== 'function') return;
    try {
      await audio.setSinkId(state.devices.output || '');
    } catch (err) {
      console.warn('setSinkId:', err);
    }
  }

  // ---------- Команды, голос и действия ----------

  function enqueueTask(fn) {
    commandChain = commandChain.then(fn).catch(function (err) {
      console.error(err);
      appendMessage('error', 'Ошибка: ' + errorText(err));
    });
    return commandChain;
  }

  // ---------- Локальные «мозги» (Ollama) ----------

  function updateLlmStatusUi(info) {
    if (!els.llmStatus && !els.llmDot) return;
    const ok = Boolean(info && info.ok);
    let text = 'Ollama недоступна — вопросы пока без ответов.';
    if (ok) {
      text = 'Ollama · ' + info.model;
    } else if (info && info.error) {
      text = String(info.error).indexOf('установленных моделей') !== -1
        ? 'В Ollama нет моделей — скачайте qwen3:8b.'
        : 'Ollama недоступна — вопросы пока без ответов.';
    }
    if (els.llmStatus) els.llmStatus.textContent = text;
    if (els.llmDot) els.llmDot.dataset.state = ok ? 'on' : 'off';
  }

  async function refreshLlmStatus() {
    if (!window.kiku || typeof window.kiku.getLlmStatus !== 'function') {
      updateLlmStatusUi({ ok: false });
      return null;
    }
    try {
      const info = await window.kiku.getLlmStatus();
      updateLlmStatusUi(info);
      return info;
    } catch (err) {
      updateLlmStatusUi({ ok: false, error: errorText(err) });
      return null;
    }
  }

  async function askLocalLlm(text) {
    if (!window.kiku || typeof window.kiku.askLlm !== 'function') {
      return { ok: false, code: 'unavailable', error: '' };
    }
    thinking = true;
    updateVoiceUi();
    try {
      const res = await window.kiku.askLlm(text);
      return res || { ok: false, code: 'empty', error: 'пустой ответ' };
    } catch (err) {
      return { ok: false, code: 'ipc-error', error: errorText(err) };
    } finally {
      thinking = false;
      updateVoiceUi();
    }
  }

  async function sendReply(kind, reply, spokenText) {
    if (reply) appendMessage(kind, reply);
    const spoken = spokenText !== undefined ? spokenText : reply;
    if (spoken) await enqueueSpeech(spoken);
  }

  async function executeCommand(rawText) {
    const raw = String(rawText || '').trim();
    if (!raw) return;
    const norm = Logic.normalizeCommand(raw);

    let result = null;
    try {
      result = await window.kiku.runAction(raw);
    } catch (err) {
      result = { ok: false, action: null, reply: 'Не удалось выполнить команду: ' + errorText(err) };
    }
    if (!result || typeof result !== 'object') {
      result = { ok: false, action: 'unknown', reply: '' };
    }

    let kind = 'assistant';
    let reply = String(result.reply || '');
    let spoken = reply;

    if (result.action === 'unknown') {
      // Свободный вопрос: думаем локальной моделью Ollama.
      kind = 'assistant';
      const llm = await askLocalLlm(raw);
      if (llm && llm.ok && llm.reply) {
        reply = String(llm.reply);
        spoken = reply;
      } else if (llm && (llm.code === 'unavailable' || !llm.code)) {
        reply = reply || UNKNOWN_FALLBACK;
        spoken = reply;
      } else if (llm && llm.code === 'no-models') {
        kind = 'error';
        reply = llm.error || 'В Ollama нет установленных моделей.';
        spoken = reply;
      } else {
        kind = 'error';
        reply = 'Не удалось получить ответ от локальной модели: ' + ((llm && llm.error) || 'неизвестная ошибка');
        spoken = reply;
      }
      refreshLlmStatus();
    } else {
      if (!result.ok) kind = 'error';
      if (norm === 'помощь' && result.ok) spoken = HELP_SPEECH;
    }

    if (reply) appendMessage(kind, reply);
    if (spoken) await enqueueSpeech(spoken);
  }

  function armConfirmTimeout(entry) {
    if (pendingConfirm !== entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(function () {
      if (pendingConfirm !== entry) return;
      pendingConfirm = null;
      els.confirmBar.hidden = true;
      els.confirmCommand.textContent = '';
      updateVoiceUi();
      appendMessage('system', 'Время ожидания подтверждения истекло — действие отменено.');
      enqueueSpeech('Время ожидания истекло. Действие отменено.');
    }, Logic.CONFIRM_TIMEOUT_MS);
  }

  async function askConfirmation(text) {
    clearPendingState();
    const entry = { text: text, timer: null };
    pendingConfirm = entry;
    els.confirmCommand.textContent = text;
    els.confirmBar.hidden = false;
    updateVoiceUi();
    await enqueueSpeech('Выполнить: ' + text + '? Скажите «да» или «нет».');
    if (pendingConfirm === entry) {
      armConfirmTimeout(entry);
      updateVoiceUi();
    }
  }

  async function resolveConfirm(yes, userLabel, alreadyLogged) {
    const pending = pendingConfirm;
    if (!pending) return;
    pendingConfirm = null;
    if (pending.timer) clearTimeout(pending.timer);
    els.confirmBar.hidden = true;
    els.confirmCommand.textContent = '';
    updateVoiceUi();
    if (!alreadyLogged) {
      appendMessage('user', userLabel || (yes ? 'Да' : 'Нет'));
    }
    if (!yes) {
      await sendReply('assistant', 'Отменено.', 'Отменено.');
      return;
    }
    await executeCommand(pending.text);
  }

  async function doExit() {
    if (exiting) return;
    exiting = true;
    clearPendingState();
    clearAwaitingTimer();
    awaitingUntil = 0;
    appendMessage('assistant', 'До свидания! До встречи.');
    await stopListening();
    await enqueueSpeech('До свидания!');
    setTimeout(function () { window.close(); }, 350);
  }

  async function processCommand(rawText) {
    const raw = String(rawText || '').trim();
    if (!raw) return;
    const norm = Logic.normalizeCommand(raw);
    if (!norm) return;

    if (state.mode === 'min') {
      if (norm === 'привет') { await sendReply('assistant', GREETING_TEXT); return; }
      if (norm === 'помощь') { await sendReply('assistant', MIN_HELP_TEXT); return; }
      if (norm === 'выход') { await doExit(); return; }
      await sendReply('error', MIN_MODE_REPLY);
      return;
    }

    if (Logic.isExitCommand(norm)) {
      await doExit();
      return;
    }
    if (state.mode === 'ask') {
      await askConfirmation(raw);
      return;
    }
    await executeCommand(raw);
  }

  async function handleHeard(text) {
    if (exiting) return;
    els.heardText.textContent = '«' + text + '»';
    const wake = Logic.matchWake(text);

    if (pendingConfirm) {
      const candidate = wake.woke && wake.command ? wake.command : text;
      if (Logic.isYes(candidate)) { await resolveConfirm(true, text, false); return; }
      if (Logic.isNo(candidate)) { await resolveConfirm(false, text, false); return; }
      await enqueueSpeech('Скажите «да» или «нет».');
      return;
    }

    let phrase = text;
    if (state.wakeRequired) {
      if (wake.woke) {
        awaitingUntil = 0;
        clearAwaitingTimer();
        if (!wake.command) {
          awaitingUntil = Date.now() + Logic.WAKE_WINDOW_MS;
          scheduleAwaitClear();
          updateVoiceUi();
          await enqueueSpeech('Слушаю.');
          if (awaitingUntil && !exiting) {
            awaitingUntil = Date.now() + Logic.WAKE_WINDOW_MS;
            scheduleAwaitClear();
          }
          updateVoiceUi();
          return;
        }
        phrase = wake.command;
      } else if (awaitingUntil && Date.now() < awaitingUntil) {
        awaitingUntil = 0;
        clearAwaitingTimer();
        phrase = text;
      } else {
        updateVoiceUi();
        return;
      }
    }

    awaitingUntil = 0;
    clearAwaitingTimer();
    updateVoiceUi();
    appendMessage('user', phrase);
    await processCommand(phrase);
  }

  async function handleTyped(text) {
    if (exiting) return;
    appendMessage('user', text);
    if (pendingConfirm) {
      if (Logic.isYes(text)) { await resolveConfirm(true, text, true); return; }
      if (Logic.isNo(text)) { await resolveConfirm(false, text, true); return; }
      clearPendingState();
      updateVoiceUi();
      appendMessage('system', 'Предыдущее действие отменено.');
    }
    await processCommand(text);
  }

  function onVoiceEvent(event) {
    if (!event || event.type !== 'heard' || exiting) return;
    const text = String(event.text || '').trim();
    if (!text) return;
    enqueueTask(function () { return handleHeard(text); });
  }

  function sendTyped() {
    const text = els.command.value.trim();
    if (!text) return;
    els.command.value = '';
    enqueueTask(function () { return handleTyped(text); });
  }

  function wireEvents() {
    els.modeButtons.forEach(function (btn) {
      btn.addEventListener('click', function () { chooseMode(btn.dataset.mode); });
    });
    els.voiceToggle.addEventListener('click', onVoiceToggle);
    els.wakeRequired.addEventListener('change', onWakeRequiredChange);
    els.ttsEnabled.addEventListener('change', onTtsEnabledChange);
    if (els.voicePreset) els.voicePreset.addEventListener('change', onVoicePresetChange);
    els.autostart.addEventListener('change', onAutostartChange);
    els.refreshDevices.addEventListener('click', refreshDevices);
    els.inputDevice.addEventListener('change', function () { onDeviceChange('input'); });
    els.outputDevice.addEventListener('change', function () { onDeviceChange('output'); });
    els.confirmYes.addEventListener('click', function () { resolveConfirm(true); });
    els.confirmNo.addEventListener('click', function () { resolveConfirm(false); });
    els.send.addEventListener('click', sendTyped);
    els.command.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        sendTyped();
      }
    });
    els.avatar.addEventListener('error', onAvatarError);
    window.addEventListener('beforeunload', function () {
      if (capture) {
        try { capture.stream.getTracks().forEach(function (track) { track.stop(); }); } catch (err) { /* ignore */ }
      }
    });
  }

  async function init() {
    wireEvents();

    if (!window.kiku) {
      voiceError = 'Приложение запущено не в Electron — голосовой ввод недоступен.';
      appendMessage('error', 'Мост с приложением недоступен. Запустите приложение через Electron (npm start или run-app.bat).');
      updateVoiceUi();
      return;
    }

    try {
      state = normalizeState(await window.kiku.getState());
    } catch (err) {
      appendMessage('error', 'Не удалось загрузить настройки: ' + errorText(err));
    }
    applyStateUi();

    try {
      window.kiku.onVoiceEvent(onVoiceEvent);
    } catch (err) {
      appendMessage('error', 'Не удалось подключить голосовые события: ' + errorText(err));
    }

    // Тестовый хук доступен только при запуске с KIKU_TEST_HOOKS=1 (для автотестов).
    if (new URLSearchParams(window.location.search).has('test')) {
      window.addEventListener('kiku:test-heard', function (event) {
        onVoiceEvent({ type: 'heard', text: String(event.detail || '') });
      });
    }

    appendMessage('assistant', 'Привет! Я Кику, твой голосовой помощник. Скажите «Кику» и команду или напишите её в терминал ввода. Подсказка: «помощь».');

    if (els.sessionClock) {
      const pad2 = function (n) { return n < 10 ? '0' + n : String(n); };
      const tick = function () {
        const d = new Date();
        els.sessionClock.textContent = pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
      };
      tick();
      setInterval(tick, 1000);
    }

    await refreshDevices();
    refreshLlmStatus();
    await startListening();
  }

  init();
})();
