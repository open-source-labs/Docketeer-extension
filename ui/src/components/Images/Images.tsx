import { addCounts, emptyCounts } from '../../models/scans/severityCounts';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAppSelector, useActions, useAppStore } from '../../state/hooks';
import styles from './Images.module.css';
import { ImageType } from '../../../../types';
import { sameScanBatch } from '../../state/image';
import { imageScanTarget, ImageService } from '../../models/docker/ImageService';
import { ScanRequest, scanKey, useScanQueue } from './useScanQueue';
import ImageCard from '../ImageCard/ImageCard';
import ImagesSummary from '../ImagesSummary/ImagesSummary';
import InfoIcon from '../InfoIcon';

/**
 * @module | Images.tsx
 * @description | Provides ability to pull images from DockerHub image repository, run images, and remove images
 **/

const OsvHistory = React.lazy(() => import('./OsvHistory'));
const CompareModal = React.lazy(() => import('./CompareModal/CompareModal'));
const pageSize = 24;

const scanDisclosure = 'Docketeer discovers components locally. Online scanning sends package names, ecosystems and versions to Google’s OSV service. Private package names may be included. Native binaries such as BusyBox and CPython can go undetected.';

function SavedScanHistory() {
  const [state, setState] = useState<'unopened' | 'open' | 'closed'>('unopened');
  return (
    <details className={styles.history} onToggle={event => setState(event.currentTarget.open ? 'open' : 'closed')}>
      <summary>Saved online OSV scans</summary>
      {state !== 'unopened' && (
        <React.Suspense fallback={<p role="status">Loading online scan history…</p>}>
          <OsvHistory open={state === 'open'} />
        </React.Suspense>
      )}
    </details>
  );
}

function ScanInfo() {
  const id = useId();
  const popover = useRef<HTMLParagraphElement>(null);
  if (!('popover' in HTMLElement.prototype)) {
    return <details className={styles.info} onKeyDown={event => {
      if (event.key === 'Escape' && event.currentTarget.open) event.currentTarget.open = false;
    }}>
      <summary aria-label="About online scanning"><InfoIcon /></summary>
      <p className={styles.infoPopover}>{scanDisclosure}</p>
    </details>;
  }
  return (
    <span className={styles.info}>
      <button type="button" aria-label="About online scanning" popoverTarget={id} aria-describedby={id}
        onKeyDown={event => {
          if (event.key === 'Tab' && popover.current?.matches(':popover-open')) popover.current.hidePopover();
        }}><InfoIcon /></button>
      <p id={id} ref={popover} className={styles.infoPopover} popover="auto">{scanDisclosure}</p>
    </span>
  );
}

const Images = (): React.JSX.Element => {
  const [generation, setGeneration] = useState(0);
  const [openingHistory, openHistory] = React.useTransition();
  const [page, setPage] = useState(0);
  const [saving, setSaving] = useState(false);
  const cards = useRef<HTMLDivElement>(null);
  const save = useRef<AbortController | null>(null);
  const store = useAppStore();
	const [compareModal, setCompareModal] = useState(false);

	const actions = useActions();

  // Tracks which images have been fetched from Docker. 
	const imagesList: ImageType[] = useAppSelector(
		(state) => state.images.imagesList
  );
	const time: string = useAppSelector((state) => state.images.timeStamp);
	const isSavedState: boolean = useAppSelector((state) => state.images.isSaved);
  const loaded = useAppSelector(state => state.images.loaded);
  const inventoryError = useAppSelector(state => state.images.inventoryError);
  const refreshing = useAppSelector(state => Boolean(state.images.inventoryRequest));
  const queue = useScanQueue(imagesList);
  const { retry } = queue;
  const progress = queue.counts;
  const scanningImages = Array.from(queue.active.values(), image => imageScanTarget(image.ScanName, image.ID));
  const scanDone = imagesList.length > 0 && progress.Waiting === 0 && progress.Scanning === 0;
  const { counts, totalVul } = React.useMemo(() => {
    const counts = emptyCounts();
    const totalVul = imagesList.reduce((sum, image) => sum + addCounts(counts, image.Vulnerabilities), 0);
    return { counts, totalVul };
  }, [imagesList]);
  const pageCount = Math.max(1, Math.ceil(imagesList.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleCards = imagesList.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  useEffect(() => {
    const controller = new AbortController();
    actions.fetchImages(controller.signal).catch(() => {});
    return () => controller.abort();
  }, [actions]);
  useEffect(() => () => save.current?.abort(), []);

  const confirmRemoval = useCallback(({ ID, Repository, Tag }: ImageType) => {
    actions.requestConfirmation({ kind: 'image', action: 'remove', id: ID, repository: Repository, tag: Tag });
  }, [actions]);
  const retryImage = useCallback((key: string) => retry([key]), [retry]);

  function startBatch(force = false) {
    const priority: string[] = [];
    for (const card of cards.current?.querySelectorAll<HTMLElement>('[data-scan-key]') ?? []) {
      const rect = card.getBoundingClientRect();
      if (card.dataset.scanKey && rect.bottom > 0 && rect.top < window.innerHeight) priority.push(card.dataset.scanKey);
    }
    if (force) {
      actions.resetImageProperties();
      setGeneration(value => value + 1);
    }
    queue.start(imagesList, priority, force);
  }

  const saveScanHandler = async () => {
    if (!scanDone || !progress.Finished || isSavedState || save.current) return;
    const controller = new AbortController();
    save.current = controller;
    setSaving(true);
    try {
      const result = await ImageService.saveScan(imagesList, time, controller.signal, image => queue.failures.get(scanKey(image)));
      if (result?.saved !== true) throw new Error();
      if (!controller.signal.aborted) {
        if (sameScanBatch(imagesList, store.getState().images.imagesList)) actions.markSaved();
        actions.createAlert(progress.Failed ? 'Partial scan saved.' : 'Scan saved.', 3, 'success');
      }
    } catch {
      if (!controller.signal.aborted) actions.createAlert('Could not confirm that the scan was saved. Check scan history before retrying.', 5, 'error');
    } finally {
      save.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  };

	return (
    <main className={styles.ImagesContainer}>
      {Array.from(queue.active, ([key, image]) => <ScanRequest key={key} image={image} force={queue.force} onFailed={queue.fail} />)}
      <h1>Image scans</h1>
      <section aria-label="Online vulnerability scanning" className={styles.panel}>
        <div className={styles.buttonDiv}>
          {imagesList.length > 0 &&
            <button className={styles.button} disabled={refreshing || queue.started || progress.Waiting === 0} onClick={() => startBatch()}>
              Scan all images
            </button>}
          {progress.Failed > 0 && <button className={styles.button} disabled={saving}
            onClick={() => queue.retry(queue.failed)}>Retry failed ({progress.Failed})</button>}
          {/* RESCAN */}
          <button
            disabled={refreshing || !scanDone || saving}
            className={styles.button}
            onClick={() => startBatch(true)}>
            Rescan
          </button>
          {/* SAVE SCAN */}
          <button
            className={styles.button}
            disabled={!scanDone || !progress.Finished || isSavedState || saving}
            onClick={saveScanHandler}>
            Save scan
          </button>
          <div className={styles.historyActions}>
            <button className={styles.button} aria-busy={openingHistory} onClick={() => openHistory(() => setCompareModal(true))}>
              Scan history
            </button>
            <ScanInfo />
          </div>
        </div>
        {imagesList.length > 0 && <>
          <div className={styles.progressHeader}>
            <h2><span id="scan-progress-title">Scan progress</span>
              {scanningImages.length > 0 && <span className={styles.activeImages}> ({scanningImages.join(', ')})</span>}
            </h2>
            <p role="status" className={styles.counts}>
              {progress.Waiting} waiting · {progress.Scanning} scanning · {progress.Finished} finished · {progress.Failed} failed
            </p>
          </div>
          <progress aria-labelledby="scan-progress-title" value={progress.Finished + progress.Failed} max={imagesList.length}
            aria-description={`${progress.Finished + progress.Failed} of ${imagesList.length} processed`} />
        </>}
        <ImagesSummary ready={progress.Finished > 0} counts={counts} total={totalVul} />
      </section>
      <div className={styles.inventoryHeading}>
        <h2>Images {loaded || imagesList.length > 0 ? `(${imagesList.length})` : ''}</h2>
        <span>{time && progress.Finished > 0 ? `Last scan · ${time}` : ''}</span>
      </div>
      {inventoryError && <p role="alert">{loaded || imagesList.length ? 'Could not refresh Docker images.' : 'Could not load Docker images.'}</p>}
      {loaded && !inventoryError && imagesList.length === 0 && <p>No Docker images found.</p>}
      {pageCount > 1 && <nav aria-label="Image pages" className={styles.pagination}>
        <button type="button" aria-disabled={currentPage === 0}
          onClick={() => { if (currentPage > 0) setPage(currentPage - 1); }}>Previous</button>
        <span role="status">Page {currentPage + 1} of {pageCount}</span>
        <button type="button" aria-disabled={currentPage + 1 === pageCount}
          onClick={() => { if (currentPage + 1 < pageCount) setPage(currentPage + 1); }}>Next</button>
      </nav>}
      <div className={styles.ImagesCardsView} ref={cards}>{visibleCards.map(image => {
        const key = scanKey(image);
        return <ImageCard key={`${generation}:${key}`} imgObj={image} imageKey={key} removeImageAlert={confirmRemoval}
          status={queue.statuses.get(key)!} failure={queue.failures.get(key)} onRetry={retryImage} />;
      })}</div>
      {!inventoryError && !loaded && imagesList.length === 0 && (
        <p role="status" className={styles.loadingImages}>Loading images…</p>
      )}
      <SavedScanHistory />

        <React.Suspense fallback={<p role="status">Loading scan history…</p>}>
          {compareModal && <CompareModal onClose={() => setCompareModal(false)} />}
        </React.Suspense>
    </main>
  );
};

export default Images;
