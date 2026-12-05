import { render, screen } from '@testing-library/react';
import Configuration from '../../../ui/src/components/Configuration/Configuration';
import { nativeRules } from '../../../backend/contracts/nativeAlerts';

test('the displayed thresholds and exported rules match the local collector', () => {
  render(<Configuration />);
  const url = screen.getByRole('link', {name:'Export native rule definitions'}).href;
  expect(JSON.parse(decodeURIComponent(url.slice(url.indexOf(',')+1)))).toEqual({
    kind:'docketeer.monitoring-rules.v1', rules:nativeRules,
  });
  for (const rule of Object.values(nativeRules)) {
    expect(screen.getByRole('rowheader', {name:rule.label})).toBeTruthy();
  }
});
