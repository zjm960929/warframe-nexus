import { relativeLuminance } from './custom-colors.js';

const DARK_FOREGROUND = '#1c2429';
const LIGHT_FOREGROUND = '#f6f3ec';
const LIGHT_FOREGROUND_LUMINANCE_THRESHOLD = 0.42;

function palette(bgLight, bgDark, badgeLight, badgeDark) {
  return {
    bg: { light: bgLight, dark: bgDark },
    badge: { light: badgeLight, dark: badgeDark },
  };
}

const hollvaniaAutumn = palette('#f7edc6', '#6b5d2c', '#854d0e', '#fde68a');

// Rotation color lookup keyed by destination id, then rotation state. Entries
// define the cycle card background and the state-badge background used by the
// current rotation and the "next rotation" row.
//
// Each palette(...) call takes four positional columns in this exact order:
//   1. bgLight    - card background in the light theme
//   2. bgDark     - card background in the dark theme
//   3. badgeLight - state-badge background in the light theme
//   4. badgeDark  - state-badge background in the dark theme
export const CYCLE_STATE_COLORS = {
  cetus: {
    day: palette('#e5e7eb', '#5b6b7d', '#475569', '#dbeafe'),
    night: palette('#374151', '#283750', '#c7d2fe', '#a5b4fc'),
  },
  vallis: {
    warm: palette('#f5e6cd', '#6b4e2e', '#b45309', '#fde68a'),
    cold: palette('#dbe8f5', '#315879', '#0369a1', '#bae6fd'),
  },
  cambion: {
    fass: palette('#f6dfd4', '#6f3b2c', '#c2410c', '#fdba74'),
    vome: palette('#dce7f5', '#2f5278', '#0369a1', '#bae6fd'),
  },
  zariman: {
    corpus: palette('#d9eaf2', '#2e5b6e', '#0e7490', '#a5f3fc'),
    grineer: palette('#f2ded6', '#6e4138', '#b91c1c', '#fecaca'),
  },
  duviri: {
    joy: palette('#f5eccb', '#695a2a', '#854d0e', '#fde68a'),
    anger: palette('#f3dcd8', '#6b3838', '#b91c1c', '#fecaca'),
    envy: palette('#dcefdf', '#2f5b42', '#15803d', '#bbf7d0'),
    sorrow: palette('#dbe5f1', '#354b70', '#1d4ed8', '#bfdbfe'),
    fear: palette('#e7dff2', '#4f3d73', '#6d28d9', '#ddd6fe'),
  },
  hollvania: {
    spring: palette('#dff0df', '#35624a', '#15803d', '#bbf7d0'),
    summer: palette('#f5dcd8', '#6e3838', '#b91c1c', '#fecaca'),
    autumn: hollvaniaAutumn,
    fall: hollvaniaAutumn,
    winter: palette('#dce9f2', '#345568', '#0e7490', '#a5f3fc'),
  },
};

export const DEFAULT_CYCLE_COLORS = {
  current: palette('#fbfaf7', '#1f2a34', '#475569', '#cbd5e1'),
  next: palette('#f1eee6', '#27343f', '#475569', '#cbd5e1'),
};

export function resolveCycleColors(destinationId, state, role = 'current') {
  const states = Object.hasOwn(CYCLE_STATE_COLORS, destinationId)
    ? CYCLE_STATE_COLORS[destinationId]
    : null;
  if (states && Object.hasOwn(states, state)) return states[state];
  return DEFAULT_CYCLE_COLORS[role === 'next' ? 'next' : 'current'];
}

// Pick a readable text color for the given background (card or state badge):
// light backgrounds get the dark foreground, dark backgrounds get the light
// foreground, based on the background's relative luminance.
export function cycleForegroundFor(background) {
  return relativeLuminance(background) > LIGHT_FOREGROUND_LUMINANCE_THRESHOLD
    ? DARK_FOREGROUND
    : LIGHT_FOREGROUND;
}

function roleVariables(role, colors) {
  return {
    [`--cycle-${role}-bg-light`]: colors.bg.light,
    [`--cycle-${role}-bg-dark`]: colors.bg.dark,
    [`--cycle-${role}-fg-light`]: cycleForegroundFor(colors.bg.light),
    [`--cycle-${role}-fg-dark`]: cycleForegroundFor(colors.bg.dark),
    [`--cycle-${role}-badge-light`]: colors.badge.light,
    [`--cycle-${role}-badge-dark`]: colors.badge.dark,
    [`--cycle-${role}-badge-fg-light`]: cycleForegroundFor(colors.badge.light),
    [`--cycle-${role}-badge-fg-dark`]: cycleForegroundFor(colors.badge.dark),
  };
}

export function cycleStyleVariables(currentColors, nextColors = null) {
  const variables = roleVariables('current', currentColors);
  if (nextColors) {
    Object.assign(variables, roleVariables('next', nextColors));
  }
  return variables;
}
