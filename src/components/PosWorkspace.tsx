import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Barcode,
  Camera,
  ClipboardText,
  Clock,
  Dress,
  LockKey,
  LockKeyOpen,
  MagnifyingGlass,
  MapPin,
  Minus,
  Package,
  Plus,
  Printer,
  Tag,
  Trash,
  Truck,
  UserPlus,
  Warning,
  X,
} from '@phosphor-icons/react';
import {
  DEFAULT_PRODUCT_CATEGORIES,
  type AoDaiProduct,
  type CashShift,
  type CollateralType,
  type Customer,
  type DraftCart,
  type PaymentMethod,
  type PosStoreData,
  type ProductCategory,
  type RentalOrder,
} from '../types/pos';
import {
  calculateCartFinancials,
  getAvailableStockForSize,
  getLineItemNetTotal,
  getProductUnitSummary,
} from '../utils/availability';
import {
  addDaysIso,
  compactSearchToken,
  compressImageToDataUrl,
  formatDateVn,
  formatVnd,
  formatWeekdayDateVn,
  getPendingDeliveryStatus,
  getTodayIso,
  normalizeSearchText,
} from '../utils/format';
import {
  getNextOrderNumber,
  validateAddOrder,
} from '../utils/orderRules';
import { QuickCustomerModal } from './QuickCustomerModal';
import { ReceiptModal } from './ReceiptModal';
import { RentalDatePicker } from './RentalDatePicker';

const DRAFT_CARTS_KEY = 'emlua_pos_draft_carts_v1';

function createEmptyCart(
  index: number,
  defaultDays: number,
  defaultBankId = ''
): DraftCart {
  const today = getTodayIso();
  return {
    id: `cart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: `Đơn #${index}`,
    customerId: null,
    pickupDate: today,
    returnDate: addDaysIso(today, Math.max(0, defaultDays - 1)),
    items: [],
    promoCode: '',
    manualDiscount: 0,
    cccdVerifiedNoDeposit: true,
    collateralType: 'none',
    collateralNote: '',
    securityDeposit: 0,
    depositManuallyEdited: false,
    depositMethod: 'cash',
    depositBankId: defaultBankId,
    isDeliveryLater: false,
    deliveryDate: today,
    deliveryTime: '09:00',
    shippingAddress: '',
    shippingFee: 0,
    orderNote: '',
    paymentMethod: 'cash',
    selectedBankId: defaultBankId,
    paidAmount: 0,
    cashReceived: 0,
    isSplitPayment: false,
    paymentSplits: [],
  };
}

function hasDraftCartData(cart: DraftCart): boolean {
  if (cart.items.length > 0) return true;
  if (cart.customerId !== null) return true;
  if (cart.promoCode.trim().length > 0) return true;
  if (cart.manualDiscount > 0) return true;
  if (cart.securityDeposit > 0) return true;
  if (cart.collateralNote.trim().length > 0) return true;
  if (cart.isDeliveryLater) return true;
  if (cart.shippingAddress.trim().length > 0) return true;
  if (cart.shippingFee > 0) return true;
  if (cart.orderNote.trim().length > 0) return true;
  if (cart.paidAmount > 0) return true;
  if (cart.cashReceived > 0) return true;
  if (
    cart.isSplitPayment &&
    Array.isArray(cart.paymentSplits) &&
    cart.paymentSplits.some((s) => s.amount > 0)
  ) {
    return true;
  }
  return false;
}

interface PosWorkspaceProps {
  store: PosStoreData;
  activeShift: CashShift | null;
  initialCustomerId?: string | null;
  onConsumeInitialCustomer?: () => void;
  onOpenShiftClick: () => void;
  onCreateOrder: (order: RentalOrder, shiftId: string) => void;
  onSaveCustomer: (customer: Customer) => void;
  onUpdateCustomer: (customer: Customer) => void;
  onOpenOrder: (orderId: string) => void;
  onRequestHandoverOrder: (orderId: string) => void;
}

export function PosWorkspace({
  store,
  activeShift,
  initialCustomerId,
  onConsumeInitialCustomer,
  onOpenShiftClick,
  onCreateOrder,
  onSaveCustomer,
  onUpdateCustomer,
  onOpenOrder,
  onRequestHandoverOrder,
}: PosWorkspaceProps) {
  const defaultBank = useMemo(
    () =>
      store.settings.bankAccounts.find((b) => b.isDefault) ??
      store.settings.bankAccounts[0] ??
      null,
    [store.settings.bankAccounts]
  );

  const [carts, setCarts] = useState<DraftCart[]>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_CARTS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { carts?: DraftCart[] };
        if (Array.isArray(parsed?.carts) && parsed.carts.length > 0) {
          return parsed.carts.map((c) => {
            const rawCollateral = c.collateralType as string | undefined;
            const normalizedCollateral: CollateralType =
              rawCollateral === 'cash_deposit' ? 'cash_deposit' : 'none';
            return {
              ...createEmptyCart(1, store.settings.defaultRentalDays, defaultBank?.id ?? ''),
              ...c,
              collateralType: normalizedCollateral,
              securityDeposit:
                typeof c.securityDeposit === 'number' && Number.isFinite(c.securityDeposit)
                  ? Math.max(0, c.securityDeposit)
                  : 0,
              deliveryDate: c.deliveryDate || c.pickupDate || getTodayIso(),
              deliveryTime: c.deliveryTime || '09:00',
              selectedBankId: c.selectedBankId || defaultBank?.id || '',
              depositMethod: c.depositMethod || 'cash',
              depositBankId: c.depositBankId || defaultBank?.id || '',
              isSplitPayment: Boolean(c.isSplitPayment),
              paymentSplits: Array.isArray(c.paymentSplits) ? c.paymentSplits : [],
            };
          });
        }
      }
    } catch {
      // ignore draft cart storage errors
    }
    return [
      createEmptyCart(1, store.settings.defaultRentalDays, defaultBank?.id ?? ''),
    ];
  });
  const [activeCartId, setActiveCartId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_CARTS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { activeCartId?: string };
        if (parsed?.activeCartId && carts.some((c) => c.id === parsed.activeCartId)) {
          return parsed.activeCartId;
        }
      }
    } catch {
      // ignore
    }
    return carts[0].id;
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_CARTS_KEY,
        JSON.stringify({ carts, activeCartId })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [carts, activeCartId]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory>('Tất cả');
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [openOptionPanel, setOpenOptionPanel] = useState<
    'delivery' | 'promo' | 'note' | null
  >(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [zoomCccdImage, setZoomCccdImage] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<{
    text: string;
    type: 'success' | 'error';
  } | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<{
    order: RentalOrder;
    isTemp: boolean;
  } | null>(null);
  const [clockTick, setClockTick] = useState(0);
  const [showDueBadgePopover, setShowDueBadgePopover] = useState(false);
  const [pendingCloseCartId, setPendingCloseCartId] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setClockTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);

  const duePendingOrders = useMemo(() => {
    void clockTick;
    const now = new Date();
    return store.orders
      .map((order) => ({
        order,
        delivery: getPendingDeliveryStatus(order, now),
      }))
      .filter((entry) => entry.order.status === 'deposited' && entry.delivery.isDue)
      .sort((a, b) => {
        if (a.delivery.isOverdue !== b.delivery.isOverdue) {
          return a.delivery.isOverdue ? -1 : 1;
        }
        return `${a.delivery.expectedDate} ${a.delivery.expectedTime}`.localeCompare(
          `${b.delivery.expectedDate} ${b.delivery.expectedTime}`
        );
      });
  }, [store.orders, clockTick]);

  const overduePendingCount = useMemo(
    () => duePendingOrders.filter((d) => d.delivery.isOverdue).length,
    [duePendingOrders]
  );

  const productSearchRef = useRef<HTMLInputElement>(null);
  const customerSearchRef = useRef<HTMLInputElement>(null);
  const cccdUploadRef = useRef<HTMLInputElement>(null);

  const activeCart = useMemo(
    () => carts.find((c) => c.id === activeCartId) ?? carts[0],
    [carts, activeCartId]
  );

  const pendingCloseCart = useMemo(
    () =>
      pendingCloseCartId
        ? carts.find((c) => c.id === pendingCloseCartId) ?? null
        : null,
    [carts, pendingCloseCartId]
  );

  const selectedCustomer = useMemo(
    () => store.customers.find((c) => c.id === activeCart.customerId) ?? null,
    [store.customers, activeCart.customerId]
  );

  const hasClosedShiftToday = useMemo(() => {
    const today = getTodayIso();
    return store.shifts.some((s) => s.date === today && s.status === 'closed');
  }, [store.shifts]);

  const financials = useMemo(
    () => calculateCartFinancials(activeCart, store.promotions),
    [activeCart, store.promotions]
  );

  function showToast(text: string, type: 'success' | 'error' = 'success') {
    setFeedbackMsg({ text, type });
  }

  useEffect(() => {
    if (!feedbackMsg) return;
    const timer = setTimeout(() => setFeedbackMsg(null), 3200);
    return () => clearTimeout(timer);
  }, [feedbackMsg]);

  const updateActiveCart = (updater: (cart: DraftCart) => DraftCart) => {
    setCarts((prev) =>
      prev.map((c) => (c.id === activeCart.id ? updater(c) : c))
    );
  };

  useEffect(() => {
    if (!initialCustomerId) return;
    const targetCustomer = store.customers.find((c) => c.id === initialCustomerId);
    if (!targetCustomer) {
      onConsumeInitialCustomer?.();
      return;
    }

    const applyCustomerToCart = (cart: DraftCart): DraftCart => {
      const suggested = computeSuggestedDeposit(cart.items);
      const keepDeposit =
        (cart.depositManuallyEdited &&
          cart.collateralType === 'cash_deposit' &&
          cart.securityDeposit > 0) ||
        (!cart.depositManuallyEdited && suggested > 0);
      return {
        ...cart,
        customerId: targetCustomer.id,
        shippingAddress: cart.shippingAddress || targetCustomer.address,
        cccdVerifiedNoDeposit: !keepDeposit,
        collateralType: keepDeposit ? 'cash_deposit' : 'none',
        securityDeposit: keepDeposit
          ? cart.depositManuallyEdited
            ? cart.securityDeposit
            : suggested
          : 0,
      };
    };

    const current = carts.find((c) => c.id === activeCartId) ?? carts[0];
    if (current && !hasDraftCartData(current)) {
      setCarts((prev) =>
        prev.map((c) => (c.id === current.id ? applyCustomerToCart(c) : c))
      );
    } else {
      const nextNum =
        carts.reduce((max, c) => {
          const num = Number.parseInt(c.label.replace(/\D/g, ''), 10);
          return Number.isNaN(num) ? max : Math.max(max, num);
        }, 0) + 1;
      const newCart = applyCustomerToCart(
        createEmptyCart(
          nextNum,
          store.settings.defaultRentalDays,
          defaultBank?.id ?? ''
        )
      );
      setCarts((prev) => [...prev, newCart]);
      setActiveCartId(newCart.id);
    }
    onConsumeInitialCustomer?.();
  }, [initialCustomerId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (pendingCloseCartId) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPendingCloseCartId(null);
        }
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        productSearchRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        customerSearchRef.current?.focus();
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleCheckout();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const categoriesList = useMemo(() => {
    const base =
      store.categories && store.categories.length > 0
        ? store.categories
        : DEFAULT_PRODUCT_CATEGORIES;
    const fromProducts = store.products
      .map((p) => (p.category || '').trim())
      .filter(Boolean);
    return ['Tất cả', ...Array.from(new Set([...base, ...fromProducts]))];
  }, [store.categories, store.products]);

  const matchesProductSearch = (p: AoDaiProduct, rawQuery: string): boolean => {
    const nq = normalizeSearchText(rawQuery);
    if (!nq) return true;
    const cq = compactSearchToken(rawQuery);
    const haystack = normalizeSearchText(
      `${p.name ?? ''} ${p.sku ?? ''} ${p.barcode ?? ''} ${p.fabric ?? ''} ${p.category ?? ''} ${p.notes ?? ''}`
    );
    if (haystack.includes(nq)) return true;
    if (cq) {
      const compactFields =
        compactSearchToken(p.sku) +
        ' ' +
        compactSearchToken(p.barcode) +
        ' ' +
        compactSearchToken(p.name);
      if (compactFields.includes(cq)) return true;
    }
    return false;
  };

  // Filter & SORT by highest available stock first!
  const { sortedFilteredProducts, searchedAcrossAllCategories } = useMemo(() => {
    const trimmed = searchQuery.trim();
    const matchesQuery = store.products.filter((p) => matchesProductSearch(p, trimmed));
    const inSelectedCategory =
      selectedCategory === 'Tất cả'
        ? matchesQuery
        : matchesQuery.filter((p) => p.category === selectedCategory);

    // If user typed a search query and current category has 0 matches, fall back to all categories so they never "lose" a product
    const fellBackToAll =
      Boolean(trimmed) &&
      selectedCategory !== 'Tất cả' &&
      inSelectedCategory.length === 0 &&
      matchesQuery.length > 0;

    const chosen = fellBackToAll ? matchesQuery : inSelectedCategory;

    const list = chosen.map((product) => ({
      product,
      summary: getProductUnitSummary(
        product,
        store.units,
        store.orders,
        activeCart.pickupDate,
        activeCart.returnDate,
        activeCart.items
      ),
    }));

    list.sort((a, b) => {
      if (b.summary.available !== a.summary.available) {
        return b.summary.available - a.summary.available;
      }
      return b.summary.total - a.summary.total;
    });

    return {
      sortedFilteredProducts: list,
      searchedAcrossAllCategories: fellBackToAll,
    };
  }, [
    store.products,
    store.units,
    store.orders,
    selectedCategory,
    searchQuery,
    activeCart.pickupDate,
    activeCart.returnDate,
    activeCart.items,
  ]);

  const matchingCustomers = useMemo(() => {
    const nq = normalizeSearchText(customerSearch);
    if (!nq) return store.customers.slice(0, 6);
    return store.customers.filter((c) => {
      const hay = normalizeSearchText(`${c.name ?? ''} ${c.phone ?? ''} ${c.cccd ?? ''}`);
      return hay.includes(nq);
    });
  }, [store.customers, customerSearch]);

  function addItemToCart(product: AoDaiProduct, size: string) {
    if (!activeShift) {
      showToast(
        hasClosedShiftToday
          ? 'Đã đóng ca làm việc — không thể nhập đơn mới. Hãy mở ca mới nếu cần.'
          : 'Cần mở ca trước khi tạo đơn hàng mới.',
        'error'
      );
      onOpenShiftClick();
      return;
    }

    const avail = getAvailableStockForSize(
      product,
      size,
      store.units,
      store.orders,
      activeCart.pickupDate,
      activeCart.returnDate,
      activeCart.items
    );
    if (avail <= 0) {
      showToast(
        `${product.name} (Size ${size}) hiện không còn chiếc sẵn sàng trống lịch từ ${formatDateVn(
          activeCart.pickupDate
        )} → ${formatDateVn(activeCart.returnDate)}.`,
        'error'
      );
      return;
    }

    updateActiveCart((cart) => {
      const existingIdx = cart.items.findIndex(
        (i) => i.productId === product.id && i.size === size
      );
      const nextItems = [...cart.items];
      if (existingIdx >= 0) {
        const existing = nextItems[existingIdx];
        nextItems[existingIdx] = {
          ...existing,
          quantity: existing.quantity + 1,
          customTotalOverride: undefined,
        };
      } else {
        nextItems.push({
          lineId: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          productId: product.id,
          sku: product.sku,
          name: product.name,
          size,
          quantity: 1,
          originalPrice: product.rentalPrice3Days,
          unitPrice: product.rentalPrice3Days,
          discountAmount: 0,
          extraDayFee: product.extraDayFee,
          baseDays: 1,
          itemNote: '',
          image: product.image,
        });
      }
      return applyItemsWithSuggestedDeposit(cart, nextItems);
    });
  }

  function computeSuggestedDeposit(items: DraftCart['items']): number {
    return items.reduce((sum, item) => {
      const prod = store.products.find((p) => p.id === item.productId);
      const unitDep =
        typeof prod?.securityDeposit === 'number' && Number.isFinite(prod.securityDeposit)
          ? Math.max(0, prod.securityDeposit)
          : 0;
      return sum + unitDep * item.quantity;
    }, 0);
  }

  function applyItemsWithSuggestedDeposit(
    cart: DraftCart,
    nextItems: DraftCart['items']
  ): DraftCart {
    if (nextItems.length === 0) {
      return {
        ...cart,
        items: nextItems,
        depositManuallyEdited: false,
        cccdVerifiedNoDeposit: true,
        collateralType: 'none',
        securityDeposit: 0,
      };
    }
    if (cart.depositManuallyEdited) {
      return { ...cart, items: nextItems };
    }
    const suggested = computeSuggestedDeposit(nextItems);
    if (suggested > 0) {
      return {
        ...cart,
        items: nextItems,
        cccdVerifiedNoDeposit: false,
        collateralType: 'cash_deposit',
        securityDeposit: suggested,
      };
    }
    return {
      ...cart,
      items: nextItems,
      cccdVerifiedNoDeposit: true,
      collateralType: 'none',
      securityDeposit: 0,
    };
  }

  function handleBarcodeOrSearchEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    const cq = compactSearchToken(searchQuery);
    const nq = normalizeSearchText(searchQuery);
    if (!nq && !cq) return;
    const exactMatch = store.products.find(
      (p) =>
        (cq &&
          (compactSearchToken(p.barcode) === cq ||
            compactSearchToken(p.sku) === cq)) ||
        normalizeSearchText(p.name) === nq
    );
    const target =
      exactMatch ??
      (sortedFilteredProducts.length === 1 ? sortedFilteredProducts[0].product : null);
    if (!target) return;

    const firstAvailableSize = target.sizes.find(
      (s) =>
        getAvailableStockForSize(
          target,
          s.size,
          store.units,
          store.orders,
          activeCart.pickupDate,
          activeCart.returnDate,
          activeCart.items
        ) > 0
    );
    if (firstAvailableSize) {
      addItemToCart(target, firstAvailableSize.size);
      setSearchQuery('');
      showToast(`Đã thêm ${target.name} (Size ${firstAvailableSize.size}) vào giỏ.`);
    } else {
      showToast(`${target.name} hiện không còn size sẵn sàng.`, 'error');
    }
  }

  function handleStepItemQuantity(lineId: string, delta: number) {
    const item = activeCart.items.find((i) => i.lineId === lineId);
    if (!item) return;
    if (delta > 0) {
      const product = store.products.find((p) => p.id === item.productId);
      if (product) {
        const avail = getAvailableStockForSize(
          product,
          item.size,
          store.units,
          store.orders,
          activeCart.pickupDate,
          activeCart.returnDate,
          activeCart.items
        );
        if (avail <= 0) {
          showToast(`Size ${item.size} chỉ còn tối đa số lượng khả dụng trong giỏ.`, 'error');
          return;
        }
      }
    }

    updateActiveCart((cart) => {
      const nextItems = cart.items
        .map((i) =>
          i.lineId === lineId
            ? { ...i, quantity: i.quantity + delta, customTotalOverride: undefined }
            : i
        )
        .filter((i) => i.quantity > 0);
      return applyItemsWithSuggestedDeposit(cart, nextItems);
    });
  }

  function handleAddNewCart() {
    const nextNum =
      carts.reduce((max, c) => {
        const num = Number.parseInt(c.label.replace(/\D/g, ''), 10);
        return Number.isNaN(num) ? max : Math.max(max, num);
      }, 0) + 1;
    const newCart = createEmptyCart(
      nextNum,
      store.settings.defaultRentalDays,
      defaultBank?.id ?? ''
    );
    setCarts((prev) => [...prev, newCart]);
    setActiveCartId(newCart.id);
  }

  function closeCartImmediately(cartId: string) {
    if (carts.length <= 1) {
      const reset = createEmptyCart(
        1,
        store.settings.defaultRentalDays,
        defaultBank?.id ?? ''
      );
      setCarts([reset]);
      setActiveCartId(reset.id);
      return;
    }
    const remaining = carts.filter((c) => c.id !== cartId);
    setCarts(remaining);
    if (activeCartId === cartId) {
      setActiveCartId(remaining[0].id);
    }
  }

  function requestCloseCart(cartId: string) {
    const target = carts.find((c) => c.id === cartId);
    if (!target) return;
    if (hasDraftCartData(target)) {
      setPendingCloseCartId(cartId);
      return;
    }
    closeCartImmediately(cartId);
  }

  async function handleUploadCccdForSelectedCustomer(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file || !selectedCustomer) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 720);
      onUpdateCustomer({ ...selectedCustomer, cccdImage: dataUrl });
      updateActiveCart((c) => ({
        ...c,
        cccdVerifiedNoDeposit: true,
        collateralType: 'none',
        securityDeposit: 0,
        depositManuallyEdited: true,
      }));
      showToast(`Đã lưu ảnh CCCD cho khách ${selectedCustomer.name}.`);
    } catch {
      showToast('Không thể đọc ảnh CCCD.', 'error');
    }
    e.target.value = '';
  }

  const selectedTransferBank = useMemo(
    () =>
      store.settings.bankAccounts.find((b) => b.id === activeCart.selectedBankId) ??
      defaultBank,
    [store.settings.bankAccounts, activeCart.selectedBankId, defaultBank]
  );

  const formatBankLabelById = (bankId?: string) => {
    const bank =
      store.settings.bankAccounts.find((b) => b.id === bankId) ?? defaultBank;
    if (!bank) return { id: undefined, label: undefined };
    return {
      id: bank.id,
      label: `${bank.bankName} · ${bank.accountNumber} · ${bank.accountHolder}`,
    };
  };

  function buildOrderObject(isTemp: boolean): RentalOrder {
    const nowIso = new Date().toISOString();
    const orderNumber = isTemp
      ? 'TAM-TINH'
      : getNextOrderNumber(store.orders, store.orderCounter).orderNumber;

    const isPickingUpToday = activeCart.pickupDate <= getTodayIso();
    const paid = isTemp ? 0 : financials.paidAmount;
    const remaining = Math.max(0, financials.totalAmount - paid);
    const hasCashDeposit =
      !activeCart.cccdVerifiedNoDeposit &&
      activeCart.collateralType === 'cash_deposit' &&
      activeCart.securityDeposit > 0;
    const depositMethod = activeCart.depositMethod || 'cash';
    const depositBank =
      hasCashDeposit && depositMethod === 'transfer'
        ? formatBankLabelById(activeCart.depositBankId)
        : { id: undefined, label: undefined };

    let paymentHistory: RentalOrder['paymentHistory'] = [];
    if (!isTemp && paid > 0) {
      if (activeCart.isSplitPayment && Array.isArray(activeCart.paymentSplits)) {
        const validSplits = activeCart.paymentSplits.filter((s) => s.amount > 0);
        const isFull = paid >= financials.totalAmount;
        paymentHistory = validSplits.map((split, idx) => {
          const bankInfo =
            split.method === 'transfer'
              ? formatBankLabelById(split.bankAccountId)
              : { id: undefined, label: undefined };
          return {
            id: `pay-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
            shiftId: activeShift?.id,
            staffName: activeShift?.staffName,
            category: 'rental',
            amount: Math.round(split.amount),
            method: split.method,
            bankAccountId: bankInfo.id,
            bankLabel: bankInfo.label,
            note: isFull
              ? `Thanh toán chia nhiều hình thức (khoản ${idx + 1}/${validSplits.length})`
              : `Trả trước (chia nhiều hình thức) (khoản ${idx + 1}/${validSplits.length})`,
            timestamp: nowIso,
          };
        });
      } else {
        const bankLabel =
          activeCart.paymentMethod === 'transfer' && selectedTransferBank
            ? `${selectedTransferBank.bankName} · ${selectedTransferBank.accountNumber} · ${selectedTransferBank.accountHolder}`
            : undefined;
        paymentHistory = [
          {
            id: `pay-${Date.now()}`,
            shiftId: activeShift?.id,
            staffName: activeShift?.staffName,
            category: 'rental',
            amount: paid,
            method: activeCart.paymentMethod,
            bankAccountId:
              activeCart.paymentMethod === 'transfer'
                ? selectedTransferBank?.id
                : undefined,
            bankLabel,
            note:
              paid >= financials.totalAmount
                ? 'Thanh toán đủ khi tạo đơn'
                : 'Trả trước',
            timestamp: nowIso,
          },
        ];
      }
    }

    return {
      id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      orderNumber,
      createdAt: nowIso,
      status: activeCart.isDeliveryLater || !isPickingUpToday ? 'deposited' : 'renting',
      customerId: selectedCustomer?.id ?? null,
      customerName: selectedCustomer?.name ?? 'Khách lẻ tại quầy',
      customerPhone: selectedCustomer?.phone ?? '',
      customerCccd: selectedCustomer?.cccd ?? '',
      pickupDate: activeCart.pickupDate,
      returnDate: activeCart.returnDate,
      rentalDays: financials.rentalDays,
      items: activeCart.items,
      subtotal: financials.subtotal,
      discountTotal: financials.discountTotal,
      promoCodeUsed:
        financials.promoDiscount > 0 ? activeCart.promoCode.trim().toUpperCase() : undefined,
      shippingFee: financials.shippingFee,
      baseTotalAmount: financials.totalAmount,
      totalAmount: financials.totalAmount,
      paidAmount: paid,
      remainingAmount: remaining,
      securityDeposit:
        activeCart.cccdVerifiedNoDeposit || activeCart.collateralType !== 'cash_deposit'
          ? 0
          : activeCart.securityDeposit,
      depositMethod: hasCashDeposit ? depositMethod : undefined,
      depositBankId: depositBank.id,
      depositBankLabel: depositBank.label,
      cccdVerifiedNoDeposit:
        activeCart.cccdVerifiedNoDeposit || activeCart.collateralType !== 'cash_deposit',
      collateralType:
        activeCart.cccdVerifiedNoDeposit || activeCart.collateralType !== 'cash_deposit'
          ? 'none'
          : 'cash_deposit',
      collateralNote:
        activeCart.cccdVerifiedNoDeposit || activeCart.collateralType !== 'cash_deposit'
          ? selectedCustomer?.cccdImage
            ? `Đã có ảnh CCCD lưu hồ sơ (${selectedCustomer.cccd || 'Không thu tiền cọc'})`
            : activeCart.collateralNote || 'Không thu cọc · Chụp ảnh CCCD'
          : activeCart.collateralNote,
      lateFee: 0,
      damageFee: 0,
      depositRefunded: false,
      isDeliveryLater: activeCart.isDeliveryLater,
      deliveryDate: activeCart.isDeliveryLater
        ? activeCart.deliveryDate || activeCart.pickupDate
        : undefined,
      deliveryTime: activeCart.isDeliveryLater
        ? activeCart.deliveryTime || '09:00'
        : undefined,
      shippingAddress: activeCart.shippingAddress,
      orderNote: activeCart.orderNote,
      paymentHistory,
    };
  }

  function handlePrintTempBill() {
    if (activeCart.items.length === 0) {
      showToast('Giỏ hàng đang trống, vui lòng chọn sản phẩm trước.', 'error');
      return;
    }
    const tempOrder = buildOrderObject(true);
    setReceiptPreview({ order: tempOrder, isTemp: true });
  }

  function handleCheckout() {
    if (!activeShift) {
      showToast(
        hasClosedShiftToday
          ? 'Đã đóng ca làm việc — không thể nhập đơn hàng mới.'
          : 'Cần mở ca trước khi tạo đơn hàng mới.',
        'error'
      );
      onOpenShiftClick();
      return;
    }
    if (activeCart.items.length === 0) {
      showToast('Vui lòng chọn ít nhất 1 áo dài hoặc phụ kiện vào giỏ.', 'error');
      return;
    }
    if (activeCart.returnDate < activeCart.pickupDate) {
      showToast('Ngày trả đồ không được trước ngày nhận đồ.', 'error');
      return;
    }
    if (activeCart.isDeliveryLater && !activeCart.deliveryDate) {
      showToast('Vui lòng chọn ngày hẹn giao hàng sau.', 'error');
      return;
    }
    if (financials.splitOverpaid) {
      showToast(
        `Tổng các hình thức thanh toán (${formatVnd(
          financials.rawPaidInput
        )}) đang vượt quá tổng tiền thuê (${formatVnd(financials.totalAmount)}).`,
        'error'
      );
      return;
    }

    for (const item of activeCart.items) {
      const prod = store.products.find((p) => p.id === item.productId);
      if (!prod) continue;
      const otherCartItems = activeCart.items.filter((i) => i.lineId !== item.lineId);
      const avail = getAvailableStockForSize(
        prod,
        item.size,
        store.units,
        store.orders,
        activeCart.pickupDate,
        activeCart.returnDate,
        otherCartItems
      );
      if (item.quantity > avail) {
        showToast(
          `Không đủ chiếc khả dụng cho ${item.name} (Size ${item.size}). Chỉ còn ${avail} chiếc sẵn sàng.`,
          'error'
        );
        return;
      }
    }

    const newOrder = buildOrderObject(false);
    const ruleCheck = validateAddOrder(store, newOrder, activeShift.id);
    if (!ruleCheck.ok) {
      showToast(ruleCheck.message || 'Không thể tạo đơn hàng.', 'error');
      return;
    }
    onCreateOrder(newOrder, activeShift.id);
    showToast(`Đã tạo đơn thuê ${newOrder.orderNumber} thành công.`);
    setReceiptPreview({ order: newOrder, isTemp: false });
    closeCartImmediately(activeCart.id);
  }

  function handleApplyPresetDays(days: number) {
    updateActiveCart((cart) => ({
      ...cart,
      returnDate: addDaysIso(cart.pickupDate, Math.max(0, days - 1)),
    }));
  }

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] placeholder:text-[#919EAB] dark:placeholder:text-[#64748B] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="flex flex-col h-screen overflow-hidden p-4 gap-3.5">
      {/* Top Multi-Cart HaraPOS Bar */}
      <header className="haravan-card rounded-lg px-4 py-2.5 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {carts.map((cart) => {
            const isActive = cart.id === activeCart.id;
            const totalQty = cart.items.reduce((s, i) => s + i.quantity, 0);
            return (
              <div
                key={cart.id}
                className={`group flex items-center gap-2 pl-3.5 pr-2 py-1.5 rounded-md border text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#0066FF] text-white border-[#0066FF] font-medium'
                    : 'bg-[#F4F6F8] dark:bg-[#1E293B] text-[#637381] dark:text-[#94A3B8] border-[#DFE3E8] dark:border-[#2D3748] font-normal hover:bg-[#EBEEF2] dark:hover:bg-[#283548] hover:text-[#212B36] dark:hover:text-white'
                }`}
                onClick={() => setActiveCartId(cart.id)}
              >
                <span>{cart.label}</span>
                {totalQty > 0 && (
                  <span
                    className={`text-xs font-tabular ${
                      isActive ? 'text-white/85' : 'text-[#919EAB] dark:text-[#64748B]'
                    }`}
                  >
                    · {totalQty}
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    requestCloseCart(cart.id);
                  }}
                  aria-label={`Đóng ${cart.label}`}
                  className={`p-0.5 rounded hover:bg-black/15 dark:hover:bg-white/15 cursor-pointer ${
                    isActive ? 'text-white/85' : 'text-[#919EAB] hover:text-[#212B36] dark:hover:text-white'
                  }`}
                >
                  <X weight="bold" className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={handleAddNewCart}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus weight="bold" className="w-3.5 h-3.5" />
            Giỏ mới
          </button>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {feedbackMsg && (
            <div
              role="status"
              className={`px-3.5 py-1.5 rounded-md text-[13px] font-medium whitespace-nowrap shrink-0 border ${
                feedbackMsg.type === 'error'
                  ? 'bg-[#FFEBE9] text-[#B72136] border-[#FFCAC4] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                  : 'bg-[#E6F6F0] text-[#007B55] border-[#B7E4D3] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
              }`}
            >
              {feedbackMsg.text}
            </div>
          )}

          {duePendingOrders.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowDueBadgePopover((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-[13px] font-medium border cursor-pointer whitespace-nowrap transition-colors ${
                  overduePendingCount > 0
                    ? 'bg-[#FFEBE9] text-[#B72136] border-[#FFCAC4] hover:bg-[#FFE0DC] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/35'
                    : 'bg-[#FFF7E6] text-[#B76E00] border-[#FFE1A8] hover:bg-[#FFEFCC] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/35'
                }`}
              >
                <span className="relative flex h-2 w-2">
                  <span
                    className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                      overduePendingCount > 0 ? 'bg-rose-500' : 'bg-amber-500'
                    }`}
                  />
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      overduePendingCount > 0 ? 'bg-rose-600' : 'bg-amber-500'
                    }`}
                  />
                </span>
                {overduePendingCount > 0 ? (
                  <Warning className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {overduePendingCount > 0
                    ? `Đến / quá hạn giao (${duePendingOrders.length})`
                    : `Đến hạn giao hôm nay (${duePendingOrders.length})`}
                </span>
              </button>

              {showDueBadgePopover && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowDueBadgePopover(false)}
                  />
                  <div className="absolute right-0 top-full mt-2 z-50 w-[390px] max-w-[calc(100vw-2rem)] haravan-card rounded-lg shadow-[0_12px_32px_rgba(16,24,40,0.16)] overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[#DFE3E8] dark:border-[#2D3748] bg-[#F9FAFB] dark:bg-[#1E293B]">
                      <div>
                        <div className="text-[13.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                          Đơn chờ giao đến hạn ({duePendingOrders.length})
                        </div>
                        <div className="text-[11.5px] text-[#637381] dark:text-[#94A3B8]">
                          Giao đồ hoặc mở đơn để hoàn tất
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label="Đóng danh sách đơn đến hạn"
                        onClick={() => setShowDueBadgePopover(false)}
                        className="p-1 text-[#919EAB] hover:text-[#212B36] dark:hover:text-white rounded cursor-pointer"
                      >
                        <X weight="bold" className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="max-h-80 overflow-y-auto p-3 space-y-2.5">
                      {duePendingOrders.map(({ order, delivery }) => (
                        <div
                          key={order.id}
                          className={`rounded-md border p-3 space-y-2 ${
                            delivery.isOverdue
                              ? 'border-[#FFCAC4] bg-[#FFEBE9]/60 dark:border-rose-500/30 dark:bg-rose-500/10'
                              : 'border-[#FFE1A8] bg-[#FFF7E6]/60 dark:border-amber-500/30 dark:bg-amber-500/10'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[13px] font-semibold text-[#212B36] dark:text-[#F1F5F9] truncate">
                                {order.orderNumber} · {order.customerName}
                              </div>
                              <div className="text-[11.5px] font-tabular text-[#637381] dark:text-[#94A3B8] mt-0.5">
                                Dự kiến: {formatWeekdayDateVn(delivery.expectedDate)}
                                {delivery.expectedTime ? ` · ${delivery.expectedTime}` : ''}
                              </div>
                            </div>
                            <span
                              className={`text-[11px] font-medium px-1.5 py-0.5 rounded shrink-0 ${
                                delivery.isOverdue
                                  ? 'bg-[#FFEBE9] text-[#B72136] dark:bg-rose-500/20 dark:text-rose-300'
                                  : 'bg-[#FFF7E6] text-[#B76E00] dark:bg-amber-500/20 dark:text-amber-300'
                              }`}
                            >
                              {delivery.isOverdue ? 'Quá hạn' : 'Hôm nay'}
                            </span>
                          </div>

                          {order.isDeliveryLater && order.shippingAddress && (
                            <div className="flex items-start gap-1.5 text-[11.5px] text-[#637381] dark:text-[#94A3B8]">
                              <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span className="line-clamp-1">{order.shippingAddress}</span>
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                            <div className="text-[11.5px] font-tabular text-[#637381] dark:text-[#94A3B8]">
                              {order.remainingAmount > 0 ? (
                                <span className="text-[#B76E00] dark:text-amber-300 font-medium">
                                  Thiếu {formatVnd(order.remainingAmount)}
                                </span>
                              ) : (
                                <span className="text-[#007B55] dark:text-emerald-400 font-medium">
                                  Đã trả đủ
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setShowDueBadgePopover(false);
                                  onRequestHandoverOrder(order.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
                              >
                                <Package className="w-3 h-3" />
                                Giao đồ
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowDueBadgePopover(false);
                                  onOpenOrder(order.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
                              >
                                Mở đơn
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 grid grid-cols-12 gap-3.5 min-h-0 overflow-hidden">
        {/* LEFT: Product Catalog Sorted by Available Stock Desc */}
        <section className="col-span-12 lg:col-span-7 flex flex-col min-h-0 haravan-card rounded-lg overflow-hidden">
          <div className="p-4 border-b border-[#DFE3E8] dark:border-[#2D3748] space-y-3 shrink-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[240px]">
                <MagnifyingGlass className="w-4 h-4 text-[#919EAB] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={productSearchRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleBarcodeOrSearchEnter}
                  placeholder="Tìm tên áo dài, mã SKU hoặc quét mã vạch (F2)..."
                  className={`w-full min-h-[38px] pl-9 pr-14 py-1.5 text-sm rounded-md ${inputBase}`}
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      productSearchRef.current?.focus();
                    }}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute right-8 top-1/2 -translate-y-1/2 p-1 text-[#919EAB] hover:text-[#212B36] dark:hover:text-white rounded cursor-pointer"
                  >
                    <X weight="bold" className="w-3.5 h-3.5" />
                  </button>
                ) : null}
                <Barcode className="w-4 h-4 text-[#919EAB] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <RentalDatePicker
                pickupDate={activeCart.pickupDate}
                returnDate={activeCart.returnDate}
                rentalDays={financials.rentalDays}
                defaultRentalDays={store.settings.defaultRentalDays}
                onChangeRange={(nextPickup, nextReturn) =>
                  updateActiveCart((cart) => ({
                    ...cart,
                    pickupDate: nextPickup,
                    returnDate: nextReturn,
                  }))
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-1 overflow-x-auto">
                {categoriesList.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-3 py-1.5 text-[13px] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/20 text-[#0052CC] dark:text-[#60A5FA] font-medium border border-[#C5DCFF] dark:border-[#0066FF]/40'
                          : 'text-[#637381] dark:text-[#94A3B8] font-normal border border-transparent hover:bg-[#F4F6F8] dark:hover:bg-[#1E293B] hover:text-[#212B36] dark:hover:text-white'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 text-[13px]">
                <span className="text-[#637381] dark:text-[#94A3B8] mr-1">Gói nhanh:</span>
                {[1, 3, 5].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleApplyPresetDays(d)}
                    className={`px-2.5 py-1 rounded-md border text-[12.5px] cursor-pointer whitespace-nowrap transition-colors ${
                      financials.rentalDays === d
                        ? 'border-[#0066FF] text-[#0052CC] dark:text-[#60A5FA] bg-[#EEF4FF] dark:bg-[#0066FF]/20 font-medium'
                        : 'border-[#DFE3E8] dark:border-[#2D3748] text-[#637381] dark:text-[#94A3B8] font-normal hover:bg-[#F4F6F8] dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    {d} ngày
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 bg-[#F9FAFB]/60 dark:bg-[#0F141C]/40">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#637381] dark:text-[#94A3B8] mb-3 px-0.5">
              <span>
                {searchedAcrossAllCategories ? (
                  <>
                    Không có trong{' '}
                    <span className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                      {selectedCategory}
                    </span>{' '}
                    — đang hiển thị kết quả khớp từ tất cả danh mục
                  </>
                ) : (
                  'Chọn size bên dưới từng mẫu để thêm vào giỏ hàng'
                )}
              </span>
              <span className="font-tabular text-[#637381] dark:text-[#94A3B8]">
                {sortedFilteredProducts.length} mẫu
              </span>
            </div>

            {sortedFilteredProducts.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center text-center gap-2.5">
                <Dress className="w-10 h-10 text-[#919EAB] dark:text-[#4B5563]" />
                <p className="text-sm font-medium text-[#637381] dark:text-[#94A3B8]">
                  Không tìm thấy mẫu áo dài phù hợp
                </p>
                {(searchQuery || selectedCategory !== 'Tất cả') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('Tất cả');
                      productSearchRef.current?.focus();
                    }}
                    className="px-3 py-1.5 text-xs font-medium btn-haravan-secondary rounded-md cursor-pointer"
                  >
                    Hiển thị lại tất cả mẫu
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {sortedFilteredProducts.map(({ product, summary }) => (
                  <article
                    key={product.id}
                    className={`bg-white dark:bg-[#18202C] border border-[#DFE3E8] dark:border-[#2D3748] rounded-lg overflow-hidden flex flex-col justify-between transition-colors ${
                      summary.available > 0
                        ? 'hover:border-[#0066FF]'
                        : 'opacity-65'
                    }`}
                  >
                    <div>
                      <div className="aspect-[16/10] bg-[#F4F6F8] dark:bg-[#1E293B] relative overflow-hidden border-b border-[#DFE3E8] dark:border-[#2D3748]">
                        {product.image ? (
                          <img
                            src={product.image}
                            alt={product.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-[#919EAB]">
                            <Dress className="w-8 h-8 mb-1" />
                            <span className="text-xs">{product.sku}</span>
                          </div>
                        )}
                      </div>

                      <div className="p-3.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#637381] dark:text-[#94A3B8]">
                          <span className="font-tabular font-normal">{product.sku}</span>
                          <span className="truncate">{product.category}</span>
                        </div>

                        <h3 className="mt-1.5 text-[14.5px] font-medium text-[#212B36] dark:text-[#F1F5F9] leading-snug line-clamp-2 min-h-[2.5rem]">
                          {product.name}
                        </h3>

                        <div className="mt-2 flex items-baseline justify-between">
                          <span className="font-tabular text-[15px] font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                            {formatVnd(product.rentalPrice3Days)}
                          </span>
                          <span className="text-xs text-[#637381] dark:text-[#94A3B8]">
                            / 1 ngày
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                      <div className="flex flex-wrap gap-1.5">
                        {product.sizes.map((s) => {
                          const sizeAvail = getAvailableStockForSize(
                            product,
                            s.size,
                            store.units,
                            store.orders,
                            activeCart.pickupDate,
                            activeCart.returnDate,
                            activeCart.items
                          );
                          const disabled = sizeAvail <= 0;
                          return (
                            <button
                              key={s.size}
                              type="button"
                              disabled={disabled}
                              onClick={() => addItemToCart(product, s.size)}
                              className={`px-2.5 py-1 text-[12.5px] rounded-md border transition-colors whitespace-nowrap ${
                                disabled
                                  ? 'bg-[#F4F6F8] dark:bg-[#1E293B]/60 text-[#919EAB] dark:text-[#4B5563] border-[#DFE3E8] dark:border-[#2D3748] cursor-not-allowed line-through font-normal'
                                  : 'bg-white dark:bg-[#1E293B] text-[#212B36] dark:text-[#E2E8F0] border-[#C4CDD5] dark:border-[#374151] hover:border-[#0066FF] hover:text-[#0066FF] dark:hover:text-[#60A5FA] hover:bg-[#EEF4FF] dark:hover:bg-[#0066FF]/15 font-medium cursor-pointer'
                              }`}
                            >
                              {s.size}{' '}
                              <span className="font-tabular text-[11.5px] opacity-80 font-normal">
                                ({sizeAvail})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: Customer, Cart Items, Options & Checkout Dock */}
        <section className="col-span-12 lg:col-span-5 flex flex-col min-h-0 haravan-card rounded-lg overflow-hidden">
          {!activeShift && (
            <div className="px-4 py-3 bg-[#FFF7E6] dark:bg-amber-500/12 border-b border-[#FFE1A8] dark:border-amber-500/30 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-start gap-2.5 min-w-0">
                <LockKey className="w-4 h-4 text-[#B76E00] dark:text-amber-300 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#7A4F01] dark:text-amber-200">
                    {hasClosedShiftToday
                      ? 'Đã đóng ca — Khóa nhập đơn mới'
                      : 'Chưa mở ca'}
                  </div>
                  <p className="text-[12px] text-[#9A6700] dark:text-amber-200/80 mt-0.5 leading-snug">
                    {hasClosedShiftToday
                      ? 'Ca bán hàng đã kết thúc. Mở ca bổ sung nếu phát sinh đơn ngoài giờ.'
                      : 'Cần mở ca và nhập tiền mặt đầu ca trước khi tạo đơn thuê mới.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenShiftClick}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                <LockKeyOpen className="w-3.5 h-3.5" />
                {hasClosedShiftToday ? 'Mở ca bổ sung' : 'Mở ca ngay'}
              </button>
            </div>
          )}

          {/* (a) Khách + Giỏ hàng: chiếm phần chiều cao còn lại, cuộn được (tối thiểu 220px) */}
          <div className="flex-1 min-h-[220px] overflow-y-auto divide-y divide-[#DFE3E8] dark:divide-[#2D3748]">
            {/* Customer Selection */}
            <div className="p-3.5">
              {selectedCustomer ? (
                <div className="flex items-start justify-between gap-3 haravan-subtle rounded-md p-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm text-[#212B36] dark:text-[#F1F5F9]">
                      <span className="truncate font-medium">{selectedCustomer.name}</span>
                      <span className="text-[#919EAB]">·</span>
                      <span className="font-tabular text-[13px] font-normal text-[#637381] dark:text-[#94A3B8]">
                        {selectedCustomer.phone}
                      </span>
                    </div>
                    <div className="mt-1 text-[12.5px] text-[#637381] dark:text-[#94A3B8] flex flex-wrap items-center gap-1.5">
                      <span>
                        {selectedCustomer.cccd ? `CCCD: ${selectedCustomer.cccd}` : 'Chưa lưu CCCD'}
                      </span>
                      {selectedCustomer.cccdImage && (
                        <button
                          type="button"
                          onClick={() => setZoomCccdImage(selectedCustomer.cccdImage!)}
                          className="text-[#007B55] dark:text-emerald-400 font-medium hover:underline cursor-pointer"
                        >
                          · Đã có ảnh CCCD (Xem)
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveCart((cart) => {
                        const suggested = computeSuggestedDeposit(cart.items);
                        const nextDeposit = cart.depositManuallyEdited
                          ? cart.securityDeposit
                          : suggested;
                        return {
                          ...cart,
                          customerId: null,
                          cccdVerifiedNoDeposit: nextDeposit <= 0,
                          collateralType: nextDeposit > 0 ? 'cash_deposit' : 'none',
                          securityDeposit: nextDeposit,
                        };
                      })
                    }
                    className="text-[13px] font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline shrink-0 cursor-pointer"
                  >
                    Đổi khách
                  </button>
                </div>
              ) : (
                <div className="relative flex items-center gap-2">
                  <div className="relative flex-1">
                    <MagnifyingGlass className="w-4 h-4 text-[#919EAB] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={customerSearchRef}
                      type="text"
                      value={customerSearch}
                      onFocus={() => setShowCustomerDropdown(true)}
                      onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 180)}
                      onChange={(e) => {
                        setCustomerSearch(e.target.value);
                        setShowCustomerDropdown(true);
                      }}
                      placeholder="Tìm khách theo SĐT, tên, CCCD (F4)..."
                      className={`w-full min-h-[38px] pl-9 pr-3 py-1.5 text-sm rounded-md ${inputBase}`}
                    />

                    {showCustomerDropdown && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 z-30 haravan-card rounded-lg shadow-lg max-h-60 overflow-y-auto divide-y divide-[#DFE3E8] dark:divide-[#2D3748]">
                        {matchingCustomers.length === 0 ? (
                          <div className="px-4 py-3 text-[13px] text-[#637381] dark:text-[#94A3B8]">
                            Không thấy khách cũ — bấm nút Khách mới bên cạnh.
                          </div>
                        ) : (
                          matchingCustomers.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onMouseDown={() => {
                                updateActiveCart((cart) => {
                                  const suggested = computeSuggestedDeposit(cart.items);
                                  const keepDeposit =
                                    (cart.depositManuallyEdited &&
                                      cart.collateralType === 'cash_deposit' &&
                                      cart.securityDeposit > 0) ||
                                    (!cart.depositManuallyEdited && suggested > 0);
                                  return {
                                    ...cart,
                                    customerId: c.id,
                                    shippingAddress: cart.shippingAddress || c.address,
                                    cccdVerifiedNoDeposit: !keepDeposit,
                                    collateralType: keepDeposit ? 'cash_deposit' : 'none',
                                    securityDeposit: keepDeposit
                                      ? cart.depositManuallyEdited
                                        ? cart.securityDeposit
                                        : suggested
                                      : 0,
                                  };
                                });
                                setCustomerSearch('');
                                setShowCustomerDropdown(false);
                              }}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-[#F4F6F8] dark:hover:bg-[#1E293B] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-[#212B36] dark:text-[#F1F5F9] truncate">
                                  {c.name}{' '}
                                  {c.cccdImage && (
                                    <span className="text-xs text-[#007B55] dark:text-emerald-400 font-normal">
                                      · Có ảnh CCCD
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-[#637381] dark:text-[#94A3B8] truncate mt-0.5">
                                  {c.measurementsNote || c.address || 'Khách hàng'}
                                </div>
                              </div>
                              <span className="font-tabular text-[13px] font-normal text-[#637381] dark:text-[#94A3B8] shrink-0">
                                {c.phone}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowNewCustomerModal(true)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-[13px] font-medium text-[#0052CC] dark:text-[#60A5FA] bg-[#EEF4FF] dark:bg-[#0066FF]/20 border border-[#C5DCFF] dark:border-[#0066FF]/35 rounded-md hover:bg-[#E0ECFF] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                  >
                    <UserPlus className="w-4 h-4" />
                    Khách mới
                  </button>
                </div>
              )}
            </div>

            {/* Cart Line Items */}
            {activeCart.items.length === 0 ? (
              <div className="min-h-[140px] flex flex-col items-center justify-center p-6 text-center">
                <Dress className="w-9 h-9 mb-2.5 text-[#9CA3B0] dark:text-[#4B5563]" />
                <p className="text-sm font-medium text-[#5E6673] dark:text-[#9CA3B0]">
                  Giỏ thuê đang trống
                </p>
                <p className="text-[13px] text-[#848C98] dark:text-[#78808E] mt-1 max-w-xs leading-relaxed">
                  Chọn áo ở bên trái để thêm vào đơn.
                </p>
              </div>
            ) : (
              activeCart.items.map((item) => {
                const lineTotal = getLineItemNetTotal(item, financials.rentalDays);
                const isEditingPrice = editingLineId === item.lineId;

                return (
                  <div
                    key={item.lineId}
                    className="p-3.5 hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40 transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      <img
                        src={item.image}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-md object-cover border border-[#DFE3E8] dark:border-[#2D3748] shrink-0 bg-[#F4F6F8]"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[#212B36] dark:text-[#F1F5F9] truncate">
                              {item.name}
                            </div>
                            <div className="text-[12.5px] text-[#637381] dark:text-[#94A3B8] mt-0.5 font-normal">
                              {item.sku} · Size{' '}
                              <span className="text-[#212B36] dark:text-[#E2E8F0] font-medium">
                                {item.size}
                              </span>
                              {typeof item.customTotalOverride === 'number' ? (
                                <span className="text-[#0066FF] dark:text-[#60A5FA]">
                                  {' '}
                                  · Giá tùy chỉnh
                                </span>
                              ) : (
                                Math.max(0, financials.rentalDays - (item.baseDays ?? 1)) > 0 && (
                                  <span className="text-[#B76E00] dark:text-amber-400">
                                    {' '}
                                    · +{Math.max(0, financials.rentalDays - (item.baseDays ?? 1))} ngày
                                  </span>
                                )
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveCart((cart) =>
                                applyItemsWithSuggestedDeposit(
                                  cart,
                                  cart.items.filter((i) => i.lineId !== item.lineId)
                                )
                              )
                            }
                            aria-label="Xóa sản phẩm"
                            className="p-1 text-[#919EAB] hover:text-[#B72136] dark:hover:text-rose-400 rounded hover:bg-[#FFEBE9] dark:hover:bg-rose-500/10 cursor-pointer transition-colors"
                          >
                            <Trash className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="inline-flex items-center border border-[#C4CDD5] dark:border-[#374151] rounded-md bg-white dark:bg-[#1E293B]">
                            <button
                              type="button"
                              onClick={() => handleStepItemQuantity(item.lineId, -1)}
                              aria-label="Giảm số lượng"
                              className="p-1.5 text-[#637381] dark:text-[#94A3B8] hover:bg-[#F4F6F8] dark:hover:bg-[#283548] rounded-l-md cursor-pointer"
                            >
                              <Minus weight="bold" className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-3 text-[13px] font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleStepItemQuantity(item.lineId, 1)}
                              aria-label="Tăng số lượng"
                              className="p-1.5 text-[#637381] dark:text-[#94A3B8] hover:bg-[#F4F6F8] dark:hover:bg-[#283548] rounded-r-md cursor-pointer"
                            >
                              <Plus weight="bold" className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="text-right">
                            {isEditingPrice && store.settings.allowPriceEdit ? (
                              <input
                                type="number"
                                autoFocus
                                min={0}
                                step={1}
                                value={lineTotal}
                                onChange={(e) => {
                                  const val = Math.max(0, Number(e.target.value) || 0);
                                  updateActiveCart((cart) => ({
                                    ...cart,
                                    items: cart.items.map((i) =>
                                      i.lineId === item.lineId
                                        ? { ...i, customTotalOverride: val }
                                        : i
                                    ),
                                  }));
                                }}
                                onBlur={() => setEditingLineId(null)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') setEditingLineId(null);
                                }}
                                className={`w-32 px-2.5 py-1 text-sm font-tabular text-right rounded-md ${inputBase}`}
                              />
                            ) : (
                              <button
                                type="button"
                                disabled={!store.settings.allowPriceEdit}
                                onClick={() => setEditingLineId(item.lineId)}
                                title={
                                  store.settings.allowPriceEdit
                                    ? 'Bấm để nhập lại giá thuê tùy chỉnh'
                                    : undefined
                                }
                                className={`font-tabular text-[14.5px] font-medium text-[#212B36] dark:text-[#F1F5F9] ${
                                  store.settings.allowPriceEdit
                                    ? 'hover:text-[#0066FF] dark:hover:text-[#60A5FA] underline decoration-dashed decoration-[#C4CDD5] dark:decoration-[#475569] underline-offset-4 cursor-pointer'
                                    : ''
                                }`}
                              >
                                {formatVnd(lineTotal)}
                              </button>
                            )}
                          </div>
                        </div>

                        <input
                          type="text"
                          value={item.itemNote}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateActiveCart((cart) => ({
                              ...cart,
                              items: cart.items.map((i) =>
                                i.lineId === item.lineId ? { ...i, itemNote: val } : i
                              ),
                            }));
                          }}
                          placeholder="Ghi chú sửa số đo (lên gấu, bóp eo...)"
                          className="mt-2 w-full px-2.5 py-1.5 text-[12.5px] bg-[#F9FAFB] dark:bg-[#1E293B] border border-[#DFE3E8] dark:border-[#2D3748] focus:border-[#0066FF] focus:bg-white dark:focus:bg-[#1E293B] rounded-md focus:outline-none text-[#454F5B] dark:text-[#CBD5E1] placeholder:text-[#919EAB]"
                        />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* (b) Cọc & Tùy chọn gập */}
          <div className="shrink-0 border-t border-[#DFE3E8] dark:border-[#2D3748] bg-white dark:bg-[#18202C] px-3.5 py-3 space-y-2.5">
            {(() => {
              const collateralMode: 'cash_deposit' | 'none' =
                activeCart.collateralType === 'cash_deposit' && !activeCart.cccdVerifiedNoDeposit
                  ? 'cash_deposit'
                  : 'none';

              return (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-[#F4F6F8] dark:bg-[#1E293B] border border-[#DFE3E8] dark:border-[#2D3748]">
                    {[
                      { id: 'cash_deposit' as const, label: 'Thu tiền cọc' },
                      { id: 'none' as const, label: 'Không cần cọc (Ảnh CCCD)' },
                    ].map((opt) => {
                      const active = collateralMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            updateActiveCart((c) => {
                              if (opt.id === 'cash_deposit') {
                                const suggested = computeSuggestedDeposit(c.items);
                                return {
                                  ...c,
                                  cccdVerifiedNoDeposit: false,
                                  collateralType: 'cash_deposit',
                                  securityDeposit:
                                    c.securityDeposit > 0 ? c.securityDeposit : suggested,
                                  depositManuallyEdited: true,
                                };
                              }
                              return {
                                ...c,
                                cccdVerifiedNoDeposit: true,
                                collateralType: 'none',
                                securityDeposit: 0,
                                depositManuallyEdited: true,
                              };
                            });
                          }}
                          className={`px-2 py-1.5 text-[12px] rounded transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-white dark:bg-[#0F172A] text-[#0052CC] dark:text-[#60A5FA] font-medium shadow-2xs border border-[#C5DCFF] dark:border-[#0066FF]/40'
                              : 'text-[#637381] dark:text-[#94A3B8] font-normal hover:text-[#212B36] dark:hover:text-white border border-transparent'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {collateralMode === 'cash_deposit' ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11.5px] text-[#637381] dark:text-[#94A3B8] mb-1">
                            Số tiền cọc (₫)
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={
                              activeCart.securityDeposit > 0
                                ? String(activeCart.securityDeposit)
                                : ''
                            }
                            onChange={(e) => {
                              const cleaned = e.target.value
                                .replace(/\D/g, '')
                                .replace(/^0+(?=\d)/, '');
                              const nextAmt = cleaned ? Number(cleaned) : 0;
                              updateActiveCart((c) => ({
                                ...c,
                                cccdVerifiedNoDeposit: false,
                                collateralType: 'cash_deposit',
                                securityDeposit: nextAmt,
                                depositManuallyEdited: true,
                              }));
                            }}
                            placeholder="0"
                            className={`w-full px-3 py-1.5 text-[13px] font-tabular text-right rounded-md ${inputBase}`}
                          />
                        </div>
                        <div>
                          <label className="block text-[11.5px] text-[#637381] dark:text-[#94A3B8] mb-1">
                            Hình thức nhận cọc
                          </label>
                          <select
                            value={activeCart.depositMethod || 'cash'}
                            onChange={(e) =>
                              updateActiveCart((c) => ({
                                ...c,
                                depositMethod: e.target.value as PaymentMethod,
                              }))
                            }
                            className={`w-full px-2.5 py-1.5 text-[12.5px] rounded-md ${inputBase}`}
                          >
                            <option value="cash">Tiền mặt</option>
                            <option value="transfer">Chuyển khoản</option>
                            <option value="card">Quẹt thẻ</option>
                            <option value="ewallet">Ví điện tử</option>
                          </select>
                        </div>
                      </div>

                      {(activeCart.depositMethod || 'cash') === 'transfer' &&
                        store.settings.bankAccounts.length > 0 && (
                          <select
                            aria-label="Tài khoản nhận cọc"
                            value={activeCart.depositBankId || defaultBank?.id || ''}
                            onChange={(e) =>
                              updateActiveCart((c) => ({
                                ...c,
                                depositBankId: e.target.value,
                              }))
                            }
                            className={`w-full px-2.5 py-1.5 text-[12px] font-tabular rounded-md ${inputBase}`}
                          >
                            {store.settings.bankAccounts.map((bank) => (
                              <option key={bank.id} value={bank.id}>
                                {bank.bankName} · {bank.accountNumber}
                              </option>
                            ))}
                          </select>
                        )}
                    </div>
                  ) : (
                    <div className="bg-[#E6F6F0] dark:bg-emerald-500/10 border border-[#B7E4D3] dark:border-emerald-500/25 rounded-md px-3 py-2 text-[12.5px]">
                      {selectedCustomer ? (
                        <>
                          <input
                            ref={cccdUploadRef}
                            type="file"
                            accept="image/*"
                            onChange={handleUploadCccdForSelectedCustomer}
                            className="hidden"
                          />
                          {selectedCustomer.cccdImage ? (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#007B55] dark:text-emerald-300 font-medium">
                                ✓ Khách đã có ảnh CCCD
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setZoomCccdImage(selectedCustomer.cccdImage!)}
                                  className="px-2.5 py-1 bg-white dark:bg-[#1E293B] border border-[#B7E4D3] dark:border-emerald-500/30 text-[#007B55] dark:text-emerald-200 rounded-md text-xs font-medium cursor-pointer"
                                >
                                  Xem ảnh
                                </button>
                                <button
                                  type="button"
                                  onClick={() => cccdUploadRef.current?.click()}
                                  className="px-2 py-1 btn-haravan-secondary rounded-md text-xs font-medium cursor-pointer"
                                >
                                  Đổi ảnh
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#454F5B] dark:text-[#94A3B8]">
                                Không thu cọc — chụp ảnh CCCD của khách.
                              </span>
                              <button
                                type="button"
                                onClick={() => cccdUploadRef.current?.click()}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 btn-haravan-secondary rounded-md cursor-pointer shrink-0 text-xs font-medium"
                              >
                                <Camera className="w-3.5 h-3.5" />
                                Chụp / Tải CCCD
                              </button>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#454F5B] dark:text-[#94A3B8]">
                            Chọn hoặc tạo khách ở trên để chụp ảnh CCCD.
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowNewCustomerModal(true)}
                            className="inline-flex items-center gap-1 px-2 py-1 btn-haravan-secondary rounded-md cursor-pointer shrink-0 text-xs font-medium"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Khách mới
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* 3 nút nhỏ mở phần nội dung gập bên dưới thanh cọc */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
              {[
                {
                  id: 'delivery' as const,
                  label: 'Giao tận nơi',
                  icon: Truck,
                  hasValue: activeCart.isDeliveryLater,
                },
                {
                  id: 'promo' as const,
                  label: 'Mã giảm giá',
                  icon: Tag,
                  hasValue:
                    Boolean(activeCart.promoCode.trim()) || activeCart.manualDiscount > 0,
                },
                {
                  id: 'note' as const,
                  label: 'Ghi chú',
                  icon: ClipboardText,
                  hasValue: Boolean(activeCart.orderNote.trim()),
                },
              ].map((btn) => {
                const isOpen = openOptionPanel === btn.id;
                const Icon = btn.icon;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() =>
                      setOpenOptionPanel((prev) => (prev === btn.id ? null : btn.id))
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      isOpen
                        ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/20 text-[#0052CC] dark:text-[#60A5FA] border-[#0066FF] font-medium'
                        : btn.hasValue
                        ? 'bg-[#E6F6F0] dark:bg-emerald-500/15 text-[#007B55] dark:text-emerald-300 border-[#B7E4D3] dark:border-emerald-500/30 font-medium'
                        : 'bg-[#F9FAFB] dark:bg-[#1E293B] text-[#637381] dark:text-[#94A3B8] border-[#DFE3E8] dark:border-[#374151] hover:text-[#212B36] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{btn.label}</span>
                  </button>
                );
              })}
            </div>

            {openOptionPanel === 'delivery' && (
              <div className="pt-1 space-y-2.5">
                <label className="flex items-center gap-2 text-[13px] font-normal text-[#212B36] dark:text-[#E2E8F0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeCart.isDeliveryLater}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      updateActiveCart((c) => ({
                        ...c,
                        isDeliveryLater: checked,
                        deliveryDate: c.deliveryDate || c.pickupDate,
                        deliveryTime: c.deliveryTime || '09:00',
                      }));
                    }}
                    className="w-4 h-4 rounded border-[#C4CDD5] accent-[#0066FF]"
                  />
                  Giao tận nơi (tự động nhắc nhở đến giờ giao)
                </label>
                {activeCart.isDeliveryLater && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11.5px] text-[#637381] dark:text-[#94A3B8] mb-1">
                          Ngày hẹn giao
                        </label>
                        <input
                          type="date"
                          value={activeCart.deliveryDate || activeCart.pickupDate}
                          onChange={(e) =>
                            updateActiveCart((c) => ({
                              ...c,
                              deliveryDate: e.target.value,
                            }))
                          }
                          className={`w-full px-3 py-1.5 text-[13px] font-tabular rounded-md ${inputBase}`}
                        />
                      </div>
                      <div>
                        <label className="block text-[11.5px] text-[#637381] dark:text-[#94A3B8] mb-1">
                          Giờ hẹn giao
                        </label>
                        <input
                          type="time"
                          value={activeCart.deliveryTime || '09:00'}
                          onChange={(e) =>
                            updateActiveCart((c) => ({
                              ...c,
                              deliveryTime: e.target.value,
                            }))
                          }
                          className={`w-full px-3 py-1.5 text-[13px] font-tabular rounded-md ${inputBase}`}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={activeCart.shippingAddress}
                        onChange={(e) =>
                          updateActiveCart((c) => ({
                            ...c,
                            shippingAddress: e.target.value,
                          }))
                        }
                        placeholder="Địa chỉ giao đồ..."
                        className={`col-span-2 px-3 py-1.5 text-[13px] rounded-md ${inputBase}`}
                      />
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={activeCart.shippingFee || ''}
                        onChange={(e) =>
                          updateActiveCart((c) => ({
                            ...c,
                            shippingFee: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        placeholder="Phí ship ₫"
                        className={`px-3 py-1.5 text-[13px] font-tabular text-right rounded-md ${inputBase}`}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {openOptionPanel === 'promo' && (
              <div className="pt-1 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={activeCart.promoCode}
                    onChange={(e) =>
                      updateActiveCart((c) => ({
                        ...c,
                        promoCode: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="Nhập mã giảm giá..."
                    className={`w-full px-3 py-1.5 text-[13px] font-tabular uppercase rounded-md ${inputBase}`}
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-[12.5px] text-[#637381] dark:text-[#94A3B8] shrink-0">
                      Giảm thêm:
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={activeCart.manualDiscount || ''}
                      onChange={(e) =>
                        updateActiveCart((c) => ({
                          ...c,
                          manualDiscount: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      placeholder="0 ₫"
                      className={`w-full px-3 py-1.5 text-[13px] font-tabular text-right rounded-md ${inputBase}`}
                    />
                  </div>
                </div>
                {financials.appliedPromoError && (
                  <p className="text-xs text-[#B72136] dark:text-rose-400">
                    {financials.appliedPromoError}
                  </p>
                )}
                {store.promotions.filter((p) => p.active).length === 0 ? (
                  <p className="text-xs text-[#637381] dark:text-[#94A3B8]">
                    Chưa có mã giảm giá nào đang hoạt động. Tạo mã tại mục Mã giảm giá.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {store.promotions
                      .filter((p) => p.active)
                      .map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            updateActiveCart((c) => ({ ...c, promoCode: p.code }))
                          }
                          className={`px-2.5 py-1 text-xs font-tabular rounded-md border cursor-pointer transition-colors ${
                            activeCart.promoCode === p.code
                              ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/25 border-[#0066FF] text-[#0052CC] dark:text-[#60A5FA] font-medium'
                              : 'bg-[#F9FAFB] dark:bg-[#1E293B] border-[#DFE3E8] dark:border-[#374151] text-[#637381] dark:text-[#94A3B8]'
                          }`}
                        >
                          {p.code}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}

            {openOptionPanel === 'note' && (
              <div className="pt-1">
                <textarea
                  rows={2}
                  value={activeCart.orderNote}
                  onChange={(e) =>
                    updateActiveCart((c) => ({ ...c, orderNote: e.target.value }))
                  }
                  placeholder="Ghi chú chung cho đơn thuê..."
                  className={`w-full px-3 py-1.5 text-[13px] rounded-md resize-none ${inputBase}`}
                />
              </div>
            )}
          </div>

          {/* (c) Tổng tiền + Thanh toán + Nút: dính cố định ở đáy cột */}
          <div className="shrink-0 border-t border-[#DFE3E8] dark:border-[#2D3748] bg-[#F9FAFB] dark:bg-[#141B26] p-3.5 space-y-2.5">

            {/* Financial Breakdown */}
            <div className="space-y-1.5 text-[13px] px-0.5">
              <div className="flex justify-between text-[#637381] dark:text-[#94A3B8]">
                <span>
                  Tạm tính ({activeCart.items.reduce((s, i) => s + i.quantity, 0)} chiếc ·{' '}
                  {financials.rentalDays} ngày)
                </span>
                <span className="font-tabular">{formatVnd(financials.subtotal)}</span>
              </div>
              {financials.discountTotal > 0 && (
                <div className="flex justify-between text-[#007B55] dark:text-emerald-400">
                  <span>Giảm giá / Mã giảm giá</span>
                  <span className="font-tabular">-{formatVnd(financials.discountTotal)}</span>
                </div>
              )}
              {financials.shippingFee > 0 && (
                <div className="flex justify-between text-[#637381] dark:text-[#94A3B8]">
                  <span>Phí ship</span>
                  <span className="font-tabular">{formatVnd(financials.shippingFee)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                <span className="text-[15px] font-medium text-[#212B36] dark:text-[#F1F5F9]">
                  Tổng tiền thuê
                </span>
                <span className="font-tabular text-[19px] font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                  {formatVnd(financials.totalAmount)}
                </span>
              </div>
            </div>

            {/* Payment Method & Multi-Tender Split */}
            <div className="bg-white dark:bg-[#18202C] border border-[#DFE3E8] dark:border-[#2D3748] rounded-md p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Hình thức thanh toán
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveCart((c) => {
                      const nextSplit = !c.isSplitPayment;
                      if (nextSplit) {
                        const existing = c.paymentSplits ?? [];
                        if (existing.length === 0) {
                          const firstAmt =
                            c.paidAmount > 0
                              ? Math.min(financials.totalAmount, c.paidAmount)
                              : 0;
                          const secondAmt = Math.max(
                            0,
                            financials.totalAmount - firstAmt
                          );
                          return {
                            ...c,
                            isSplitPayment: true,
                            paymentSplits: [
                              {
                                id: `sp-${Date.now()}-1`,
                                method: c.paymentMethod,
                                amount: firstAmt,
                                bankAccountId:
                                  c.paymentMethod === 'transfer'
                                    ? c.selectedBankId || defaultBank?.id || ''
                                    : defaultBank?.id || '',
                              },
                              {
                                id: `sp-${Date.now()}-2`,
                                method:
                                  c.paymentMethod === 'transfer'
                                    ? 'ewallet'
                                    : 'transfer',
                                amount: secondAmt,
                                bankAccountId: defaultBank?.id || '',
                              },
                            ],
                          };
                        }
                        return { ...c, isSplitPayment: true };
                      }
                      return {
                        ...c,
                        isSplitPayment: false,
                        paidAmount: financials.paidAmount,
                        cashReceived: financials.paidAmount,
                      };
                    })
                  }
                  className={`px-2.5 py-1 text-[11.5px] font-medium rounded border cursor-pointer transition-colors ${
                    activeCart.isSplitPayment
                      ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/20 text-[#0052CC] dark:text-[#60A5FA] border-[#0066FF]'
                      : 'bg-[#F9FAFB] dark:bg-[#1E293B] text-[#637381] dark:text-[#94A3B8] border-[#DFE3E8] dark:border-[#374151] hover:border-[#0066FF]'
                  }`}
                >
                  {activeCart.isSplitPayment ? 'Đang chia nhiều hình thức' : '+ Chia nhiều hình thức'}
                </button>
              </div>

              {!activeCart.isSplitPayment ? (
                <>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'cash', label: 'Tiền mặt' },
                        { id: 'transfer', label: 'Chuyển khoản' },
                        { id: 'card', label: 'Quẹt thẻ' },
                        { id: 'ewallet', label: 'Ví điện tử' },
                      ] as { id: PaymentMethod; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          updateActiveCart((c) => ({ ...c, paymentMethod: m.id }))
                        }
                        className={`py-1.5 text-xs rounded-md border cursor-pointer whitespace-nowrap transition-colors ${
                          activeCart.paymentMethod === m.id
                            ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/20 text-[#0052CC] dark:text-[#60A5FA] border-[#0066FF] font-medium'
                            : 'bg-[#F9FAFB] dark:bg-[#1E293B] text-[#637381] dark:text-[#94A3B8] border-[#DFE3E8] dark:border-[#374151] font-normal hover:bg-[#F4F6F8] dark:hover:bg-[#283548]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {activeCart.paymentMethod === 'transfer' && (
                    <div className="rounded-md bg-[#EEF4FF] dark:bg-[#0066FF]/10 border border-[#C5DCFF] dark:border-[#0066FF]/25 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                          Tài khoản ngân hàng nhận chuyển khoản:
                        </span>
                      </div>
                      {store.settings.bankAccounts.length === 0 ? (
                        <div className="text-xs text-[#B76E00] dark:text-amber-300">
                          Chưa cài đặt tài khoản ngân hàng. Hãy thêm tại mục Cài đặt.
                        </div>
                      ) : (
                        <select
                          aria-label="Tài khoản ngân hàng nhận tiền"
                          value={selectedTransferBank?.id ?? ''}
                          onChange={(e) =>
                            updateActiveCart((c) => ({
                              ...c,
                              selectedBankId: e.target.value,
                            }))
                          }
                          className={`w-full px-2.5 py-1.5 text-[12.5px] font-tabular rounded-md ${inputBase}`}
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

                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[13px] font-normal text-[#454F5B] dark:text-[#94A3B8] whitespace-nowrap">
                      Khách thanh toán:
                    </label>
                    <div className="flex items-center gap-1.5">
                      {[
                        { label: '30%', pct: 0.3 },
                        { label: '50%', pct: 0.5 },
                        { label: '100%', pct: 1 },
                      ].map((b) => (
                        <button
                          key={b.label}
                          type="button"
                          onClick={() => {
                            const amt = Math.round((financials.totalAmount * b.pct) / 1000) * 1000;
                            updateActiveCart((c) => ({
                              ...c,
                              paidAmount: amt,
                              cashReceived: amt,
                            }));
                          }}
                          className="px-2 py-1 text-xs font-tabular font-normal bg-[#F4F6F8] dark:bg-[#1E293B] border border-[#DFE3E8] dark:border-[#374151] hover:border-[#0066FF] hover:text-[#0066FF] text-[#454F5B] dark:text-[#CBD5E1] rounded-md cursor-pointer transition-colors"
                        >
                          {b.label}
                        </button>
                      ))}
                      <input
                        type="text"
                        inputMode="numeric"
                        value={activeCart.paidAmount > 0 ? String(activeCart.paidAmount) : ''}
                        onChange={(e) => {
                          const cleaned = e.target.value
                            .replace(/\D/g, '')
                            .replace(/^0+(?=\d)/, '');
                          const val = cleaned ? Number(cleaned) : 0;
                          updateActiveCart((c) => ({
                            ...c,
                            paidAmount: val,
                            cashReceived: val,
                          }));
                        }}
                        placeholder="0"
                        className={`w-32 px-2.5 py-1 text-sm font-tabular font-medium text-right rounded-md ${inputBase}`}
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-2">
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                    {(activeCart.paymentSplits ?? []).map((row, idx) => (
                      <div
                        key={row.id}
                        className="p-2 rounded-md border border-[#DFE3E8] dark:border-[#2D3748] bg-[#F9FAFB] dark:bg-[#1E293B]/60 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label={`Hình thức khoản ${idx + 1}`}
                            value={row.method}
                            onChange={(e) => {
                              const nextMethod = e.target.value as PaymentMethod;
                              updateActiveCart((c) => ({
                                ...c,
                                paymentSplits: (c.paymentSplits ?? []).map((sp) =>
                                  sp.id === row.id ? { ...sp, method: nextMethod } : sp
                                ),
                              }));
                            }}
                            className={`flex-1 min-w-[115px] px-2 py-1 text-xs rounded-md ${inputBase}`}
                          >
                            <option value="cash">Tiền mặt</option>
                            <option value="transfer">Chuyển khoản</option>
                            <option value="card">Quẹt thẻ</option>
                            <option value="ewallet">Ví điện tử</option>
                          </select>

                          <input
                            type="text"
                            inputMode="numeric"
                            value={row.amount > 0 ? String(row.amount) : ''}
                            onChange={(e) => {
                              const cleaned = e.target.value
                                .replace(/\D/g, '')
                                .replace(/^0+(?=\d)/, '');
                              const val = cleaned ? Number(cleaned) : 0;
                              updateActiveCart((c) => {
                                const current = [...(c.paymentSplits ?? [])];
                                const targetIdx = current.findIndex(
                                  (sp) => sp.id === row.id
                                );
                                if (targetIdx === -1) return c;
                                current[targetIdx] = {
                                  ...current[targetIdx],
                                  amount: val,
                                };

                                // Auto-cascade remaining amount to the rows below
                                if (targetIdx < current.length - 1) {
                                  const hasActiveLaterRows = current
                                    .slice(targetIdx + 2)
                                    .some((sp) => sp.amount > 0);
                                  if (!hasActiveLaterRows) {
                                    const prefixSum = current
                                      .slice(0, targetIdx + 1)
                                      .reduce((s, sp) => s + Math.max(0, sp.amount), 0);
                                    current[targetIdx + 1] = {
                                      ...current[targetIdx + 1],
                                      amount: Math.max(
                                        0,
                                        financials.totalAmount - prefixSum
                                      ),
                                    };
                                  } else {
                                    const lastIdx = current.length - 1;
                                    const sumBeforeLast = current
                                      .slice(0, lastIdx)
                                      .reduce((s, sp) => s + Math.max(0, sp.amount), 0);
                                    current[lastIdx] = {
                                      ...current[lastIdx],
                                      amount: Math.max(
                                        0,
                                        financials.totalAmount - sumBeforeLast
                                      ),
                                    };
                                  }
                                }

                                return {
                                  ...c,
                                  paymentSplits: current,
                                };
                              });
                            }}
                            placeholder="0"
                            className={`w-28 px-2 py-1 text-xs font-tabular font-medium text-right rounded-md ${inputBase}`}
                          />

                          {(activeCart.paymentSplits ?? []).length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveCart((c) => ({
                                  ...c,
                                  paymentSplits: (c.paymentSplits ?? []).filter(
                                    (sp) => sp.id !== row.id
                                  ),
                                }))
                              }
                              aria-label="Xóa dòng thanh toán"
                              className="p-1 text-[#919EAB] hover:text-[#B72136] dark:hover:text-rose-400 cursor-pointer"
                            >
                              <X weight="bold" className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {row.method === 'transfer' &&
                          store.settings.bankAccounts.length > 0 && (
                            <select
                              aria-label={`Tài khoản nhận khoản ${idx + 1}`}
                              value={row.bankAccountId || defaultBank?.id || ''}
                              onChange={(e) =>
                                updateActiveCart((c) => ({
                                  ...c,
                                  paymentSplits: (c.paymentSplits ?? []).map((sp) =>
                                    sp.id === row.id
                                      ? { ...sp, bankAccountId: e.target.value }
                                      : sp
                                  ),
                                }))
                              }
                              className={`w-full px-2 py-1 text-[11.5px] font-tabular rounded-md ${inputBase}`}
                            >
                              {store.settings.bankAccounts.map((bank) => (
                                <option key={bank.id} value={bank.id}>
                                  {bank.bankName} · {bank.accountNumber} · {bank.accountHolder}
                                </option>
                              ))}
                            </select>
                          )}
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveCart((c) => {
                          const existing = c.paymentSplits ?? [];
                          const currentSum = existing.reduce(
                            (s, sp) => s + Math.max(0, sp.amount),
                            0
                          );
                          const remainingToFill = Math.max(
                            0,
                            financials.totalAmount - currentSum
                          );
                          const usedMethods = new Set(existing.map((sp) => sp.method));
                          const nextMethod: PaymentMethod =
                            (['ewallet', 'card', 'transfer', 'cash'] as PaymentMethod[]).find(
                              (m) => !usedMethods.has(m)
                            ) ?? 'transfer';
                          return {
                            ...c,
                            paymentSplits: [
                              ...existing,
                              {
                                id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                                method: nextMethod,
                                amount: remainingToFill,
                                bankAccountId: defaultBank?.id || '',
                              },
                            ],
                          };
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 font-medium text-[#0066FF] dark:text-[#60A5FA] hover:bg-[#EEF4FF] dark:hover:bg-[#0066FF]/15 rounded cursor-pointer"
                    >
                      <Plus weight="bold" className="w-3.5 h-3.5" />
                      Thêm hình thức
                    </button>
                    <div className="flex items-center gap-2 font-tabular text-[#454F5B] dark:text-[#CBD5E1]">
                      {financials.remainingAmount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveCart((c) => {
                              const current = [...(c.paymentSplits ?? [])];
                              if (current.length === 0) return c;
                              const lastIdx = current.length - 1;
                              current[lastIdx] = {
                                ...current[lastIdx],
                                amount:
                                  Math.max(0, current[lastIdx].amount) +
                                  financials.remainingAmount,
                              };
                              return { ...c, paymentSplits: current };
                            })
                          }
                          className="text-[11px] font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                        >
                          Thu đủ phần thiếu
                        </button>
                      )}
                      <span>
                        Tổng đã nhập:{' '}
                        <strong className="text-[#212B36] dark:text-[#F1F5F9]">
                          {formatVnd(financials.rawPaidInput)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {financials.splitOverpaid && (
                    <div className="px-2.5 py-1.5 rounded bg-[#FFEBE9] dark:bg-rose-500/15 border border-[#FFCAC4] dark:border-rose-500/30 text-[12px] text-[#B72136] dark:text-rose-300 font-medium">
                      Tổng thanh toán đang vượt quá tổng tiền thuê{' '}
                      {formatVnd(financials.rawPaidInput - financials.totalAmount)}. Vui lòng điều chỉnh lại.
                    </div>
                  )}
                </div>
              )}

              {((!activeCart.isSplitPayment &&
                activeCart.paymentMethod === 'cash' &&
                financials.paidAmount > 0) ||
                (activeCart.isSplitPayment && financials.splitCashAmount > 0)) && (
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="text-[#637381] dark:text-[#94A3B8]">
                    Tiền mặt khách đưa:
                  </span>
                  <div className="flex items-center gap-3">
                    {financials.changeDue > 0 && (
                      <span className="text-[#007B55] dark:text-emerald-400 font-tabular font-medium">
                        Thối lại: {formatVnd(financials.changeDue)}
                      </span>
                    )}
                    <input
                      type="text"
                      inputMode="numeric"
                      value={activeCart.cashReceived > 0 ? String(activeCart.cashReceived) : ''}
                      onChange={(e) => {
                        const cleaned = e.target.value
                          .replace(/\D/g, '')
                          .replace(/^0+(?=\d)/, '');
                        updateActiveCart((c) => ({
                          ...c,
                          cashReceived: cleaned ? Number(cleaned) : 0,
                        }));
                      }}
                      placeholder="0"
                      className={`w-32 px-2.5 py-1 text-[13px] font-tabular text-right rounded-md ${inputBase}`}
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-between text-[13px] pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                <span className="text-[#637381] dark:text-[#94A3B8]">Còn thiếu:</span>
                <span
                  className={`font-tabular font-semibold ${
                    financials.remainingAmount > 0
                      ? 'text-[#B76E00] dark:text-amber-400'
                      : 'text-[#007B55] dark:text-emerald-400'
                  }`}
                >
                  {formatVnd(financials.remainingAmount)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {store.settings.allowTempBill && (
                <button
                  type="button"
                  onClick={handlePrintTempBill}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-4 h-4" />
                  In phiếu tạm
                </button>
              )}
              <button
                type="button"
                onClick={!activeShift ? onOpenShiftClick : handleCheckout}
                className="flex-1 min-h-[42px] py-2 px-5 text-sm font-medium rounded-md whitespace-nowrap inline-flex items-center justify-center gap-2 btn-haravan-primary cursor-pointer"
              >
                {!activeShift ? (
                  <>
                    <LockKeyOpen className="w-4 h-4" />
                    Mở ca để tạo đơn
                  </>
                ) : financials.paidAmount < financials.totalAmount ? (
                  'Đặt lịch & Tạo đơn thuê (F9)'
                ) : (
                  'Thanh toán & Hoàn tất (F9)'
                )}
              </button>
            </div>
          </div>
        </section>
      </div>

      {showNewCustomerModal && (
        <QuickCustomerModal
          initialPhoneOrName={customerSearch}
          onClose={() => setShowNewCustomerModal(false)}
          onSave={(newCustomer) => {
            onSaveCustomer(newCustomer);
            updateActiveCart((c) => {
              const suggested = computeSuggestedDeposit(c.items);
              const keepDeposit =
                (c.depositManuallyEdited &&
                  c.collateralType === 'cash_deposit' &&
                  c.securityDeposit > 0) ||
                (!c.depositManuallyEdited && suggested > 0);
              return {
                ...c,
                customerId: newCustomer.id,
                shippingAddress: c.shippingAddress || newCustomer.address,
                cccdVerifiedNoDeposit: !keepDeposit,
                collateralType: keepDeposit ? 'cash_deposit' : 'none',
                securityDeposit: keepDeposit
                  ? c.depositManuallyEdited
                    ? c.securityDeposit
                    : suggested
                  : 0,
              };
            });
            setCustomerSearch('');
            setShowNewCustomerModal(false);
            showToast(`Đã lưu khách hàng ${newCustomer.name}.`);
          }}
        />
      )}

      {zoomCccdImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setZoomCccdImage(null)}
        >
          <div
            className="haravan-card rounded-lg p-5 max-w-lg w-full space-y-3 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-sm font-medium text-[#212B36] dark:text-[#F1F5F9]">
              <span>Ảnh CCCD đã lưu trên hồ sơ</span>
              <button
                type="button"
                onClick={() => setZoomCccdImage(null)}
                className="p-1.5 text-[#637381] hover:text-[#212B36] dark:hover:text-white rounded-md hover:bg-[#F4F6F8] dark:hover:bg-[#1E293B] cursor-pointer"
              >
                <X weight="bold" className="w-4 h-4" />
              </button>
            </div>
            <img
              src={zoomCccdImage}
              alt="Ảnh CCCD phóng to"
              className="w-full max-h-[70vh] object-contain rounded-md bg-[#F4F6F8] dark:bg-[#0F141C]"
            />
          </div>
        </div>
      )}

      {receiptPreview && (
        <ReceiptModal
          order={receiptPreview.order}
          settings={store.settings}
          isTempBill={receiptPreview.isTemp}
          onClose={() => setReceiptPreview(null)}
        />
      )}

      {pendingCloseCart && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4"
          onClick={() => setPendingCloseCartId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="close-draft-cart-title"
            className="w-full max-w-md haravan-card rounded-lg shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFE3E8] dark:border-[#2D3748]">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-md bg-[#FFF7E6] dark:bg-amber-500/15 border border-[#FFE1A8] dark:border-amber-500/30 flex items-center justify-center text-[#B76E00] dark:text-amber-300 shrink-0">
                  <Warning className="w-4 h-4" />
                </span>
                <h2
                  id="close-draft-cart-title"
                  className="text-[16px] font-semibold text-[#212B36] dark:text-[#F1F5F9]"
                >
                  Đóng {pendingCloseCart.label} đang nhập dở?
                </h2>
              </div>
              <button
                type="button"
                aria-label="Giữ lại đơn"
                onClick={() => setPendingCloseCartId(null)}
                className="p-1.5 text-[#637381] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/10 rounded-md cursor-pointer transition-colors"
              >
                <X weight="bold" className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <p className="text-[13.5px] text-[#454F5B] dark:text-[#CBD5E1] leading-relaxed">
                Đơn này đang có dữ liệu chưa lưu. Nếu đóng, toàn bộ thông tin đang nhập trên{' '}
                <span className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                  {pendingCloseCart.label}
                </span>{' '}
                sẽ bị mất.
              </p>

              <div className="haravan-subtle rounded-md px-3.5 py-2.5 text-[12.5px] text-[#637381] dark:text-[#94A3B8] space-y-1">
                {(() => {
                  const qty = pendingCloseCart.items.reduce((sum, i) => sum + i.quantity, 0);
                  const draftCustomer = pendingCloseCart.customerId
                    ? store.customers.find((c) => c.id === pendingCloseCart.customerId)
                    : null;
                  const draftTotal = calculateCartFinancials(
                    pendingCloseCart,
                    store.promotions
                  ).totalAmount;
                  return (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span>Sản phẩm đã chọn:</span>
                        <span className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                          {qty} chiếc
                        </span>
                      </div>
                      {draftCustomer && (
                        <div className="flex items-center justify-between gap-2">
                          <span>Khách hàng:</span>
                          <span className="font-medium text-[#212B36] dark:text-[#F1F5F9] truncate max-w-[220px]">
                            {draftCustomer.name}
                          </span>
                        </div>
                      )}
                      {draftTotal > 0 && (
                        <div className="flex items-center justify-between gap-2">
                          <span>Tạm tính đơn:</span>
                          <span className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                            {formatVnd(draftTotal)}
                          </span>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-[#DFE3E8] dark:border-[#2D3748] bg-[#F9FAFB] dark:bg-[#1E293B]/60">
              <button
                type="button"
                onClick={() => setPendingCloseCartId(null)}
                className="min-h-[36px] px-4 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
              >
                Giữ lại đơn
              </button>
              <button
                type="button"
                onClick={() => {
                  const idToClose = pendingCloseCart.id;
                  setPendingCloseCartId(null);
                  closeCartImmediately(idToClose);
                }}
                className="min-h-[36px] px-4 py-1.5 text-[13px] font-medium bg-[#B72136] hover:bg-[#991B2C] text-white rounded-md cursor-pointer whitespace-nowrap transition-colors"
              >
                Đóng đơn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
