import { severityGroups } from '../../../../backend/contracts/scan';
import { totalCounts } from '../../models/scans/severityCounts';
import React, { useEffect, useRef, useState } from 'react';
import { useAppDispatch } from '../../reducers/hooks';
import styles from './ImageCard.module.css';
import type { ImageType, EverythingObj } from '../../../../types';
import ScanDialog from '../ScanDialog';
import InfoModal from './InfoModal/InfoModal';
import { imageScanTarget, ImageService } from '../../models/docker/ImageService';
import { receivedScan } from '../../reducers/imageReducer';
import DeleteIcon from '../../../assets/trash.svg';
import ImageCardDropdown from './ImageCardDropdown/ImageCardDropdown';
import { scanKey, type ScanStatus } from '../Images/useScanQueue';
import { severityPalette } from '../../models/scans/severityPalette';
import PieChart from '../../../assets/piechart.svg';
import TableIcon from '../../../assets/severity-table.svg';

const GraphModal = React.lazy(() => import('./GraphModal/GraphModal'));

interface ImageCardProps {
  imgObj: ImageType;
  removeImageAlert: (image: ImageType) => void;
  reset: boolean;
  scanAll?: boolean;
  onlineAllowed?: boolean;
  status: ScanStatus;
  enqueue: (key: string) => void;
  onFailed: (key: string, reason:string) => void;
  onRetry: (key: string) => void;
}

const ImageCard = ({
	imgObj,
	removeImageAlert,
	reset,
  scanAll = false, onlineAllowed=false,
  status, enqueue, onFailed, onRetry,
}: ImageCardProps): React.JSX.Element => {
	const dispatch = useAppDispatch();
  const [modal, setModal] = useState<'graph' | 'details' | null>(null);
  const [severity, setSeverity] = useState<keyof EverythingObj | null>(null);
  const { ID, ScanName, Vulnerabilities: vulnerabilities } = imgObj;
  const [scanError, setScanError] = useState('');
  const done = status === 'Finished';
  const key = scanKey(imgObj);
  const card = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const eligible = seen || scanAll || reset || typeof IntersectionObserver === 'undefined';
  useEffect(() => {
    if (done || eligible || !card.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setSeen(true);
    });
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [done, eligible]);
  useEffect(() => {
    if (!done && eligible) enqueue(key);
  }, [done, eligible, enqueue, key]);
  useEffect(() => {
    if (status !== 'Scanning') return;
    const controller = new AbortController();
    const target = imageScanTarget(ScanName, ID);
    ImageService.scan(target, new Date().toLocaleString(), reset, controller.signal, ID).then(result => {
      if (controller.signal.aborted) return;
      dispatch(receivedScan({ id: ID, scanName: ScanName, result }));
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const reason = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message.trim().slice(0, 400) : '';
      setScanError(reason);
      onFailed(key,reason);
    });
    return () => controller.abort();
  }, [ID, ScanName, reset, status, dispatch, onFailed, key]);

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
    <article aria-label={imgObj.ScanName ?? imgObj.ID} ref={card} onFocus={() => setSeen(true)} className={styles.imageCard}
      onDoubleClick={done && !modal ? toggleArrow : undefined}>
      <div className={styles.header}>
        <div>
          <h3>{imgObj.Repository}</h3>
          <p className={styles.version}>Version: {imgObj.Tag}</p>
        </div>
        <span className={styles.status} data-state={status}>{status}</span>
      </div>
      {status === 'Failed' && <p role="status">{scanError || 'The scanner returned no error details.'}</p>}
      {status === 'Failed' && <button type="button" className={styles.retry}
        disabled={!onlineAllowed} onClick={() => onRetry(key)}>Retry scan</button>}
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
      {modal && <ScanDialog title={imgObj.ScanName} label={chartOpen ? 'Severity chart' : 'Vulnerability table'}
        closeLabel={chartOpen ? 'Close severity chart' : 'Close vulnerability table'} onClose={() => setModal(null)}
        action={<button type="button" className={styles.viewButton}
          aria-label={chartOpen ? 'View severity table' : 'Show severity chart'}
          onClick={chartOpen ? () => showTable() : showGraph}>
          {chartOpen ? 'View severity table' : 'View chart'}
        </button>}>
        <React.Suspense fallback={<p role="status">Loading severity chart…</p>}>
          {chartOpen ? <GraphModal image={imgObj} onDetails={showTable} /> :
            severity && <InfoModal key={severity} image={imgObj} severity={severity} />}
        </React.Suspense>
      </ScanDialog>}
    </article>
  );
};

export default ImageCard;
