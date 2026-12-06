import DialogCloseButton from '../DialogCloseButton';
import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import Dialog from '@mui/material/Dialog';
import type { ContainerPS, NetworkAndContainer } from '../../../../types';
import { useAppDispatch } from '../../reducers/hooks';
import { createAlert } from '../../reducers/alertReducer';
import { fetchRunningContainers } from '../../reducers/containerReducer';
import { NetworkService } from '../../models/docker/NetworkService';
import ConnectOrDisconnect from '../ConnectOrDisconnect/ConnectOrDisconnect';
import styles from './NetworkListModal.module.css';


interface NetworkListModalProps {
  container: ContainerPS;
  isOpen: boolean;
  closeNetworkList: () => void;
}

type Membership = { status: 'loading' | 'unavailable' } | { status: 'ready'; networks: NetworkAndContainer[] };

const NetworkListModal = ({ container, isOpen, closeNetworkList }: NetworkListModalProps): JSX.Element => {
  const dispatch = useAppDispatch();
  const [membership, setMembership] = useState<Membership>({ status: 'loading' });
  const [changing, setChanging] = useState(false);
  const [changeError, setChangeError] = useState('');
  const read = useRef<AbortController | null>(null);

  const cancelRead = useCallback(() => {
    read.current?.abort();
    read.current = null;
  }, []);

  const readMembership = useCallback(() => {
    cancelRead();
    const controller = new AbortController();
    read.current = controller;
    return NetworkService.getAllContainersOnAllNetworks(controller.signal).then(networks => {
      if (!controller.signal.aborted) setMembership({ status: 'ready', networks });
    }).catch(() => {
      if (!controller.signal.aborted) setMembership({ status: 'unavailable' });
    });
  }, [cancelRead]);

  useEffect(() => {
    if (!isOpen) return;
    readMembership().catch(() => {});
    return cancelRead;
  }, [isOpen, readMembership, cancelRead]);

  function refreshMembership() {
    setMembership({ status: 'loading' });
    return readMembership();
  }

  function close() {
    cancelRead();
    setMembership({ status: 'loading' });
    setChangeError('');
    closeNetworkList();
  }

  async function changeMembership(target: string, connected: boolean) {
    setChanging(true);
    setChangeError('');
    try {
      const acknowledged = connected
        ? await NetworkService.disconnectContainerFromNetwork(target, container.ID)
        : await NetworkService.connectContainerToNetwork(target, container.ID);
      if (!acknowledged) {
        const message = 'Could not confirm the network change.';
        if (read.current) {
          setChangeError(message);
          await refreshMembership();
        } else {
          dispatch(createAlert(message, 4, 'error'));
        }
        return;
      }
      await Promise.all([
        read.current && refreshMembership(),
        dispatch(fetchRunningContainers()).unwrap().catch(() => {
          dispatch(createAlert('The network change succeeded, but the container list could not be refreshed.', 4, 'warning'));
        }),
      ]);
    } finally {
      setChanging(false);
    }
  }
  return (
    <Dialog
      open={isOpen}
      onClose={close}
      slotProps={{ paper: { className: styles.modal, 'aria-label': 'Manage networks' } }}
    >
        <header className={styles.header}>
          <div>
            <h2>Manage networks</h2>
            <p>{container.Names}</p>
          </div>
          <DialogCloseButton onClose={close} />
        </header>
        <div className={styles.containerNetworks}>
          {changeError && <p className={styles.feedback} role="alert">{changeError}</p>}
          {membership.status === 'loading' && <p className={styles.feedback} role="status">Loading network memberships…</p>}
          {membership.status === 'unavailable' && <div className={styles.feedback}>
            <p role="alert">Could not load network memberships.</p>
            <button type="button" onClick={() => refreshMembership().catch(() => {})}>Retry</button>
          </div>}
          {membership.status === 'ready' && !membership.networks.length &&
            <p className={styles.feedback} role="status">No networks available.</p>}
          {membership.status === 'ready' && membership.networks.map(network => {
            const target = network.networkId;
            // docker ps abbreviates IDs to 12 characters; network inspect returns the full ID.
            const connected = network.containers.some(member =>
              member.ID === container.ID || member.ID.slice(0, 12) === container.ID);
            return (
              <div className={styles.networkDiv} data-connected={connected} key={target}>
                <p className={styles.networkName} title={target}>{network.networkName}</p>
                {network.networkName !== 'docketeer_default' && (
                  <ConnectOrDisconnect connected={connected} disabled={changing}
                    onChange={() => changeMembership(target, connected)} />
                )}
              </div>
            );
          })}
        </div>
    </Dialog>
  );
};

export default NetworkListModal;
