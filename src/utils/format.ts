import type {
  CollateralType,
  GarmentUnitStatus,
  OrderStatus,
  PaymentMethod,
} from '../types/pos';
import { getVietnamDateIso } from './dailyBackup';

export function formatVnd(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('vi-VN').format(safe) + ' ₫';
}

export function formatDateVn(isoDate: string): string {
  if (!isoDate) return '—';
  const datePart = isoDate.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

const WEEKDAYS_VN = [
  'Chủ nhật',
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
];

const WEEKDAYS_SHORT_VN = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

export function formatWeekdayDateVn(isoOrDate: string): string {
  if (!isoOrDate) return '—';
  const datePart = toLocalIsoDate(isoOrDate);
  const d = new Date(`${datePart}T00:00:00`);
  if (Number.isNaN(d.getTime())) return formatDateVn(isoOrDate);
  const weekday = WEEKDAYS_VN[d.getDay()] ?? '';
  return `${weekday}, ${formatDateVn(datePart)}`;
}

export function formatShortWeekdayDateVn(isoOrDate: string): string {
  if (!isoOrDate) return '—';
  const datePart = toLocalIsoDate(isoOrDate);
  const d = new Date(`${datePart}T00:00:00`);
  if (Number.isNaN(d.getTime())) return formatDateVn(isoOrDate).slice(0, 5);
  const weekday = WEEKDAYS_SHORT_VN[d.getDay()] ?? '';
  return `${weekday}, ${formatDateVn(datePart).slice(0, 5)}`;
}

export function formatDateTimeVn(isoTimestamp: string): string {
  if (!isoTimestamp) return '—';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeHmVn(isoTimestamp: string): string {
  if (!isoTimestamp) return '—';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isSameVietnamDay(isoTimestamp?: string, now: Date = new Date()): boolean {
  if (!isoTimestamp) return false;
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return false;
  return getVietnamDateIso(parsed) === getVietnamDateIso(now);
}

export function formatDateTimeWeekdayVn(isoTimestamp: string): string {
  if (!isoTimestamp) return '—';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  const weekday = WEEKDAYS_VN[d.getDay()] ?? '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${weekday}, ${dd}/${mo}/${yyyy} · ${hh}:${mm}`;
}

export function getShopMonogram(shopName: string): string {
  const words = shopName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'EL';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  const tail = words.slice(-2);
  return `${tail[0][0] ?? ''}${tail[1][0] ?? ''}`.toUpperCase();
}

export function getTodayIso(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

export function toLocalIsoDate(isoOrDate: string): string {
  if (!isoOrDate) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate.slice(0, 10);
  const offsetMs = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 10);
}

export function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function calcRentalDays(pickupDate: string, returnDate: string): number {
  const start = new Date(`${pickupDate}T00:00:00`);
  const end = new Date(`${returnDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diff);
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'cash':
      return 'Tiền mặt';
    case 'transfer':
      return 'Chuyển khoản';
    case 'card':
      return 'Quẹt thẻ';
    case 'ewallet':
      return 'Ví điện tử';
  }
}

export function getCollateralLabel(type: CollateralType, cccdVerifiedNoDeposit?: boolean): string {
  if (type === 'cash_deposit' && !cccdVerifiedNoDeposit) {
    return 'Đã cọc';
  }
  return 'CCCD';
}

export function getUnitStatusLabel(status: GarmentUnitStatus): {
  label: string;
  tone: 'emerald' | 'blue' | 'amber' | 'red';
} {
  switch (status) {
    case 'available':
      return { label: 'Sẵn sàng cho thuê', tone: 'emerald' };
    case 'rented':
      return { label: 'Đang được thuê', tone: 'blue' };
    case 'laundry':
      return { label: 'Đang giặt', tone: 'amber' };
    case 'maintenance':
      return { label: 'Đang sửa', tone: 'red' };
  }
}

export function formatBankAccountLabel(bank: {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
}): string {
  return [bank.bankName, bank.accountNumber, bank.accountHolder]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' · ');
}

export function getOrderStatusInfo(order: {
  status: OrderStatus;
  returnDate: string;
  isDeliveryLater?: boolean;
}): { label: string; tone: 'amber' | 'blue' | 'emerald' | 'red' | 'slate' } {
  if (order.status === 'cancelled') {
    return { label: 'Đã hủy', tone: 'slate' };
  }
  if (order.status === 'returned') {
    return { label: 'Đã trả', tone: 'emerald' };
  }
  const today = getTodayIso();
  if (order.status === 'renting' && order.returnDate < today) {
    return { label: 'Quá hạn trả', tone: 'red' };
  }
  if (order.status === 'renting') {
    return { label: 'Đang thuê', tone: 'blue' };
  }
  if (order.isDeliveryLater) {
    return { label: 'Chờ giao tận nơi', tone: 'amber' };
  }
  return { label: 'Chờ khách lấy', tone: 'amber' };
}

export function getPaymentStatusInfo(order: {
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: OrderStatus;
}): { label: string; tone: 'emerald' | 'amber' | 'red' | 'slate' } {
  if (order.status === 'cancelled') {
    return { label: 'Đã hủy', tone: 'slate' };
  }
  if (order.remainingAmount <= 0 || order.paidAmount >= order.totalAmount) {
    return { label: 'Đã thanh toán', tone: 'emerald' };
  }
  if (order.paidAmount > 0) {
    return { label: 'Thanh toán một phần', tone: 'amber' };
  }
  return { label: 'Chưa thanh toán', tone: 'red' };
}

export function getPendingDeliveryStatus(
  order: {
    status: OrderStatus;
    pickupDate: string;
    isDeliveryLater?: boolean;
    deliveryDate?: string;
    deliveryTime?: string;
  },
  now = new Date()
): {
  isPending: boolean;
  expectedDate: string;
  expectedTime: string;
  isToday: boolean;
  isOverdue: boolean;
  isDue: boolean;
} {
  const isPending = order.status === 'deposited';
  const expectedDate =
    order.isDeliveryLater && order.deliveryDate
      ? order.deliveryDate
      : order.pickupDate;
  const expectedTime = order.isDeliveryLater ? (order.deliveryTime || '') : '';

  if (!isPending || !expectedDate) {
    return {
      isPending,
      expectedDate,
      expectedTime,
      isToday: false,
      isOverdue: false,
      isDue: false,
    };
  }

  const offsetMs = now.getTimezoneOffset() * 60000;
  const today = new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
  const currentHm = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  const isToday = expectedDate === today;
  const isOverdue =
    expectedDate < today ||
    (isToday && Boolean(expectedTime) && expectedTime <= currentHm);
  const isDue = isOverdue || isToday;

  return {
    isPending,
    expectedDate,
    expectedTime,
    isToday,
    isOverdue,
    isDue,
  };
}

export function compressImageToDataUrl(file: File, maxWidth = 720): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function normalizeSearchText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function compactSearchToken(value?: string | null): string {
  return normalizeSearchText(value).replace(/[^a-z0-9]/g, '');
}
