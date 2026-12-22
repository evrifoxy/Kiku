'use strict';

const fs = require('fs');
const path = require('path');
const { createInterface } = require('readline');
const { loadConfig, setByPath } = require('../src/config');
const { loadDevices, listInputs, listOutputs } = require('../src/devices');

const ROOT = path.join(__dirname, '..');
const SETTINGS_PATH = path.join(ROOT, 'config', 'settings.json');
const DEVICES_PATH = path.join(ROOT, 'config', 'devices.json');

function parseArgs(argv) {
  const args = { print: false, set: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--print') {
      args.print = true;
    } else if (a === '--set') {
      if (i + 1 >= argv.length) throw new Error('--set требует значение key=value');
      args.set.push(argv[++i]);
    } else if (a && a.indexOf('--set=') === 0) {
      args.set.push(a.slice('--set='.length));
    }
  }
  return args;
}

function defaultSettings() {
  return {
    name: 'Кику',
    wakeWord: 'Кику',
    lang: 'ru-RU',
    devices: { input: null, output: null },
    stt: { provider: 'whisper.cpp', model: 'models/whisper.cpp' },
    tts: { provider: 'piper', voice: 'models/piper/ru-RU/female' },
    llm: { provider: 'ollama', model: 'qwen2.5:7b' }
  };
}

function loadRawSettings() {
  if (!fs.existsSync(SETTINGS_PATH)) return defaultSettings();
  return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
}

function saveSettings(settings) {
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2) + '\n');
}

function coerce(value) {
  if (value === 'null') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

class Prompt {
  constructor() {
    this.rl = createInterface({ input: process.stdin, output: process.stdout });
  }
  question(q, def) {
    return new Promise((resolve) => {
      const suffix = (def !== undefined && def !== null) ? ' [' + def + ']: ' : ': ';
      this.rl.question(q + suffix, (ans) => resolve(ans.trim()));
    });
  }
  close() {
    this.rl.close();
  }
}

function saveDevices(devices) {
  fs.writeFileSync(DEVICES_PATH, JSON.stringify(devices, null, 2) + '\n');
}

// Промпт выбора устройства: показывает список доступных устройств
// (для данного типа) и принимает 'auto', id или имя.
function promptDevice(prompt, question, kind, devices, current) {
  const list = kind === 'input' ? listInputs(devices) : listOutputs(devices);
  console.log(question + ':');
  if (list.length === 0) {
    console.log('  (список пуст — выберите "auto")');
  }
  for (const d of list) {
    console.log('  ' + d.id + ' — ' + d.name);
  }
  let def = 'auto';
  if (current) {
    def = (current.id !== undefined) ? String(current.id) : String(current);
  }
  return prompt.question('Введите id, имя или auto:', def).then((ans) => {
    if (!ans) ans = def;
    if (ans === 'auto') return null;
    if (/^\d+$/.test(ans)) return Number(ans);
    return ans;
  });
}

// Вариант promptDevice для мастера: если список устройств пуст,
// предлагает ввести имя нового микрофона/динамика (создаёт запись в devices.json).
async function promptDeviceWizard(prompt, question, kind, devices, current) {
  const list = kind === 'input' ? listInputs(devices) : listOutputs(devices);
  if (list.length === 0) {
    console.log(question + ':');
    console.log('  (список пуст)');
    console.log('  Введите имя устройства (или нажмите Enter для "auto"):');
    const ans = await prompt.question('Имя устройства:', '');
    if (ans === '') return null;
    const maxId = list.reduce(function (m, d) { return Math.max(m, d.id); }, -1);
    const newDevice = { id: maxId + 1, name: ans };
    if (kind === 'input') devices.inputs.push(newDevice); else devices.outputs.push(newDevice);
    saveDevices(devices);
    console.log('Добавлено устройство: ' + newDevice.id + ' — ' + newDevice.name);
    return newDevice.id;
  }
  return promptDevice(prompt, question, kind, devices, current);
}

// Вопрос с значением по умолчанию: пустой ввод -> default.
async function askOrDefault(prompt, question, def) {
  const ans = await prompt.question(question, def);
  return (ans.length > 0) ? ans : def;
}

async function runWizard() {
  const current = loadRawSettings();
  const prompt = new Prompt();

  const name = await askOrDefault(prompt, 'Имя ассистента', (current.name) || 'Кику');
  const wakeWord = await askOrDefault(prompt, 'Wake word', (current.wakeWord) || 'Кику');
  const lang = await askOrDefault(prompt, 'Язык (lang)', (current.lang) || 'ru-RU');

  const devices = loadDevices();
  const input = await promptDeviceWizard(prompt, 'Микрофон (input)', 'input', devices, current.devices && current.devices.input);
  const output = await promptDeviceWizard(prompt, 'Динамики (output)', 'output', devices, current.devices && current.devices.output);

  const sttProvider = await askOrDefault(prompt, 'STT provider', (current.stt && current.stt.provider) || 'whisper.cpp');
  const sttModel = await askOrDefault(prompt, 'STT model (путь к whisper.cpp)', (current.stt && current.stt.model) || 'models/whisper.cpp');
  const ttsProvider = await askOrDefault(prompt, 'TTS provider', (current.tts && current.tts.provider) || 'piper');
  const ttsVoice = await askOrDefault(prompt, 'TTS voice (путь к женскому голосу)', (current.tts && current.tts.voice) || 'models/piper/ru-RU/female');
  const llmProvider = await askOrDefault(prompt, 'LLM provider', (current.llm && current.llm.provider) || 'ollama');
  const llmModel = await askOrDefault(prompt, 'LLM model (Ollama/llama.cpp)', (current.llm && current.llm.model) || 'qwen2.5:7b');

  const settings = {
    name: name,
    wakeWord: wakeWord,
    lang: lang,
    devices: { input: input, output: output },
    stt: { provider: sttProvider, model: sttModel },
    tts: { provider: ttsProvider, voice: ttsVoice },
    llm: { provider: llmProvider, model: llmModel }
  };
  saveSettings(settings);
  prompt.close();

  // Проверяем, что сохранённый конфиг проходит валидацию.
  const cfg = loadConfig();
  console.log('Настройки сохранены и прошли валидацию.');
  console.log(JSON.stringify(cfg, null, 2));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.print) {
    const cfg = loadConfig();
    console.log(JSON.stringify(cfg, null, 2));
    return;
  }

  if (args.set.length > 0) {
    const settings = loadRawSettings();
    for (const kv of args.set) {
      const eq = kv.indexOf('=');
      if (eq === -1) throw new Error('Формат --set: key=value, например --set devices.input=0');
      setByPath(settings, kv.slice(0, eq), coerce(kv.slice(eq + 1)));
    }
    saveSettings(settings);
    const cfg = loadConfig();
    console.log('Настройки обновлены.');
    console.log(JSON.stringify(cfg, null, 2));
    return;
  }

  await runWizard();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { main: main, parseArgs: parseArgs };
