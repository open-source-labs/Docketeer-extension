import DialogCloseButton from './DialogCloseButton';
import type { ReactNode } from 'react';
import Overlay from './Overlay';
import styles from './ScanDialog.module.css';

export default function ScanDialog({ label, title, closeLabel, onClose, action, children, wide }: {
  label: string;
  title?: string;
  closeLabel: string;
  onClose: () => void;
  action?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return <Overlay label={label} className={wide ? styles.wide : styles.panel} onClose={onClose}>
    <header className={styles.header}>
      <h2>{title ?? label}</h2>
      {action}
      <DialogCloseButton label={closeLabel} onClose={onClose} />
    </header>
    <div className={styles.body}>{children}</div>
  </Overlay>;
}
