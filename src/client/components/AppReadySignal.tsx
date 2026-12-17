import { useEffect } from 'react';

/** Remove the plain-HTML startup hint only after React has actually mounted. */
export default function AppReadySignal() {
  useEffect(() => {
    document.documentElement.dataset.appReady = 'true';
    document.getElementById('boot-status')?.remove();
  }, []);
  return null;
}
