import type { CSSProperties } from 'react';
import styles from './Metrics.module.css';
import { nativeRules, ruleKeys, type AlertReport } from '../../../../backend/contracts/nativeAlerts';

export default function NativeAlerts({report}: {report: AlertReport | null}) {
  return <section className={styles.alertOverview}>
    <header><h2>Resource and health alerts</h2>
      {report && <time dateTime={new Date(report.time).toISOString()}>{new Date(report.time).toLocaleString()}</time>}
    </header>
    <div className={styles.gauges}>
      {ruleKeys.map(key => {
        const value = report?.readings[key] ?? null;
        const rule = nativeRules[key];
        const state = value === null ? 'Unknown' : value > rule.threshold ? 'Alert' : 'Within threshold';
        return <article key={key} className={styles.gaugeCard} data-rule={key} data-state={state}>
          <h3>{rule.label}</h3>
          <div className={styles.dial} style={{'--reading': Math.max(0,Math.min(100,value ?? 0))+'%',
            '--threshold': rule.threshold+'%'} as CSSProperties}>
            <strong>{value === null ? '—' : value.toLocaleString(undefined,{maximumFractionDigits:1})}
              {value !== null && key !== 'health' && <small>%</small>}</strong>
          </div>
          <span className={styles.state} data-state={state}>{state}</span>
          <p>Trigger above {rule.threshold}{key === 'health' ? ' containers' : '%'}</p>
        </article>;
      })}
    </div>
    {report?.email && <p>Native email delivery selected.</p>}
  </section>;
}
