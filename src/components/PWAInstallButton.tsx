import { useState } from 'react';
import { AppWindow, Check, DownloadSimple, Laptop, X } from '@phosphor-icons/react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'settings';
}

export function PWAInstallButton({ variant = 'sidebar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isDesktop, isIOS, isMac, isSafari, install } =
    usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled || isDesktop) {
    if (variant === 'settings') {
      return (
        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-[13px] font-medium text-emerald-700 dark:text-emerald-300">
          <Check weight="bold" className="w-4 h-4" />
          {isDesktop
            ? 'Đang chạy ở chế độ Ứng dụng Desktop độc lập'
            : 'Đang chạy ở chế độ Cửa sổ App riêng'}
        </div>
      );
    }
    return null;
  }

  async function handleAction() {
    if (isInstallable) {
      await install();
    } else {
      setShowGuideModal(true);
    }
  }

  const buttonLabel = isInstallable
    ? 'Cài cửa sổ riêng'
    : isIOS || (isMac && isSafari)
    ? 'Thêm vào Dock / Màn hình'
    : 'Mở dạng cửa sổ riêng';

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          type="button"
          onClick={handleAction}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-full text-[12.5px] font-medium glass-panel-subtle text-[#111317] dark:text-[#F2F4F8] hover:bg-white/90 dark:hover:bg-white/[0.14] transition-colors cursor-pointer whitespace-nowrap"
        >
          {isInstallable ? (
            <DownloadSimple className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#5AC8FA] shrink-0" />
          ) : (
            <AppWindow className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#5AC8FA] shrink-0" />
          )}
          <span className="truncate">{buttonLabel}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleAction}
          className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-[13px] font-medium btn-apple-blue rounded-full cursor-pointer whitespace-nowrap"
        >
          {isInstallable ? (
            <DownloadSimple className="w-4 h-4 shrink-0" />
          ) : (
            <AppWindow className="w-4 h-4 shrink-0" />
          )}
          {buttonLabel}
        </button>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md glass-panel rounded-[26px] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#111317] dark:bg-white text-white dark:text-[#111317] flex items-center justify-center shrink-0">
                  <Laptop className="w-4 h-4" />
                </div>
                <div>
                  <h3
                    id="pwa-guide-title"
                    className="text-[16px] font-semibold text-[#111317] dark:text-[#F2F4F8]"
                  >
                    Cài đặt ứng dụng cửa sổ riêng
                  </h3>
                  <p className="text-[12.5px] text-[#6E7682] dark:text-[#98A0AE]">
                    Chạy độc lập không có thanh địa chỉ trình duyệt
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/[0.1] text-[#6E7682] dark:text-[#98A0AE] cursor-pointer"
                aria-label="Đóng hướng dẫn"
              >
                <X weight="bold" className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="glass-panel-subtle rounded-2xl p-4 space-y-2 text-[13px] text-[#353B45] dark:text-[#D5DBE6]">
                <p className="font-medium text-[#111317] dark:text-white">
                  Trên iPhone / iPad (Safari):
                </p>
                <p>1. Bấm biểu tượng Chia sẻ ở thanh công cụ Safari.</p>
                <p>2. Chọn mục Thêm vào Màn hình chính (Add to Home Screen).</p>
              </div>
            ) : (
              <div className="space-y-2.5 text-[13px] text-[#353B45] dark:text-[#D5DBE6]">
                <div className="glass-panel-subtle rounded-2xl p-3.5 space-y-1">
                  <p className="font-medium text-[#111317] dark:text-white">
                    Windows &amp; macOS (Chrome / Microsoft Edge)
                  </p>
                  <p>
                    1. Bấm biểu tượng cài đặt ở góc phải thanh địa chỉ hoặc vào Menu (⋮).
                  </p>
                  <p>
                    2. Chọn Cài đặt &ldquo;Lâm An — POS Cho Thuê Áo Dài&rdquo; (hoặc Lưu và chia sẻ → Cài đặt ứng dụng).
                  </p>
                </div>

                <div className="glass-panel-subtle rounded-2xl p-3.5 space-y-1">
                  <p className="font-medium text-[#111317] dark:text-white">
                    macOS (Safari)
                  </p>
                  <p>
                    Trên thanh menu trên cùng chọn Tệp (File) → Thêm vào Dock (Add to Dock).
                  </p>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="min-h-[38px] px-5 py-1.5 text-[13px] font-medium glass-obsidian-pill rounded-full cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
