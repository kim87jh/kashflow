'use client';
import { useEffect } from 'react';
export function PwaRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let active = true;
    const update = () => {
      if (document.visibilityState === 'visible')
        void navigator.serviceWorker
          .getRegistration('/')
          .then((reg) => reg?.update())
          .catch(() => {});
    };
    void navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((reg) => {
        if (active) void reg.update();
      })
      .catch(() => {});
    document.addEventListener('visibilitychange', update);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return null;
}
