import React from 'react';
import actions from '../DialogSurface.module.css';
import styles from './VolumeHistory.module.css';
import type { VolumeContainer } from '../../../../types';

interface VolumeProps {
  volName: string;
  removeClick: (name: string) => void;
  containers: VolumeContainer[];
  usageKnown: boolean;
}

const SingleVolume = ({volName, removeClick, containers, usageKnown}: VolumeProps): React.JSX.Element => {

  return (
              <div className={`${styles.volumesCard}`}>
                <div>
                  <h2>{volName}</h2>
                </div>
                <div>
                  {containers.length ? (
                    containers.map(container => (
                      <div key={container.ID}>
                        <strong>Container: </strong>
                        {container.Names}
                        <br />
                        <strong>Status: </strong>
                        {container.State}
                        <br />
                        <strong>Runtime: </strong>
                        {container.Status}
                      </div>
                    ))
                  ) : usageKnown && (
                    <div>
                      No container found in this volume
                    </div>
                  )}
                </div>
                <button
                  className={actions.remove}
                  disabled={!usageKnown || containers.length > 0}
                  onClick={() => removeClick(volName)}
                >
                  {containers.length ? 'In use' : 'Remove volume'}
                </button>
              </div>
            
    

  );
};

export default SingleVolume;
