import { useEffect, useRef, useState } from 'react';
import { loadComponent } from '../../../loadComponent';
import ScanDialog from '../../ScanDialog';
import { ImageService, type HistoryScan } from '../../../models/docker/ImageService';
import styles from './CompareModal.module.css';

const ComparisonContent = loadComponent(() => import('./ComparisonContent'), 'Loading comparison controls…');

export default function CompareModal({ onClose }: { onClose: () => void }) {
  const [history, setHistory] = useState<HistoryScan[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [pageRequest, setPageRequest] = useState<{ before?: string }>({});
  const [error, setError] = useState(false);
  const comparableLoaded = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    ImageService.getHistory(controller.signal, pageRequest.before).then(page => {
      if (controller.signal.aborted) return;
      setHistory(previous => [...page.records, ...(previous ?? [])]);
      setNext(page.next);
      comparableLoaded.current += page.records.filter(scan =>
        scan.comparable || scan.imagesList.some(image => image.coverage === 'queried')).length;
      if (page.next && comparableLoaded.current < 2 && pageRequest.before !== page.next) {
        setPageRequest({ before: page.next });
      }
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [pageRequest]);

	return (
		<ScanDialog label="OSV package match history" title="OSV package match history" closeLabel="Close scan history" wide onClose={onClose}>
				<div>
					{error && <p role="alert">Could not load scan history.</p>}
          {history === null ? !error && (
						<progress className={styles.loading} aria-label="Loading scan comparison" />
					) : history.length === 0 ? <p>No saved scans.</p> : null}
          {next && <button className={styles.action} disabled={!error && pageRequest.before === next} onClick={() => {
            setError(false);
            setPageRequest({ before: next });
          }}>Load older scans</button>}
				</div>
				<ComparisonContent history={history} />
		</ScanDialog>
	);
}
