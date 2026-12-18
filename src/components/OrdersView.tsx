import { useEffect, useMemo, useState } from 'react';
import { Clock, LockKey, LockKeyOpen, MagnifyingGlass, Minus, Plus, Warning, X } from '@phosphor-icons/react';
import type {
  CashShift,
  PaymentMethod,
  PosStoreData,
  RentalOrder,
} from '../types/pos';
import {
  calcRentalDays,
  compactSearchToken,
  formatDateVn,
  formatVnd,
  getCollateralLabel,
  getOrderStatusInfo,
  getPaymentStatusInfo,
  getPendingDeliveryStatus,
  getTodayIso,
  normalizeSearchText,
} from '../utils/format';
import {
  getAvailableStockForSize,
  getLineItemNetTotal,
} from '../utils/availability';
import { getOrderHeldSecurityDeposit } from '../utils/ledger';
import {
  getOrderCancelEligibility,
  validateCancelOrder,
  validateChangeOrderSize,
  validateCompleteOrderReturn,
  validateHandoverOrder,
  validateRefundOrder,
  validateRescheduleOrder,
  validateSettleOrderPayment,
  type ChangeOrderSizeRulePayload,
  type RefundOrderRulePayload,
  type RescheduleOrderRulePayload,
} from '../utils/orderRules';
import { OrderActionsMenu } from './OrderActionsMenu';
import { OrderDetailPanel } from './OrderDetailPanel';
import { ReceiptModal } from './ReceiptModal';
import { RentalDatePicker } from './RentalDatePicker';

type OrderFilter = 'all' | 'deposited' | 'renting' | 'overdue' | 'returned' | 'cancelled';
type TodayStripFilter = 'overdue' | 'delivery_today' | 'pickup_today' | null;

type ReturnSplit = {
  toLaundry: number;
  toAvailable: number;
  toMaintenance: number;
};

interface OrdersViewProps {
  store: PosStoreData;
  activeShift: CashShift | null;
  onOpenShiftClick: () => void;
  focusedOrderId?: string | null;
  onClearFocusedOrder?: () => void;
  pendingOrderAction?: {
    orderId: string;
    action: 'reschedule' | 'cancel' | 'return';
  } | null;
  onClearPendingOrderAction?: () => void;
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
  onRequestHandoverOrder: (orderId: string) => void;
  onRescheduleOrder: (orderId: string, payload: RescheduleOrderRulePayload) => void;
  onCompleteOrderReturn: (
    orderId: string,
    payload: {
      shiftId?: string;
      lateFee: number;
      damageFee: number;
      returnNote: string;
      itemReturnSplits: Record<string, ReturnSplit>;
      depositSettlementMode: 'offset_deposit' | 'separate_refund';
      collectedAmount: number;
      collectionMethod: PaymentMethod;
      collectionBankId?: string;
      collectionBankLabel?: string;
      refundDepositAmount: number;
      refundDepositMethod: PaymentMethod;
      refundDepositBankLabel?: string;
    }
  ) => void;
  onCancelOrderWithRefund: (
    orderId: string,
    payload: {
      shiftId: string;
      refundTotal: number;
      refundMethod: PaymentMethod;
      refundBankLabel?: string;
      cancelReason: string;
      releaseTo?: 'available' | 'laundry';
    }
  ) => void;
  onRefundOrder: (orderId: string, payload: RefundOrderRulePayload) => void;
  onChangeOrderSize: (orderId: string, payload: ChangeOrderSizeRulePayload) => void;
}

function getTagClass(tone: 'emerald' | 'amber' | 'blue' | 'red' | 'slate') {
  switch (tone) {
    case 'emerald':
      return 'bg-[#E6F6F0] text-[#007B55] border-[#B7E4D3] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
    case 'amber':
      return 'bg-[#FFF7E6] text-[#B76E00] border-[#FFE1A8] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';
    case 'blue':
      return 'bg-[#EEF4FF] text-[#0052CC] border-[#C5DCFF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA] dark:border-[#0066FF]/35';
    case 'red':
      return 'bg-[#FFEBE9] text-[#B72136] border-[#FFCAC4] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
    default:
      return 'bg-[#F4F6F8] text-[#454F5B] border-[#DFE3E8] dark:bg-white/10 dark:text-[#CBD5E1] dark:border-white/15';
  }
}

export function OrdersView({
  store,
  activeShift,
  onOpenShiftClick,
  focusedOrderId,
  onClearFocusedOrder,
  pendingOrderAction,
  onClearPendingOrderAction,
  onSettleOrderPayment,
  onRequestHandoverOrder,
  onRescheduleOrder,
  onCompleteOrderReturn,
  onCancelOrderWithRefund,
  onRefundOrder,
  onChangeOrderSize,
}: OrdersViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderFilter>('all');
  const [todayStripFilter, setTodayStripFilter] = useState<TodayStripFilter>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    focusedOrderId ?? store.orders[0]?.id ?? null
  );
  const [shiftWarning, setShiftWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!shiftWarning) return;
    const t = window.setTimeout(() => setShiftWarning(null), 3500);
    return () => window.clearTimeout(t);
  }, [shiftWarning]);

  useEffect(() => {
    if (focusedOrderId) {
      setSelectedOrderId(focusedOrderId);
      setStatusFilter('all');
      setTodayStripFilter(null);
      setSearchQuery('');
      onClearFocusedOrder?.();
    }
  }, [focusedOrderId, onClearFocusedOrder]);

  const defaultBank = useMemo(
    () =>
      store.settings.bankAccounts.find((b) => b.isDefault) ??
      store.settings.bankAccounts[0] ??
      null,
    [store.settings.bankAccounts]
  );

  const [settleTargetOrder, setSettleTargetOrder] = useState<RentalOrder | null>(null);
  const [settleAmountInput, setSettleAmountInput] = useState<string>('');
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('cash');
  const [settleBankId, setSettleBankId] = useState<string>('');

  const [returnTargetOrder, setReturnTargetOrder] = useState<RentalOrder | null>(null);
  const [lateFeeInput, setLateFeeInput] = useState<string>('');
  const [damageFeeInput, setDamageFeeInput] = useState<string>('');
  const lateFee = Math.max(0, Number(lateFeeInput) || 0);
  const damageFee = Math.max(0, Number(damageFeeInput) || 0);
  const [returnNote, setReturnNote] = useState('');
  const [itemReturnSplits, setItemReturnSplits] = useState<Record<string, ReturnSplit>>(
    {}
  );
  const [depositSettlementMode, setDepositSettlementMode] = useState<
    'offset_deposit' | 'separate_refund'
  >('offset_deposit');
  const [returnCollectOverrideInput, setReturnCollectOverrideInput] = useState<string | null>(
    null
  );
  const [returnCollectMethod, setReturnCollectMethod] = useState<PaymentMethod>('cash');
  const [returnCollectBankId, setReturnCollectBankId] = useState<string>('');
  const [returnRefundMethod, setReturnRefundMethod] = useState<PaymentMethod>('cash');
  const [returnRefundBankId, setReturnRefundBankId] = useState<string>('');

  const [cancelTargetOrder, setCancelTargetOrder] = useState<RentalOrder | null>(null);
  const [cancelRefundTotalInput, setCancelRefundTotalInput] = useState<string>('');
  const [cancelRefundMethod, setCancelRefundMethod] = useState<PaymentMethod>('cash');
  const [cancelRefundBankId, setCancelRefundBankId] = useState<string>('');
  const [cancelReason, setCancelReason] = useState<string>('');
  const [cancelReleaseTo, setCancelReleaseTo] = useState<'available' | 'laundry'>('available');
  const [modalActionError, setModalActionError] = useState<string | null>(null);

  const [refundTargetOrder, setRefundTargetOrder] = useState<RentalOrder | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState<string>('');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash');
  const [refundBankId, setRefundBankId] = useState<string>('');
  const [refundReasonPreset, setRefundReasonPreset] = useState<
    'Giảm giá cho khách' | 'Trả sớm' | 'Khác'
  >('Giảm giá cho khách');
  const [refundReasonNote, setRefundReasonNote] = useState<string>('');

  const [changeSizeTargetOrder, setChangeSizeTargetOrder] = useState<RentalOrder | null>(null);
  const [changeSizeLineId, setChangeSizeLineId] = useState<string>('');
  const [changeSizeNewSize, setChangeSizeNewSize] = useState<string>('');
  const [changeSizeReleaseTo, setChangeSizeReleaseTo] = useState<'available' | 'laundry'>('laundry');
  const [changeSizeReasonPreset, setChangeSizeReasonPreset] = useState<
    'Khách mặc chật / rộng' | 'Thử lại tại tiệm' | 'Khác'
  >('Khách mặc chật / rộng');
  const [changeSizeReasonNote, setChangeSizeReasonNote] = useState<string>('');

  const [rescheduleTargetOrder, setRescheduleTargetOrder] = useState<RentalOrder | null>(null);
  const [reschedulePickupDate, setReschedulePickupDate] = useState<string>('');
  const [rescheduleReturnDate, setRescheduleReturnDate] = useState<string>('');
  const [rescheduleDeliveryDate, setRescheduleDeliveryDate] = useState<string>('');
  const [rescheduleDeliveryTime, setRescheduleDeliveryTime] = useState<string>('09:00');
  const [rescheduleFeeInput, setRescheduleFeeInput] = useState<string>('0');
  const [rescheduleReasonPreset, setRescheduleReasonPreset] = useState<
    'Khách đổi lịch' | 'Đổi lịch sự kiện' | 'Khác'
  >('Khách đổi lịch');
  const [rescheduleReasonCustom, setRescheduleReasonCustom] = useState<string>('');

  const [receiptOrder, setReceiptOrder] = useState<RentalOrder | null>(null);

  const today = getTodayIso();

  const filteredOrders = useMemo(() => {
    const nq = normalizeSearchText(searchQuery);
    const cq = compactSearchToken(searchQuery);
    return store.orders.filter((o) => {
      if (todayStripFilter === 'overdue') {
        const isRentOverdue = o.status === 'renting' && o.returnDate < today;
        const isDeliveryOverdue =
          o.status === 'deposited' && getPendingDeliveryStatus(o).isOverdue;
        if (!isRentOverdue && !isDeliveryOverdue) return false;
      } else if (todayStripFilter === 'delivery_today') {
        if (
          !(
            o.status === 'deposited' &&
            o.isDeliveryLater &&
            (o.deliveryDate || o.pickupDate) === today
          )
        ) {
          return false;
        }
      } else if (todayStripFilter === 'pickup_today') {
        if (
          !(
            o.status === 'deposited' &&
            !o.isDeliveryLater &&
            o.pickupDate === today
          )
        ) {
          return false;
        }
      } else if (statusFilter === 'overdue') {
        if (!(o.status === 'renting' && o.returnDate < today)) return false;
      } else if (statusFilter !== 'all') {
        if (o.status !== statusFilter) return false;
      }
      if (!nq) return true;
      const hay = normalizeSearchText(
        `${o.orderNumber ?? ''} ${o.customerName ?? ''} ${o.customerPhone ?? ''} ${o.customerCccd ?? ''} ${o.orderNote ?? ''}`
      );
      if (hay.includes(nq)) return true;
      if (cq && compactSearchToken(o.orderNumber).includes(cq)) return true;
      return false;
    });
  }, [store.orders, statusFilter, todayStripFilter, searchQuery, today]);

  const selectedOrder = useMemo(
    () =>
      store.orders.find((o) => o.id === selectedOrderId) ??
      filteredOrders[0] ??
      null,
    [store.orders, selectedOrderId, filteredOrders]
  );

  function requireActiveShift(actionLabel: string): boolean {
    if (activeShift) return true;
    setShiftWarning(`Cần mở ca trước khi ${actionLabel}.`);
    onOpenShiftClick();
    return false;
  }

  function getBankInfoById(bankId?: string) {
    const bank =
      store.settings.bankAccounts.find((b) => b.id === bankId) ?? defaultBank;
    if (!bank) return { id: undefined, label: undefined };
    return {
      id: bank.id,
      label: `${bank.bankName} · ${bank.accountNumber} · ${bank.accountHolder}`,
    };
  }

  function handleHandoverOrder(orderId: string) {
    const check = validateHandoverOrder(store, orderId);
    if (!check.ok) {
      setShiftWarning(check.message || 'Không thể giao đồ cho đơn này.');
      return;
    }
    setShiftWarning(null);
    onRequestHandoverOrder(orderId);
  }

  function openSettleModal(order: RentalOrder) {
    setSelectedOrderId(order.id);
    if (!requireActiveShift('thu tiền còn lại')) return;
    setModalActionError(null);
    setSettleTargetOrder(order);
    setSettleAmountInput(order.remainingAmount > 0 ? String(order.remainingAmount) : '');
    setSettleMethod('cash');
    setSettleBankId(defaultBank?.id ?? '');
  }

  function handleConfirmSettle(e: React.FormEvent) {
    e.preventDefault();
    if (!settleTargetOrder) return;
    const rawAmt = Math.round(Number(settleAmountInput) || 0);
    const check = validateSettleOrderPayment(store, settleTargetOrder.id, {
      amount: rawAmt,
      method: settleMethod,
      shiftId: activeShift?.id,
    });
    if (!check.ok) {
      const msg = check.message || 'Không thể thu tiền cho đơn này.';
      setModalActionError(msg);
      setShiftWarning(msg);
      if (!activeShift) onOpenShiftClick();
      return;
    }
    const bank =
      settleMethod === 'transfer' ? getBankInfoById(settleBankId) : { id: undefined, label: undefined };

    setModalActionError(null);
    setShiftWarning(null);
    onSettleOrderPayment(settleTargetOrder.id, {
      amount: rawAmt,
      method: settleMethod,
      bankAccountId: bank.id,
      bankLabel: bank.label,
      shiftId: activeShift?.id,
      note: 'Thanh toán bổ sung tại quầy',
    });
    setSettleTargetOrder(null);
  }

  function openReturnModal(order: RentalOrder) {
    setSelectedOrderId(order.id);
    if (!requireActiveShift('trả đồ & thanh toán/hoàn cọc')) return;
    setModalActionError(null);
    let suggestedLate = 0;
    if (order.returnDate < today) {
      const end = new Date(`${order.returnDate}T00:00:00`);
      const now = new Date(`${today}T00:00:00`);
      const lateDays = Math.max(
        0,
        Math.round((now.getTime() - end.getTime()) / (1000 * 60 * 60 * 24))
      );
      const dailyRate = order.items.reduce(
        (sum, i) => sum + i.extraDayFee * i.quantity,
        0
      );
      suggestedLate = lateDays * dailyRate;
    }
    const defaultSplits: Record<string, ReturnSplit> = {};
    for (const item of order.items) {
      defaultSplits[item.lineId] = {
        toLaundry: item.quantity,
        toAvailable: 0,
        toMaintenance: 0,
      };
    }
    const heldDeposit = getOrderHeldSecurityDeposit(order);
    setItemReturnSplits(defaultSplits);
    setLateFeeInput(suggestedLate > 0 ? String(suggestedLate) : '');
    setDamageFeeInput('');
    setReturnNote('');
    setDepositSettlementMode(heldDeposit > 0 ? 'offset_deposit' : 'separate_refund');
    setReturnCollectOverrideInput(null);
    setReturnCollectMethod('cash');
    setReturnCollectBankId(defaultBank?.id ?? '');
    setReturnRefundMethod(order.depositMethod || 'cash');
    setReturnRefundBankId(order.depositBankId || defaultBank?.id || '');
    setReturnTargetOrder(order);
  }

  function setLaundryCount(lineId: string, totalQty: number, nextLaundry: number) {
    setItemReturnSplits((prev) => {
      const current = prev[lineId] ?? {
        toLaundry: totalQty,
        toAvailable: 0,
        toMaintenance: 0,
      };
      const clampedLaundry = Math.max(0, Math.min(totalQty, Math.floor(nextLaundry) || 0));
      const remaining = totalQty - clampedLaundry;
      const nextMaintenance = Math.min(current.toMaintenance, remaining);
      const nextAvailable = remaining - nextMaintenance;
      return {
        ...prev,
        [lineId]: {
          toLaundry: clampedLaundry,
          toAvailable: nextAvailable,
          toMaintenance: nextMaintenance,
        },
      };
    });
  }

  function setMaintenanceCount(lineId: string, totalQty: number, nextMaint: number) {
    setItemReturnSplits((prev) => {
      const current = prev[lineId] ?? {
        toLaundry: totalQty,
        toAvailable: 0,
        toMaintenance: 0,
      };
      const nonLaundry = totalQty - current.toLaundry;
      const clampedMaint = Math.max(0, Math.min(nonLaundry, Math.floor(nextMaint) || 0));
      const nextAvailable = nonLaundry - clampedMaint;
      return {
        ...prev,
        [lineId]: {
          toLaundry: current.toLaundry,
          toAvailable: nextAvailable,
          toMaintenance: clampedMaint,
        },
      };
    });
  }

  const returnCalculation = useMemo(() => {
    if (!returnTargetOrder) {
      return {
        heldDeposit: 0,
        totalGrossDue: 0,
        offsetAmount: 0,
        remainingAfterOffset: 0,
        effectiveCollected: 0,
        remainingUnpaidAfterReturn: 0,
        refundableDeposit: 0,
      };
    }
    const heldDeposit = getOrderHeldSecurityDeposit(returnTargetOrder);
    const totalGrossDue = returnTargetOrder.remainingAmount + lateFee + damageFee;
    const offsetAmount =
      heldDeposit > 0 && depositSettlementMode === 'offset_deposit'
        ? Math.min(heldDeposit, totalGrossDue)
        : 0;
    const remainingAfterOffset = Math.max(0, totalGrossDue - offsetAmount);
    const parsedOverride =
      returnCollectOverrideInput !== null
        ? Math.max(0, Number(returnCollectOverrideInput) || 0)
        : remainingAfterOffset;
    const effectiveCollected = Math.min(remainingAfterOffset, parsedOverride);
    const remainingUnpaidAfterReturn = Math.max(0, remainingAfterOffset - effectiveCollected);
    const refundableDeposit = Math.max(0, heldDeposit - offsetAmount);

    return {
      heldDeposit,
      totalGrossDue,
      offsetAmount,
      remainingAfterOffset,
      effectiveCollected,
      remainingUnpaidAfterReturn,
      refundableDeposit,
    };
  }, [
    returnTargetOrder,
    lateFee,
    damageFee,
    depositSettlementMode,
    returnCollectOverrideInput,
  ]);

  function handleConfirmReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returnTargetOrder) return;
    const collectBank =
      returnCollectMethod === 'transfer'
        ? getBankInfoById(returnCollectBankId)
        : { id: undefined, label: undefined };
    const refundBank =
      returnRefundMethod === 'transfer'
        ? getBankInfoById(returnRefundBankId)
        : { id: undefined, label: undefined };

    const payload = {
      shiftId: activeShift?.id,
      lateFee,
      damageFee,
      returnNote,
      itemReturnSplits,
      depositSettlementMode,
      collectedAmount: returnCalculation.effectiveCollected,
      collectionMethod: returnCollectMethod,
      collectionBankId: collectBank.id,
      collectionBankLabel: collectBank.label,
      refundDepositAmount: returnCalculation.refundableDeposit,
      refundDepositMethod: returnRefundMethod,
      refundDepositBankLabel: refundBank.label,
    };

    const check = validateCompleteOrderReturn(store, returnTargetOrder.id, payload);
    if (!check.ok) {
      const msg = check.message || 'Không thể trả đồ cho đơn này.';
      setModalActionError(msg);
      setShiftWarning(msg);
      if (!activeShift) onOpenShiftClick();
      return;
    }

    setModalActionError(null);
    setShiftWarning(null);
    onCompleteOrderReturn(returnTargetOrder.id, payload);
    setReturnTargetOrder(null);
  }

  function handleCancelOrder(order: RentalOrder) {
    setSelectedOrderId(order.id);
    const eligibility = getOrderCancelEligibility(order);
    if (!eligibility.allowed) {
      setShiftWarning(
        eligibility.tooltip || 'Không thể hủy đơn ở trạng thái hiện tại.'
      );
      return;
    }
    if (!requireActiveShift('hủy đơn')) return;
    const heldDeposit = getOrderHeldSecurityDeposit(order);
    const totalPaidAndHeld = order.paidAmount + heldDeposit;
    setModalActionError(null);
    setShiftWarning(null);
    setCancelTargetOrder(order);
    setCancelRefundTotalInput(totalPaidAndHeld > 0 ? String(totalPaidAndHeld) : '0');
    setCancelRefundMethod(order.depositMethod || 'cash');
    setCancelRefundBankId(order.depositBankId || defaultBank?.id || '');
    setCancelReason('');
    setCancelReleaseTo('available');
  }

  function handleConfirmCancelOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelTargetOrder) return;
    const heldDeposit = getOrderHeldSecurityDeposit(cancelTargetOrder);
    const maxRefund = cancelTargetOrder.paidAmount + heldDeposit;
    const refundTotal = Math.min(
      maxRefund,
      Math.max(0, Math.round(Number(cancelRefundTotalInput) || 0))
    );
    const releaseTo =
      cancelTargetOrder.status === 'renting' ? cancelReleaseTo : undefined;
    const check = validateCancelOrder(store, cancelTargetOrder.id, {
      shiftId: activeShift?.id,
      refundTotal,
      cancelReason,
      releaseTo,
    });
    if (!check.ok || !activeShift) {
      const msg =
        check.message ||
        (refundTotal > 0
          ? 'Cần mở ca trước khi trả tiền cho khách.'
          : 'Cần mở ca trước khi hủy đơn.');
      setModalActionError(msg);
      return;
    }
    const bank =
      cancelRefundMethod === 'transfer'
        ? getBankInfoById(cancelRefundBankId)
        : { label: undefined };

    setModalActionError(null);
    setShiftWarning(null);
    onCancelOrderWithRefund(cancelTargetOrder.id, {
      shiftId: activeShift.id,
      refundTotal,
      refundMethod: cancelRefundMethod,
      refundBankLabel: bank.label,
      cancelReason: cancelReason.trim(),
      releaseTo,
    });
    setCancelTargetOrder(null);
  }

  function openRefundModal(order: RentalOrder) {
    setSelectedOrderId(order.id);
    if (!requireActiveShift('hoàn tiền cho khách')) return;
    const maxRefundable = Math.max(
      0,
      (order.paidAmount || 0) - (order.refundedAmount || 0)
    );
    if (maxRefundable <= 0) {
      setShiftWarning('Đơn này chưa thu tiền hoặc đã hoàn hết số đã thu.');
      return;
    }
    setModalActionError(null);
    setShiftWarning(null);
    setRefundTargetOrder(order);
    setRefundAmountInput('');
    setRefundMethod('cash');
    setRefundBankId(defaultBank?.id ?? '');
    setRefundReasonPreset('Giảm giá cho khách');
    setRefundReasonNote('');
  }

  function handleConfirmRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTargetOrder) return;
    const amount = Math.round(Number(refundAmountInput) || 0);
    const trimmedNote = refundReasonNote.trim();
    const reason =
      refundReasonPreset === 'Khác'
        ? trimmedNote
        : trimmedNote
        ? `${refundReasonPreset} — ${trimmedNote}`
        : refundReasonPreset;
    const bank =
      refundMethod === 'transfer'
        ? getBankInfoById(refundBankId)
        : { label: undefined };

    const payload: RefundOrderRulePayload = {
      amount,
      method: refundMethod,
      bankLabel: bank.label,
      reason,
      shiftId: activeShift?.id,
    };

    const check = validateRefundOrder(store, refundTargetOrder.id, payload);
    if (!check.ok) {
      const msg = check.message || 'Không thể hoàn tiền cho đơn này.';
      setModalActionError(msg);
      if (!activeShift) onOpenShiftClick();
      return;
    }

    setModalActionError(null);
    setShiftWarning(null);
    onRefundOrder(refundTargetOrder.id, payload);
    setRefundTargetOrder(null);
  }

  function openChangeSizeModal(order: RentalOrder) {
    setSelectedOrderId(order.id);
    if (order.status !== 'deposited' && order.status !== 'renting') {
      setShiftWarning('Chỉ có thể đổi size khi đơn đang chờ lấy / giao hoặc đang thuê.');
      return;
    }
    if (!requireActiveShift('đổi size áo')) return;
    const firstItem = order.items[0];
    if (!firstItem) {
      setShiftWarning('Đơn hàng không có áo để đổi size.');
      return;
    }
    const product = store.products.find((p) => p.id === firstItem.productId);
    const candidateSize =
      product?.sizes.find((s) => s.size !== firstItem.size)?.size ?? '';
    setModalActionError(null);
    setShiftWarning(null);
    setChangeSizeTargetOrder(order);
    setChangeSizeLineId(firstItem.lineId);
    setChangeSizeNewSize(candidateSize);
    setChangeSizeReleaseTo('laundry');
    setChangeSizeReasonPreset('Khách mặc chật / rộng');
    setChangeSizeReasonNote('');
  }

  function handleConfirmChangeSize(e: React.FormEvent) {
    e.preventDefault();
    if (!changeSizeTargetOrder) return;
    const trimmedNote = changeSizeReasonNote.trim();
    const reason =
      changeSizeReasonPreset === 'Khác'
        ? trimmedNote
        : trimmedNote
        ? `${changeSizeReasonPreset} — ${trimmedNote}`
        : changeSizeReasonPreset;

    const payload: ChangeOrderSizeRulePayload = {
      lineId: changeSizeLineId,
      newSize: changeSizeNewSize,
      reason,
      releaseTo:
        changeSizeTargetOrder.status === 'renting' ? changeSizeReleaseTo : undefined,
      shiftId: activeShift?.id,
    };

    const check = validateChangeOrderSize(store, changeSizeTargetOrder.id, payload);
    if (!check.ok) {
      const msg = check.message || 'Không thể đổi size cho đơn này.';
      setModalActionError(msg);
      if (!activeShift) onOpenShiftClick();
      return;
    }

    setModalActionError(null);
    setShiftWarning(null);
    onChangeOrderSize(changeSizeTargetOrder.id, payload);
    setChangeSizeTargetOrder(null);
  }

  function openRescheduleModal(order: RentalOrder) {
    setSelectedOrderId(order.id);
    if (order.status !== 'deposited') {
      setShiftWarning('Chỉ có thể sửa lịch khi đơn đang ở trạng thái chờ lấy / giao.');
      return;
    }
    setModalActionError(null);
    setShiftWarning(null);
    setRescheduleTargetOrder(order);
    setReschedulePickupDate(order.pickupDate);
    setRescheduleReturnDate(order.returnDate);
    setRescheduleDeliveryDate(order.deliveryDate || order.pickupDate);
    setRescheduleDeliveryTime(order.deliveryTime || '09:00');
    setRescheduleFeeInput('0');
    setRescheduleReasonPreset('Khách đổi lịch');
    setRescheduleReasonCustom('');
  }

  const reschedulePreview = useMemo(() => {
    if (!rescheduleTargetOrder) {
      return {
        rentalDays: 0,
        newSubtotal: 0,
        newDiscountTotal: 0,
        feeAdded: 0,
        giaMoi: 0,
        nextTotal: 0,
        priceDiff: 0,
        lowerThanPaid: false,
      };
    }
    const rentalDays = calcRentalDays(reschedulePickupDate, rescheduleReturnDate);
    const newSubtotal = rescheduleTargetOrder.items.reduce(
      (sum, item) => sum + getLineItemNetTotal(item, rentalDays),
      0
    );
    const newDiscountTotal = Math.min(
      Math.max(0, rescheduleTargetOrder.discountTotal || 0),
      newSubtotal
    );
    const feeAdded = Math.max(0, Math.round(Number(rescheduleFeeInput) || 0));
    const totalRescheduleFee =
      Math.max(0, rescheduleTargetOrder.rescheduleFee || 0) + feeAdded;
    const giaMoi = Math.max(
      0,
      newSubtotal -
        newDiscountTotal +
        (rescheduleTargetOrder.shippingFee || 0) +
        totalRescheduleFee
    );
    const nextTotal = Math.max(giaMoi, rescheduleTargetOrder.paidAmount);
    const priceDiff = nextTotal - rescheduleTargetOrder.totalAmount;
    return {
      rentalDays,
      newSubtotal,
      newDiscountTotal,
      feeAdded,
      giaMoi,
      nextTotal,
      priceDiff,
      lowerThanPaid: giaMoi < rescheduleTargetOrder.paidAmount,
    };
  }, [
    rescheduleTargetOrder,
    reschedulePickupDate,
    rescheduleReturnDate,
    rescheduleFeeInput,
  ]);

  function handleConfirmReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!rescheduleTargetOrder) return;
    const reason =
      rescheduleReasonPreset === 'Khác'
        ? rescheduleReasonCustom.trim() || 'Khác'
        : rescheduleReasonPreset;
    const payload: RescheduleOrderRulePayload = {
      pickupDate: reschedulePickupDate,
      returnDate: rescheduleReturnDate,
      deliveryDate: rescheduleTargetOrder.isDeliveryLater
        ? rescheduleDeliveryDate
        : undefined,
      deliveryTime: rescheduleTargetOrder.isDeliveryLater
        ? rescheduleDeliveryTime
        : undefined,
      rescheduleFee: Math.max(0, Math.round(Number(rescheduleFeeInput) || 0)),
      reason,
      shiftId: activeShift?.id,
    };

    const check = validateRescheduleOrder(store, rescheduleTargetOrder.id, payload);
    if (!check.ok) {
      const msg = check.message || 'Không thể dời lịch cho đơn này.';
      setModalActionError(msg);
      setShiftWarning(msg);
      return;
    }

    setModalActionError(null);
    setShiftWarning(null);
    onRescheduleOrder(rescheduleTargetOrder.id, payload);
    setRescheduleTargetOrder(null);
  }

  useEffect(() => {
    if (!pendingOrderAction) return;
    const target = store.orders.find((o) => o.id === pendingOrderAction.orderId);
    if (target) {
      setSelectedOrderId(target.id);
      setStatusFilter('all');
      setTodayStripFilter(null);
      setSearchQuery('');
      if (pendingOrderAction.action === 'reschedule') {
        openRescheduleModal(target);
      } else if (pendingOrderAction.action === 'cancel') {
        handleCancelOrder(target);
      } else if (pendingOrderAction.action === 'return') {
        openReturnModal(target);
      }
    }
    onClearPendingOrderAction?.();
  }, [pendingOrderAction]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    let deposited = 0;
    let renting = 0;
    let overdue = 0;
    let returned = 0;
    let cancelled = 0;
    let todayOverdue = 0;
    let deliveryToday = 0;
    let pickupToday = 0;
    for (const o of store.orders) {
      if (o.status === 'deposited') {
        deposited++;
        const pending = getPendingDeliveryStatus(o);
        if (pending.isOverdue) todayOverdue++;
        if (o.isDeliveryLater && (o.deliveryDate || o.pickupDate) === today) {
          deliveryToday++;
        } else if (!o.isDeliveryLater && o.pickupDate === today) {
          pickupToday++;
        }
      }
      if (o.status === 'renting') {
        renting++;
        if (o.returnDate < today) {
          overdue++;
          todayOverdue++;
        }
      }
      if (o.status === 'returned') returned++;
      if (o.status === 'cancelled') cancelled++;
    }
    return {
      deposited,
      renting,
      overdue,
      returned,
      cancelled,
      all: store.orders.length,
      todayOverdue,
      deliveryToday,
      pickupToday,
    };
  }, [store.orders, today]);

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] placeholder:text-[#919EAB] dark:placeholder:text-[#64748B] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="flex flex-col h-screen overflow-hidden p-4 gap-3.5">
      <header className="haravan-card rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#212B36] dark:text-[#F1F5F9]">
            Đơn hàng
          </h1>
        </div>

        <div className="relative w-80 max-w-full">
          <MagnifyingGlass className="w-4 h-4 text-[#919EAB] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm mã đơn, tên khách, SĐT..."
            className={`w-full min-h-[38px] pl-9 pr-8 py-1.5 text-sm rounded-md ${inputBase}`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Xóa tìm kiếm đơn"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#919EAB] hover:text-[#212B36] dark:hover:text-white rounded cursor-pointer"
            >
              <X weight="bold" className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {!activeShift && (
        <div className="rounded-lg border border-[#FFE1A8] dark:border-amber-500/35 bg-[#FFF7E6] dark:bg-amber-500/12 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 text-[13px] text-[#7A4F01] dark:text-amber-200">
            <LockKey className="w-4 h-4 text-[#B76E00] dark:text-amber-300 shrink-0" />
            <span>
              Chưa mở ca — Các thao tác{' '}
              <span className="font-medium">
                thu tiền, hoàn tiền, trả đồ, đổi size, hủy đơn
              </span>{' '}
              đều đang khóa.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenShiftClick}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
          >
            <LockKeyOpen className="w-3.5 h-3.5" />
            Mở ca ngay
          </button>
        </div>
      )}

      {shiftWarning && (
        <div className="rounded-lg border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-4 py-2 text-[13px] font-medium text-[#B72136] dark:text-rose-200 flex items-center justify-between gap-2 shrink-0">
          <span>{shiftWarning}</span>
          <button
            type="button"
            onClick={() => setShiftWarning(null)}
            className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X weight="bold" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Today Filter Strip */}
      <div className="haravan-card rounded-lg px-4 py-2 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="font-semibold text-[#212B36] dark:text-[#F1F5F9]">
            Hôm nay:
          </span>
          <button
            type="button"
            onClick={() =>
              setTodayStripFilter((prev) => (prev === 'overdue' ? null : 'overdue'))
            }
            className={`px-2.5 py-1 rounded-md border text-[12.5px] font-tabular cursor-pointer transition-colors ${
              todayStripFilter === 'overdue'
                ? 'bg-[#FFEBE9] border-[#FFCAC4] text-[#B72136] font-semibold dark:bg-rose-500/20 dark:border-rose-500/40 dark:text-rose-300'
                : 'border-[#DFE3E8] dark:border-[#2D3748] text-[#B72136] dark:text-rose-300 hover:bg-[#FFEBE9]/60 dark:hover:bg-rose-500/10'
            }`}
          >
            {counts.todayOverdue} quá hạn
          </button>
          <span className="text-[#919EAB]">·</span>
          <button
            type="button"
            onClick={() =>
              setTodayStripFilter((prev) =>
                prev === 'delivery_today' ? null : 'delivery_today'
              )
            }
            className={`px-2.5 py-1 rounded-md border text-[12.5px] font-tabular cursor-pointer transition-colors ${
              todayStripFilter === 'delivery_today'
                ? 'bg-[#FFF7E6] border-[#FFE1A8] text-[#92400E] font-semibold dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-200'
                : 'border-[#DFE3E8] dark:border-[#2D3748] text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06]'
            }`}
          >
            {counts.deliveryToday} giao
          </button>
          <span className="text-[#919EAB]">·</span>
          <button
            type="button"
            onClick={() =>
              setTodayStripFilter((prev) =>
                prev === 'pickup_today' ? null : 'pickup_today'
              )
            }
            className={`px-2.5 py-1 rounded-md border text-[12.5px] font-tabular cursor-pointer transition-colors ${
              todayStripFilter === 'pickup_today'
                ? 'bg-[#EEF4FF] border-[#C5DCFF] text-[#0052CC] font-semibold dark:bg-[#0066FF]/20 dark:border-[#0066FF]/40 dark:text-[#60A5FA]'
                : 'border-[#DFE3E8] dark:border-[#2D3748] text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06]'
            }`}
          >
            {counts.pickupToday} đến lấy
          </button>
        </div>

        {todayStripFilter && (
          <button
            type="button"
            onClick={() => setTodayStripFilter(null)}
            className="text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
          >
            Xem tất cả
          </button>
        )}
      </div>

      <div className="haravan-card rounded-lg px-4 flex items-center gap-5 overflow-x-auto shrink-0">
        {(
          [
            { id: 'all', label: `Tất cả (${counts.all})` },
            { id: 'deposited', label: `Chờ lấy / giao (${counts.deposited})` },
            { id: 'renting', label: `Đang thuê (${counts.renting})` },
            { id: 'overdue', label: `Quá hạn trả (${counts.overdue})` },
            { id: 'returned', label: `Đã trả (${counts.returned})` },
            { id: 'cancelled', label: `Đã hủy (${counts.cancelled})` },
          ] as { id: OrderFilter; label: string }[]
        ).map((tab) => {
          const active = !todayStripFilter && statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setTodayStripFilter(null);
                setStatusFilter(tab.id);
              }}
              className={`py-2.5 text-[13px] border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-[#0066FF] text-[#0066FF] dark:text-[#60A5FA] font-medium'
                  : 'border-transparent text-[#637381] dark:text-[#94A3B8] font-normal hover:text-[#212B36] dark:hover:text-[#F1F5F9]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 grid grid-cols-12 gap-3.5 min-h-0 overflow-hidden">
        <div className="col-span-12 lg:col-span-7 haravan-card rounded-lg overflow-y-auto">
          {filteredOrders.length === 0 ? (
            <div className="p-16 text-center text-[#637381] dark:text-[#94A3B8] text-sm">
              Không có đơn thuê nào khớp với bộ lọc hiện tại.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[#F9FAFB] dark:bg-[#1E293B] border-b border-[#DFE3E8] dark:border-[#2D3748] text-xs font-medium text-[#637381] dark:text-[#94A3B8]">
                <tr>
                  <th className="py-3 px-4 font-medium">Mã đơn</th>
                  <th className="py-3 px-3.5 font-medium">Khách hàng</th>
                  <th className="py-3 px-3.5 font-medium">Lịch thuê</th>
                  <th className="py-3 px-3.5 font-medium">Ngày giao dự kiến</th>
                  <th className="py-3 px-3.5 text-right font-medium">Tổng / Còn thiếu</th>
                  <th className="py-3 px-4 font-medium">Trạng thái</th>
                  <th className="py-3 px-3 text-right font-medium w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748] text-sm">
                {filteredOrders.map((o) => {
                  const statusInfo = getOrderStatusInfo(o);
                  const paymentInfo = getPaymentStatusInfo(o);
                  const pendingDelivery = getPendingDeliveryStatus(o);
                  const isSelected = selectedOrder?.id === o.id;

                  return (
                    <tr
                      key={o.id}
                      onClick={() => setSelectedOrderId(o.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/15'
                          : 'hover:bg-[#F9FAFB] dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="py-3.5 px-4 font-tabular text-[13px] font-medium text-[#0066FF] dark:text-[#60A5FA] whitespace-nowrap">
                        {o.orderNumber}
                      </td>
                      <td className="py-3.5 px-3.5">
                        <div className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                          {o.customerName}
                        </div>
                        <div className="text-[12.5px] font-tabular font-normal text-[#637381] dark:text-[#94A3B8] mt-0.5">
                          {o.customerPhone || 'Khách lẻ'}
                        </div>
                      </td>
                      <td className="py-3.5 px-3.5 text-[13px] font-tabular font-normal text-[#454F5B] dark:text-[#CBD5E1] whitespace-nowrap">
                        {formatDateVn(o.pickupDate)} → {formatDateVn(o.returnDate)}
                      </td>
                      <td className="py-3.5 px-3.5 text-[13px] font-tabular whitespace-nowrap">
                        {o.status === 'deposited' ? (
                          <div>
                            <div
                              className={`font-medium ${
                                pendingDelivery.isOverdue
                                  ? 'text-[#B72136] dark:text-rose-400'
                                  : pendingDelivery.isToday
                                  ? 'text-[#B76E00] dark:text-amber-300'
                                  : 'text-[#212B36] dark:text-[#F1F5F9]'
                              }`}
                            >
                              {formatDateVn(pendingDelivery.expectedDate)}
                              {pendingDelivery.expectedTime
                                ? ` · ${pendingDelivery.expectedTime}`
                                : ''}
                            </div>
                            <div
                              className={`inline-flex items-center gap-1 text-[11.5px] mt-0.5 ${
                                pendingDelivery.isOverdue
                                  ? 'text-[#B72136] dark:text-rose-400 font-medium'
                                  : pendingDelivery.isToday
                                  ? 'text-[#B76E00] dark:text-amber-400 font-medium'
                                  : 'text-[#637381] dark:text-[#94A3B8]'
                              }`}
                            >
                              {pendingDelivery.isOverdue ? (
                                <>
                                  <Warning className="w-3 h-3 shrink-0" />
                                  Quá hạn giao
                                </>
                              ) : pendingDelivery.isToday ? (
                                <>
                                  <Clock className="w-3 h-3 shrink-0" />
                                  Đến hạn hôm nay
                                </>
                              ) : o.isDeliveryLater ? (
                                'Giao tận nơi'
                              ) : (
                                'Khách đến lấy'
                              )}
                            </div>
                          </div>
                        ) : o.isDeliveryLater && o.deliveryDate ? (
                          <div className="text-[#637381] dark:text-[#94A3B8]">
                            <div>
                              {formatDateVn(o.deliveryDate)}
                              {o.deliveryTime ? ` · ${o.deliveryTime}` : ''}
                            </div>
                            <div className="text-[11px] opacity-80">
                              {o.status === 'cancelled' ? 'Đã hủy' : 'Đã giao'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#919EAB] dark:text-[#64748B]">
                            Giao tại quầy
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3.5 text-right font-tabular whitespace-nowrap">
                        <div className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                          {formatVnd(o.totalAmount)}
                        </div>
                        {o.remainingAmount > 0 && o.status !== 'cancelled' && (
                          <div className="text-xs font-normal text-[#B76E00] dark:text-amber-400 mt-0.5">
                            Thiếu {formatVnd(o.remainingAmount)}
                          </div>
                        )}
                        {(o.refundedAmount || 0) > 0 && o.status !== 'cancelled' && (
                          <div className="text-xs font-normal text-[#B72136] dark:text-rose-400 mt-0.5">
                            Đã hoàn {formatVnd(o.refundedAmount || 0)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[11.5px] font-medium rounded border ${getTagClass(
                              statusInfo.tone
                            )}`}
                          >
                            {statusInfo.label}
                          </span>
                          {o.status !== 'cancelled' && (
                            <>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${getTagClass(
                                  paymentInfo.tone
                                )}`}
                              >
                                {paymentInfo.label}
                              </span>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 text-[11.5px] font-medium rounded border ${getTagClass(
                                  o.collateralType === 'cash_deposit' && !o.cccdVerifiedNoDeposit
                                    ? 'emerald'
                                    : 'blue'
                                )}`}
                              >
                                {getCollateralLabel(o.collateralType, o.cccdVerifiedNoDeposit)}
                              </span>
                            </>
                          )}
                        </div>
                      </td>
                      <td
                        className="py-3.5 px-3 text-right whitespace-nowrap align-top"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <OrderActionsMenu
                          compact
                          order={o}
                          onEditOrder={openRescheduleModal}
                          onChangeSize={openChangeSizeModal}
                          onSettlePayment={openSettleModal}
                          onRefundOrder={openRefundModal}
                          onHandoverOrder={handleHandoverOrder}
                          onReturnOrder={openReturnModal}
                          onCancelOrder={handleCancelOrder}
                          onPrintReceipt={setReceiptOrder}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="col-span-12 lg:col-span-5 overflow-y-auto pr-0.5">
          {!selectedOrder ? (
            <div className="h-full haravan-card rounded-lg flex items-center justify-center text-sm text-[#637381] dark:text-[#94A3B8]">
              Chọn một đơn thuê bên trái để xem chi tiết.
            </div>
          ) : (
            <div className="haravan-card rounded-lg p-5">
              <OrderDetailPanel
                order={selectedOrder}
                cashTransactions={store.cashTransactions}
                units={store.units}
                isShiftLocked={!activeShift}
                onPrintReceipt={setReceiptOrder}
                onHandoverOrder={handleHandoverOrder}
                onOpenRescheduleModal={openRescheduleModal}
                onOpenSettleModal={openSettleModal}
                onOpenRefundModal={openRefundModal}
                onOpenChangeSizeModal={openChangeSizeModal}
                onOpenReturnModal={openReturnModal}
                onCancelOrder={handleCancelOrder}
              />
            </div>
          )}
        </div>
      </div>

      {/* Modal: Thu tiền còn lại */}
      {settleTargetOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4">
          <form
            onSubmit={handleConfirmSettle}
            className="w-full max-w-sm haravan-card rounded-lg shadow-xl p-5 space-y-4"
          >
            <h3 className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
              Thu tiền còn lại
            </h3>
            <div className="text-sm text-[#454F5B] dark:text-[#CBD5E1]">
              Đơn{' '}
              <span className="font-tabular font-semibold text-[#212B36] dark:text-white">
                {settleTargetOrder.orderNumber}
              </span>{' '}
              · Còn thiếu:{' '}
              <span className="font-tabular font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                {formatVnd(settleTargetOrder.remainingAmount)}
              </span>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Số tiền thu thêm (₫)
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={settleAmountInput}
                onChange={(e) => {
                  const cleaned = e.target.value
                    .replace(/\D/g, '')
                    .replace(/^0+(?=\d)/, '');
                  const num = cleaned ? Number(cleaned) : 0;
                  const capped =
                    num > settleTargetOrder.remainingAmount
                      ? settleTargetOrder.remainingAmount
                      : num;
                  setSettleAmountInput(cleaned ? String(capped) : '');
                }}
                placeholder="0"
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Hình thức thanh toán
              </label>
              <select
                value={settleMethod}
                onChange={(e) => setSettleMethod(e.target.value as PaymentMethod)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
              >
                <option value="cash">Tiền mặt</option>
                <option value="transfer">Chuyển khoản</option>
                <option value="card">Quẹt thẻ</option>
                <option value="ewallet">Ví điện tử</option>
              </select>
            </div>

            {settleMethod === 'transfer' && (
              <div>
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                  Tài khoản ngân hàng nhận tiền
                </label>
                {store.settings.bankAccounts.length === 0 ? (
                  <p className="text-xs text-[#B76E00] dark:text-amber-300">
                    Chưa cài đặt ngân hàng tại mục Cài đặt.
                  </p>
                ) : (
                  <select
                    value={settleBankId || defaultBank?.id || ''}
                    onChange={(e) => setSettleBankId(e.target.value)}
                    className={`w-full min-h-[38px] px-3 py-1.5 text-xs font-tabular rounded-md ${inputBase}`}
                  >
                    {store.settings.bankAccounts.map((bank) => (
                      <option key={bank.id} value={bank.id}>
                        {bank.bankName} · {bank.accountNumber} · {bank.accountHolder}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {modalActionError && (
              <div className="rounded-md border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-3 py-2 text-xs font-medium text-[#B72136] dark:text-rose-200">
                {modalActionError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
              <button
                type="button"
                onClick={() => {
                  setModalActionError(null);
                  setSettleTargetOrder(null);
                }}
                className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
              >
                Thu tiền
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Trả đồ */}
      {returnTargetOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmReturn}
            className="w-full max-w-xl haravan-card rounded-lg shadow-xl p-5 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[18px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                Trả đồ · {returnTargetOrder.orderNumber}
              </h3>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => {
                  setModalActionError(null);
                  setReturnTargetOrder(null);
                }}
                className="p-1.5 text-[#637381] hover:text-[#212B36] dark:hover:text-white rounded-md cursor-pointer"
              >
                <X weight="bold" className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                  Phí trễ hạn (₫, nếu có)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={lateFeeInput}
                  onChange={(e) => {
                    const cleaned = e.target.value
                      .replace(/\D/g, '')
                      .replace(/^0+(?=\d)/, '');
                    setLateFeeInput(cleaned);
                    setReturnCollectOverrideInput(null);
                  }}
                  placeholder="0"
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                  Phí hư hỏng / vết bẩn khó (₫)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={damageFeeInput}
                  onChange={(e) => {
                    const cleaned = e.target.value
                      .replace(/\D/g, '')
                      .replace(/^0+(?=\d)/, '');
                    setDamageFeeInput(cleaned);
                    setReturnCollectOverrideInput(null);
                  }}
                  placeholder="0"
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Ghi chú tình trạng khi nhận lại đồ
              </label>
              <input
                type="text"
                value={returnNote}
                onChange={(e) => setReturnNote(e.target.value)}
                placeholder="Áo nguyên vẹn, đủ phụ kiện khăn đóng..."
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
              />
            </div>

            {returnCalculation.heldDeposit > 0 && (
              <div className="rounded-lg border border-[#C5DCFF] dark:border-[#0066FF]/35 bg-[#EEF4FF]/65 dark:bg-[#0066FF]/10 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                    Tiền cọc đang giữ: {formatVnd(returnCalculation.heldDeposit)}
                  </span>
                  <span className="text-[11.5px] font-medium text-[#0052CC] dark:text-[#60A5FA]">
                    {depositSettlementMode === 'offset_deposit'
                      ? 'Trừ từ tiền cọc'
                      : 'Thu riêng, trả đủ cọc'}
                  </span>
                </div>
                <details className="text-xs">
                  <summary className="cursor-pointer font-medium text-[#0052CC] dark:text-[#60A5FA] select-none">
                    Tùy chọn khác
                  </summary>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDepositSettlementMode('offset_deposit');
                        setReturnCollectOverrideInput(null);
                      }}
                      className={`p-2.5 rounded-md border text-left text-xs cursor-pointer transition-colors ${
                        depositSettlementMode === 'offset_deposit'
                          ? 'bg-white dark:bg-[#18202C] border-[#0066FF] text-[#0052CC] dark:text-[#60A5FA]'
                          : 'bg-white/60 dark:bg-[#1E293B]/60 border-[#DFE3E8] dark:border-[#2D3748] text-[#454F5B] dark:text-[#CBD5E1]'
                      }`}
                    >
                      <div className="font-semibold">Trừ từ tiền cọc</div>
                      <div className="text-[11px] opacity-85 mt-0.5">
                        Trừ thẳng tiền thiếu &amp; phí từ cọc đang giữ
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDepositSettlementMode('separate_refund');
                        setReturnCollectOverrideInput(null);
                      }}
                      className={`p-2.5 rounded-md border text-left text-xs cursor-pointer transition-colors ${
                        depositSettlementMode === 'separate_refund'
                          ? 'bg-white dark:bg-[#18202C] border-[#0066FF] text-[#0052CC] dark:text-[#60A5FA]'
                          : 'bg-white/60 dark:bg-[#1E293B]/60 border-[#DFE3E8] dark:border-[#2D3748] text-[#454F5B] dark:text-[#CBD5E1]'
                      }`}
                    >
                      <div className="font-semibold">Thu riêng, trả đủ cọc</div>
                      <div className="text-[11px] opacity-85 mt-0.5">
                        Thu tiền thuê/phí riêng, trả đủ 100% tiền cọc
                      </div>
                    </button>
                  </div>
                </details>
              </div>
            )}

            {/* Mini-receipt summary */}
            <div className="haravan-subtle rounded-lg p-3.5 space-y-2 text-[13px]">
              <div className="flex justify-between">
                <span className="text-[#637381] dark:text-[#94A3B8]">Tiền thuê còn thiếu:</span>
                <span className="font-tabular">{formatVnd(returnTargetOrder.remainingAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#637381] dark:text-[#94A3B8]">+ Phí trễ:</span>
                <span className="font-tabular">{formatVnd(lateFee)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#637381] dark:text-[#94A3B8]">+ Phí hư hỏng:</span>
                <span className="font-tabular">{formatVnd(damageFee)}</span>
              </div>
              {returnCalculation.offsetAmount > 0 && (
                <div className="flex justify-between text-[#0052CC] dark:text-[#60A5FA]">
                  <span>− Trừ từ tiền cọc:</span>
                  <span className="font-tabular font-medium">
                    -{formatVnd(returnCalculation.offsetAmount)}
                  </span>
                </div>
              )}

              <div className="pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748] flex justify-between items-baseline font-semibold text-[14.5px]">
                {returnCalculation.refundableDeposit > 0 &&
                returnCalculation.remainingAfterOffset === 0 ? (
                  <>
                    <span className="text-[#007B55] dark:text-emerald-400">
                      TRẢ LẠI KHÁCH
                    </span>
                    <span className="font-tabular text-[#007B55] dark:text-emerald-400">
                      {formatVnd(returnCalculation.refundableDeposit)}
                    </span>
                  </>
                ) : returnCalculation.remainingAfterOffset > 0 ? (
                  <>
                    <span className="text-[#0066FF] dark:text-[#60A5FA]">
                      THU THÊM
                    </span>
                    <span className="font-tabular text-[#0066FF] dark:text-[#60A5FA]">
                      {formatVnd(returnCalculation.remainingAfterOffset)}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[#007B55] dark:text-emerald-400">
                      ĐÃ TẤT TOÁN ĐỦ
                    </span>
                    <span className="font-tabular text-[#007B55] dark:text-emerald-400">
                      {formatVnd(0)}
                    </span>
                  </>
                )}
              </div>

              {returnCalculation.remainingAfterOffset > 0 && (
                <div className="pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                      Khách trả thêm (₫):
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={
                        returnCalculation.effectiveCollected > 0
                          ? String(returnCalculation.effectiveCollected)
                          : returnCollectOverrideInput === ''
                          ? ''
                          : '0'
                      }
                      onChange={(e) => {
                        const cleaned = e.target.value
                          .replace(/\D/g, '')
                          .replace(/^0+(?=\d)/, '');
                        if (!cleaned) {
                          setReturnCollectOverrideInput('');
                          return;
                        }
                        const capped = Math.min(
                          returnCalculation.remainingAfterOffset,
                          Number(cleaned)
                        );
                        setReturnCollectOverrideInput(String(capped));
                      }}
                      placeholder="0"
                      className={`w-36 px-3 py-1.5 text-sm font-tabular font-semibold text-right rounded-md ${inputBase}`}
                    />
                  </div>

                  {returnCalculation.effectiveCollected > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        aria-label="Hình thức khách thanh toán khi trả đồ"
                        value={returnCollectMethod}
                        onChange={(e) =>
                          setReturnCollectMethod(e.target.value as PaymentMethod)
                        }
                        className={`w-full px-3 py-1.5 text-xs rounded-md ${inputBase}`}
                      >
                        <option value="cash">Tiền mặt</option>
                        <option value="transfer">Chuyển khoản</option>
                        <option value="card">Quẹt thẻ</option>
                        <option value="ewallet">Ví điện tử</option>
                      </select>

                      {returnCollectMethod === 'transfer' &&
                        store.settings.bankAccounts.length > 0 && (
                          <select
                            aria-label="Tài khoản nhận tiền khi trả đồ"
                            value={returnCollectBankId || defaultBank?.id || ''}
                            onChange={(e) => setReturnCollectBankId(e.target.value)}
                            className={`w-full px-2.5 py-1.5 text-xs font-tabular rounded-md ${inputBase}`}
                          >
                            {store.settings.bankAccounts.map((bank) => (
                              <option key={bank.id} value={bank.id}>
                                {bank.bankName} · {bank.accountNumber}
                              </option>
                            ))}
                          </select>
                        )}
                    </div>
                  )}

                  {returnCalculation.remainingUnpaidAfterReturn > 0 && (
                    <div className="flex justify-between text-xs text-[#92400E] dark:text-amber-300 font-medium">
                      <span>Khách còn nợ sau khi trả:</span>
                      <span className="font-tabular">
                        {formatVnd(returnCalculation.remainingUnpaidAfterReturn)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {returnCalculation.refundableDeposit > 0 && (
                <div className="pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748] space-y-2">
                  <div className="flex justify-between items-baseline text-[#007B55] dark:text-emerald-400 font-semibold">
                    <span>Trả lại tiền cọc cho khách:</span>
                    <span className="font-tabular text-[15px]">
                      {formatVnd(returnCalculation.refundableDeposit)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      aria-label="Hình thức trả lại tiền cọc"
                      value={returnRefundMethod}
                      onChange={(e) =>
                        setReturnRefundMethod(e.target.value as PaymentMethod)
                      }
                      className={`w-full px-3 py-1.5 text-xs rounded-md ${inputBase}`}
                    >
                      <option value="cash">Tiền mặt</option>
                      <option value="transfer">Chuyển khoản</option>
                      <option value="card">Quẹt thẻ</option>
                      <option value="ewallet">Ví điện tử</option>
                    </select>
                    {returnRefundMethod === 'transfer' &&
                      store.settings.bankAccounts.length > 0 && (
                        <select
                          aria-label="Tài khoản chuyển khoản trả lại tiền cọc"
                          value={returnRefundBankId || defaultBank?.id || ''}
                          onChange={(e) => setReturnRefundBankId(e.target.value)}
                          className={`w-full px-2.5 py-1.5 text-xs font-tabular rounded-md ${inputBase}`}
                        >
                          {store.settings.bankAccounts.map((bank) => (
                            <option key={bank.id} value={bank.id}>
                              {bank.bankName} · {bank.accountNumber}
                            </option>
                          ))}
                        </select>
                      )}
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Garment Split Section (collapsed by default) */}
            <details className="rounded-lg border border-[#DFE3E8] dark:border-[#2D3748] bg-[#F9FAFB] dark:bg-[#1E293B]/50 p-3">
              <summary className="cursor-pointer text-[13px] font-medium text-[#212B36] dark:text-[#F1F5F9] select-none">
                Chia áo theo tình trạng
              </summary>
              <p className="text-[12px] text-[#637381] dark:text-[#94A3B8] mt-1.5 leading-relaxed">
                Mặc định tất cả áo đưa đi giặt. Chỉ đổi nếu có áo sạch sẵn sàng cho thuê ngay hoặc cần sửa.
              </p>

              <div className="mt-2.5 haravan-subtle rounded-lg divide-y divide-[#DFE3E8] dark:divide-[#2D3748] max-h-60 overflow-y-auto">
                {returnTargetOrder.items.map((item) => {
                  const split = itemReturnSplits[item.lineId] ?? {
                    toLaundry: item.quantity,
                    toAvailable: 0,
                    toMaintenance: 0,
                  };
                  const nonLaundry = item.quantity - split.toLaundry;
                  return (
                    <div key={item.lineId} className="p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#212B36] dark:text-[#F1F5F9] truncate">
                            {item.name}
                          </div>
                          <div className="text-[12px] text-[#637381] dark:text-[#94A3B8] mt-0.5">
                            {item.sku} · Size {item.size} ·{' '}
                            <span className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                              {item.quantity} chiếc
                            </span>
                          </div>
                        </div>

                        <div className="inline-flex items-center bg-[#FFF7E6] dark:bg-amber-500/15 border border-[#FFE1A8] dark:border-amber-500/30 rounded-md">
                          <button
                            type="button"
                            onClick={() =>
                              setLaundryCount(item.lineId, item.quantity, split.toLaundry - 1)
                            }
                            disabled={split.toLaundry <= 0}
                            className="p-2 text-[#92400E] dark:text-amber-200 hover:bg-amber-500/20 disabled:opacity-30 cursor-pointer rounded-l-md"
                            aria-label="Giảm số lượng đưa đi giặt"
                          >
                            <Minus weight="bold" className="w-3.5 h-3.5" />
                          </button>
                          <div className="px-2.5 text-center">
                            <span className="text-[10.5px] text-[#92400E] dark:text-amber-300 block leading-none">
                              Đang giặt
                            </span>
                            <span className="text-sm font-tabular font-semibold text-[#7A4F01] dark:text-amber-100">
                              {split.toLaundry}/{item.quantity}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setLaundryCount(item.lineId, item.quantity, split.toLaundry + 1)
                            }
                            disabled={split.toLaundry >= item.quantity}
                            className="p-2 text-[#92400E] dark:text-amber-200 hover:bg-amber-500/20 disabled:opacity-30 cursor-pointer rounded-r-md"
                            aria-label="Tăng số lượng đưa đi giặt"
                          >
                            <Plus weight="bold" className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {nonLaundry > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748] text-[12.5px]">
                          <div className="flex flex-wrap items-center gap-4">
                            <div className="text-[#454F5B] dark:text-[#CBD5E1]">
                              Sẵn sàng ngay:{' '}
                              <span className="font-tabular font-medium text-[#007B55] dark:text-emerald-400">
                                {split.toAvailable} chiếc
                              </span>
                            </div>

                            <div className="inline-flex items-center gap-2">
                              <span className="text-[#454F5B] dark:text-[#CBD5E1]">
                                Đang sửa:
                              </span>
                              <div className="inline-flex items-center bg-white dark:bg-[#18202C] border border-[#C4CDD5] dark:border-[#374151] rounded-md">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMaintenanceCount(
                                      item.lineId,
                                      item.quantity,
                                      split.toMaintenance - 1
                                    )
                                  }
                                  disabled={split.toMaintenance <= 0}
                                  className="p-1 text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer rounded-l-md"
                                  aria-label="Giảm số lượng đang sửa"
                                >
                                  <Minus weight="bold" className="w-3 h-3" />
                                </button>
                                <span className="w-7 text-center font-tabular font-medium text-[#B72136] dark:text-rose-400">
                                  {split.toMaintenance}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMaintenanceCount(
                                      item.lineId,
                                      item.quantity,
                                      split.toMaintenance + 1
                                    )
                                  }
                                  disabled={split.toMaintenance >= nonLaundry}
                                  className="p-1 text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer rounded-r-md"
                                  aria-label="Tăng số lượng đang sửa"
                                >
                                  <Plus weight="bold" className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setLaundryCount(item.lineId, item.quantity, item.quantity)
                            }
                            className="text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                          >
                            Đưa hết đi giặt ({item.quantity})
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </details>

            {modalActionError && (
              <div className="rounded-md border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-3 py-2 text-xs font-medium text-[#B72136] dark:text-rose-200 space-y-1.5">
                <div>{modalActionError}</div>
                {!activeShift && (
                  <button
                    type="button"
                    onClick={onOpenShiftClick}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium btn-haravan-primary rounded cursor-pointer"
                  >
                    <LockKeyOpen className="w-3 h-3" />
                    Mở ca ngay
                  </button>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
              <button
                type="button"
                onClick={() => {
                  setModalActionError(null);
                  setReturnTargetOrder(null);
                }}
                className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
              >
                Trả đồ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Hủy đơn (Compact) */}
      {cancelTargetOrder && (() => {
        const held = getOrderHeldSecurityDeposit(cancelTargetOrder);
        const paid = cancelTargetOrder.paidAmount;
        const maxRefund = paid + held;
        const parsedRefund = Math.min(
          maxRefund,
          Math.max(0, Math.round(Number(cancelRefundTotalInput) || 0))
        );
        const retained = Math.max(0, maxRefund - parsedRefund);
        const isRentingCancel = cancelTargetOrder.status === 'renting';

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4 overflow-y-auto">
            <form
              onSubmit={handleConfirmCancelOrder}
              className="w-full max-w-md haravan-card rounded-lg shadow-xl p-5 space-y-4 my-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                  Hủy đơn · {cancelTargetOrder.orderNumber}
                </h3>
                <button
                  type="button"
                  aria-label="Đóng"
                  onClick={() => {
                    setModalActionError(null);
                    setCancelTargetOrder(null);
                  }}
                  className="p-1.5 text-[#637381] hover:text-[#212B36] dark:hover:text-white rounded-md cursor-pointer"
                >
                  <X weight="bold" className="w-4 h-4" />
                </button>
              </div>

              {isRentingCancel && (
                <div className="rounded-md border border-[#FFE1A8] dark:border-amber-500/35 bg-[#FFF7E6] dark:bg-amber-500/12 px-3 py-2 text-xs text-[#7A4F01] dark:text-amber-200">
                  Khách trả lại ngay trong ngày giao đồ. Cọc đang giữ sẽ được hoàn hoặc tiệm giữ lại theo số tiền trả bên dưới.
                </div>
              )}

              <div className="haravan-subtle rounded-lg px-3.5 py-2.5 text-[13px] text-[#212B36] dark:text-[#F1F5F9]">
                Đã thu: tiền thuê{' '}
                <strong className="font-tabular">{formatVnd(paid)}</strong>, tiền cọc{' '}
                <strong className="font-tabular">{formatVnd(held)}</strong>
              </div>

              {isRentingCancel && (
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                    Chỗ để áo sau hủy (áp dụng cho cả đơn)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCancelReleaseTo('available')}
                      className={`px-3 py-2 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                        cancelReleaseTo === 'available'
                          ? 'bg-[#E6F6F0] text-[#007B55] border-[#007B55] dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400'
                          : 'bg-white dark:bg-[#1E293B] text-[#454F5B] dark:text-[#CBD5E1] border-[#C4CDD5] dark:border-[#374151]'
                      }`}
                    >
                      Sẵn sàng (mặc định)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCancelReleaseTo('laundry')}
                      className={`px-3 py-2 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                        cancelReleaseTo === 'laundry'
                          ? 'bg-[#FFF7E6] text-[#92400E] border-[#B76E00] dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400'
                          : 'bg-white dark:bg-[#1E293B] text-[#454F5B] dark:text-[#CBD5E1] border-[#C4CDD5] dark:border-[#374151]'
                      }`}
                    >
                      Đang giặt
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Trả lại khách (₫) — phần còn lại tiệm giữ làm phí hủy
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={cancelRefundTotalInput}
                    onChange={(e) => {
                      const cleaned = e.target.value
                        .replace(/\D/g, '')
                        .replace(/^0+(?=\d)/, '');
                      const num = cleaned ? Math.min(maxRefund, Number(cleaned)) : 0;
                      setCancelRefundTotalInput(cleaned ? String(num) : '');
                    }}
                    placeholder="0"
                    className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
                  />
                  <select
                    aria-label="Hình thức trả lại khách"
                    value={cancelRefundMethod}
                    onChange={(e) =>
                      setCancelRefundMethod(e.target.value as PaymentMethod)
                    }
                    className={`w-full min-h-[38px] px-3 py-1.5 text-xs rounded-md ${inputBase}`}
                  >
                    <option value="cash">Tiền mặt</option>
                    <option value="transfer">Chuyển khoản</option>
                    <option value="card">Quẹt thẻ</option>
                    <option value="ewallet">Ví điện tử</option>
                  </select>
                </div>

                {cancelRefundMethod === 'transfer' &&
                  store.settings.bankAccounts.length > 0 && (
                    <select
                      aria-label="Tài khoản chuyển khoản trả lại khách"
                      value={cancelRefundBankId || defaultBank?.id || ''}
                      onChange={(e) => setCancelRefundBankId(e.target.value)}
                      className={`w-full min-h-[36px] px-2.5 py-1.5 text-xs font-tabular rounded-md ${inputBase}`}
                    >
                      {store.settings.bankAccounts.map((bank) => (
                        <option key={bank.id} value={bank.id}>
                          {bank.bankName} · {bank.accountNumber}
                        </option>
                      ))}
                    </select>
                  )}

                {parsedRefund < maxRefund && (
                  <div className="flex justify-between text-xs text-[#92400E] dark:text-amber-300 font-medium pt-0.5">
                    <span>Tiệm giữ lại:</span>
                    <span className="font-tabular">{formatVnd(retained)}</span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Lý do hủy *
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Khách đổi ý',
                    'Khách không đến',
                    'Hết áo',
                    'Khách thử không ưng',
                    'Nhập nhầm đơn',
                    'Khác',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setCancelReason(preset === 'Khác' ? '' : preset);
                        setModalActionError(null);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                        cancelReason === preset
                          ? 'bg-[#EEF4FF] text-[#0052CC] border-[#0066FF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA]'
                          : 'bg-white dark:bg-[#1E293B] text-[#454F5B] dark:text-[#CBD5E1] border-[#C4CDD5] dark:border-[#374151]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    setModalActionError(null);
                  }}
                  placeholder="Nhập lý do hủy đơn..."
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                />
              </div>

              {modalActionError && (
                <div className="rounded-md border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-3 py-2 text-xs font-medium text-[#B72136] dark:text-rose-200 space-y-1.5">
                  <div>{modalActionError}</div>
                  {!activeShift && (
                    <button
                      type="button"
                      onClick={onOpenShiftClick}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium btn-haravan-primary rounded cursor-pointer"
                    >
                      <LockKeyOpen className="w-3 h-3" />
                      Mở ca ngay
                    </button>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                <button
                  type="button"
                  onClick={() => {
                    setModalActionError(null);
                    setCancelTargetOrder(null);
                  }}
                  className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-[#B72136] hover:bg-[#991B2C] text-white rounded-md cursor-pointer transition-colors"
                >
                  Hủy đơn
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Modal: Sửa đơn / Dời lịch thuê */}
      {rescheduleTargetOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmReschedule}
            className="w-full max-w-md haravan-card rounded-lg shadow-xl p-5 space-y-4"
          >
            <div>
              <h3 className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                Sửa đơn · Dời lịch {rescheduleTargetOrder.orderNumber}
              </h3>
              <p className="text-[12.5px] text-[#637381] dark:text-[#94A3B8] mt-1">
                Chỉ điều chỉnh ngày thuê và lịch giao trước khi giao đồ. Tiền đã thu và tiền cọc được giữ nguyên.
              </p>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Ngày nhận → Ngày trả mới
              </label>
              <RentalDatePicker
                pickupDate={reschedulePickupDate}
                returnDate={rescheduleReturnDate}
                rentalDays={reschedulePreview.rentalDays}
                defaultRentalDays={store.settings.defaultRentalDays}
                onChangeRange={(nextP, nextR) => {
                  const wasSynced =
                    rescheduleDeliveryDate === reschedulePickupDate ||
                    !rescheduleDeliveryDate;
                  setReschedulePickupDate(nextP);
                  setRescheduleReturnDate(nextR);
                  if (rescheduleTargetOrder.isDeliveryLater && wasSynced) {
                    setRescheduleDeliveryDate(nextP);
                  }
                  setModalActionError(null);
                }}
              />
            </div>

            {rescheduleTargetOrder.isDeliveryLater && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                    Ngày hẹn giao
                  </label>
                  <input
                    type="date"
                    required
                    value={rescheduleDeliveryDate}
                    onChange={(e) => {
                      setRescheduleDeliveryDate(e.target.value);
                      setModalActionError(null);
                    }}
                    className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                    Giờ hẹn giao
                  </label>
                  <input
                    type="time"
                    value={rescheduleDeliveryTime}
                    onChange={(e) => setRescheduleDeliveryTime(e.target.value)}
                    className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
                  />
                </div>
              </div>
            )}

            <div className="haravan-subtle rounded-lg p-3 space-y-1.5 text-[12.5px]">
              <div className="flex justify-between gap-2">
                <span className="text-[#637381] dark:text-[#94A3B8]">Ngày cũ → Ngày mới:</span>
                <span className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9] text-right">
                  {formatDateVn(rescheduleTargetOrder.pickupDate)}–
                  {formatDateVn(rescheduleTargetOrder.returnDate)} →{' '}
                  {formatDateVn(reschedulePickupDate)}–{formatDateVn(rescheduleReturnDate)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#637381] dark:text-[#94A3B8]">Chênh lệch giá:</span>
                <span
                  className={`font-tabular font-semibold ${
                    reschedulePreview.priceDiff > 0
                      ? 'text-[#0066FF] dark:text-[#60A5FA]'
                      : reschedulePreview.priceDiff < 0
                      ? 'text-[#007B55] dark:text-emerald-400'
                      : 'text-[#212B36] dark:text-[#F1F5F9]'
                  }`}
                >
                  {reschedulePreview.priceDiff > 0
                    ? `+${formatVnd(reschedulePreview.priceDiff)}`
                    : reschedulePreview.priceDiff < 0
                    ? `-${formatVnd(Math.abs(reschedulePreview.priceDiff))}`
                    : '0 ₫'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#637381] dark:text-[#94A3B8]">Tổng đơn sau dời:</span>
                <span className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                  {formatVnd(reschedulePreview.nextTotal)}
                </span>
              </div>
              {reschedulePreview.lowerThanPaid && (
                <div className="text-[11.5px] text-[#B76E00] dark:text-amber-300 pt-1 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                  Giá mới ({formatVnd(reschedulePreview.giaMoi)}) thấp hơn tiền đã thu (
                  {formatVnd(rescheduleTargetOrder.paidAmount)}), hệ thống giữ nguyên tiền đã thu và chưa tự hoàn.
                </div>
              )}
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Phí dời (₫)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={rescheduleFeeInput}
                onChange={(e) => {
                  const cleaned = e.target.value
                    .replace(/\D/g, '')
                    .replace(/^0+(?=\d)/, '');
                  setRescheduleFeeInput(cleaned || '0');
                }}
                placeholder="0"
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>

            <div className="space-y-2">
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                Lý do
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(['Khách đổi lịch', 'Đổi lịch sự kiện', 'Khác'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRescheduleReasonPreset(preset)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                      rescheduleReasonPreset === preset
                        ? 'bg-[#EEF4FF] text-[#0066FF] border-[#0066FF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA] dark:border-[#60A5FA]'
                        : 'bg-white dark:bg-[#1E293B] text-[#454F5B] dark:text-[#CBD5E1] border-[#C4CDD5] dark:border-[#374151]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              {rescheduleReasonPreset === 'Khác' && (
                <input
                  type="text"
                  value={rescheduleReasonCustom}
                  onChange={(e) => setRescheduleReasonCustom(e.target.value)}
                  placeholder="Nhập lý do dời lịch..."
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                />
              )}
            </div>

            {modalActionError && (
              <div className="rounded-md border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-3 py-2 text-xs font-medium text-[#B72136] dark:text-rose-200">
                {modalActionError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
              <button
                type="button"
                onClick={() => {
                  setModalActionError(null);
                  setRescheduleTargetOrder(null);
                }}
                className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
              >
                Lưu lịch mới
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Hoàn tiền */}
      {refundTargetOrder && (() => {
        const alreadyRefunded = Math.max(0, refundTargetOrder.refundedAmount || 0);
        const maxRefundable = Math.max(
          0,
          (refundTargetOrder.paidAmount || 0) - alreadyRefunded
        );

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4 overflow-y-auto">
            <form
              onSubmit={handleConfirmRefund}
              className="w-full max-w-md haravan-card rounded-lg shadow-xl p-5 space-y-4 my-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                  Hoàn tiền · {refundTargetOrder.orderNumber}
                </h3>
                <button
                  type="button"
                  aria-label="Đóng"
                  onClick={() => {
                    setModalActionError(null);
                    setRefundTargetOrder(null);
                  }}
                  className="p-1.5 text-[#637381] hover:text-[#212B36] dark:hover:text-white rounded-md cursor-pointer"
                >
                  <X weight="bold" className="w-4 h-4" />
                </button>
              </div>

              <div className="haravan-subtle rounded-lg px-3.5 py-2.5 text-[13px] space-y-1 text-[#212B36] dark:text-[#F1F5F9]">
                <div className="flex justify-between">
                  <span className="text-[#637381] dark:text-[#94A3B8]">Đã thu:</span>
                  <span className="font-tabular font-medium">
                    {formatVnd(refundTargetOrder.paidAmount)}
                  </span>
                </div>
                {alreadyRefunded > 0 && (
                  <div className="flex justify-between text-[#B72136] dark:text-rose-400">
                    <span>Đã hoàn trước đó:</span>
                    <span className="font-tabular font-medium">
                      -{formatVnd(alreadyRefunded)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-1 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                  <span className="font-medium">Đã thu thực (tối đa được hoàn):</span>
                  <span className="font-tabular font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                    {formatVnd(maxRefundable)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                    Số tiền hoàn (₫) *
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setRefundAmountInput(String(maxRefundable));
                      setModalActionError(null);
                    }}
                    className="text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer font-tabular"
                  >
                    Hoàn tối đa ({formatVnd(maxRefundable)})
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={refundAmountInput}
                  onChange={(e) => {
                    const cleaned = e.target.value
                      .replace(/\D/g, '')
                      .replace(/^0+(?=\d)/, '');
                    setRefundAmountInput(cleaned);
                    setModalActionError(null);
                  }}
                  placeholder="0"
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
                />
                <p className="text-[11.5px] text-[#637381] dark:text-[#94A3B8]">
                  Hoàn tiền không đụng đến tiền cọc và không sửa số còn thiếu của đơn.
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Hình thức hoàn tiền
                </label>
                <select
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                >
                  <option value="cash">Tiền mặt</option>
                  <option value="transfer">Chuyển khoản</option>
                  <option value="card">Quẹt thẻ</option>
                  <option value="ewallet">Ví điện tử</option>
                </select>
                {refundMethod === 'transfer' &&
                  store.settings.bankAccounts.length > 0 && (
                    <select
                      aria-label="Tài khoản chuyển khoản hoàn tiền"
                      value={refundBankId || defaultBank?.id || ''}
                      onChange={(e) => setRefundBankId(e.target.value)}
                      className={`w-full min-h-[36px] px-2.5 py-1.5 text-xs font-tabular rounded-md ${inputBase}`}
                    >
                      {store.settings.bankAccounts.map((bank) => (
                        <option key={bank.id} value={bank.id}>
                          {bank.bankName} · {bank.accountNumber} · {bank.accountHolder}
                        </option>
                      ))}
                    </select>
                  )}
              </div>

              <div className="space-y-2">
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Lý do hoàn tiền *
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(['Giảm giá cho khách', 'Trả sớm', 'Khác'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setRefundReasonPreset(preset);
                        setModalActionError(null);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                        refundReasonPreset === preset
                          ? 'bg-[#EEF4FF] text-[#0052CC] border-[#0066FF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA]'
                          : 'bg-white dark:bg-[#1E293B] text-[#454F5B] dark:text-[#CBD5E1] border-[#C4CDD5] dark:border-[#374151]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required={refundReasonPreset === 'Khác'}
                  value={refundReasonNote}
                  onChange={(e) => {
                    setRefundReasonNote(e.target.value);
                    setModalActionError(null);
                  }}
                  placeholder={
                    refundReasonPreset === 'Khác'
                      ? 'Nhập lý do hoàn tiền *'
                      : 'Ghi chú thêm (không bắt buộc)...'
                  }
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                />
              </div>

              {modalActionError && (
                <div className="rounded-md border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-3 py-2 text-xs font-medium text-[#B72136] dark:text-rose-200 space-y-1.5">
                  <div>{modalActionError}</div>
                  {!activeShift && (
                    <button
                      type="button"
                      onClick={onOpenShiftClick}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium btn-haravan-primary rounded cursor-pointer"
                    >
                      <LockKeyOpen className="w-3 h-3" />
                      Mở ca ngay
                    </button>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                <button
                  type="button"
                  onClick={() => {
                    setModalActionError(null);
                    setRefundTargetOrder(null);
                  }}
                  className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
                >
                  Hoàn tiền
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Modal: Đổi size */}
      {changeSizeTargetOrder && (() => {
        const selectedLine =
          changeSizeTargetOrder.items.find((i) => i.lineId === changeSizeLineId) ??
          changeSizeTargetOrder.items[0];
        if (!selectedLine) return null;
        const product = store.products.find((p) => p.id === selectedLine.productId);
        const unitCodeMap = new Map(store.units.map((u) => [u.id, u.unitCode]));
        const assignedCodes = (selectedLine.assignedUnitIds ?? [])
          .map((uid) => unitCodeMap.get(uid))
          .filter((code): code is string => Boolean(code));

        const sizeOptions = (product?.sizes ?? []).map((s) => {
          let availableCount = 0;
          if (changeSizeTargetOrder.status === 'deposited' && product) {
            const otherSameSize = changeSizeTargetOrder.items.filter(
              (it) =>
                it.lineId !== selectedLine.lineId &&
                it.productId === selectedLine.productId &&
                it.size === s.size
            );
            availableCount = getAvailableStockForSize(
              product,
              s.size,
              store.units,
              store.orders,
              changeSizeTargetOrder.pickupDate,
              changeSizeTargetOrder.returnDate,
              otherSameSize,
              changeSizeTargetOrder.id
            );
          } else {
            availableCount = store.units.filter(
              (u) =>
                u.productId === selectedLine.productId &&
                u.size === s.size &&
                u.status === 'available'
            ).length;
          }
          return {
            size: s.size,
            availableCount,
            isCurrent: s.size === selectedLine.size,
          };
        });

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4 overflow-y-auto">
            <form
              onSubmit={handleConfirmChangeSize}
              className="w-full max-w-md haravan-card rounded-lg shadow-xl p-5 space-y-4 my-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                  Đổi size · {changeSizeTargetOrder.orderNumber}
                </h3>
                <button
                  type="button"
                  aria-label="Đóng"
                  onClick={() => {
                    setModalActionError(null);
                    setChangeSizeTargetOrder(null);
                  }}
                  className="p-1.5 text-[#637381] hover:text-[#212B36] dark:hover:text-white rounded-md cursor-pointer"
                >
                  <X weight="bold" className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-md border border-[#C5DCFF] dark:border-[#0066FF]/35 bg-[#EEF4FF]/70 dark:bg-[#0066FF]/12 px-3 py-2 text-xs text-[#0052CC] dark:text-[#60A5FA]">
                Chỉ đổi size trong cùng mẫu áo (không phát sinh tiền). Muốn đổi sang mẫu khác cần hủy đơn và tạo đơn mới.
              </div>

              {changeSizeTargetOrder.items.length > 1 ? (
                <div>
                  <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                    Chọn dòng áo cần đổi size
                  </label>
                  <select
                    value={selectedLine.lineId}
                    onChange={(e) => {
                      const nextLine = changeSizeTargetOrder.items.find(
                        (it) => it.lineId === e.target.value
                      );
                      setChangeSizeLineId(e.target.value);
                      if (nextLine) {
                        const prod = store.products.find(
                          (p) => p.id === nextLine.productId
                        );
                        setChangeSizeNewSize(
                          prod?.sizes.find((s) => s.size !== nextLine.size)?.size ?? ''
                        );
                      }
                      setModalActionError(null);
                    }}
                    className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                  >
                    {changeSizeTargetOrder.items.map((it) => (
                      <option key={it.lineId} value={it.lineId}>
                        {it.name} · Size {it.size} · SL {it.quantity}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="haravan-subtle rounded-lg px-3.5 py-2.5 text-[13px]">
                  <div className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                    {selectedLine.name}
                  </div>
                  <div className="text-xs text-[#637381] dark:text-[#94A3B8] mt-0.5 font-tabular">
                    {selectedLine.sku} · Size hiện tại: <strong>{selectedLine.size}</strong> · SL{' '}
                    {selectedLine.quantity}
                    {assignedCodes.length > 0 ? ` · Mã: ${assignedCodes.join(', ')}` : ''}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Chọn size mới (cần {selectedLine.quantity} chiếc)
                </label>
                <div className="flex flex-wrap gap-2">
                  {sizeOptions.map((opt) => {
                    const active = changeSizeNewSize === opt.size;
                    const enough = opt.availableCount >= selectedLine.quantity;
                    return (
                      <button
                        key={opt.size}
                        type="button"
                        disabled={opt.isCurrent}
                        onClick={() => {
                          setChangeSizeNewSize(opt.size);
                          setModalActionError(null);
                        }}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors font-tabular ${
                          opt.isCurrent
                            ? 'bg-[#F4F6F8] dark:bg-white/[0.04] text-[#919EAB] dark:text-[#64748B] border-[#DFE3E8] dark:border-[#2D3748] cursor-not-allowed'
                            : active
                            ? enough
                              ? 'bg-[#EEF4FF] text-[#0052CC] border-[#0066FF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA] cursor-pointer'
                              : 'bg-[#FFEBE9] text-[#B72136] border-[#B72136] dark:bg-rose-500/20 dark:text-rose-300 cursor-pointer'
                            : 'bg-white dark:bg-[#1E293B] text-[#212B36] dark:text-[#F1F5F9] border-[#C4CDD5] dark:border-[#374151] hover:border-[#0066FF] cursor-pointer'
                        }`}
                      >
                        Size {opt.size}{' '}
                        {opt.isCurrent ? (
                          <span className="opacity-75">(Hiện tại)</span>
                        ) : (
                          <span
                            className={
                              enough
                                ? 'text-[#007B55] dark:text-emerald-400'
                                : 'text-[#B72136] dark:text-rose-400'
                            }
                          >
                            (Còn {opt.availableCount})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {changeSizeTargetOrder.status === 'renting' && (
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                    Trạng thái chiếc cũ (Size {selectedLine.size}) sau khi đổi
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setChangeSizeReleaseTo('laundry')}
                      className={`px-3 py-2 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                        changeSizeReleaseTo === 'laundry'
                          ? 'bg-[#FFF7E6] text-[#92400E] border-[#B76E00] dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400'
                          : 'bg-white dark:bg-[#1E293B] text-[#454F5B] dark:text-[#CBD5E1] border-[#C4CDD5] dark:border-[#374151]'
                      }`}
                    >
                      Đang giặt (mặc định)
                    </button>
                    <button
                      type="button"
                      onClick={() => setChangeSizeReleaseTo('available')}
                      className={`px-3 py-2 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                        changeSizeReleaseTo === 'available'
                          ? 'bg-[#E6F6F0] text-[#007B55] border-[#007B55] dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400'
                          : 'bg-white dark:bg-[#1E293B] text-[#454F5B] dark:text-[#CBD5E1] border-[#C4CDD5] dark:border-[#374151]'
                      }`}
                    >
                      Sẵn sàng
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Lý do đổi size *
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(['Khách mặc chật / rộng', 'Thử lại tại tiệm', 'Khác'] as const).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setChangeSizeReasonPreset(preset);
                          setModalActionError(null);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                          changeSizeReasonPreset === preset
                            ? 'bg-[#EEF4FF] text-[#0052CC] border-[#0066FF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA]'
                            : 'bg-white dark:bg-[#1E293B] text-[#454F5B] dark:text-[#CBD5E1] border-[#C4CDD5] dark:border-[#374151]'
                        }`}
                      >
                        {preset}
                      </button>
                    )
                  )}
                </div>
                <input
                  type="text"
                  required={changeSizeReasonPreset === 'Khác'}
                  value={changeSizeReasonNote}
                  onChange={(e) => {
                    setChangeSizeReasonNote(e.target.value);
                    setModalActionError(null);
                  }}
                  placeholder={
                    changeSizeReasonPreset === 'Khác'
                      ? 'Nhập lý do đổi size *'
                      : 'Ghi chú thêm (không bắt buộc)...'
                  }
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                />
              </div>

              {modalActionError && (
                <div className="rounded-md border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-3 py-2 text-xs font-medium text-[#B72136] dark:text-rose-200 space-y-1.5">
                  <div>{modalActionError}</div>
                  {!activeShift && (
                    <button
                      type="button"
                      onClick={onOpenShiftClick}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium btn-haravan-primary rounded cursor-pointer"
                    >
                      <LockKeyOpen className="w-3 h-3" />
                      Mở ca ngay
                    </button>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                <button
                  type="button"
                  onClick={() => {
                    setModalActionError(null);
                    setChangeSizeTargetOrder(null);
                  }}
                  className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
                >
                  Đổi size
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {receiptOrder && (
        <ReceiptModal
          order={receiptOrder}
          settings={store.settings}
          onClose={() => setReceiptOrder(null)}
        />
      )}
    </div>
  );
}
