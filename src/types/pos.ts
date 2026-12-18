export const DEFAULT_PRODUCT_CATEGORIES: string[] = [
  'Áo Dài Cưới',
  'Áo Dài Truyền Thống',
  'Áo Dài Cách Tân',
  'Áo Dài Nam',
  'Phụ Kiện & Khăn Đóng',
];

export type ProductCategory = string;

export type PaymentMethod = 'cash' | 'transfer' | 'card' | 'ewallet';

export type CollateralType = 'cash_deposit' | 'none';

export type OrderStatus = 'deposited' | 'renting' | 'returned' | 'cancelled';

export type GarmentUnitStatus = 'available' | 'rented' | 'laundry' | 'maintenance';

export type ReceiptTemplateStyle = 'classic' | 'coquette_ribbon' | 'atelier_editorial';

export type ReceiptTitleFont = 'script' | 'serif' | 'sans';

export interface ReceiptDesignConfig {
  template: ReceiptTemplateStyle;
  accentColor: string;
  paperTint: string;
  titleFont: ReceiptTitleFont;
  receiptTitle: string;
  receiptSubtitle: string;
  barcodeCaption: string;
  showCornerBows: boolean;
  showDashedFrame: boolean;
  showBarcode: boolean;
  showPaymentHearts: boolean;
  showBankInfo: boolean;
  logoImage?: string;
}

export interface ProductSizeStock {
  size: string;
  stock: number;
}

export interface AoDaiProduct {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  category: string;
  sizes: ProductSizeStock[];
  rentalPrice3Days: number;
  extraDayFee: number;
  replacementValue: number;
  securityDeposit: number;
  image: string;
  fabric: string;
  notes?: string;
}

export interface GarmentUnit {
  id: string;
  productId: string;
  unitCode: string;
  size: string;
  status: GarmentUnitStatus;
  currentOrderId?: string;
  laundryNote?: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  cccd: string;
  cccdImage?: string;
  address: string;
  measurementsNote: string;
  createdAt: string;
}

export interface Promotion {
  id: string;
  code: string;
  name: string;
  type: 'percent' | 'fixed';
  value: number;
  maxDiscount?: number;
  minOrderAmount: number;
  validFrom?: string;
  validTo?: string;
  usageLimit?: number;
  usedCount: number;
  customerId?: string | null;
  active: boolean;
}

export interface CartItem {
  lineId: string;
  productId: string;
  sku: string;
  name: string;
  size: string;
  quantity: number;
  originalPrice: number;
  unitPrice: number;
  customTotalOverride?: number;
  discountAmount: number;
  extraDayFee: number;
  baseDays?: number;
  itemNote: string;
  image: string;
  assignedUnitIds?: string[];
}

export interface BankAccount {
  id: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  isDefault?: boolean;
}

export interface PaymentSplitLine {
  id: string;
  method: PaymentMethod;
  amount: number;
  bankAccountId?: string;
}

export interface DraftCart {
  id: string;
  label: string;
  customerId: string | null;
  pickupDate: string;
  returnDate: string;
  items: CartItem[];
  promoCode: string;
  manualDiscount: number;
  cccdVerifiedNoDeposit: boolean;
  collateralType: CollateralType;
  collateralNote: string;
  securityDeposit: number;
  depositManuallyEdited?: boolean;
  depositMethod?: PaymentMethod;
  depositBankId?: string;
  isDeliveryLater: boolean;
  deliveryDate: string;
  deliveryTime: string;
  shippingAddress: string;
  shippingFee: number;
  orderNote: string;
  paymentMethod: PaymentMethod;
  selectedBankId: string;
  paidAmount: number;
  cashReceived: number;
  isSplitPayment?: boolean;
  paymentSplits?: PaymentSplitLine[];
}

export type OrderEventType =
  | 'created'
  | 'handed_over'
  | 'payment'
  | 'rescheduled'
  | 'returned'
  | 'cancelled'
  | 'refunded'
  | 'size_changed';

export interface OrderEvent {
  id: string;
  at: string;
  type: OrderEventType;
  staffName?: string;
  shiftId?: string;
  note?: string;
  data?: Record<string, unknown>;
}

export interface PaymentRecord {
  id: string;
  shiftId?: string;
  staffName?: string;
  category?: 'rental' | 'fee' | 'deposit_offset';
  amount: number;
  method: PaymentMethod;
  bankAccountId?: string;
  bankLabel?: string;
  note: string;
  timestamp: string;
}

export type CashTransactionType =
  | 'rental_in'
  | 'fee_in'
  | 'deposit_in'
  | 'deposit_refund'
  | 'deposit_offset'
  | 'cancel_refund'
  | 'deposit_forfeit'
  | 'order_refund';

export type CashTransactionDirection = 'in' | 'out' | 'internal';

export interface CashTransaction {
  id: string;
  shiftId?: string;
  staffName?: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  type: CashTransactionType;
  direction: CashTransactionDirection;
  amount: number;
  method: PaymentMethod;
  bankAccountId?: string;
  bankLabel?: string;
  note: string;
  timestamp: string;
}

export interface RentalOrder {
  id: string;
  orderNumber: string;
  createdAt: string;
  status: OrderStatus;
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  customerCccd: string;
  pickupDate: string;
  returnDate: string;
  handedOverAt?: string;
  actualReturnedAt?: string;
  rentalDays: number;
  items: CartItem[];
  subtotal: number;
  discountTotal: number;
  promoCodeUsed?: string;
  shippingFee: number;
  rescheduleFee?: number;
  baseTotalAmount?: number;
  totalAmount: number;
  paidAmount: number;
  refundedAmount?: number;
  remainingAmount: number;
  securityDeposit: number;
  depositMethod?: PaymentMethod;
  depositBankId?: string;
  depositBankLabel?: string;
  cccdVerifiedNoDeposit?: boolean;
  collateralType: CollateralType;
  collateralNote: string;
  lateFee: number;
  damageFee: number;
  feeAssessedAt?: string;
  depositRefunded: boolean;
  depositRefundedAmount?: number;
  depositRefundMethod?: PaymentMethod;
  depositRefundBankLabel?: string;
  depositOffsetAmount?: number;
  depositSettlementMode?: 'offset_deposit' | 'separate_refund';
  cancelledAt?: string;
  cancelRefundAmount?: number;
  cancelRefundMethod?: PaymentMethod;
  cancelRetainedAmount?: number;
  depositForfeitedAmount?: number;
  cancelReason?: string;
  isDeliveryLater: boolean;
  deliveryDate?: string;
  deliveryTime?: string;
  shippingAddress: string;
  orderNote: string;
  paymentHistory: PaymentRecord[];
  events?: OrderEvent[];
}

export interface CashShift {
  id: string;
  date: string;
  staffName: string;
  openedAt: string;
  closedAt?: string;
  status: 'open' | 'closed';
  openingFloat: number;
  actualClosingCash?: number;
  expectedClosingCash?: number;
  discrepancy?: number;
  closeNote?: string;
}

export interface ShopSettings {
  shopName: string;
  phone: string;
  address: string;
  bankInfo: string;
  bankAccounts: BankAccount[];
  defaultRentalDays: number;
  allowPriceEdit: boolean;
  autoPrintReceipt: boolean;
  allowTempBill: boolean;
  receiptFooterNote: string;
  receiptDesign?: ReceiptDesignConfig;
}

export interface OrderCounter {
  month: string;
  seq: number;
}

export interface PosStoreData {
  products: AoDaiProduct[];
  categories?: string[];
  units: GarmentUnit[];
  customers: Customer[];
  promotions: Promotion[];
  orders: RentalOrder[];
  orderCounter?: OrderCounter;
  shifts: CashShift[];
  cashTransactions?: CashTransaction[];
  settings: ShopSettings;
}
