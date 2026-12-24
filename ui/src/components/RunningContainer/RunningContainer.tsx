import { useState } from 'react';
import { useActions } from '../../state/hooks';
import type { ContainerPS } from '../../../../types';
import styles from './RunningContainer.module.css';
import { containerMetrics, type ContainerMetricKey, type ContainerStats } from '../Containers/containerMetrics';
import NetworkListModal from '../NetworkListModal/NetworkListModal';

interface CardProps {
  container: ContainerPS;
  metrics?: ContainerStats;
  status: 'running' | 'stopped';
  hiddenMetrics: ContainerMetricKey[];
}

export default function RunningContainer({ container, metrics, status, hiddenMetrics }: CardProps) {
  const actions = useActions();
  const [isOpen, setIsOpen] = useState(false);
  const memberships = Array.isArray(container.Networks) ? container.Networks.join(', ') : container.Networks?.split(',').join(', ');
  const confirm = (action: 'stop' | 'run' | 'remove') =>
    actions.requestConfirmation({ kind: 'container', action, id: container.statsId ?? container.ID, name: container.Names });

  return (
    <div data-container-id={container.ID} className={status === 'running' ? styles.containerCard : styles.containerCardStopped}>
      <div className={styles.containerTextHolder}>
        <h2>{container.Names}</h2>
        <div className={styles.flexSpacing}>
          <p><strong>Image:</strong> {container.Image}</p>
          <p><strong>ID:</strong> {container.ID}</p>
          <p><strong>Networks:</strong> {memberships || (container.Networks === undefined ? 'Unavailable' : 'None')}</p>
          <p><strong>Status:</strong> {container.Status || container.State || 'Unavailable'}</p>
          {container.RunningFor && <p><strong>Created:</strong> {container.RunningFor}</p>}
        </div>
      </div>

      {status === "running" && (
        <div className={styles.metricText}>
          {containerMetrics.filter(({ key }) => !hiddenMetrics.includes(key)).map(({ key, label }) => (
            <div key={key} className={styles.metricSubtext}>
              <span>{label}</span>
              {metrics?.[key] ?? 'Unavailable'}
            </div>
          ))}
        </div>
      )}
      <div className={styles.buttonHolder}>
        <div className={styles.buttonSpacer}>
          {status === "running" && (
            <>
              <button
                className={styles.buttonSmall}
                onClick={() => confirm('stop')}
              >
                Stop
              </button>
              <button
                className={styles.buttonSmallBottom}
                onClick={() => setIsOpen(true)}
              >
                Manage networks
              </button>
            </>
          )}
          {status === "stopped" && (
            <>
              <button
                className={styles.buttonRun}
                onClick={() => confirm('run')}
              >
                Run
              </button>
              <button
                className={styles.buttonRemove}
                onClick={() => confirm('remove')}
              >
                Remove
              </button>
            </>
          )}
        </div>
      </div>

      {status === 'running' && <NetworkListModal isOpen={isOpen} closeNetworkList={() => setIsOpen(false)} container={container} />}
    </div>
  );
}
