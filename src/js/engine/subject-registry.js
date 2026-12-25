import {
  getGenerator as getMathGenerator,
  getRegisteredGenerators as getMathRegisteredGenerators,
  hasGenerator as hasMathGenerator,
} from '../generators/math/index.js';
import {
  getRussianGenerator,
  getRegisteredRussianGenerators,
  hasRussianGenerator,
} from '../generators/russian/index.js';
import {
  getRussianConfig,
  getPart1Variants,
  getPart2Variants,
  getDrillsBank as getRussianDrillsBank,
  isRussianBanksLoaded,
  preloadRussianBanks,
} from './russian-bank.js';

const registry = new Map();

export const SUBJECT_REGISTRY = registry;

function freezeStringList(values) {
  if (!Array.isArray(values)) {
    return Object.freeze([]);
  }
  return Object.freeze([...new Set(values.filter((item) => typeof item === 'string' && item.length > 0))]);
}

function normalizeParts(parts) {
  if (!Array.isArray(parts) || parts.length === 0) {
    return null;
  }
  return Object.freeze(parts.map((part) => {
    const range = Array.isArray(part?.range) && part.range.length === 2
      ? Object.freeze([Number(part.range[0]), Number(part.range[1])])
      : null;
    return Object.freeze({
      id: String(part?.id ?? ''),
      label: String(part?.label ?? part?.id ?? ''),
      title: String(part?.title ?? part?.label ?? part?.id ?? ''),
      range,
    });
  }));
}

function normalizeSubjectDescriptor(descriptor) {
  if (!descriptor || typeof descriptor !== 'object') {
    throw new TypeError('Дескриптор предмета должен быть объектом.');
  }
  const id = typeof descriptor.id === 'string' ? descriptor.id.trim() : '';
  if (!id) {
    throw new TypeError('У предмета должен быть непустой идентификатор id.');
  }
  const prefix = typeof descriptor.prefix === 'string' && descriptor.prefix.length > 0
    ? descriptor.prefix
    : `${id}_`;
  const taskIds = freezeStringList(descriptor.taskIds);
  const maxTaskNumber = Number.isInteger(descriptor.maxTaskNumber) && descriptor.maxTaskNumber >= 0
    ? descriptor.maxTaskNumber
    : taskIds.reduce((max, taskId) => {
      const match = taskId.match(/(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
  const getGeneratorFn = typeof descriptor.getGenerator === 'function' ? descriptor.getGenerator : () => null;
  const getRegisteredGeneratorsFn = typeof descriptor.getRegisteredGenerators === 'function'
    ? descriptor.getRegisteredGenerators
    : () => [];
  const hasGeneratorFn = typeof descriptor.hasGenerator === 'function'
    ? descriptor.hasGenerator
    : (taskNumberOrId) => getGeneratorFn(taskNumberOrId) !== null;
  const defaultMaxScoreFn = typeof descriptor.defaultMaxScore === 'function'
    ? descriptor.defaultMaxScore
    : () => 0;
  const preloadBanksFn = typeof descriptor.preloadBanks === 'function'
    ? descriptor.preloadBanks
    : async () => null;
  const isBanksLoadedFn = typeof descriptor.isBanksLoaded === 'function'
    ? descriptor.isBanksLoaded
    : () => true;
  const getConfigFn = typeof descriptor.getConfig === 'function'
    ? descriptor.getConfig
    : () => null;
  const getVariantsFn = typeof descriptor.getVariants === 'function'
    ? descriptor.getVariants
    : () => [];
  const getVariantByIdFn = typeof descriptor.getVariantById === 'function'
    ? descriptor.getVariantById
    : (variantId) => getVariantsFn({ verifiedOnly: false }).find((item) => item?.id === variantId) ?? null;
  const getDrillsBankFn = typeof descriptor.getDrillsBank === 'function'
    ? descriptor.getDrillsBank
    : () => ({});

  return Object.freeze({
    id,
    prefix,
    label: typeof descriptor.label === 'string' && descriptor.label.length > 0 ? descriptor.label : id,
    dativeLabel: typeof descriptor.dativeLabel === 'string' && descriptor.dativeLabel.length > 0
      ? descriptor.dativeLabel
      : (typeof descriptor.label === 'string' && descriptor.label.length > 0 ? descriptor.label : id),
    configPath: typeof descriptor.configPath === 'string' ? descriptor.configPath : '',
    taskIds,
    maxTaskNumber,
    parts: normalizeParts(descriptor.parts),
    defaultMaxScore: defaultMaxScoreFn,
    hardTaskIds: freezeStringList(descriptor.hardTaskIds),
    manualTaskIds: freezeStringList(descriptor.manualTaskIds),
    hybridTaskIds: freezeStringList(descriptor.hybridTaskIds),
    getGenerator: getGeneratorFn,
    getRegisteredGenerators: getRegisteredGeneratorsFn,
    hasGenerator: hasGeneratorFn,
    needsBankPreload: Boolean(descriptor.needsBankPreload),
    preloadBanks: preloadBanksFn,
    isBanksLoaded: isBanksLoadedFn,
    getConfig: getConfigFn,
    getVariants: getVariantsFn,
    getVariantById: getVariantByIdFn,
    getDrillsBank: getDrillsBankFn,
  });
}

export function registerSubject(descriptor) {
  const normalized = normalizeSubjectDescriptor(descriptor);
  registry.set(normalized.id, normalized);
  return normalized;
}

export function unregisterSubject(id) {
  return registry.delete(String(id ?? ''));
}

export function getSubjects() {
  return [...registry.values()];
}

export function getSubjectIds() {
  return [...registry.keys()];
}

export function getSubject(id) {
  if (typeof id !== 'string') {
    return null;
  }
  return registry.get(id) ?? null;
}

export function hasSubject(id) {
  return getSubject(id) !== null;
}

export function getAllTaskIds() {
  const all = [];
  for (const subject of registry.values()) {
    all.push(...subject.taskIds);
  }
  return all;
}

export function subjectFromTaskId(taskId) {
  const value = String(taskId ?? '');
  if (!value) {
    return null;
  }
  for (const subject of registry.values()) {
    if (subject.taskIds.includes(value)) {
      return subject.id;
    }
  }
  for (const subject of registry.values()) {
    if (value.startsWith(subject.prefix) && /^\d+$/.test(value.slice(subject.prefix.length))) {
      return subject.id;
    }
  }
  return null;
}

export function parseTaskId(taskId) {
  const value = String(taskId ?? '');
  const subject = subjectFromTaskId(value);
  if (!subject) {
    return null;
  }
  const match = value.match(/(\d+)$/);
  if (!match) {
    return null;
  }
  return { subject, number: Number(match[1]) };
}

export function isValidTaskId(taskId) {
  return getAllTaskIds().includes(String(taskId ?? ''));
}

export function isHardTaskId(taskId) {
  const value = String(taskId ?? '');
  const subjectId = subjectFromTaskId(value);
  if (!subjectId) {
    return false;
  }
  return getSubject(subjectId)?.hardTaskIds.includes(value) ?? false;
}

export function getSubjectLabel(id) {
  const subject = getSubject(id);
  return subject ? subject.label : String(id ?? '');
}

export function getSubjectDativeLabel(id) {
  const subject = getSubject(id);
  return subject ? subject.dativeLabel : String(id ?? '');
}

export function getDefaultExamHash(subject, part = null) {
  const subjectId = String(subject ?? '');
  if (subjectId === 'math' && !part) {
    return '#/exam';
  }
  if (subjectId === 'russian') {
    return `#/exam/russian/${part || 'part1'}`;
  }
  if (part) {
    return `#/exam/${subjectId}/${part}`;
  }
  return `#/exam/${subjectId}`;
}

registerSubject({
  id: 'math',
  prefix: 'math_',
  label: 'Математика',
  dativeLabel: 'математике',
  configPath: 'config/math-vpr2027.json',
  taskIds: [
    'math_01', 'math_02', 'math_03', 'math_04', 'math_05', 'math_06',
    'math_07', 'math_08', 'math_09', 'math_10', 'math_11',
  ],
  maxTaskNumber: 11,
  parts: null,
  defaultMaxScore: () => 18,
  hardTaskIds: ['math_08', 'math_10', 'math_11'],
  manualTaskIds: [],
  hybridTaskIds: [],
  getGenerator: getMathGenerator,
  getRegisteredGenerators: getMathRegisteredGenerators,
  hasGenerator: hasMathGenerator,
  needsBankPreload: false,
  preloadBanks: async () => null,
  isBanksLoaded: () => true,
  getConfig: () => null,
});

registerSubject({
  id: 'russian',
  prefix: 'rus_',
  label: 'Русский язык',
  dativeLabel: 'русскому языку',
  configPath: 'config/russian-vpr2027.json',
  taskIds: [
    'rus_01', 'rus_02', 'rus_03', 'rus_04', 'rus_05', 'rus_06', 'rus_07', 'rus_08',
    'rus_09', 'rus_10', 'rus_11', 'rus_12', 'rus_13', 'rus_14', 'rus_15',
  ],
  maxTaskNumber: 15,
  parts: [
    { id: 'part1', label: 'Часть 1', title: 'Часть 1 · Задания 1–3', range: [1, 3] },
    { id: 'part2', label: 'Часть 2', title: 'Часть 2 · Задания 4–15', range: [4, 15] },
  ],
  defaultMaxScore: (part) => (part === 'part1' ? 12 : part === 'part2' ? 24 : 36),
  hardTaskIds: ['rus_03', 'rus_11', 'rus_12', 'rus_13'],
  manualTaskIds: ['rus_01', 'rus_06', 'rus_07', 'rus_08', 'rus_09', 'rus_15'],
  hybridTaskIds: ['rus_10'],
  getGenerator: getRussianGenerator,
  getRegisteredGenerators: getRegisteredRussianGenerators,
  hasGenerator: hasRussianGenerator,
  needsBankPreload: true,
  preloadBanks: preloadRussianBanks,
  isBanksLoaded: isRussianBanksLoaded,
  getConfig: () => (isRussianBanksLoaded() ? getRussianConfig() : null),
  getVariants: ({ verifiedOnly = true, part = null } = {}) => {
    if (!isRussianBanksLoaded()) return [];
    if (part === 'part1') return getPart1Variants({ verifiedOnly });
    if (part === 'part2') return getPart2Variants({ verifiedOnly });
    return [
      ...getPart1Variants({ verifiedOnly }),
      ...getPart2Variants({ verifiedOnly }),
    ];
  },
  getVariantById: (variantId) => {
    if (!isRussianBanksLoaded()) return null;
    return [
      ...getPart1Variants({ verifiedOnly: false }),
      ...getPart2Variants({ verifiedOnly: false }),
    ].find((item) => item?.id === variantId) ?? null;
  },
  getDrillsBank: (options = {}) => (
    isRussianBanksLoaded() ? getRussianDrillsBank(options) : {}
  ),
});
