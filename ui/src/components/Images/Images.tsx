import { addCounts, emptyCounts } from '../../models/scans/severityCounts';
import React, { useEffect, useState, useRef } from 'react';
import { useAppSelector, useAppDispatch } from '../../reducers/hooks';
import { requestConfirmation } from '../../reducers/confirmationReducer';
import styles from './Images.module.css';
import { ImageType } from '../../../../types';
import { useStore } from 'react-redux';
import type { RootState } from '../../store';
import {
	fetchImages,
	markSaved,
	resetImageProperties,
	sameScanBatch,
} from '../../reducers/imageReducer';
import { imageScanTarget, ImageService } from '../../models/docker/ImageService';
import { scanKey, useScanQueue } from './useScanQueue';
import ImageCard from '../ImageCard/ImageCard';
import ImagesSummary from '../ImagesSummary/ImagesSummary';
import { createAlert } from '../../reducers/alertReducer';
import CircularProgress from '@mui/material/CircularProgress';
import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import InfoIcon from '../InfoIcon';

/**
 * @module | Images.tsx
 * @description | Provides ability to pull images from DockerHub image repository, run images, and remove images
 **/

const OsvHistory=React.lazy(()=>import('./OsvHistory'));
const CompareModal = React.lazy(() => import('./CompareModal/CompareModal'));

function ScanInfo() {
  const [open, setOpen] = useState(false);
  return (
    <ClickAwayListener onClickAway={() => setOpen(false)}>
      <span className={styles.info}>
        <Tooltip describeChild arrow placement="bottom-start" open={open}
          onOpen={() => setOpen(true)} onClose={() => setOpen(false)}
          disableTouchListener
          slotProps={{ tooltip: { sx: { fontSize: '0.875rem', lineHeight: 1.5, padding: '0.65rem 0.85rem' } } }}
          title={<span>Docketeer discovers components locally. Online scanning sends package names, ecosystems and versions to Google’s OSV service.
            Private package names may be included. Native binaries such as BusyBox and CPython can go undetected.</span>}>
          <button type="button" aria-label="About online scanning" aria-expanded={open}
            onClick={() => setOpen(true)}><InfoIcon /></button>
        </Tooltip>
      </span>
    </ClickAwayListener>
  );
}

const Images = (): React.JSX.Element => {
  const [generation, setGeneration] = useState(0);
  const [openingHistory, openHistory] = React.useTransition();
  const [scanAll, setScanAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const save = useRef<AbortController | null>(null);
  const store = useStore<RootState>();
	const [compareModal, setCompareModal] = useState(false);

	const dispatch = useAppDispatch();

  // Tracks which images have been fetched from Docker. 
	const imagesList: ImageType[] = useAppSelector(
		(state) => state.images.imagesList
  );
	const time: string = useAppSelector((state) => state.images.timeStamp);
	const isSavedState: boolean = useAppSelector((state) => state.images.isSaved);
  const loaded = useAppSelector(state => state.images.loaded);
  const [inventoryError, setInventoryError] = useState(false);
  const queue = useScanQueue(imagesList, scanAll);
  const progress = queue.counts;
  const scanningImages = imagesList
    .filter(image => queue.statuses.get(scanKey(image)) === 'Scanning')
    .map(image => imageScanTarget(image.ScanName, image.ID));
  const scanDone = imagesList.length > 0 && progress.Waiting === 0 && progress.Scanning === 0;
  const counts = emptyCounts();
  const totalVul = imagesList.reduce((sum, image) => sum + addCounts(counts, image.Vulnerabilities), 0);

  useEffect(() => {
    if (store.getState().images.imagesList.length) return;
    const request = dispatch(fetchImages());
    let active = true;
    request.unwrap().catch(() => { if (active) setInventoryError(true); });
    return () => { active = false; request.abort(); };
  }, [dispatch, store]);
  useEffect(() => () => save.current?.abort(), []);

  const confirmImage = ({ ID, Repository, Tag }: ImageType, action: 'run' | 'remove') => {
    dispatch(requestConfirmation({ kind: 'image', action, id: ID, repository: Repository, tag: Tag }));
  };

  const saveScanHandler = async () => {
    if (!scanDone || !progress.Finished || isSavedState || save.current) return;
    const controller = new AbortController();
    save.current = controller;
    setSaving(true);
    try {
      const result = await ImageService.saveScan(imagesList, time, controller.signal, queue.failureReason);
      if (result?.saved !== true) throw new Error();
      if (!controller.signal.aborted) {
        if (sameScanBatch(imagesList, store.getState().images.imagesList)) dispatch(markSaved());
        dispatch(createAlert(progress.Failed ? 'Partial scan saved.' : 'Scan saved.', 3, 'success'));
      }
    } catch {
      if (!controller.signal.aborted) dispatch(createAlert('Could not confirm that the scan was saved. Check scan history before retrying.', 5, 'error'));
    } finally {
      save.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  };

	const renderedImages: React.JSX.Element[] = imagesList.map((imageObj) => (
		<ImageCard
			removeImageAlert={image => confirmImage(image, 'remove')}
			key={JSON.stringify([imageObj.ID, imageObj.ScanName, generation])}
			imgObj={imageObj}
			reset={generation > 0}
      scanAll={scanAll}
      onlineAllowed={scanAll}
			status={queue.statuses.get(scanKey(imageObj))!}
      enqueue={queue.enqueue}
      onFailed={queue.fail}
      onRetry={queue.retry}
		/>
	));

	return (
    <main className={styles.ImagesContainer}>
      <h1>Image scans</h1>
      <section aria-label="Online vulnerability scanning" className={styles.panel}>
        <div className={styles.buttonDiv}>
          {imagesList.length > 0 &&
            <button className={styles.button} disabled={scanDone || scanAll || progress.Waiting === 0} onClick={() => setScanAll(true)}>
              Scan all images
            </button>}
          {progress.Failed > 0 && <button className={styles.button} disabled={saving} onClick={() => {
            for (const image of imagesList) {
              const key = scanKey(image);
              if (queue.statuses.get(key) === 'Failed') queue.retry(key);
            }
          }}>Retry failed ({progress.Failed})</button>}
          {/* RESCAN */}
          <button
            disabled={!scanDone || saving}
            className={styles.button}
            onClick={() => {
              if (scanDone && !saving) {
                setScanAll(true);
                queue.clear();
                dispatch(resetImageProperties());
                setGeneration(value => value + 1);
              }
            }}>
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
      {inventoryError && <p role="alert">Could not load Docker images.</p>}
      {loaded && imagesList.length === 0 && <p>No Docker images found.</p>}
      {/* IMAGE CARDS */}
      <div className={styles.ImagesCardsView}>{renderedImages}</div>
      {!inventoryError && !loaded && imagesList.length === 0 && (
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: '5%' }}>
          <CircularProgress aria-label="Loading images" />
        </Box>
      )}
      <React.Suspense fallback={null}><OsvHistory /></React.Suspense>

        <React.Suspense fallback={<p role="status">Loading scan history…</p>}>
          {compareModal && <CompareModal onClose={() => setCompareModal(false)} />}
        </React.Suspense>
    </main>
  );
};

export default Images;
