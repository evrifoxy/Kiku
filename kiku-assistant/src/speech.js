'use strict';

/**
 * Офлайн-распознавание речи (STT) для главного процесса.
 *
 * Используется sherpa-onnx (ONNX Runtime) + модель Vosk Small Russian (Zipformer2)
 * + Silero VAD. Renderer присылает Float32 PCM-чанки 16 кГц (по 512 сэмплов),
 * модуль режет поток на речевые сегменты и возвращает распознанный текст.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MODEL_DIR = path.join(ROOT, 'models', 'stt-vosk-small-ru');
const VAD_MODEL = path.join(ROOT, 'models', 'silero_vad.onnx');
const SAMPLE_RATE = 16000;
const VAD_WINDOW = 512;

let sherpa = null;
let recognizer = null;
let vad = null;
let ready = false;
let loadError = null;
let pending = new Float32Array(0);

function modelFiles() {
  return {
    encoder: path.join(MODEL_DIR, 'am', 'encoder.int8.onnx'),
    decoder: path.join(MODEL_DIR, 'am', 'decoder.int8.onnx'),
    joiner: path.join(MODEL_DIR, 'am', 'joiner.int8.onnx'),
    tokens: path.join(MODEL_DIR, 'lang', 'tokens.txt'),
    vad: VAD_MODEL
  };
}

function ensureReady() {
  if (ready) return { ok: true };
  if (loadError) throw loadError;

  try {
    const files = modelFiles();
    for (const key of Object.keys(files)) {
      if (!fs.existsSync(files[key])) {
        throw new Error('Не найден файл модели распознавания: ' + path.relative(ROOT, files[key]));
      }
    }
    if (!sherpa) sherpa = require('sherpa-onnx-node');

    recognizer = new sherpa.OfflineRecognizer({
      featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
      modelConfig: {
        transducer: {
          encoder: files.encoder,
          decoder: files.decoder,
          joiner: files.joiner
        },
        tokens: files.tokens,
        numThreads: 2,
        provider: 'cpu',
        debug: 0
      },
      decodingMethod: 'greedy_search'
    });

    vad = new sherpa.Vad(
      {
        sileroVad: {
          model: files.vad,
          threshold: 0.45,
          minSilenceDuration: 0.35,
          minSpeechDuration: 0.25,
          windowSize: VAD_WINDOW,
          maxSpeechDuration: 15
        },
        sampleRate: SAMPLE_RATE,
        numThreads: 1,
        provider: 'cpu',
        debug: 0
      },
      30
    );

    ready = true;
    pending = new Float32Array(0);
    return { ok: true };
  } catch (err) {
    loadError = err;
    ready = false;
    throw err;
  }
}

function isReady() {
  return ready;
}

function reset() {
  pending = new Float32Array(0);
  if (vad) {
    try { vad.reset(); } catch (err) { /* ignore */ }
  }
}

function decodeSegment(samples) {
  if (!samples || samples.length < SAMPLE_RATE * 0.15) return '';
  try {
    const stream = recognizer.createStream();
    stream.acceptWaveform({ samples: samples, sampleRate: SAMPLE_RATE });
    recognizer.decode(stream);
    const result = recognizer.getResult(stream);
    return String((result && result.text) || '').replace(/\s+/g, ' ').trim();
  } catch (err) {
    return '';
  }
}

// Принимает Float32Array с частотой 16 кГц. Возвращает массив распознанных фраз
// (обычно 0 или 1), готовых после завершения речевого сегмента.
function feed(input) {
  if (!ready || !input || !input.length) return [];
  const samples = input instanceof Float32Array ? input : new Float32Array(input);
  if (!samples.length) return [];

  const merged = new Float32Array(pending.length + samples.length);
  merged.set(pending, 0);
  merged.set(samples, pending.length);

  let offset = 0;
  const texts = [];
  while (merged.length - offset >= VAD_WINDOW) {
    const frame = merged.subarray(offset, offset + VAD_WINDOW);
    offset += VAD_WINDOW;
    try {
      vad.acceptWaveform(frame);
    } catch (err) {
      continue;
    }
    while (!vad.isEmpty()) {
      let segment = null;
      try {
        segment = vad.front();
      } catch (err) {
        break;
      }
      const text = segment ? decodeSegment(segment.samples) : '';
      try { vad.pop(); } catch (err) { /* ignore */ }
      if (text) texts.push(text);
    }
  }
  pending = merged.slice(offset);
  return texts;
}

function getStatus() {
  if (ready) return { ready: true };
  return { ready: false, error: loadError ? loadError.message : null };
}

module.exports = {
  ensureReady: ensureReady,
  isReady: isReady,
  reset: reset,
  feed: feed,
  getStatus: getStatus,
  SAMPLE_RATE: SAMPLE_RATE,
  VAD_WINDOW: VAD_WINDOW
};
