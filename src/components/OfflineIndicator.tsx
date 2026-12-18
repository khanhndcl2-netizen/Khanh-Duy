import { WifiSlash } from '@phosphor-icons/react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { isElectronDesktop } from '../utils/localPersistence';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline || isElectronDesktop()) {
    return null;
  }

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-md haravan-card px-3 py-2 text-[12px] font-medium text-[#B76E00] dark:text-amber-300 border-[#FFE1A8] dark:border-amber-500/30 shadow-md"
      role="status"
      aria-live="polite"
    >
      <WifiSlash className="w-3.5 h-3.5 shrink-0" />
      <span>Ngoại tuyến — Dữ liệu đang lưu tại máy</span>
    </div>
  );
}
