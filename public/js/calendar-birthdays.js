/**
 * Static 1999 calendar character birthdays.
 *
 * Dates use the in-game 1999 year, matching the dates returned by the
 * worldstate calendar feed. Names stay local to this display so birthdays can
 * be shown even when the worldstate event feed omits them. Only birthdays in
 * the active calendar season are merged into the schedule.
 */
export const CALENDAR_BIRTHDAY_YEAR = 1999;

export const CALENDAR_BIRTHDAYS = Object.freeze([
  Object.freeze({ month: 1, day: 1, zh: '卡娅', en: 'Kaya' }),
  Object.freeze({ month: 2, day: 14, zh: '莱蒂', en: 'Lettie' }),
  Object.freeze({ month: 3, day: 15, zh: '米尼娃', en: 'Minerva' }),
  Object.freeze({ month: 5, day: 23, zh: '阿米尔', en: 'Amir' }),
  Object.freeze({ month: 6, day: 15, zh: '弗莱尔', en: 'Flare' }),
  Object.freeze({ month: 7, day: 10, zh: '碧', en: 'Aoi' }),
  Object.freeze({ month: 11, day: 2, zh: '埃莉诺', en: 'Eleanor' }),
  Object.freeze({ month: 11, day: 3, zh: '亚瑟', en: 'Arthur' }),
  Object.freeze({ month: 12, day: 4, zh: '昆西', en: 'Quincy' }),
  Object.freeze({ month: 12, day: 21, zh: '维利米尔', en: 'Velimir' }),
]);

const AUTUMN_MONTHS = Object.freeze([10, 11, 12]);

export const CALENDAR_SEASON_MONTHS = Object.freeze({
  winter: Object.freeze([1, 2, 3]),
  spring: Object.freeze([4, 5, 6]),
  summer: Object.freeze([7, 8, 9]),
  autumn: AUTUMN_MONTHS,
  fall: AUTUMN_MONTHS,
});

/** Return the static birthdays for the active calendar season. */
export function birthdaysForSeason(season) {
  const key = String(season ?? '').toLowerCase();
  const months = Object.hasOwn(CALENDAR_SEASON_MONTHS, key) ? CALENDAR_SEASON_MONTHS[key] : null;
  if (!months) return [];
  return CALENDAR_BIRTHDAYS.filter((birthday) => months.includes(birthday.month));
}

function isBirthdayFor(event, birthday) {
  if (event?.type !== 'birthday') return false;
  const names = [event.birthdayName?.en, event.birthdayName?.zh, event.title]
    .filter((value) => typeof value === 'string')
    .map((value) => value.trim().toLowerCase());
  return [birthday.en, birthday.zh]
    .map((value) => value.trim().toLowerCase())
    .some((name) => names.includes(name));
}

/** Add birthdays for the active season to API calendar days and sort the merged schedule. */
export function mergeCalendarBirthdays(days, season, year = CALENDAR_BIRTHDAY_YEAR) {
  const byDate = new Map();
  for (const day of Array.isArray(days) ? days : []) {
    if (!day?.date || !Array.isArray(day.events)) continue;
    const date = new Date(day.date);
    if (!Number.isFinite(date.getTime())) continue;
    byDate.set(date.toISOString(), { date: date.toISOString(), events: [...day.events] });
  }
  for (const birthday of birthdaysForSeason(season)) {
    const date = new Date(Date.UTC(year, birthday.month - 1, birthday.day)).toISOString();
    const day = byDate.get(date) || { date, events: [] };
    const existing = day.events.find((event) => isBirthdayFor(event, birthday));
    if (existing) {
      if (!existing.birthdayName) {
        day.events[day.events.indexOf(existing)] = {
          ...existing,
          birthdayName: { zh: birthday.zh, en: birthday.en },
        };
      }
      continue;
    }
    day.events.push({
      type: 'birthday',
      rawType: 'Birthday',
      title: birthday.en,
      description: '',
      uniqueName: '',
      birthdayName: { zh: birthday.zh, en: birthday.en },
    });
    byDate.set(date, day);
  }
  return [...byDate.values()].sort((left, right) => Date.parse(left.date) - Date.parse(right.date));
}
