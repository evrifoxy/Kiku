'use strict';

/**
 * Оркестрация пайплайна:
 *   wake -> capture -> stt -> llm -> tts -> output
 *
 * Контракт:
 *   const brain = createBrain({ config, devices, wake, capture, stt, llm, tts });
 *   brain.run(); // или brain.handleCommand(text)
 */
function createBrain(options) {
  return {
    run: function () {
      // TODO: связать компоненты и обработать одну команду
    }
  };
}

module.exports = { createBrain: createBrain };
