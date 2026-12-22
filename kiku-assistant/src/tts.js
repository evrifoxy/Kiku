'use strict';

/**
 * TTS — синтез женского голоса через Piper.
 *
 * Контракт:
 *   const speaker = createSpeaker({ voice });
 *   const audio = await speaker.synthesize('Привет'); // audio buffer (WAV)
 */
function createSpeaker(options) {
  const voice = options && options.voice;
  if (!voice) {
    throw new Error('Для TTS нужна голос: voice');
  }
  return {
    voice: voice,
    synthesize: function (text) {
      // TODO: реализовать через Piper (женская голоса), возвращая аудио для вывода на динамики
    }
  };
}

module.exports = { createSpeaker: createSpeaker };
