import { createDictationChecker } from './dictation-checker.js';

export const DICTATION_PHASES = Object.freeze(['familiarization', 'dictation', 'review']);

const PHASE_LABELS = {
  familiarization: 'Знакомство',
  dictation: 'Диктовка',
  review: 'Проверка',
};

const PHASE_DESCRIPTIONS = {
  familiarization: 'Фаза 1. Послушайте текст целиком без пауз.',
  dictation: 'Фаза 2. Записывайте каждую фразу в тетрадь и делайте паузы для записи.',
  review: 'Фаза 3. Послушайте текст целиком для самопроверки.',
};

const DEFAULT_SETTINGS = Object.freeze({ ttsVoice: '', ttsRate: 0.85, ttsPauseSec: 5 });

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для плеера диктанта.');
  }
  return container;
}

function clamp(value, minimum, maximum, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, number));
}

function normalizeMode(value) {
  return value === 'exam' || value === 'part1' || value === 'боевой'
    ? 'exam'
    : 'training';
}

export function normalizeDictationSettings(settings = {}) {
  return {
    ttsVoice: typeof settings?.ttsVoice === 'string' ? settings.ttsVoice : '',
    ttsRate: clamp(settings?.ttsRate, 0.65, 1, DEFAULT_SETTINGS.ttsRate),
    ttsPauseSec: Math.round(clamp(settings?.ttsPauseSec, 3, 10, DEFAULT_SETTINGS.ttsPauseSec)),
  };
}

/** Возвращает относительный путь к локальному файлу без внешних адресов. */
export function resolveAudioUrl(audioFile) {
  const raw = String(audioFile ?? '').trim();
  if (!raw) return '';
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(raw)) {
    throw new Error('Аудио диктанта должно быть локальным файлом.');
  }
  let path = raw.replace(/\\/g, '/');
  if (path.split('/').includes('..')) throw new Error('В пути аудио не допускаются переходы на уровень выше.');
  path = path.replace(/^\/+/, '').replace(/^src\//, '');
  if (!path.startsWith('audio/russian/')) path = `audio/russian/${path}`;
  return path;
}

export function flattenDictationChunks(dictation) {
  const sentences = Array.isArray(dictation?.sentences) ? dictation.sentences : [];
  const units = [];
  for (const [sentencePosition, sentence] of sentences.entries()) {
    const text = String(sentence?.text ?? '');
    const chunks = Array.isArray(sentence?.chunks) && sentence.chunks.length > 0
      ? sentence.chunks.map((chunk) => String(chunk))
      : [text];
    const sentenceIndex = Number.isInteger(sentence?.index) ? sentence.index : sentencePosition + 1;
    chunks.forEach((chunk, chunkIndex) => {
      units.push({ sentenceIndex, chunkIndex, text: chunk });
    });
  }
  return units;
}

function makeButton(document, className, action, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.dataset.action = action;
  button.textContent = label;
  return button;
}

export class DictationPlayer {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для плеера диктанта нужен DOM-документ.');
    this.window = this.document.defaultView ?? globalThis.window ?? globalThis;
    this.options = options ?? {};
    const directTask = this.options.id && this.options.dictation ? this.options : null;
    this.task = this.options.task ?? directTask;
    this.variant = this.options.variant ?? (!this.task && this.options.dictation ? this.options : null);
    this.dictation = this.options.dictation
      ?? this.variant?.dictation
      ?? this.task?.dictation
      ?? (Array.isArray(this.options.sentences) ? this.options : null);
    if (!this.dictation || !Array.isArray(this.dictation.sentences) || this.dictation.sentences.length === 0) {
      throw new TypeError('Для плеера нужен текст диктанта с предложениями.');
    }
    this.sentences = this.dictation.sentences.map((sentence, index) => {
      const text = String(sentence?.text ?? '');
      return {
        index: Number.isInteger(sentence?.index) ? sentence.index : index + 1,
        text,
        chunks: Array.isArray(sentence?.chunks) && sentence.chunks.length > 0
          ? sentence.chunks.map((chunk) => String(chunk))
          : [text],
      };
    });
    this.fullText = this.sentences.map((sentence) => sentence.text).join(' ');
    this.units = flattenDictationChunks({ sentences: this.sentences });
    this.audioFile = Object.hasOwn(this.options, 'audioFile')
      ? this.options.audioFile
      : (this.variant?.audioFile ?? this.task?.audioFile ?? null);
    this.audioUrl = resolveAudioUrl(this.audioFile);
    this.mode = normalizeMode(this.options.mode ?? this.task?.mode ?? (this.options.exam === true ? 'exam' : 'training'));
    this.settings = normalizeDictationSettings(this.options.settings ?? this.task?.settings ?? {});
    this.selectedVoiceName = this.settings.ttsVoice;
    this.synthesis = this.options.speechSynthesis ?? this.window?.speechSynthesis ?? null;
    this.Utterance = this.options.SpeechSynthesisUtterance
      ?? this.window?.SpeechSynthesisUtterance
      ?? globalThis.SpeechSynthesisUtterance
      ?? null;
    this.voices = [];
    this.audio = null;
    this.audioFailed = false;
    this.phase = 'familiarization';
    this.currentUnitIndex = 0;
    this.completed = false;
    this.dictationDone = false;
    this.parentMode = false;
    this.checkerVisible = false;
    this.checker = null;
    this.statusMessage = '';
    this.isPlaying = false;
    this.paused = false;
    this.pendingNext = false;
    this.resumeAction = null;
    this.playbackKind = null;
    this.currentUtterance = null;
    this.speechGeneration = 0;
    this.timers = new Set();
    this.destroyed = false;
    this.disabled = false;
    this.voicesListenerAttached = false;
    this.previousVoicesChanged = null;
    this.handleClick = (event) => this.onClick(event);
    this.handleInput = (event) => this.onInput(event);
    this.handleChange = (event) => this.onChange(event);
    this.handleAudioError = (event) => this.onAudioError(event);
    this.handleAudioEnded = () => this.onAudioEnded();
    this.handleVoicesChanged = () => this.refreshVoices();
    this.render();
    this.attachVoicesListener();
    this.refreshVoices();
  }

  render() {
    this.container.replaceChildren();
    this.root = this.document.createElement('div');
    this.root.className = 'dictation-player widget';
    const header = this.document.createElement('div');
    header.className = 'dictation-player__header';
    const title = this.document.createElement('h2');
    title.textContent = 'Диктант в бумажной тетради';
    const subtitle = this.document.createElement('p');
    subtitle.textContent = 'Текст с клавиатуры не вводится. Сначала послушайте, затем запишите.';
    header.append(title, subtitle);

    this.phaseList = this.document.createElement('ol');
    this.phaseList.className = 'dictation-player__phases';
    this.phaseItems = new Map();
    for (const phase of DICTATION_PHASES) {
      const item = this.document.createElement('li');
      item.className = 'dictation-player__phase';
      const button = this.document.createElement('button');
      button.type = 'button';
      button.className = 'secondary-button button--compact';
      button.dataset.phase = phase;
      button.textContent = `${DICTATION_PHASES.indexOf(phase) + 1}. ${PHASE_LABELS[phase]}`;
      item.append(button);
      this.phaseList.append(item);
      this.phaseItems.set(phase, item);
    }

    this.status = this.document.createElement('p');
    this.status.className = 'dictation-player__status';
    this.status.setAttribute('role', 'status');
    this.status.setAttribute('aria-live', 'polite');

    this.audioHost = this.document.createElement('div');
    this.audioHost.className = 'dictation-player__audio-host';
    if (this.audioUrl) {
      this.audio = this.document.createElement('audio');
      this.audio.className = 'dictation-player__audio';
      this.audio.preload = 'none';
      this.audio.src = this.audioUrl;
      this.audio.setAttribute('aria-label', 'Аудиозапись диктанта');
      this.audio.addEventListener('error', this.handleAudioError);
      this.audio.addEventListener('ended', this.handleAudioEnded);
      this.audioHost.append(this.audio);
    }

    this.parentButton = makeButton(
      this.document,
      'secondary-button',
      'parent-mode',
      'Режим диктовки родителем',
    );
    this.voiceWarning = this.document.createElement('div');
    this.voiceWarning.className = 'dictation-player__voice-warning';
    this.voiceWarning.setAttribute('role', 'alert');
    this.voiceWarning.hidden = true;
    this.voiceWarning.textContent = 'В этом браузере не найден русский голос озвучки. Используй режим диктовки родителем или установи русский языковой пакет в системе.';
    this.parentPanel = this.document.createElement('section');
    this.parentPanel.className = 'dictation-player__parent';
    this.parentPanel.hidden = true;
    this.parentText = this.document.createElement('div');
    this.parentText.className = 'dictation-player__parent-text';
    this.parentHint = this.document.createElement('p');
    this.parentHint.className = 'dictation-player__parent-hint';
    this.parentPanel.append(this.parentText, this.parentHint);

    this.settingsPanel = this.document.createElement('section');
    this.settingsPanel.className = 'dictation-player__settings';
    const voiceLabel = this.document.createElement('label');
    voiceLabel.className = 'dictation-player__setting';
    voiceLabel.textContent = 'Русский голос браузера';
    this.voiceField = voiceLabel;
    this.voiceSelect = this.document.createElement('select');
    this.voiceSelect.className = 'text-input';
    this.voiceSelect.dataset.setting = 'ttsVoice';
    voiceLabel.append(this.voiceSelect);

    const rateLabel = this.document.createElement('label');
    rateLabel.className = 'dictation-player__setting';
    rateLabel.textContent = 'Скорость озвучки';
    this.rateInput = this.document.createElement('input');
    this.rateInput.type = 'range';
    this.rateInput.min = '0.65';
    this.rateInput.max = '1';
    this.rateInput.step = '0.05';
    this.rateInput.dataset.setting = 'ttsRate';
    this.rateOutput = this.document.createElement('output');
    this.rateOutput.className = 'dictation-player__setting-value';
    rateLabel.append(this.rateInput, this.rateOutput);

    const pauseLabel = this.document.createElement('label');
    pauseLabel.className = 'dictation-player__setting';
    pauseLabel.textContent = 'Пауза для записи, секунд';
    this.pauseInput = this.document.createElement('input');
    this.pauseInput.type = 'number';
    this.pauseInput.min = '3';
    this.pauseInput.max = '10';
    this.pauseInput.step = '1';
    this.pauseInput.dataset.setting = 'ttsPauseSec';
    this.pauseOutput = this.document.createElement('output');
    this.pauseOutput.className = 'dictation-player__setting-value';
    pauseLabel.append(this.pauseInput, this.pauseOutput);
    this.settingsPanel.append(voiceLabel, rateLabel, pauseLabel);

    this.controls = this.document.createElement('div');
    this.controls.className = 'dictation-player__controls';
    this.playButton = makeButton(this.document, 'primary-button', 'play', 'Слушать');
    this.repeatButton = makeButton(this.document, 'secondary-button', 'repeat', 'Повторить фразу');
    this.backButton = makeButton(this.document, 'secondary-button', 'back', 'Назад на 1 предложение');
    this.nextButton = makeButton(this.document, 'secondary-button', 'next-phase', 'Перейти к диктовке');
    this.finishButton = makeButton(
      this.document,
      'primary-button',
      'finish',
      'Я дописал(а) диктант в тетради',
    );
    this.finishHint = this.document.createElement('p');
    this.finishHint.className = 'dictation-player__finish-hint';
    this.finishHint.id = `dictation-finish-hint-${Math.random().toString(36).slice(2, 8)}`;
    this.finishHint.textContent = 'Сначала прослушай весь текст на этапе знакомства.';
    this.finishHint.hidden = true;
    this.controls.append(
      this.playButton,
      this.repeatButton,
      this.backButton,
      this.nextButton,
      this.finishButton,
    );

    this.checkerHost = this.document.createElement('div');
    this.checkerHost.className = 'dictation-player__checker-host';
    this.checkerHost.hidden = true;
    this.root.append(
      header,
      this.phaseList,
      this.status,
      this.voiceWarning,
      this.audioHost,
      this.parentButton,
      this.parentPanel,
      this.settingsPanel,
      this.controls,
      this.finishHint,
      this.checkerHost,
    );
    this.container.append(this.root);
    this.root.addEventListener('click', this.handleClick);
    this.root.addEventListener('input', this.handleInput);
    this.root.addEventListener('change', this.handleChange);
    this.update();
  }

  attachVoicesListener() {
    if (!this.synthesis) return;
    if (typeof this.synthesis.addEventListener === 'function') {
      this.synthesis.addEventListener('voiceschanged', this.handleVoicesChanged);
      this.voicesListenerAttached = true;
    } else {
      this.previousVoicesChanged = this.synthesis.onvoiceschanged ?? null;
      this.synthesis.onvoiceschanged = this.handleVoicesChanged;
    }
  }

  getAllVoices() {
    try {
      return typeof this.synthesis?.getVoices === 'function' ? this.synthesis.getVoices() : [];
    } catch {
      return [];
    }
  }

  getRussianVoices() {
    return this.getAllVoices().filter((voice) => String(voice?.lang ?? '').toLocaleLowerCase('ru-RU').startsWith('ru'));
  }

  getRussianVoice() {
    const allVoices = this.getAllVoices();
    const selected = allVoices.find((voice) => voice?.name === this.selectedVoiceName
      || voice?.voiceURI === this.selectedVoiceName);
    if (selected && String(selected.lang ?? '').toLocaleLowerCase('ru-RU').startsWith('ru')) return selected;
    const configured = allVoices.find((voice) => voice?.name === this.settings.ttsVoice
      || voice?.voiceURI === this.settings.ttsVoice);
    if (configured && String(configured.lang ?? '').toLocaleLowerCase('ru-RU').startsWith('ru')) return configured;
    const russian = this.getRussianVoices();
    return russian.find((voice) => String(voice.lang ?? '').toLocaleLowerCase('ru-RU') === 'ru-ru') ?? russian[0] ?? null;
  }

  hasRussianVoice() {
    return this.getRussianVoice() !== null;
  }

  refreshVoices() {
    this.voices = this.getRussianVoices();
    this.updateVoiceSelect();
    this.update();
  }

  updateVoiceSelect() {
    if (!this.voiceSelect) return;
    this.voiceSelect.replaceChildren();
    const hasVoices = this.voices.length > 0;
    if (this.voiceField) this.voiceField.hidden = !hasVoices;
    this.voiceSelect.hidden = !hasVoices;
    this.voiceSelect.disabled = !hasVoices;
    if (!hasVoices) return;
    const automatic = this.document.createElement('option');
    automatic.value = '';
    automatic.textContent = 'Автоматический русский голос';
    this.voiceSelect.append(automatic);
    for (const voice of this.voices) {
      const option = this.document.createElement('option');
      option.value = voice.name;
      option.textContent = `${voice.name} (${voice.lang})`;
      this.voiceSelect.append(option);
    }
    const selected = this.voices.find((voice) => voice.name === this.selectedVoiceName
      || voice.voiceURI === this.selectedVoiceName);
    this.voiceSelect.value = selected ? selected.name : '';
  }

  getSettings() {
    return { ...this.settings };
  }

  setSettings(settings) {
    this.settings = normalizeDictationSettings({ ...this.settings, ...(settings ?? {}) });
    this.selectedVoiceName = this.settings.ttsVoice;
    this.updateVoiceSelect();
    this.update();
    this.emitSettings();
  }

  emitSettings() {
    if (typeof this.options.onSettingsChange === 'function') this.options.onSettingsChange(this.getSettings());
  }

  onClick(event) {
    const phaseButton = event.target?.closest?.('[data-phase]');
    if (phaseButton && this.root.contains(phaseButton)) {
      this.setPhase(phaseButton.dataset.phase);
      return;
    }
    const button = event.target?.closest?.('[data-action]');
    if (!button || !this.root.contains(button)) return;
    const actions = {
      play: () => (this.isPlaying || this.paused || this.pendingNext ? this.togglePlayback() : this.playCurrent()),
      toggle: () => this.togglePlayback(),
      repeat: () => this.repeatPhrase(),
      back: () => this.backSentence(),
      'next-phase': () => this.nextPhase(),
      finish: () => this.complete(),
      'parent-mode': () => this.setParentMode(!this.parentMode),
    };
    actions[button.dataset.action]?.();
  }

  onInput(event) {
    const setting = event.target?.dataset?.setting;
    if (setting === 'ttsRate') {
      this.settings.ttsRate = normalizeDictationSettings({ ...this.settings, ttsRate: event.target.value }).ttsRate;
      this.rateOutput.textContent = `${this.settings.ttsRate.toFixed(2)}×`;
      this.emitSettings();
    }
    if (setting === 'ttsPauseSec') {
      const value = Number(event.target.value);
      if (Number.isFinite(value)) {
        this.settings.ttsPauseSec = Math.round(clamp(value, 3, 10, this.settings.ttsPauseSec));
        this.pauseOutput.textContent = `${this.settings.ttsPauseSec} сек`;
        this.emitSettings();
      }
    }
  }

  onChange(event) {
    if (event.target === this.voiceSelect) {
      this.selectedVoiceName = event.target.value;
      this.settings.ttsVoice = event.target.value;
      this.emitSettings();
      this.update();
    }
  }

  setStatus(message) {
    this.statusMessage = String(message ?? '');
    if (this.status) this.status.textContent = this.statusMessage;
  }

  defaultStatus() {
    if (this.parentMode) return 'Родитель читает текст вслух. В диктовке после каждого отрезка нужна пауза для записи.';
    return PHASE_DESCRIPTIONS[this.phase];
  }

  update() {
    if (!this.root || this.destroyed) return;
    for (const [phase, item] of this.phaseItems) {
      const active = phase === this.phase;
      item.classList.toggle('dictation-player__phase--active', active);
      const button = item.querySelector('button');
      button.disabled = this.completed;
      if (active) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    }
    this.status.textContent = this.statusMessage || this.defaultStatus();
    const showVoiceWarning = !this.completed
      && !this.parentMode
      && !this.hasRussianVoice()
      && (!this.audioUrl || this.audioFailed || this.phase === 'dictation');
    if (this.voiceWarning) this.voiceWarning.hidden = !showVoiceWarning;
    this.playButton.textContent = this.paused
      ? 'Продолжить'
      : ((this.isPlaying || this.pendingNext) ? 'Пауза' : 'Слушать');
    this.playButton.disabled = this.completed;
    this.repeatButton.hidden = this.phase !== 'dictation' || this.completed;
    this.backButton.hidden = this.phase !== 'dictation' || this.completed;
    this.nextButton.hidden = this.phase === 'review' || this.completed;
    this.nextButton.textContent = this.phase === 'familiarization' ? 'Перейти к диктовке' : 'Перейти к проверке';
    const finishBlocked = this.phase === 'familiarization';
    this.finishButton.disabled = this.completed || finishBlocked;
    const showFinishHint = !this.completed && finishBlocked;
    if (this.finishHint) {
      this.finishHint.hidden = !showFinishHint;
      if (showFinishHint) this.finishButton.setAttribute('aria-describedby', this.finishHint.id);
      else this.finishButton.removeAttribute('aria-describedby');
    }
    this.parentButton.textContent = this.parentMode ? 'Вернуться к озвучке' : 'Режим диктовки родителем';
    this.parentButton.setAttribute('aria-pressed', String(this.parentMode));
    this.parentButton.classList.toggle('dictation-player__parent-button--highlight', showVoiceWarning);
    this.parentButton.disabled = this.completed;
    this.parentPanel.hidden = !this.parentMode;
    if (this.parentMode) this.renderParentText();
    else this.parentText.replaceChildren();
    this.root.classList.toggle('dictation-player--exam', this.mode === 'exam');
    this.root.classList.toggle('dictation-player--parent', this.parentMode);
    this.root.classList.toggle('dictation-player--completed', this.completed);
    this.rateInput.value = String(this.settings.ttsRate);
    this.pauseInput.value = String(this.settings.ttsPauseSec);
    this.rateOutput.textContent = `${this.settings.ttsRate.toFixed(2)}×`;
    this.pauseOutput.textContent = `${this.settings.ttsPauseSec} сек`;
    this.checkerHost.hidden = !this.checkerVisible;
    if (this.disabled) {
      this.root.querySelectorAll('button, input, select, textarea').forEach((control) => {
        control.disabled = true;
      });
    }
  }

  renderParentText() {
    this.parentText.replaceChildren();
    let unitIndex = 0;
    for (const sentence of this.sentences) {
      const block = this.document.createElement('div');
      block.className = 'dictation-player__parent-sentence';
      const number = this.document.createElement('strong');
      number.textContent = `Предложение ${sentence.index}.`;
      block.append(number);
      if (this.phase === 'dictation') {
        sentence.chunks.forEach((chunk, index) => {
          const part = this.document.createElement('span');
          part.className = 'dictation-player__parent-chunk';
          part.dataset.chunkIndex = String(unitIndex);
          const isActive = unitIndex === this.currentUnitIndex;
          if (isActive) {
            part.classList.add('dictation-player__chunk--active');
            part.setAttribute('aria-current', 'step');
          }
          unitIndex += 1;
          part.textContent = `${chunk}${index < sentence.chunks.length - 1 ? ' ' : ''}`;
          block.append(part);
          if (index < sentence.chunks.length - 1) {
            const pause = this.document.createElement('span');
            pause.className = 'dictation-player__pause-hint';
            pause.textContent = `Пауза для записи: ${this.settings.ttsPauseSec} сек.`;
            block.append(pause);
          }
        });
      } else {
        const text = this.document.createElement('span');
        text.textContent = sentence.text;
        block.append(text);
        unitIndex += sentence.chunks.length;
      }
      this.parentText.append(block);
    }
    this.parentHint.textContent = this.phase === 'dictation'
      ? 'Родитель читает по смысловым отрезкам. После каждой паузы ученик продолжает записывать.'
      : 'Родитель читает текст целиком без пауз для записи.';
  }

  setPhase(phase) {
    if (this.destroyed || this.completed || !DICTATION_PHASES.includes(phase)) return;
    this.stopPlayback();
    this.phase = phase;
    this.currentUnitIndex = 0;
    this.paused = false;
    this.resumeAction = null;
    this.pendingNext = false;
    this.statusMessage = '';
    this.update();
    if (typeof this.options.onPhaseChange === 'function') this.options.onPhaseChange(phase);
  }

  nextPhase() {
    const index = DICTATION_PHASES.indexOf(this.phase);
    if (index >= 0 && index < DICTATION_PHASES.length - 1) this.setPhase(DICTATION_PHASES[index + 1]);
  }

  setParentMode(enabled) {
    if (this.destroyed || this.completed) return;
    this.stopPlayback();
    this.parentMode = Boolean(enabled);
    this.paused = false;
    this.resumeAction = null;
    this.pendingNext = false;
    this.statusMessage = '';
    this.update();
  }

  getCurrentUnit() {
    return this.units[this.currentUnitIndex] ?? null;
  }

  getPlaybackText() {
    if (this.phase === 'dictation') return this.getCurrentUnit()?.text ?? '';
    return this.fullText;
  }

  clearTimers() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  schedule(callback, delay) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!this.destroyed) callback();
    }, Math.max(0, delay));
    this.timers.add(timer);
    return timer;
  }

  stopPlayback() {
    this.clearTimers();
    this.speechGeneration += 1;
    try {
      this.synthesis?.cancel();
    } catch {
      // Озвучка уже остановлена браузером.
    }
    if (this.audio) {
      try {
        this.audio.pause();
      } catch {
        // Аудио ещё не загрузилось, пауза не нужна.
      }
    }
    this.isPlaying = false;
    this.pendingNext = false;
    this.playbackKind = null;
    this.currentUtterance = null;
  }

  playCurrent() {
    if (this.destroyed || this.completed) return;
    this.stopPlayback();
    this.paused = false;
    this.resumeAction = null;
    if (this.parentMode) {
      this.startParentSequence();
      return;
    }
    // В MP3 нет меток смысловых отрезков: целый текст читает аудио,
    // а пословную диктовку озвучивает синтез речи или родитель.
    const useAudio = this.audio && !this.audioFailed && this.phase !== 'dictation';
    if (useAudio) {
      this.playAudio();
      return;
    }
    const text = this.getPlaybackText();
    if (this.synthesis && this.Utterance && text) {
      if (!this.hasRussianVoice()) {
        this.isPlaying = false;
        this.playbackKind = null;
        this.setStatus('В браузере не найден русский голос озвучки. Переключись в «Режим диктовки родителем».');
        this.update();
        return;
      }
      this.speak(text);
      return;
    }
    this.parentMode = true;
    this.statusMessage = '';
    this.setStatus('Автоматическая озвучка недоступна. Включён режим диктовки родителем.');
    this.update();
  }

  playAudio() {
    if (!this.audio) {
      this.speak(this.getPlaybackText());
      return;
    }
    this.playbackKind = 'audio';
    this.isPlaying = true;
    this.paused = false;
    try {
      this.audio.currentTime = 0;
    } catch {
      // Браузер может запретить установку позиции до загрузки метаданных.
    }
    this.setStatus('Воспроизведение локальной аудиозаписи диктанта.');
    this.update();
    try {
      const result = this.audio.play();
      if (result && typeof result.catch === 'function') result.catch(() => this.onAudioError());
    } catch {
      this.onAudioError();
    }
  }

  speak(text) {
    this.stopPlayback();
    if (!this.synthesis || !this.Utterance || !text) {
      this.parentMode = true;
      this.setStatus('Синтез речи браузера недоступен. Используйте режим диктовки родителем.');
      this.update();
      return;
    }
    if (!this.hasRussianVoice()) {
      this.isPlaying = false;
      this.playbackKind = null;
      this.setStatus('В браузере не найден русский голос озвучки. Переключись в «Режим диктовки родителем».');
      this.update();
      return;
    }
    const generation = this.speechGeneration;
    const utterance = new this.Utterance(text);
    utterance.lang = 'ru-RU';
    utterance.rate = this.settings.ttsRate;
    const voice = this.getRussianVoice();
    if (voice) utterance.voice = voice;
    this.currentUtterance = utterance;
    this.playbackKind = 'speech';
    this.isPlaying = true;
    this.paused = false;
    utterance.onend = () => this.onSpeechEnd(generation);
    utterance.onerror = (event) => this.onSpeechError(generation, event);
    this.setStatus(this.phase === 'dictation' ? 'Читаем текущую фразу для записи.' : 'Читаем текст целиком.');
    this.update();
    try {
      this.synthesis.speak(utterance);
    } catch (error) {
      this.onSpeechError(generation, error);
    }
  }

  onAudioEnded() {
    if (this.playbackKind !== 'audio' || !this.isPlaying) return;
    this.isPlaying = false;
    this.playbackKind = null;
    this.setStatus('Аудиозапись завершена. Можно перейти к следующей фазе.');
    this.update();
  }

  onAudioError() {
    if (this.destroyed) return;
    const shouldContinue = this.isPlaying || this.paused;
    this.audioFailed = true;
    this.stopPlayback();
    this.paused = false;
    this.resumeAction = null;
    this.setStatus('Аудиофайл не загрузился. Используйте озвучку браузера или режим диктовки родителем.');
    this.update();
    if (shouldContinue && this.synthesis && this.Utterance) {
      this.playCurrent();
    } else if (shouldContinue) {
      this.parentMode = true;
      this.setStatus('Аудиофайл и синтез речи недоступны. Включён режим диктовки родителем.');
      this.update();
    }
  }

  onSpeechEnd(generation) {
    if (this.destroyed || generation !== this.speechGeneration) return;
    this.isPlaying = false;
    this.currentUtterance = null;
    if (this.phase === 'dictation' && !this.paused) {
      if (this.currentUnitIndex < this.units.length - 1) {
        this.pendingNext = true;
        this.playbackKind = 'speech';
        this.setStatus(`Пауза для записи: ${this.settings.ttsPauseSec} сек. Затем будет следующая фраза.`);
        this.schedule(() => {
          this.pendingNext = false;
          this.currentUnitIndex += 1;
          this.playCurrent();
        }, this.settings.ttsPauseSec * 1000);
      } else {
        this.playbackKind = null;
        this.setStatus('Все фразы диктовки озвучены. Можно перейти к проверке.');
      }
    } else {
      this.playbackKind = null;
      this.setStatus('Чтение завершено. Можно перейти к следующей фазе.');
    }
    this.update();
  }

  onSpeechError(generation, error) {
    if (this.destroyed || generation !== this.speechGeneration) return;
    const reason = String(error?.error ?? error?.name ?? '');
    if (reason === 'canceled' || reason === 'interrupted') return;
    this.isPlaying = false;
    this.playbackKind = null;
    this.currentUtterance = null;
    this.parentMode = true;
    this.setStatus('Браузер не смог озвучить текст. Включён режим диктовки родителем.');
    this.update();
  }

  togglePlayback() {
    if (this.destroyed || this.completed) return;
    if (this.paused) this.resumePlayback();
    else if (this.isPlaying || this.pendingNext) this.pausePlayback();
    else this.playCurrent();
  }

  pausePlayback() {
    if (this.destroyed || this.completed) return;
    this.resumeAction = this.pendingNext ? 'next' : this.playbackKind;
    this.pendingNext = false;
    this.paused = true;
    this.isPlaying = false;
    this.clearTimers();
    if (this.playbackKind === 'audio') {
      try {
        this.audio?.pause();
      } catch {
        // Аудио уже остановлено.
      }
    }
    if (this.playbackKind === 'speech') {
      try {
        this.synthesis?.pause();
      } catch {
        // Некоторые браузеры не поддерживают паузу синтеза речи.
      }
    }
    this.setStatus('Пауза. Нажмите «Продолжить», чтобы вернуться к диктанту.');
    this.update();
  }

  resumePlayback() {
    if (!this.paused || this.destroyed || this.completed) return;
    const action = this.resumeAction ?? 'play';
    this.resumeAction = null;
    this.paused = false;
    if (action === 'next') {
      if (this.parentMode && this.currentUnitIndex >= this.units.length - 1) {
        this.playbackKind = null;
        this.isPlaying = false;
        this.pendingNext = false;
        this.setStatus('Родитель прочитал все фразы. Можно перейти к проверке.');
        this.update();
        return;
      }
      if (this.currentUnitIndex < this.units.length - 1) this.currentUnitIndex += 1;
      this.playCurrent();
      return;
    }
    if (action === 'audio' && this.audio) {
      this.playbackKind = 'audio';
      this.isPlaying = true;
      this.setStatus('Продолжение аудиозаписи.');
      this.update();
      try {
        const result = this.audio.play();
        if (result && typeof result.catch === 'function') result.catch(() => this.onAudioError());
      } catch {
        this.onAudioError();
      }
      return;
    }
    if (action === 'speech' && this.synthesis) {
      this.playbackKind = 'speech';
      this.isPlaying = true;
      try {
        this.synthesis.resume();
      } catch {
        this.playCurrent();
        return;
      }
      if (!this.synthesis.speaking && !this.synthesis.pending) {
        this.playCurrent();
        return;
      }
      this.setStatus('Продолжение озвучки.');
      this.update();
      return;
    }
    this.playCurrent();
  }

  startParentSequence() {
    this.stopPlayback();
    this.playbackKind = 'parent';
    if (this.phase !== 'dictation') {
      this.playbackKind = null;
      this.isPlaying = false;
      this.pendingNext = false;
      this.setStatus('Родитель читает текст целиком без пауз для записи.');
      this.update();
      return;
    }
    const unit = this.getCurrentUnit();
    if (!unit) {
      this.playbackKind = null;
      this.isPlaying = false;
      this.pendingNext = false;
      this.setStatus('Родитель прочитал все фразы. Можно перейти к проверке.');
      this.update();
      return;
    }
    const isLast = this.currentUnitIndex >= this.units.length - 1;
    this.isPlaying = true;
    this.pendingNext = true;
    if (isLast) {
      this.setStatus(`Родитель читает последнюю фразу ${this.units.length} из ${this.units.length}. Финальная пауза для записи: ${this.settings.ttsPauseSec} сек.`);
      this.schedule(() => {
        this.pendingNext = false;
        this.isPlaying = false;
        this.playbackKind = null;
        this.setStatus('Родитель прочитал все фразы. Можно перейти к проверке.');
        this.update();
      }, this.settings.ttsPauseSec * 1000);
    } else {
      this.setStatus(`Родитель читает фразу ${this.currentUnitIndex + 1} из ${this.units.length}. После неё пауза ${this.settings.ttsPauseSec} сек.`);
      this.schedule(() => {
        this.pendingNext = false;
        this.currentUnitIndex += 1;
        this.startParentSequence();
      }, this.settings.ttsPauseSec * 1000);
    }
    this.update();
  }

  repeatPhrase() {
    if (this.destroyed || this.completed) return;
    if (this.parentMode) this.startParentSequence();
    else this.playCurrent();
  }

  backSentence() {
    if (this.destroyed || this.completed || this.phase !== 'dictation') return;
    this.stopPlayback();
    this.paused = false;
    this.resumeAction = null;
    const sentenceNumbers = [...new Set(this.units.map((unit) => unit.sentenceIndex))];
    const current = this.getCurrentUnit();
    const currentPosition = sentenceNumbers.indexOf(current?.sentenceIndex ?? sentenceNumbers[0]);
    const previous = sentenceNumbers[Math.max(0, currentPosition - 1)] ?? sentenceNumbers[0];
    const target = this.units.find((unit) => unit.sentenceIndex === previous) ?? this.units[0];
    this.currentUnitIndex = Math.max(0, this.units.indexOf(target));
    this.setStatus(`Возврат к предложению ${previous}. Фраза отмечена для повторения.`);
    this.update();
  }

  complete() {
    if (this.destroyed || this.disabled || this.completed || this.phase === 'familiarization') return;
    this.stopPlayback();
    this.completed = true;
    this.dictationDone = true;
    this.paused = false;
    this.resumeAction = null;
    this.pendingNext = false;
    this.checkerVisible = this.mode === 'training' && this.options.autoChecker !== false;
    this.setStatus(this.mode === 'exam'
      ? 'Диктант записан. Не исправляйте запись в тетради. Теперь можно перейти к заданиям 2 и 3.'
      : 'Диктант записан. Открываем эталонный текст для сверки с родителем.');
    this.update();
    if (this.checkerVisible && !this.checker) {
      this.checker = createDictationChecker(this.checkerHost, {
        task: this.task,
        variant: this.variant,
        dictation: this.dictation,
        scoringConfig: this.options.scoringConfig,
        config: this.options.config,
        showRules: true,
      });
      this.checkerHost.hidden = false;
    }
    const result = {
      mode: 'notebook',
      completed: true,
      dictationDone: true,
      playerMode: this.mode,
      taskId: this.options.taskId ?? (String(this.task?.id ?? '').startsWith('rus_') ? this.task.id : 'rus_01'),
    };
    if (typeof this.options.onComplete === 'function') this.options.onComplete(result);
    if (typeof this.options.onDictationDone === 'function') this.options.onDictationDone(result);
  }

  setValue(value, { silent = false } = {}) {
    const completed = value === true || Boolean(value?.completed === true || value?.dictationDone === true);
    this.completed = completed;
    this.dictationDone = completed ? true : Boolean(value?.dictationDone === true);
    this.stopPlayback();
    this.checkerVisible = false;
    this.checker?.destroy();
    this.checker = null;
    this.phase = completed ? 'review' : 'familiarization';
    this.paused = false;
    this.pendingNext = false;
    this.resumeAction = null;
    this.setStatus(completed
      ? 'Диктант записан в тетради. Запись не исправляем.'
      : 'Диктант ещё не завершён.');
    this.update();
    if (!silent && typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
    return this.getValue();
  }

  setDisabled(disabled) {
    this.disabled = Boolean(disabled);
    this.update();
  }

  getValue() {
    return { mode: 'notebook', completed: this.completed, dictationDone: this.dictationDone };
  }

  getState() {
    return {
      phase: this.phase,
      currentUnitIndex: this.currentUnitIndex,
      completed: this.completed,
      dictationDone: this.dictationDone,
      parentMode: this.parentMode,
      audioFailed: this.audioFailed,
      settings: this.getSettings(),
      checkerResult: this.checker?.getResult() ?? null,
    };
  }

  getChecker() {
    return this.checker;
  }

  destroy() {
    if (this.destroyed) return;
    this.stopPlayback();
    this.destroyed = true;
    try {
      this.synthesis?.cancel();
    } catch {
      // Озвучка уже остановлена.
    }
    try {
      globalThis.window?.speechSynthesis?.cancel();
    } catch {
      // Глобальная озвучка уже остановлена.
    }
    if (this.audio) {
      this.audio.removeEventListener('error', this.handleAudioError);
      this.audio.removeEventListener('ended', this.handleAudioEnded);
      try {
        this.audio.pause();
      } catch {
        // Аудио уже остановлено.
      }
    }
    if (this.synthesis) {
      if (this.voicesListenerAttached && typeof this.synthesis.removeEventListener === 'function') {
        this.synthesis.removeEventListener('voiceschanged', this.handleVoicesChanged);
      } else if (!this.voicesListenerAttached) {
        this.synthesis.onvoiceschanged = this.previousVoicesChanged;
      }
    }
    this.checker?.destroy();
    this.root?.removeEventListener('click', this.handleClick);
    this.root?.removeEventListener('input', this.handleInput);
    this.root?.removeEventListener('change', this.handleChange);
    this.root?.remove();
    this.checker = null;
  }
}

export function createDictationPlayer(container, options = {}) {
  return new DictationPlayer(container, options);
}

export const DictationPlayerWidget = DictationPlayer;
export const renderDictationPlayer = createDictationPlayer;
export default createDictationPlayer;
