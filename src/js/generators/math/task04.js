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
  const startText = timeText(start);
  const endText = timeText(end);
  const durationText = `${duration} ${minuteWord(duration)}`;
  const wholeHours = Math.floor(duration / 60);
  const extraMinutes = duration % 60;
  let hints;
  if (startMinute === 0) {
    hints = [
      'Событие началось ровно в начале часа, поэтому удобно сначала прибавить целые часы.',
      extraMinutes === 0
        ? `В ${durationText} ровно ${wholeHours} ${pluralize(wholeHours, ['полный час', 'полных часа', 'полных часов'])}.`
        : `Разбей длительность: ${wholeHours} ${pluralize(wholeHours, ['час', 'часа', 'часов'])} и ${extraMinutes} ${minuteWord(extraMinutes)}.`,
      'Прибавь сначала часы к началу события, затем оставшиеся минуты.',
    ];
  } else {
    const untilNextHour = 60 - startMinute;
    const remaining = duration - untilNextHour;
    hints = [
      'Сначала определи, сколько минут остаётся до конца часа.',
      `До следующего часа: ${untilNextHour} ${minuteWord(untilNextHour)}.`,
      `После перехода через час останется ${remaining} ${minuteWord(remaining)}.`,
    ];
  }
  return {
    subType: 'event_end',
    promptHtml: `Событие началось в <b>${startText}</b> и длилось <b>${durationText}</b>. Во сколько оно закончилось?`,
    inputSchema: timeInputSchema(),
    correctAnswer: timeObject(end),
    hints,
    solutionSteps: [
      `1) ${startText} + ${durationText} = ${endText}.`,
      startMinute === 0
        ? '2) Начало ровно в начале часа: прибавляем целые часы и остаток минут.'
        : '2) Переход через час учтён.',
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

function makeLength(rng, difficulty) {
  const variant = rng.pick(['sum_cm', 'diff_cm', 'km_m']);
  if (variant === 'sum_cm') {
    const m1 = rng.int(1, difficulty === 1 ? 4 : 8);
    const cm1 = rng.int(10, 95);
    const m2 = rng.int(1, difficulty === 1 ? 3 : 6);
    const cm2 = rng.int(10, 95);
    const total1 = m1 * 100 + cm1;
    const total2 = m2 * 100 + cm2;
    const answer = total1 + total2;
    return {
      subType: 'length',
      promptHtml: `Найди сумму длин: <b>${m1} м ${cm1} см + ${m2} м ${cm2} см</b>. Ответ вырази в сантиметрах.`,
      inputSchema: numberInputSchema('Длина в сантиметрах'),
      correctAnswer: answer,
      hints: [
        'Вспомни: в 1 метре 100 сантиметров.',
        'Переведи обе длины в сантиметры.',
        'Сложи полученные значения в сантиметрах.',
      ],
      solutionSteps: [
        `1) ${m1} м ${cm1} см = ${total1} см.`,
        `2) ${m2} м ${cm2} см = ${total2} см.`,
        `3) ${total1} + ${total2} = ${answer} см. Ответ: ${answer} см.`,
      ],
    };
  }
  if (variant === 'diff_cm') {
    const totalM = rng.int(2, difficulty === 1 ? 5 : 9);
    const totalDm = rng.int(1, 9);
    const totalCm = totalM * 100 + totalDm * 10;
    const cutM = rng.int(1, totalM - 1);
    const cutCm = rng.int(10, 90);
    const cutTotal = cutM * 100 + cutCm;
    const answer = totalCm - cutTotal;
    return {
      subType: 'length',
      promptHtml: `От ленты длиной <b>${totalM} м ${totalDm} дм</b> отрезали <b>${cutM} м ${cutCm} см</b>. Сколько сантиметров ленты осталось?`,
      inputSchema: numberInputSchema('Остаток в сантиметрах'),
      correctAnswer: answer,
      hints: [
        'Вспомни: 1 м = 100 см, 1 дм = 10 см.',
        'Переведи длину всей ленты и отрезанного куска в сантиметры.',
        'Вычти длину отрезанного куска из общей длины.',
      ],
      solutionSteps: [
        `1) ${totalM} м ${totalDm} дм = ${totalCm} см.`,
        `2) ${cutM} м ${cutCm} см = ${cutTotal} см.`,
        `3) ${totalCm} − ${cutTotal} = ${answer} см. Ответ: ${answer} см.`,
      ],
    };
  }
  const km = rng.int(1, difficulty === 1 ? 3 : 7);
  const m1 = rng.int(100, 900);
  const m2 = rng.int(150, 850);
  const total1 = km * 1000 + m1;
  const answer = total1 + m2;
  return {
    subType: 'length',
    promptHtml: `Туристы прошли <b>${km} км ${m1} м</b> до привала и ещё <b>${m2} м</b> после привала. Сколько всего метров прошли туристы?`,
    inputSchema: numberInputSchema('Путь в метрах'),
    correctAnswer: answer,
    hints: [
      'Вспомни: в 1 километре 1000 метров.',
      'Переведи первый участок пути в метры.',
      'Сложи оба участка пути в метрах.',
    ],
    solutionSteps: [
      `1) ${km} км ${m1} м = ${total1} м.`,
      `2) ${total1} + ${m2} = ${answer} м. Ответ: ${answer} м.`,
    ],
  };
}

function makeMass(rng, difficulty) {
  const variant = rng.pick(['sum_g', 'diff_g', 't_c_kg']);
  if (variant === 'sum_g') {
    const kg1 = rng.int(1, difficulty === 1 ? 4 : 7);
    const g1 = rng.int(100, 900);
    const kg2 = rng.int(1, difficulty === 1 ? 3 : 5);
    const g2 = rng.int(100, 900);
    const total1 = kg1 * 1000 + g1;
    const total2 = kg2 * 1000 + g2;
    const answer = total1 + total2;
    return {
      subType: 'mass',
      promptHtml: `Найди общую массу покупок: <b>${kg1} кг ${g1} г + ${kg2} кг ${g2} г</b>. Ответ вырази в граммах.`,
      inputSchema: numberInputSchema('Масса в граммах'),
      correctAnswer: answer,
      hints: [
        'Вспомни: в 1 килограмме 1000 граммов.',
        'Переведи обе массы в граммы.',
        'Сложи полученные значения в граммах.',
      ],
      solutionSteps: [
        `1) ${kg1} кг ${g1} г = ${total1} г.`,
        `2) ${kg2} кг ${g2} г = ${total2} г.`,
        `3) ${total1} + ${total2} = ${answer} г. Ответ: ${answer} г.`,
      ],
    };
  }
  if (variant === 'diff_g') {
    const kg = rng.int(2, difficulty === 1 ? 4 : 8);
    const g = rng.int(100, 800);
    const totalG = kg * 1000 + g;
    const usedKg = rng.int(1, kg - 1);
    const usedG = rng.int(150, 950);
    const usedTotal = usedKg * 1000 + usedG;
    const answer = totalG - usedTotal;
    return {
      subType: 'mass',
      promptHtml: `В мешке было <b>${kg} кг ${g} г</b> крупы. Израсходовали <b>${usedKg} кг ${usedG} г</b>. Сколько граммов крупы осталось?`,
      inputSchema: numberInputSchema('Остаток в граммах'),
      correctAnswer: answer,
      hints: [
        'Вспомни: в 1 килограмме 1000 граммов.',
        'Переведи обе массы в граммы.',
        'Вычти израсходованную массу из начальной.',
      ],
      solutionSteps: [
        `1) ${kg} кг ${g} г = ${totalG} г.`,
        `2) ${usedKg} кг ${usedG} г = ${usedTotal} г.`,
        `3) ${totalG} − ${usedTotal} = ${answer} г. Ответ: ${answer} г.`,
      ],
    };
  }
  const tons = rng.int(1, difficulty === 1 ? 3 : 6);
  const centners = rng.int(1, 9);
  const kg = rng.int(10, 90) * 5;
  const answer = tons * 1000 + centners * 100 + kg;
  return {
    subType: 'mass',
    promptHtml: `Грузовик привёз <b>${tons} т ${centners} ц ${kg} кг</b> овощей. Вырази массу груза в килограммах.`,
    inputSchema: numberInputSchema('Масса в килограммах'),
    correctAnswer: answer,
    hints: [
      'Вспомни: 1 т = 1000 кг, 1 ц = 100 кг.',
      'Переведи тонны и центнеры в килограммы.',
      'Сложи все части массы в килограммах.',
    ],
    solutionSteps: [
      `1) ${tons} т = ${tons * 1000} кг.`,
      `2) ${centners} ц = ${centners * 100} кг.`,
      `3) ${tons * 1000} + ${centners * 100} + ${kg} = ${answer} кг. Ответ: ${answer} кг.`,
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
  subTypes: ['event_end', 'departure_time', 'duration', 'calendar', 'length', 'mass'],
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const builders = [makeEventEnd, makeDeparture, makeDuration, makeCalendar, makeLength, makeMass];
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
