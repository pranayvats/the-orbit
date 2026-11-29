import { CHECKPOINTS } from './checkpoints';

const extraGates: Record<number, { name: string; position: [number, number, number] }> = {
  1: { name: 'Polaris', position: [84, 294, -82] },
  3: { name: 'Sirius', position: [31, 273, -188] },
  5: { name: 'Vega', position: [-83, 275, -150] },
  7: { name: 'Altair', position: [-33, 260, -37] },
};

export const FESTIVAL_CHECKPOINTS = CHECKPOINTS.flatMap((gate, index) => {
  const extra = extraGates[index];
  return extra ? [gate, { ...extra, lines: [] }] : [gate];
});

export const TARGET_NAMES = [
  'Sirius', 'Voyager 1', 'Vega', 'Crew Dragon', 'Polaris', 'Orion Capsule',
  'Altair', 'Hubble', 'Deneb', 'Cassini', 'Arcturus', 'Pioneer 10', 'Rigel', 'New Horizons',
];
