/**
 * Internal Tau node identifiers missing from the bundled worldstate dataset.
 * Names follow the official export's star-chart entries; the locale table
 * supplies the translated base name and region.
 */
export const TAU_NODE_NAMES = new Map([
  ['TauNode104', 'Void Cascade (Fornax)'],
  ['TauNode124', 'Ooid (Perita)'],
  ['TauNode151', 'Olivine (Perita)'],
  ['TauNode152', 'Ooid (Perita)'],
  ['TauNode153', 'Garnet (Perita)'],
  ['TauNode154', 'Silica (Perita)'],
  ['TauNode155', 'Coral (Perita)'],
  ['TauNode156', 'Basalt (Perita)'],
]);

export function tauNodeName(value) {
  const text = String(value ?? '').trim();
  return TAU_NODE_NAMES.get(text) || text;
}
