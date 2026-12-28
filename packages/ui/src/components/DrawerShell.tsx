import { useEffect, type ReactNode } from 'react';
import { CloseIcon } from './Icons';

interface DrawerShellProps {
  ariaLabel: string;
  title: ReactNode;
  badges?: ReactNode;
  isTopmost?: boolean;
  elevated?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function DrawerShell({
  ariaLabel,
  title,
  badges,
  isTopmost = true,
  elevated = false,
  onClose,
  children,
}: DrawerShellProps) {
  useEffect(() => {
    if (!isTopmost) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isTopmost, onClose]);

  return (
    <div
      className={elevated ? 'drawer-backdrop is-top' : 'drawer-backdrop'}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel">
        <div className="drawer-header">
          <div style={{ minWidth: 0 }}>
            <h2 className="drawer-title">{title}</h2>
            {badges}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close"
          >
            <CloseIcon />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
      </div>
    </div>
  );
}
