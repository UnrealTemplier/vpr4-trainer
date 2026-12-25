import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { formatTime, normalizeIntegerInput, pluralize } from './validators.js';

const DAY_START = 7 * 60;
const DAY_END = 22 * 60;
const WEEKDAYS_IN = ['в понедельник', 'во вторник', 'в среду', 'в четверг', 'в пятницу', 'в субботу', 'в воскресенье'];
const EVENTS = [
  { statement: 'Поезд шёл', question: 'Сколько минут он был в пути?' },
  { statement: 'Урок шёл', question: 'Сколько минут он длился?' },
  { statement: 'Мультфильм шёл', question: 'Сколько минут он длился?' },
  { statement: 'Экскурсия шла', question: 'Сколько минут она длилась?' },
];

function normalizedDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

function evaluation(correct) {
  return {
    points: correct ? 1 : 0,
    isFullCorrect: correct,
    feedback: correct
      ? 'Ответ верный.'
      : 'Ответ неверный. Проверь время или расчёт и посмотри разбор.',
  };
}

function checkNumber(userAnswer, task) {
  const actual = normalizeIntegerInput(userAnswer);
  const expected = task && normalizeIntegerInput(task.correctAnswer);
  return evaluation(actual !== null && expected !== null && actual === expected);
}

function minuteWord(value) {
  return pluralize(value, ['минута', 'минуты', 'минут']);
}

function dayWord(value) {
  return pluralize(value, ['день', 'дня', 'дней']);
}

function randomMinute(rng, difficulty) {
  return difficulty === 3 ? rng.int(0, 59) : rng.int(0, 11) * 5;
}

function randomStep(rng, minimum, maximum, difficulty) {
  if (difficulty === 3) {
    return rng.int(minimum, maximum);
  }
  const first = Math.ceil(minimum / 5) * 5;
  const last = Math.floor(maximum / 5) * 5;
  if (first > last) {
    throw new RangeError('Нет подходящего времени с шагом пять минут.');
  }
  return rng.int(first / 5, last / 5) * 5;
}

function timeParts(totalMinutes) {
  return {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60,
  };
}

function timeText(totalMinutes) {
  const parts = timeParts(totalMinutes);
  return formatTime(parts.hours, parts.minutes);
}

function timeObject(totalMinutes) {
  return timeParts(totalMinutes);
}

function timeToMinutes(value) {
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d{1,2})\s*[:：]\s*(\d{1,2})$/);
    if (match) {
      const hours = Number(match[1]);
      const minutes = Number(match[2]);
      if (hours <= 23 && minutes <= 59) {
        return hours * 60 + minutes;
      }
      return null;
    }
    const numeric = normalizeIntegerInput(value);
    return numeric !== null && numeric >= 0 && numeric <= 1439 ? numeric : null;
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 && value <= 1439 ? value : null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  if (Number.isInteger(value.totalMinutes) && value.totalMinutes >= 0 && value.totalMinutes <= 1439) {
    return value.totalMinutes;
  }
  const hours = normalizeIntegerInput(value.hours ?? value.hour ?? value.hh);
  const minutes = normalizeIntegerInput(value.minutes ?? value.minute ?? value.mm);
  if (hours === null || minutes === null || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

function checkTime(userAnswer, task) {
  const actual = timeToMinutes(userAnswer);
  const expected = task && timeToMinutes(task.correctAnswer);
  return evaluation(actual !== null && expected !== null && actual === expected);
}

function timeInputSchema() {
  return {
    widgetType: 'time_input',
    fields: [
      { name: 'hours', label: 'Часы', type: 'number' },
      { name: 'minutes', label: 'Минуты', type: 'number' },
    ],
  };
}

function numberInputSchema(label = 'Ответ') {
  return {
    widgetType: 'number_input',
    fields: [{ name: 'answer', label, type: 'number' }],
  };
}

function makeEventEnd(rng, difficulty) {
  const startHour = rng.int(7, 21);
  const startMinute = randomMinute(rng, difficulty);
  const start = startHour * 60 + startMinute;
  const minimumDuration = Math.max(difficulty === 3 ? 1 : 5, 60 - startMinute);
  const maximumDuration = Math.min(240, DAY_END - start);
  const duration = randomStep(rng, minimumDuration, maximumDuration, difficulty);
  const end = start + duration;
  const untilNextHour = 60 - startMinute;
  const remaining = duration - untilNextHour;
  const startText = timeText(start);
  const endText = timeText(end);
  const durationText = `${duration} ${minuteWord(duration)}`;
  return {
    subType: 'event_end',
    promptHtml: `Событие началось в <b>${startText}</b> и длилось <b>${durationText}</b>. Во сколько оно закончилось?`,
    inputSchema: timeInputSchema(),
    correctAnswer: timeObject(end),
    hints: [
      'Сначала определи, сколько минут остаётся до конца часа.',
      `До следующего часа: ${untilNextHour} ${minuteWord(untilNextHour)}.`,
      `После перехода через час останется ${remaining} ${minuteWord(remaining)}.`,
    ],
    solutionSteps: [
      `1) ${startText} + ${durationText} = ${endText}.`,
      '2) Переход через час учтён.',
      `3) Ответ: ${endText}.`,
    ],
  };
}

function makeDeparture(rng, difficulty) {
  const arrivalHour = rng.int(8, 21);
  const arrivalMinute = randomMinute(rng, difficulty);
  const arrival = arrivalHour * 60 + arrivalMinute;
  const minimumTotal = Math.max(
    difficulty === 3 ? 2 : 10,
    arrivalMinute + (difficulty === 3 ? 1 : 5),
  );
  const maximumTotal = Math.min(240, arrival - DAY_START);
  const total = randomStep(rng, minimumTotal, maximumTotal, difficulty);
  let travel;
  if (difficulty === 3) {
    travel = rng.int(1, total - 1);
  } else {
    travel = rng.int(1, total / 5 - 1) * 5;
  }
  const preparations = total - travel;
  const departure = arrival - total;
  const arrivalText = timeText(arrival);
  const departureText = timeText(departure);
  return {
    subType: 'departure_time',
    promptHtml: `Нужно быть в школе к <b>${arrivalText}</b>. Дорога занимает <b>${travel} ${minuteWord(travel)}</b>, а сборы — <b>${preparations} ${minuteWord(preparations)}</b>. Во сколько нужно выйти из дома?`,
    inputSchema: timeInputSchema(),
    correctAnswer: timeObject(departure),
    hints: [
      'Сначала сложи время дороги и сборов.',
      `Дорога и сборы занимают ${total} ${minuteWord(total)}.`,
      `Вычти это время из ${arrivalText}.`,
    ],
    solutionSteps: [
      `1) ${travel} + ${preparations} = ${total} ${minuteWord(total)}.`,
      `2) ${arrivalText} − ${total} ${minuteWord(total)} = ${departureText}.`,
      `3) Ответ: ${departureText}.`,
    ],
  };
}

function makeDuration(rng, difficulty) {
  const event = rng.pick(EVENTS);
  const endHour = rng.int(8, 21);
  const startHour = rng.int(7, endHour - 1);
  const startMinute = randomMinute(rng, difficulty);
  const endMinute = randomMinute(rng, difficulty);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  const duration = end - start;
  const startText = timeText(start);
  const endText = timeText(end);
  return {
    subType: 'duration',
    promptHtml: `${event.statement} с <b>${startText}</b> до <b>${endText}</b>. ${event.question}`,
    inputSchema: numberInputSchema('Длительность в минутах'),
    correctAnswer: duration,
    hints: [
      'Переведи время начала и конца в минуты от начала суток.',
      `Начало: ${start} мин; конец: ${end} мин.`,
      'Вычти из большего времени меньшее.',
    ],
    solutionSteps: [
      `1) ${end} − ${start} = ${duration} ${minuteWord(duration)}.`,
      `2) Ответ: ${duration} ${minuteWord(duration)}.`,
    ],
  };
}

function makeCalendar(rng) {
  const monthLength = rng.pick([28, 29, 30, 31]);
  const startWeekdayIndex = rng.int(0, WEEKDAYS_IN.length - 1);
  const offset = rng.int(1, Math.min(7, monthLength - 1));
  const startDay = rng.int(1, monthLength - offset);
  const endDay = startDay + offset;
  const startWeekday = WEEKDAYS_IN[startWeekdayIndex];
  const endWeekday = WEEKDAYS_IN[(startWeekdayIndex + offset) % WEEKDAYS_IN.length];
  const verb = pluralize(offset, ['прошёл', 'прошло', 'прошло']);
  return {
    subType: 'calendar',
    promptHtml: `В месяце, который имеет ${monthLength} ${dayWord(monthLength)}, мероприятие началось ${startWeekday} ${startDay}-го числа и закончилось ${endWeekday} ${endDay}-го числа. Сколько дней прошло между этими датами?`,
    inputSchema: numberInputSchema('Количество дней'),
    correctAnswer: offset,
    hints: [
      'Обе даты находятся в одном месяце, поэтому можно посчитать разницу чисел.',
      `Вычти дату начала из даты конца: ${endDay} − ${startDay}.`,
      'Проверь счёт по календарю от дня начала до дня окончания.',
    ],
    solutionSteps: [
      `1) ${endDay} − ${startDay} = ${offset}.`,
      `2) Между датами ${verb} ${offset} ${dayWord(offset)}.`,
      `3) Ответ: ${offset} ${dayWord(offset)}.`,
    ],
  };
}

const META = {
  id: 'math_04',
  subject: 'math',
  taskNumber: 4,
  title: 'Время, расписание и величины',
  vprYear: 2027,
  maxPoints: 1,
  checkType: 'auto',
  widgetType: 'time_input',
  codifierTopic: '2.1 Единицы времени, длины, массы и расписание',
  supportsDifficulty: true,
  subTypes: ['event_end', 'departure_time', 'duration', 'calendar'],
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const builders = [makeEventEnd, makeDeparture, makeDuration, makeCalendar];
    const data = rng.pick(builders)(rng, level);
    return attachTaskPassport({
      id: 'math_04',
      seed,
      difficulty: level,
      subType: data.subType,
      promptHtml: data.promptHtml,
      visualSvg: null,
      inputSchema: data.inputSchema,
      correctAnswer: data.correctAnswer,
      hints: data.hints,
      solutionSteps: data.solutionSteps,
    }, META);
  },

  evaluate(userAnswer, task) {
    const isTime = task && (
      task.inputSchema?.widgetType === 'time_input'
      || ['event_end', 'departure_time'].includes(task.subType)
    );
    return isTime ? checkTime(userAnswer, task) : checkNumber(userAnswer, task);
  },
};
