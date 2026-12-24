(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KikuVoiceLogic = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const WAKE_WINDOW_MS = 10000;
  const CONFIRM_TIMEOUT_MS = 20000;
  const BASIC_COMMANDS = ['привет', 'помощь', 'выход'];
  const MODE_LABELS = {
    full: 'полный',
    ask: 'запрос разрешения',
    min: 'минимальный'
  };
  const MODE_HINTS = {
    full: 'Любые команды и вопросы',
    ask: 'Перед действием нужно подтверждение',
    min: 'Только «привет», «помощь», «выход»'
  };

  function normalizeCommand(text) {
    return String(text == null ? '' : text)
      .trim()
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[.,!?;:…]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Варианты распознавания имени «Кику» офлайн-моделью (включая «кик», «кико», «кеку», «kiku»).
  const WAKE_PATTERN = '(?:кикку|кик\\s*[уоае]|кик|кек\\s*[уоае]|кек|ки\\s+к\\s*[уоае]|kiku|kiko|kike)';
  const WAKE_RE = new RegExp('(?:^|[^а-яa-z])(' + WAKE_PATTERN + ')(?=$|[^а-яa-z])', 'i');
  const WAKE_REPEAT_RE = new RegExp('^' + WAKE_PATTERN + '(?=$|[^а-яa-z])[\\s,.:;!?—–-]*', 'i');
  const BEFORE_WAKE_FILLER_RE = /^(?:эй|ей|слушай|послушай|пожалуйста|ну|ок|окей)(?=$|[\s,.:;!?—–-])[\s,.:;!?—–-]*/i;

  function matchWake(text) {
    const src = String(text == null ? '' : text).trim();
    if (!src) return { woke: false, command: '' };
    const m = WAKE_RE.exec(src);
    if (!m) return { woke: false, command: '' };
    let after = src.slice(m.index + m[0].length).replace(/^[\s,.:;!?—–-]+/, '').trim();
    let guard = 0;
    while (guard++ < 3) {
      const repeat = WAKE_REPEAT_RE.exec(after);
      if (!repeat) break;
      after = after.slice(repeat[0].length).trim();
    }
    after = after.replace(/^пожалуйста(?=$|[\s,.:;!?—–-])[\s,.:;!?—–-]*/i, '').trim();

    // Фраза вида «привет, Кику» / «который час, Кику»: имя в конце, команда перед ним.
    let before = src.slice(0, m.index).replace(/[\s,.:;!?—–-]+$/, '').trim();
    guard = 0;
    while (before && guard++ < 4) {
      const filler = BEFORE_WAKE_FILLER_RE.exec(before);
      if (!filler) break;
      before = before.slice(filler[0].length).trim();
    }

    return { woke: true, command: after || before };
  }

  const YES_RE = /^(?:да|ага|угу|конечно|подтверждаю|выполняй|давай|ок|окей|хорошо|верно|точно)(?:\s|$)/;
  const NO_RE = /^(?:нет|неа|не надо|не нужно|не выполняй|не подтверждаю|не хочу|не буду|ни за что|отмена|отмени|отменить|отказ|no)(?:\s|$)/;

  function isYes(text) {
    return YES_RE.test(normalizeCommand(text));
  }

  function isNo(text) {
    return NO_RE.test(normalizeCommand(text));
  }

  function isBasicCommand(text) {
    return BASIC_COMMANDS.indexOf(normalizeCommand(text)) !== -1;
  }

  function isExitCommand(text) {
    const norm = normalizeCommand(text);
    return /^(?:выход|выход из приложения|закрой кику|закройся|заверши работу приложения|заверши кику|quit|exit)$/.test(norm);
  }

  return {
    WAKE_WINDOW_MS: WAKE_WINDOW_MS,
    CONFIRM_TIMEOUT_MS: CONFIRM_TIMEOUT_MS,
    BASIC_COMMANDS: BASIC_COMMANDS,
    MODE_LABELS: MODE_LABELS,
    MODE_HINTS: MODE_HINTS,
    normalizeCommand: normalizeCommand,
    matchWake: matchWake,
    isYes: isYes,
    isNo: isNo,
    isBasicCommand: isBasicCommand,
    isExitCommand: isExitCommand
  };
});
