export const MAX_GRADE4_VALUE = 1000000;

export function pluralize(n, forms, few, many) {
  if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n)) {
    throw new TypeError('Число для склонения должно быть целым.');
  }
  const formsArray = Array.isArray(forms) ? forms : [forms, few, many];
  if (formsArray.length !== 3 || formsArray.some((form) => typeof form !== 'string' || form.length === 0)) {
    throw new TypeError('Нужны три формы слова: для 1, 2–4 и 5 и более.');
  }
  const absolute = Math.abs(n);
  const lastTwo = absolute % 100;
  const last = absolute % 10;
  if (lastTwo >= 11 && lastTwo <= 14) {
    return formsArray[2];
  }
  if (last === 1) {
    return formsArray[0];
  }
  if (last >= 2 && last <= 4) {
    return formsArray[1];
  }
  return formsArray[2];
}

export function formatNumber(value) {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) {
    throw new TypeError('Нельзя отформатировать нечисловое значение.');
  }
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 20 }).format(number);
}

export function formatTime(hours, minutes) {
  if (minutes === undefined) {
    if (!Number.isInteger(hours) || hours < 0 || hours > 1439) {
      throw new RangeError('Время в минутах должно быть от 0 до 1439.');
    }
    minutes = hours % 60;
    hours = Math.floor(hours / 60);
  }
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new RangeError('Некорректное время суток.');
  }
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function formatDuration(totalSeconds) {
  if (!Number.isInteger(totalSeconds) || totalSeconds < 0) {
    throw new RangeError('Длительность должна быть неотрицательным целым числом секунд.');
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function normalizeIntegerInput(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value : null;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (normalized === '') {
    return null;
  }
  const number = Number(normalized);
  return Number.isInteger(number) ? number : null;
}

export function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

export function isNonNegativeInteger(value) {
  return Number.isInteger(value) && value >= 0;
}

export function isWithinGrade4Bounds(value, min = 0, max = MAX_GRADE4_VALUE) {
  return isNonNegativeInteger(value) && value >= min && value <= max;
}

export function assertGrade4Bounds(value, min = 0, max = MAX_GRADE4_VALUE) {
  if (!isWithinGrade4Bounds(value, min, max)) {
    throw new RangeError(`Число должно быть целым от ${min} до ${max}.`);
  }
  return value;
}

export function isValidGrade4Number(value) {
  return isWithinGrade4Bounds(value);
}
