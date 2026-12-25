import { getAllTaskIds, getSubject } from '../engine/subject-registry.js';

export const MATH_TASK_IDS = getSubject('math').taskIds;

export const RUSSIAN_TASK_IDS = getSubject('russian').taskIds;

export const ALL_TASK_IDS = Object.freeze(getAllTaskIds());

// Алиас сохраняет прежний контракт модулей Этапа 1.
export const TASK_IDS = MATH_TASK_IDS;

export const BADGE_DEFINITIONS = Object.freeze([
  { id: 'first_steps', name: 'Первый шаг', description: 'Решить первую задачу.' },
  { id: 'no_hints', name: 'Без единой подсказки', description: 'Пять верных ответов подряд без подсказок.' },
  { id: 'error_work', name: 'Работа над ошибками', description: 'Закрыть минимум три задачи в очереди ошибок.' },
  { id: 'week_streak', name: 'Неделя в ритме', description: 'Держать серию занятий семь дней подряд.' },
  { id: 'exam_start', name: 'Боевое крещение', description: 'Завершить первый пробный ВПР.' },
  { id: 'good_grade', name: 'Хорошист', description: 'Получить оценку «4» или «5» на пробном ВПР.' },
  { id: 'excellent_grade', name: 'Отличник ВПР', description: 'Получить оценку «5» на пробном ВПР.' },
  { id: 'grid_master', name: 'Повелитель клеточек', description: 'Получить статус «Мастер ВПР» в задании №5.' },
  { id: 'logic_master', name: 'Железная логика', description: 'Решить пять задач №11 без ошибок.' },
  { id: 'full_ready', name: 'Полная готовность: Математика', description: 'Получить уровень не ниже «Уверенно» во всех заданиях по математике.' },
  { id: 'dictation_master', name: 'Мастер диктанта', description: 'Получить статус «Мастер ВПР» в задании №1 по русскому или написать диктант на 7 из 7 баллов.' },
  { id: 'stress_master', name: 'Знаток ударений', description: 'Получить статус «Мастер ВПР» в задании №4 по русскому или решить 5 подряд верно.' },
  { id: 'morpheme_architect', name: 'Архитектор слов', description: 'Получить статус «Мастер ВПР» в задании №11 по русскому языку.' },
  { id: 'russian_excellent', name: 'Грамотей на «5»', description: 'Получить оценку «5» на проверенном ВПР по русскому языку.' },
  { id: 'full_ready_russian', name: 'Полная готовность: Русский', description: 'Получить уровень не ниже «Уверенно» во всех заданиях по русскому языку.' },
]);

export const XP_REWARDS = Object.freeze({
  correctWithoutHints: 15,
  correctWithHints: 8,
  incorrectWithReview: 3,
  errorWork: 20,
  examCompleted: 100,
  grade4: 50,
  grade5: 100,
  hardTaskWithoutHints: 25,
});

const DAY_MS = 24 * 60 * 60 * 1000;

function asDate(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError('Некорректная дата.');
  }
  return date;
}

export function toDateKey(value = new Date()) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const date = asDate(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toMonthKey(value = new Date()) {
  return toDateKey(value).slice(0, 7);
}

export function addDays(dateKey, amount) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError('Некорректный день для расчёта серии.');
  }
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(firstDate, secondDate) {
  const first = new Date(`${firstDate}T00:00:00Z`).getTime();
  const second = new Date(`${secondDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(first) || !Number.isFinite(second)) {
    throw new TypeError('Некорректные даты для расчёта серии.');
  }
  return Math.round((second - first) / DAY_MS);
}

function nonNegativeInteger(value, fallback = 0) {
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

function resolveGame(target) {
  const game = target && target.gamification ? target.gamification : target;
  if (!game || typeof game !== 'object') {
    throw new TypeError('Не передано состояние геймификации.');
  }
  return game;
}

export function xpForNextLevel(level) {
  if (!Number.isInteger(level) || level < 1) {
    throw new RangeError('Уровень должен быть целым числом не меньше 1.');
  }
  return 100 * level + 50 * (level - 1);
}

export function getLevelProgress(xp) {
  if (typeof xp !== 'number' || !Number.isFinite(xp) || xp < 0) {
    throw new RangeError('XP должен быть неотрицательным числом.');
  }
  let level = 1;
  let remaining = xp;
  while (remaining >= xpForNextLevel(level)) {
    remaining -= xpForNextLevel(level);
    level += 1;
  }
  const required = xpForNextLevel(level);
  return {
    level,
    totalXp: xp,
    xpIntoLevel: remaining,
    xpForNextLevel: required,
    progress: Math.min(1, remaining / required),
  };
}

export function getLevelFromXp(xp) {
  return getLevelProgress(xp).level;
}

export function createGamificationState(now = new Date()) {
  const day = toDateKey(now);
  return {
    xp: 0,
    level: 1,
    stars: 0,
    streak: {
      current: 0,
      best: 0,
      lastActiveDate: null,
      freezesLeft: 2,
      freezeMonth: toMonthKey(now),
      dailyXp: 0,
      dailyXpDate: day,
    },
    badges: [],
    errorQueueClearedCount: 0,
    noHintStreak: 0,
  };
}

export function normalizeGamificationState(raw = {}, now = new Date()) {
  const defaults = createGamificationState(now);
  const source = raw && typeof raw === 'object' ? raw : {};
  const xp = typeof source.xp === 'number' && Number.isFinite(source.xp) && source.xp >= 0 ? source.xp : 0;
  const sourceStreak = source.streak && typeof source.streak === 'object' ? source.streak : {};
  const streak = {
    current: nonNegativeInteger(sourceStreak.current),
    best: nonNegativeInteger(sourceStreak.best),
    lastActiveDate: typeof sourceStreak.lastActiveDate === 'string' ? sourceStreak.lastActiveDate : null,
    freezesLeft: nonNegativeInteger(sourceStreak.freezesLeft, 2),
    freezeMonth: typeof sourceStreak.freezeMonth === 'string' ? sourceStreak.freezeMonth : toMonthKey(now),
    dailyXp: nonNegativeInteger(sourceStreak.dailyXp),
    dailyXpDate: typeof sourceStreak.dailyXpDate === 'string' ? sourceStreak.dailyXpDate : toDateKey(now),
  };
  streak.best = Math.max(streak.best, streak.current);
  return {
    xp,
    level: getLevelFromXp(xp),
    stars: nonNegativeInteger(source.stars, Math.floor(xp / 10)),
    streak,
    badges: Array.isArray(source.badges)
      ? [...new Set(source.badges.filter((badge) => typeof badge === 'string'))]
      : [],
    errorQueueClearedCount: nonNegativeInteger(source.errorQueueClearedCount),
    noHintStreak: nonNegativeInteger(source.noHintStreak),
  };
}

function registerQualifiedDay(game, day) {
  const streak = game.streak;
  if (streak.lastActiveDate === day) {
    return;
  }
  if (!streak.lastActiveDate) {
    streak.current = 1;
  } else {
    const gap = daysBetween(streak.lastActiveDate, day);
    if (gap <= 0) {
      return;
    }
    if (gap === 1) {
      streak.current += 1;
    } else if (gap > 1 && gap - 1 <= streak.freezesLeft) {
      streak.freezesLeft -= gap - 1;
      streak.current += 1;
    } else {
      streak.current = 1;
    }
  }
  streak.best = Math.max(streak.best, streak.current);
  streak.lastActiveDate = day;
}

export function awardXp(target, amount, options = {}) {
  const game = resolveGame(target);
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
    throw new RangeError('Начисляемый XP должен быть неотрицательным числом.');
  }
  const now = options.now ?? options.date ?? new Date();
  const day = toDateKey(now);
  const month = toMonthKey(now);
  if (!game.streak || typeof game.streak !== 'object') {
    game.streak = createGamificationState(now).streak;
  }
  if (game.streak.freezeMonth !== month) {
    game.streak.freezeMonth = month;
    game.streak.freezesLeft = 2;
  }
  if (game.streak.dailyXpDate !== day) {
    game.streak.dailyXp = 0;
    game.streak.dailyXpDate = day;
  }
  const oldXp = nonNegativeInteger(game.xp);
  const oldStarsFromXp = Math.floor(oldXp / 10);
  game.xp = oldXp + amount;
  game.stars = nonNegativeInteger(game.stars, oldStarsFromXp) + Math.floor(game.xp / 10) - oldStarsFromXp;
  game.streak.dailyXp = nonNegativeInteger(game.streak.dailyXp) + amount;
  if (game.streak.dailyXp >= 30) {
    registerQualifiedDay(game, day);
  }
  game.level = getLevelFromXp(game.xp);
  if (options.context) {
    checkBadges(target, options.context);
  }
  return game;
}

export const addXp = awardXp;

export function awardBadge(target, badgeId) {
  const game = resolveGame(target);
  if (!BADGE_DEFINITIONS.some((badge) => badge.id === badgeId)) {
    throw new RangeError('Неизвестный значок.');
  }
  if (!Array.isArray(game.badges)) {
    game.badges = [];
  }
  if (game.badges.includes(badgeId)) {
    return false;
  }
  game.badges.push(badgeId);
  game.stars = nonNegativeInteger(game.stars) + 15;
  return true;
}

export function checkBadges(target, context = {}) {
  const game = resolveGame(target);
  const awarded = [];
  const grant = (condition, badgeId) => {
    if (condition && awardBadge(game, badgeId)) {
      awarded.push(badgeId);
    }
  };
  grant(Number(context.tasksSolved) > 0, 'first_steps');
  grant(Number(context.correctWithoutHintsStreak) >= 5, 'no_hints');
  grant(context.errorQueueCleared === true || Number(context.errorQueueCleared) >= 3, 'error_work');
  grant(Math.max(Number(context.streak) || 0, game.streak?.current || 0) >= 7, 'week_streak');
  grant(Boolean(context.examCompleted), 'exam_start');
  grant(Number(context.examGrade) >= 4, 'good_grade');
  grant(Number(context.examGrade) === 5, 'excellent_grade');
  const mastery = context.masteryLevels && typeof context.masteryLevels === 'object' ? context.masteryLevels : {};
  grant(Number(mastery.math_05) >= 4, 'grid_master');
  grant(Number(context.task11Correct) >= 5, 'logic_master');
  grant(MATH_TASK_IDS.every((taskId) => Number(mastery[taskId]) >= 3), 'full_ready');
  grant(RUSSIAN_TASK_IDS.every((taskId) => Number(mastery[taskId]) >= 3), 'full_ready_russian');
  grant(
    Number(mastery.rus_01) >= 4 || Boolean(context.dictationFullScore) || Number(context.rus01Score) >= 7,
    'dictation_master',
  );
  grant(
    Number(mastery.rus_04) >= 4
      || Number(context.rus04Streak) >= 5
      || Number(target?.skills?.rus_04?.controlStreak) >= 5
      || Number(target?.skills?.rus_04?.noHintStreak) >= 5,
    'stress_master',
  );
  grant(Number(mastery.rus_11) >= 4, 'morpheme_architect');
  grant(
    (context.subject === 'russian' && Number(context.examGrade ?? context.grade) === 5)
      || Number(context.russianExamGrade) === 5,
    'russian_excellent',
  );
  return awarded;
}

export function getBadgeDefinition(badgeId) {
  return BADGE_DEFINITIONS.find((badge) => badge.id === badgeId) ?? null;
}

function createItemSvg(item) {
  const shapes = {
    glasses: '<circle cx="20" cy="32" r="10" fill="none" stroke="COLOR" stroke-width="4"/><circle cx="44" cy="32" r="10" fill="none" stroke="COLOR" stroke-width="4"/><path d="M30 32h4M10 30 4 24M54 30l6-6" fill="none" stroke="COLOR" stroke-width="4" stroke-linecap="round"/>',
    cap: '<path d="M12 38c2-18 38-18 40 0" fill="COLOR"/><path d="M12 38h42c8 0 8 8 0 8H12z" fill="COLOR" opacity=".8"/>',
    scarf: '<path d="M16 10h32v12H16z" fill="COLOR"/><path d="M23 22h12v34H23z" fill="COLOR"/><path d="M23 48h12v8H23z" fill="COLOR" opacity=".65"/>',
    crown: '<path d="M8 46 12 16l12 12L32 10l8 18 12-12 4 30z" fill="COLOR"/><path d="M8 46h48v8H8z" fill="COLOR" opacity=".75"/>',
    bowtie: '<path d="M30 32 8 18v28zM34 32l22-14v28z" fill="COLOR"/><circle cx="32" cy="32" r="6" fill="COLOR" opacity=".75"/>',
    headphones: '<path d="M10 36V28a22 22 0 0 1 44 0v8" fill="none" stroke="COLOR" stroke-width="6"/><rect x="6" y="32" width="12" height="22" rx="5" fill="COLOR"/><rect x="46" y="32" width="12" height="22" rx="5" fill="COLOR"/>',
    backpack: '<rect x="14" y="18" width="36" height="38" rx="8" fill="COLOR"/><path d="M22 18v-5a10 10 0 0 1 20 0v5M22 34h20v14H22z" fill="none" stroke="white" stroke-width="3"/>',
    wings: '<path d="M30 34C18 8 4 12 8 30c3 12 14 14 22 4zM34 34C46 8 60 12 56 30c-3 12-14 14-22 4z" fill="COLOR"/>',
    antenna: '<path d="M32 34V12" stroke="COLOR" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="10" r="7" fill="COLOR"/><path d="M18 34h28v22H18z" fill="COLOR" opacity=".65"/>',
    cape: '<path d="M20 10h24l10 46H10z" fill="COLOR"/><path d="M20 10c0 10 24 10 24 0" fill="none" stroke="white" stroke-width="3"/>',
    star: '<path d="m32 6 8 17 19 2-14 13 4 19-17-9-17 9 4-19L5 25l19-2z" fill="COLOR"/>',
    flower: '<circle cx="32" cy="18" r="10" fill="COLOR"/><circle cx="18" cy="30" r="10" fill="COLOR"/><circle cx="46" cy="30" r="10" fill="COLOR"/><circle cx="24" cy="44" r="10" fill="COLOR"/><circle cx="40" cy="44" r="10" fill="COLOR"/><circle cx="32" cy="32" r="8" fill="#fff4d6"/>',
    moon: '<path d="M42 8a24 24 0 1 0 14 38A26 26 0 0 1 42 8z" fill="COLOR"/>',
    vest: '<path d="M20 8h24l12 12-8 36H16L8 20z" fill="COLOR"/><path d="M26 8 32 26 38 8M32 26v30" fill="none" stroke="white" stroke-width="3"/>',
    hat: '<path d="M14 42V22l18-14 18 14v20z" fill="COLOR"/><path d="M8 42h48v10H8z" fill="COLOR" opacity=".75"/><circle cx="32" cy="12" r="5" fill="COLOR"/>',
    bg_classroom: '<rect width="64" height="64" rx="10" fill="#f5eedc"/><rect x="8" y="8" width="48" height="28" rx="4" fill="#2d6a4f" stroke="#8d6e63" stroke-width="3"/><path d="M16 20h18M16 27h12" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/><rect x="0" y="46" width="64" height="18" fill="#d7ccc8"/>',
    bg_forest: '<rect width="64" height="64" rx="10" fill="#e6f2ff"/><path d="M0 44c16-6 32 4 64-2v22H0z" fill="#8d9b6a"/><circle cx="16" cy="28" r="12" fill="#e07a22"/><circle cx="48" cy="26" r="13" fill="#c85a17"/><rect x="14" y="34" width="4" height="14" fill="#6b4226"/><rect x="46" y="34" width="4" height="14" fill="#6b4226"/>',
    bg_library: '<rect width="64" height="64" rx="10" fill="#f3ebe1"/><rect x="6" y="8" width="52" height="48" fill="#8d6e63"/><rect x="10" y="12" width="44" height="12" fill="#5d4037"/><rect x="10" y="28" width="44" height="12" fill="#5d4037"/><rect x="12" y="14" width="6" height="10" fill="#356396"/><rect x="20" y="14" width="5" height="10" fill="#c26a3a"/><rect x="27" y="14" width="7" height="10" fill="#237a57"/><rect x="14" y="30" width="6" height="10" fill="#d99a17"/><rect x="22" y="30" width="7" height="10" fill="#9775d8"/><rect x="31" y="30" width="6" height="10" fill="#b42318"/>',
    bg_mountains: '<rect width="64" height="64" rx="10" fill="#f9d8b4"/><circle cx="46" cy="18" r="9" fill="#ffe699"/><path d="M0 54 20 22l18 32z" fill="#5c7ea3"/><path d="M22 54 44 18l20 36z" fill="#3f628a"/><path d="M38 29 44 18l6 11-6-3z" fill="#ffffff"/>',
    bg_night_sky: '<rect width="64" height="64" rx="10" fill="#1b2b4a"/><circle cx="48" cy="16" r="8" fill="#f8e3a3"/><circle cx="52" cy="14" r="7" fill="#1b2b4a"/><circle cx="14" cy="14" r="2" fill="#fff7cc"/><circle cx="28" cy="22" r="1.8" fill="#fff7cc"/><circle cx="18" cy="36" r="1.5" fill="#fff7cc"/><circle cx="42" cy="34" r="2" fill="#fff7cc"/><path d="M0 50c18-6 36 4 64-4v18H0z" fill="#243a63"/>',
    bg_space: '<rect width="64" height="64" rx="10" fill="#121830"/><circle cx="14" cy="14" r="1.6" fill="#ffffff"/><circle cx="50" cy="12" r="1.8" fill="#ffe599"/><circle cx="44" cy="48" r="1.5" fill="#ffffff"/><circle cx="16" cy="44" r="1.4" fill="#a9d6f5"/><circle cx="32" cy="32" r="14" fill="#5b6ee1"/><ellipse cx="32" cy="32" rx="22" ry="6" fill="none" stroke="#a9d6f5" stroke-width="3" transform="rotate(-18 32 32)"/>',
  };
  const shape = shapes[item.shape] ?? shapes.star;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img"><title>${item.name}</title>${shape.replace(/COLOR/g, item.color)}</svg>`;
}

const itemDefinitions = [
  { id: 'glasses_basic', name: 'Простые очки', shape: 'glasses', color: '#2764d8', cost: 20, category: 'очки' },
  { id: 'glasses_round', name: 'Круглые очки', shape: 'glasses', color: '#9775d8', cost: 35, category: 'очки' },
  { id: 'cap_red', name: 'Красная кепка', shape: 'cap', color: '#b42318', cost: 40, category: 'головной убор' },
  { id: 'cap_blue', name: 'Синяя кепка', shape: 'cap', color: '#2764d8', cost: 40, category: 'головной убор' },
  { id: 'scarf_green', name: 'Зелёный шарф', shape: 'scarf', color: '#237a57', cost: 45, category: 'шарф' },
  { id: 'scarf_blue', name: 'Синий шарф', shape: 'scarf', color: '#2764d8', cost: 45, category: 'шарф' },
  { id: 'crown_gold', name: 'Золотая корона', shape: 'crown', color: '#d99a17', cost: 150, category: 'корона' },
  { id: 'bowtie_purple', name: 'Фиолетовый бант', shape: 'bowtie', color: '#9775d8', cost: 30, category: 'бант' },
  { id: 'headphones_cyan', name: 'Бирюзовые наушники', shape: 'headphones', color: '#168aad', cost: 60, category: 'наушники' },
  { id: 'backpack_yellow', name: 'Жёлтый рюкзак', shape: 'backpack', color: '#d99a17', cost: 55, category: 'рюкзак' },
  { id: 'wings_blue', name: 'Голубые крылья', shape: 'wings', color: '#5b9bd5', cost: 70, category: 'крылья' },
  { id: 'antenna_red', name: 'Красная антенна', shape: 'antenna', color: '#b42318', cost: 65, category: 'антенна' },
  { id: 'cape_green', name: 'Зелёная мантия', shape: 'cape', color: '#237a57', cost: 80, category: 'мантия' },
  { id: 'star_hat', name: 'Шляпа со звездой', shape: 'star', color: '#d99a17', cost: 90, category: 'головной убор' },
  { id: 'flower_pin', name: 'Цветок-заколка', shape: 'flower', color: '#c26a9a', cost: 35, category: 'заколка' },
  { id: 'moon_patch', name: 'Лунная нашивка', shape: 'moon', color: '#5b9bd5', cost: 50, category: 'нашивка' },
  { id: 'vest_orange', name: 'Оранжевый жилет', shape: 'vest', color: '#c26a3a', cost: 65, category: 'жилет' },
  { id: 'robot_hat', name: 'Шлем робота', shape: 'hat', color: '#5d6b7a', cost: 75, category: 'головной убор' },
  { id: 'bg_classroom', name: 'Уютный класс', shape: 'bg_classroom', color: '#2d6a4f', cost: 15, category: 'фон', slot: 'background' },
  { id: 'bg_forest', name: 'Осенний лес', shape: 'bg_forest', color: '#e07a22', cost: 20, category: 'фон', slot: 'background' },
  { id: 'bg_library', name: 'Библиотека', shape: 'bg_library', color: '#8d6e63', cost: 25, category: 'фон', slot: 'background' },
  { id: 'bg_mountains', name: 'Горный рассвет', shape: 'bg_mountains', color: '#5c7ea3', cost: 30, category: 'фон', slot: 'background' },
  { id: 'bg_night_sky', name: 'Звёздное небо', shape: 'bg_night_sky', color: '#1b2b4a', cost: 35, category: 'фон', slot: 'background' },
  { id: 'bg_space', name: 'Космос', shape: 'bg_space', color: '#5b6ee1', cost: 45, category: 'фон', slot: 'background' },
];

export const COMPANION_ITEMS = Object.freeze(itemDefinitions.map((item) => Object.freeze({
  ...item,
  svg: createItemSvg(item),
})));

export const AVATAR_ITEMS = COMPANION_ITEMS;

export function getCompanionItem(itemId) {
  return COMPANION_ITEMS.find((item) => item.id === itemId) ?? null;
}

export function purchaseAvatarItem(state, itemId) {
  if (!state?.profile?.avatar || !state?.gamification) {
    throw new TypeError('Для покупки нужен полный объект состояния.');
  }
  const item = getCompanionItem(itemId);
  if (!item) {
    throw new RangeError('Такого предмета нет в каталоге.');
  }
  const avatar = state.profile.avatar;
  if (!Array.isArray(avatar.unlockedItems)) {
    avatar.unlockedItems = [];
  }
  if (avatar.unlockedItems.includes(itemId)) {
    return false;
  }
  if (state.gamification.stars < item.cost) {
    throw new Error(`Не хватает звёздочек: нужно ${item.cost}.`);
  }
  state.gamification.stars -= item.cost;
  avatar.unlockedItems.push(itemId);
  return true;
}

export function equipAvatarItem(state, itemId) {
  const item = getCompanionItem(itemId);
  if (!state?.profile?.avatar || !item) {
    return false;
  }
  const avatar = state.profile.avatar;
  if (!avatar.unlockedItems?.includes(itemId)) {
    return false;
  }
  if (!Array.isArray(avatar.equipped)) {
    avatar.equipped = [];
  }
  if (item.slot === 'background') {
    avatar.equipped = avatar.equipped.filter((id) => getCompanionItem(id)?.slot !== 'background');
  }
  if (!avatar.equipped.includes(itemId)) {
    avatar.equipped.push(itemId);
  }
  return true;
}

export function unequipAvatarItem(state, itemId) {
  const equipped = state?.profile?.avatar?.equipped;
  if (!Array.isArray(equipped)) {
    return false;
  }
  const oldLength = equipped.length;
  state.profile.avatar.equipped = equipped.filter((item) => item !== itemId);
  return oldLength !== state.profile.avatar.equipped.length;
}
