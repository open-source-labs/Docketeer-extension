import { classes, macroScores } from './tables';

// Positions are the severity distances in tenths used by FIRST's interpolation.
const levels: Record<string, string> = {
  AV: 'NALP', PR: 'NLH', UI: 'NPA', AC: 'LH', AT: 'NP', VC: 'HLN', VI: 'HLN', VA: 'HLN',
  SC: '-HLN', SI: 'SHLN', SA: 'SHLN', CR: 'HML', IR: 'HML', AR: 'HML', E: 'APU',
};
const peaks = Object.fromEntries(Object.entries(classes).map(([group, data]) => [
  group, data.peaks.map(vector => vector.split('/').map(field => {
    const [key, value] = field.split(':') as [string, string];
    return { key, position: levels[key]!.indexOf(value) / 10 };
  })),
]));

export function score4(input: Record<string, string>): number {
  const metrics = { ...input };
  for (const key of Object.keys(levels)) {
    const modified = input['M' + key];
    if (modified && modified !== 'X') metrics[key] = modified;
  }
  for (const key of ['CR', 'IR', 'AR']) if (!metrics[key] || metrics[key] === 'X') metrics[key] = 'H';
  if (!metrics.E || metrics.E === 'X') metrics.E = 'A';
  const { AV, PR, UI, AC, AT, VC, VI, VA, SC, SI, SA, CR, IR, AR, E } = metrics;
  if ([VC, VI, VA, SC, SI, SA].every(value => value === 'N')) return 0;

  // Classify the six equivalence sets from the specification's MacroVector table.
  const networkAccess = [AV, PR, UI].filter(value => value === 'N').length;
  const eq1 = networkAccess === 3 ? 0 : AV !== 'P' && networkAccess > 0 ? 1 : 2;
  const eq2 = AC === 'L' && AT === 'N' ? 0 : 1;
  const eq3 = VC === 'H' && VI === 'H' ? 0 : [VC, VI, VA].includes('H') ? 1 : 2;
  const eq4 = SI === 'S' || SA === 'S' ? 0 : [SC, SI, SA].includes('H') ? 1 : 2;
  const eq5 = 'APU'.indexOf(E!);
  const eq6 = (VC === 'H' && CR === 'H') || (VI === 'H' && IR === 'H') || (VA === 'H' && AR === 'H') ? 0 : 1;
  const lookup = (a: number, b: number, c: number, d: number, e: number, f: number) =>
    macroScores[[a, b, c, d, e, f].join('')];
  const top = lookup(eq1, eq2, eq3, eq4, eq5, eq6)!;

  // EQ3 and EQ6 move together. At 00 there are two possible lower neighbors.
  const lower3 = lookup(eq1, eq2, eq3 + 1, eq4, eq5, eq6);
  const lower6 = lookup(eq1, eq2, eq3, eq4, eq5, eq6 + 1);
  const joint = eq3 === 0 && eq6 === 0 ? Math.max(lower3!, lower6!) : eq6 === 0 ? lower6 : lower3;
  const groups: [string, number | undefined][] = [
    ['1/' + eq1, lookup(eq1 + 1, eq2, eq3, eq4, eq5, eq6)],
    ['2/' + eq2, lookup(eq1, eq2 + 1, eq3, eq4, eq5, eq6)],
    ['3+6/' + eq3 + eq6, joint],
    ['4/' + eq4, lookup(eq1, eq2, eq3, eq4 + 1, eq5, eq6)],
    ['5/' + eq5, lookup(eq1, eq2, eq3, eq4, eq5 + 1, eq6)],
  ];
  let total = 0;
  let count = 0;
  for (const [group, lower] of groups) {
    if (lower === undefined) continue;
    count++;
    for (const peak of peaks[group]!) {
      const distances = peak.map(({ key, position }) => levels[key]!.indexOf(metrics[key]!) / 10 - position);
      if (distances.some(distance => distance < 0)) continue;
      const distance = distances.reduce((a, b) => a + b, 0);
      total += (top - lower) * (distance / (classes[group]!.depth * 0.1));
      break;
    }
  }
  return Math.round(10 * (top - (count ? total / count : 0))) / 10;
}
