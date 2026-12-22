'use strict';

/**
 * Захват аудио с выбранного микрофона.
 *
 * Контракт:
 *   const capture = createCapture({ deviceId, backend });
 *   capture.start();
 *   capture.stop();
 *   capture.on('data', function (chunk) { ... });
 *
 * backend — объект с методами start(), stop() и on(event, cb).
 * deviceId — id микрофона (см. config/devices.json).
 */
function createCapture(options) {
  const deviceId = options && options.deviceId;
  const backend = options && options.backend;
  if (!backend || typeof backend.start !== 'function') {
    throw new Error('Для захвата аудио нужен backend (адаптер микрофона)');
  }
  return {
    deviceId: deviceId,
    start: function () { return backend.start(); },
    stop: function () { return backend.stop(); },
    on: function (event, cb) { return backend.on(event, cb); }
  };
}

module.exports = { createCapture: createCapture };
