import React from 'react';
import styles from './SideBar.module.css';
import { NavLink } from '../../navigation';

import controls from '../global.module.css';

interface SideBarProps {
  animateStarfield: boolean;
  onStarfieldChange: (enabled: boolean) => void;
  toggleSideBar: (e: React.MouseEvent) => void;
}

const SideBar = ({ toggleSideBar, animateStarfield, onStarfieldChange }: SideBarProps): React.JSX.Element => {
  return (
    <div className={styles.SideBar} data-testid="sidebar">
      <div className={styles.primaryPages}>
        {['/images', '/containers', '/metrics'].map((path, index) => (
          <NavLink key={path} to={path} end onClick={toggleSideBar}
            className={styles.navButton} activeClassName={styles.active}>
            {['Images', 'Containers', 'Metrics'][index]}
          </NavLink>
        ))}
      </div>
      <div>
        <NavLink to="/network" onClick={toggleSideBar}
          className={styles.navButton} activeClassName={styles.active}>Networks</NavLink>
      </div>
      <div>
        <NavLink
          className={styles.navButton} activeClassName={styles.active}
          to="/snapshots"
          onClick={toggleSideBar}
        >
          Snapshots
        </NavLink>
      </div>
      <div>
        <NavLink
          className={styles.navButton} activeClassName={styles.active}
          to="/volume"
          onClick={toggleSideBar}
        >
          Volumes
        </NavLink>
      </div>
      <div>
        <NavLink
          className={styles.navButton} activeClassName={styles.active}
          to="/logs"
          onClick={toggleSideBar}
        >
          Process logs
        </NavLink>
      </div>
      <div>
        <NavLink
          className={styles.navButton} activeClassName={styles.active}
          to="/configuration"
          onClick={toggleSideBar}
        >
          Configurations
        </NavLink>
      </div>
      <label className={styles.starfield}>
        Animate starfield
        <input type="checkbox" role="switch" className={controls.toggle} checked={animateStarfield}
          onChange={event => onStarfieldChange(event.target.checked)} />
      </label>
    </div>
  );
};

export default SideBar;
