import { isTablet } from '../accounts/access.mjs';

export const TABLET_CONNECTION_CHECK_MS = 5 * 60 * 1000;

// Normal polling stays fast. This additional check discards a stale request
// and reloads the full state, including after a tablet resumes from sleep.
export function startTabletConnectionChecks({ getUser, isVisible, reconnect }) {
  const check = () => {
    if (!isTablet(getUser()) || !isVisible()) return false;
    reconnect();
    return true;
  };
  const timer = setInterval(check, TABLET_CONNECTION_CHECK_MS);
  return { check, stop: () => clearInterval(timer) };
}
