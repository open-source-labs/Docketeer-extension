import { metrics4 } from './tables';
import { score4 } from './v4';

const metrics3: Record<string, string> = {
  AV: 'NALP', AC: 'LH', PR: 'NLH', UI: 'NR', S: 'UC', C: 'NLH', I: 'NLH', A: 'NLH',
  E: 'XUPFH', RL: 'XOTWU', RC: 'XURC', CR: 'XLMH', IR: 'XLMH', AR: 'XLMH',
  MAV: 'XNALP', MAC: 'XLH', MPR: 'XNLH', MUI: 'XNR', MS: 'XUC', MC: 'XNLH', MI: 'XNLH', MA: 'XNLH',
};

function score3(version: string, metrics: Record<string, string>) {
  const weight = (key: string, order: string, weights: number[]) => weights[order.indexOf(metrics[key]!)]!;
  const impact = (key: string) => weight(key, 'NLH', [0, 0.22, 0.56]);
  const base = 1 - (1 - impact('C')) * (1 - impact('I')) * (1 - impact('A'));
  const changed = metrics.S === 'C';
  const impactScore = changed ? 7.52 * (base - 0.029) - 3.25 * (base - 0.02) ** 15 : 6.42 * base;
  if (impactScore <= 0) return 0;
  const exploitability = 8.22 * weight('AV', 'NALP', [0.85, 0.62, 0.55, 0.2]) *
    weight('AC', 'LH', [0.77, 0.44]) * weight('PR', 'NLH', changed ? [0.85, 0.68, 0.5] : [0.85, 0.62, 0.27]) *
    weight('UI', 'NR', [0.85, 0.62]);
  const total = Math.min(10, (changed ? 1.08 : 1) * (impactScore + exploitability));
  return version === '3.0' ? Math.ceil(total * 10) / 10 : Math.ceil(Math.round(total * 100000) / 10000) / 10;
}

const order4 = Object.keys(metrics4);
const required3 = ['AV', 'AC', 'PR', 'UI', 'S', 'C', 'I', 'A'];
const required4 = order4.slice(0, 11);

export function vectorScore(vector: string, version: string): number | undefined {
  const four = version === '4.0';
  const allowed = four ? metrics4 : metrics3;
  const metrics: Record<string, string> = Object.create(null);
  let previous = -1;
  for (const field of vector.split('/').slice(1)) {
    const colon = field.indexOf(':');
    const key = field.slice(0, colon);
    const value = field.slice(colon + 1);
    if (colon < 1 || key in metrics || !Object.prototype.hasOwnProperty.call(allowed, key)) return;
    if ((!four && value.length !== 1) || !allowed[key]!.includes(value)) return;
    if (four) {
      const index = order4.indexOf(key);
      if (index <= previous) return;
      previous = index;
    }
    metrics[key] = value;
  }
  if (!(four ? required4 : required3).every(key => key in metrics)) return;
  return four ? score4(metrics) : score3(version, metrics);
}
