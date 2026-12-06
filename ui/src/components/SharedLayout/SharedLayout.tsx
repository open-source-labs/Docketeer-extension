import React, { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { Outlet, NavLink, useLocation } from 'react-router';
import { useAppDispatch, useAppSelector } from '../../reducers/hooks';
import { createAlert } from '../../reducers/alertReducer';
import { dismissConfirmation } from '../../reducers/confirmationReducer';

import SideBar from '../../components/SideBar/SideBar';
import styles from './SharedLayout.module.css';
import logoPng from '../../../assets/docketeer-navbar.png';
import logo48 from '../../../assets/docketeer-navbar-48.webp?no-inline';
import logo80 from '../../../assets/docketeer-navbar-80.webp?no-inline';
import logo128 from '../../../assets/docketeer-navbar-128.webp';
import MenuIcon from '../../../assets/menu_icon_36dp.svg';
import {
  fetchRunningContainers,
  fetchStoppedContainers,
} from '../../reducers/containerReducer';
import { fetchNetworkAndContainer } from '../../reducers/networkReducer';
const motionKey = 'docketeer.animateStarfield';


const Alert = lazy(() => import('../Alert/Alert'));

function SharedLayout(): React.JSX.Element {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [checked, setChecked] = useState(() => {
    try {
      const stored = localStorage.getItem(motionKey);
      if (stored === 'true' || stored === 'false') return stored === 'true';
    } catch { /* Storage may be unavailable. */ }
    return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  });
  function changeStarfield(enabled: boolean) {
    setChecked(enabled);
    try { localStorage.setItem(motionKey, String(enabled)); } catch { /* Use the session preference. */ }
  }
  const hoverTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hoverTimeout.current), []);
  const menuButton = useRef<HTMLButtonElement>(null);
  const dispatch = useAppDispatch();
  const route = useLocation().pathname.replace(/\/+$/, '').toLowerCase();

  const hasAlert = useAppSelector(state => Boolean(state.alerts.notice || state.confirmations.prompt));

  const toggleSidebar = () => {
    setIsOpen(!isOpen);
  };

  const handleMouseOn = () => {
    clearTimeout(hoverTimeout.current);
    setIsOpen(true);
  };
  const handleMouseOff = () => {
    clearTimeout(hoverTimeout.current);
    hoverTimeout.current = setTimeout(() => setIsOpen(false), 1000);
  };

  useEffect(() => {
    const requests: { unwrap(): Promise<unknown>; abort(): void }[] = [];
    if (route === '/containers' || route === '/logs') {
      requests.push(dispatch(fetchRunningContainers()), dispatch(fetchStoppedContainers()));
    }
    if (route === '/network') requests.push(dispatch(fetchNetworkAndContainer()));
    let active = true;
    Promise.all(requests.map(request => request.unwrap())).catch(() => {
      if (active) dispatch(createAlert('Could not refresh Docker inventory.', 5, 'error'));
    });
    return () => {
      dispatch(dismissConfirmation());
      active = false;
      for (const request of requests) request.abort();
    };
  }, [dispatch, route]);

  return (
    <div>
      {checked && <div className="star-field" aria-hidden="true"><div className="stars" /><div className="stars2" /></div>}
      <nav className={styles.navBar}>
        <div className={styles.brand}>
          {/* LOGO */}
          <NavLink to="/" className={styles.logoDiv}>
            <h1>Docketeer</h1>
            <picture className={styles.logoPicture}>
              <source type="image/webp" srcSet={`${logo48} 48w, ${logo80} 80w, ${logo128} 128w`} sizes="2.5rem" />
              <img className={styles.logo} src={logoPng} alt="" width={40} height={40} />
            </picture>
          </NavLink>
        </div>
        <div className={styles.navSpacer}>
          <ul>
            <li>
              <NavLink
                className={({ isActive }) =>
                  isActive ? styles.active : styles.navButton
                }
                to="/images"
              >
                Images
              </NavLink>
            </li>
            <li>
              <NavLink
                className={({ isActive }) =>
                  isActive ? styles.active : styles.navButton
                }
                to="/containers"
              >
                Containers
              </NavLink>
            </li>
            <li>
              <NavLink
                className={({ isActive }) =>
                  isActive ? styles.active : styles.navButton
                }
                to="/metrics"
              >
                Metrics
              </NavLink>
            </li>
          </ul>
          <div className={styles.hamburgerIcon}
            onMouseEnter={handleMouseOn}
            onMouseLeave={event => {
              if (!event.currentTarget.contains(document.activeElement)) handleMouseOff();
            }}
            onKeyDown={event => {
              if (event.key === 'Escape' && isOpen) {
                setIsOpen(false);
                menuButton.current?.focus();
              }
            }}
          >
            <button type="button" className={styles.menuButton} ref={menuButton} aria-label="More pages and actions"
              aria-expanded={isOpen} onClick={toggleSidebar}>
              <img src={MenuIcon} alt="" />
            </button>
            {isOpen && (
              <SideBar
                toggleSideBar={toggleSidebar}
                animateStarfield={checked}
                onStarfieldChange={changeStarfield}
              />
            )}
          </div>
        </div>
      </nav>
      <div className={styles.navMargin}></div>
      {hasAlert && <Suspense fallback={<p role="status">Loading message…</p>}><Alert /></Suspense>}
      <Suspense fallback={<p role="status">Loading page…</p>}><Outlet /></Suspense>
    </div>
  );
}

export default SharedLayout;
