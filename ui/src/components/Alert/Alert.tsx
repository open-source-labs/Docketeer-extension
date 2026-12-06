import DialogCloseButton from '../DialogCloseButton';
import { useEffect, useId, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Overlay from '../Overlay';
import { useAppDispatch, useAppSelector } from '../../reducers/hooks';
import { dismissNotice } from '../../reducers/alertReducer';
import { answerConfirmation, confirmationMessage } from '../../reducers/confirmationReducer';
import styles from './Alert.module.css';

const infoPath = 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z';
const checkPath = 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z';
const paths = {
  info: infoPath, success: checkPath, warning: 'M12 3 2 21h20L12 3zm0 6v5m0 3h.01',
  error: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z',
};

function Icon({ path }: { path: string }) {
  return <svg className={styles.svg} aria-hidden="true" fill="none" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={path} />
  </svg>;
}

// Overlay portals mount directly under body. Keep an active notice reachable
// when the browser makes the rest of the document inert.
function watchDialogs(update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(document.body, { childList: true });
  return () => observer.disconnect();
}

function noticeHost() {
  return document.querySelector('body > dialog[open]') ?? document.body;
}

function NoticePortal({ children }: { children: ReactNode }) {
  return createPortal(children, useSyncExternalStore(watchDialogs, noticeHost));
}

export default function Alert() {
  const dispatch = useAppDispatch();
  const notice = useAppSelector(state => state.alerts.notice);
  const prompt = useAppSelector(state => state.confirmations.prompt);
  const label = useId();

  useEffect(() => {
    if (!notice || notice.expiresAt === null) return;
    const timer = setTimeout(() => dispatch(dismissNotice(notice.id)), Math.max(0, notice.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [dispatch, notice]);

  if (!prompt) return notice && (
    <NoticePortal><div className={styles.notice} data-kind={notice.type}>
      <Icon path={paths[notice.type]} />
      <p role={notice.type === 'error' ? 'alert' : 'status'}>{notice.text}</p>
      <button type="button" className={styles.dismiss} aria-label="Dismiss notification"
        onClick={() => dispatch(dismissNotice(notice.id))}>×</button>
    </div></NoticePortal>
  );

  const respond = (answer: Parameters<typeof answerConfirmation>[1]) =>
    dispatch(answerConfirmation(prompt.id, answer));
  const { target } = prompt;
  const actionStyle = target.kind === 'prune' || target.action === 'remove' ? styles.destructive : styles.primary;

  return (
    <Overlay className={styles.dialog} labelledBy={label} onClose={() => respond('deny')}>
      <div className={styles.general}>
        <div className={styles.promptHeader}>
          <p id={label}>{confirmationMessage(prompt.target)}</p>
          <DialogCloseButton onClose={() => respond('deny')} />
        </div>
        <div className={styles.buttonHolder}>
          <button className={actionStyle} onClick={() => respond('accept')}>
            {target.kind === 'prune' ? (target.scope === 'system' ? 'Clean up system' : 'Prune unused networks')
              : target.action === 'remove' ? `Remove ${target.kind}` : target.action === 'stop' ? 'Stop container' : 'Start container'}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
