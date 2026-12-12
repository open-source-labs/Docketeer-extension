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

type ResultDialog = typeof import('./ResultDialog').default;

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
  const { Vulnerabilities: vulnerabilities, provenance } = imgObj;
  const coverage = status === 'Finished' ? provenance?.completeness : undefined;
  const done = status === 'Finished' && coverage !== 'unsupported';
  const label = coverage === 'unsupported' ? 'Unsupported' : coverage === 'partial' ? 'Partial' : status;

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
  const [Dialog, setDialog] = useState<ResultDialog>();
  React.useEffect(() => {
    if (!modal || Dialog) return;
    let active = true;
    import('./ResultDialog').then(module => {
      if (active) setDialog(() => module.default);
    }).catch(error => {
      if (active) setDialog(() => () => { throw error; });
    });
    return () => { active = false; };
  }, [modal, Dialog]);
  const chartOpen = modal === 'graph';

  return (
    <article aria-label={imgObj.ScanName ?? imgObj.ID} data-scan-key={imageKey} className={styles.imageCard}
      onDoubleClick={done && !modal ? toggleArrow : undefined}>
      <div className={styles.header}>
        <div>
          <h3>{imgObj.Repository}</h3>
          <p className={styles.version}>Version: {imgObj.Tag}</p>
        </div>
        <span className={styles.status} data-state={label}>{label}</span>
      </div>
      {coverage === 'unsupported' && <p>No package versions were queried. Vulnerability counts are unavailable.</p>}
      {coverage === 'partial' && provenance && <p>Partial coverage · {provenance.queried} package versions queried · {provenance.skipped} skipped.
        {provenance.extractionWarnings && ' Package discovery reported warnings.'}</p>}
      {status === 'Failed' && <p role="status">{failure || 'The scanner returned no error details.'}</p>}
      {status === 'Failed' && <button type="button" className={styles.retry} aria-describedby="scan-disclosure"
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
      {modal && Dialog && <Dialog imgObj={imgObj} chartOpen={chartOpen} severity={severity}
        showTable={showTable} showGraph={showGraph} onClose={() => setModal(null)} />}
    </article>
  );
};

export default React.memo(ImageCard);
