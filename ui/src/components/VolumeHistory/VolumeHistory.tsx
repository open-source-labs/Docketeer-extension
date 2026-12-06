import React, { useState, useEffect } from 'react';
import { useActions, useAppSelector } from '../../state/hooks';
import globalStyles from '../global.module.css';
import styles from './VolumeHistory.module.css';
import SingleVolume from './SingleVolume';
/**
 * @module | VolumeHistory.js
 * @description | Provides information regarding volumes
 **/

const VolumeHistory = (): React.JSX.Element => {
  const [volumeName, setVolumeName]  = useState('');
  const [filter, setFilter] = useState('');

  const { inventory, inventoryRequest, inventoryStatus } = useAppSelector(state => state.volumes);
  const loading = Boolean(inventoryRequest) || !inventoryStatus;
  const usageKnown = !loading && inventoryStatus === 'ready';

  const actions = useActions();
  const filterVolumeList = inventory.filter(volume => volume.Name.toLowerCase().includes(filter.toLowerCase()));
  useEffect(() => {
    const controller = new AbortController();
    const request = actions.fetchAllContainersOnVolumes(controller.signal);
    let active = true;
    request.catch(() => {
      if (active) actions.createAlert('Could not load volume inventory.', 4, 'error');
    });
    return () => { active = false; controller.abort(); };
  }, [actions]);

  const handleClick = () => setFilter(volumeName);

  const handleShowAllClick = () => {
    setFilter('');
    setVolumeName('');
  };

  return (
    <main className={styles.wrapper}>
      <div className={styles.searchHolder}>
        <h1 className={styles.volumesTitle} >Volumes</h1>
        <input
          className={globalStyles.input}
          type="text" aria-label="Search volumes"
          value={volumeName}
          placeholder="  Search…"
          onChange={(e) => {
            setVolumeName(e.target.value);
          }}
        />
        <div className={styles.buttonHolder}>
          <button
            className={globalStyles.button1}
            onClick={handleClick}
          >
            Find
          </button>
          <button
            className={`${globalStyles.button2}`}
            onClick={handleShowAllClick}
          >
          Show all
          </button>
        </div>
      </div>
      <div className={styles.volumesHolder}>
        <div className={styles.volumesDisplay}>
          {filterVolumeList.map(volume => (
            <SingleVolume key={volume.Name} volName={volume.Name} containers={volume.containers}
              usageKnown={usageKnown}
              removeClick={name => actions.requestConfirmation({ kind: 'volume', action: 'remove', id: name, name })} />
          ))}
          {loading && <p role="status">Checking volume usage…</p>}
          {!loading && inventoryStatus === 'unavailable' && <p role="status">Volume usage unavailable.</p>}
        </div>
      </div>
    </main>
  );
};

export default VolumeHistory;
