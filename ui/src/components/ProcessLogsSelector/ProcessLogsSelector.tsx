import React from 'react';
import styles from './ProcessLogsSelector.module.css';
import globalStyles from '../global.module.css';
import type { ContainerPS } from '../../../../types';

interface ProcessLogsSelectorProps {
  containerList: ContainerPS[];
  handleCheck: (name: string) => void;
  btnIdList: Record<string, boolean>;
  status: string;
}

/**
 * @module | ProcessLogsSelector.tsx
 * @description | This component renders checkboxes to select which process logs you would like to get.
 **/
function ProcessLogsSelector({
  containerList,
  handleCheck,
  btnIdList,
  status,
}: ProcessLogsSelectorProps): React.JSX.Element {

  return (
    <form className={styles.wrapper}>
      <fieldset className={globalStyles.radioForm}>
        <legend>{status} containers</legend>
        {containerList.map((container) => {
          if (!container.Names) return null;
          return (
            <div key={container.ID}>
              <input
                type="checkbox"
                id={container.Names}
                value={container.Names}
                checked={btnIdList[container.Names] === true}
                onChange={(e) => {
                  handleCheck(e.target.id);
                }}
              />
              <label htmlFor={container.Names}>{container.Names}</label>
            </div>
          );
        })}
      </fieldset>
    </form>
  );
};


export default ProcessLogsSelector;
