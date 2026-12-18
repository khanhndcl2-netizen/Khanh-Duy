import type {
  AoDaiProduct,
  CashShift,
  CashTransaction,
  DraftCart,
  GarmentUnit,
  Promotion,
  RentalOrder,
} from '../types/pos';
import { calcRentalDays, getTodayIso, toLocalIsoDate } from './format';
import { backfillCashTransactionsFromOrders } from './ledger';

export function datesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  if (!startA || !endA || !startB || !endB) return true;
  return startA <= endB && startB <= endA;
}

export function getBookedQuantityForRange(
  orders: RentalOrder[],
  productId: string,
  size: string,
  pickupDate: string,
  returnDate: string,
  excludeOrderId?: string
): number {
  const today = getTodayIso();
  let booked = 0;
  for (const order of orders) {
    if (excludeOrderId && order.id === excludeOrderId) continue;
    if (order.status !== 'deposited' && order.status !== 'renting') continue;
    // If order is currently out with customer and overdue, it's still occupied at least through today
    const effectiveReturn =
      order.status === 'renting' && order.returnDate < today ? today : order.returnDate;
    if (!datesOverlap(pickupDate, returnDate, order.pickupDate, effectiveReturn)) continue;
    for (const item of order.items) {
      if (item.productId === productId && item.size === size) {
        booked += item.quantity;
      }
    }
  }
  return booked;
}

export function getAvailableStockForSize(
  product: AoDaiProduct,
  size: string,
  units: GarmentUnit[],
  orders: RentalOrder[],
  pickupDate: string,
  returnDate: string,
  currentCartItems: { productId: string; size: string; quantity: number }[] = [],
  excludeOrderId?: string
): number {
  const sizeUnits = units.filter((u) => u.productId === product.id && u.size === size);
  const inCart = currentCartItems
    .filter((i) => i.productId === product.id && i.size === size)
    .reduce((sum, i) => sum + i.quantity, 0);

  if (sizeUnits.length > 0) {
    // Only units in 'available' or 'rented' (future free) can be considered; 'laundry' & 'maintenance' are strictly unavailable
    const eligibleCount = sizeUnits.filter(
      (u) => u.status === 'available' || u.status === 'rented'
    ).length;
    const booked = getBookedQuantityForRange(
      orders,
      product.id,
      size,
      pickupDate,
      returnDate,
      excludeOrderId
    );
    return Math.max(0, eligibleCount - booked - inCart);
  }

  const sizeEntry = product.sizes.find((s) => s.size === size);
  if (!sizeEntry) return 0;
  const booked = getBookedQuantityForRange(
    orders,
    product.id,
    size,
    pickupDate,
    returnDate,
    excludeOrderId
  );
  return Math.max(0, sizeEntry.stock - booked - inCart);
}

export function getProductUnitSummary(
  product: AoDaiProduct,
  units: GarmentUnit[],
  orders: RentalOrder[],
  pickupDate: string,
  returnDate: string,
  currentCartItems: { productId: string; size: string; quantity: number }[] = []
) {
  const prodUnits = units.filter((u) => u.productId === product.id);
  let available = 0;
  let total = 0;
  for (const s of product.sizes) {
    total += s.stock;
    available += getAvailableStockForSize(
      product,
      s.size,
      units,
      orders,
      pickupDate,
      returnDate,
      currentCartItems
    );
  }
  const laundryCount = prodUnits.filter((u) => u.status === 'laundry').length;
  const maintenanceCount = prodUnits.filter((u) => u.status === 'maintenance').length;
  const rentedNowCount = prodUnits.filter((u) => u.status === 'rented').length;
  return {
    available,
    total: prodUnits.length > 0 ? prodUnits.length : total,
    laundryCount,
    maintenanceCount,
    rentedNowCount,
  };
}

export function getSizeStatusBreakdown(
  product: AoDaiProduct,
  size: string,
  units: GarmentUnit[],
  orders: RentalOrder[],
  pickupDate: string,
  returnDate: string
) {
  const sizeUnits = units.filter((u) => u.productId === product.id && u.size === size);
  const availablePhysical = sizeUnits.filter((u) => u.status === 'available').length;
  const rented = sizeUnits.filter((u) => u.status === 'rented').length;
  const laundry = sizeUnits.filter((u) => u.status === 'laundry').length;
  const maintenance = sizeUnits.filter((u) => u.status === 'maintenance').length;
  const availableForDates = getAvailableStockForSize(
    product,
    size,
    units,
    orders,
    pickupDate,
    returnDate
  );
  return {
    total: sizeUnits.length,
    availablePhysical,
    rented,
    laundry,
    maintenance,
    availableForDates,
  };
}

export function getLineItemNetTotal(
  item: {
    unitPrice: number;
    extraDayFee: number;
    discountAmount: number;
    quantity: number;
    customTotalOverride?: number;
    baseDays?: number;
  },
  rentalDays: number
): number {
  if (typeof item.customTotalOverride === 'number') {
    return Math.max(0, item.customTotalOverride);
  }
  const baseDays =
    typeof item.baseDays === 'number' && Number.isFinite(item.baseDays) && item.baseDays >= 1
      ? Math.floor(item.baseDays)
      : 1;
  const extraDays = Math.max(0, rentalDays - baseDays);
  const baseLine = (item.unitPrice + extraDays * item.extraDayFee) * item.quantity;
  return Math.max(0, baseLine - item.discountAmount * item.quantity);
}

export function calculateCartFinancials(
  cart: DraftCart,
  promotions: Promotion[]
) {
  const rentalDays = calcRentalDays(cart.pickupDate, cart.returnDate);
  const extraDays = Math.max(0, rentalDays - 1);

  const subtotal = cart.items.reduce(
    (sum, item) => sum + getLineItemNetTotal(item, rentalDays),
    0
  );

  let promoDiscount = 0;
  let appliedPromoError = '';
  const trimmedCode = cart.promoCode.trim().toUpperCase();
  const today = getTodayIso();

  if (trimmedCode) {
    const found = promotions.find((p) => p.code.toUpperCase() === trimmedCode && p.active);
    if (!found) {
      appliedPromoError = 'Mã giảm giá không tồn tại hoặc đã tạm tắt.';
    } else if (found.validFrom && today < found.validFrom) {
      appliedPromoError = `Mã giảm giá chưa đến ngày áp dụng (${found.validFrom}).`;
    } else if (found.validTo && today > found.validTo) {
      appliedPromoError = `Mã giảm giá đã hết hạn (${found.validTo}).`;
    } else if (
      typeof found.usageLimit === 'number' &&
      found.usageLimit > 0 &&
      found.usedCount >= found.usageLimit
    ) {
      appliedPromoError = 'Mã giảm giá đã hết lượt sử dụng.';
    } else if (found.customerId && found.customerId !== cart.customerId) {
      appliedPromoError = 'Mã giảm giá này chỉ áp dụng riêng cho khách hàng được chỉ định.';
    } else if (subtotal < found.minOrderAmount) {
      appliedPromoError = `Đơn tối thiểu ${found.minOrderAmount.toLocaleString('vi-VN')} ₫ để áp mã.`;
    } else {
      const raw =
        found.type === 'percent'
          ? Math.round((subtotal * found.value) / 100)
          : found.value;
      promoDiscount =
        found.maxDiscount && found.maxDiscount > 0 ? Math.min(raw, found.maxDiscount) : raw;
    }
  }

  const discountTotal = Math.min(subtotal, promoDiscount + Math.max(0, cart.manualDiscount));
  const shippingFee = cart.isDeliveryLater ? Math.max(0, cart.shippingFee) : 0;
  const totalAmount = Math.max(0, subtotal - discountTotal + shippingFee);

  const validSplits =
    cart.isSplitPayment && Array.isArray(cart.paymentSplits)
      ? cart.paymentSplits.filter((s) => Math.max(0, s.amount) > 0)
      : [];

  const splitSum = validSplits.reduce((sum, s) => sum + Math.max(0, s.amount), 0);
  const splitCashAmount = validSplits
    .filter((s) => s.method === 'cash')
    .reduce((sum, s) => sum + Math.max(0, s.amount), 0);

  const rawPaidInput = cart.isSplitPayment ? splitSum : Math.max(0, cart.paidAmount);
  const paidAmount = Math.min(totalAmount, rawPaidInput);
  const remainingAmount = Math.max(0, totalAmount - paidAmount);
  const splitOverpaid = cart.isSplitPayment && splitSum > totalAmount;

  const cashTarget = cart.isSplitPayment ? splitCashAmount : paidAmount;
  const changeDue =
    (!cart.isSplitPayment &&
      cart.paymentMethod === 'cash' &&
      cart.cashReceived > cashTarget) ||
    (cart.isSplitPayment && splitCashAmount > 0 && cart.cashReceived > cashTarget)
      ? cart.cashReceived - cashTarget
      : 0;

  return {
    rentalDays,
    extraDays,
    subtotal,
    promoDiscount,
    discountTotal,
    shippingFee,
    totalAmount,
    paidAmount,
    rawPaidInput,
    splitCashAmount,
    splitOverpaid,
    remainingAmount,
    changeDue,
    appliedPromoError,
  };
}

export function calculateShiftCashMetrics(
  shift: CashShift,
  orders: RentalOrder[],
  allShifts: CashShift[] = [],
  cashTransactions?: CashTransaction[]
) {
  const startIso = shift.openedAt;
  const endIso = shift.closedAt ?? new Date().toISOString();

  // Exclude earlier closed shifts on the same day when matching legacy transactions without shiftId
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

  const isLegacyTimestampInShift = (ts: string): boolean => {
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

  const ledger =
    Array.isArray(cashTransactions) && cashTransactions.length > 0
      ? cashTransactions
      : backfillCashTransactionsFromOrders(orders);

  let cashRentalCollected = 0;
  let cashSecurityCollected = 0;
  let cashSecurityRefunded = 0;
  let cashCancelRefunded = 0;
  let cashOrderRefunded = 0;

  let transferCollected = 0;
  let transferRefunded = 0;
  let cardCollected = 0;
  let cardRefunded = 0;
  let ewalletCollected = 0;
  let ewalletRefunded = 0;

  const touchedOrderIds = new Set<string>();

  for (const o of orders) {
    if (isLegacyTimestampInShift(o.createdAt)) {
      touchedOrderIds.add(o.id);
    }
  }

  for (const tx of ledger) {
    const belongsToShift = tx.shiftId
      ? tx.shiftId === shift.id
      : isLegacyTimestampInShift(tx.timestamp);

    if (!belongsToShift) continue;

    touchedOrderIds.add(tx.orderId);

    if (tx.direction === 'internal') continue;

    if (tx.direction === 'in') {
      if (tx.method === 'cash') {
        if (tx.type === 'deposit_in') {
          cashSecurityCollected += tx.amount;
        } else {
          cashRentalCollected += tx.amount;
        }
      } else if (tx.method === 'transfer') {
        transferCollected += tx.amount;
      } else if (tx.method === 'card') {
        cardCollected += tx.amount;
      } else {
        ewalletCollected += tx.amount;
      }
    } else if (tx.direction === 'out') {
      if (tx.method === 'cash') {
        if (tx.type === 'deposit_refund') {
          cashSecurityRefunded += tx.amount;
        } else if (tx.type === 'cancel_refund') {
          cashCancelRefunded += tx.amount;
        } else if (tx.type === 'order_refund') {
          cashOrderRefunded += tx.amount;
        }
      } else if (tx.method === 'transfer') {
        transferRefunded += tx.amount;
      } else if (tx.method === 'card') {
        cardRefunded += tx.amount;
      } else {
        ewalletRefunded += tx.amount;
      }
    }
  }

  const netTransfer = transferCollected - transferRefunded;
  const netCard = cardCollected - cardRefunded;
  const netEwallet = ewalletCollected - ewalletRefunded;
  const cardOrWalletCollected = netCard + netEwallet;

  const totalCashIn = cashRentalCollected + cashSecurityCollected;
  const totalCashOut = cashSecurityRefunded + cashCancelRefunded + cashOrderRefunded;
  const totalAllMethods =
    totalCashIn - totalCashOut + netTransfer + netCard + netEwallet;

  const expectedClosingCash =
    shift.openingFloat +
    cashRentalCollected +
    cashSecurityCollected -
    cashSecurityRefunded -
    cashCancelRefunded -
    cashOrderRefunded;

  return {
    ordersCount: touchedOrderIds.size,
    cashRentalCollected,
    cashSecurityCollected,
    cashSecurityRefunded,
    cashCancelRefunded,
    cashOrderRefunded,
    transferCollected,
    transferRefunded,
    netTransfer,
    cardCollected,
    cardRefunded,
    netCard,
    ewalletCollected,
    ewalletRefunded,
    netEwallet,
    cardOrWalletCollected,
    totalAllMethods,
    expectedClosingCash,
  };
}
