/**
 * Display the official Clan weekly vault thresholds as progress percentages.
 * The highest advertised threshold is 100%; invalid inputs stay unknown.
 */
export function clanWeeklyRewardPercents(rewards = []) {
  const thresholds = (Array.isArray(rewards) ? rewards : []).map((reward) => {
    const value = Number(reward?.pointsRequired);
    return reward?.pointsRequired != null && Number.isFinite(value) && value > 0 ? value : null;
  });
  const maximum = Math.max(0, ...thresholds.filter((value) => value !== null));
  return thresholds.map((value) => (
    value === null || maximum <= 0 ? null : Math.round((value / maximum) * 100)
  ));
}
