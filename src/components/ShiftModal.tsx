import { useMemo, useState } from 'react';
import { LockKey, LockKeyOpen, Money, X } from '@phosphor-icons/react';
import type { CashShift, CashTransaction, RentalOrder } from '../types/pos';
import { calculateShiftCashMetrics } from '../utils/availability';
import {
  formatDateTimeVn,
  formatDateVn,
  formatTimeHmVn,
  formatVnd,
  getTodayIso,
} from '../utils/format';
import { getShiftCancelAndRefundRows } from '../utils/ledger';
import { validateCloseShift } from '../utils/orderRules';

interface OpenShiftModalProps {
  existingTodayShift?: CashShift | null;
  onClose: () => void;
  onOpenShift: (shift: CashShift) => void;
}

export function OpenShiftModal({
  existingTodayShift,
  onClose,
  onOpenShift,
}: OpenShiftModalProps) {
  const [staffName, setStaffName] = useState('Thu ngân quầy');
  const [openingFloat, setOpeningFloat] = useState<number>(500000);
  const today = getTodayIso();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!staffName.trim()) return;
    onOpenShift({
      id: `shift-${Date.now()}`,
      date: today,
      staffName: staffName.trim(),
      openedAt: new Date().toISOString(),
      status: 'open',
      openingFloat: Math.max(0, openingFloat),
    });
    onClose();
  }

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4">
      <div className="w-full max-w-md haravan-card rounded-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFE3E8] dark:border-[#2D3748]">
          <div className="flex items-center gap-2">
            <LockKeyOpen className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
            <h2 className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
              Mở ca ({formatDateVn(today)})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 inline-flex items-center justify-center text-[#454F5B] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/10 rounded-md cursor-pointer transition-colors"
          >
            <X weight="bold" className="w-4 h-4" />
          </button>
        </div>

        {existingTodayShift && existingTodayShift.status === 'closed' ? (
          <div className="p-5 space-y-4">
            <div className="p-3.5 bg-[#FFF7E6] dark:bg-amber-500/12 border border-[#FFE1A8] dark:border-amber-500/30 rounded-md text-[13px] text-[#7A4F01] dark:text-amber-200 leading-relaxed">
              Hôm nay ({formatDateVn(today)}) đã đóng 1 ca làm việc lúc{' '}
              <span className="font-tabular font-medium">
                {existingTodayShift.closedAt
                  ? formatDateTimeVn(existingTodayShift.closedAt)
                  : '—'}
              </span>
              . Nếu cần mở thêm ca mới, hãy nhập thông tin bên dưới.
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                  Nhân viên trực ca
                </label>
                <input
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                  Tiền mặt đầu ca (₫)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(Math.max(0, Number(e.target.value) || 0))}
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular font-medium rounded-md ${inputBase}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
                >
                  Mở ca
                </button>
              </div>
            </form>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <p className="text-[13px] text-[#637381] dark:text-[#94A3B8] leading-relaxed">
              Nhập số tiền mặt đầu ca trong két để đối soát cuối ca chính xác.
            </p>
            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Nhân viên trực ca
              </label>
              <input
                type="text"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Tiền mặt đầu ca (₫)
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={openingFloat}
                onChange={(e) => setOpeningFloat(Math.max(0, Number(e.target.value) || 0))}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular font-medium rounded-md ${inputBase}`}
              />
              <div className="flex flex-wrap gap-2 mt-2.5">
                {[200000, 500000, 1000000, 2000000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setOpeningFloat(amt)}
                    className="px-2.5 py-1 text-xs font-tabular btn-haravan-secondary rounded cursor-pointer"
                  >
                    {formatVnd(amt)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#DFE3E8] dark:border-[#2D3748]">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
              >
                Mở ca
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface CloseShiftModalProps {
  shift: CashShift;
  orders: RentalOrder[];
  allShifts: CashShift[];
  cashTransactions?: CashTransaction[];
  onClose: () => void;
  onConfirmClose: (payload: {
    actualClosingCash: number;
    expectedClosingCash: number;
    closeNote: string;
  }) => void;
}

export function CloseShiftModal({
  shift,
  orders,
  allShifts,
  cashTransactions,
  onClose,
  onConfirmClose,
}: CloseShiftModalProps) {
  const metrics = useMemo(
    () => calculateShiftCashMetrics(shift, orders, allShifts, cashTransactions),
    [shift, orders, allShifts, cashTransactions]
  );
  const cancelAndRefundRows = useMemo(
    () => getShiftCancelAndRefundRows(shift, orders, allShifts, cashTransactions),
    [shift, orders, allShifts, cashTransactions]
  );
  const [actualCash, setActualCash] = useState<number>(metrics.expectedClosingCash);
  const [closeNote, setCloseNote] = useState('');
  const [closeError, setCloseError] = useState<string | null>(null);

  const discrepancy = actualCash - metrics.expectedClosingCash;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nextActualCash = Math.max(0, actualCash);
    const check = validateCloseShift({ shifts: allShifts }, shift.id, nextActualCash);
    if (!check.ok) {
      setCloseError(check.message || 'Không thể đóng ca làm việc.');
      return;
    }
    setCloseError(null);
    onConfirmClose({
      actualClosingCash: nextActualCash,
      expectedClosingCash: metrics.expectedClosingCash,
      closeNote: closeNote.trim(),
    });
    onClose();
  }

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col haravan-card rounded-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFE3E8] dark:border-[#2D3748] shrink-0">
          <div className="flex items-center gap-2">
            <LockKey className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
            <h2 className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
              Đóng ca ({formatDateVn(shift.date)})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 inline-flex items-center justify-center text-[#454F5B] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/10 rounded-md cursor-pointer transition-colors"
          >
            <X weight="bold" className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="text-[13px] text-[#454F5B] dark:text-[#CBD5E1] flex items-center justify-between">
            <span>
              Nhân viên:{' '}
              <span className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                {shift.staffName}
              </span>{' '}
              · <span className="font-tabular">{metrics.ordersCount} đơn</span>
            </span>
            <span className="font-tabular">
              Mở ca lúc {formatDateTimeVn(shift.openedAt)}
            </span>
          </div>

          <div className="haravan-subtle rounded-lg p-3.5 space-y-2 text-[13px]">
            <div className="flex justify-between">
              <span className="text-[#454F5B] dark:text-[#CBD5E1]">Tiền mặt đầu ca</span>
              <span className="font-tabular font-normal text-[#212B36] dark:text-[#F1F5F9]">
                {formatVnd(shift.openingFloat)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#454F5B] dark:text-[#CBD5E1]">
                Thu tiền mặt từ đơn thuê
              </span>
              <span className="font-tabular font-normal text-[#007B55] dark:text-emerald-400">
                +{formatVnd(metrics.cashRentalCollected)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#454F5B] dark:text-[#CBD5E1]">
                + Nhận tiền cọc (tiền mặt)
              </span>
              <span className="font-tabular font-normal text-[#007B55] dark:text-emerald-400">
                +{formatVnd(metrics.cashSecurityCollected)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#454F5B] dark:text-[#CBD5E1]">
                - Trả lại tiền cọc (tiền mặt)
              </span>
              <span className="font-tabular font-normal text-[#B72136] dark:text-rose-400">
                -{formatVnd(metrics.cashSecurityRefunded)}
              </span>
            </div>
            {metrics.cashCancelRefunded > 0 && (
              <div className="flex justify-between">
                <span className="text-[#454F5B] dark:text-[#CBD5E1]">
                  - Trả lại tiền khi hủy đơn (tiền mặt)
                </span>
                <span className="font-tabular font-normal text-[#B72136] dark:text-rose-400">
                  -{formatVnd(metrics.cashCancelRefunded)}
                </span>
              </div>
            )}
            {metrics.cashOrderRefunded > 0 && (
              <div className="flex justify-between">
                <span className="text-[#454F5B] dark:text-[#CBD5E1]">
                  - Hoàn tiền cho khách (tiền mặt)
                </span>
                <span className="font-tabular font-normal text-[#B72136] dark:text-rose-400">
                  -{formatVnd(metrics.cashOrderRefunded)}
                </span>
              </div>
            )}
            <div className="flex justify-between items-baseline pt-2.5 border-t border-[#DFE3E8] dark:border-[#2D3748] text-[15px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
              <span>Tiền mặt đúng ra</span>
              <span className="font-tabular text-[#0066FF] dark:text-[#60A5FA]">
                {formatVnd(metrics.expectedClosingCash)}
              </span>
            </div>
            <div className="pt-2.5 border-t border-[#DFE3E8] dark:border-[#2D3748] space-y-1.5 text-xs text-[#454F5B] dark:text-[#CBD5E1]">
              <div className="flex justify-between">
                <span>Chuyển khoản (thu - trả lại):</span>
                <span className="font-tabular font-normal text-[#212B36] dark:text-[#F1F5F9]">
                  {formatVnd(metrics.netTransfer)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Quẹt thẻ (thu - trả lại):</span>
                <span className="font-tabular font-normal text-[#212B36] dark:text-[#F1F5F9]">
                  {formatVnd(metrics.netCard)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Ví điện tử (thu - trả lại):</span>
                <span className="font-tabular font-normal text-[#212B36] dark:text-[#F1F5F9]">
                  {formatVnd(metrics.netEwallet)}
                </span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-[#DFE3E8] dark:border-[#2D3748] font-medium text-[#212B36] dark:text-[#F1F5F9]">
                <span>Tổng thực thu ròng cả ca (tất cả hình thức):</span>
                <span className="font-tabular text-[#007B55] dark:text-emerald-400">
                  {formatVnd(metrics.totalAllMethods)}
                </span>
              </div>
            </div>
          </div>

          <div className="haravan-subtle rounded-lg p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                Hủy và hoàn trong ca ({cancelAndRefundRows.length})
              </span>
            </div>
            {cancelAndRefundRows.length === 0 ? (
              <p className="text-xs text-[#637381] dark:text-[#94A3B8]">
                Chưa có thao tác hủy đơn hoặc hoàn tiền nào trong ca này.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-44 overflow-y-auto rounded border border-[#DFE3E8] dark:border-[#2D3748] bg-white dark:bg-[#18202C]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#F9FAFB] dark:bg-[#1E293B] border-b border-[#DFE3E8] dark:border-[#2D3748] text-[#637381] dark:text-[#94A3B8]">
                    <tr>
                      <th className="py-2 px-2.5 font-medium">Giờ</th>
                      <th className="py-2 px-2.5 font-medium">Người trực ca</th>
                      <th className="py-2 px-2.5 font-medium">Mã đơn</th>
                      <th className="py-2 px-2.5 font-medium">Việc</th>
                      <th className="py-2 px-2.5 text-right font-medium">Số tiền</th>
                      <th className="py-2 px-2.5 font-medium">Lý do</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748]">
                    {cancelAndRefundRows.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 px-2.5 font-tabular text-[#454F5B] dark:text-[#CBD5E1] whitespace-nowrap">
                          {formatTimeHmVn(row.at)}
                        </td>
                        <td className="py-2 px-2.5 text-[#212B36] dark:text-[#F1F5F9] whitespace-nowrap">
                          {row.staffName}
                        </td>
                        <td className="py-2 px-2.5 font-tabular font-medium text-[#0066FF] dark:text-[#60A5FA] whitespace-nowrap">
                          {row.orderNumber}
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium rounded border ${
                              row.action === 'Hủy đơn'
                                ? 'bg-[#FFEBE9] text-[#B72136] border-[#FFCAC4] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                                : 'bg-[#EEF4FF] text-[#0052CC] border-[#C5DCFF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA] dark:border-[#0066FF]/35'
                            }`}
                          >
                            {row.action}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 text-right font-tabular font-medium text-[#B72136] dark:text-rose-400 whitespace-nowrap">
                          {formatVnd(row.amount)}
                          {row.retainedAmount > 0 && (
                            <span className="block text-[10.5px] font-normal text-[#637381] dark:text-[#94A3B8]">
                              Giữ {formatVnd(row.retainedAmount)}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-[#454F5B] dark:text-[#CBD5E1]">
                          {row.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
              Tiền mặt đếm được (₫)
            </label>
            <div className="relative">
              <Money className="w-4 h-4 text-[#919EAB] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="number"
                min={0}
                step={1}
                required
                value={actualCash}
                onChange={(e) => setActualCash(Math.max(0, Number(e.target.value) || 0))}
                className={`w-full min-h-[40px] pl-9 pr-3 py-1.5 text-base font-tabular font-semibold rounded-md ${inputBase}`}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[13px]">
              <span className="text-[#637381] dark:text-[#94A3B8]">Chênh lệch:</span>
              <span
                className={`font-tabular font-medium ${
                  discrepancy === 0
                    ? 'text-[#007B55] dark:text-emerald-400'
                    : discrepancy > 0
                    ? 'text-[#0066FF] dark:text-[#60A5FA]'
                    : 'text-[#B72136] dark:text-rose-400'
                }`}
              >
                {discrepancy === 0
                  ? 'Khớp 0 ₫'
                  : discrepancy > 0
                  ? `Dư +${formatVnd(discrepancy)}`
                  : `Thiếu ${formatVnd(discrepancy)}`}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
              Ghi chú bàn giao ca
            </label>
            <textarea
              rows={2}
              value={closeNote}
              onChange={(e) => setCloseNote(e.target.value)}
              placeholder="Ghi chú nếu có chênh lệch hoặc dặn ca sau..."
              className={`w-full px-3 py-2 text-[13px] rounded-md resize-none ${inputBase}`}
            />
          </div>

          {closeError && (
            <div className="rounded-md border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-3 py-2 text-xs font-medium text-[#B72136] dark:text-rose-200">
              {closeError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[#DFE3E8] dark:border-[#2D3748]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
            >
              Đóng ca
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
