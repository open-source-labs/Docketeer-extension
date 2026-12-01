import { isSeverity, type ScanFinding } from '../../contracts/scan';

export async function rateFinding(publisher: unknown, vectors: {type:string; score:string}[]):
  Promise<Pick<ScanFinding, 'Severity' | 'Rating source'>> {
  if (typeof publisher === 'string') {
    const label = publisher.trim().toLowerCase();
    const level = label === 'moderate' ? 'Medium' : label.charAt(0).toUpperCase() + label.slice(1);
    if (isSeverity(level) && level !== 'Unknown') return {Severity: level, 'Rating source': 'Publisher'};
  }
  let highest = -1;
  let source = 'No supported rating';
  for (const {type, score} of vectors) {
    const version = /^CVSS:(3\.0|3\.1|4\.0)\//.exec(score)?.[1];
    if (!version || type !== 'CVSS_V' + version[0]) continue;
    const { CVSS } = await import('@turingpointde/cvss.js');
    try {
      const vector = CVSS(score);
      if (!vector.isValid) continue;
      const value = vector.getScore();
      if (value > highest && value <= 10) {
        highest = value;
        source = 'CVSS ' + version + ' · ' + value.toFixed(1);
      }
    } catch { /* Keep other valid ratings when an advisory contains a malformed vector. */ }
  }
  const severity = highest < 0 ? 'Unknown' : highest === 0 ? 'Negligible' :
    highest < 4 ? 'Low' : highest < 7 ? 'Medium' : highest < 9 ? 'High' : 'Critical';
  return {Severity: severity, 'Rating source': source};
}
