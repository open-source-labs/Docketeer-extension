import React, { useEffect, useLayoutEffect, useState, useRef, useMemo, KeyboardEvent } from 'react';
import ProcessLogsSelector from '../ProcessLogsSelector/ProcessLogsSelector';
import { useAppSelector, useActions } from '../../state/hooks';
import styles from './ProcessLogs.module.css';
import globalStyles from '../global.module.css';
import { ContainerService } from '../../models/docker/ContainerService';
import type { LogObject } from '../../../../types';

const batchSize = 100;

function csvCell(text: string) {
  // Spreadsheet applications can treat untrusted log text as a formula, even inside CSV quotes.
  const prefix = /^\s*[=+@＝＋－＠-]|^[\t\r\n]/u.test(text) ? "'" : '';
  return '"' + prefix + text.replaceAll('"', '""') + '"';
}

const ProcessLogs = (): React.JSX.Element => {
  const { searchWord } = useAppSelector(store => store.logs);
  const { runningList, stoppedList } = useAppSelector(
    state => state.containers,
  );
  const { stdout, stderr } = useAppSelector(state => state.logs.containerLogs);
  const actions = useActions();

  const [btnIdList, setBtnIdList] = useState<Record<string, boolean>>({});
  const [startDate, setStartDate] = useState('');
  const [stopDate, setStopDate] = useState('');
  const [search, setSearch] = useState<RegExp | null>(null);
  const [excluded, setExcluded] = useState(new Set<string>());
  const [limit, setLimit] = useState(batchSize);
  const body = useRef<HTMLTableSectionElement>(null);
  useLayoutEffect(() => {
    if (limit > batchSize) body.current?.rows[limit - batchSize]?.querySelector('input')?.focus();
  }, [limit]);
  const [loading, setLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const filteredDisplay = useMemo(() => {
    const names = new Set([...runningList, ...stoppedList].map(container => container.Names));
    const streams: [string, LogObject[]][] = [['stdout', stdout], ['stderr', stderr]];
    return streams.flatMap(([type, logs]) =>
      logs.flatMap((log, index) => names.has(log.containerName) && (!search || search.test(log.logMsg))
        ? [{ ...log, type, key: `${type}-${index}` }] : []));
  }, [runningList, stoppedList, stdout, stderr, search]);
  function downloadLogs() {
    const lines = filteredDisplay.flatMap(row => excluded.has(row.key)
      ? [] : [[row.containerName, row.type, row.timeStamp + ' UTC', row.logMsg].map(csvCell).join(',')]);
    const blob = new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'docketeer-logs.csv';
    try {
      link.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(link.href), 0);
    }
  }

  const handleGetLogs = async () => {
    const selected = [...runningList, ...stoppedList].map(item => item.Names)
      .filter((name): name is string => Boolean(name && btnIdList[name] === true));
    if (!selected.length) {
      actions.createAlert('Select a container to load logs.', 4, 'warning');
      return;
    }
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    try {
      const logs = await ContainerService.getLogs(selected,
        startDate || null,
        stopDate || null,
        controller.signal);
      if (!controller.signal.aborted) {
        actions.setLogs(logs);
        setSearch(null);
        setExcluded(new Set());
        setLimit(batchSize);
      }
    } catch {
      if (!controller.signal.aborted) actions.createAlert('Could not load container logs.', 4, 'error');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const handleCheck = (name: string) => setBtnIdList(previous => ({ ...previous, [name]: previous[name] !== true }));
  const handleCheckedLogs = (key: string, include: boolean) => setExcluded(previous => {
    const next = new Set(previous);
    if (include) next.delete(key);
    else next.add(key);
    return next;
  });
  const toggleDisplay = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    try {
      setSearch(searchWord ? new RegExp(searchWord, 'i') : null);
      setExcluded(new Set());
      setLimit(batchSize);
    } catch {
      actions.createAlert('Enter a valid log search expression.', 4, 'warning');
    }
  };
  const handleSelectAll = (include: boolean) => setExcluded(new Set(include ? [] : filteredDisplay.map(row => row.key)));
  return (
      <main className={styles.wrapper}>
        <div className={styles.runningContainersHolder}>
          <div className={styles.runningLeft}>
            <h2>Containers</h2>
            <p>
              Please choose the container(s) you would like to view process logs
              for and optionally select the timeframe in your local time. Log timestamps are in UTC.
            </p>
            <form id='log-timeframe' className={styles.timeframe} onSubmit={async event => {
              event.preventDefault();
              await handleGetLogs();
            }}>
              <label>Timeframe start
                <input type='datetime-local' value={startDate} onChange={event => setStartDate(event.target.value)} />
              </label>
              <label>Timeframe stop
                <input type='datetime-local' value={stopDate} onChange={event => setStopDate(event.target.value)} />
              </label>
            </form>
            <div className={styles.keywordsearch}>
              <input
                className={globalStyles.input}
                type='text'
                value={searchWord}
                aria-label='Search log messages'
                placeholder='Search log messages...'
                onChange={e => {
                  actions.setSearchWord(e.target.value);
                }}
                onKeyDown={toggleDisplay}
              />
            </div>
            {/* Container Checkbox Selector */}
            <div className={styles.selectors}>
              <ProcessLogsSelector
                containerList={runningList}
                handleCheck={handleCheck}
                btnIdList={btnIdList}
                status='Running'
              />
              <ProcessLogsSelector
                containerList={stoppedList}
                handleCheck={handleCheck}
                btnIdList={btnIdList}
                status='Stopped'
              />
            </div>
            <div className={styles.buttonHolder}>
              <button
                className={globalStyles.button1}
                type='submit'
                form='log-timeframe'
                id='getlogs-btn'>
                {loading ? 'Refresh logs' : 'Get logs'}
              </button>
              <button className={globalStyles.button2} type='button' onClick={downloadLogs}>
                Download CSV
              </button>
            </div>
          </div>
        </div>
        <div className={styles.logsHolder}>
          <h2>Container process logs</h2>
          {filteredDisplay.length > limit && <p>Search and Select all include entries below the displayed rows. CSV includes all selected matches.</p>}
          <input
            id='selectAll'
            type='checkbox'
            checked={filteredDisplay.length > 0 && filteredDisplay.every(row => !excluded.has(row.key))}
            onChange={e => handleSelectAll(e.target.checked)}
          />
          <label htmlFor='selectAll'>Select all</label>
          <div className={styles.tableHolder} role="region" aria-label="Container process logs" tabIndex={0}>
            <table className={styles.logTable}>
              <thead>
                <tr>
                  <th scope="col">Export</th>
                  <th scope="col">Container</th>
                  <th scope="col">Log type</th>
                  <th scope="col">Timestamp (UTC)</th>
                  <th scope="col">Message</th>
                </tr>
              </thead>
              <tbody ref={body}>
                {filteredDisplay.slice(-limit).reverse().map((row, i) => (
                  <tr key={row.key}>
                    <td><input aria-label={`Export log entry ${filteredDisplay.length - i}`}
                      type="checkbox" checked={!excluded.has(row.key)}
                      onChange={e => handleCheckedLogs(row.key, e.target.checked)} /></td>
                    <td>{row.containerName}</td>
                    <td>{row.type}</td>
                    <td>{row.timeStamp}</td>
                    <td>{row.logMsg}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredDisplay.length > limit && <button type="button" className={globalStyles.button2}
              onClick={() => setLimit(limit + batchSize)}>Show more logs ({limit} of {filteredDisplay.length} shown)</button>}
          </div>
        </div>
      </main>
    );
  };

export default ProcessLogs;
