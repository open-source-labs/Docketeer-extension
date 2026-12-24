const { rateFinding } = require('../../../backend/controllers/osv/rating');
const base = 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H';
const low = 'CVSS:4.0/AV:P/AC:H/AT:P/PR:H/UI:A/VC:L/VI:N/VA:N/SC:N/SI:N/SA:N/E:U';
const mixed = 'CVSS:4.0/AV:A/AC:H/AT:N/PR:L/UI:P/VC:H/VI:L/VA:L/SC:N/SI:L/SA:N';
const v3 = 'AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H';
const vector = score => ({ type: 'CVSS_V' + score[5], score });

test.each([
  ['CVSS:3.0/' + v3, 'Critical', 'CVSS 3.0 · 9.8'],
  ['CVSS:3.1/' + v3 + '/E:U', 'Critical', 'CVSS 3.1 · 9.8'],
  [base, 'Critical', 'CVSS 4.0 · 10.0'],
  [base + '/MVC:N/MVI:N/MVA:N/MSC:N/MSI:N/MSA:N', 'Negligible', 'CVSS 4.0 · 0.0'],
  [mixed, 'Medium', 'CVSS 4.0 · 4.4'],
  [mixed + '/E:P/CR:M/MSI:S/U:Amber', 'Low', 'CVSS 4.0 · 3.8'],
  [low, 'Low', 'CVSS 4.0 · 0.1'],
  [base + '/E:U', 'Critical', 'CVSS 4.0 · 9.1'],
])('rates %s', (score, severity, source) => {
  expect(rateFinding(undefined, [vector(score)])).toEqual({ Severity: severity, 'Rating source': source });
});

test('publisher severity takes precedence and the strongest valid vector wins otherwise', () => {
  const vectors = [vector(low), vector(base), vector(base + '/PR:H')];
  expect(rateFinding('moderate', vectors)).toEqual({ Severity: 'Medium', 'Rating source': 'Publisher' });
  expect(rateFinding(undefined, vectors)).toEqual({ Severity: 'Critical', 'Rating source': 'CVSS 4.0 · 10.0' });
});

test.each([base + '/PR:H', base + '/foo:Z', base + '/E:', base.replace('/SA:H', ''),
  base.replace('VC:H/VI:H','VI:H/VC:H'), 'CVSS:3.1/' + v3 + '/E:UP'])('ignores malformed vector %s', score => {
  expect(rateFinding(undefined, [vector(score)])).toEqual({ Severity: 'Unknown', 'Rating source': 'No supported rating' });
});
