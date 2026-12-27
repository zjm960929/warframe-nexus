/**
 * warframe.market in-game whisper formatting.
 *
 * The text and subtype labels follow the official public
 * `42bytes-team/wfm-localization` files (`app.order.clipboard.template` and
 * `app.subtype.*`). The only intentional difference is the final application
 * suffix: `(warframe.market via Warframe Nexus)`.
 */

export const WHISPER_APP_NAME = 'Warframe Nexus';

export const WHISPER_SUBTYPE_LABELS = Object.freeze({
  en: Object.freeze({
    any: 'Any',
    all: 'All',
    regular: 'Regular',
    atragraph: 'Atragraph',
    radiant: 'Radiant',
    intact: 'Intact',
    flawless: 'Flawless',
    exceptional: 'Exceptional',
    small: 'Small',
    medium: 'Medium',
    large: 'Large',
    basic: 'Basic',
    adorned: 'Adorned',
    magnificent: 'Magnificent',
    crafted: 'Crafted',
    blueprint: 'Blueprint',
    revealed: 'Revealed',
    unrevealed: 'Unrevealed',
  }),
  'zh-hans': Object.freeze({
    any: '任何',
    all: '所有',
    regular: '一般',
    atragraph: '墨染',
    radiant: '光辉',
    intact: '完整',
    flawless: '无瑕',
    exceptional: '优良',
    small: '（小）',
    medium: '（中）',
    large: '（大）',
    basic: '（基本级）',
    adorned: '（装饰级）',
    magnificent: '（华丽级）',
    crafted: '成品',
    blueprint: '蓝图',
    revealed: '已揭示',
    unrevealed: '未揭示',
  }),
});

function whisperLanguage(lang) {
  return lang === 'zh' || lang === 'zh-hans' ? 'zh-hans' : 'en';
}

function sanitizeText(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f"]/g, '').trim();
}

function isNonNegativeInteger(value) {
  return Number.isInteger(value) && value >= 0;
}

/** Resolve an official subtype label; unknown or untranslated keys stay null. */
export function subtypeLabel(key, lang = 'en') {
  const language = whisperLanguage(lang);
  return WHISPER_SUBTYPE_LABELS[language][key]
    ?? WHISPER_SUBTYPE_LABELS.en[key]
    ?? null;
}

/**
 * Render one order using the official template. Returns null instead of
 * inventing a message when the seller, item, subtype, or numeric fields are
 * not safe to reproduce.
 */
export function buildWhisper({
  itemName,
  order,
  lang = 'en',
  appName = WHISPER_APP_NAME,
} = {}) {
  const language = whisperLanguage(lang);
  const player = order?.user?.ingameName;
  const app = sanitizeText(appName);
  if (typeof player !== 'string' || !player || !app) return null;
  // A /w target cannot contain whitespace, quotes, or control characters.
  if (/[\u0000-\u001f\u007f\s"]/.test(player)) return null;
  if (order?.type !== 'sell' && order?.type !== 'buy') return null;

  const perTrade = order.perTrade ?? 1;
  if (!Number.isInteger(perTrade) || perTrade < 1) return null;
  if (!Number.isInteger(order.platinum) || order.platinum < 1) return null;
  if (!Number.isInteger(order.quantity) || order.quantity < perTrade) return null;

  const rawItemName = typeof itemName === 'string' ? itemName : '';
  const cleanedItemName = sanitizeText(rawItemName);
  if (!cleanedItemName) return null;

  let subtype;
  if (order.subtype !== undefined && order.subtype !== null) {
    if (typeof order.subtype !== 'string' || !order.subtype) return null;
    subtype = subtypeLabel(order.subtype, language);
    if (!subtype) return null;
  }

  let modRank;
  if (order.rank !== undefined && order.rank !== null) {
    if (!isNonNegativeInteger(order.rank)) return null;
    modRank = order.rank;
  }

  const starParts = [];
  for (const [field, enLabel, zhLabel] of [
    ['cyanStars', 'cyan', '青蓝星'],
    ['amberStars', 'amber', '琥珀星'],
  ]) {
    const stars = order[field];
    if (stars === undefined || stars === null) continue;
    if (!isNonNegativeInteger(stars)) return null;
    starParts.push(language === 'zh-hans' ? `${stars} ${zhLabel}` : `${stars} ${enLabel}`);
  }
  const ayatan = starParts.length ? `(${starParts.join(', ')})` : '';

  const action = order.type === 'sell' ? 'buy' : 'sell';
  const perTradePrefix = perTrade > 1 ? `x${perTrade} ` : '';
  const price = order.platinum;
  const suffix = `(warframe.market via ${app})`;

  if (language === 'zh-hans') {
    let label = cleanedItemName;
    // The official zh-hans template places subtype after the item name and
    // keeps the subtype branch's trailing space.
    if (subtype !== undefined) label += `${subtype} `;
    if (modRank !== undefined) label += ` (等级 ${modRank})`;
    if (ayatan) label += ` ${ayatan}`;
    const actionLabel = action === 'buy' ? '购买' : '出售';
    return `/w ${player} 你好! 我想以${price}白金${actionLabel}: ${perTradePrefix}"${label}"。${suffix}`;
  }

  let label = '';
  if (subtype !== undefined) label += `${subtype} `;
  label += cleanedItemName;
  if (modRank !== undefined) label += ` (rank ${modRank})`;
  if (ayatan) label += ` ${ayatan}`;
  return `/w ${player} Hi! I want to ${action}: ${perTradePrefix}"${label}" for ${price} platinum. ${suffix}`;
}

/**
 * Build English and Simplified Chinese versions of one order. Chinese falls
 * back to the English item name when the Chinese name is missing, as in the
 * official template reference implementation.
 */
export function buildWhispers({
  itemNameZh,
  itemNameEn,
  order,
  appName = WHISPER_APP_NAME,
} = {}) {
  return {
    en: buildWhisper({
      itemName: itemNameEn,
      order,
      lang: 'en',
      appName,
    }),
    zhHans: buildWhisper({
      itemName: itemNameZh || itemNameEn,
      order,
      lang: 'zh-hans',
      appName,
    }),
  };
}
