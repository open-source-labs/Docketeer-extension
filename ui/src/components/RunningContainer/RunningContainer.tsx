import { useState } from 'react';
import { useAppDispatch } from '../../reducers/hooks';
import { requestConfirmation } from '../../reducers/confirmationReducer';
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
  const dispatch = useAppDispatch();
  const [isOpen, setIsOpen] = useState(false);
  const memberships = Array.isArray(container.Networks) ? container.Networks.join(', ') : container.Networks?.split(',').join(', ');
  const confirm = (action: 'stop' | 'run' | 'remove') =>
    dispatch(requestConfirmation({ kind: 'container', action, id: container.ID, name: container.Names }));

  return (
		<div
			data-container-id={container.ID}
			className={
				status === 'running'
					? styles.containerCard
					: styles.containerCardStopped
			}>
			<div className={styles.containerTextHolder}>
				<h2 className={styles.textSpacing}>
					{container.Names}
				</h2>
				<div className={styles.flexSpacing}>
					<p className={styles.textSpacing}>
						<strong>Image:</strong>{' '}
						{container.Image}
					</p>
					<p className={styles.textSpacing}>
						<strong>ID:</strong> {container.ID}
					</p>
          <p><strong>Networks:</strong> {memberships || (container.Networks === undefined ? 'Unavailable' : 'None')}</p>
					{status === 'running' && (
						<p>
							<strong>Running since: </strong>{' '}
							{container.RunningFor}
						</p>
					)}
					{status === 'stopped' && (
						<p>
							<strong>Stopped: </strong>{' '}
							{container.RunningFor}
						</p>
					)}
				</div>
			</div>

      {status === "running" && (
        <div className={styles.containerMetricHolder}>
          <div className={styles.metricText}>
            {containerMetrics.filter(({ key }) => !hiddenMetrics.includes(key)).map(({ key, label }) => (
              <div key={key} className={styles.metricSubtext}>
                <span>{label}</span>
                {metrics?.[key] ?? 'Unavailable'}
              </div>
            ))}
          </div>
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
