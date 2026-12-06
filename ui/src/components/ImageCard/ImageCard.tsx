import { severityGroups } from '../../../../backend/contracts/scan';
import { totalCounts } from '../../models/scans/severityCounts';
import React, { useState } from 'react';
import styles from './ImageCard.module.css';
import type { ImageType, EverythingObj } from '../../../../types';
import DeleteIcon from '../../../assets/trash.svg';
import ImageCardDropdown from './ImageCardDropdown/ImageCardDropdown';
import type { ScanStatus } from '../Images/useScanQueue';
import { severityPalette } from '../../models/scans/severityPalette';
import PieChart from '../../../assets/piechart.svg';
import TableIcon from '../../../assets/severity-table.svg';

const GraphModal = React.lazy(() => import('./GraphModal/GraphModal'));
const InfoModal = React.lazy(() => import('./InfoModal/InfoModal'));
const ScanDialog = React.lazy(() => import('../ScanDialog'));

interface ImageCardProps {
  imgObj: ImageType;
  imageKey: string;
  removeImageAlert: (image: ImageType) => void;
  status: ScanStatus;
  failure?: string;
  onRetry: (key: string) => void;
}

const ImageCard = ({
  imgObj, imageKey, removeImageAlert, status, failure, onRetry,
}: ImageCardProps): React.JSX.Element => {
  const [modal, setModal] = useState<'graph' | 'details' | null>(null);
  const [severity, setSeverity] = useState<keyof EverythingObj | null>(null);
  const { Vulnerabilities: vulnerabilities } = imgObj;
  const done = status === 'Finished';

  const toggleDropdown = (level: keyof EverythingObj) => setSeverity(current => current === level ? null : level);
  const toggleArrow = (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation();
    setSeverity(current => current ? null : 'critical');
  };
  const showGraph = () => React.startTransition(() => { setSeverity(null); setModal('graph'); });

  const showTable = (level = severity ?? severityGroups.find(([name]) => vulnerabilities?.[name])?.[1] ?? 'critical') => {
    setSeverity(level);
    setModal('details');
  };
  const chartOpen = modal === 'graph';

  return (
    <article aria-label={imgObj.ScanName ?? imgObj.ID} data-scan-key={imageKey} className={styles.imageCard}
      onDoubleClick={done && !modal ? toggleArrow : undefined}>
      <div className={styles.header}>
        <div>
          <h3>{imgObj.Repository}</h3>
          <p className={styles.version}>Version: {imgObj.Tag}</p>
        </div>
        <span className={styles.status} data-state={status}>{status}</span>
      </div>
      {status === 'Failed' && <p role="status">{failure || 'The scanner returned no error details.'}</p>}
      {status === 'Failed' && <button type="button" className={styles.retry}
        onClick={() => onRetry(imageKey)}>Retry scan</button>}
      {done && <div className={styles.results}>
        <h4>OSV package matches ({totalCounts(vulnerabilities ?? {})})</h4>
        <div className={styles.levels}>
          {severityGroups.map(([level, group]) => {
            const count = vulnerabilities?.[level] ?? 0;
            return <button type="button" key={level}
              aria-label={`${level} ${count} vulnerabilities`} aria-expanded={severity === group}
              data-highlighted={severity === group}
              data-empty={count === 0}
              style={{ backgroundColor: count ? severityPalette[level] : undefined }}
              onClick={() => toggleDropdown(group)}>
              {level} <strong>{count}</strong>
            </button>;
          })}
        </div>
        {severity && <ImageCardDropdown severity={severity} packages={imgObj.Top3Obj?.[severity]} />}
      </div>}
      <div className={styles.actions}>
        <button type="button" aria-label="Show severity chart" disabled={!done} onClick={showGraph}>
          <img src={PieChart} alt="" /> Chart
        </button>
        <button type="button" disabled={!done} onClick={() => showTable()}>
          <img src={TableIcon} alt="" /> Table
        </button>
        <button className={styles.remove} type="button" aria-label={`Remove image ${imgObj.Repository}`} onClick={() => removeImageAlert(imgObj)}>
          <img src={DeleteIcon} alt="" /> Remove
        </button>
      </div>
      {modal && <React.Suspense fallback={null}>
        <ScanDialog title={imgObj.ScanName} label={chartOpen ? 'Severity chart' : 'Vulnerability table'}
        closeLabel={chartOpen ? 'Close severity chart' : 'Close vulnerability table'} onClose={() => setModal(null)}
        action={<button type="button" className={styles.viewButton}
          aria-label={chartOpen ? 'View severity table' : 'Show severity chart'}
          onClick={chartOpen ? () => showTable() : showGraph}>
          {chartOpen ? 'View severity table' : 'View chart'}
        </button>}>
        <React.Suspense fallback={<p role="status">Loading severity details…</p>}>
          {chartOpen ? <GraphModal image={imgObj} onDetails={showTable} /> :
            severity && <InfoModal key={severity} image={imgObj} severity={severity} />}
        </React.Suspense>
        </ScanDialog>
      </React.Suspense>}
    </article>
  );
};

export default React.memo(ImageCard);
