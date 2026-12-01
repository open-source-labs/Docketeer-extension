import { useState } from 'react';
import styles from './ConnectOrDisconnect.module.css';

export default function ConnectOrDisconnect({ connected, onChange }: { connected: boolean; onChange: () => Promise<void> }) {
  const [pending, setPending] = useState(false);
  async function changeMembership() {
    setPending(true);
    try { await onChange(); }
    finally { setPending(false); }
  }
  return <div className={styles.connectOrDisconnectButton}>
    <button className={connected ? styles.disconnect : styles.connect} disabled={pending} onClick={changeMembership}>
      {connected ? 'Disconnect' : 'Connect'}
    </button>
  </div>;
}
