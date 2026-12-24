'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, spawn } = require('child_process');
const { shell } = require('electron');

const ROOT = path.join(__dirname, '..');
const ACTION_SCRIPT = path.join(ROOT, 'scripts', 'system-action.ps1');
const NOTES_PATH = path.join(ROOT, 'notes.md');

const HELP_TEXT = [
  'Я умею:',
  '• открывать приложения, сайты и папки: «открой блокнот», «открой ютуб», «открой загрузки»;',
  '• искать в интернете: «найди рецепт борща»;',
  '• включать музыку и видео: «включи песню ...»;',
  '• управлять звуком и медиа: «громче», «тише», «выключи звук», «пауза», «следующий трек»;',
  '• отвечать на вопросы и рассказывать факты — локальный бесплатный ИИ (Ollama), например: «расскажи интересный факт о космосе»;',
  '• подсказывать время и дату: «который час»;',
  '• делать скриншот, блокировать экран, очищать корзину, показывать рабочий стол;',
  '• считать: «посчитай 15 умножить на 3»;',
  '• записывать заметки: «запиши заметку ...»;',
  '• озвучивать ответы и выполнять голосовые команды;',
  '• выключать и перезагружать компьютер (отмена — словом «отмена»).'
].join('\n');

const KNOWN_APPS = {
  'блокнот': { exe: 'notepad.exe', label: 'Блокнот' },
  'notepad': { exe: 'notepad.exe', label: 'Блокнот' },
  'калькулятор': { exe: 'calc.exe', label: 'Калькулятор' },
  'calculator': { exe: 'calc.exe', label: 'Калькулятор' },
  'проводник': { exe: 'explorer.exe', label: 'Проводник' },
  'паинт': { exe: 'mspaint.exe', label: 'Paint' },
  'paint': { exe: 'mspaint.exe', label: 'Paint' },
  'командная строка': { exe: 'cmd.exe', label: 'Командная строка' },
  'терминал': { exe: 'powershell.exe', label: 'Терминал' },
  'powershell': { exe: 'powershell.exe', label: 'PowerShell' },
  'настройки': { uri: 'ms-settings:', label: 'Настройки' },
  'параметры': { uri: 'ms-settings:', label: 'Параметры' },
  'диспетчер задач': { exe: 'taskmgr.exe', label: 'Диспетчер задач' },
  'панель управления': { exe: 'control.exe', label: 'Панель управления' },
  'ножницы': { exe: 'snippingtool.exe', label: 'Ножницы' }
};

const SEARCH_ALIASES = {
  'телеграм': 'Telegram',
  'телеграмм': 'Telegram',
  'телега': 'Telegram',
  'telegram': 'Telegram',
  'стим': 'Steam',
  'steam': 'Steam',
  'дискорд': 'Discord',
  'discord': 'Discord',
  'хром': 'Google Chrome',
  'chrome': 'Google Chrome',
  'гугл хром': 'Google Chrome',
  'google chrome': 'Google Chrome',
  'браузер': 'Microsoft Edge',
  'edge': 'Microsoft Edge',
  'опера': 'Opera',
  'opera': 'Opera',
  'файрфокс': 'Firefox',
  'фаерфокс': 'Firefox',
  'firefox': 'Firefox',
  'ворд': 'Word',
  'word': 'Word',
  'эксель': 'Excel',
  'excel': 'Excel',
  'поверпоинт': 'PowerPoint',
  'powerpoint': 'PowerPoint',
  'спотифай': 'Spotify',
  'spotify': 'Spotify',
  'фотошоп': 'Photoshop',
  'photoshop': 'Photoshop',
  'винрар': 'WinRAR',
  'winrar': 'WinRAR',
  'зум': 'Zoom',
  'zoom': 'Zoom',
  'обс': 'OBS Studio',
  'obs': 'OBS Studio',
  'яндекс музыка': 'Yandex Music',
  'яндекс браузер': 'Yandex',
  'телеграм десктоп': 'Telegram'
};

const SITES = {
  'ютуб': { url: 'https://www.youtube.com', label: 'Ютуб' },
  'youtube': { url: 'https://www.youtube.com', label: 'YouTube' },
  'вк': { url: 'https://vk.com', label: 'ВКонтакте' },
  'вконтакте': { url: 'https://vk.com', label: 'ВКонтакте' },
  'vk': { url: 'https://vk.com', label: 'ВКонтакте' },
  'телеграм веб': { url: 'https://web.telegram.org/', label: 'Telegram Web' },
  'веб телеграм': { url: 'https://web.telegram.org/', label: 'Telegram Web' },
  'ватсап': { url: 'https://web.whatsapp.com/', label: 'WhatsApp Web' },
  'whatsapp': { url: 'https://web.whatsapp.com/', label: 'WhatsApp Web' },
  'яндекс': { url: 'https://ya.ru', label: 'Яндекс' },
  'yandex': { url: 'https://ya.ru', label: 'Яндекс' },
  'гугл': { url: 'https://www.google.com', label: 'Google' },
  'google': { url: 'https://www.google.com', label: 'Google' },
  'почта': { url: 'https://mail.yandex.ru', label: 'Почта' },
  'яндекс почта': { url: 'https://mail.yandex.ru', label: 'Яндекс Почта' },
  'gmail': { url: 'https://mail.google.com', label: 'Gmail' },
  'госуслуги': { url: 'https://www.gosuslugi.ru', label: 'Госуслуги' },
  'википедия': { url: 'https://ru.wikipedia.org', label: 'Википедия' },
  'wikipedia': { url: 'https://ru.wikipedia.org', label: 'Википедия' },
  'хабр': { url: 'https://habr.com', label: 'Хабр' },
  'кинопоиск': { url: 'https://www.kinopoisk.ru', label: 'Кинопоиск' },
  'тикток': { url: 'https://www.tiktok.com', label: 'TikTok' },
  'tiktok': { url: 'https://www.tiktok.com', label: 'TikTok' },
  'инстаграм': { url: 'https://www.instagram.com', label: 'Instagram' },
  'instagram': { url: 'https://www.instagram.com', label: 'Instagram' },
  'твиттер': { url: 'https://x.com', label: 'X (Twitter)' },
  'twitter': { url: 'https://x.com', label: 'X (Twitter)' },
  'github': { url: 'https://github.com', label: 'GitHub' },
  'гитхаб': { url: 'https://github.com', label: 'GitHub' },
  'авито': { url: 'https://www.avito.ru', label: 'Авито' },
  'озон': { url: 'https://www.ozon.ru', label: 'Ozon' },
  'ozon': { url: 'https://www.ozon.ru', label: 'Ozon' },
  'вайлдберриз': { url: 'https://www.wildberries.ru', label: 'Wildberries' },
  'wildberries': { url: 'https://www.wildberries.ru', label: 'Wildberries' },
  'погода': { url: 'https://yandex.ru/pogoda/', label: 'Погода' },
  'карты': { url: 'https://yandex.ru/maps/', label: 'Карты' },
  'яндекс карты': { url: 'https://yandex.ru/maps/', label: 'Яндекс Карты' },
  'яндекс музыка': { url: 'https://music.yandex.ru', label: 'Яндекс Музыка' },
  'яндекс музыку': { url: 'https://music.yandex.ru', label: 'Яндекс Музыка' }
};

const FOLDERS = {
  'загрузки': 'Downloads',
  'документы': 'Documents',
  'рабочий стол': 'Desktop',
  'картинки': 'Pictures',
  'изображения': 'Pictures',
  'фото': 'Pictures',
  'музыка': 'Music',
  'музыку': 'Music',
  'видео': 'Videos',
  'видеоролики': 'Videos',
  'домашняя папка': '',
  'домашнюю папку': '',
  'пользователь': ''
};

const CLOSE_PROCESSES = {
  'блокнот': ['notepad'],
  'калькулятор': ['CalculatorApp', 'Calculator', 'calc'],
  'хром': ['chrome'],
  'google chrome': ['chrome'],
  'гугл хром': ['chrome'],
  'браузер': ['msedge'],
  'edge': ['msedge'],
  'опера': ['opera'],
  'файрфокс': ['firefox'],
  'фаерфокс': ['firefox'],
  'firefox': ['firefox'],
  'телеграм': ['Telegram'],
  'телеграмм': ['Telegram'],
  'telegram': ['Telegram'],
  'стим': ['steam'],
  'steam': ['steam'],
  'дискорд': ['Discord'],
  'discord': ['Discord'],
  'ворд': ['WINWORD'],
  'word': ['WINWORD'],
  'эксель': ['EXCEL'],
  'excel': ['EXCEL'],
  'проводник': ['explorer'],
  'спотифай': ['Spotify'],
  'spotify': ['Spotify'],
  'яндекс браузер': ['browser'],
  'зум': ['Zoom'],
  'zoom': ['Zoom'],
  'обс': ['obs64'],
  'obs': ['obs64']
};

function normalize(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function ok(reply, action) {
  return { ok: true, reply: reply, action: action || null };
}

function fail(reply, action) {
  return { ok: false, reply: reply, action: action || null };
}

function runSystemAction(action, extraArgs) {
  const args = [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', ACTION_SCRIPT, '-Action', action
  ].concat(extraArgs || []);
  return new Promise(function (resolve) {
    execFile('powershell.exe', args, { windowsHide: true, timeout: 30000, encoding: 'utf8' }, function (err, stdout, stderr) {
      let code = 0;
      if (err) code = typeof err.code === 'number' ? err.code : 1;
      resolve({ code: code, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function spawnDetached(exe, args) {
  return new Promise(function (resolve) {
    try {
      const child = spawn(exe, args || [], { detached: true, stdio: 'ignore', windowsHide: false });
      let settled = false;
      child.once('error', function (err) {
        if (!settled) { settled = true; resolve({ ok: false, error: err.message }); }
      });
      child.once('spawn', function () {
        if (!settled) { settled = true; child.unref(); resolve({ ok: true }); }
      });
    } catch (err) {
      resolve({ ok: false, error: err.message });
    }
  });
}

function runShutdown(args) {
  return new Promise(function (resolve) {
    execFile('shutdown.exe', args, { windowsHide: true, timeout: 15000 }, function (err) {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0 });
    });
  });
}

async function openUrl(url) {
  try {
    await shell.openExternal(url);
    return true;
  } catch (err) {
    return false;
  }
}

async function doSearch(query, prefix) {
  const q = String(query || '').trim().replace(/[.!?]+$/, '');
  if (!q) return fail('Что именно найти?');
  const opened = await openUrl('https://yandex.ru/search/?text=' + encodeURIComponent(q));
  if (!opened) return fail('Не удалось открыть браузер для поиска.');
  return ok((prefix || 'Ищу') + ': ' + q + '.', 'search');
}

function timeReply() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return 'Сейчас ' + hh + ':' + mm + '.';
}

function dateReply() {
  const d = new Date();
  const dateStr = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  const week = d.toLocaleDateString('ru-RU', { weekday: 'long' });
  return 'Сегодня ' + dateStr + ', ' + week + '.';
}

function formatNumber(value) {
  const rounded = Math.round(value * 1e9) / 1e9;
  return String(rounded).replace('.', ',');
}

function calculate(input) {
  let s = String(input || '').toLowerCase().replace(/ё/g, 'е');
  const unitWords = {
    'один': 1, 'одна': 1, 'два': 2, 'две': 2, 'три': 3, 'четыре': 4,
    'пять': 5, 'шесть': 6, 'семь': 7, 'восемь': 8, 'девять': 9
  };
  const tensWords = {
    'двадцать': 20, 'тридцать': 30, 'сорок': 40, 'пятьдесят': 50,
    'шестьдесят': 60, 'семьдесят': 70, 'восемьдесят': 80, 'девяносто': 90
  };
  const allNumbers = {
    'ноль': 0, 'один': 1, 'одна': 1, 'два': 2, 'две': 2, 'три': 3, 'четыре': 4,
    'пять': 5, 'шесть': 6, 'семь': 7, 'восемь': 8, 'девять': 9, 'десять': 10,
    'одиннадцать': 11, 'двенадцать': 12, 'тринадцать': 13, 'четырнадцать': 14,
    'пятнадцать': 15, 'шестнадцать': 16, 'семнадцать': 17, 'восемнадцать': 18,
    'девятнадцать': 19, 'двадцать': 20, 'тридцать': 30, 'сорок': 40,
    'пятьдесят': 50, 'шестьдесят': 60, 'семьдесят': 70, 'восемьдесят': 80,
    'девяносто': 90, 'сто': 100
  };

  // Составные числительные: «двадцать пять» -> 25.
  for (const ten of Object.keys(tensWords)) {
    for (const unit of Object.keys(unitWords)) {
      const re = new RegExp('(^|[^а-яa-z])' + ten + '\\s+' + unit + '(?=$|[^а-яa-z])', 'g');
      s = s.replace(re, function (m, pre) { return pre + (tensWords[ten] + unitWords[unit]); });
    }
  }
  for (const word of Object.keys(allNumbers)) {
    const re = new RegExp('(^|[^а-яa-z])' + word + '(?=$|[^а-яa-z])', 'g');
    s = s.replace(re, function (m, pre) { return pre + allNumbers[word]; });
  }

  const ops = [
    [/умножить\s+на/g, '*'], [/умножь\s+на/g, '*'], [/помножить\s+на/g, '*'],
    [/разделить\s+на/g, '/'], [/поделить\s+на/g, '/'], [/делить\s+на/g, '/'],
    [/умножить/g, '*'], [/умножь/g, '*'], [/помножить/g, '*'],
    [/разделить/g, '/'], [/поделить/g, '/'], [/делить/g, '/'],
    [/плюс/g, '+'], [/прибавить/g, '+'], [/минус/g, '-'], [/отнять/g, '-'], [/вычесть/g, '-']
  ];
  for (const pair of ops) s = s.replace(pair[0], pair[1]);

  s = s.replace(/равно/g, '').replace(/,/g, '.').replace(/\s+/g, '');
  if (!s || !/^[0-9+\-*/().]+$/.test(s) || !/[0-9]/.test(s)) return null;
  if (/[+\-*/.]+$/.test(s)) return null;
  try {
    const value = Function('"use strict"; return (' + s + ');')();
    if (typeof value !== 'number' || !isFinite(value)) return null;
    return value;
  } catch (err) {
    return null;
  }
}

function formatTimestamp(d) {
  const pad = function (n) { return String(n).padStart(2, '0'); };
  return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function appendNote(text) {
  const now = new Date();
  const prefix = fs.existsSync(NOTES_PATH) ? '' : '# Заметки Кику\n\n';
  fs.appendFileSync(NOTES_PATH, prefix + '- [' + formatTimestamp(now) + '] ' + text + '\n', 'utf8');
}

function readNotes() {
  if (!fs.existsSync(NOTES_PATH)) return [];
  const lines = fs.readFileSync(NOTES_PATH, 'utf8').split(/\r?\n/);
  const notes = [];
  for (const line of lines) {
    const m = line.match(/^- \[[^\]]+\]\s+(.+)$/);
    if (m) notes.push(m[1].trim());
  }
  return notes;
}

async function openTarget(rawTarget, opts) {
  const options = opts || {};
  const original = String(rawTarget || '').trim();
  let target = normalize(original);
  let siteHint = Boolean(options.site);
  let noun = '';

  const prefixMatch = original.match(/^(сайт|сайтик|приложение|программу|прогу|папку|страницу|вкладку)\s+(.+)$/i);
  if (prefixMatch) {
    noun = prefixMatch[1].toLowerCase();
    target = normalize(prefixMatch[2]);
    if (/^сайт/.test(noun)) siteHint = true;
  }
  target = target.replace(/^(?:мой|мою|мои|мое)\s+/, '').trim();
  if (!target) return null;

  // Папки
  if (!options.skipFolders && Object.prototype.hasOwnProperty.call(FOLDERS, target)) {
    const sub = FOLDERS[target];
    const dir = sub ? path.join(os.homedir(), sub) : os.homedir();
    try {
      fs.mkdirSync(dir, { recursive: true });
      await shell.openPath(dir);
      return ok('Открываю папку «' + target + '».', 'open-folder');
    } catch (err) {
      return fail('Не удалось открыть папку «' + target + '».');
    }
  }

  // Сайты из справочника
  const site = SITES[target];
  if (site) {
    const opened = await openUrl(site.url);
    if (!opened) return fail('Не удалось открыть браузер.');
    return ok('Открываю ' + site.label + '.', 'open-site');
  }

  // Явный URL или домен
  if (/^https?:\/\//i.test(original)) {
    const opened = await openUrl(original);
    if (!opened) return fail('Не удалось открыть браузер.');
    return ok('Открываю сайт.', 'open-site');
  }
  if (/^(?:[a-z0-9-]+\.)+[a-zа-я]{2,}(?:\/\S*)?$/i.test(target)) {
    const opened = await openUrl('https://' + target);
    if (!opened) return fail('Не удалось открыть браузер.');
    return ok('Открываю ' + target + '.', 'open-site');
  }

  // Известные системные приложения
  const app = KNOWN_APPS[target];
  if (app) {
    if (app.uri) {
      try {
        await shell.openExternal(app.uri);
        return ok('Открываю «' + app.label + '».', 'open-app');
      } catch (err) {
        return fail('Не удалось открыть «' + app.label + '».');
      }
    }
    const launched = await spawnDetached(app.exe, app.args || []);
    if (launched.ok) return ok('Открываю «' + app.label + '».', 'open-app');
    return fail('Не удалось запустить «' + app.label + '».');
  }

  // Поиск ярлыка в меню «Пуск» (любые установленные программы)
  const searchTerm = SEARCH_ALIASES[target] || target;
  const found = await runSystemAction('open-app', ['-Query', searchTerm]);
  if (found.code === 0) {
    const label = original.replace(/^(?:сайт|приложение|программу|прогу|папку)\s+/i, '');
    return ok('Открываю «' + label + '».', 'open-app');
  }

  // Если явно просили «сайт», но название неизвестно — ищем в Яндексе.
  if (siteHint) {
    const opened = await openUrl('https://yandex.ru/search/?text=' + encodeURIComponent(target));
    if (opened) return ok('Не знаю точный адрес, ищу «' + target + '» в Яндексе.', 'search');
  }
  return null;
}

async function execute(rawText) {
  const raw = String(rawText == null ? '' : rawText).trim().replace(/\s+/g, ' ');
  const norm = normalize(raw);
  if (!norm) return fail('Я вас не расслышала. Повторите, пожалуйста.');

  // Приветствия и small talk
  if (/^(привет|здравствуй|здравствуйте|доброе утро|добрый день|добрый вечер|хай|привет кику|кику привет)$/.test(norm)) {
    return ok('Привет! Я Кику, твой голосовой помощник. Чем могу помочь?');
  }
  if (/^(помощь|справка|что ты умеешь|что ты можешь|список команд|команды|покажи команды)$/.test(norm)) {
    return ok(HELP_TEXT);
  }
  if (/^(как дела|как ты|как настроение|как жизнь)$/.test(norm)) {
    return ok('Всё отлично! Я готова помогать.');
  }
  if (/^(спасибо|благодарю|спс)$/.test(norm)) {
    return ok('Пожалуйста! Обращайся.');
  }
  if (/^(как тебя зовут|кто ты|тебя как зовут|твое имя)$/.test(norm)) {
    return ok('Меня зовут Кику. Я твой голосовой помощник.');
  }
  if (/^(что ты делаешь|чем занимаешься)$/.test(norm)) {
    return ok('Слушаю тебя и жду команду.');
  }

  // Время и дата
  if (/^(который час|сколько времени|сколько сейчас времени|скажи время|время|текущее время)$/.test(norm) || norm.includes('который час')) {
    return ok(timeReply(), 'time');
  }
  if (/^(какое сегодня число|какая сегодня дата|какое число|какая дата|какой сегодня день|какой день недели|какой сегодня день недели|сегодняшняя дата|скажи дату|скажи число|дата|число)$/.test(norm)
    || norm.includes('какое сегодня число') || norm.includes('какая сегодня дата') || norm.includes('какой сегодня день')) {
    return ok(dateReply(), 'date');
  }

  // Отмена выключения/перезагрузки
  if (/^(отмена|отмени|отменить|отмени выключение|отмена выключения|отмени перезагрузку|отмена перезагрузки)$/.test(norm)) {
    const res = await runShutdown(['/a']);
    if (res.code === 0) return ok('Отменила завершение работы.', 'shutdown-cancel');
    return ok('Сейчас нечего отменять.', 'shutdown-cancel-none');
  }

  // Выключение и перезагрузка (с задержкой 30 секунд, отменяется словом «отмена»)
  if (/^(выключи|отключи) (компьютер|пк|ноутбук)$/.test(norm) || norm === 'заверши работу компьютера' || norm === 'выключи систему') {
    const res = await runShutdown(['/s', '/t', '30']);
    if (res.code === 0) return ok('Выключаю компьютер через 30 секунд. Чтобы отменить, скажите «отмена».', 'shutdown');
    return fail('Не удалось выключить компьютер.');
  }
  if (/^перезагрузи (компьютер|пк|ноутбук)$/.test(norm) || norm === 'перезагрузка компьютера' || norm === 'перезагрузи систему') {
    const res = await runShutdown(['/r', '/t', '30']);
    if (res.code === 0) return ok('Перезагружаю компьютер через 30 секунд. Чтобы отменить, скажите «отмена».', 'reboot');
    return fail('Не удалось перезагрузить компьютер.');
  }

  // Звук и медиа
  if (/^(выключи звук|отключи звук|выключи звук полностью|без звука|заглуши|mute)$/.test(norm)) {
    const res = await runSystemAction('mute');
    return res.code === 0 ? ok('Звук переключён.', 'mute') : fail('Не удалось переключить звук.');
  }
  if (/^(включи звук|верни звук|включи звук обратно)$/.test(norm)) {
    const res = await runSystemAction('mute');
    return res.code === 0 ? ok('Звук переключён.', 'mute') : fail('Не удалось переключить звук.');
  }
  if (/^(громче|сделай громче|увеличь громкость|прибавь звук|прибавь громкость|погромче)$/.test(norm)) {
    const res = await runSystemAction('volume_up');
    return res.code === 0 ? ok('Делаю громче.', 'volume-up') : fail('Не удалось изменить громкость.');
  }
  if (/^(тише|сделай тише|уменьши громкость|убавь звук|убавь громкость|потише)$/.test(norm)) {
    const res = await runSystemAction('volume_down');
    return res.code === 0 ? ok('Делаю тише.', 'volume-down') : fail('Не удалось изменить громкость.');
  }
  if (/^(пауза|поставь на паузу|поставь паузу|останови музыку|останови воспроизведение|стоп музыка)$/.test(norm)) {
    const res = await runSystemAction('play_pause');
    return res.code === 0 ? ok('Ставлю на паузу.', 'media-pause') : fail('Не удалось управлять воспроизведением.');
  }
  if (/^(продолжи|возобнови|сними с паузы|продолжи воспроизведение|плей)$/.test(norm)) {
    const res = await runSystemAction('play_pause');
    return res.code === 0 ? ok('Продолжаю воспроизведение.', 'media-play') : fail('Не удалось управлять воспроизведением.');
  }
  if (/^(следующий трек|следующая песня|следующая композиция|следующий|переключи трек|переключи песню|next)$/.test(norm)) {
    const res = await runSystemAction('next');
    return res.code === 0 ? ok('Включаю следующий трек.', 'media-next') : fail('Не удалось переключить трек.');
  }
  if (/^(предыдущий трек|предыдущая песня|предыдущая композиция|предыдущий|prev)$/.test(norm)) {
    const res = await runSystemAction('prev');
    return res.code === 0 ? ok('Включаю предыдущий трек.', 'media-prev') : fail('Не удалось переключить трек.');
  }

  // Рабочий стол, скриншот, блокировка, корзина
  if (/^(сверни все окна|сверни окна|покажи рабочий стол|сверни все)$/.test(norm)) {
    const res = await runSystemAction('show_desktop');
    return res.code === 0 ? ok('Сворачиваю окна.', 'show-desktop') : fail('Не удалось свернуть окна.');
  }
  if (/^(сделай скриншот|скриншот|сними экран|сделай снимок экрана|снимок экрана)$/.test(norm)) {
    const dir = path.join(os.homedir(), 'Pictures');
    const now = new Date();
    const pad = function (n) { return String(n).padStart(2, '0'); };
    const stamp = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' +
      pad(now.getHours()) + '-' + pad(now.getMinutes()) + '-' + pad(now.getSeconds());
    try { fs.mkdirSync(dir, { recursive: true }); } catch (err) { /* ignore */ }
    const file = path.join(dir, 'Kiku Screenshot ' + stamp + '.png');
    const res = await runSystemAction('screenshot', ['-Path', file]);
    if (res.code === 0 && fs.existsSync(file)) return ok('Скриншот сохранён в папку «Изображения».', 'screenshot');
    return fail('Не удалось сделать скриншот.');
  }
  if (/^(заблокируй компьютер|заблокируй экран|заблокируй пк|блокировка компьютера|блокировка экрана|заблокируй)$/.test(norm)) {
    const res = await runSystemAction('lock');
    return res.code === 0 ? ok('Блокирую компьютер.', 'lock') : fail('Не удалось заблокировать компьютер.');
  }
  if (/^(очисти корзину|очистить корзину|удали все из корзины|очистка корзины)$/.test(norm)) {
    const res = await runSystemAction('empty_recycle');
    return res.code === 0 ? ok('Корзина очищена.', 'empty-recycle') : fail('Не удалось очистить корзину.');
  }

  // Заметки
  let m = raw.match(/^(?:запиши(?:\s+заметку)?|запомни|напомни)\s+(.+)$/i);
  if (m) {
    const note = m[1].trim().replace(/[.!?]+$/, '');
    if (!note) return fail('Что именно записать?');
    try {
      appendNote(note);
      return ok('Записала в заметки.', 'note-add');
    } catch (err) {
      return fail('Не удалось сохранить заметку: ' + err.message);
    }
  }
  if (/^(прочитай заметки|покажи заметки|что в заметках|прочти заметки)$/.test(norm)) {
    const notes = readNotes();
    if (!notes.length) return ok('Заметок пока нет.', 'note-read');
    const last = notes.slice(-4).map(function (n, i) { return (i + 1) + '. ' + n + '.'; }).join(' ');
    return ok('Последние заметки: ' + last, 'note-read');
  }
  if (/^(открой заметки|открой мои заметки|открой файл заметок)$/.test(norm)) {
    try {
      if (!fs.existsSync(NOTES_PATH)) fs.writeFileSync(NOTES_PATH, '# Заметки Кику\n\n', 'utf8');
      await shell.openPath(NOTES_PATH);
      return ok('Открываю заметки.', 'note-open');
    } catch (err) {
      return fail('Не удалось открыть заметки.');
    }
  }

  // Калькулятор
  m = raw.match(/^(?:посчитай|вычисли|рассчитай|сколько будет)\s+(.+)$/i);
  if (m) {
    const value = calculate(m[1]);
    if (value !== null) return ok('Получается ' + formatNumber(value) + '.', 'math');
  }

  // Поиск в интернете (явные команды)
  m = raw.match(/^(?:найди(?:\s+в\s+интернете)?|поищи(?:\s+в\s+интернете)?|погугли|загугли|поиск)\s+(.+)$/i);
  if (m) {
    const q = normalize(m[1]);
    if (/^(?:в\s+)?(?:интернете|сети)$/.test(q)) return fail('Что именно найти?');
    return doSearch(m[1], 'Ищу');
  }

  // Погода
  if (/^(какая\s+)?погода(?:\s+сегодня|\s+на\s+сегодня)?$|^узнай погоду$|^прогноз погоды$/.test(norm)) {
    const opened = await openUrl('https://yandex.ru/pogoda/');
    return opened ? ok('Открываю прогноз погоды.', 'open-weather') : fail('Не удалось открыть браузер.');
  }

  // Открыть / запустить / перейти
  m = raw.match(/^(?:открой|открыть|запусти|запустить)\s+(.+)$/i);
  if (m) {
    const result = await openTarget(m[1], {});
    if (result) return result;
    return fail('Не нашла приложение или сайт «' + m[1].trim() + '». Попробуйте сказать «найди ' + m[1].trim() + '».');
  }
  m = raw.match(/^(?:перейди на|зайди на)\s+(?:сайт\s+)?(.+)$/i);
  if (m) {
    const result = await openTarget(m[1], { site: true });
    if (result) return result;
    return fail('Не удалось открыть сайт «' + m[1].trim() + '».');
  }

  // Включить / поставить: приложение, сайт или YouTube-ролик/музыка
  m = raw.match(/^(?:включи|включить|поставь|поставить|вруби|врубить)\s+(.+)$/i);
  if (m) {
    const targetRaw = m[1].trim();
    const known = await openTarget(targetRaw, { skipFolders: true });
    if (known) return known;
    let query = normalize(targetRaw);
    const mediaPrefix = query.match(/^(?:песню|песня|музыку|музыка|трек|композицию|композиция|клип|видео|ролик)(?:\s+|$)/);
    if (mediaPrefix) query = query.slice(mediaPrefix[0].length).trim();
    if (!query) query = 'музыка';
    const opened = await openUrl('https://www.youtube.com/results?search_query=' + encodeURIComponent(query));
    if (!opened) return fail('Не удалось открыть браузер.');
    return ok('Включаю на Ютубе: ' + query + '.', 'play-youtube');
  }

  // Закрыть приложение
  m = raw.match(/^(?:закрой|закрыть|выключи приложение|заверши приложение)\s+(.+)$/i);
  if (m) {
    const targetNorm = normalize(m[1]).replace(/^(?:приложение|программу|окно)\s+/, '').trim();
    if (!targetNorm) return fail('Какое приложение закрыть?');
    let closed = false;
    const candidates = CLOSE_PROCESSES[targetNorm] || [];
    for (const name of candidates) {
      const res = await runSystemAction('close-app', ['-Query', name]);
      if (res.code === 0) { closed = true; break; }
    }
    if (!closed) {
      const res = await runSystemAction('close-app', ['-Query', targetNorm]);
      if (res.code === 0) closed = true;
    }
    if (closed) return ok('Закрываю «' + targetNorm + '».', 'close-app');
    return fail('Не нашла открытое приложение «' + targetNorm + '».');
  }

  return {
    ok: false,
    action: 'unknown',
    reply: 'Пока не умею отвечать на такие вопросы — «мозги» мне ещё не подключили. Скажите «помощь», чтобы увидеть доступные команды.'
  };
}

module.exports = {
  execute: execute,
  normalize: normalize,
  HELP_TEXT: HELP_TEXT
};
