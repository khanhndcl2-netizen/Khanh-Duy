import { useMemo, useState } from 'react';
import { CheckCircle, LockKeyOpen, Package, Warning, X } from '@phosphor-icons/react';
import type {
  CashShift,
  Customer,
  PaymentMethod,
  PosStoreData,
  RentalOrder,
} from '../types/pos';
import { formatBankAccountLabel, formatDateVn, formatVnd } from '../utils/format';
import { validateHandoverOrder, validateSettleOrderPayment } from '../utils/orderRules';

interface HandoverConfirmModalProps {
  order: RentalOrder;
  store: PosStoreData;
  customer: Customer | null;
  activeShift: CashShift | null;
  onOpenShiftClick: () => void;
  onSettleOrderPayment: (
    orderId: string,
    payload: {
      amount: number;
      method: PaymentMethod;
      bankAccountId?: string;
      bankLabel?: string;
      shiftId?: string;
      note?: string;
    }
  ) => void;
  onHandoverOrder: (orderId: string) => void;
  onClose: () => void;
}

const PAYMENT_OPTIONS: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Tiền mặt' },
  { id: 'transfer', label: 'Chuyển khoản' },
  { id: 'card', label: 'Quẹt thẻ' },
  { id: 'ewallet', label: 'Ví điện tử' },
];

export function HandoverConfirmModal({
  order,
  store,
  customer,
  activeShift,
  onOpenShiftClick,
  onSettleOrderPayment,
  onHandoverOrder,
  onClose,
}: HandoverConfirmModalProps) {
  const defaultBank = useMemo(
    () =>
      store.settings.bankAccounts.find((b) => b.isDefault) ??
      store.settings.bankAccounts[0] ??
      null,
    [store.settings.bankAccounts]
  );

  const [collectAmount, setCollectAmount] = useState<number>(
    Math.max(0, order.remainingAmount)
  );
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [bankAccountId, setBankAccountId] = useState<string>(defaultBank?.id ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsShiftForMoney, setNeedsShiftForMoney] = useState(false);

  const selectedBank = useMemo(
    () =>
      store.settings.bankAccounts.find((b) => b.id === bankAccountId) ??
      defaultBank,
    [store.settings.bankAccounts, bankAccountId, defaultBank]
  );

  const needsCccdReminder =
    (order.cccdVerifiedNoDeposit || order.collateralType === 'none') &&
    !customer?.cccdImage;

  const hasCashDeposit =
    order.collateralType === 'cash_deposit' &&
    !order.cccdVerifiedNoDeposit &&
    order.securityDeposit > 0;

  function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setNeedsShiftForMoney(false);

    const safeCollect = Math.min(
      Math.max(0, order.remainingAmount),
      Math.max(0, Math.round(collectAmount || 0))
    );

    if (safeCollect > 0) {
      if (!activeShift) {
        setErrorMsg('Cần mở ca trước khi thu tiền.');
        setNeedsShiftForMoney(true);
        return;
      }
      const payCheck = validateSettleOrderPayment(store, order.id, {
        amount: safeCollect,
        method,
        shiftId: activeShift.id,
      });
      if (!payCheck.ok) {
        setErrorMsg(payCheck.message || 'Không thể thu tiền cho đơn hàng này.');
        return;
      }
    }

    const handoverCheck = validateHandoverOrder(store, order.id);
    if (!handoverCheck.ok) {
      setErrorMsg(handoverCheck.message || 'Không thể giao đồ cho đơn hàng này.');
      return;
    }

    if (safeCollect > 0 && activeShift) {
      onSettleOrderPayment(order.id, {
        amount: safeCollect,
        method,
        bankAccountId: method === 'transfer' ? selectedBank?.id : undefined,
        bankLabel:
          method === 'transfer' && selectedBank
            ? formatBankAccountLabel(selectedBank)
            : undefined,
        shiftId: activeShift.id,
        note: 'Thu khi giao đồ',
      });
    }

    onHandoverOrder(order.id);
    onClose();
  }

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4">
      <div className="w-full max-w-lg haravan-card rounded-lg shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DFE3E8] dark:border-[#2D3748]">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
            <h2 className="text-[16px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
              Giao đồ · {order.orderNumber}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 inline-flex items-center justify-center text-[#454F5B] dark:text-[#CBD5E1] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/10 rounded-md cursor-pointer transition-colors"
          >
            <X weight="bold" className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 overflow-y-auto space-y-4">
          <div className="text-[13px] text-[#454F5B] dark:text-[#CBD5E1] flex flex-wrap items-center justify-between gap-2">
            <span>
              Khách hàng:{' '}
              <span className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                {order.customerName}
              </span>
              {order.customerPhone ? ` · ${order.customerPhone}` : ''}
            </span>
            <span className="font-tabular text-[#637381] dark:text-[#94A3B8]">
              Trả dự kiến {formatDateVn(order.returnDate)}
            </span>
          </div>

          <div className="haravan-subtle rounded-lg p-3.5 space-y-2">
            <div className="text-[12.5px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
              Áo trong đơn
            </div>
            <div className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748]">
              {order.items.map((item) => (
                <div
                  key={item.lineId}
                  className="py-1.5 flex items-center justify-between gap-3 text-[13px]"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                      {item.name}
                    </span>{' '}
                    <span className="text-[#637381] dark:text-[#94A3B8]">
                      (Size {item.size})
                    </span>
                  </div>
                  <span className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9] shrink-0">
                    x{item.quantity}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {hasCashDeposit && (
            <div className="flex items-center gap-2 rounded-md border border-[#B7E4D3] dark:border-emerald-500/30 bg-[#E6F6F0] dark:bg-emerald-500/15 px-3.5 py-2.5 text-[13px] font-medium text-[#007B55] dark:text-emerald-300">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>Đã nhận tiền cọc {formatVnd(order.securityDeposit)}</span>
            </div>
          )}

          {needsCccdReminder && (
            <div className="flex items-center gap-2 rounded-md border border-[#FFE1A8] dark:border-amber-500/35 bg-[#FFF7E6] dark:bg-amber-500/15 px-3.5 py-2.5 text-[13px] font-medium text-[#7A4F01] dark:text-amber-200">
              <Warning className="w-4 h-4 shrink-0" />
              <span>Khách chưa có ảnh CCCD</span>
            </div>
          )}

          {order.remainingAmount > 0 && (
            <div className="rounded-lg border border-[#DFE3E8] dark:border-[#2D3748] p-3.5 space-y-3 bg-[#F9FAFB] dark:bg-[#11161F]">
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Còn thiếu {formatVnd(order.remainingAmount)}
                </span>
                <button
                  type="button"
                  onClick={() => setCollectAmount(order.remainingAmount)}
                  className="text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Thu đủ {formatVnd(order.remainingAmount)}
                </button>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1">
                  Thu thêm (₫)
                </label>
                <input
                  type="number"
                  min={0}
                  max={order.remainingAmount}
                  step={1}
                  value={collectAmount}
                  onChange={(e) =>
                    setCollectAmount(
                      Math.min(
                        order.remainingAmount,
                        Math.max(0, Number(e.target.value) || 0)
                      )
                    )
                  }
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular font-semibold rounded-md ${inputBase}`}
                />
              </div>

              {collectAmount > 0 && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PAYMENT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMethod(opt.id)}
                        className={`min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                          method === opt.id
                            ? 'bg-[#EEF4FF] border-[#0066FF] text-[#0066FF] dark:bg-[#0066FF]/20 dark:border-[#60A5FA] dark:text-[#60A5FA]'
                            : 'bg-white dark:bg-[#1E293B] border-[#C4CDD5] dark:border-[#374151] text-[#454F5B] dark:text-[#CBD5E1]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {method === 'transfer' && store.settings.bankAccounts.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1">
                        Tài khoản nhận chuyển khoản
                      </label>
                      <select
                        value={bankAccountId}
                        onChange={(e) => setBankAccountId(e.target.value)}
                        className={`w-full min-h-[36px] px-3 py-1.5 text-[13px] rounded-md ${inputBase}`}
                      >
                        {store.settings.bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {formatBankAccountLabel(b)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-md border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-3.5 py-2.5 text-[13px] font-medium text-[#B72136] dark:text-rose-200 flex items-center justify-between gap-2">
              <span>{errorMsg}</span>
              {needsShiftForMoney && (
                <button
                  type="button"
                  onClick={onOpenShiftClick}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white dark:bg-[#1E293B] border border-[#FFCAC4] dark:border-rose-500/40 rounded text-[#B72136] dark:text-rose-200 cursor-pointer shrink-0"
                >
                  <LockKeyOpen className="w-3 h-3" />
                  Mở ca ngay
                </button>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[#DFE3E8] dark:border-[#2D3748]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              className="min-h-[38px] px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
            >
              Giao đồ
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
