'use strict';

/**
 * Детектор wake word («Кику»).
 *
 * Контракт:
 *   const detector = createWakeDetector({ wakeWord, capture });
 *   detector.start();
 *   detector.stop();
 *   detector.waitForWake(); // Promise<void> — резолвится при обнаружении wake word
 *
 * capture — объект с методом on('data', cb) (поток аудио с микрофона).
 */
function createWakeDetector(options) {
  const wakeWord = options && options.wakeWord;
  const capture = options && options.capture;
  return {
    start: function () {
      // TODO: начать прослушивание микрофона через capture
    },
    stop: function () {
      // TODO: остановить прослушивание
    },
    waitForWake: function () {
      // TODO: реализовать ожидание обнаружения wake word
      return new Promise(function () {});
    }
  };
}

module.exports = { createWakeDetector: createWakeDetector };
