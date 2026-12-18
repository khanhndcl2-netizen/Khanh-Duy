import type { CashShift, CashTransaction, PaymentMethod, RentalOrder } from '../types/pos';
import { toLocalIsoDate } from './format';

/**
 * Original rental total frozen at order creation time (excludes post-return late/damage fees).
 * Falls back safely for legacy orders created before `baseTotalAmount` existed.
 */
export function getOrderBaseTotal(order: RentalOrder): number {
  if (typeof order.baseTotalAmount === 'number' && Number.isFinite(order.baseTotalAmount)) {
    return Math.max(0, order.baseTotalAmount);
  }
  const fees = Math.max(0, order.lateFee || 0) + Math.max(0, order.damageFee || 0);
  return Math.max(0, (order.totalAmount || 0) - fees);
}

/**
 * Held security deposit liability that has NOT yet been refunded or offset.
 */
export function getOrderHeldSecurityDeposit(order: RentalOrder): number {
  if (
    order.collateralType !== 'cash_deposit' ||
    order.cccdVerifiedNoDeposit ||
    order.securityDeposit <= 0
  ) {
    return 0;
  }
  return Math.max(
    0,
    order.securityDeposit -
      (order.depositRefundedAmount || 0) -
      (order.depositOffsetAmount || 0) -
      (order.depositForfeitedAmount || 0)
  );
}

/**
 * Generates immutable CashTransaction entries from a legacy order list
 * when migrating an older database that lacks `cashTransactions`.
 */
export function backfillCashTransactionsFromOrders(orders: RentalOrder[]): CashTransaction[] {
  const txs: CashTransaction[] = [];

  for (const o of orders) {
    for (const p of o.paymentHistory) {
      if (p.amount <= 0) continue;
      if (p.category === 'deposit_offset') {
        txs.push({
          id: `tx-offset-${p.id}`,
          shiftId: p.shiftId,
          staffName: p.staffName,
          orderId: o.id,
          orderNumber: o.orderNumber,
          customerName: o.customerName,
          type: 'deposit_offset',
          direction: 'internal',
          amount: p.amount,
          method: p.method,
          bankAccountId: p.bankAccountId,
          bankLabel: p.bankLabel,
          note: p.note || 'Trừ từ tiền cọc',
          timestamp: p.timestamp,
        });
      } else {
        txs.push({
          id: `tx-pay-${p.id}`,
          shiftId: p.shiftId,
          staffName: p.staffName,
          orderId: o.id,
          orderNumber: o.orderNumber,
          customerName: o.customerName,
          type: p.category === 'fee' ? 'fee_in' : 'rental_in',
          direction: 'in',
          amount: p.amount,
          method: p.method,
          bankAccountId: p.bankAccountId,
          bankLabel: p.bankLabel,
          note: p.note || 'Thu tiền đơn thuê',
          timestamp: p.timestamp,
        });
      }
    }

    if (
      o.collateralType === 'cash_deposit' &&
      !o.cccdVerifiedNoDeposit &&
      o.securityDeposit > 0
    ) {
      txs.push({
        id: `tx-dep-in-${o.id}`,
        orderId: o.id,
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        type: 'deposit_in',
        direction: 'in',
        amount: o.securityDeposit,
        method: o.depositMethod || 'cash',
        bankAccountId: o.depositBankId,
        bankLabel: o.depositBankLabel,
        note: 'Nhận tiền cọc',
        timestamp: o.createdAt,
      });

      const offsetAmt = Math.max(0, o.depositOffsetAmount || 0);
      const forfeitedAmt = Math.max(0, o.depositForfeitedAmount || 0);
      const refundedAmt =
        typeof o.depositRefundedAmount === 'number'
          ? Math.max(0, o.depositRefundedAmount)
          : o.depositRefunded
          ? Math.max(0, o.securityDeposit - offsetAmt - forfeitedAmt)
          : 0;

      if (refundedAmt > 0) {
        txs.push({
          id: `tx-dep-out-${o.id}`,
          orderId: o.id,
          orderNumber: o.orderNumber,
          customerName: o.customerName,
          type: 'deposit_refund',
          direction: 'out',
          amount: refundedAmt,
          method: o.depositRefundMethod || 'cash',
          bankLabel: o.depositRefundBankLabel,
          note: 'Trả lại tiền cọc cho khách',
          timestamp: o.cancelledAt || o.actualReturnedAt || o.createdAt,
        });
      }

      if (forfeitedAmt > 0) {
        txs.push({
          id: `tx-dep-forfeit-${o.id}`,
          orderId: o.id,
          orderNumber: o.orderNumber,
          customerName: o.customerName,
          type: 'deposit_forfeit',
          direction: 'internal',
          amount: forfeitedAmt,
          method: o.depositMethod || 'cash',
          note: o.cancelReason
            ? `Tiệm giữ lại tiền cọc (phí hủy: ${o.cancelReason})`
            : 'Tiệm giữ lại tiền cọc (phí hủy)',
          timestamp: o.cancelledAt || o.createdAt,
        });
      }
    }

    if (o.status === 'cancelled' && (o.cancelRefundAmount || 0) > 0) {
      txs.push({
        id: `tx-cancel-out-${o.id}`,
        orderId: o.id,
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        type: 'cancel_refund',
        direction: 'out',
        amount: o.cancelRefundAmount || 0,
        method: o.cancelRefundMethod || 'cash',
        note: o.cancelReason
          ? `Trả lại tiền khi hủy đơn (${o.cancelReason})`
          : 'Trả lại tiền thuê khi hủy đơn',
        timestamp: o.cancelledAt || o.createdAt,
      });
    }
  }

  return txs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function normalizeCashLedger(
  orders: RentalOrder[],
  rawTransactions?: CashTransaction[]
): CashTransaction[] {
  if (Array.isArray(rawTransactions) && rawTransactions.length > 0) {
    return rawTransactions;
  }
  return backfillCashTransactionsFromOrders(orders);
}

export function getCashTransactionLabel(type: CashTransaction['type']): string {
  switch (type) {
    case 'rental_in':
      return 'Thu tiền thuê';
    case 'fee_in':
      return 'Thu phí trễ / hư hỏng';
    case 'deposit_in':
      return 'Nhận tiền cọc';
    case 'deposit_refund':
      return 'Trả lại tiền cọc';
    case 'deposit_offset':
      return 'Trừ từ tiền cọc';
    case 'cancel_refund':
      return 'Trả lại tiền khi hủy đơn';
    case 'deposit_forfeit':
      return 'Tiệm giữ lại tiền cọc (phí hủy)';
    case 'order_refund':
      return 'Hoàn tiền';
  }
}

export interface ShiftCancelRefundRow {
  id: string;
  at: string;
  staffName: string;
  orderId: string;
  orderNumber: string;
  action: 'Hủy đơn' | 'Hoàn tiền';
  amount: number;
  retainedAmount: number;
  method?: PaymentMethod;
  reason: string;
}

export function getShiftCancelAndRefundRows(
  shift: CashShift,
  orders: RentalOrder[],
  allShifts: CashShift[] = [],
  cashTransactions?: CashTransaction[]
): ShiftCancelRefundRow[] {
  const startIso = shift.openedAt;
  const endIso = shift.closedAt ?? new Date().toISOString();

  const priorClosedToday = allShifts
    .filter(
      (s) =>
        s.id !== shift.id &&
        s.date === shift.date &&
        s.status === 'closed' &&
        s.closedAt &&
        s.closedAt <= shift.openedAt
    )
    .sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''))[0];
  const prevClosedAt = priorClosedToday?.closedAt;

  const isLegacyTimestampInShift = (ts?: string): boolean => {
    if (!ts) return false;
    if (shift.closedAt && ts > shift.closedAt) return false;
    if (ts >= startIso && ts <= endIso) return true;
    const localDay = toLocalIsoDate(ts);
    if (localDay === shift.date) {
      if (prevClosedAt && ts <= prevClosedAt) return false;
      return true;
    }
    return false;
  };

  const rows: ShiftCancelRefundRow[] = [];
  const ledger = normalizeCashLedger(orders, cashTransactions);

  for (const o of orders) {
    if (o.status !== 'cancelled') continue;
    const cancelEvent = [...(o.events ?? [])]
      .reverse()
      .find((ev) => ev.type === 'cancelled');

    const belongs = cancelEvent?.shiftId
      ? cancelEvent.shiftId === shift.id
      : isLegacyTimestampInShift(cancelEvent?.at || o.cancelledAt || o.createdAt);

    if (!belongs) continue;

    const refundTotal =
      typeof cancelEvent?.data?.refundTotal === 'number'
        ? Math.max(0, Math.round(cancelEvent.data.refundTotal))
        : Math.max(0, (o.cancelRefundAmount || 0) + (o.depositRefundedAmount || 0));
    const retainedAmount =
      Math.max(0, o.cancelRetainedAmount || 0) + Math.max(0, o.depositForfeitedAmount || 0);
    const reason =
      (typeof cancelEvent?.data?.cancelReason === 'string' && cancelEvent.data.cancelReason.trim()) ||
      o.cancelReason ||
      '—';

    rows.push({
      id: cancelEvent?.id || `cancel-${o.id}`,
      at: cancelEvent?.at || o.cancelledAt || o.createdAt,
      staffName: cancelEvent?.staffName || shift.staffName,
      orderId: o.id,
      orderNumber: o.orderNumber,
      action: 'Hủy đơn',
      amount: refundTotal,
      retainedAmount,
      method: o.cancelRefundMethod,
      reason,
    });
  }

  const orderMap = new Map(orders.map((o) => [o.id, o]));

  for (const tx of ledger) {
    if (tx.type !== 'order_refund') continue;
    const belongs = tx.shiftId
      ? tx.shiftId === shift.id
      : isLegacyTimestampInShift(tx.timestamp);
    if (!belongs) continue;

    const order = orderMap.get(tx.orderId);
    const matchedEvent = order?.events?.find(
      (ev) => ev.type === 'refunded' && ev.at === tx.timestamp
    );
    let reason =
      typeof matchedEvent?.data?.reason === 'string'
        ? matchedEvent.data.reason
        : '';
    if (!reason && tx.note) {
      const m = /^Hoàn tiền \((.+)\)$/.exec(tx.note.trim());
      reason = m ? m[1] : tx.note;
    }

    rows.push({
      id: tx.id,
      at: tx.timestamp,
      staffName: tx.staffName || matchedEvent?.staffName || shift.staffName,
      orderId: tx.orderId,
      orderNumber: tx.orderNumber,
      action: 'Hoàn tiền',
      amount: tx.amount,
      retainedAmount: 0,
      method: tx.method,
      reason: reason || '—',
    });
  }

  return rows.sort((a, b) => b.at.localeCompare(a.at));
}
