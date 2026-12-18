import type { NetworkAndContainer } from '../../../../types';
import { useActions, useAppSelector } from '../../state/hooks';
import styles from './Network.module.css';

const Network = () => {
  const actions = useActions();
  const { networkContainerList, requestId, status } = useAppSelector(state => state.networks);
  const occupied = networkContainerList.filter(row => row.containers.length > 0);
  const empty = networkContainerList.filter(row => !row.containers.length);

  function networkTable(rows: NetworkAndContainer[], showMembers: boolean) {
    return <div className={styles.inventory}><table>
      <thead><tr><th scope="col">Network</th>{showMembers && <th scope="col">Containers</th>}</tr></thead>
      <tbody>{rows.map(({ networkId, networkName, containers }) => {
        return <tr key={networkId}>
          <th scope="row">{networkName}<code title={networkId}>{networkId.slice(0, 12)}</code>
          </th>
          {showMembers && <td>
            <ul className={styles.members} aria-label={`Connections for ${networkName}`}>
              {containers.map(member => <li key={member.ID}>{member.Name}
                {(member.IPv4Address || member.IPv6Address) && <code>{[member.IPv4Address, member.IPv6Address].filter(Boolean).join(' · ')}</code>}
              </li>)}
            </ul>
          </td>}
        </tr>;
      })}</tbody>
    </table></div>;
  }

  return (
    <main className={styles.wrapper}>
      <header className={styles.header}>
        <h1>Networks</h1>
        <button type="button" className={styles.prune} onClick={() => actions.requestConfirmation({ kind: 'prune', scope: 'networks' })}>
          Prune unused networks…
        </button>
      </header>
      {requestId ? <p role="status">Loading networks…</p>
        : status === 'unavailable' ? <p role="alert">Could not load networks.
          {networkContainerList.length > 0 && ' These results may be out of date.'}</p>
        : status === 'ready' && !networkContainerList.length && <p>No networks to display.</p>}
      {occupied.length > 0 && networkTable(occupied, true)}
      {empty.length > 0 && <section className={styles.emptyGroup}>
        <h2>Empty networks ({empty.length})</h2>
        {networkTable(empty, false)}
      </section>}
    </main>
  );
};

export default Network;
