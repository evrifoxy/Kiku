'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SETTINGS_PATH = path.join(ROOT, 'config', 'settings.json');
const DEFAULT_URL = 'http://127.0.0.1:11434';
const BASE_URL = String(process.env.KIKU_OLLAMA_URL || DEFAULT_URL).replace(/\/+$/, '');
const PREFERRED_MODELS = ['qwen3:8b', 'qwen2.5:7b', 'qwen2.5:latest'];
const MAX_HISTORY_MESSAGES = 12;
const MAX_QUESTION_CHARS = 2000;
const CHAT_TIMEOUT_MS = 120000;
const TAGS_TIMEOUT_MS = 2500;
const START_WAIT_ATTEMPTS = 16;
const START_WAIT_MS = 500;

const SYSTEM_PROMPT = [
  'Ты — Кику, дружелюбная и немного игривая голосовая помощница в стиле Джарвиса.',
  'Ты работаешь локально на компьютере пользователя под управлением Windows.',
  'Ты отвечаешь на вопросы, которые не являются системными командами; системные действия',
  '(открыть программы, сайты, музыку, громкость, скриншоты, заметки и т.п.) уже обрабатываются отдельно.',
  'Отвечай по-русски, кратко и по делу: обычно 1–3 предложения, чтобы ответ было приятно слушать.',
  'Не используй markdown, списки, таблицы, ссылки и эмодзи.',
  'Если вопрос сложный, подумай и дай точный ответ. Если не знаешь или не уверена в фактах —',
  'честно скажи об этом, не выдумывай. Не упоминай, что ты языковая модель.',
  'Если пользователь просит выполнить системное действие, подскажи сформулировать его как команду,',
  'например: «открой блокнот» или «включи музыку».'
].join(' ');

let history = [];
let startAttempted = false;

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function configuredModel() {
  if (process.env.KIKU_OLLAMA_MODEL && String(process.env.KIKU_OLLAMA_MODEL).trim()) {
    return String(process.env.KIKU_OLLAMA_MODEL).trim();
  }
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
    const model = raw && raw.llm && raw.llm.model;
    if (typeof model === 'string' && model.trim()) return model.trim();
  } catch (err) {
    // ignore: settings.json не обязателен
  }
  return '';
}

function normalizeModels(tags) {
  const list = tags && Array.isArray(tags.models) ? tags.models : [];
  return list.map(function (m) {
    return {
      name: typeof m.name === 'string' ? m.name : '',
      size: typeof m.size === 'number' ? m.size : 0
    };
  }).filter(function (m) { return m.name; });
}

function pickModel(models) {
  const names = models.map(function (m) { return m.name; });
  const candidates = [configuredModel()].concat(PREFERRED_MODELS);
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (names.includes(candidate)) return candidate;
    const lower = candidate.toLowerCase();
    const found = names.find(function (n) { return n.toLowerCase() === lower; });
    if (found) return found;
  }
  return names[0] || '';
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs);
  try {
    const res = await fetch(url, Object.assign({}, options || {}, { signal: controller.signal }));
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (err) { data = null; }
    if (!res.ok) {
      const message = data && data.error ? String(data.error) : ('HTTP ' + res.status);
      const error = new Error(message);
      error.httpStatus = res.status;
      throw error;
    }
    if (!data || typeof data !== 'object') throw new Error('пустой ответ Ollama');
    return data;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const timeoutError = new Error('Ollama не ответила вовремя');
      timeoutError.code = 'timeout';
      throw timeoutError;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTags(timeoutMs) {
  return normalizeModels(await fetchJson(BASE_URL + '/api/tags', { method: 'GET' }, timeoutMs || TAGS_TIMEOUT_MS));
}

function ollamaExecutable() {
  if (process.env.OLLAMA_EXE && fs.existsSync(process.env.OLLAMA_EXE)) return process.env.OLLAMA_EXE;
  if (process.env.LOCALAPPDATA) {
    const local = path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe');
    if (fs.existsSync(local)) return local;
  }
  return 'ollama';
}

// Пользовательская переменная окружения из реестра (на случай, если Electron
// запущен со старым окружением и OLLAMA_MODELS не попала в process.env).
function userEnvVar(name) {
  if (process.env[name]) return process.env[name];
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const m = out.match(/REG_(?:EXPAND_)?SZ\s+([^\r\n]+)/);
    if (m) return m[1].trim();
  } catch (err) {
    // ignore
  }
  return '';
}

function tryStartServer() {
  try {
    const env = Object.assign({}, process.env);
    if (!env.OLLAMA_MODELS) {
      const modelsDir = userEnvVar('OLLAMA_MODELS');
      if (modelsDir) env.OLLAMA_MODELS = modelsDir;
    }
    if (!env.OLLAMA_HOST) {
      const host = userEnvVar('OLLAMA_HOST');
      if (host) env.OLLAMA_HOST = host;
    }
    const child = spawn(ollamaExecutable(), ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: env
    });
    child.on('error', function () { /* ignore */ });
    child.unref();
  } catch (err) {
    // ignore: ниже вернём понятную ошибку
  }
}

async function ensureServer() {
  try {
    return await fetchTags(TAGS_TIMEOUT_MS);
  } catch (firstErr) {
    if (!startAttempted && BASE_URL === DEFAULT_URL) {
      startAttempted = true;
      tryStartServer();
      for (let i = 0; i < START_WAIT_ATTEMPTS; i++) {
        await sleep(START_WAIT_MS);
        try { return await fetchTags(1500); } catch (err) { /* ещё запускается */ }
      }
    }
    const error = new Error('Локальная Ollama недоступна. Запустите Ollama (или выполните «ollama serve») и повторите вопрос.');
    error.code = 'unavailable';
    throw error;
  }
}

async function resolveModel() {
  const models = await ensureServer();
  return { models: models, model: pickModel(models) };
}

function sanitizeReply(text) {
  let s = String(text == null ? '' : text);
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, ' ');
  s = s.replace(/```[a-zA-Z0-9_-]*\n?/g, ' ').replace(/```/g, ' ');
  s = s.replace(/`([^`]+)`/g, '$1');
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  s = s.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  s = s.replace(/^\s*[-*•]\s+/gm, '');
  s = s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/\*([^*\n]+)\*/g, '$1');
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '');
  s = s.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\s*\n+\s*/g, ' ');
  return s.trim();
}

async function requestChat(body) {
  return fetchJson(BASE_URL + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }, CHAT_TIMEOUT_MS);
}

async function ask(question) {
  const clean = String(question == null ? '' : question).replace(/\s+/g, ' ').trim().slice(0, MAX_QUESTION_CHARS);
  if (!clean) return { ok: false, error: 'Пустой вопрос' };

  let model = '';
  try {
    const resolved = await resolveModel();
    model = resolved.model;
  } catch (err) {
    return { ok: false, error: err.message || String(err), code: err.code || 'unavailable' };
  }
  if (!model) {
    return {
      ok: false,
      error: 'В Ollama нет установленных моделей. Установите бесплатную модель: ollama pull qwen3:8b',
      code: 'no-models'
    };
  }

  const startedAt = Date.now();
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }].concat(history, [{ role: 'user', content: clean }]);
  const body = {
    model: model,
    messages: messages,
    stream: false,
    keep_alive: '15m',
    options: {
      temperature: 0.6,
      top_p: 0.9,
      num_predict: 260,
      num_ctx: 4096
    }
  };
  // Qwen3 умеет «размышлять»; для голосового ответа по умолчанию отключаем длинные
  // размышления, чтобы отвечать быстро. Можно включить через KIKU_OLLAMA_THINK=1.
  const supportsThinking = /^qwen3/i.test(model);
  if (supportsThinking && process.env.KIKU_OLLAMA_THINK !== '1') body.think = false;

  let data;
  try {
    data = await requestChat(body);
  } catch (err) {
    // Старые версии Ollama могут не знать поле think — повторяем без него
    // только при явной ошибке запроса (400), а не при таймауте/недоступности.
    if (body.think !== undefined && err && err.httpStatus === 400) {
      delete body.think;
      try { data = await requestChat(body); }
      catch (retryErr) { return { ok: false, error: retryErr.message || String(retryErr), code: retryErr.code || 'chat-error' }; }
    } else {
      return { ok: false, error: err.message || String(err), code: (err && err.code) || 'chat-error' };
    }
  }

  const reply = sanitizeReply(data && data.message ? data.message.content : '');
  if (!reply) return { ok: false, error: 'Модель вернула пустой ответ', code: 'empty-reply' };

  history.push({ role: 'user', content: clean }, { role: 'assistant', content: reply });
  if (history.length > MAX_HISTORY_MESSAGES) history = history.slice(-MAX_HISTORY_MESSAGES);

  return {
    ok: true,
    reply: reply,
    model: model,
    engine: 'ollama',
    ms: Date.now() - startedAt
  };
}

async function status() {
  try {
    const resolved = await resolveModel();
    if (!resolved.model) {
      return {
        ok: false,
        url: BASE_URL,
        model: '',
        models: [],
        installed: false,
        error: 'В Ollama нет установленных моделей'
      };
    }
    return {
      ok: true,
      url: BASE_URL,
      model: resolved.model,
      models: resolved.models.map(function (m) { return m.name; }),
      installed: true
    };
  } catch (err) {
    return {
      ok: false,
      url: BASE_URL,
      model: '',
      models: [],
      installed: false,
      error: err.message || String(err)
    };
  }
}

function reset() {
  history = [];
}

module.exports = {
  ask: ask,
  status: status,
  reset: reset
};
