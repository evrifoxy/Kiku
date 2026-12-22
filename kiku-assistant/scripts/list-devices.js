'use strict';

const { loadDevices, listInputs, listOutputs } = require('../src/devices');

const devices = loadDevices();

console.log('Микрофоны (input):');
if (listInputs(devices).length === 0) {
  console.log('  (список пуст — заполните config/devices.json)');
}
for (const d of listInputs(devices)) {
  console.log(' - id=' + d.id + ', name=' + d.name);
}
console.log('Динамики (output):');
if (listOutputs(devices).length === 0) {
  console.log('  (список пуст — заполните config/devices.json)');
}
for (const d of listOutputs(devices)) {
  console.log(' - id=' + d.id + ', name=' + d.name);
}
