import type {
  CartItem,
  CashShift,
  GarmentUnit,
  OrderCounter,
  PaymentMethod,
  PosStoreData,
  RentalOrder,
} from '../types/pos';
import { getAvailableStockForSize, getBookedQuantityForRange } from './availability';
import { formatVnd, getTodayIso, isSameVietnamDay } from './format';
import { getOrderBaseTotal, getOrderHeldSecurityDeposit } from './ledger';

export function getNextOrderNumber(
  orders: RentalOrder[],
  orderCounter?: OrderCounter,
  todayIso = getTodayIso()
): { orderNumber: string; nextCounter: OrderCounter } {
  const ym = todayIso.replace(/-/g, '').slice(2, 6);
  const pattern = new RegExp(`^AD-${ym}-(\\d+)$`);
  let maxExisting = 0;
  for (const o of orders) {
    const m = pattern.exec(o.orderNumber || '');
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxExisting) {
        maxExisting = n;
      }
    }
  }
  const counterSeq =
    orderCounter && orderCounter.month === ym && Number.isFinite(orderCounter.seq)
      ? Math.max(0, Math.floor(orderCounter.seq))
      : 0;
  const nextSeq = Math.max(counterSeq, maxExisting) + 1;
  return {
    orderNumber: `AD-${ym}-${String(nextSeq).padStart(3, '0')}`,
    nextCounter: { month: ym, seq: nextSeq },
  };
}

export interface OrderRuleResult {
  ok: boolean;
  message?: string;
}

export interface CompleteOrderReturnRulePayload {
  shiftId?: string;
  lateFee: number;
  damageFee: number;
  depositSettlementMode: 'offset_deposit' | 'separate_refund';
  collectedAmount: number;
  refundDepositAmount: number;
}

export interface SettleOrderPaymentRulePayload {
  amount: number;
  method?: PaymentMethod;
  shiftId?: string;
}

export interface RescheduleOrderRulePayload {
  pickupDate: string;
  returnDate: string;
  deliveryDate?: string;
  deliveryTime?: string;
  rescheduleFee: number;
  reason: string;
  shiftId?: string;
}

export interface CancelOrderRulePayload {
  shiftId?: string;
  refundTotal?: number;
  cancelReason?: string;
  releaseTo?: 'available' | 'laundry';
}

export interface RefundOrderRulePayload {
  amount: number;
  method: PaymentMethod;
  bankLabel?: string;
  reason: string;
  shiftId?: string;
}

export interface ChangeOrderSizeRulePayload {
  lineId: string;
  newSize: string;
  reason: string;
  releaseTo?: 'available' | 'laundry';
  shiftId?: string;
}

export function getOrderCancelEligibility(
  order: RentalOrder,
  now: Date = new Date()
): { allowed: boolean; tooltip?: string } {
  if (order.status === 'deposited') {
    return { allowed: true };
  }
  if (order.status === 'renting') {
    if (isSameVietnamDay(order.handedOverAt, now)) {
      return { allowed: true };
    }
    return {
      allowed: false,
      tooltip: 'Đã giao từ hôm trước. Dùng Trả đồ, rồi Hoàn tiền nếu cần.',
    };
  }
  return { allowed: false };
}

export function validateOpenShift(
  shifts: CashShift[],
  shiftId?: string
): OrderRuleResult {
  if (!shiftId) {
    return { ok: false, message: 'Cần mở ca trước khi thu tiền.' };
  }
  const found = shifts.find((s) => s.id === shiftId && s.status === 'open');
  if (!found) {
    return { ok: false, message: 'Cần mở ca trước khi thu tiền.' };
  }
  return { ok: true };
}

function checkAvailableUnitsForItems(
  units: GarmentUnit[],
  items: CartItem[]
): OrderRuleResult {
  if (items.length === 0) {
    return { ok: false, message: 'Đơn hàng chưa có sản phẩm nào.' };
  }

  const availableByKey = new Map<string, number>();
  for (const unit of units) {
    if (unit.status !== 'available') continue;
    const key = `${unit.productId}::${unit.size}`;
    availableByKey.set(key, (availableByKey.get(key) ?? 0) + 1);
  }

  for (const item of items) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      return { ok: false, message: 'Số lượng sản phẩm trong đơn không hợp lệ.' };
    }
    const key = `${item.productId}::${item.size}`;
    const availableCount = availableByKey.get(key) ?? 0;
    if (availableCount < item.quantity) {
      return {
        ok: false,
        message: `Chưa đủ áo sẵn sàng cho ${item.name} size ${item.size}. Còn ${availableCount} chiếc.`,
      };
    }
    availableByKey.set(key, availableCount - item.quantity);
  }

  return { ok: true };
}

export function validateHandoverOrder(
  store: Pick<PosStoreData, 'orders' | 'units'>,
  orderId: string
): OrderRuleResult {
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) {
    return { ok: false, message: 'Không tìm thấy đơn hàng.' };
  }
  if (order.status !== 'deposited') {
    return {
      ok: false,
      message: 'Chỉ có thể giao đồ khi đơn đang ở trạng thái chờ lấy / giao.',
    };
  }
  return checkAvailableUnitsForItems(store.units, order.items);
}

export function validateAddOrder(
  store: Pick<PosStoreData, 'orders' | 'units' | 'shifts'>,
  order: RentalOrder,
  shiftId: string
): OrderRuleResult {
  const shiftCheck = validateOpenShift(store.shifts, shiftId);
  if (!shiftCheck.ok) {
    return shiftCheck;
  }
  if (store.orders.some((o) => o.id === order.id)) {
    return { ok: false, message: 'Đơn hàng này đã tồn tại.' };
  }
  if (order.items.length === 0) {
    return { ok: false, message: 'Vui lòng chọn ít nhất 1 sản phẩm vào đơn.' };
  }
  const today = getTodayIso();
  if (order.isDeliveryLater || order.pickupDate > today) {
    if (!order.customerId || !order.customerPhone || !order.customerPhone.trim()) {
      return {
        ok: false,
        message:
          'Đơn giao tận nơi hoặc ngày nhận sau hôm nay bắt buộc chọn khách hàng có số điện thoại (không áp dụng Khách lẻ).',
      };
    }
  }
  if (
    !order.cccdVerifiedNoDeposit &&
    order.collateralType === 'cash_deposit' &&
    (!Number.isFinite(order.securityDeposit) || order.securityDeposit <= 0)
  ) {
    return {
      ok: false,
      message: 'Khi chọn Thu tiền cọc, số tiền cọc phải lớn hơn 0.',
    };
  }
  if (order.status === 'renting') {
    return checkAvailableUnitsForItems(store.units, order.items);
  }
  return { ok: true };
}

export function validateRescheduleOrder(
  store: Pick<PosStoreData, 'orders' | 'units' | 'products'>,
  orderId: string,
  payload: RescheduleOrderRulePayload
): OrderRuleResult {
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) {
    return { ok: false, message: 'Không tìm thấy đơn hàng.' };
  }
  if (order.status !== 'deposited') {
    return {
      ok: false,
      message: 'Chỉ có thể dời lịch khi đơn đang ở trạng thái chờ lấy / giao.',
    };
  }
  if (!payload.pickupDate || !payload.returnDate) {
    return { ok: false, message: 'Vui lòng chọn đầy đủ ngày nhận và ngày trả đồ.' };
  }
  if (payload.returnDate < payload.pickupDate) {
    return { ok: false, message: 'Ngày trả đồ không được trước ngày nhận đồ.' };
  }
  if (order.isDeliveryLater && payload.deliveryDate !== undefined && !payload.deliveryDate) {
    return { ok: false, message: 'Vui lòng chọn ngày hẹn giao cho đơn giao tận nơi.' };
  }
  if (!Number.isFinite(payload.rescheduleFee) || payload.rescheduleFee < 0) {
    return { ok: false, message: 'Phí dời lịch không hợp lệ.' };
  }

  const usedItems: { productId: string; size: string; quantity: number }[] = [];
  for (const item of order.items) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      return { ok: false, message: 'Số lượng sản phẩm trong đơn không hợp lệ.' };
    }
    const product = store.products.find((p) => p.id === item.productId);
    let available = 0;
    if (product) {
      available = getAvailableStockForSize(
        product,
        item.size,
        store.units,
        store.orders,
        payload.pickupDate,
        payload.returnDate,
        usedItems,
        order.id
      );
    } else {
      const sizeUnits = store.units.filter(
        (u) =>
          u.productId === item.productId &&
          u.size === item.size &&
          (u.status === 'available' || u.status === 'rented')
      ).length;
      const booked = getBookedQuantityForRange(
        store.orders,
        item.productId,
        item.size,
        payload.pickupDate,
        payload.returnDate,
        order.id
      );
      const alreadyUsed = usedItems
        .filter((u) => u.productId === item.productId && u.size === item.size)
        .reduce((sum, u) => sum + u.quantity, 0);
      available = Math.max(0, sizeUnits - booked - alreadyUsed);
    }

    if (item.quantity > available) {
      return {
        ok: false,
        message: `Chưa đủ áo sẵn sàng cho ${item.name} size ${item.size} trong lịch mới. Còn ${available} chiếc.`,
      };
    }

    usedItems.push({
      productId: item.productId,
      size: item.size,
      quantity: item.quantity,
    });
  }

  return { ok: true };
}

export function validateCompleteOrderReturn(
  store: Pick<PosStoreData, 'orders' | 'shifts'>,
  orderId: string,
  payload: CompleteOrderReturnRulePayload
): OrderRuleResult {
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) {
    return { ok: false, message: 'Không tìm thấy đơn hàng.' };
  }
  if (order.status !== 'renting') {
    return {
      ok: false,
      message: 'Chỉ có thể nhận lại đồ khi đơn đang ở trạng thái đang thuê.',
    };
  }

  const lateFee = Math.max(0, Math.round(payload.lateFee || 0));
  const damageFee = Math.max(0, Math.round(payload.damageFee || 0));
  const heldDeposit = getOrderHeldSecurityDeposit(order);
  const baseTotal = getOrderBaseTotal(order);
  const finalTotal = baseTotal + lateFee + damageFee;
  const totalDueBefore = Math.max(0, finalTotal - order.paidAmount);
  const offsetAmount =
    payload.depositSettlementMode === 'offset_deposit' && heldDeposit > 0
      ? Math.min(heldDeposit, totalDueBefore)
      : 0;
  const remainingAfterOffset = Math.max(0, totalDueBefore - offsetAmount);
  const actualCollected = Math.min(
    remainingAfterOffset,
    Math.max(0, Math.round(payload.collectedAmount || 0))
  );
  const maxRefundableDeposit = Math.max(0, heldDeposit - offsetAmount);
  const actualRefundDeposit = Math.min(
    maxRefundableDeposit,
    Math.max(0, Math.round(payload.refundDepositAmount || 0))
  );

  const hasMoneyMovement =
    actualCollected > 0 ||
    actualRefundDeposit > 0 ||
    offsetAmount > 0 ||
    lateFee > 0 ||
    damageFee > 0;

  if (hasMoneyMovement || payload.shiftId !== undefined) {
    const shiftCheck = validateOpenShift(store.shifts, payload.shiftId);
    if (!shiftCheck.ok) {
      return {
        ok: false,
        message:
          actualRefundDeposit > 0 && actualCollected === 0
            ? 'Cần mở ca trước khi trả tiền cho khách.'
            : actualCollected > 0
            ? 'Cần mở ca trước khi thu tiền.'
            : 'Cần mở ca trước khi nhận lại đồ.',
      };
    }
  }

  return { ok: true };
}

export function validateCancelOrder(
  store: Pick<PosStoreData, 'orders' | 'shifts'>,
  orderId: string,
  shiftIdOrPayload?: string | CancelOrderRulePayload
): OrderRuleResult {
  const payload: CancelOrderRulePayload =
    typeof shiftIdOrPayload === 'string' || shiftIdOrPayload === undefined
      ? { shiftId: shiftIdOrPayload }
      : shiftIdOrPayload;

  const order = store.orders.find((o) => o.id === orderId);
  if (!order) {
    return { ok: false, message: 'Không tìm thấy đơn hàng.' };
  }
  if (order.status === 'renting') {
    if (!isSameVietnamDay(order.handedOverAt)) {
      return {
        ok: false,
        message: 'Đã giao từ hôm trước. Dùng Trả đồ, rồi Hoàn tiền nếu cần.',
      };
    }
  } else if (order.status !== 'deposited') {
    return {
      ok: false,
      message: 'Chỉ có thể hủy đơn chờ lấy / giao hoặc đơn vừa giao trong hôm nay.',
    };
  }

  if (
    payload.releaseTo !== undefined &&
    payload.releaseTo !== 'available' &&
    payload.releaseTo !== 'laundry'
  ) {
    return { ok: false, message: 'Trạng thái áo sau khi hủy không hợp lệ.' };
  }

  const paid = Math.max(0, Math.round(order.paidAmount || 0));
  const held = Math.max(0, Math.round(getOrderHeldSecurityDeposit(order)));
  const maxRefund = paid + held;

  const shiftCheck = validateOpenShift(store.shifts, payload.shiftId);
  if (!shiftCheck.ok) {
    const willRefund =
      typeof payload.refundTotal === 'number'
        ? payload.refundTotal > 0
        : maxRefund > 0;
    return {
      ok: false,
      message: willRefund
        ? 'Cần mở ca trước khi trả tiền cho khách.'
        : 'Cần mở ca trước khi hủy đơn.',
    };
  }

  if (typeof payload.refundTotal === 'number') {
    if (
      !Number.isFinite(payload.refundTotal) ||
      payload.refundTotal < 0 ||
      payload.refundTotal > maxRefund
    ) {
      return {
        ok: false,
        message: `Số tiền hoàn lại phải từ 0 đến ${formatVnd(maxRefund)}.`,
      };
    }
  }

  if (payload.cancelReason !== undefined && !payload.cancelReason.trim()) {
    return { ok: false, message: 'Vui lòng nhập hoặc chọn lý do hủy đơn.' };
  }

  return { ok: true };
}

export function validateRefundOrder(
  store: Pick<PosStoreData, 'orders' | 'shifts'>,
  orderId: string,
  payload: RefundOrderRulePayload
): OrderRuleResult {
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) {
    return { ok: false, message: 'Không tìm thấy đơn hàng.' };
  }
  if (
    order.status !== 'deposited' &&
    order.status !== 'renting' &&
    order.status !== 'returned'
  ) {
    return { ok: false, message: 'Không thể hoàn tiền cho đơn đã hủy.' };
  }

  const shiftCheck = validateOpenShift(store.shifts, payload.shiftId);
  if (!shiftCheck.ok) {
    return { ok: false, message: 'Cần mở ca trước khi hoàn tiền cho khách.' };
  }

  const paid = Math.max(0, Math.round(order.paidAmount || 0));
  const alreadyRefunded = Math.max(0, Math.round(order.refundedAmount || 0));
  const maxRefundable = Math.max(0, paid - alreadyRefunded);

  if (maxRefundable <= 0) {
    return { ok: false, message: 'Đơn này chưa thu tiền hoặc đã hoàn hết số đã thu.' };
  }

  if (!Number.isFinite(payload.amount) || Math.round(payload.amount) <= 0) {
    return { ok: false, message: 'Số tiền hoàn phải lớn hơn 0.' };
  }

  if (Math.round(payload.amount) > maxRefundable) {
    return {
      ok: false,
      message: `Số tiền hoàn không được vượt quá số đã thu thực (${formatVnd(maxRefundable)}).`,
    };
  }

  if (!payload.reason || !payload.reason.trim()) {
    return { ok: false, message: 'Vui lòng chọn hoặc nhập lý do hoàn tiền.' };
  }

  return { ok: true };
}

export function validateChangeOrderSize(
  store: Pick<PosStoreData, 'orders' | 'units' | 'products' | 'shifts'>,
  orderId: string,
  payload: ChangeOrderSizeRulePayload
): OrderRuleResult {
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) {
    return { ok: false, message: 'Không tìm thấy đơn hàng.' };
  }
  if (order.status !== 'deposited' && order.status !== 'renting') {
    return {
      ok: false,
      message: 'Chỉ có thể đổi size khi đơn đang chờ lấy / giao hoặc đang thuê.',
    };
  }

  const shiftCheck = validateOpenShift(store.shifts, payload.shiftId);
  if (!shiftCheck.ok) {
    return { ok: false, message: 'Cần mở ca trước khi đổi size.' };
  }

  const item = order.items.find((i) => i.lineId === payload.lineId);
  if (!item) {
    return { ok: false, message: 'Không tìm thấy dòng áo cần đổi size.' };
  }

  const newSize = (payload.newSize || '').trim();
  if (!newSize) {
    return { ok: false, message: 'Vui lòng chọn size mới.' };
  }
  if (newSize === item.size) {
    return { ok: false, message: 'Size mới phải khác size hiện tại.' };
  }

  const product = store.products.find((p) => p.id === item.productId);
  if (product && !product.sizes.some((s) => s.size === newSize)) {
    return { ok: false, message: `Mẫu ${item.name} không có size ${newSize}.` };
  }

  if (
    payload.releaseTo !== undefined &&
    payload.releaseTo !== 'available' &&
    payload.releaseTo !== 'laundry'
  ) {
    return { ok: false, message: 'Trạng thái áo cũ không hợp lệ.' };
  }

  if (!payload.reason || !payload.reason.trim()) {
    return { ok: false, message: 'Vui lòng chọn hoặc nhập lý do đổi size.' };
  }

  if (order.status === 'deposited') {
    const otherLinesSameSize = order.items.filter(
      (i) => i.lineId !== item.lineId && i.productId === item.productId && i.size === newSize
    );
    let available = 0;
    if (product) {
      available = getAvailableStockForSize(
        product,
        newSize,
        store.units,
        store.orders,
        order.pickupDate,
        order.returnDate,
        otherLinesSameSize,
        order.id
      );
    } else {
      const sizeUnits = store.units.filter(
        (u) =>
          u.productId === item.productId &&
          u.size === newSize &&
          (u.status === 'available' || u.status === 'rented')
      ).length;
      const booked = getBookedQuantityForRange(
        store.orders,
        item.productId,
        newSize,
        order.pickupDate,
        order.returnDate,
        order.id
      );
      const alreadyInOrder = otherLinesSameSize.reduce((sum, i) => sum + i.quantity, 0);
      available = Math.max(0, sizeUnits - booked - alreadyInOrder);
    }

    if (item.quantity > available) {
      return {
        ok: false,
        message: `Không đủ áo ${item.name} size ${newSize} trong lịch thuê của đơn (cần ${item.quantity}, còn trống ${available}).`,
      };
    }
  } else {
    const availableUnits = store.units.filter(
      (u) =>
        u.productId === item.productId &&
        u.size === newSize &&
        u.status === 'available'
    );
    if (availableUnits.length < item.quantity) {
      return {
        ok: false,
        message: `Không đủ áo ${item.name} size ${newSize} sẵn sàng tại tiệm (cần ${item.quantity}, hiện có ${availableUnits.length}).`,
      };
    }
  }

  return { ok: true };
}

export function validateSettleOrderPayment(
  store: Pick<PosStoreData, 'orders' | 'shifts'>,
  orderId: string,
  payload: SettleOrderPaymentRulePayload
): OrderRuleResult {
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) {
    return { ok: false, message: 'Không tìm thấy đơn hàng.' };
  }
  if (order.status === 'cancelled') {
    return { ok: false, message: 'Không thể thu tiền cho đơn đã hủy.' };
  }

  const shiftCheck = validateOpenShift(store.shifts, payload.shiftId);
  if (!shiftCheck.ok) {
    return shiftCheck;
  }

  if (!Number.isFinite(payload.amount) || payload.amount <= 0) {
    return { ok: false, message: 'Số tiền thu phải lớn hơn 0.' };
  }
  if (order.remainingAmount <= 0) {
    return { ok: false, message: 'Đơn hàng này đã thanh toán đủ.' };
  }
  if (payload.amount > order.remainingAmount) {
    return {
      ok: false,
      message: `Số tiền thu không được vượt quá phần còn thiếu (${formatVnd(
        order.remainingAmount
      )}).`,
    };
  }

  return { ok: true };
}

export function classifySettlePaymentParts(
  order: RentalOrder,
  payAmt: number
): { rentalAmount: number; feeAmount: number } {
  const safePay = Math.max(0, Math.round(payAmt));
  if (safePay <= 0) {
    return { rentalAmount: 0, feeAmount: 0 };
  }
  if (order.status !== 'returned') {
    return { rentalAmount: safePay, feeAmount: 0 };
  }
  const totalFees = Math.max(0, (order.lateFee || 0) + (order.damageFee || 0));
  if (totalFees <= 0) {
    return { rentalAmount: safePay, feeAmount: 0 };
  }
  const baseTotal = getOrderBaseTotal(order);
  const unpaidRental = Math.max(0, baseTotal - order.paidAmount);
  const rentalAmount = Math.min(unpaidRental, safePay);
  const feeAmount = Math.max(0, safePay - rentalAmount);
  return { rentalAmount, feeAmount };
}

export function validateCloseShift(
  store: Pick<PosStoreData, 'shifts'>,
  shiftId: string,
  actualClosingCash: number
): OrderRuleResult {
  const shift = store.shifts.find((s) => s.id === shiftId);
  if (!shift) {
    return { ok: false, message: 'Không tìm thấy ca làm việc.' };
  }
  if (shift.status !== 'open') {
    return { ok: false, message: 'Ca làm việc này đã được đóng trước đó.' };
  }
  if (!Number.isFinite(actualClosingCash) || actualClosingCash < 0) {
    return { ok: false, message: 'Số tiền đếm được cuối ca không hợp lệ.' };
  }
  return { ok: true };
}
