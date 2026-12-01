import DialogCloseButton from '../DialogCloseButton';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Overlay from '../Overlay';
import { ImageService, imageScanTarget } from '../../models/docker/ImageService';
import { ddClientRequest } from '../../models/ddClientRequest';
import { useAppDispatch } from '../../reducers/hooks';
import { createAlert } from '../../reducers/alertReducer';
import { fetchRunningContainers, fetchStoppedContainers } from '../../reducers/containerReducer';
import styles from './CreateContainer.module.css';

export default function CreateContainer() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={styles.primary} onClick={() => setOpen(true)}>Create container from image…</button>
    {open && <CreateForm close={() => setOpen(false)} />}
  </>;
}

function CreateForm({ close }: { close: () => void }) {
  const dispatch = useAppDispatch();
  const [images, setImages] = useState<string[]>([]);
  const [reference, select] = useState('');
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [container, setContainer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    ImageService.getImages(controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      const refs = rows.map(row => imageScanTarget(row.ScanName ?? row.Repository + ':' + row.Tag, row.ID));
      setImages([...new Set(refs)].sort());
      if (!refs.length) setError('No local images available.');
    }).catch(() => { if (!controller.signal.aborted) setError('Could not load local images.'); });
    return () => controller.abort();
  }, []);

  async function start(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await ddClientRequest('/api/docker/image/run', 'POST', { imageName: reference, containerName: name,
        detached: true, ...(host && { ports: { host: Number(host), container: Number(container) } }) });
      dispatch(createAlert(`Started container ${name}.`, 5, 'success'));
      await Promise.all([dispatch(fetchRunningContainers()), dispatch(fetchStoppedContainers())]);
      close();
    } catch (failure) {
      const detail = failure instanceof Error && failure.message !== 'internal server error' ? failure.message : '';
      setError(`Could not confirm startup. ${detail || 'Check Containers for the name and verify the host port is available.'}`);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <Overlay label="Create container from image" className={styles.panel} onClose={() => { if (!busy) close(); }}>
    <header className={styles.header}><h2>Create container from image</h2><DialogCloseButton disabled={busy} onClose={close} /></header>
    <form onSubmit={start} className={styles.form}>
      <fieldset disabled={busy}>
        <label>Local image<select required value={reference} onChange={e => select(e.target.value)}>
          <option value="">Select an image</option>{images.map(ref => <option key={ref}>{ref}</option>)}
        </select></label>
        <label>Container name<input required minLength={2} maxLength={4096} pattern="[a-zA-Z0-9][a-zA-Z0-9_.\x2D]+" value={name} onChange={e => setName(e.target.value)} /></label>
        <label>Localhost TCP port (optional)<input type="number" min="1" max="65535" required={!!container} value={host} onChange={e => setHost(e.target.value)} /></label>
        <label>Container TCP port<input type="number" min="1" max="65535" required={!!host} value={container} onChange={e => setContainer(e.target.value)} /></label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button className={styles.primary} disabled={busy || !reference}>{busy ? 'Starting…' : 'Create and start'}</button></footer>
    </form>
  </Overlay>;
}
