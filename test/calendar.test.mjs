import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CALENDAR_BIRTHDAYS,
  CALENDAR_BIRTHDAY_YEAR,
  CALENDAR_SEASON_MONTHS,
  mergeCalendarBirthdays,
} from '../public/js/calendar-birthdays.js';
import { createLocalizer } from '../public/js/localize.js';

const read = (relativePath) => readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8');

const live = read('public/js/pages/live.js');
const css = read('public/assets/css/styles.css');
const zhLocale = JSON.parse(read('public/locales/zh-CN.json'));
const enLocale = JSON.parse(read('public/locales/en.json'));
const loc = createLocalizer('zh', JSON.parse(read('public/data/terms.zh.json')));

test('worldstate registers the 1999 Calendar as a completable module', () => {
  const completable = live.match(/const COMPLETABLE_MODULES = new Set\(\[[\s\S]*?\]\);/)?.[0] ?? '';
  assert.match(completable, /'calendar'/);
  assert.match(live, /\{ key: 'calendar', labelKey: 'section\.calendar', span: 'flex', preferred: 8, min: 4, max: 12 \}/);
  assert.match(live, /calendar: renderCalendar\(currentModel, i18n, loc\)/);
});

test('the calendar module renders two-line rows without column headings', () => {
  const calendar = live.match(/function renderCalendar\(model, i18n, loc\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(calendar, /badge\(seasonLabel, 'gold'\)/);
  assert.match(calendar, /titleBadge: seasonBadge/);
  assert.doesNotMatch(calendar, /calendar-summary|i18n\.t\('calendar\.season'\)/);
  assert.match(calendar, /calendar-event__meta/);
  assert.match(calendar, /calendar-event__date/);
  assert.match(calendar, /calendar-event__detail/);
  assert.match(calendar, /el\('div', \{ class: 'calendar-list-wrap' \},/);
  assert.doesNotMatch(calendar, /calendar\.listLabel|tabindex:\s*0|role:\s*'region'/);
  assert.doesNotMatch(calendar, /calendar\.date|calendar\.detail|i18n\.t\('calendar\.type'\)/);
  assert.doesNotMatch(calendar, /calendar-table|el\('table'|el\('thead'/);
  assert.match(calendar, /timeElement\(i18n, calendar\.end, 'countdown'\)/);
  assert.doesNotMatch(css, /\.calendar-table\b/);
  assert.doesNotMatch(css, /\.calendar-summary|\.calendar-season\b/);
  assert.match(css, /\.calendar-event__meta\s*\{[^}]*justify-content:\s*space-between/);
  assert.match(css, /\.calendar-event\s*\{[^}]*display:\s*grid/);
  assert.match(css, /\.calendar-event__detail\s*\{[^}]*white-space:\s*pre-line/);
  assert.doesNotMatch(css, /\.calendar-list-wrap\s*\{[^}]*(?:max-block-size|overflow|overscroll-behavior)/);
  assert.doesNotMatch(css, /\.calendar-list-wrap:focus-visible/);
});

test('task and override rows drop their titles and keep only the effect', () => {
  const detail = live.match(/function calendarEventDetail\(event, i18n, loc\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(
    detail,
    /if \(event\.type === 'challenge' \|\| event\.type === 'upgrade'\) \{\s*return calendarDetailText\(loc, event\.description\) \|\| loc\.text\(event\.title\);/,
  );
});

test('same-day rewards and overrides are merged into multi-line choice rows', () => {
  const calendar = live.match(/function renderCalendar\(model, i18n, loc\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(calendar, /day\.events\.filter\(\(event\) => event\.type === 'reward'\)/);
  assert.match(calendar, /day\.events\.filter\(\(event\) => event\.type === 'upgrade'\)/);
  assert.match(calendar, /calendarChoiceDetail\(i18n, loc, 'reward', rewardDetail\)/);
  assert.match(calendar, /upgradeEvents\.map\(\(event\) => calendarEventDetail\(event, i18n, loc\)\)/);
  assert.match(calendar, /if \(event\.type === 'reward'\) \{\s*if \(rewardRendered\) continue;/);
  assert.match(calendar, /if \(event\.type === 'upgrade'\) \{\s*if \(upgradeRendered\) continue;/);
  const choice = live.match(/function calendarChoiceDetail\(i18n, loc, type, items\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(choice, /calendarChoiceLabel\(i18n, type, values\.length\)/);
  assert.match(choice, /values\.map\(\(value\) => `• \$\{value\}`\)\.join\('\\n'\)/);
  assert.match(choice, /loc\.isZh \? '：' : ': '/);
  const rewardLabel = live.match(/function calendarRewardLabel\(event, i18n, loc\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(rewardLabel, /loc\.item\(event\.title, event\.uniqueName\)/);
  assert.match(rewardLabel, /event\.title === 'Riven'.*calendar\.rivenMod/);
});

test('official 1999 override names and descriptions localize from the terms table', () => {
  const samples = [
    ['text', 'Bad Medicine', '劣质医疗'],
    ['text', 'Sharing is Caring', '有福同享'],
    ['text', 'Frequent Flyer Benefits', '航班常客'],
    ['sentence', 'Health Orbs create a 10m wide explosion on pickup, damaging enemies. Gain +50 Armor for each enemy hit, for 30s.', '生命球拾取后会产生范围 10 米的爆炸，伤害附近的敌人。每击中一个敌人，增加 50 护甲，持续 30 秒。'],
    ['sentence', 'Every 10th ability cast makes the next one free for yourself and allies.', '每施放 10 次技能，玩家和友军获得一次不消耗能量的技能施放机会。'],
    ['sentence', 'Reload Speed, Fire Rate, Cast speed and Melee attack speed are increased 100% while airborne.', '在空中时，装填速度、射速、施放速度和近战攻击速度增加 100%。'],
    ['sentence', 'Each meter traveled grants 1 Electricity Damage. Attacking consumes 10% of the accumulated charge.', '每移动 1 米可获得 1 电击伤害。攻击会消耗 10% 的累积伤害。'],
  ];
  for (const [method, input, expected] of samples) {
    assert.equal(loc[method](input), expected, input);
  }
});

test('Riven rewards are renamed to Riven Mod', () => {
  const rewardLabel = live.match(/function calendarRewardLabel\(event, i18n, loc\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(rewardLabel, /if \(event\.title === 'Riven'\) return i18n\.t\('calendar\.rivenMod'\);/);
  assert.equal(zhLocale['calendar.rivenMod'], '裂罅 Mod');
  assert.equal(enLocale['calendar.rivenMod'], 'Riven Mod');
});

test('calendar types and labels are localised in both languages', () => {
  assert.deepEqual(
    [
      zhLocale['section.calendar'],
      zhLocale['calendar.chooseRewardTwo'],
      zhLocale['calendar.chooseRewardThree'],
      zhLocale['calendar.chooseRewardMany'],
      zhLocale['calendar.chooseUpgradeTwo'],
      zhLocale['calendar.chooseUpgradeThree'],
      zhLocale['calendar.chooseUpgradeMany'],
      zhLocale['calendar.rivenMod'],
      zhLocale['calendar.type.challenge'],
      zhLocale['calendar.type.reward'],
      zhLocale['calendar.type.upgrade'],
      zhLocale['calendar.type.birthday'],
    ],
    [
      '1999 日历',
      '奖励二选一',
      '奖励三选一',
      '奖励 {count} 选一',
      '覆写二选一',
      '覆写三选一',
      '覆写 {count} 选一',
      '裂罅 Mod',
      '任务',
      '报酬',
      '覆写',
      '生日',
    ],
  );
  assert.deepEqual(
    [
      enLocale['section.calendar'],
      enLocale['calendar.chooseRewardTwo'],
      enLocale['calendar.chooseRewardThree'],
      enLocale['calendar.chooseRewardMany'],
      enLocale['calendar.chooseUpgradeTwo'],
      enLocale['calendar.chooseUpgradeThree'],
      enLocale['calendar.chooseUpgradeMany'],
      enLocale['calendar.rivenMod'],
      enLocale['calendar.type.challenge'],
      enLocale['calendar.type.reward'],
      enLocale['calendar.type.upgrade'],
      enLocale['calendar.type.birthday'],
    ],
    [
      '1999 Calendar',
      'Choose one of two rewards',
      'Choose one of three rewards',
      'Choose one of {count} rewards',
      'Choose one of two overrides',
      'Choose one of three overrides',
      'Choose one of {count} overrides',
      'Riven Mod',
      'Task',
      'Reward',
      'Override',
      'Birthday',
    ],
  );
  assert.equal(zhLocale['calendar.listLabel'], undefined);
  assert.equal(zhLocale['calendar.season'], undefined);
  assert.equal(zhLocale['calendar.date'], undefined);
  assert.equal(zhLocale['calendar.type'], undefined);
  assert.equal(zhLocale['calendar.detail'], undefined);
});

test('calendar type badges use pills that match the reward color, including overrides', () => {
  const badges = live.match(/const CALENDAR_TYPE_BADGES = \{[\s\S]*?\n\};/)?.[0] ?? '';
  assert.match(badges, /challenge: 'blue'/);
  assert.match(badges, /reward: 'gold'/);
  assert.match(badges, /upgrade: 'gold'/);
  assert.match(badges, /birthday: 'gold'/);
  assert.match(badges, /other: 'muted'/);
});

test('reward and override choices label their category and prefix every option with a bullet', () => {
  assert.equal(zhLocale['calendar.chooseRewardTwo'], '奖励二选一');
  assert.equal(zhLocale['calendar.chooseUpgradeThree'], '覆写三选一');
  assert.equal(enLocale['calendar.chooseRewardTwo'], 'Choose one of two rewards');
  assert.equal(enLocale['calendar.chooseUpgradeThree'], 'Choose one of three overrides');
  const choice = live.match(/function calendarChoiceDetail\(i18n, loc, type, items\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(choice, /if \(values\.length <= 1\) return values\[0\] \|\| '';/);
  assert.match(choice, /values\.map\(\(value\) => `• \$\{value\}`\)\.join\('\\n'\)/);
});

test('official Chinese calendar challenge and override text resolves from the terms table', () => {
  const cases = [
    ['sentence', 'Kill 75 Scaldra Troops with Melee Weapons', '使用近战武器击杀 75 名炽蛇军敌人。'],
    ['sentence', 'Kill 150 Scaldra Troops with Melee Weapons', '使用近战武器击杀 150 名炽蛇军敌人。'],
    ['sentence', 'Kill 300 Enemies with Abilities', '使用技能击杀 300 名敌人。'],
    ['sentence', 'On Energy Pickup increase ability range by 10% for 10s.', '拾起能量时技能范围增加 10%，持续 10 秒。'],
    ['sentence', 'Weakpoint kills have a 25% chance to generate an Universal Orb.', '弱点击杀有 25% 的几率生成通用补给球。'],
    ['sentence', 'Triggering a status proc has a 10% chance to reload the triggering bullet into the clip.', '造成异常状态有 10% 的几率将该发子弹重新装入弹匣中。'],
    ['sentence', 'Increase Ability Strength +25%.\n+25% Ability Strength', '增加 25% 技能强度。'],
    ['text', 'Tickshots', '射击戏法'],
    ['text', 'Electric Damage Per Distance', '电势积累'],
    ['sentence', '[PH] Electric Damage Per Distance Desc', '每移动 1 米可获得 1 电击伤害。攻击会消耗 10% 的累积伤害。'],
    ['sentence', 'Every 10th shot adds 10 Blast stacks on hit.', '每第 10 次射击命中时造成 10 层爆炸异常状态。'],
    ['sentence', 'Attacks from Specters or Companions have a 25% chance to cause Radiation Status.', '魅影或同伴的攻击有 25% 的几率触发辐射异常状态。'],
    ['sentence', 'Add 25% Status Damage and Electricity Status Chance to all weapons.', '为所有武器增加 25% 的异常状态伤害和电击异常状态触发几率。'],
    ['sentence', 'Add 25% Gas Status Chance to Primary and Secondary weapons.', '主要武器和次要武器增加 25% 毒气触发几率。'],
    ['sentence', 'Every 5th ability cast applies a Magnetic Status Effect to an enemy in front of you within 50m.', '每施放第 5 次技能都会对前方 50 米内的敌人造成磁力异常状态。'],
    ['sentence', 'Magnetic Status Effects also pull in enemies within 1m per stack.', '磁力异常状态会将 1 米范围内的敌人拉近，每层磁力异常状态将增加 1 米范围。'],
    ['sentence', 'On Damaged 10% chance to set off a 250 damage, 5m radius blast of radiation on taking damage.', '受到伤害时有 10% 的几率触发 250 伤害、5 米范围的辐射爆炸。'],
    ['sentence', 'On Cold Status Effect increase ability range by 10% for 10s.', '触发冰冻异常状态时技能范围增加 10%，持续 10 秒。'],
    ['sentence', 'On Damaged 10% chance to set off a 250 damage, 5m radius blast of Radiation.', '受到伤害时有 10% 的几率触发 250 伤害、5 米范围的辐射爆炸。'],
  ];
  for (const [method, input, expected] of cases) {
    assert.equal(loc[method](input), expected, input);
  }
});

test('static birthdays provide the requested names, dates and formatting hook', () => {
  assert.equal(CALENDAR_BIRTHDAY_YEAR, 1999);
  assert.deepEqual(
    CALENDAR_BIRTHDAYS.map((birthday) => [birthday.month, birthday.day, birthday.zh, birthday.en]),
    [
      [1, 1, '卡娅', 'Kaya'],
      [2, 14, '莱蒂', 'Lettie'],
      [3, 15, '米尼娃', 'Minerva'],
      [5, 23, '阿米尔', 'Amir'],
      [6, 15, '弗莱尔', 'Flare'],
      [7, 10, '碧', 'Aoi'],
      [11, 2, '埃莉诺', 'Eleanor'],
      [11, 3, '亚瑟', 'Arthur'],
      [12, 4, '昆西', 'Quincy'],
      [12, 21, '维利米尔', 'Velimir'],
    ],
  );
  assert.match(live, /import \{ mergeCalendarBirthdays \} from '\.\.\/calendar-birthdays\.js';/);
  assert.match(live, /for \(const day of mergeCalendarBirthdays\(calendar\.days, calendar\.season\)\)/);
  const typeNode = live.match(/function calendarEventTypeNode\(i18n, event\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(typeNode, /return badge\(calendarEventTypeLabel\(i18n, event\), CALENDAR_TYPE_BADGES\[event\.type\]/);
  assert.match(live, /birthday: 'gold'/);
  assert.doesNotMatch(live, /calendar-event__birthday|【\$\{i18n\.t\('calendar\.type\.birthday'\)\}/);
  assert.doesNotMatch(css, /\.calendar-event__birthday\b/);
  assert.match(live, /calendar-event__detail--name/);
});

test('birthdays are limited to the active calendar season', () => {
  assert.deepEqual(CALENDAR_SEASON_MONTHS, {
    winter: [1, 2, 3],
    spring: [4, 5, 6],
    summer: [7, 8, 9],
    autumn: [10, 11, 12],
    fall: [10, 11, 12],
  });
  const names = (season) => mergeCalendarBirthdays([], season).map((day) => day.events[0].birthdayName.zh);
  assert.deepEqual(names('winter'), ['卡娅', '莱蒂', '米尼娃']);
  assert.deepEqual(names('spring'), ['阿米尔', '弗莱尔']);
  assert.deepEqual(names('summer'), ['碧']);
  assert.deepEqual(names('autumn'), ['埃莉诺', '亚瑟', '昆西', '维利米尔']);
  assert.deepEqual(names('fall'), names('autumn'));
  assert.deepEqual(names('Spring'), names('spring'));
  assert.deepEqual(names(''), []);
  assert.deepEqual(names('unknown'), []);
  assert.deepEqual(names('constructor'), []);
});

test('current-season birthdays merge into existing days and sort chronologically', () => {
  const merged = mergeCalendarBirthdays([
    {
      date: '1999-05-23T00:00:00.000Z',
      events: [{ type: 'challenge', title: 'Existing' }],
    },
    {
      date: '1999-04-04T00:00:00.000Z',
      events: [{ type: 'reward', title: 'Existing reward' }],
    },
  ], 'spring');
  assert.equal(merged.length, 3);
  assert.equal(merged[0].date, '1999-04-04T00:00:00.000Z');
  assert.equal(merged.at(-1).date, '1999-06-15T00:00:00.000Z');
  assert.deepEqual(
    merged.map((day) => day.date),
    [...merged].sort((left, right) => Date.parse(left.date) - Date.parse(right.date)).map((day) => day.date),
  );
  const overlap = merged.find((day) => day.date === '1999-05-23T00:00:00.000Z');
  assert.equal(overlap.events.length, 2);
  assert.equal(overlap.events[1].type, 'birthday');
  assert.deepEqual(overlap.events[1].birthdayName, { zh: '阿米尔', en: 'Amir' });
});

test('static birthdays do not duplicate birthdays supplied by the worldstate', () => {
  const merged = mergeCalendarBirthdays([
    {
      date: '1999-05-23T00:00:00.000Z',
      events: [{
        type: 'birthday',
        rawType: 'Birthday',
        title: 'Amir',
        description: 'Happy Birthday',
        uniqueName: '',
      }],
    },
  ], 'spring');
  const birthdayDays = merged.filter((day) => day.events.some((event) => event.type === 'birthday'));
  assert.equal(birthdayDays.length, 2);
  const amirDay = merged.find((day) => day.date === '1999-05-23T00:00:00.000Z');
  assert.equal(amirDay.events.filter((event) => event.type === 'birthday').length, 1);
  assert.deepEqual(amirDay.events[0].birthdayName, { zh: '阿米尔', en: 'Amir' });
  assert.equal(amirDay.events[0].description, 'Happy Birthday');
});

test('every known official calendar challenge and override description resolves to Chinese', () => {
  const official = JSON.parse(read('node_modules/warframe-worldstate-data/dist/data/languages.json'));
  const challenges = Object.keys(official).filter((key) => (
    key.startsWith('/Lotus/Types/Challenges/Calendar1999/')
  ));
  const upgrades = Object.keys(official).filter((key) => (
    key.startsWith('/Lotus/Upgrades/Calendar/')
  ));
  assert.equal(challenges.length, 34);
  assert.equal(upgrades.length, 28);
  for (const key of challenges) {
    assert.match(loc.sentence(official[key].desc), /[\u3400-\u9fff]/u, key);
  }
  for (const key of upgrades) {
    assert.match(loc.text(official[key].value), /[\u3400-\u9fff]/u, `${key} title`);
    const description = loc.sentence(official[key].desc);
    assert.match(description, /[\u3400-\u9fff]/u, `${key} description`);
    assert.doesNotMatch(description, /<[^>]+>| {2,}/u, `${key} markup spacing`);
  }
});
