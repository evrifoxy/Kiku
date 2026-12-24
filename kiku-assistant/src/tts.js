'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const AUDIO_DIR = path.join(ROOT, 'audio');
const SPEAK_SCRIPT = path.join(ROOT, 'scripts', 'speak.ps1');
const PIPER_MODEL_DIR = path.join(ROOT, 'models', 'tts-piper-ru_RU-irina-medium-int8');
const PIPER_MODEL = path.join(PIPER_MODEL_DIR, 'ru_RU-irina-medium.onnx');
const PIPER_TOKENS = path.join(PIPER_MODEL_DIR, 'tokens.txt');
const MAX_TTS_CHARS = 1200;
const KEEP_TTS_MS = 10 * 60 * 1000;
const DEFAULT_PRESET = 'anime';

// Пресеты голоса Кику. Офлайн-нейроголос Piper (ru_RU-irina-medium-int8) сам по себе
// звучит как взрослая женщина; чтобы получить более юный «аниме» тембр, синтезируем
// с пониженной скоростью и повышаем тон/форманты ресемплингом (ratio > 1).
const VOICE_PRESETS = {
  anime: {
    id: 'anime',
    label: 'Аниме',
    ratio: 1.24,
    hint: 'Звонкий высокий тембр (+24% к тону и формантам)'
  },
  soft: {
    id: 'soft',
    label: 'Мягкий',
    ratio: 1.12,
    hint: 'Нежный женственный тембр, чуть выше обычного (+12%)'
  },
  natural: {
    id: 'natural',
    label: 'Натуральный',
    ratio: 1.0,
    hint: 'Базовый нейроголос без сдвига тона'
  }
};

let seq = 0;
let enginePromise = null;
let queue = Promise.resolve();

function resolvePreset(presetId) {
  const id = String(presetId || '').trim().toLowerCase();
  return VOICE_PRESETS[id] || VOICE_PRESETS[DEFAULT_PRESET];
}

function cleanupOld() {
  try {
    if (!fs.existsSync(AUDIO_DIR)) return;
    const now = Date.now();
    for (const name of fs.readdirSync(AUDIO_DIR)) {
      if (!/^tts-.*\.(wav|txt)$/i.test(name)) continue;
      const file = path.join(AUDIO_DIR, name);
      try {
        if (now - fs.statSync(file).mtimeMs > KEEP_TTS_MS) fs.unlinkSync(file);
      } catch (err) {
        // ignore
      }
    }
  } catch (err) {
    // ignore
  }
}

// Ленивая загрузка офлайн-движка Piper (sherpa-onnx + piper-phonemize).
// Экземпляр переиспользуется между репликами, чтобы не читать модель каждый раз.
function getPiperEngine() {
  if (!enginePromise) {
    enginePromise = (async function () {
      const sherpa = require('sherpa-onnx-node');
      const piper = require('piper-phonemize-node');
      if (!fs.existsSync(PIPER_MODEL) || !fs.existsSync(PIPER_TOKENS)) {
        throw new Error('модель голоса Piper не найдена в models/tts-piper-ru_RU-irina-medium-int8');
      }
      const config = {
        model: {
          vits: {
            model: PIPER_MODEL,
            tokens: PIPER_TOKENS,
            noiseScale: 0.5,
            noiseScaleW: 0.333
          },
          debug: false,
          numThreads: 2,
          provider: 'cpu'
        },
        maxNumSentences: 1
      };
      let tts;
      try {
        tts = await sherpa.OfflineTts.createAsync(config);
      } catch (asyncErr) {
        tts = new sherpa.OfflineTts(config);
      }
      return { sherpa, piper, tts };
    })().catch(function (err) {
      enginePromise = null;
      throw err;
    });
  }
  return enginePromise;
}

// Изменение высоты тона и формантов через кубический ресемплинг:
// выход короче в ratio раз, поэтому тон и форматы повышаются в ratio раз.
function resamplePitch(samples, ratio) {
  if (!(ratio > 0) || Math.abs(ratio - 1) < 1e-6) return samples;
  const outLen = Math.floor(samples.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i1 = Math.floor(pos);
    const t = pos - i1;
    const p1 = Math.min(samples.length - 1, i1);
    const x0 = samples[Math.max(0, i1 - 1)];
    const x1 = samples[p1];
    const x2 = samples[Math.min(samples.length - 1, i1 + 1)];
    const x3 = samples[Math.min(samples.length - 1, i1 + 2)];
    const a = -0.5 * x0 + 1.5 * x1 - 1.5 * x2 + 0.5 * x3;
    const b = x0 - 2.5 * x1 + 2 * x2 - 0.5 * x3;
    const c = -0.5 * x0 + 0.5 * x2;
    out[i] = ((a * t + b) * t + c) * t + x1;
  }
  return out;
}

function normalize(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    if (v > peak) peak = v;
  }
  if (peak < 1e-6) return samples;
  const gain = Math.min(4, 0.92 / peak);
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}

function readResult(wavFile, extra) {
  const size = fs.existsSync(wavFile) ? fs.statSync(wavFile).size : 0;
  if (size < 200) return { ok: false, error: 'Синтез речи не создал аудиофайл' };
  return Object.assign({
    ok: true,
    url: '../audio/' + path.basename(wavFile),
    file: wavFile,
    size: size
  }, extra || {});
}

// Резервный синтез через встроенный женский русский голос Windows (SAPI)
// вызывается внутри doSynthesize, если Piper недоступен.
function runSapiScript(textFile, wavFile) {
  return new Promise(function (resolve, reject) {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy', 'Bypass',
        '-File', SPEAK_SCRIPT,
        '-TextFile', textFile,
        '-OutFile', wavFile
      ],
      { windowsHide: true, timeout: 45000, encoding: 'utf8' },
      function (err, stdout, stderr) {
        if (err) {
          const detail = String(stderr || stdout || err.message || '').trim().split(/\r?\n/).slice(-3).join(' ');
          reject(new Error(detail || err.message));
          return;
        }
        resolve();
      }
    );
  });
}

async function doSynthesize(text, presetId) {
  const clean = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!clean) return { ok: false, error: 'Пустой текст для озвучки' };
  const clipped = clean.slice(0, MAX_TTS_CHARS);
  const preset = resolvePreset(presetId);

  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  cleanupOld();

  const id = Date.now() + '-' + (++seq);
  const textFile = path.join(AUDIO_DIR, 'tts-' + id + '.txt');
  const wavFile = path.join(AUDIO_DIR, 'tts-' + id + '.wav');

  try {
    fs.writeFileSync(textFile, clipped, 'utf8');
  } catch (err) {
    return { ok: false, error: 'Не удалось подготовить озвучку: ' + err.message };
  }

  try {
    let piperError = null;
    try {
      const engine = await getPiperEngine();
      const voice = engine.tts.lang || 'ru';
      const rawPhonemes = engine.piper.phonemize(clipped, voice);
      const codepoints = Array.isArray(rawPhonemes)
        ? rawPhonemes.filter(function (s) { return s && s.length; })
        : [];
      if (!codepoints.length) throw new Error('не удалось разбить текст на фонемы');

      const speed = preset.ratio > 1 ? 1 / preset.ratio : 1.0;
      const audio = await engine.tts.generateAsync({
        text: '',
        sid: 0,
        speed: speed,
        enableExternalBuffer: false,
        generationConfig: new engine.sherpa.GenerationConfig({
          phonemeCodepoints: codepoints,
          sid: 0,
          speed: speed,
          silenceScale: 0.2
        })
      });
      if (!audio || !audio.samples || !audio.samples.length) {
        throw new Error('модель вернула пустое аудио');
      }
      let samples = Float32Array.from(audio.samples);
      if (preset.ratio !== 1.0) samples = resamplePitch(samples, preset.ratio);
      normalize(samples);
      engine.sherpa.writeWave(wavFile, { samples: samples, sampleRate: audio.sampleRate });
      const result = readResult(wavFile, {
        engine: 'piper',
        preset: preset.id,
        voice: 'ru_RU-irina-medium-int8'
      });
      if (!result.ok) throw new Error(result.error);
      return result;
    } catch (err) {
      piperError = err;
    }

    try {
      await runSapiScript(textFile, wavFile);
      const result = readResult(wavFile, {
        engine: 'sapi',
        preset: preset.id,
        voice: 'sapi-ru-female'
      });
      if (!result.ok) throw new Error(result.error);
      return result;
    } catch (sapiErr) {
      try { if (fs.existsSync(wavFile)) fs.unlinkSync(wavFile); } catch (err) { /* ignore */ }
      const piperMessage = String((piperError && piperError.message) || piperError || '').trim();
      const sapiMessage = String((sapiErr && sapiErr.message) || sapiErr || '').trim();
      return {
        ok: false,
        error: 'Ошибка синтеза речи: ' + (sapiMessage || piperMessage || 'неизвестная ошибка') +
          (piperMessage && sapiMessage ? ' (Piper: ' + piperMessage + ')' : '')
      };
    }
  } finally {
    try { fs.unlinkSync(textFile); } catch (err) { /* ignore */ }
  }
}

// Синтез речи в WAV-файл. Запросы выполняются последовательно, чтобы не нагружать движок.
function synthesize(text, presetId) {
  const job = queue.then(function () { return doSynthesize(text, presetId); });
  queue = job.then(function () {}, function () {});
  return job;
}

module.exports = {
  synthesize: synthesize,
  cleanupOld: cleanupOld,
  resolvePreset: resolvePreset,
  VOICE_PRESETS: VOICE_PRESETS,
  DEFAULT_PRESET: DEFAULT_PRESET
};
