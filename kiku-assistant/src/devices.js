'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_CONFIG_DIR = path.join(__dirname, '..', 'config');

/**
 * Загружает config/devices.json (список микрофонов inputs и динамиков outputs).
 * Если файла нет, возвращает пустые списки.
 */
function loadDevices(configDir) {
  if (!configDir) configDir = DEFAULT_CONFIG_DIR;
  const filePath = path.join(configDir, 'devices.json');
  if (!fs.existsSync(filePath)) return { inputs: [], outputs: [] };
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function listInputs(devices) {
  return (devices && devices.inputs) ? devices.inputs : [];
}

function listOutputs(devices) {
  return (devices && devices.outputs) ? devices.outputs : [];
}

/**
 * Нормализует ссылку: строковое число ('0') превращается в число.
 */
function normalizeRef(ref) {
  if (typeof ref === 'string' && /^\d+$/.test(ref.trim())) {
    return Number(ref.trim());
  }
  return ref;
}

/**
 * Находит устройство по ссылке:
 * - null / undefined / 'auto' -> первое подходящее устройство;
 * - число -> устройство с таким id;
 * - строка -> устройство с таким именем (без учёта регистра).
 * Возвращает null, если не найдено.
 */
function findDevice(list, ref) {
  const r = normalizeRef(ref);
  if (r === null || r === undefined || r === 'auto') {
    return list.length > 0 ? list[0] : null;
  }
  if (typeof r === 'number') {
    return list.find(function (d) { return d.id === r; }) || null;
  }
  if (typeof r === 'string') {
    const needle = r.toLowerCase();
    return list.find(function (d) { return String(d.name).toLowerCase() === needle; }) || null;
  }
  return null;
}

/**
 * Разрешает ссылку в конкретный объект устройства.
 * Выбрасывает ошибку, если устройство не найдено.
 */
function resolveDevice(ref, kind, devices) {
  const list = kind === 'input' ? listInputs(devices) : listOutputs(devices);
  const device = findDevice(list, ref);
  if (!device) {
    throw new Error('Устройство не найдено (' + kind + '): ' + JSON.stringify(ref));
  }
  return device;
}

function getInputRef(config) {
  if (!config.devices || config.devices.input === undefined) return null;
  return config.devices.input;
}

function getOutputRef(config) {
  if (!config.devices || config.devices.output === undefined) return null;
  return config.devices.output;
}

/**
 * Возвращает выбранные устройства (микрофон input, динамики output)
 * на основе настроек config.devices.input / config.devices.output.
 */
function getSelectedDevices(config) {
  const devices = loadDevices();
  const input = resolveDevice(getInputRef(config), 'input', devices);
  const output = resolveDevice(getOutputRef(config), 'output', devices);
  return { input: input, output: output };
}

module.exports = {
  loadDevices: loadDevices,
  listInputs: listInputs,
  listOutputs: listOutputs,
  findDevice: findDevice,
  resolveDevice: resolveDevice,
  getInputRef: getInputRef,
  getOutputRef: getOutputRef,
  getSelectedDevices: getSelectedDevices
};
