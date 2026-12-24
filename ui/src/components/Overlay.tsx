import { useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styles from './DialogSurface.module.css';

function outside(event: PointerEvent<HTMLDialogElement>) {
  const dialog = event.currentTarget;
  if (event.target !== dialog) return false;
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
}

export default function Overlay({ label, labelledBy, className, onClose, children }: {
  label?: string;
  labelledBy?: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const backdropPress = useRef<number | null>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return createPortal(
    <dialog ref={ref} aria-label={label} aria-labelledby={labelledBy} closedby="any"
      className={`${styles.overlay} ${className ?? ''}`}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onPointerDown={event => {
        if (!('closedBy' in HTMLDialogElement.prototype))
          backdropPress.current = outside(event) ? event.pointerId : null;
      }}
      onPointerUp={event => {
        const pressed = backdropPress.current;
        backdropPress.current = null;
        if (pressed !== null && pressed === event.pointerId && outside(event)) onClose();
      }}>
      <div className={styles.scrollArea}>{children}</div>
    </dialog>, document.body);
}
