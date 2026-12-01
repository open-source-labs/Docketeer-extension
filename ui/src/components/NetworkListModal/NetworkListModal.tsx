import DialogCloseButton from '../DialogCloseButton';
import React from 'react';
import Dialog from '@mui/material/Dialog';
import type { ContainerPS } from '../../../../types';
import { useAppSelector, useAppDispatch } from '../../reducers/hooks';
import { createAlert } from '../../reducers/alertReducer';
import { fetchRunningContainers } from '../../reducers/containerReducer';
import { fetchNetworkAndContainer } from '../../reducers/networkReducer';
import { NetworkService } from '../../models/docker/NetworkService';
import ConnectOrDisconnect from '../ConnectOrDisconnect/ConnectOrDisconnect';
import styles from './NetworkListModal.module.css';


interface NetworkListModalProps {
  container: ContainerPS;
  isOpen: boolean;
  closeNetworkList: () => void;
}

const NetworkListModal = ({ container, isOpen, closeNetworkList }: NetworkListModalProps): React.JSX.Element => {
  const dispatch = useAppDispatch();
  const networkContainerList = useAppSelector(state => state.networks.networkContainerList);
  async function changeMembership(target: string, connected: boolean) {
    const acknowledged = connected
      ? await NetworkService.disconnectContainerFromNetwork(target, container.ID)
      : await NetworkService.connectContainerToNetwork(target, container.ID);
    if (!acknowledged) {
      dispatch(createAlert('Could not confirm the network change. Refresh membership before retrying.', 4, 'error'));
      return;
    }
    try {
      await Promise.all([dispatch(fetchNetworkAndContainer()).unwrap(), dispatch(fetchRunningContainers()).unwrap()]);
    } catch {
      dispatch(createAlert('The network change succeeded, but membership could not be refreshed.', 4, 'warning'));
    }
  }
  return (
    <Dialog
      open={isOpen}
      onClose={closeNetworkList}
      slotProps={{ paper: { className: styles.modal, 'aria-label': 'Manage networks' } }}
    >
        <header className={styles.header}>
          <div>
            <h2>Manage networks</h2>
            <p>{container.Names}</p>
          </div>
          <DialogCloseButton onClose={closeNetworkList} />
        </header>
        <div className={styles.containerNetworks}>
          {networkContainerList.map(network => {
            const target = network.networkId;
            // docker ps abbreviates IDs to 12 characters; network inspect returns the full ID.
            const connected = network.containers.some(member =>
              member.ID === container.ID || member.ID.slice(0, 12) === container.ID);
            return (
              <div className={styles.networkDiv} data-connected={connected} key={target}>
                <p className={styles.networkName} title={target}>{network.networkName}</p>
                {network.networkName !== 'docketeer_default' && (
                  <ConnectOrDisconnect connected={connected} onChange={() => changeMembership(target, connected)} />
                )}
              </div>
            );
          })}
        </div>
    </Dialog>
  );
};

export default NetworkListModal;
