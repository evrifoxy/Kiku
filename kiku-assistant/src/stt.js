'use strict';

/**
 * Speech-to-text (провайдер whisper.cpp).
 *
 * Контракт:
 *   const recognizer = createRecognizer({ model });
 *   recognizer.transcribe(audioBuffer); // Promise<string>
 */
function createRecognizer(options) {
  const model = options && options.model;
  if (!model) {
    throw new Error('Для STT нужна модель: model');
  }
  return {
    model: model,
    transcribe: function (audioBuffer) {
      // TODO: реализовать через whisper.cpp, возвращая Promise<string>
    }
  };
}

module.exports = { createRecognizer: createRecognizer };
