import DialogCloseButton from '../DialogCloseButton';
import Overlay from '../Overlay';
import { useState } from 'react';
import { containerMetrics, type ContainerMetricKey } from '../Containers/containerMetrics';
import filter from '../../../assets/filter.png';
import styles from './FilterButton.module.css';

interface FilterButtonProps {
  hidden: ContainerMetricKey[];
  onApply: (hidden: ContainerMetricKey[]) => void;
}

export default function FilterButton({ hidden, onApply }: FilterButtonProps) {
  const [draft, setDraft] = useState<ContainerMetricKey[] | null>(null);

  return (
    <div className={styles.modalButtonContainer}>
      <button className={styles.primaryButton} onClick={() => setDraft(draft ? null : hidden)}>
        <img src={filter} alt="Filter" height="35" width="35" />
      </button>

      {draft && (
        <Overlay className={styles.modalContent} label="Filter metrics" onClose={() => setDraft(null)}>
            <div className={styles.modalHeader}>
              <h2>Filter metrics</h2>
              <DialogCloseButton onClose={() => setDraft(null)} />
            </div>
            <div className={styles.modalBody}>
              {containerMetrics.map(metric => (
                <div className={styles.checkboxItem} key={metric.key}>
                  <input type="checkbox" id={metric.key} checked={!draft.includes(metric.key)}
                    onChange={event => setDraft(event.target.checked
                      ? draft.filter(key => key !== metric.key) : [...draft, metric.key])} />
                  <label htmlFor={metric.key}>{metric.label}</label>
                </div>
              ))}
            </div>
            <div className={styles.modalFooter}>
              <button className={styles.submitButton} onClick={() => { onApply(draft); setDraft(null); }}>
                Apply selected
              </button>
            </div>
        </Overlay>
      )}
    </div>
  );
}
