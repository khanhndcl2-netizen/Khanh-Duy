import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildUnitsFromProductsAndOrders,
  createEmptyStoreData,
  createSeedData,
  DEFAULT_RECEIPT_DESIGN,
} from '../data/seedData';
import type { LocalFileSystemHandleWithPermission } from '../types/electron';
import {
  DEFAULT_PRODUCT_CATEGORIES,
  type AoDaiProduct,
  type CashShift,
  type CashTransaction,
  type Customer,
  type GarmentUnitStatus,
  type OrderCounter,
  type OrderEvent,
  type PaymentMethod,
  type PaymentRecord,
  type PosStoreData,
  type Promotion,
  type RentalOrder,
  type ShopSettings,
} from '../types/pos';
import { calculateShiftCashMetrics, getLineItemNetTotal } from '../utils/availability';
import {
  calcRentalDays,
  formatDateVn,
  formatVnd,
  getPaymentMethodLabel,
  getTodayIso,
} from '../utils/format';
import {
  getOrderBaseTotal,
  getOrderHeldSecurityDeposit,
  normalizeCashLedger,
} from '../utils/ledger';
import {
  classifySettlePaymentParts,
  getNextOrderNumber,
  validateAddOrder,
  validateCancelOrder,
  validateChangeOrderSize,
  validateCloseShift,
  validateCompleteOrderReturn,
  validateHandoverOrder,
  validateRefundOrder,
  validateRescheduleOrder,
  validateSettleOrderPayment,
  type ChangeOrderSizeRulePayload,
  type RefundOrderRulePayload,
  type RescheduleOrderRulePayload,
} from '../utils/orderRules';
import {
  clearSavedDirectoryHandle,
  ensureDailyBackupInDirectoryHandle,
  getSavedDirectoryHandle,
  isElectronDesktop,
  readDatabaseFromDirectoryHandle,
  saveDirectoryHandle,
  supportsBrowserDirectorySync,
  verifyHandlePermission,
  writeDatabaseToDirectoryHandle,
  type StorageStatus,
} from '../utils/localPersistence';

const LOCAL_CACHE_KEY = 'emlua_aodai_pos_cache_v3';

function parseLegacyBankInfo(bankInfo?: string) {
  const parts = (bankInfo || '')
    .split(/[·|\-]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return [];
  return [
    {
      id: 'bank-1',
      bankName: parts[0] || 'Ngân hàng',
      accountNumber: parts[1] || '',
      accountHolder: parts[2] || '',
      isDefault: true,
    },
  ];
}

function getShiftStaffName(shifts: CashShift[], shiftId?: string): string | undefined {
  const shift = shiftId
    ? shifts.find((s) => s.id === shiftId)
    : shifts.find((s) => s.status === 'open');
  const name = shift?.staffName?.trim();
  return name || undefined;
}

function normalizeOrderCounter(
  orders: RentalOrder[],
  rawCounter?: OrderCounter,
  todayIso = getTodayIso()
): OrderCounter {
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
    rawCounter && rawCounter.month === ym && Number.isFinite(rawCounter.seq)
      ? Math.max(0, Math.floor(rawCounter.seq))
      : 0;
  return {
    month: ym,
    seq: Math.max(counterSeq, maxExisting),
  };
}

export function normalizeStore(raw: PosStoreData): PosStoreData {
  const products = Array.isArray(raw.products)
    ? raw.products.map((p) => ({
        ...p,
        securityDeposit:
          typeof p.securityDeposit === 'number' && Number.isFinite(p.securityDeposit)
            ? Math.max(0, p.securityDeposit)
            : 0,
      }))
    : [];
  const rawOrders = Array.isArray(raw.orders) ? raw.orders : [];
  const orders = rawOrders.map((o) => {
    const rawItems = Array.isArray(o.items) ? o.items : [];
    const needsBaseDaysCheck = rawItems.some((item) => item.baseDays === undefined);
    let inferredLegacyBaseDays = 1;
    if (needsBaseDaysCheck && o.rentalDays > 1) {
      const calcSubtotal = (bd: number) =>
        rawItems.reduce((sum, it) => {
          if (typeof it.customTotalOverride === 'number') {
            return sum + Math.max(0, it.customTotalOverride);
          }
          const extra = Math.max(0, o.rentalDays - bd);
          const line = (it.unitPrice + extra * it.extraDayFee) * it.quantity;
          return sum + Math.max(0, line - it.discountAmount * it.quantity);
        }, 0);
      const sub3 = calcSubtotal(3);
      const sub1 = calcSubtotal(1);
      if (o.subtotal === sub3 && sub3 !== sub1) {
        inferredLegacyBaseDays = 3;
      }
    }
    const items = rawItems.map((it) => ({
      ...it,
      baseDays:
        typeof it.baseDays === 'number' && Number.isFinite(it.baseDays) && it.baseDays >= 1
          ? Math.floor(it.baseDays)
          : inferredLegacyBaseDays,
    }));

    const rawCollateral = o.collateralType as string | undefined;
    const normalizedCollateral =
      rawCollateral === 'cash_deposit' ? ('cash_deposit' as const) : ('none' as const);
    const hasCashDep =
      normalizedCollateral === 'cash_deposit' &&
      !o.cccdVerifiedNoDeposit &&
      typeof o.securityDeposit === 'number' &&
      o.securityDeposit > 0;
    const rawForfeited =
      typeof o.depositForfeitedAmount === 'number' && Number.isFinite(o.depositForfeitedAmount)
        ? Math.max(0, o.depositForfeitedAmount)
        : undefined;
    const depositOffsetAmount =
      typeof o.depositOffsetAmount === 'number' && Number.isFinite(o.depositOffsetAmount)
        ? Math.max(0, o.depositOffsetAmount)
        : 0;

    let depositRefundedAmount =
      typeof o.depositRefundedAmount === 'number' && Number.isFinite(o.depositRefundedAmount)
        ? Math.max(0, o.depositRefundedAmount)
        : undefined;

    if (
      hasCashDep &&
      o.depositRefunded &&
      depositRefundedAmount === undefined &&
      o.status !== 'cancelled'
    ) {
      depositRefundedAmount = Math.max(0, o.securityDeposit - depositOffsetAmount);
    }

    let depositForfeitedAmount = rawForfeited;
    if (o.status === 'cancelled' && hasCashDep && rawForfeited === undefined) {
      if (o.depositRefunded && depositRefundedAmount === undefined) {
        depositRefundedAmount = Math.max(0, o.securityDeposit - depositOffsetAmount);
        depositForfeitedAmount = 0;
      } else {
        depositForfeitedAmount = Math.max(
          0,
          o.securityDeposit - (depositRefundedAmount || 0) - depositOffsetAmount
        );
      }
    }

    const withItems = { ...o, items };

    return {
      ...withItems,
      collateralType: normalizedCollateral,
      depositOffsetAmount: depositOffsetAmount > 0 ? depositOffsetAmount : o.depositOffsetAmount,
      depositRefundedAmount,
      depositForfeitedAmount,
      depositRefunded:
        o.status === 'cancelled' && hasCashDep ? true : Boolean(o.depositRefunded),
      rescheduleFee:
        typeof o.rescheduleFee === 'number' && Number.isFinite(o.rescheduleFee)
          ? Math.max(0, o.rescheduleFee)
          : 0,
      refundedAmount:
        typeof o.refundedAmount === 'number' && Number.isFinite(o.refundedAmount)
          ? Math.max(0, o.refundedAmount)
          : undefined,
      handedOverAt:
        typeof o.handedOverAt === 'string' && o.handedOverAt ? o.handedOverAt : undefined,
      events: Array.isArray(o.events) ? o.events : undefined,
      baseTotalAmount: getOrderBaseTotal(withItems),
    };
  });
  const existingUnits = Array.isArray(raw.units) ? raw.units : [];
  const seedSettings = createSeedData().settings;
  const rawSettings = raw.settings ?? seedSettings;

  const bankAccounts =
    Array.isArray(rawSettings.bankAccounts) && rawSettings.bankAccounts.length > 0
      ? rawSettings.bankAccounts
      : Array.isArray(rawSettings.bankAccounts)
      ? []
      : parseLegacyBankInfo(rawSettings.bankInfo);
  const primaryBank = bankAccounts.find((b) => b.isDefault) ?? bankAccounts[0];
  const bankInfo = primaryBank
    ? [primaryBank.bankName, primaryBank.accountNumber, primaryBank.accountHolder]
        .filter(Boolean)
        .join(' · ')
    : rawSettings.bankInfo || '';

  const mergedCategories = Array.from(
    new Set(
      [
        ...(Array.isArray(raw.categories) && raw.categories.length > 0
          ? raw.categories
          : DEFAULT_PRODUCT_CATEGORIES),
        ...products.map((p) => (p.category || '').trim()),
      ]
        .map((c) => c.trim())
        .filter((c) => Boolean(c) && c !== 'Tất cả')
    )
  );

  return {
    ...raw,
    settings: {
      ...seedSettings,
      ...rawSettings,
      bankAccounts,
      bankInfo,
      receiptDesign: {
        ...DEFAULT_RECEIPT_DESIGN,
        ...(rawSettings.receiptDesign ?? {}),
      },
    },
    products,
    categories: mergedCategories,
    customers: Array.isArray(raw.customers) ? raw.customers : [],
    orders,
    orderCounter: normalizeOrderCounter(orders, raw.orderCounter),
    units:
      existingUnits.length > 0
        ? existingUnits
        : buildUnitsFromProductsAndOrders(products, orders),
    shifts: Array.isArray(raw.shifts) ? raw.shifts : [],
    cashTransactions: normalizeCashLedger(orders, raw.cashTransactions),
    promotions: Array.isArray(raw.promotions)
      ? raw.promotions.map((p) => ({
          ...p,
          usedCount: typeof p.usedCount === 'number' ? p.usedCount : 0,
        }))
      : [],
  };
}

export function usePosStore() {
  const [store, setStore] = useState<PosStoreData>(() => {
    try {
      const cached = localStorage.getItem(LOCAL_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as PosStoreData;
        if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.orders)) {
          return normalizeStore(parsed);
        }
      }
    } catch {
      // ignore local cache parse error
    }
    return createSeedData();
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const directoryHandleRef = useRef<LocalFileSystemHandleWithPermission | null>(null);
  const queuedStoreRef = useRef<PosStoreData | null>(null);
  const isWritingRef = useRef(false);

  const [storageStatus, setStorageStatus] = useState<StorageStatus>(() => ({
    mode: isElectronDesktop() ? 'electron-disk' : 'browser-cache',
    pathLabel: isElectronDesktop()
      ? 'Đang khởi tạo thư mục dữ liệu trên máy...'
      : 'Bộ nhớ trình duyệt & Máy chủ cục bộ',
    folderName: null,
    needsFolderPermission: false,
    canChooseFolder: isElectronDesktop() || supportsBrowserDirectorySync(),
    canOpenFolder: isElectronDesktop(),
    lastSavedAt: null,
    platform:
      typeof window !== 'undefined' && window.electronStore?.platform
        ? window.electronStore.platform
        : typeof navigator !== 'undefined'
        ? navigator.platform
        : 'unknown',
  }));

  const writeStoreOnce = useCallback(async (next: PosStoreData) => {
    try {
      localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota error
    }

    if (isElectronDesktop() && window.electronStore) {
      try {
        const res = await window.electronStore.writeStore(next);
        setSaveError(null);
        setStorageStatus((prev) => ({
          ...prev,
          mode: 'electron-disk',
          pathLabel: res.dbFilePath,
          lastSavedAt: res.savedAt,
        }));
      } catch {
        setSaveError('Không thể ghi tệp pos-database.json trên ổ đĩa.');
      }
      return;
    }

    let wroteBrowserFolder = false;
    if (directoryHandleRef.current) {
      try {
        const perm = await verifyHandlePermission(directoryHandleRef.current, false);
        if (perm === 'granted') {
          const savedAt = await writeDatabaseToDirectoryHandle(
            directoryHandleRef.current,
            next
          );
          wroteBrowserFolder = true;
          setSaveError(null);
          setStorageStatus((prev) => ({
            ...prev,
            mode: 'browser-folder',
            needsFolderPermission: false,
            lastSavedAt: savedAt,
          }));
        } else {
          setStorageStatus((prev) => ({
            ...prev,
            needsFolderPermission: true,
          }));
        }
      } catch {
        setStorageStatus((prev) => ({
          ...prev,
          needsFolderPermission: true,
        }));
      }
    }

    try {
      const res = await fetch('/api/store', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (res.ok) {
        setSaveError(null);
        if (!wroteBrowserFolder) {
          setStorageStatus((prev) => ({
            ...prev,
            mode: directoryHandleRef.current ? prev.mode : 'local-server',
            pathLabel: directoryHandleRef.current
              ? prev.pathLabel
              : 'data/pos-database.json',
            lastSavedAt: new Date().toISOString(),
          }));
        }
      } else if (!wroteBrowserFolder) {
        setSaveError('Không thể đồng bộ dữ liệu xuống ổ đĩa.');
      }
    } catch {
      if (!wroteBrowserFolder) {
        setSaveError('Đang lưu tạm ngoại tuyến trên máy.');
      }
    }
  }, []);

  const syncNextStoreToStorage = useCallback(
    async (next: PosStoreData) => {
      try {
        localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota error
      }
      queuedStoreRef.current = next;
      if (isWritingRef.current) return;
      isWritingRef.current = true;
      setIsSaving(true);
      try {
        while (queuedStoreRef.current) {
          const payload = queuedStoreRef.current;
          queuedStoreRef.current = null;
          await writeStoreOnce(payload);
        }
      } finally {
        isWritingRef.current = false;
        setIsSaving(false);
      }
    },
    [writeStoreOnce]
  );

  useEffect(() => {
    let active = true;
    setIsLoading(true);

    async function loadInitialStore() {
      // 1. Electron Desktop mode: read/write directly to local OS folder
      if (isElectronDesktop() && window.electronStore) {
        try {
          const [info, diskData] = await Promise.all([
            window.electronStore.getStorageInfo(),
            window.electronStore.readStore(),
          ]);

          if (!active) return;

          if (diskData && Array.isArray(diskData.products)) {
            const normalized = normalizeStore(diskData);
            setStore(normalized);
            try {
              localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(normalized));
            } catch {
              // ignore
            }
            setStorageStatus({
              mode: 'electron-disk',
              pathLabel: info.dbFilePath,
              folderName: info.dataDir,
              needsFolderPermission: false,
              canChooseFolder: true,
              canOpenFolder: true,
              lastSavedAt: null,
              platform: info.platform,
            });
          } else {
            const seed = createSeedData();
            setStore(seed);
            const writeRes = await window.electronStore.writeStore(seed);
            if (!active) return;
            setStorageStatus({
              mode: 'electron-disk',
              pathLabel: writeRes.dbFilePath,
              folderName: writeRes.dataDir,
              needsFolderPermission: false,
              canChooseFolder: true,
              canOpenFolder: true,
              lastSavedAt: writeRes.savedAt,
              platform: info.platform,
            });
          }
        } catch {
          // fallback smoothly to cached/seed data
        } finally {
          if (active) setIsLoading(false);
        }
        return;
      }

      // 2. Web / PWA mode: check linked local directory handle first, then /api/store
      let loadedFromFolder = false;
      const savedHandle = await getSavedDirectoryHandle();
      if (savedHandle && active) {
        directoryHandleRef.current = savedHandle;
        const perm = await verifyHandlePermission(savedHandle, false);
        if (perm === 'granted') {
          const folderData = await readDatabaseFromDirectoryHandle(savedHandle);
          if (folderData && active) {
            const normalized = normalizeStore(folderData);
            setStore(normalized);
            try {
              localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(normalized));
            } catch {
              // ignore
            }
            loadedFromFolder = true;
          }
          if (active) {
            setStorageStatus((prev) => ({
              ...prev,
              mode: 'browser-folder',
              folderName: savedHandle.name,
              pathLabel: `${savedHandle.name}/pos-database.json`,
              needsFolderPermission: false,
              canChooseFolder: supportsBrowserDirectorySync(),
            }));
          }
        } else if (active) {
          setStorageStatus((prev) => ({
            ...prev,
            mode: 'browser-folder',
            folderName: savedHandle.name,
            pathLabel: `${savedHandle.name}/pos-database.json (Chờ cấp quyền lại)`,
            needsFolderPermission: true,
            canChooseFolder: supportsBrowserDirectorySync(),
          }));
        }
      }

      if (!loadedFromFolder) {
        try {
          const res = await fetch('/api/store');
          if (res.ok) {
            const data = (await res.json()) as PosStoreData;
            if (active && data && Array.isArray(data.products)) {
              const normalized = normalizeStore(data);
              setStore(normalized);
              try {
                localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(normalized));
              } catch {
                // ignore
              }
              setStorageStatus((prev) => ({
                ...prev,
                mode: prev.folderName ? prev.mode : 'local-server',
                pathLabel: prev.folderName ? prev.pathLabel : 'data/pos-database.json',
              }));
            }
          }
        } catch {
          // Offline fallback uses localStorage cache
        }
      }

      if (active) {
        setIsLoading(false);
      }
    }

    loadInitialStore();
    return () => {
      active = false;
    };
  }, []);

  const persistStore = useCallback(
    (updater: (prev: PosStoreData) => PosStoreData) => {
      setStore((prev) => {
        const rawNext = updater(prev);
        if (rawNext === prev) {
          return prev;
        }
        const next = normalizeStore(rawNext);
        queueMicrotask(() => {
          void syncNextStoreToStorage(next);
        });
        return next;
      });
    },
    [syncNextStoreToStorage]
  );

  const chooseLocalFolder = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    if (isElectronDesktop() && window.electronStore) {
      const res = await window.electronStore.chooseDataFolder();
      if (res.cancelled || !res.dataDir || !res.dbFilePath) {
        return { ok: false, message: 'Đã hủy chọn thư mục.' };
      }
      if (res.migratedData) {
        const normalized = normalizeStore(res.migratedData);
        setStore(normalized);
        try {
          localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(normalized));
        } catch {
          // ignore
        }
      }
      setStorageStatus((prev) => ({
        ...prev,
        mode: 'electron-disk',
        folderName: res.dataDir ?? null,
        pathLabel: res.dbFilePath ?? prev.pathLabel,
        needsFolderPermission: false,
        lastSavedAt: new Date().toISOString(),
      }));
      return {
        ok: true,
        message: `Đã chuyển thư mục lưu dữ liệu sang ${res.dataDir}`,
      };
    }

    if (!supportsBrowserDirectorySync() || !window.showDirectoryPicker) {
      return {
        ok: false,
        message:
          'Trình duyệt này chưa hỗ trợ chọn thư mục trực tiếp. Hãy dùng Chrome/Edge trên máy tính hoặc bản Desktop (.exe / .dmg).',
      };
    }

    try {
      const handle = await window.showDirectoryPicker({
        id: 'lam-an-pos-data',
        mode: 'readwrite',
        startIn: 'documents',
      });
      const perm = await verifyHandlePermission(handle, true);
      if (perm !== 'granted') {
        return { ok: false, message: 'Chưa được cấp quyền ghi vào thư mục đã chọn.' };
      }

      await saveDirectoryHandle(handle);
      directoryHandleRef.current = handle;

      const existing = await readDatabaseFromDirectoryHandle(handle);
      if (existing) {
        const normalized = normalizeStore(existing);
        setStore(normalized);
        try {
          localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(normalized));
        } catch {
          // ignore
        }
        setStorageStatus((prev) => ({
          ...prev,
          mode: 'browser-folder',
          folderName: handle.name,
          pathLabel: `${handle.name}/pos-database.json`,
          needsFolderPermission: false,
          lastSavedAt: new Date().toISOString(),
        }));
        return {
          ok: true,
          message: `Đã tải dữ liệu từ thư mục ${handle.name}/pos-database.json`,
        };
      }

      const savedAt = await writeDatabaseToDirectoryHandle(handle, store);
      setStorageStatus((prev) => ({
        ...prev,
        mode: 'browser-folder',
        folderName: handle.name,
        pathLabel: `${handle.name}/pos-database.json`,
        needsFolderPermission: false,
        lastSavedAt: savedAt,
      }));
      return {
        ok: true,
        message: `Đã liên kết và lưu pos-database.json vào thư mục "${handle.name}".`,
      };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return { ok: false, message: 'Đã hủy chọn thư mục.' };
      }
      return { ok: false, message: 'Không thể liên kết thư mục trên máy.' };
    }
  }, [store]);

  const reconnectLocalFolder = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    const handle = directoryHandleRef.current ?? (await getSavedDirectoryHandle());
    if (!handle) {
      return chooseLocalFolder();
    }
    const perm = await verifyHandlePermission(handle, true);
    if (perm !== 'granted') {
      return { ok: false, message: 'Chưa được cấp quyền ghi vào thư mục.' };
    }
    directoryHandleRef.current = handle;
    const savedAt = await writeDatabaseToDirectoryHandle(handle, store);
    setStorageStatus((prev) => ({
      ...prev,
      mode: 'browser-folder',
      folderName: handle.name,
      pathLabel: `${handle.name}/pos-database.json`,
      needsFolderPermission: false,
      lastSavedAt: savedAt,
    }));
    return {
      ok: true,
      message: `Đã kết nối lại thư mục "${handle.name}".`,
    };
  }, [chooseLocalFolder, store]);

  const disconnectLocalFolder = useCallback(async () => {
    directoryHandleRef.current = null;
    await clearSavedDirectoryHandle();
    setStorageStatus((prev) => ({
      ...prev,
      mode: 'local-server',
      folderName: null,
      pathLabel: 'data/pos-database.json',
      needsFolderPermission: false,
    }));
  }, []);

  const openLocalFolder = useCallback(async () => {
    if (isElectronDesktop() && window.electronStore) {
      await window.electronStore.openDataFolder();
    }
  }, []);

  const ensureDailyBackup = useCallback(async () => {
    if (isElectronDesktop() && window.electronStore?.ensureDailyBackup) {
      try {
        await window.electronStore.ensureDailyBackup();
      } catch (err) {
        console.error('[backup] Lỗi gọi sao lưu hằng ngày (Electron):', err);
      }
      return;
    }

    if (directoryHandleRef.current) {
      try {
        const perm = await verifyHandlePermission(directoryHandleRef.current, false);
        if (perm === 'granted') {
          await ensureDailyBackupInDirectoryHandle(directoryHandleRef.current);
        }
      } catch (err) {
        console.error('[backup] Lỗi sao lưu hằng ngày (Thư mục trình duyệt):', err);
      }
    }

    try {
      await fetch('/api/store/backup', { method: 'POST' });
    } catch (err) {
      console.error('[backup] Lỗi gọi sao lưu hằng ngày (Express):', err);
    }
  }, []);

  // Create order: assign physical units if renting immediately, freeze baseTotalAmount, and append immutable ledger entries
  const addOrder = useCallback(
    (order: RentalOrder, shiftId: string) => {
      persistStore((prev) => {
        const check = validateAddOrder(prev, order, shiftId);
        if (!check.ok) {
          return prev;
        }
        const now = new Date().toISOString();
        const staffName = getShiftStaffName(prev.shifts, shiftId);
        const todayIso = getTodayIso();
        const ym = todayIso.replace(/-/g, '').slice(2, 6);
        const generated = getNextOrderNumber(prev.orders, prev.orderCounter, todayIso);
        const hasCollisionOrTemp =
          !order.orderNumber ||
          order.orderNumber === 'TAM-TINH' ||
          prev.orders.some((o) => o.orderNumber === order.orderNumber);
        const finalOrderNumber = hasCollisionOrTemp ? generated.orderNumber : order.orderNumber;
        const parsedMatch = new RegExp(`^AD-${ym}-(\\d+)$`).exec(finalOrderNumber);
        const parsedSeq = parsedMatch ? Number(parsedMatch[1]) : 0;
        const nextOrderCounter: OrderCounter =
          parsedMatch && Number.isFinite(parsedSeq)
            ? { month: ym, seq: Math.max(generated.nextCounter.seq, parsedSeq) }
            : generated.nextCounter;

        const nextUnits = [...prev.units];
        const nextItems = order.items.map((item) => {
          const assignedIds: string[] = [];
          if (order.status === 'renting') {
            let needed = item.quantity;
            for (let i = 0; i < nextUnits.length && needed > 0; i++) {
              const u = nextUnits[i];
              if (
                u.productId === item.productId &&
                u.size === item.size &&
                u.status === 'available'
              ) {
                nextUnits[i] = {
                  ...u,
                  status: 'rented',
                  currentOrderId: order.id,
                  updatedAt: now,
                };
                assignedIds.push(u.id);
                needed--;
              }
            }
          }
          return assignedIds.length > 0 ? { ...item, assignedUnitIds: assignedIds } : item;
        });

        const nextPromotions = order.promoCodeUsed
          ? prev.promotions.map((p) =>
              p.code.toUpperCase() === order.promoCodeUsed?.toUpperCase()
                ? { ...p, usedCount: (p.usedCount || 0) + 1 }
                : p
            )
          : prev.promotions;

        const stampedPayments: PaymentRecord[] = order.paymentHistory.map((p) => ({
          ...p,
          shiftId: p.shiftId ?? shiftId,
          staffName: p.staffName ?? staffName,
          category: p.category ?? 'rental',
        }));

        const newTxs: CashTransaction[] = [];
        for (const p of stampedPayments) {
          if (p.amount <= 0) continue;
          newTxs.push({
            id: `tx-in-${p.id}`,
            shiftId: p.shiftId ?? shiftId,
            staffName: p.staffName ?? staffName,
            orderId: order.id,
            orderNumber: finalOrderNumber,
            customerName: order.customerName,
            type: 'rental_in',
            direction: 'in',
            amount: p.amount,
            method: p.method,
            bankAccountId: p.bankAccountId,
            bankLabel: p.bankLabel,
            note: p.note || 'Thu tiền khi tạo đơn thuê',
            timestamp: p.timestamp || now,
          });
        }

        if (
          !order.cccdVerifiedNoDeposit &&
          order.collateralType === 'cash_deposit' &&
          order.securityDeposit > 0
        ) {
          newTxs.push({
            id: `tx-dep-in-${order.id}-${Date.now()}`,
            shiftId,
            staffName,
            orderId: order.id,
            orderNumber: finalOrderNumber,
            customerName: order.customerName,
            type: 'deposit_in',
            direction: 'in',
            amount: order.securityDeposit,
            method: order.depositMethod || 'cash',
            bankAccountId: order.depositBankId,
            bankLabel: order.depositBankLabel,
            note: 'Nhận tiền cọc (giữ hộ)',
            timestamp: order.createdAt || now,
          });
        }

        const createdEvent: OrderEvent = {
          id: `evt-created-${order.id}-${Date.now()}`,
          at: order.createdAt || now,
          type: 'created',
          staffName,
          shiftId,
          note:
            order.paidAmount > 0
              ? `Tạo đơn ${finalOrderNumber} · Đã thu ${formatVnd(order.paidAmount)}${
                  order.securityDeposit > 0
                    ? ` · Tiền cọc ${formatVnd(order.securityDeposit)}`
                    : ''
                }`
              : `Tạo đơn ${finalOrderNumber}${
                  order.securityDeposit > 0
                    ? ` · Tiền cọc ${formatVnd(order.securityDeposit)}`
                    : ''
                }`,
          data: {
            status: order.status,
            totalAmount: order.totalAmount,
            paidAmount: order.paidAmount,
            securityDeposit: order.securityDeposit,
          },
        };

        const frozenOrder: RentalOrder = {
          ...order,
          orderNumber: finalOrderNumber,
          handedOverAt: order.status === 'renting' ? order.handedOverAt ?? now : order.handedOverAt,
          rescheduleFee: order.rescheduleFee ?? 0,
          baseTotalAmount:
            typeof order.baseTotalAmount === 'number'
              ? order.baseTotalAmount
              : order.totalAmount,
          items: nextItems,
          paymentHistory: stampedPayments,
          events: [...(order.events ?? []), createdEvent],
        };

        return {
          ...prev,
          orders: [frozenOrder, ...prev.orders],
          orderCounter: nextOrderCounter,
          units: nextUnits,
          promotions: nextPromotions,
          cashTransactions: [...newTxs, ...(prev.cashTransactions ?? [])],
        };
      });
    },
    [persistStore]
  );

  const updateOrder = useCallback(
    (orderId: string, updater: (order: RentalOrder) => RentalOrder) => {
      persistStore((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === orderId ? updater(o) : o)),
      }));
    },
    [persistStore]
  );

  const settleOrderPayment = useCallback(
    (
      orderId: string,
      payload: {
        amount: number;
        method: PaymentMethod;
        bankAccountId?: string;
        bankLabel?: string;
        shiftId?: string;
        note?: string;
      }
    ) => {
      persistStore((prev) => {
        const check = validateSettleOrderPayment(prev, orderId, payload);
        if (!check.ok) {
          return prev;
        }
        const now = new Date().toISOString();
        const staffName = getShiftStaffName(prev.shifts, payload.shiftId);
        const newTxs: CashTransaction[] = [];

        const nextOrders = prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const payAmt = Math.min(o.remainingAmount, Math.max(0, Math.round(payload.amount)));
          if (payAmt <= 0) return o;

          const { rentalAmount, feeAmount } = classifySettlePaymentParts(o, payAmt);
          const randSuffix = Math.random().toString(36).slice(2, 6);
          const baseStamp = Date.now();
          const appendedPayments: PaymentRecord[] = [];
          const defaultNote = payload.note?.trim() || 'Thanh toán bổ sung tại quầy';

          if (rentalAmount > 0) {
            const paymentId = `pay-${baseStamp}-${randSuffix}`;
            appendedPayments.push({
              id: paymentId,
              shiftId: payload.shiftId,
              staffName,
              category: 'rental',
              amount: rentalAmount,
              method: payload.method,
              bankAccountId: payload.bankAccountId,
              bankLabel: payload.bankLabel,
              note: defaultNote,
              timestamp: now,
            });

            newTxs.push({
              id: `tx-in-${paymentId}`,
              shiftId: payload.shiftId,
              staffName,
              orderId: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customerName,
              type: 'rental_in',
              direction: 'in',
              amount: rentalAmount,
              method: payload.method,
              bankAccountId: payload.bankAccountId,
              bankLabel: payload.bankLabel,
              note: defaultNote,
              timestamp: now,
            });
          }

          if (feeAmount > 0) {
            const feePaymentId = `pay-fee-${baseStamp}-${randSuffix}`;
            const feeNote =
              payload.note?.trim() || 'Thu phí trễ / hư hỏng bổ sung';
            appendedPayments.push({
              id: feePaymentId,
              shiftId: payload.shiftId,
              staffName,
              category: 'fee',
              amount: feeAmount,
              method: payload.method,
              bankAccountId: payload.bankAccountId,
              bankLabel: payload.bankLabel,
              note: feeNote,
              timestamp: now,
            });

            newTxs.push({
              id: `tx-in-${feePaymentId}`,
              shiftId: payload.shiftId,
              staffName,
              orderId: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customerName,
              type: 'fee_in',
              direction: 'in',
              amount: feeAmount,
              method: payload.method,
              bankAccountId: payload.bankAccountId,
              bankLabel: payload.bankLabel,
              note: feeNote,
              timestamp: now,
            });
          }

          const paymentEvent: OrderEvent = {
            id: `evt-pay-${baseStamp}-${randSuffix}`,
            at: now,
            type: 'payment',
            staffName,
            shiftId: payload.shiftId,
            note: `${defaultNote} (${formatVnd(payAmt)} · ${getPaymentMethodLabel(payload.method)})`,
            data: {
              amount: payAmt,
              method: payload.method,
              rentalAmount,
              feeAmount,
            },
          };

          const nextPaid = o.paidAmount + payAmt;
          const nextRemaining = Math.max(0, o.totalAmount - nextPaid);
          return {
            ...o,
            paidAmount: nextPaid,
            remainingAmount: nextRemaining,
            paymentHistory: [...o.paymentHistory, ...appendedPayments],
            events: [...(o.events ?? []), paymentEvent],
          };
        });

        return {
          ...prev,
          orders: nextOrders,
          cashTransactions: [...newTxs, ...(prev.cashTransactions ?? [])],
        };
      });
    },
    [persistStore]
  );

  // Handover order (deposited -> renting): transition physical units to 'rented'
  const handoverOrder = useCallback(
    (orderId: string) => {
      persistStore((prev) => {
        const check = validateHandoverOrder(prev, orderId);
        if (!check.ok) {
          return prev;
        }
        const now = new Date().toISOString();
        const openShift = prev.shifts.find((s) => s.status === 'open');
        const staffName = openShift?.staffName?.trim() || undefined;
        const shiftId = openShift?.id;
        const nextUnits = [...prev.units];
        const nextOrders = prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const allAssignedIds: string[] = [];
          const allAssignedCodes: string[] = [];
          const nextItems = o.items.map((item) => {
            const assignedIds: string[] = [...(item.assignedUnitIds ?? [])];
            let needed = item.quantity - assignedIds.length;
            for (let i = 0; i < nextUnits.length && needed > 0; i++) {
              const u = nextUnits[i];
              if (
                u.productId === item.productId &&
                u.size === item.size &&
                u.status === 'available'
              ) {
                nextUnits[i] = {
                  ...u,
                  status: 'rented',
                  currentOrderId: o.id,
                  updatedAt: now,
                };
                assignedIds.push(u.id);
                needed--;
              }
            }
            for (const uid of assignedIds) {
              allAssignedIds.push(uid);
              const matchedUnit = nextUnits.find((u) => u.id === uid);
              if (matchedUnit?.unitCode) {
                allAssignedCodes.push(matchedUnit.unitCode);
              }
            }
            return { ...item, assignedUnitIds: assignedIds };
          });

          const handoverEvent: OrderEvent = {
            id: `evt-handover-${o.id}-${Date.now()}`,
            at: now,
            type: 'handed_over',
            staffName,
            shiftId,
            note:
              allAssignedCodes.length > 0
                ? `Giao đồ cho khách · Mã áo: ${allAssignedCodes.join(', ')}`
                : 'Giao đồ cho khách',
            data: {
              unitIds: allAssignedIds,
              unitCodes: allAssignedCodes,
            },
          };

          return {
            ...o,
            status: 'renting' as const,
            handedOverAt: now,
            items: nextItems,
            events: [...(o.events ?? []), handoverEvent],
          };
        });

        return { ...prev, orders: nextOrders, units: nextUnits };
      });
    },
    [persistStore]
  );

  // Reschedule deposited order dates/delivery before handover without touching collected cash or ledger
  const rescheduleOrder = useCallback(
    (orderId: string, payload: RescheduleOrderRulePayload) => {
      persistStore((prev) => {
        const check = validateRescheduleOrder(prev, orderId, payload);
        if (!check.ok) {
          return prev;
        }
        const now = new Date().toISOString();
        const targetShift = payload.shiftId
          ? prev.shifts.find((s) => s.id === payload.shiftId)
          : prev.shifts.find((s) => s.status === 'open');
        const staffName = targetShift?.staffName?.trim() || undefined;
        const resolvedShiftId = targetShift?.id;

        const nextOrders = prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const newRentalDays = calcRentalDays(payload.pickupDate, payload.returnDate);
          const newSubtotal = o.items.reduce(
            (sum, item) => sum + getLineItemNetTotal(item, newRentalDays),
            0
          );
          const newDiscountTotal = Math.min(
            Math.max(0, o.discountTotal || 0),
            newSubtotal
          );
          const feeAdded = Math.max(0, Math.round(payload.rescheduleFee || 0));
          const totalRescheduleFee = Math.max(0, o.rescheduleFee || 0) + feeAdded;
          const giaMoi = Math.max(
            0,
            newSubtotal - newDiscountTotal + (o.shippingFee || 0) + totalRescheduleFee
          );
          const nextBaseTotal = Math.max(giaMoi, o.paidAmount);
          const nextTotalAmount = nextBaseTotal;
          const nextRemainingAmount = Math.max(0, nextTotalAmount - o.paidAmount);

          const nextDeliveryDate = o.isDeliveryLater
            ? payload.deliveryDate || payload.pickupDate
            : o.deliveryDate;
          const nextDeliveryTime = o.isDeliveryLater
            ? payload.deliveryTime ?? o.deliveryTime
            : o.deliveryTime;

          const reasonText = payload.reason.trim() || 'Khách đổi lịch';
          const noteParts = [
            `Ngày cũ ${formatDateVn(o.pickupDate)} → ${formatDateVn(
              o.returnDate
            )} · Ngày mới ${formatDateVn(payload.pickupDate)} → ${formatDateVn(
              payload.returnDate
            )}`,
            `Phí dời: ${formatVnd(feeAdded)}`,
            `Lý do: ${reasonText}`,
          ];
          if (giaMoi < o.paidAmount) {
            noteParts.push(
              `Giá mới thấp hơn tiền đã thu ${formatVnd(o.paidAmount - giaMoi)}, chưa hoàn`
            );
          }

          const rescheduleEvent: OrderEvent = {
            id: `evt-rescheduled-${o.id}-${Date.now()}`,
            at: now,
            type: 'rescheduled',
            staffName,
            shiftId: resolvedShiftId,
            note: noteParts.join(' · '),
            data: {
              oldPickupDate: o.pickupDate,
              oldReturnDate: o.returnDate,
              newPickupDate: payload.pickupDate,
              newReturnDate: payload.returnDate,
              oldDeliveryDate: o.deliveryDate,
              oldDeliveryTime: o.deliveryTime,
              newDeliveryDate: nextDeliveryDate,
              newDeliveryTime: nextDeliveryTime,
              feeAdded,
              totalRescheduleFee,
              reason: reasonText,
              giaMoi,
              totalAmount: nextTotalAmount,
            },
          };

          return {
            ...o,
            pickupDate: payload.pickupDate,
            returnDate: payload.returnDate,
            rentalDays: newRentalDays,
            deliveryDate: nextDeliveryDate,
            deliveryTime: nextDeliveryTime,
            subtotal: newSubtotal,
            discountTotal: newDiscountTotal,
            rescheduleFee: totalRescheduleFee,
            baseTotalAmount: nextBaseTotal,
            totalAmount: nextTotalAmount,
            remainingAmount: nextRemainingAmount,
            events: [...(o.events ?? []), rescheduleEvent],
          };
        });

        return { ...prev, orders: nextOrders };
      });
    },
    [persistStore]
  );

  // Return order check-in: split returned quantity, freeze original baseTotalAmount, settle or defer debt, offset or refund deposit
  const completeOrderReturn = useCallback(
    (
      orderId: string,
      payload: {
        shiftId?: string;
        lateFee: number;
        damageFee: number;
        returnNote: string;
        itemReturnSplits: Record<
          string,
          { toLaundry: number; toAvailable: number; toMaintenance: number }
        >;
        depositSettlementMode: 'offset_deposit' | 'separate_refund';
        collectedAmount: number;
        collectionMethod: PaymentMethod;
        collectionBankId?: string;
        collectionBankLabel?: string;
        refundDepositAmount: number;
        refundDepositMethod: PaymentMethod;
        refundDepositBankLabel?: string;
      }
    ) => {
      persistStore((prev) => {
        const check = validateCompleteOrderReturn(prev, orderId, payload);
        if (!check.ok) {
          return prev;
        }
        const now = new Date().toISOString();
        const staffName = getShiftStaffName(prev.shifts, payload.shiftId);
        const nextUnits = [...prev.units];
        const newTxs: CashTransaction[] = [];

        const nextOrders = prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const baseTotal = getOrderBaseTotal(o);
          const lateFee = Math.max(0, Math.round(payload.lateFee));
          const damageFee = Math.max(0, Math.round(payload.damageFee));
          const extraFees = lateFee + damageFee;
          const finalTotal = baseTotal + extraFees;

          const baseDebtBefore = Math.max(0, baseTotal - o.paidAmount);
          const totalDueBefore = Math.max(0, finalTotal - o.paidAmount);
          const heldDeposit = getOrderHeldSecurityDeposit(o);

          const offsetAmount =
            payload.depositSettlementMode === 'offset_deposit' && heldDeposit > 0
              ? Math.min(heldDeposit, totalDueBefore)
              : 0;

          const remainingAfterOffset = Math.max(0, totalDueBefore - offsetAmount);
          const actualCollected = Math.min(
            remainingAfterOffset,
            Math.max(0, Math.round(payload.collectedAmount))
          );

          const baseDebtAfterOffset = Math.max(0, baseDebtBefore - offsetAmount);
          const collectedForRental = Math.min(baseDebtAfterOffset, actualCollected);
          const collectedForFee = Math.max(0, actualCollected - collectedForRental);

          const maxRefundableDeposit = Math.max(0, heldDeposit - offsetAmount);
          const actualRefundDeposit = Math.min(
            maxRefundableDeposit,
            Math.max(0, Math.round(payload.refundDepositAmount))
          );

          const nextPaidAmount = Math.min(
            finalTotal,
            o.paidAmount + offsetAmount + actualCollected
          );
          const nextRemainingAmount = Math.max(0, finalTotal - nextPaidAmount);

          for (const item of o.items) {
            const split = payload.itemReturnSplits[item.lineId] ?? {
              toLaundry: item.quantity,
              toAvailable: 0,
              toMaintenance: 0,
            };

            const targets: GarmentUnitStatus[] = [
              ...Array<GarmentUnitStatus>(Math.max(0, split.toLaundry)).fill('laundry'),
              ...Array<GarmentUnitStatus>(Math.max(0, split.toAvailable)).fill('available'),
              ...Array<GarmentUnitStatus>(Math.max(0, split.toMaintenance)).fill('maintenance'),
            ];

            while (targets.length < item.quantity) targets.push('laundry');

            const assignedIds = item.assignedUnitIds ?? [];
            let targetIdx = 0;

            for (let i = 0; i < nextUnits.length && targetIdx < item.quantity; i++) {
              const u = nextUnits[i];
              if (
                (assignedIds.includes(u.id) || u.currentOrderId === o.id) &&
                u.productId === item.productId &&
                u.size === item.size
              ) {
                const targetStatus = targets[targetIdx++];
                nextUnits[i] = {
                  ...u,
                  status: targetStatus,
                  currentOrderId: undefined,
                  laundryNote:
                    targetStatus === 'laundry'
                      ? `Giặt sau đơn ${o.orderNumber}`
                      : targetStatus === 'maintenance'
                      ? `Cần sửa từ đơn ${o.orderNumber}`
                      : undefined,
                  updatedAt: now,
                };
              }
            }

            for (let i = 0; i < nextUnits.length && targetIdx < item.quantity; i++) {
              const u = nextUnits[i];
              if (
                u.productId === item.productId &&
                u.size === item.size &&
                u.status === 'rented'
              ) {
                const targetStatus = targets[targetIdx++];
                nextUnits[i] = {
                  ...u,
                  status: targetStatus,
                  currentOrderId: undefined,
                  laundryNote:
                    targetStatus === 'laundry'
                      ? `Giặt sau đơn ${o.orderNumber}`
                      : targetStatus === 'maintenance'
                      ? `Cần sửa từ đơn ${o.orderNumber}`
                      : undefined,
                  updatedAt: now,
                };
              }
            }
          }

          const appendedPayments: PaymentRecord[] = [];
          const randSuffix = Math.random().toString(36).slice(2, 6);

          if (offsetAmount > 0) {
            const pId = `pay-offset-${Date.now()}-${randSuffix}`;
            const offsetNote = 'Trừ từ tiền cọc khi trả đồ';
            appendedPayments.push({
              id: pId,
              shiftId: payload.shiftId,
              staffName,
              category: 'deposit_offset',
              amount: offsetAmount,
              method: o.depositMethod || 'cash',
              note: offsetNote,
              timestamp: now,
            });
            newTxs.push({
              id: `tx-${pId}`,
              shiftId: payload.shiftId,
              staffName,
              orderId: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customerName,
              type: 'deposit_offset',
              direction: 'internal',
              amount: offsetAmount,
              method: o.depositMethod || 'cash',
              note: offsetNote,
              timestamp: now,
            });
          }

          if (collectedForRental > 0) {
            const pId = `pay-ret-rent-${Date.now()}-${randSuffix}`;
            const rentNote = 'Thu tiền thuê còn thiếu khi trả đồ';
            appendedPayments.push({
              id: pId,
              shiftId: payload.shiftId,
              staffName,
              category: 'rental',
              amount: collectedForRental,
              method: payload.collectionMethod,
              bankAccountId: payload.collectionBankId,
              bankLabel: payload.collectionBankLabel,
              note: rentNote,
              timestamp: now,
            });
            newTxs.push({
              id: `tx-${pId}`,
              shiftId: payload.shiftId,
              staffName,
              orderId: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customerName,
              type: 'rental_in',
              direction: 'in',
              amount: collectedForRental,
              method: payload.collectionMethod,
              bankAccountId: payload.collectionBankId,
              bankLabel: payload.collectionBankLabel,
              note: rentNote,
              timestamp: now,
            });
          }

          if (collectedForFee > 0) {
            const pId = `pay-ret-fee-${Date.now()}-${randSuffix}`;
            const feeNote = 'Thu phí trễ / hư hỏng khi trả đồ';
            appendedPayments.push({
              id: pId,
              shiftId: payload.shiftId,
              staffName,
              category: 'fee',
              amount: collectedForFee,
              method: payload.collectionMethod,
              bankAccountId: payload.collectionBankId,
              bankLabel: payload.collectionBankLabel,
              note: feeNote,
              timestamp: now,
            });
            newTxs.push({
              id: `tx-${pId}`,
              shiftId: payload.shiftId,
              staffName,
              orderId: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customerName,
              type: 'fee_in',
              direction: 'in',
              amount: collectedForFee,
              method: payload.collectionMethod,
              bankAccountId: payload.collectionBankId,
              bankLabel: payload.collectionBankLabel,
              note: feeNote,
              timestamp: now,
            });
          }

          if (actualRefundDeposit > 0) {
            newTxs.push({
              id: `tx-dep-out-${Date.now()}-${randSuffix}`,
              shiftId: payload.shiftId,
              staffName,
              orderId: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customerName,
              type: 'deposit_refund',
              direction: 'out',
              amount: actualRefundDeposit,
              method: payload.refundDepositMethod,
              bankLabel: payload.refundDepositBankLabel,
              note:
                offsetAmount > 0
                  ? 'Trả lại tiền cọc còn dư sau khi trừ'
                  : 'Trả lại tiền cọc khi khách trả đồ',
              timestamp: now,
            });
          }

          const hasSettledDeposit =
            heldDeposit > 0 && offsetAmount + actualRefundDeposit >= heldDeposit;

          const retNoteParts: string[] = [];
          if (lateFee > 0) retNoteParts.push(`Phí trễ: ${formatVnd(lateFee)}`);
          if (damageFee > 0) retNoteParts.push(`Phí hư hỏng: ${formatVnd(damageFee)}`);
          if (offsetAmount > 0) retNoteParts.push(`Trừ từ cọc: ${formatVnd(offsetAmount)}`);
          if (actualCollected > 0) retNoteParts.push(`Khách trả thêm: ${formatVnd(actualCollected)}`);
          if (actualRefundDeposit > 0)
            retNoteParts.push(`Trả lại cọc: ${formatVnd(actualRefundDeposit)}`);
          if (payload.returnNote.trim()) retNoteParts.push(payload.returnNote.trim());

          const returnEvent: OrderEvent = {
            id: `evt-returned-${o.id}-${Date.now()}-${randSuffix}`,
            at: now,
            type: 'returned',
            staffName,
            shiftId: payload.shiftId,
            note:
              retNoteParts.length > 0
                ? retNoteParts.join(' · ')
                : 'Đã nhận lại đầy đủ trang phục',
            data: {
              lateFee,
              damageFee,
              offsetAmount,
              collectedAmount: actualCollected,
              refundDepositAmount: actualRefundDeposit,
            },
          };

          return {
            ...o,
            status: 'returned' as const,
            actualReturnedAt: now,
            baseTotalAmount: baseTotal,
            lateFee,
            damageFee,
            feeAssessedAt: extraFees > 0 ? now : o.feeAssessedAt,
            totalAmount: finalTotal,
            paidAmount: nextPaidAmount,
            remainingAmount: nextRemainingAmount,
            depositRefunded: hasSettledDeposit ? true : o.depositRefunded,
            depositRefundedAmount:
              (o.depositRefundedAmount || 0) + actualRefundDeposit,
            depositRefundMethod:
              actualRefundDeposit > 0 ? payload.refundDepositMethod : o.depositRefundMethod,
            depositRefundBankLabel:
              actualRefundDeposit > 0
                ? payload.refundDepositBankLabel
                : o.depositRefundBankLabel,
            depositOffsetAmount:
              offsetAmount > 0
                ? (o.depositOffsetAmount || 0) + offsetAmount
                : o.depositOffsetAmount,
            depositSettlementMode:
              heldDeposit > 0 ? payload.depositSettlementMode : o.depositSettlementMode,
            orderNote: payload.returnNote.trim()
              ? `${o.orderNote ? `${o.orderNote} · ` : ''}Trả đồ: ${payload.returnNote.trim()}`
              : o.orderNote,
            paymentHistory: [...o.paymentHistory, ...appendedPayments],
            events: [...(o.events ?? []), returnEvent],
          };
        });

        return {
          ...prev,
          orders: nextOrders,
          units: nextUnits,
          cashTransactions: [...newTxs, ...(prev.cashTransactions ?? [])],
        };
      });
    },
    [persistStore]
  );

  // Cancel order (deposited or same-day renting) while preserving old shift inflows and logging refunds/forfeited deposit on cancel date
  const cancelOrder = useCallback(
    (
      orderId: string,
      payload: {
        shiftId: string;
        refundTotal: number;
        refundMethod: PaymentMethod;
        refundBankLabel?: string;
        cancelReason: string;
        releaseTo?: 'available' | 'laundry';
      }
    ) => {
      persistStore((prev) => {
        const check = validateCancelOrder(prev, orderId, {
          shiftId: payload.shiftId,
          refundTotal: payload.refundTotal,
          cancelReason: payload.cancelReason,
          releaseTo: payload.releaseTo,
        });
        if (!check.ok) {
          return prev;
        }
        const targetOrder = prev.orders.find((o) => o.id === orderId);
        if (!targetOrder) {
          return prev;
        }

        const now = new Date().toISOString();
        const staffName = getShiftStaffName(prev.shifts, payload.shiftId);
        const wasRenting = targetOrder.status === 'renting';
        const targetUnitStatus: GarmentUnitStatus =
          wasRenting && payload.releaseTo === 'laundry' ? 'laundry' : 'available';
        const assignedUnitIds = new Set(
          targetOrder.items.flatMap((it) => it.assignedUnitIds ?? [])
        );

        const nextUnits = prev.units.map((u) =>
          u.currentOrderId === orderId || assignedUnitIds.has(u.id)
            ? {
                ...u,
                status: targetUnitStatus,
                currentOrderId: undefined,
                laundryNote:
                  targetUnitStatus === 'laundry'
                    ? `Giặt sau hủy đơn ${targetOrder.orderNumber}`
                    : undefined,
                updatedAt: now,
              }
            : u
        );

        const newTxs: CashTransaction[] = [];
        const nextOrders = prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const paid = Math.max(0, Math.round(o.paidAmount || 0));
          const held = Math.max(0, Math.round(getOrderHeldSecurityDeposit(o)));
          const maxRefund = paid + held;
          const refundTotal = Math.min(
            maxRefund,
            Math.max(0, Math.round(payload.refundTotal))
          );
          const K = Math.max(0, maxRefund - refundTotal);
          const retainedRental = Math.min(K, paid);
          const retainedDeposit = Math.max(0, K - retainedRental);
          const refundRental = Math.max(0, paid - retainedRental);
          const refundDeposit = Math.max(0, held - retainedDeposit);
          const reasonTrimmed = payload.cancelReason.trim();
          const randSuffix = Math.random().toString(36).slice(2, 6);

          if (refundRental > 0) {
            newTxs.push({
              id: `tx-cancel-rent-${Date.now()}-${randSuffix}`,
              shiftId: payload.shiftId,
              staffName,
              orderId: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customerName,
              type: 'cancel_refund',
              direction: 'out',
              amount: refundRental,
              method: payload.refundMethod,
              bankLabel: payload.refundBankLabel,
              note: reasonTrimmed
                ? `Trả lại tiền thuê khi hủy đơn (${reasonTrimmed})`
                : 'Trả lại tiền thuê khi hủy đơn',
              timestamp: now,
            });
          }

          if (refundDeposit > 0) {
            newTxs.push({
              id: `tx-cancel-dep-${Date.now()}-${randSuffix}`,
              shiftId: payload.shiftId,
              staffName,
              orderId: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customerName,
              type: 'deposit_refund',
              direction: 'out',
              amount: refundDeposit,
              method: payload.refundMethod,
              bankLabel: payload.refundBankLabel,
              note: reasonTrimmed
                ? `Trả lại tiền cọc khi hủy đơn (${reasonTrimmed})`
                : 'Trả lại tiền cọc khi hủy đơn',
              timestamp: now,
            });
          }

          if (retainedDeposit > 0) {
            newTxs.push({
              id: `tx-dep-forfeit-${Date.now()}-${randSuffix}`,
              shiftId: payload.shiftId,
              staffName,
              orderId: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customerName,
              type: 'deposit_forfeit',
              direction: 'internal',
              amount: retainedDeposit,
              method: o.depositMethod || 'cash',
              note: reasonTrimmed
                ? `Tiệm giữ lại tiền cọc (phí hủy: ${reasonTrimmed})`
                : 'Tiệm giữ lại tiền cọc (phí hủy)',
              timestamp: now,
            });
          }

          const cancelNoteParts: string[] = [];
          if (refundTotal > 0)
            cancelNoteParts.push(`Trả lại khách: ${formatVnd(refundTotal)}`);
          if (refundRental > 0)
            cancelNoteParts.push(`Từ tiền thuê: ${formatVnd(refundRental)}`);
          if (refundDeposit > 0)
            cancelNoteParts.push(`Từ tiền cọc: ${formatVnd(refundDeposit)}`);
          if (K > 0)
            cancelNoteParts.push(`Tiệm giữ lại: ${formatVnd(K)}`);
          if (wasRenting) {
            cancelNoteParts.push(
              `Áo về: ${targetUnitStatus === 'laundry' ? 'Đang giặt' : 'Sẵn sàng'}`
            );
          }
          if (reasonTrimmed)
            cancelNoteParts.push(`Lý do: ${reasonTrimmed}`);

          const cancelEvent: OrderEvent = {
            id: `evt-cancelled-${o.id}-${Date.now()}-${randSuffix}`,
            at: now,
            type: 'cancelled',
            staffName,
            shiftId: payload.shiftId,
            note: cancelNoteParts.length > 0 ? cancelNoteParts.join(' · ') : 'Hủy đơn hàng',
            data: {
              refundTotal,
              refundRental,
              refundDeposit,
              retainedRental,
              retainedDeposit,
              cancelReason: reasonTrimmed || undefined,
              releaseTo: wasRenting ? targetUnitStatus : undefined,
            },
          };

          return {
            ...o,
            status: 'cancelled' as const,
            cancelledAt: now,
            remainingAmount: 0,
            cancelRefundAmount: refundRental,
            cancelRefundMethod:
              refundTotal > 0 ? payload.refundMethod : undefined,
            cancelRetainedAmount: retainedRental,
            depositForfeitedAmount: retainedDeposit,
            cancelReason: reasonTrimmed || undefined,
            depositRefunded: held > 0 ? true : o.depositRefunded,
            depositRefundedAmount: (o.depositRefundedAmount || 0) + refundDeposit,
            depositRefundMethod:
              refundDeposit > 0 ? payload.refundMethod : o.depositRefundMethod,
            depositRefundBankLabel:
              refundDeposit > 0 ? payload.refundBankLabel : o.depositRefundBankLabel,
            events: [...(o.events ?? []), cancelEvent],
          };
        });

        return {
          ...prev,
          orders: nextOrders,
          units: nextUnits,
          cashTransactions: [...newTxs, ...(prev.cashTransactions ?? [])],
        };
      });
    },
    [persistStore]
  );

  // Refund part of collected rental revenue without altering paidAmount, totalAmount, remainingAmount, or deposit
  const refundOrder = useCallback(
    (orderId: string, payload: RefundOrderRulePayload) => {
      persistStore((prev) => {
        const check = validateRefundOrder(prev, orderId, payload);
        if (!check.ok) {
          return prev;
        }
        const now = new Date().toISOString();
        const staffName = getShiftStaffName(prev.shifts, payload.shiftId);
        const refundAmt = Math.round(payload.amount);
        const reasonTrimmed = payload.reason.trim();
        const randSuffix = Math.random().toString(36).slice(2, 6);
        const newTxs: CashTransaction[] = [];

        const nextOrders = prev.orders.map((o) => {
          if (o.id !== orderId) return o;

          newTxs.push({
            id: `tx-refund-${Date.now()}-${randSuffix}`,
            shiftId: payload.shiftId,
            staffName,
            orderId: o.id,
            orderNumber: o.orderNumber,
            customerName: o.customerName,
            type: 'order_refund',
            direction: 'out',
            amount: refundAmt,
            method: payload.method,
            bankLabel: payload.bankLabel,
            note: `Hoàn tiền (${reasonTrimmed})`,
            timestamp: now,
          });

          const refundEvent: OrderEvent = {
            id: `evt-refund-${o.id}-${Date.now()}-${randSuffix}`,
            at: now,
            type: 'refunded',
            staffName,
            shiftId: payload.shiftId,
            note: `Hoàn tiền ${formatVnd(refundAmt)} · ${getPaymentMethodLabel(
              payload.method
            )} · Lý do: ${reasonTrimmed}`,
            data: {
              amount: refundAmt,
              method: payload.method,
              bankLabel: payload.bankLabel,
              reason: reasonTrimmed,
            },
          };

          return {
            ...o,
            refundedAmount: (o.refundedAmount || 0) + refundAmt,
            events: [...(o.events ?? []), refundEvent],
          };
        });

        return {
          ...prev,
          orders: nextOrders,
          cashTransactions: [...newTxs, ...(prev.cashTransactions ?? [])],
        };
      });
    },
    [persistStore]
  );

  // Change size within the same garment model without altering order price/money
  const changeOrderSize = useCallback(
    (orderId: string, payload: ChangeOrderSizeRulePayload) => {
      persistStore((prev) => {
        const check = validateChangeOrderSize(prev, orderId, payload);
        if (!check.ok) {
          return prev;
        }
        const targetOrder = prev.orders.find((o) => o.id === orderId);
        if (!targetOrder) return prev;
        const targetItem = targetOrder.items.find((i) => i.lineId === payload.lineId);
        if (!targetItem) return prev;

        const now = new Date().toISOString();
        const staffName = getShiftStaffName(prev.shifts, payload.shiftId);
        const oldSize = targetItem.size;
        const newSize = payload.newSize.trim();
        const reasonTrimmed = payload.reason.trim();
        const randSuffix = Math.random().toString(36).slice(2, 6);

        let nextUnits = prev.units;
        let nextItems = targetOrder.items;
        let eventNote = `${targetItem.name}: Size ${oldSize} → ${newSize} · Lý do: ${reasonTrimmed}`;
        let eventData: Record<string, unknown> = {
          lineId: targetItem.lineId,
          productId: targetItem.productId,
          productName: targetItem.name,
          oldSize,
          newSize,
          reason: reasonTrimmed,
        };

        if (targetOrder.status === 'deposited') {
          nextItems = targetOrder.items.map((it) =>
            it.lineId === targetItem.lineId ? { ...it, size: newSize } : it
          );
        } else if (targetOrder.status === 'renting') {
          const releaseStatus: GarmentUnitStatus =
            payload.releaseTo === 'available' ? 'available' : 'laundry';
          const unitsCopy = [...prev.units];
          const oldUnitIds: string[] = [];
          const oldUnitCodes: string[] = [];
          const assignedOldIds = new Set(targetItem.assignedUnitIds ?? []);
          let toRelease = targetItem.quantity;

          for (let i = 0; i < unitsCopy.length && toRelease > 0; i++) {
            const u = unitsCopy[i];
            if (assignedOldIds.has(u.id)) {
              unitsCopy[i] = {
                ...u,
                status: releaseStatus,
                currentOrderId: undefined,
                laundryNote:
                  releaseStatus === 'laundry'
                    ? `Giặt sau đổi size đơn ${targetOrder.orderNumber}`
                    : undefined,
                updatedAt: now,
              };
              oldUnitIds.push(u.id);
              if (u.unitCode) oldUnitCodes.push(u.unitCode);
              toRelease--;
            }
          }

          for (let i = 0; i < unitsCopy.length && toRelease > 0; i++) {
            const u = unitsCopy[i];
            if (
              !oldUnitIds.includes(u.id) &&
              u.currentOrderId === targetOrder.id &&
              u.productId === targetItem.productId &&
              u.size === oldSize &&
              u.status === 'rented'
            ) {
              unitsCopy[i] = {
                ...u,
                status: releaseStatus,
                currentOrderId: undefined,
                laundryNote:
                  releaseStatus === 'laundry'
                    ? `Giặt sau đổi size đơn ${targetOrder.orderNumber}`
                    : undefined,
                updatedAt: now,
              };
              oldUnitIds.push(u.id);
              if (u.unitCode) oldUnitCodes.push(u.unitCode);
              toRelease--;
            }
          }

          const newUnitIds: string[] = [];
          const newUnitCodes: string[] = [];
          let toAssign = targetItem.quantity;

          for (let i = 0; i < unitsCopy.length && toAssign > 0; i++) {
            const u = unitsCopy[i];
            if (
              u.productId === targetItem.productId &&
              u.size === newSize &&
              u.status === 'available'
            ) {
              unitsCopy[i] = {
                ...u,
                status: 'rented',
                currentOrderId: targetOrder.id,
                laundryNote: undefined,
                updatedAt: now,
              };
              newUnitIds.push(u.id);
              if (u.unitCode) newUnitCodes.push(u.unitCode);
              toAssign--;
            }
          }

          nextUnits = unitsCopy;
          nextItems = targetOrder.items.map((it) =>
            it.lineId === targetItem.lineId
              ? { ...it, size: newSize, assignedUnitIds: newUnitIds }
              : it
          );

          const oldCodesLabel = oldUnitCodes.length > 0 ? ` (${oldUnitCodes.join(', ')})` : '';
          const newCodesLabel = newUnitCodes.length > 0 ? ` (${newUnitCodes.join(', ')})` : '';
          const releaseLabel = releaseStatus === 'available' ? 'Sẵn sàng' : 'Đang giặt';
          eventNote = `${targetItem.name}: Size ${oldSize}${oldCodesLabel} → ${newSize}${newCodesLabel} · Áo cũ: ${releaseLabel} · Lý do: ${reasonTrimmed}`;
          eventData = {
            ...eventData,
            oldUnitIds,
            oldUnitCodes,
            newUnitIds,
            newUnitCodes,
            releaseTo: releaseStatus,
          };
        }

        const sizeChangedEvent: OrderEvent = {
          id: `evt-size-${targetOrder.id}-${Date.now()}-${randSuffix}`,
          at: now,
          type: 'size_changed',
          staffName,
          shiftId: payload.shiftId,
          note: eventNote,
          data: eventData,
        };

        const nextOrders = prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                items: nextItems,
                events: [...(o.events ?? []), sizeChangedEvent],
              }
            : o
        );

        return {
          ...prev,
          orders: nextOrders,
          units: nextUnits,
        };
      });
    },
    [persistStore]
  );

  const transitionProductSizeUnits = useCallback(
    (
      productId: string,
      size: string,
      fromStatus: GarmentUnitStatus,
      toStatus: GarmentUnitStatus,
      count: number,
      note?: string
    ) => {
      if (count <= 0 || fromStatus === toStatus) return;
      persistStore((prev) => {
        const now = new Date().toISOString();
        let moved = 0;
        const nextUnits = prev.units.map((u) => {
          if (
            moved < count &&
            u.productId === productId &&
            u.size === size &&
            u.status === fromStatus
          ) {
            moved++;
            return {
              ...u,
              status: toStatus,
              currentOrderId: toStatus === 'rented' ? u.currentOrderId : undefined,
              laundryNote:
                toStatus === 'available' ? undefined : note ?? u.laundryNote,
              updatedAt: now,
            };
          }
          return u;
        });
        return { ...prev, units: nextUnits };
      });
    },
    [persistStore]
  );

  const completeLaundryBatch = useCallback(
    (entries: { productId: string; size: string; count: number }[]) => {
      const remainingToMove = new Map<string, number>();
      for (const entry of entries) {
        if (entry.count <= 0) continue;
        const key = `${entry.productId}::${entry.size}`;
        remainingToMove.set(key, (remainingToMove.get(key) ?? 0) + entry.count);
      }
      if (remainingToMove.size === 0) return;

      persistStore((prev) => {
        const now = new Date().toISOString();
        const nextUnits = prev.units.map((u) => {
          if (u.status !== 'laundry') return u;
          const key = `${u.productId}::${u.size}`;
          const left = remainingToMove.get(key) ?? 0;
          if (left <= 0) return u;
          remainingToMove.set(key, left - 1);
          return {
            ...u,
            status: 'available' as const,
            currentOrderId: undefined,
            laundryNote: undefined,
            updatedAt: now,
          };
        });
        return { ...prev, units: nextUnits };
      });
    },
    [persistStore]
  );

  const updateUnitStatus = useCallback(
    (unitIds: string[], status: GarmentUnitStatus, note?: string) => {
      persistStore((prev) => {
        const now = new Date().toISOString();
        const idSet = new Set(unitIds);
        return {
          ...prev,
          units: prev.units.map((u) =>
            idSet.has(u.id)
              ? {
                  ...u,
                  status,
                  currentOrderId: status === 'rented' ? u.currentOrderId : undefined,
                  laundryNote:
                    status === 'available' ? undefined : note ?? u.laundryNote,
                  updatedAt: now,
                }
              : u
          ),
        };
      });
    },
    [persistStore]
  );

  const addCustomer = useCallback(
    (customer: Customer) => {
      persistStore((prev) => ({
        ...prev,
        customers: [customer, ...prev.customers],
      }));
    },
    [persistStore]
  );

  const updateCustomer = useCallback(
    (customer: Customer) => {
      persistStore((prev) => ({
        ...prev,
        customers: prev.customers.map((c) => (c.id === customer.id ? customer : c)),
      }));
    },
    [persistStore]
  );

  const upsertProduct = useCallback(
    (product: AoDaiProduct) => {
      persistStore((prev) => {
        const exists = prev.products.some((p) => p.id === product.id);
        const nextProducts = exists
          ? prev.products.map((p) => (p.id === product.id ? product : p))
          : [product, ...prev.products];
        const nextUnits = buildUnitsFromProductsAndOrders(
          nextProducts,
          prev.orders,
          prev.units
        );
        return {
          ...prev,
          products: nextProducts,
          units: nextUnits,
        };
      });
    },
    [persistStore]
  );

  const deleteProduct = useCallback(
    (productId: string) => {
      persistStore((prev) => ({
        ...prev,
        products: prev.products.filter((p) => p.id !== productId),
        units: prev.units.filter((u) => u.productId !== productId),
      }));
    },
    [persistStore]
  );

  const addCategory = useCallback(
    (categoryName: string) => {
      const cleaned = categoryName.trim();
      if (!cleaned || cleaned === 'Tất cả') return;
      persistStore((prev) => {
        const current = prev.categories ?? DEFAULT_PRODUCT_CATEGORIES;
        if (current.some((c) => c.toLowerCase() === cleaned.toLowerCase())) {
          return prev;
        }
        return {
          ...prev,
          categories: [...current, cleaned],
        };
      });
    },
    [persistStore]
  );

  const upsertPromotion = useCallback(
    (promo: Promotion) => {
      persistStore((prev) => {
        const exists = prev.promotions.some((p) => p.id === promo.id);
        return {
          ...prev,
          promotions: exists
            ? prev.promotions.map((p) => (p.id === promo.id ? promo : p))
            : [promo, ...prev.promotions],
        };
      });
    },
    [persistStore]
  );

  const deletePromotion = useCallback(
    (promoId: string) => {
      persistStore((prev) => ({
        ...prev,
        promotions: prev.promotions.filter((p) => p.id !== promoId),
      }));
    },
    [persistStore]
  );

  const openShift = useCallback(
    (shift: CashShift) => {
      persistStore((prev) => ({
        ...prev,
        shifts: [shift, ...prev.shifts],
      }));
    },
    [persistStore]
  );

  const closeShift = useCallback(
    (
      shiftId: string,
      payload: {
        actualClosingCash: number;
        expectedClosingCash?: number;
        closeNote: string;
      }
    ) => {
      persistStore((prev) => {
        const check = validateCloseShift(prev, shiftId, payload.actualClosingCash);
        if (!check.ok) {
          return prev;
        }
        const targetShift = prev.shifts.find((s) => s.id === shiftId);
        if (!targetShift) {
          return prev;
        }
        const computedExpectedClosingCash = calculateShiftCashMetrics(
          targetShift,
          prev.orders,
          prev.shifts,
          prev.cashTransactions
        ).expectedClosingCash;
        const actualCash = Math.max(0, Math.round(payload.actualClosingCash));

        return {
          ...prev,
          shifts: prev.shifts.map((s) =>
            s.id === shiftId
              ? {
                  ...s,
                  status: 'closed' as const,
                  closedAt: new Date().toISOString(),
                  actualClosingCash: actualCash,
                  expectedClosingCash: computedExpectedClosingCash,
                  discrepancy: actualCash - computedExpectedClosingCash,
                  closeNote: payload.closeNote,
                }
              : s
          ),
        };
      });
    },
    [persistStore]
  );

  const updateSettings = useCallback(
    (settings: ShopSettings) => {
      persistStore((prev) => ({
        ...prev,
        settings,
      }));
    },
    [persistStore]
  );

  const importFullStore = useCallback(
    (data: PosStoreData) => {
      persistStore(() => data);
    },
    [persistStore]
  );

  const resetToSeed = useCallback(async () => {
    try {
      localStorage.removeItem('emlua_pos_draft_carts_v1');
    } catch {
      // ignore storage cleanup error
    }
    if (isElectronDesktop()) {
      const fresh = createEmptyStoreData();
      persistStore(() => fresh);
      return;
    }
    try {
      const res = await fetch('/api/store/reset', { method: 'POST' });
      if (res.ok) {
        const fresh = normalizeStore((await res.json()) as PosStoreData);
        setStore(fresh);
        try {
          localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(fresh));
        } catch {
          // ignore
        }
        if (directoryHandleRef.current) {
          const perm = await verifyHandlePermission(directoryHandleRef.current, false);
          if (perm === 'granted') {
            await writeDatabaseToDirectoryHandle(directoryHandleRef.current, fresh);
          }
        }
        return;
      }
    } catch {
      // fallback
    }
    const fresh = createEmptyStoreData();
    persistStore(() => fresh);
  }, [persistStore]);

  return {
    store,
    isLoading,
    isSaving,
    saveError,
    storageStatus,
    chooseLocalFolder,
    reconnectLocalFolder,
    disconnectLocalFolder,
    openLocalFolder,
    ensureDailyBackup,
    addOrder,
    updateOrder,
    settleOrderPayment,
    handoverOrder,
    rescheduleOrder,
    completeOrderReturn,
    cancelOrder,
    refundOrder,
    changeOrderSize,
    transitionProductSizeUnits,
    completeLaundryBatch,
    updateUnitStatus,
    addCustomer,
    updateCustomer,
    upsertProduct,
    deleteProduct,
    addCategory,
    upsertPromotion,
    deletePromotion,
    openShift,
    closeShift,
    updateSettings,
    importFullStore,
    resetToSeed,
  };
}
