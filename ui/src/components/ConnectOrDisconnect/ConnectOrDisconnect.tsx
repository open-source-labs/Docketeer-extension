import styles from './ConnectOrDisconnect.module.css';

export default function ConnectOrDisconnect({ connected, disabled, onChange }: {
  connected: boolean; disabled: boolean; onChange: () => Promise<void>;
}) {
  return <div className={styles.connectOrDisconnectButton}>
    <button type="button" className={connected ? styles.disconnect : styles.connect} disabled={disabled} onClick={onChange}>
      {connected ? 'Disconnect' : 'Connect'}
    </button>
  </div>;
}
