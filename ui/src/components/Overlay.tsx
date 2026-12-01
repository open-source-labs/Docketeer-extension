import Modal from '@mui/material/Modal';
import type { ReactNode } from 'react';

export default function Overlay({ label, className, onClose, children }: {
  label: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal open onClose={onClose}>
      <div role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={className}>
        {children}
      </div>
    </Modal>
  );
}
