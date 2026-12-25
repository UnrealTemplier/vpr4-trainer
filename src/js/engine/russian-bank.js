import { createSubjectBankLoader, sampleUnique } from './subject-bank.js';

const loader = createSubjectBankLoader({
  subject: 'russian',
  configPath: '../../config/russian-vpr2027.json',
  bankPaths: {
    part1: '../../data/russian/variants-part1.json',
    part2: '../../data/russian/variants-part2.json',
    drills: '../../data/russian/drills-bank.json',
  },
});

/** Загружает конфигурацию и все три банка один раз. */
export function preloadRussianBanks() {
  return loader.preloadBanks();
}

export function isRussianBanksLoaded() {
  return loader.isBanksLoaded();
}

export function resetRussianBanksCache() {
  loader.resetBanksCache();
}

export function getRussianConfig() {
  return loader.getConfig();
}

export function getPart1Variants({ verifiedOnly = true } = {}) {
  return loader.getVariants({ verifiedOnly, part: 'part1' });
}

export function getPart2Variants({ verifiedOnly = true } = {}) {
  return loader.getVariants({ verifiedOnly, part: 'part2' });
}

export function getDrillsBank({ verifiedOnly = true } = {}) {
  return loader.getDrillsBank({ verifiedOnly });
}

export { sampleUnique };
