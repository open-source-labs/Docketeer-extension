import styles from './ImageCardDropdown.module.css';
import type { EverythingObj } from '../../../../../types';

interface Props {
  severity: keyof EverythingObj;
  packages: [string, number][] | undefined;
}

export default function ImageCardDropdown({ severity, packages }: Props) {
  return <section className={styles.panel} aria-label={`${severity} severity packages`}>
    {packages?.length ? <>
      <h4>Top packages · {severity} severity</h4>
      <ul className={styles.packages}>
        {packages.map(([name, count]) => <li key={name}>
          <span>{name}</span>
          <span className={styles.count}>{count} {count === 1 ? 'match' : 'matches'}</span>
        </li>)}
      </ul>
    </> : <p>No {severity} severity matches.</p>}
  </section>;
}
