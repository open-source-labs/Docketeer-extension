import styles from './DialogSurface.module.css';

export default function DialogCloseButton({ onClose, label = 'Close', disabled = false, autoFocus = false }: {
  onClose: () => void;
  label?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  return <button type="button" className={styles.close} aria-label={label} autoFocus={autoFocus} disabled={disabled} onClick={onClose}>
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none">
      <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  </button>;
}
