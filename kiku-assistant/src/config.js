'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Разбор простого .env файла: строки вида KEY=VALUE, строки начиная с # игнорируются.
 */
function parseEnvFile(text) {
  const env = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    if (key) env[key] = value;
  }
  return env;
}

/**
 * Разворачивает объект в список { path, value } для всех листовых значений.
 * Путь формируется через точку: { stt: { model: 'x' } } -> 'stt.model'
 */
function flattenObject(obj, prefix) {
  const entries = [];
  const p = prefix || '';
  for (const key of Object.keys(obj)) {
    const path = p ? p + '.' + key : key;
    const value = obj[key];
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      entries.push.apply(entries, flattenObject(value, path));
    } else {
      entries.push({ path: path, value: value });
    }
  }
  return entries;
}

/**
 * Имя переменной окружения для пути, например 'stt.model' -> 'STT_MODEL'.
 */
function envKeyForPath(p) {
  return p.replace(/\./g, '_').toUpperCase();
}

function setByPath(obj, p, value) {
  const parts = p.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
  return obj;
}

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return {};
  return parseEnvFile(fs.readFileSync(envPath, 'utf8'));
}

/**
 * Загружает config/settings.json, затем применяет .env как переопределение
 * значений (ключ вычисляется из пути в settings.json).
 * Возвращает объект настроек с валидацией обязательных полей.
 */
function loadConfig(options) {
  const root = (options && options.root) || path.join(__dirname, '..');
  const configDir = path.join(root, 'config');
  const settingsPath = path.join(configDir, 'settings.json');
  if (!fs.existsSync(settingsPath)) {
    throw new Error('Не найден файл настроек: ' + settingsPath);
  }
  const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));

  const env = loadEnvFile(path.join(root, '.env'));
  if (Object.keys(env).length > 0) {
    for (const entry of flattenObject(settings)) {
      const key = envKeyForPath(entry.path);
      if (Object.prototype.hasOwnProperty.call(env, key)) {
        setByPath(settings, entry.path, env[key]);
      }
    }
  }

  if (typeof settings.name !== 'string' || settings.name.length === 0) {
    throw new Error('В settings.json обязательно поле name');
  }
  if (typeof settings.wakeWord !== 'string' || settings.wakeWord.length === 0) {
    throw new Error('В settings.json обязательно поле wakeWord');
  }
  if (!settings.stt || typeof settings.stt.provider !== 'string') {
    throw new Error('В settings.json обязательно settings.stt.provider');
  }
  if (!settings.tts || typeof settings.tts.provider !== 'string') {
    throw new Error('В settings.json обязательно settings.tts.provider');
  }
  if (!settings.llm || typeof settings.llm.provider !== 'string') {
    throw new Error('В settings.json обязательно settings.llm.provider');
  }

  return settings;
}

module.exports = {
  loadConfig: loadConfig,
  parseEnvFile: parseEnvFile,
  flattenObject: flattenObject,
  envKeyForPath: envKeyForPath,
  setByPath: setByPath
};
