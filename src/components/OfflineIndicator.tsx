import { WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';

/**
 * The offline indicator.
 *
 * Inside a kacha bazar the signal is often one bar, and the shopper needs to
 * know that the prices on screen are the ones already downloaded rather
 * than live ones. The pill is deliberately quiet — it sits under the header
 * and does not block the content.
 */
export function OfflineIndicator() {
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-amber-100 dark:bg-amber-950/70 border-b border-amber-300 dark:border-amber-900/70 px-3 py-1.5 flex items-center justify-center gap-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>অফলাইন — সংরক্ষিত দাম দেখানো হচ্ছে</span>
    </div>
  );
}
