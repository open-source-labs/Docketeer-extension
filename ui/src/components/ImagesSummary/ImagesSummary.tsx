import { severityLevels } from '../../../../backend/contracts/scan';
import { severityPalette } from '../../models/scans/severityPalette';
import styles from './ImagesSummary.module.css';

interface Props {
  ready: boolean;
  counts: Record<typeof severityLevels[number], number>;
  total: number;
}

export default function ImagesSummary({ ready, counts, total }: Props) {
  return <section aria-label="Severity breakdown" className={styles.summary}>
    <h3>Severity in finished scans</h3>
    <div className={styles.bar} aria-hidden="true">
      {severityLevels.map(level => counts[level] > 0 && <span key={level}
        style={{ flexGrow: counts[level], backgroundColor: severityPalette[level] }} />)}
    </div>
    <ul className={styles.legend}>
      {severityLevels.map(level => <li key={level}>
        <span className={styles.dot} aria-hidden="true" style={{ backgroundColor: severityPalette[level] }} />
        <span>{level}</span> <strong>{ready ? counts[level] : '—'}</strong>
        <small>{ready && total > 0 ? `(${Math.round(counts[level] * 100 / total)}%)` : ''}</small>
      </li>)}
    </ul>
  </section>;
}
