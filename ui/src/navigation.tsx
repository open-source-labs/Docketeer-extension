import { createContext, useContext, useSyncExternalStore, type MouseEventHandler, type ReactNode } from 'react';

export const CurrentPath = createContext('/');
const navigationEvent = 'docketeer:navigate';

function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify);
  window.addEventListener(navigationEvent, notify);
  return () => {
    window.removeEventListener('hashchange', notify);
    window.removeEventListener(navigationEvent, notify);
  };
}

function hashPath() {
  const path = window.location.hash.slice(1).split(/[?#]/, 1)[0] || '/';
  return path.startsWith('/') ? path : '/' + path;
}

export function useHashPath() {
  return useSyncExternalStore(subscribe, hashPath);
}

export function navigate(path: string, replace = false) {
  const hash = '#' + path;
  if (window.location.hash === hash) return;
  if (replace) window.history.replaceState(null, '', hash);
  else window.history.pushState(null, '', hash);
  window.dispatchEvent(new Event(navigationEvent));
}

interface LinkProps {
  to: string;
  className?: string | undefined;
  activeClassName?: string | undefined;
  end?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  children: ReactNode;
}

export function NavLink({ to, className, activeClassName, end, onClick, children }: LinkProps) {
  const path = useContext(CurrentPath).toLowerCase();
  const active = path === to || (!end && to !== '/' && path.startsWith(to + '/'));
  return <a href={'#' + to} aria-current={active ? 'page' : undefined}
    className={active && activeClassName ? activeClassName : className}
    onClick={event => {
      onClick?.(event);
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      navigate(to);
    }}>{children}</a>;
}
