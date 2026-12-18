import { Printer, X } from '@phosphor-icons/react';
import type { RentalOrder, ShopSettings } from '../types/pos';
import { ReceiptPreviewCard } from './ReceiptPreviewCard';

interface ReceiptModalProps {
  order: RentalOrder;
  settings: ShopSettings;
  isTempBill?: boolean;
  onClose: () => void;
}

export function ReceiptModal({
  order,
  settings,
  isTempBill = false,
  onClose,
}: ReceiptModalProps) {
  function handlePrint() {
    window.print();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/70 p-4 overflow-y-auto">
      <div className="w-full max-w-md haravan-card rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DFE3E8] dark:border-[#2D3748]">
          <span className="text-sm font-semibold text-[#212B36] dark:text-[#F1F5F9]">
            {isTempBill ? 'Xem trước hóa đơn tạm tính' : 'Phiếu thuê & Hóa đơn'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              In hóa đơn
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="p-1.5 text-[#637381] hover:text-[#212B36] dark:hover:text-white rounded-md hover:bg-[#F4F6F8] dark:hover:bg-white/10 cursor-pointer transition-colors"
            >
              <X weight="bold" className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-6 bg-[#F4F6F8] dark:bg-black/35 flex justify-center">
          <ReceiptPreviewCard
            id="printable-receipt"
            order={order}
            settings={settings}
            isTempBill={isTempBill}
          />
        </div>
      </div>
    </div>
  );
}
