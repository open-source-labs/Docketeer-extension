import { useState } from 'react';
import { requestConfirmation } from '../../reducers/confirmationReducer';
import { useAppDispatch, useAppSelector } from '../../reducers/hooks';
import styles from './Containers.module.css';
import type { ContainerMetricKey } from './containerMetrics';
import ContainersCard from '../ContainersCard/ContainersCard';
import FilterButton from '../ContainersCard/FilterButton';

import CreateContainer from './CreateContainer';

export default function Containers() {
  const dispatch = useAppDispatch();
  const [hiddenMetrics, setHiddenMetrics] = useState<ContainerMetricKey[]>([]);
  const { runningList, stoppedList, runningStatus, stoppedStatus } = useAppSelector(state => state.containers);

  return (
    <main className={styles.wrapper}>
      <header className={styles.heading}>
        <h1>Containers</h1>
        <CreateContainer />
      </header>
      <div className={styles.listHolder}>
        <div className={styles.counterDiv}>
          <div>
            <h2>Running containers</h2>
            <p className={styles.count}>{runningStatus === 'unavailable'
              ? 'Running inventory unavailable.' : `Count: ${runningList.length}`}</p>
          </div>
          <FilterButton hidden={hiddenMetrics} onApply={setHiddenMetrics} />
        </div>
        <div >
          {!runningStatus && !runningList.length && <p role="status">Loading containers, please wait...</p>}
          <ContainersCard containerList={runningList} status="running" hiddenMetrics={hiddenMetrics} />
        </div>
      </div>
      <div className={styles.listHolderStopped}>
        <h2>Stopped containers</h2>
        <p className={styles.count}>{stoppedStatus === 'unavailable'
          ? 'Stopped inventory unavailable.' : `Count: ${stoppedList.length}`}</p>
        <div >
          <ContainersCard containerList={stoppedList} status="stopped" hiddenMetrics={hiddenMetrics} />
        </div>
      </div>
      <div className={styles.heading}>
        <button type="button" className={styles.cleanup}
          onClick={() => dispatch(requestConfirmation({ kind: 'prune', scope: 'system' }))}>
          System cleanup…
        </button>
      </div>
    </main>
  );
}
