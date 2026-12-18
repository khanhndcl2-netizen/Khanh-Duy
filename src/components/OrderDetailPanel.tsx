import {
  ArrowCounterClockwise,
  CalendarBlank,
  CheckCircle,
  Clock,
  LockKey,
  MapPin,
  Package,
  Printer,
  Truck,
  Wallet,
  XCircle,
} from '@phosphor-icons/react';
import type {
  CashTransaction,
  GarmentUnit,
  OrderEventType,
  RentalOrder,
} from '../types/pos';
import { getLineItemNetTotal } from '../utils/availability';
import {
  formatDateTimeVn,
  formatDateTimeWeekdayVn,
  formatDateVn,
  formatVnd,
  formatWeekdayDateVn,
  getCollateralLabel,
  getOrderStatusInfo,
  getPaymentMethodLabel,
  getPaymentStatusInfo,
} from '../utils/format';
import {
  backfillCashTransactionsFromOrders,
  getCashTransactionLabel,
  getOrderHeldSecurityDeposit,
} from '../utils/ledger';

import { OrderActionsMenu } from './OrderActionsMenu';

interface OrderDetailPanelProps {
  order: RentalOrder;
  cashTransactions?: CashTransaction[];
  units?: GarmentUnit[];
  readOnly?: boolean;
  isShiftLocked?: boolean;
  onPrintReceipt: (order: RentalOrder) => void;
  onHandoverOrder?: (orderId: string) => void;
  onOpenRescheduleModal?: (order: RentalOrder) => void;
  onOpenSettleModal?: (order: RentalOrder) => void;
  onOpenRefundModal?: (order: RentalOrder) => void;
  onOpenChangeSizeModal?: (order: RentalOrder) => void;
  onOpenReturnModal?: (order: RentalOrder) => void;
  onCancelOrder?: (order: RentalOrder) => void;
  compact?: boolean;
}

function getOrderEventLabel(type: OrderEventType): string {
  switch (type) {
    case 'created':
      return 'Tạo đơn hàng';
    case 'handed_over':
      return 'Giao đồ cho khách';
    case 'payment':
      return 'Thu tiền bổ sung';
    case 'rescheduled':
      return 'Dời lịch thuê';
    case 'size_changed':
      return 'Đổi size';
    case 'refunded':
      return 'Hoàn tiền';
    case 'returned':
      return 'Trả đồ';
    case 'cancelled':
      return 'Hủy đơn';
  }
}

function getTagToneClass(tone: 'emerald' | 'amber' | 'blue' | 'red' | 'slate') {
  switch (tone) {
    case 'emerald':
      return 'bg-[#E6F6F0] text-[#007B55] border-[#B7E4D3] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
    case 'amber':
      return 'bg-[#FFF7E6] text-[#92400E] border-[#FFE1A8] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';
    case 'blue':
      return 'bg-[#EEF4FF] text-[#0052CC] border-[#C5DCFF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA] dark:border-[#0066FF]/35';
    case 'red':
      return 'bg-[#FFEBE9] text-[#B72136] border-[#FFCAC4] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
    default:
      return 'bg-[#F4F6F8] text-[#454F5B] border-[#DFE3E8] dark:bg-white/10 dark:text-[#CBD5E1] dark:border-white/15';
  }
}

export function OrderDetailPanel({
  order,
  cashTransactions,
  units = [],
  readOnly = false,
  isShiftLocked = false,
  onPrintReceipt,
  onHandoverOrder,
  onOpenRescheduleModal,
  onOpenSettleModal,
  onOpenRefundModal,
  onOpenChangeSizeModal,
  onOpenReturnModal,
  onCancelOrder,
  compact = false,
}: OrderDetailPanelProps) {
  const statusInfo = getOrderStatusInfo(order);
  const paymentInfo = getPaymentStatusInfo(order);
  const statusToneClass = getTagToneClass(statusInfo.tone);
  const paymentToneClass = getTagToneClass(paymentInfo.tone);

  const deliveryDate = order.deliveryDate || order.pickupDate;
  const heldDeposit = getOrderHeldSecurityDeposit(order);
  const refundedAmount = Math.max(0, order.refundedAmount || 0);
  const netCollected = Math.max(0, order.paidAmount - refundedAmount);
  const showDepositSection =
    order.collateralType === 'cash_deposit' ||
    order.securityDeposit > 0 ||
    (order.depositRefundedAmount || 0) > 0 ||
    (order.depositOffsetAmount || 0) > 0 ||
    (order.depositForfeitedAmount || 0) > 0;

  const unitCodeMap = new Map(units.map((u) => [u.id, u.unitCode]));

  const orderTransactions = (
    Array.isArray(cashTransactions) && cashTransactions.length > 0
      ? cashTransactions.filter((tx) => tx.orderId === order.id)
      : backfillCashTransactionsFromOrders([order])
  ).sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const sortedEvents = [...(order.events ?? [])]
    .map((event, idx) => ({ event, idx }))
    .sort((a, b) => b.event.at.localeCompare(a.event.at) || b.idx - a.idx)
    .map((entry) => entry.event);

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      <div className="flex items-start justify-between gap-4 border-b border-[#DFE3E8] dark:border-[#2D3748] pb-4">
        <div className="min-w-0">
          <div className="font-tabular text-[12.5px] font-normal text-[#637381] dark:text-[#94A3B8]">
            {order.orderNumber} · Tạo lúc {formatDateTimeWeekdayVn(order.createdAt)}
          </div>
          {!compact ? (
            <>
              <h2 className="text-[19px] font-semibold tracking-tight text-[#212B36] dark:text-[#F1F5F9] mt-1">
                {order.customerName}
              </h2>
              <div className="text-[13px] font-normal text-[#454F5B] dark:text-[#CBD5E1] mt-1 font-tabular">
                {order.customerPhone || 'Không có SĐT'}
                {order.customerCccd ? ` · CCCD ${order.customerCccd}` : ''}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border ${statusToneClass}`}
                >
                  {statusInfo.label}
                </span>
                {order.status !== 'cancelled' && (
                  <span
                    className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border ${paymentToneClass}`}
                  >
                    {paymentInfo.label}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border ${statusToneClass}`}
              >
                {statusInfo.label}
              </span>
              {order.status !== 'cancelled' && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border ${paymentToneClass}`}
                >
                  {paymentInfo.label}
                </span>
              )}
              <span className="text-xs text-[#637381] dark:text-[#94A3B8] font-tabular">
                {order.customerPhone || 'Khách lẻ'}
                {order.customerCccd ? ` · CCCD ${order.customerCccd}` : ''}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onPrintReceipt(order)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            In phiếu
          </button>
          {!readOnly && order.status !== 'cancelled' && (
            <OrderActionsMenu
              order={order}
              onEditOrder={onOpenRescheduleModal}
              onChangeSize={onOpenChangeSizeModal}
              onSettlePayment={onOpenSettleModal}
              onRefundOrder={onOpenRefundModal}
              onHandoverOrder={onHandoverOrder}
              onReturnOrder={onOpenReturnModal}
              onCancelOrder={onCancelOrder}
              onPrintReceipt={onPrintReceipt}
            />
          )}
        </div>
      </div>

      {!readOnly &&
        order.status !== 'cancelled' &&
        (onHandoverOrder ||
          onOpenRescheduleModal ||
          onOpenSettleModal ||
          onOpenReturnModal) &&
        (order.status !== 'returned' || order.remainingAmount > 0) && (
          <div className="flex flex-wrap gap-2">
            {order.status === 'deposited' && onHandoverOrder && (
              <button
                type="button"
                onClick={() => onHandoverOrder(order.id)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] font-medium haravan-dark-pill rounded-md cursor-pointer whitespace-nowrap"
              >
                <Package className="w-4 h-4" />
                Giao đồ
              </button>
            )}

            {order.status === 'deposited' && onOpenRescheduleModal && (
              <button
                type="button"
                onClick={() => onOpenRescheduleModal(order)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
              >
                <CalendarBlank className="w-4 h-4" />
                Sửa đơn
              </button>
            )}

            {order.remainingAmount > 0 && onOpenSettleModal && (
              <button
                type="button"
                onClick={() => onOpenSettleModal(order)}
                title={
                  isShiftLocked
                    ? 'Cần mở ca trước khi thu tiền.'
                    : undefined
                }
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-[13px] font-medium rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                  isShiftLocked
                    ? 'text-[#92400E] dark:text-amber-300 bg-[#FFF7E6]/70 dark:bg-amber-500/10 border border-dashed border-[#F59E0B] dark:border-amber-500/40'
                    : 'text-[#92400E] dark:text-amber-200 bg-[#FFF7E6] dark:bg-amber-500/15 border border-[#FFE1A8] dark:border-amber-500/30 hover:bg-[#FFEFCC] dark:hover:bg-amber-500/25'
                }`}
              >
                {isShiftLocked ? (
                  <LockKey className="w-3.5 h-3.5" />
                ) : (
                  <Wallet className="w-4 h-4" />
                )}
                Thu tiền ({formatVnd(order.remainingAmount)})
              </button>
            )}

            {order.status === 'renting' && onOpenReturnModal && (
              <button
                type="button"
                onClick={() => onOpenReturnModal(order)}
                title={
                  isShiftLocked
                    ? 'Cần mở ca trước khi trả đồ.'
                    : undefined
                }
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-[13px] font-medium rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                  isShiftLocked
                    ? 'text-[#0052CC] dark:text-[#60A5FA] bg-[#EEF4FF] dark:bg-[#0066FF]/15 border border-dashed border-[#0066FF]/60'
                    : 'btn-haravan-primary'
                }`}
              >
                {isShiftLocked ? (
                  <LockKey className="w-3.5 h-3.5" />
                ) : (
                  <ArrowCounterClockwise className="w-4 h-4" />
                )}
                Trả đồ
              </button>
            )}
          </div>
        )}

      {order.status === 'returned' && (
        <div className="flex items-center gap-2.5 text-[13px] font-normal text-[#007B55] dark:text-emerald-300 bg-[#E6F6F0] dark:bg-emerald-500/10 border border-[#B7E4D3] dark:border-emerald-500/25 rounded-lg px-4 py-3">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>
            Đã nhận lại đồ lúc{' '}
            {order.actualReturnedAt ? formatDateTimeVn(order.actualReturnedAt) : '—'}
            {(order.depositOffsetAmount || 0) > 0
              ? ` · Trừ từ tiền cọc ${formatVnd(order.depositOffsetAmount || 0)}`
              : ''}
            {(order.depositRefundedAmount || 0) > 0
              ? ` · Đã trả lại tiền cọc ${formatVnd(order.depositRefundedAmount || 0)}`
              : ''}
          </span>
        </div>
      )}

      {order.status === 'cancelled' && (
        <div className="rounded-lg px-4 py-3 border border-[#FFCAC4] dark:border-rose-500/30 bg-[#FFEBE9]/80 dark:bg-rose-500/10 text-[13px] text-[#B72136] dark:text-rose-200 space-y-1">
          <div className="font-medium flex items-center gap-2">
            <XCircle className="w-4 h-4 shrink-0" />
            <span>
              Đơn đã hủy
              {order.cancelledAt ? ` lúc ${formatDateTimeVn(order.cancelledAt)}` : ''}
            </span>
          </div>
          <div className="text-xs space-y-0.5 pl-6">
            {(order.cancelRefundAmount || 0) > 0 && (
              <div>
                Trả lại tiền thuê:{' '}
                <strong className="font-tabular">
                  {formatVnd(order.cancelRefundAmount || 0)}
                </strong>
              </div>
            )}
            {(order.depositRefundedAmount || 0) > 0 && (
              <div>
                Trả lại tiền cọc:{' '}
                <strong className="font-tabular">
                  {formatVnd(order.depositRefundedAmount || 0)}
                </strong>
              </div>
            )}
            {(order.cancelRetainedAmount || 0) + (order.depositForfeitedAmount || 0) > 0 && (
              <div>
                Tiệm giữ lại phí hủy:{' '}
                <strong className="font-tabular">
                  {formatVnd(
                    (order.cancelRetainedAmount || 0) +
                      (order.depositForfeitedAmount || 0)
                  )}
                </strong>
              </div>
            )}
            {order.cancelReason && <div>Lý do: {order.cancelReason}</div>}
          </div>
        </div>
      )}

      {order.isDeliveryLater && (
        <div
          className={`rounded-lg p-3.5 border text-[13px] space-y-1.5 ${
            order.status === 'deposited'
              ? 'bg-[#FFF7E6] border-[#FFE1A8] text-[#7A4F01] dark:bg-amber-500/12 dark:border-amber-500/30 dark:text-amber-200'
              : 'bg-[#EEF4FF] border-[#C5DCFF] text-[#212B36] dark:bg-[#0066FF]/15 dark:border-[#0066FF]/30 dark:text-[#E2E8F0]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-medium">
            <span className="inline-flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
              {order.status === 'deposited'
                ? 'Giao tận nơi · Chờ giao cho khách'
                : 'Thông tin giao tận nơi'}
            </span>
            {order.shippingFee > 0 && (
              <span className="font-tabular text-xs">
                Phí ship: {formatVnd(order.shippingFee)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] font-tabular">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 opacity-75" />
              Hẹn giao: {formatWeekdayDateVn(deliveryDate)}
              {order.deliveryTime ? ` lúc ${order.deliveryTime}` : ''}
            </span>
            {order.shippingAddress && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 opacity-75" />
                {order.shippingAddress}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-[13px] haravan-subtle rounded-lg p-3.5">
        <div>
          <div className="text-[#637381] dark:text-[#94A3B8]">Ngày lấy → Ngày trả</div>
          <div className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9] mt-1">
            {formatDateVn(order.pickupDate)} → {formatDateVn(order.returnDate)} (
            {order.rentalDays} ngày)
          </div>
        </div>
        <div>
          <div className="text-[#637381] dark:text-[#94A3B8]">Tiền cọc &amp; CCCD</div>
          <div className="font-medium text-[#212B36] dark:text-[#F1F5F9] mt-1">
            {getCollateralLabel(order.collateralType, order.cccdVerifiedNoDeposit)}
            {order.securityDeposit > 0 ? ` (${formatVnd(order.securityDeposit)})` : ''}
          </div>
        </div>
        {order.collateralNote && (
          <div className="sm:col-span-2 text-[#454F5B] dark:text-[#CBD5E1] pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
            Chi tiết: {order.collateralNote}
          </div>
        )}
        {order.orderNote && (
          <div className="sm:col-span-2 text-[#212B36] dark:text-[#E2E8F0] pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
            Ghi chú: {order.orderNote}
          </div>
        )}
      </div>

      <div>
        <h3 className="text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-2.5">
          Áo trong đơn ({order.items.length})
        </h3>
        <div className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748] haravan-subtle rounded-lg overflow-hidden">
          {order.items.map((item) => {
            const assignedCodes =
              (order.status === 'renting' || order.status === 'returned') &&
              Array.isArray(item.assignedUnitIds)
                ? item.assignedUnitIds
                    .map((uid) => unitCodeMap.get(uid))
                    .filter((code): code is string => Boolean(code))
                : [];
            return (
              <div key={item.lineId} className="p-3 flex items-center gap-3">
                <img
                  src={item.image}
                  alt={item.name}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-md object-cover border border-[#DFE3E8] dark:border-[#2D3748] shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-[#212B36] dark:text-[#F1F5F9] truncate">
                    {item.name}
                  </div>
                  <div className="text-[12.5px] text-[#637381] dark:text-[#94A3B8] mt-0.5 font-normal">
                    {item.sku} · Size {item.size} · SL {item.quantity}
                  </div>
                  {assignedCodes.length > 0 && (
                    <div className="text-[12px] font-tabular text-[#454F5B] dark:text-[#CBD5E1] mt-0.5">
                      Mã áo: {assignedCodes.join(', ')}
                    </div>
                  )}
                  {item.itemNote && (
                    <div className="text-[12.5px] text-[#0066FF] dark:text-[#60A5FA] mt-1">
                      {item.itemNote}
                    </div>
                  )}
                </div>
                <div className="font-tabular text-sm font-medium text-[#212B36] dark:text-[#F1F5F9]">
                  {formatVnd(getLineItemNetTotal(item, order.rentalDays))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="border-t border-[#DFE3E8] dark:border-[#2D3748] pt-4 space-y-4">
        <h3 className="text-[13.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
          Tiền của đơn
        </h3>

        <div className="haravan-subtle rounded-lg p-3.5 space-y-2 text-[13px]">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#637381] dark:text-[#94A3B8]">
            Tiền thuê
          </div>
          <div className="flex justify-between text-[#637381] dark:text-[#94A3B8]">
            <span>Tạm tính</span>
            <span className="font-tabular">{formatVnd(order.subtotal)}</span>
          </div>
          {order.discountTotal > 0 && (
            <div className="flex justify-between text-[#007B55] dark:text-emerald-400">
              <span>Giảm giá {order.promoCodeUsed ? `(${order.promoCodeUsed})` : ''}</span>
              <span className="font-tabular">-{formatVnd(order.discountTotal)}</span>
            </div>
          )}
          {order.shippingFee > 0 && (
            <div className="flex justify-between text-[#637381] dark:text-[#94A3B8]">
              <span>Phí ship</span>
              <span className="font-tabular">+{formatVnd(order.shippingFee)}</span>
            </div>
          )}
          {(order.rescheduleFee || 0) > 0 && (
            <div className="flex justify-between text-[#637381] dark:text-[#94A3B8]">
              <span>Phí dời lịch</span>
              <span className="font-tabular">+{formatVnd(order.rescheduleFee || 0)}</span>
            </div>
          )}
          {order.lateFee > 0 && (
            <div className="flex justify-between text-[#B72136] dark:text-rose-400">
              <span>Phí trễ hạn</span>
              <span className="font-tabular">+{formatVnd(order.lateFee)}</span>
            </div>
          )}
          {order.damageFee > 0 && (
            <div className="flex justify-between text-[#B72136] dark:text-rose-400">
              <span>Phí hư hỏng</span>
              <span className="font-tabular">+{formatVnd(order.damageFee)}</span>
            </div>
          )}
          {refundedAmount > 0 && (
            <div className="flex justify-between text-[#B72136] dark:text-rose-400">
              <span>Đã hoàn</span>
              <span className="font-tabular">-{formatVnd(refundedAmount)}</span>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
            <div>
              <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Tổng</div>
              <div className="font-tabular font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                {formatVnd(order.totalAmount)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Đã thu thực</div>
              <div className="font-tabular font-semibold text-[#007B55] dark:text-emerald-400">
                {formatVnd(netCollected)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Còn thiếu</div>
              <div
                className={`font-tabular font-semibold ${
                  order.remainingAmount > 0
                    ? 'text-[#92400E] dark:text-amber-300'
                    : 'text-[#212B36] dark:text-[#F1F5F9]'
                }`}
              >
                {formatVnd(order.remainingAmount)}
              </div>
            </div>
          </div>
        </div>

        {showDepositSection && (
          <div className="haravan-subtle rounded-lg p-3.5 space-y-2 text-[13px]">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#637381] dark:text-[#94A3B8]">
              Tiền cọc
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Đã nhận</div>
                <div className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                  {formatVnd(order.securityDeposit)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Đã trừ</div>
                <div className="font-tabular font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  {formatVnd(order.depositOffsetAmount || 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Đã trả</div>
                <div className="font-tabular font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  {formatVnd(order.depositRefundedAmount || 0)}
                </div>
              </div>
              {(order.depositForfeitedAmount || 0) > 0 && (
                <div>
                  <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Tiệm giữ lại</div>
                  <div className="font-tabular font-medium text-[#B72136] dark:text-rose-300">
                    {formatVnd(order.depositForfeitedAmount || 0)}
                  </div>
                </div>
              )}
              <div>
                <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Đang giữ</div>
                <div
                  className={`font-tabular font-semibold ${
                    heldDeposit > 0
                      ? 'text-[#0066FF] dark:text-[#60A5FA]'
                      : 'text-[#637381] dark:text-[#94A3B8]'
                  }`}
                >
                  {formatVnd(heldDeposit)}
                </div>
              </div>
            </div>
          </div>
        )}

        <div>
          <h4 className="text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-2">
            Giao dịch của đơn ({orderTransactions.length})
          </h4>
          {orderTransactions.length === 0 ? (
            <div className="text-[12.5px] text-[#919EAB] dark:text-[#64748B] haravan-subtle px-3 py-2.5 rounded-md">
              Chưa có giao dịch thu chi nào.
            </div>
          ) : (
            <div className="space-y-1.5">
              {orderTransactions.map((tx) => {
                const sign =
                  tx.direction === 'in' ? '+' : tx.direction === 'out' ? '−' : '';
                const toneClass =
                  tx.direction === 'in'
                    ? 'text-[#007B55] dark:text-emerald-400'
                    : tx.direction === 'out'
                    ? 'text-[#B72136] dark:text-rose-400'
                    : 'text-[#637381] dark:text-[#94A3B8]';
                return (
                  <div
                    key={tx.id}
                    className="flex items-start justify-between gap-3 text-[12.5px] haravan-subtle px-3 py-2 rounded-md"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#212B36] dark:text-[#E2E8F0]">
                        {getCashTransactionLabel(tx.type)} · {getPaymentMethodLabel(tx.method)}
                        {tx.direction === 'internal' ? ' (nội bộ)' : ''}
                      </div>
                      {tx.note && (
                        <div className="text-xs text-[#637381] dark:text-[#94A3B8] mt-0.5">
                          {tx.note}
                        </div>
                      )}
                      {tx.bankLabel && (
                        <div className="text-xs font-tabular text-[#0066FF] dark:text-[#60A5FA] mt-0.5">
                          {tx.bankLabel}
                        </div>
                      )}
                      <div className="text-[11.5px] font-tabular text-[#919EAB] dark:text-[#64748B] mt-0.5">
                        {formatDateTimeVn(tx.timestamp)}
                        {tx.staffName ? ` · ${tx.staffName}` : ''}
                      </div>
                    </div>
                    <span className={`font-tabular font-semibold shrink-0 ${toneClass}`}>
                      {sign}
                      {formatVnd(tx.amount)}
                      {tx.direction === 'internal' ? ' (nội bộ)' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-[#DFE3E8] dark:border-[#2D3748] pt-4">
        <h4 className="text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-2.5">
          Lịch sử đơn{sortedEvents.length > 0 ? ` (${sortedEvents.length})` : ''}
        </h4>
        {sortedEvents.length === 0 ? (
          <div className="text-[12.5px] text-[#919EAB] dark:text-[#64748B] haravan-subtle px-3 py-2.5 rounded-md">
            Chưa có nhật ký chi tiết cho đơn cũ này.
          </div>
        ) : (
          <div className="space-y-2">
            {sortedEvents.map((ev) => {
              const fallbackReason =
                typeof ev.data?.reason === 'string'
                  ? ev.data.reason
                  : typeof ev.data?.cancelReason === 'string'
                  ? ev.data.cancelReason
                  : '';
              const detailText = ev.note || (fallbackReason ? `Lý do: ${fallbackReason}` : '');
              return (
                <div
                  key={ev.id}
                  className="text-[12.5px] text-[#454F5B] dark:text-[#CBD5E1] haravan-subtle px-3 py-2.5 rounded-md space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#212B36] dark:text-[#E2E8F0]">
                      {getOrderEventLabel(ev.type)}
                    </span>
                    <span className="text-[11.5px] font-tabular text-[#919EAB] dark:text-[#64748B] shrink-0">
                      {formatDateTimeVn(ev.at)}
                    </span>
                  </div>
                  {ev.staffName && (
                    <div className="text-[12px] text-[#637381] dark:text-[#94A3B8]">
                      Người trực ca: {ev.staffName}
                    </div>
                  )}
                  {detailText && (
                    <div className="text-[12px] text-[#454F5B] dark:text-[#CBD5E1]">
                      {detailText}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
