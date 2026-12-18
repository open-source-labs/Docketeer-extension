import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { severityPalette } from '../../../models/scans/severityPalette';
import styles from './InfoModal.module.css';
import { severityGroups } from '../../../../../backend/contracts/scan';
import { createDockerDesktopClient } from '@docker/extension-api-client';
import type { ImageType, EverythingObj } from '../../../../../types';

export function ScanSourceLink({ source, label }: { source?: string; label?: string }) {
  const target = source && URL.canParse(source) ? new URL(source) : undefined;
  if (!target || target.protocol !== 'https:' || target.username || target.password) return <>{label}</>;

  return <a className={styles.linkID} href={target.href} target="_blank" rel="noopener noreferrer"
    onClick={event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      try {
        const client = createDockerDesktopClient();
        client.host.openExternal(target.href);
        event.preventDefault();
      } catch {
        // Standalone browsers and older clients can follow the same validated anchor.
      }
    }}>{label}</a>;
}

const pageSize = 100;

interface ModalProps {
  image: ImageType;
  severity: keyof EverythingObj;
}

export default function InfoModal({ image, severity }: ModalProps) {
  const [selectedLevel, setSelectedLevel] = useState(severity);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const body = useRef<HTMLTableSectionElement>(null);
  const firstAdded = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (firstAdded.current !== null) {
      body.current?.rows[firstAdded.current]?.focus();
      firstAdded.current = null;
    }
  }, [limit]);
  const searchable = Object.values(image.Everything ?? {}).reduce((total, rows) => total + rows.length, 0) > 20;
  const term = searchable ? query.trim().toLowerCase() : '';
  const findings = term ? Object.values(image.Everything ?? {}).flat().filter(item =>
    [item.Package, item['Vulnerability ID']].some(value => value?.toLowerCase().includes(term))
  ) : image.Everything?.[selectedLevel] ?? [];
  return (
    <>
      <div className={styles.filters} role="group" aria-label="Filter findings by severity">
        {severityGroups.map(([label, level]) =>
          <button key={level} type="button" aria-pressed={!term && selectedLevel === level}
            style={{ '--severity': severityPalette[label] } as CSSProperties}
            onClick={() => { setQuery(''); setSelectedLevel(level); setLimit(pageSize); }}>
            <span>{label}</span><strong>{image.Vulnerabilities?.[label] ?? 0}</strong>
          </button>)}
      </div>
      {searchable && <input type="search" className={styles.search} aria-label="Search all severities by package or advisory ID"
        placeholder="Search by package or advisory ID" value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} />}
      <div key={selectedLevel} className={styles.tableContainer}>
        <table className={styles.table} aria-label={term ? 'Matching vulnerability findings' : selectedLevel + ' vulnerability findings'}>
          <thead><tr><th scope="col">Affected package</th><th scope="col">Advisory ID</th></tr></thead>
          <tbody ref={body}>
            {findings.slice(0, limit).map((item, index) =>
              <tr key={index} tabIndex={index > 0 && index % pageSize === 0 ? -1 : undefined}>
                <td>
                  <strong className={styles.package}>{item.Package}</strong>
                  <span className={styles.metadata}>{term && <>{item.Severity} · </>}{item.Ecosystem ?? 'Unknown ecosystem'}
                    {item['Rating source'] && <> · {item['Rating source']}</>}
                    {item['Version Installed'] && <> · <code>{item['Version Installed']}</code></>}
                  </span>
                </td>
                <td className={styles.advisory}><ScanSourceLink source={item['Data Source']} label={item['Vulnerability ID'] ?? '—'} /></td>
              </tr>)}
            {!findings.length && <tr><td colSpan={2} className={styles.empty}>{term ? 'No matching findings.' : 'No ' + selectedLevel + ' severity findings.'}</td></tr>}
          </tbody>
        </table>
        {findings.length > limit && <button type="button" onClick={() => {
          firstAdded.current = limit;
          setLimit(limit + pageSize);
        }}>Show more findings ({limit} of {findings.length} shown)</button>}
      </div>
    </>
  );
}
