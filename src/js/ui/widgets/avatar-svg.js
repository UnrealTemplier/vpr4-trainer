import { getCompanionItem } from '../../state/gamification.js';

export const AVATAR_BASES = Object.freeze([
  { id: 'owl', name: 'Сова' },
  { id: 'fox', name: 'Лисёнок' },
  { id: 'robot', name: 'Робот' },
]);

const ACCESSORY_PLACEMENTS = {
  glasses: [56, 14, 128, 128],
  cap: [55, 18, 130, 110],
  hat: [55, 18, 130, 110],
  crown: [55, 14, 130, 110],
  scarf: [55, 137, 130, 105],
  bowtie: [78, 137, 84, 84],
  headphones: [42, 48, 156, 156],
  backpack: [70, 120, 100, 100],
  wings: [20, 90, 200, 130],
  antenna: [75, 5, 90, 90],
  cape: [45, 105, 150, 135],
  star: [150, 125, 70, 70],
  flower: [150, 125, 70, 70],
  moon: [150, 125, 70, 70],
  vest: [65, 115, 110, 110],
};

const BASE_ACCESSORY_PLACEMENTS = {
  owl: { glasses: [56, 14, 128, 128] },
  fox: { glasses: [52, 14, 136, 136] },
  robot: { glasses: [52, 30, 136, 136] },
};

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[character]);
}

function avatarSource(value) {
  if (value?.profile?.avatar) return value.profile.avatar;
  if (value?.avatar && typeof value.avatar === 'object') return value.avatar;
  return value && typeof value === 'object' ? value : {};
}

function owlMarkup() {
  return `
    <ellipse cx="120" cy="151" rx="69" ry="73" fill="#5b9bd5"/>
    <path d="M58 130c-25 12-26 55 4 67 12-22 14-45 10-67zM182 130c25 12 26 55-4 67-12-22-14-45-10-67z" fill="#2764d8"/>
    <circle cx="120" cy="83" r="59" fill="#a9d6f5"/>
    <path d="M70 45 82 18l22 25M170 45l-12-27-22 25" fill="#5b9bd5" stroke="#2764d8" stroke-width="4" stroke-linejoin="round"/>
    <circle cx="96" cy="78" r="23" fill="#ffffff"/><circle cx="144" cy="78" r="23" fill="#ffffff"/>
    <circle cx="96" cy="78" r="9" fill="#213547"/><circle cx="144" cy="78" r="9" fill="#213547"/>
    <circle cx="93" cy="74" r="3" fill="#ffffff"/><circle cx="141" cy="74" r="3" fill="#ffffff"/>
    <path d="m120 91-13 15h26z" fill="#d99a17"/>
    <path d="M96 207v15m48-15v15M84 222h24m24 0h24" fill="none" stroke="#9a6700" stroke-width="6" stroke-linecap="round"/>
    <path d="M93 153c17 12 37 12 54 0" fill="none" stroke="#e7efff" stroke-width="5" stroke-linecap="round"/>
  `;
}

function foxMarkup() {
  return `
    <path d="M174 164c47-7 50 32 26 60-19-9-31-25-35-43z" fill="#c26a3a"/>
    <ellipse cx="120" cy="157" rx="60" ry="68" fill="#d9824f"/>
    <path d="M65 70 55 18l40 35M175 70l10-52-40 35" fill="#c26a3a" stroke="#9a4f2d" stroke-width="4" stroke-linejoin="round"/>
    <path d="M70 48 65 30l20 20M170 48l5-18-20 20" fill="#f7c6a5"/>
    <circle cx="120" cy="91" r="60" fill="#d9824f"/>
    <path d="M76 90c20 45 68 45 88 0-10 55-78 55-88 0z" fill="#fff4e8"/>
    <circle cx="94" cy="82" r="8" fill="#213547"/><circle cx="146" cy="82" r="8" fill="#213547"/>
    <circle cx="91" cy="79" r="3" fill="#ffffff"/><circle cx="143" cy="79" r="3" fill="#ffffff"/>
    <path d="m120 105-10 9h20z" fill="#213547"/>
    <path d="M120 114v10m0 0c-8 10-18 8-22 2m22-2c8 10 18 8 22 2" fill="none" stroke="#213547" stroke-width="3" stroke-linecap="round"/>
    <path d="M96 207v15m48-15v15M84 222h24m24 0h24" fill="none" stroke="#9a4f2d" stroke-width="6" stroke-linecap="round"/>
  `;
}

function robotMarkup() {
  return `
    <path d="M120 40V18" stroke="#5d6b7a" stroke-width="7" stroke-linecap="round"/>
    <circle cx="120" cy="15" r="10" fill="#168aad"/>
    <rect x="55" y="40" width="130" height="100" rx="24" fill="#a9c7d8" stroke="#5d6b7a" stroke-width="5"/>
    <rect x="70" y="70" width="100" height="55" rx="14" fill="#213547"/>
    <circle cx="94" cy="98" r="10" fill="#8ab4f8"/><circle cx="146" cy="98" r="10" fill="#8ab4f8"/>
    <path d="M103 122h34" stroke="#8ab4f8" stroke-width="5" stroke-linecap="round"/>
    <rect x="70" y="145" width="100" height="70" rx="18" fill="#5b9bd5" stroke="#2764d8" stroke-width="5"/>
    <circle cx="120" cy="180" r="17" fill="#e7efff"/><path d="m120 168 4 9 10 1-8 7 2 10-8-5-8 5 2-10-8-7 10-1z" fill="#d99a17"/>
    <path d="M55 160 30 190m155-30 25 30" fill="none" stroke="#5d6b7a" stroke-width="12" stroke-linecap="round"/>
    <path d="M90 215v15m60-15v15M70 230h40m20 0h40" fill="none" stroke="#5d6b7a" stroke-width="8" stroke-linecap="round"/>
  `;
}

function baseMarkup(base) {
  if (base === 'fox') return foxMarkup();
  if (base === 'robot') return robotMarkup();
  return owlMarkup();
}

function accessoryMarkup(item, base) {
  if (!item?.svg) return '';
  const placement = BASE_ACCESSORY_PLACEMENTS[base]?.[item.shape]
    ?? ACCESSORY_PLACEMENTS[item.shape]
    ?? [70, 70, 100, 100];
  const [x, y, width, height] = placement;
  const inner = item.svg
    .replace(/^<svg\b[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '');
  return `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="0 0 64 64" aria-hidden="true">${inner}</svg>`;
}

function backgroundMarkup(bgId) {
  switch (bgId) {
    case 'bg_classroom':
      return '<rect width="240" height="240" rx="24" fill="#f5eedc"/>'
        + '<rect x="26" y="34" width="188" height="104" rx="10" fill="#2d6a4f" stroke="#8d6e63" stroke-width="8"/>'
        + '<path d="M52 74h78M52 98h54M150 68h40M150 88h32" stroke="#ffffff" stroke-width="5" stroke-linecap="round" opacity=".85"/>'
        + '<rect x="0" y="182" width="240" height="58" fill="#d7ccc8"/>'
        + '<rect x="24" y="170" width="192" height="14" rx="4" fill="#a1887f"/>';
    case 'bg_forest':
      return '<rect width="240" height="240" rx="24" fill="#e6f2ff"/>'
        + '<circle cx="188" cy="46" r="22" fill="#ffe082" opacity=".9"/>'
        + '<path d="M0 176c60-20 120 14 240-10v74H0z" fill="#8d9b6a"/>'
        + '<rect x="44" y="128" width="12" height="58" fill="#6b4226"/>'
        + '<circle cx="50" cy="108" r="38" fill="#e07a22"/>'
        + '<rect x="184" y="124" width="12" height="62" fill="#6b4226"/>'
        + '<circle cx="190" cy="102" r="42" fill="#c85a17"/>';
    case 'bg_library':
      return '<rect width="240" height="240" rx="24" fill="#f3ebe1"/>'
        + '<rect x="18" y="24" width="204" height="192" rx="8" fill="#8d6e63"/>'
        + '<rect x="30" y="38" width="180" height="44" fill="#5d4037"/>'
        + '<rect x="30" y="98" width="180" height="44" fill="#5d4037"/>'
        + '<rect x="30" y="158" width="180" height="44" fill="#5d4037"/>'
        + '<rect x="40" y="44" width="20" height="38" fill="#356396"/>'
        + '<rect x="64" y="48" width="16" height="34" fill="#c26a3a"/>'
        + '<rect x="160" y="44" width="22" height="38" fill="#237a57"/>'
        + '<rect x="186" y="48" width="16" height="34" fill="#d99a17"/>'
        + '<rect x="42" y="104" width="18" height="38" fill="#9775d8"/>'
        + '<rect x="172" y="106" width="24" height="36" fill="#b42318"/>'
        + '<rect x="40" y="164" width="24" height="38" fill="#168aad"/>'
        + '<rect x="168" y="164" width="20" height="38" fill="#c26a3a"/>';
    case 'bg_mountains':
      return '<rect width="240" height="240" rx="24" fill="#f9d8b4"/>'
        + '<circle cx="176" cy="58" r="28" fill="#ffe699"/>'
        + '<path d="M0 208 78 86l66 122z" fill="#5c7ea3"/>'
        + '<path d="M84 208 166 64l74 144z" fill="#3f628a"/>'
        + '<path d="M142 106 166 64l24 42-24-12z" fill="#ffffff"/>'
        + '<path d="M58 118 78 86l20 32-20-9z" fill="#eef4fb"/>'
        + '<rect x="0" y="198" width="240" height="42" fill="#4f6d7a"/>';
    case 'bg_night_sky':
      return '<rect width="240" height="240" rx="24" fill="#1b2b4a"/>'
        + '<circle cx="182" cy="54" r="24" fill="#f8e3a3"/>'
        + '<circle cx="194" cy="48" r="20" fill="#1b2b4a"/>'
        + '<circle cx="44" cy="48" r="4" fill="#fff7cc"/>'
        + '<circle cx="96" cy="36" r="3" fill="#fff7cc"/>'
        + '<circle cx="62" cy="112" r="3.5" fill="#fff7cc"/>'
        + '<circle cx="204" cy="126" r="3" fill="#fff7cc"/>'
        + '<circle cx="144" cy="84" r="2.5" fill="#fff7cc"/>'
        + '<path d="M0 192c70-22 140 16 240-14v62H0z" fill="#243a63"/>';
    case 'bg_space':
      return '<rect width="240" height="240" rx="24" fill="#121830"/>'
        + '<circle cx="42" cy="42" r="3.5" fill="#ffffff"/>'
        + '<circle cx="196" cy="46" r="4" fill="#ffe599"/>'
        + '<circle cx="184" cy="182" r="3" fill="#ffffff"/>'
        + '<circle cx="52" cy="176" r="3" fill="#a9d6f5"/>'
        + '<circle cx="122" cy="28" r="2.5" fill="#ffffff"/>'
        + '<circle cx="206" cy="108" r="2.5" fill="#a9d6f5"/>'
        + '<circle cx="54" cy="96" r="22" fill="#5b6ee1" opacity=".85"/>'
        + '<ellipse cx="54" cy="96" rx="34" ry="8" fill="none" stroke="#a9d6f5" stroke-width="4" transform="rotate(-18 54 96)" opacity=".85"/>';
    default:
      return '<rect width="240" height="240" rx="24" fill="#eef4fb"/>';
  }
}

export function createAvatarSvg(value = {}) {
  const avatar = avatarSource(value);
  const base = AVATAR_BASES.some((item) => item.id === avatar.base) ? avatar.base : 'owl';
  const baseName = AVATAR_BASES.find((item) => item.id === base)?.name ?? 'Сова';
  const equipped = Array.isArray(avatar.equipped) ? avatar.equipped : [];
  const equippedItems = equipped
    .map((itemId) => getCompanionItem(itemId))
    .filter(Boolean);
  const backgroundItem = equippedItems.find((item) => item.slot === 'background') ?? null;
  const accessories = equippedItems
    .filter((item) => item.slot !== 'background')
    .map((item) => accessoryMarkup(item, base))
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" role="img" aria-label="Компаньон: ${escapeText(baseName)}" class="avatar-svg">`
    + `<title>Компаньон: ${escapeText(baseName)}</title>`
    + '<defs><clipPath id="avatar-bg-clip"><rect width="240" height="240" rx="24"/></clipPath></defs>'
    + `<g clip-path="url(#avatar-bg-clip)">${backgroundMarkup(backgroundItem?.id ?? null)}</g>`
    + baseMarkup(base)
    + accessories
    + '</svg>';
}

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для компаньона.');
  }
  return container;
}

export class AvatarSvgWidget {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    this.options = options ?? {};
    this.avatar = this.options.avatar ?? this.options;
    this.render();
  }

  render(avatar = this.avatar) {
    this.avatar = avatar;
    this.container.replaceChildren();
    const host = this.document.createElement('div');
    host.className = 'avatar-preview';
    host.innerHTML = createAvatarSvg(avatar);
    this.container.append(host);
    this.host = host;
    return host;
  }

  setAvatar(avatar) {
    return this.render(avatar);
  }

  destroy() {
    this.container.replaceChildren();
  }
}

export function renderAvatarSvg(container, avatar = {}) {
  return new AvatarSvgWidget(container, { avatar });
}

export const buildAvatarSvg = createAvatarSvg;
export const renderAvatar = renderAvatarSvg;
export const createAvatarSvgWidget = renderAvatarSvg;
export default createAvatarSvg;
