'use strict';

const { loadConfig } = require('./config');
const { getSelectedDevices } = require('./devices');

function main() {
  const config = loadConfig();
  console.log('Ассистент: ' + config.name);
  console.log('Wake word: ' + config.wakeWord);

  let input = null;
  let output = null;
  try {
    const selected = getSelectedDevices(config);
    input = selected.input;
    output = selected.output;
  } catch (err) {
    console.warn('Не удалось выбрать устройства: ' + err.message);
  }
  console.log('Микрофон: ' + (input ? input.name : 'не выбран'));
  console.log('Динамики: ' + (output ? output.name : 'не выбран'));

  // TODO: создать компоненты (wake, capture, stt, llm, tts) и запустить brain.
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { main: main };
