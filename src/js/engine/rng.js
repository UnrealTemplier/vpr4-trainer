export class Rng {
  constructor(seed = 1) {
    this.state = hashSeed(seed);
  }

  next() {
    let value = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  int(min, max) {
    if (!Number.isInteger(min) || !Number.isInteger(max)) {
      throw new TypeError('Границы должны быть целыми числами.');
    }
    if (min > max) {
      throw new RangeError('Минимум не может быть больше максимума.');
    }
    return min + Math.floor(this.next() * (max - min + 1));
  }

  pick(array) {
    if (!Array.isArray(array) || array.length === 0) {
      throw new TypeError('Нельзя выбрать элемент из пустого массива.');
    }
    return array[this.int(0, array.length - 1)];
  }

  shuffle(array) {
    if (!Array.isArray(array)) {
      throw new TypeError('Перемешиваемый объект должен быть массивом.');
    }
    const result = array.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
      const otherIndex = this.int(0, index);
      [result[index], result[otherIndex]] = [result[otherIndex], result[index]];
    }
    return result;
  }

  chance(probability) {
    if (typeof probability !== 'number' || !Number.isFinite(probability) || probability < 0 || probability > 1) {
      throw new RangeError('Вероятность должна быть числом от 0 до 1.');
    }
    return this.next() < probability;
  }
}

export function hashSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  const text = String(seed ?? '');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createRng(seed = 1) {
  return new Rng(seed);
}

export function mulberry32(seed = 1) {
  return createRng(seed);
}

export default Rng;
