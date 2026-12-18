import { type ComponentType, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Barcode,
  Check,
  CheckCircle,
  Image,
  MagnifyingGlass,
  Minus,
  PencilSimple,
  Plus,
  SlidersHorizontal,
  Sparkle,
  Trash,
  Warning,
  Wrench,
  X,
} from '@phosphor-icons/react';
import {
  DEFAULT_PRODUCT_CATEGORIES,
  type AoDaiProduct,
  type GarmentUnitStatus,
  type PosStoreData,
  type ProductSizeStock,
} from '../types/pos';
import {
  getProductUnitSummary,
  getSizeStatusBreakdown,
} from '../utils/availability';
import {
  compactSearchToken,
  compressImageToDataUrl,
  formatDateTimeVn,
  formatVnd,
  getTodayIso,
  normalizeSearchText,
} from '../utils/format';

const PRESET_IMAGES = [
  {
    label: 'Áo dài đỏ cưới',
    url: '/src/assets/images/aodai_red_bridal_1795268938167.jpg',
  },
  {
    label: 'Áo dài trắng ngà',
    url: '/src/assets/images/aodai_ivory_pearl_1795268940274.jpg',
  },
  {
    label: 'Áo dài nhung xanh',
    url: '/src/assets/images/aodai_emerald_velvet_1795268941212.jpg',
  },
  {
    label: 'Áo dài cách tân hồng',
    url: '/src/assets/images/aodai_pastel_cach_tan_1795268940626.jpg',
  },
  {
    label: 'Áo dài nam xanh than',
    url: '/src/assets/images/aodai_navy_male_1795268941039.jpg',
  },
  {
    label: 'Phụ kiện khăn đóng',
    url: '/src/assets/images/aodai_accessories_khan_dong_1795268941525.jpg',
  },
];

type InventoryBucketFilter = 'all' | 'has_laundry' | 'has_rented' | 'has_maintenance' | 'full_available';

interface InventoryViewProps {
  store: PosStoreData;
  onUpsertProduct: (product: AoDaiProduct) => void;
  onDeleteProduct: (productId: string) => void;
  onAddCategory: (categoryName: string) => void;
  onUpdateUnitStatus: (unitIds: string[], status: GarmentUnitStatus, note?: string) => void;
  onTransitionSizeUnits: (
    productId: string,
    size: string,
    fromStatus: GarmentUnitStatus,
    toStatus: GarmentUnitStatus,
    count: number,
    note?: string
  ) => void;
  onCompleteLaundryBatch: (
    entries: { productId: string; size: string; count: number }[]
  ) => void;
}

function productMatchesQuery(product: AoDaiProduct, rawQuery: string): boolean {
  const nq = normalizeSearchText(rawQuery);
  if (!nq) return true;
  const cq = compactSearchToken(rawQuery);
  const haystack = normalizeSearchText(
    `${product.name ?? ''} ${product.sku ?? ''} ${product.barcode ?? ''} ${product.category ?? ''} ${product.fabric ?? ''} ${product.notes ?? ''} ${(product.sizes ?? []).map((s) => s.size).join(' ')}`
  );
  if (haystack.includes(nq)) return true;
  if (cq) {
    const compactSku = compactSearchToken(product.sku);
    const compactBarcode = compactSearchToken(product.barcode);
    const compactName = compactSearchToken(product.name);
    if (
      compactSku.includes(cq) ||
      compactBarcode.includes(cq) ||
      compactName.includes(cq)
    ) {
      return true;
    }
  }
  return false;
}

export function InventoryView({
  store,
  onUpsertProduct,
  onDeleteProduct,
  onAddCategory,
  onTransitionSizeUnits,
  onCompleteLaundryBatch,
}: InventoryViewProps) {
  const [subTab, setSubTab] = useState<'laundry' | 'units' | 'catalog'>('laundry');
  const [searchQuery, setSearchQuery] = useState('');
  const [bucketFilter, setBucketFilter] = useState<InventoryBucketFilter>('all');
  const [selectedLaundryCounts, setSelectedLaundryCounts] = useState<Record<string, number>>({});
  const [laundryNotice, setLaundryNotice] = useState<string | null>(null);
  const [editingProduct, setEditingProduct] = useState<AoDaiProduct | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [statusBoardTarget, setStatusBoardTarget] = useState<{
    product: AoDaiProduct;
    size: string;
    total: number;
    availablePhysical: number;
    rented: number;
    laundry: number;
    maintenance: number;
    initialFrom?: GarmentUnitStatus;
    initialTo?: GarmentUnitStatus;
  } | null>(null);

  const today = getTodayIso();

  const availableCategories = useMemo(() => {
    const base =
      store.categories && store.categories.length > 0
        ? store.categories
        : DEFAULT_PRODUCT_CATEGORIES;
    return Array.from(
      new Set([
        ...base,
        ...store.products.map((p) => (p.category || '').trim()).filter(Boolean),
      ])
    );
  }, [store.categories, store.products]);

  const filteredProducts = useMemo(() => {
    if (!searchQuery.trim()) return store.products;
    return store.products.filter((p) => productMatchesQuery(p, searchQuery));
  }, [store.products, searchQuery]);

  const unitCounts = useMemo(() => {
    let available = 0;
    let rented = 0;
    let laundry = 0;
    let maintenance = 0;
    for (const u of store.units) {
      if (u.status === 'available') available++;
      if (u.status === 'rented') rented++;
      if (u.status === 'laundry') laundry++;
      if (u.status === 'maintenance') maintenance++;
    }
    return {
      all: store.units.length,
      available,
      rented,
      laundry,
      maintenance,
    };
  }, [store.units]);

  // Grouped rows per (Product, Size) with exact status counts
  const sizeRows = useMemo(() => {
    const nq = normalizeSearchText(searchQuery);
    const rows: {
      key: string;
      product: AoDaiProduct;
      size: string;
      total: number;
      availablePhysical: number;
      rented: number;
      laundry: number;
      maintenance: number;
      availableForDates: number;
    }[] = [];

    for (const product of store.products) {
      const matchesSearch = !nq || productMatchesQuery(product, searchQuery);

      for (const s of product.sizes) {
        if (!matchesSearch && !normalizeSearchText(s.size).includes(nq)) continue;
        const b = getSizeStatusBreakdown(
          product,
          s.size,
          store.units,
          store.orders,
          today,
          today
        );
        if (b.total === 0) continue;

        if (bucketFilter === 'has_laundry' && b.laundry === 0) continue;
        if (bucketFilter === 'has_rented' && b.rented === 0) continue;
        if (bucketFilter === 'has_maintenance' && b.maintenance === 0) continue;
        if (bucketFilter === 'full_available' && b.availablePhysical < b.total) continue;

        rows.push({
          key: `${product.id}::${s.size}`,
          product,
          size: s.size,
          ...b,
        });
      }
    }

    if (bucketFilter === 'all') {
      rows.sort((a, b) => {
        const aAttention = a.laundry + a.maintenance;
        const bAttention = b.laundry + b.maintenance;
        if (aAttention > 0 && bAttention === 0) return -1;
        if (bAttention > 0 && aAttention === 0) return 1;
        return b.availablePhysical - a.availablePhysical;
      });
    }

    return rows;
  }, [store.products, store.units, store.orders, searchQuery, bucketFilter, today]);

  // Dedicated Laundry Queue rows: strictly items currently in 'laundry' (> 0)
  const laundryRows = useMemo(() => {
    const nq = normalizeSearchText(searchQuery);
    const rows: {
      key: string;
      product: AoDaiProduct;
      size: string;
      laundry: number;
      total: number;
      availablePhysical: number;
      latestNote: string;
      latestUpdatedAt: string;
    }[] = [];

    for (const product of store.products) {
      const matchesSearch = !nq || productMatchesQuery(product, searchQuery);

      for (const s of product.sizes) {
        if (!matchesSearch && !normalizeSearchText(s.size).includes(nq)) continue;
        const b = getSizeStatusBreakdown(
          product,
          s.size,
          store.units,
          store.orders,
          today,
          today
        );
        if (b.laundry <= 0) continue;

        const matchingLaundryUnits = store.units
          .filter(
            (u) =>
              u.productId === product.id &&
              u.size === s.size &&
              u.status === 'laundry'
          )
          .sort((aUnit, bUnit) => bUnit.updatedAt.localeCompare(aUnit.updatedAt));

        const notes = Array.from(
          new Set(
            matchingLaundryUnits
              .map((u) => (u.laundryNote ?? '').trim())
              .filter(Boolean)
          )
        );

        rows.push({
          key: `${product.id}::${s.size}`,
          product,
          size: s.size,
          laundry: b.laundry,
          total: b.total,
          availablePhysical: b.availablePhysical,
          latestNote: notes[0] ?? 'Chờ giặt sau trả đơn',
          latestUpdatedAt: matchingLaundryUnits[0]?.updatedAt ?? '',
        });
      }
    }

    return rows.sort((a, b) => b.latestUpdatedAt.localeCompare(a.latestUpdatedAt));
  }, [store.products, store.units, store.orders, searchQuery, today]);

  const effectiveSelectedRows = useMemo(() => {
    return laundryRows
      .filter((row) => selectedLaundryCounts[row.key] !== undefined)
      .map((row) => ({
        row,
        count: Math.max(
          1,
          Math.min(row.laundry, Math.floor(selectedLaundryCounts[row.key]) || row.laundry)
        ),
      }));
  }, [laundryRows, selectedLaundryCounts]);

  const totalSelectedLaundryPieces = useMemo(
    () => effectiveSelectedRows.reduce((sum, item) => sum + item.count, 0),
    [effectiveSelectedRows]
  );

  const totalVisibleLaundryPieces = useMemo(
    () => laundryRows.reduce((sum, r) => sum + r.laundry, 0),
    [laundryRows]
  );

  const allLaundrySelected =
    laundryRows.length > 0 &&
    laundryRows.every((r) => selectedLaundryCounts[r.key] !== undefined);

  function toggleSelectAllLaundry() {
    setLaundryNotice(null);
    if (allLaundrySelected) {
      setSelectedLaundryCounts((prev) => {
        const next = { ...prev };
        for (const r of laundryRows) {
          delete next[r.key];
        }
        return next;
      });
      return;
    }
    setSelectedLaundryCounts((prev) => {
      const next = { ...prev };
      for (const r of laundryRows) {
        next[r.key] = next[r.key]
          ? Math.max(1, Math.min(r.laundry, next[r.key]))
          : r.laundry;
      }
      return next;
    });
  }

  function toggleLaundryRow(key: string, maxLaundry: number) {
    setLaundryNotice(null);
    setSelectedLaundryCounts((prev) => {
      const next = { ...prev };
      if (next[key] !== undefined) {
        delete next[key];
      } else {
        next[key] = maxLaundry;
      }
      return next;
    });
  }

  function setRowCompleteCount(key: string, maxLaundry: number, rawCount: number) {
    setLaundryNotice(null);
    const clamped = Math.max(1, Math.min(maxLaundry, Math.floor(rawCount) || 1));
    setSelectedLaundryCounts((prev) => ({
      ...prev,
      [key]: clamped,
    }));
  }

  function handleConfirmLaundryBatch() {
    if (effectiveSelectedRows.length === 0) return;
    const entries = effectiveSelectedRows.map(({ row, count }) => ({
      productId: row.product.id,
      size: row.size,
      count,
    }));
    const completedPieces = totalSelectedLaundryPieces;
    const completedLines = entries.length;
    onCompleteLaundryBatch(entries);
    setSelectedLaundryCounts({});
    setLaundryNotice(
      `Đã đánh dấu giặt xong ${completedPieces} chiếc (${completedLines} dòng) và chuyển về Sẵn sàng cho thuê.`
    );
  }

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] placeholder:text-[#919EAB] dark:placeholder:text-[#64748B] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="flex flex-col h-screen overflow-hidden p-4 gap-3.5">
      <header className="haravan-card rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#212B36] dark:text-[#F1F5F9]">
            Kho áo
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative w-72">
            <MagnifyingGlass className="w-4 h-4 text-[#919EAB] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên áo, mã SKU, size..."
              className={`w-full min-h-[38px] pl-9 pr-3.5 py-1.5 text-sm rounded-md ${inputBase}`}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setIsModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 text-[13.5px] font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
          >
            <Plus weight="bold" className="w-4 h-4" />
            Thêm mẫu áo dài
          </button>
        </div>
      </header>

      {/* Sub-tabs & Filter Controls */}
      <div className="haravan-card rounded-lg px-4 flex items-center justify-between gap-4 flex-wrap shrink-0">
        <div className="flex items-center gap-5 flex-wrap">
          <button
            type="button"
            onClick={() => setSubTab('laundry')}
            className={`py-2.5 text-[13px] border-b-2 cursor-pointer whitespace-nowrap transition-colors ${
              subTab === 'laundry'
                ? 'border-[#0066FF] text-[#0066FF] dark:text-[#60A5FA] font-medium'
                : 'border-transparent text-[#637381] dark:text-[#94A3B8] font-normal hover:text-[#212B36] dark:hover:text-[#F1F5F9]'
            }`}
          >
            Đồ đang giặt ({unitCounts.laundry})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('units')}
            className={`py-2.5 text-[13px] border-b-2 cursor-pointer whitespace-nowrap transition-colors ${
              subTab === 'units'
                ? 'border-[#0066FF] text-[#0066FF] dark:text-[#60A5FA] font-medium'
                : 'border-transparent text-[#637381] dark:text-[#94A3B8] font-normal hover:text-[#212B36] dark:hover:text-[#F1F5F9]'
            }`}
          >
            Tồn kho theo Size
          </button>
          <button
            type="button"
            onClick={() => setSubTab('catalog')}
            className={`py-2.5 text-[13px] border-b-2 cursor-pointer whitespace-nowrap transition-colors ${
              subTab === 'catalog'
                ? 'border-[#0066FF] text-[#0066FF] dark:text-[#60A5FA] font-medium'
                : 'border-transparent text-[#637381] dark:text-[#94A3B8] font-normal hover:text-[#212B36] dark:hover:text-[#F1F5F9]'
            }`}
          >
            Danh mục mẫu &amp; Bảng giá ({store.products.length} mẫu)
          </button>
        </div>

        {subTab === 'units' && (
          <div className="flex items-center gap-1.5 overflow-x-auto py-1.5">
            {(
              [
                { id: 'all', label: 'Tất cả Size' },
                { id: 'has_laundry', label: `Đang giặt (${unitCounts.laundry})` },
                { id: 'has_rented', label: `Đang thuê (${unitCounts.rented})` },
                { id: 'has_maintenance', label: `Đang sửa (${unitCounts.maintenance})` },
                { id: 'full_available', label: 'Sẵn sàng đủ 100%' },
              ] as { id: InventoryBucketFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setBucketFilter(f.id)}
                className={`px-2.5 py-1 text-[12px] rounded border cursor-pointer whitespace-nowrap transition-colors ${
                  bucketFilter === f.id
                    ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/20 border-[#C5DCFF] dark:border-[#0066FF]/40 text-[#0066FF] dark:text-[#60A5FA] font-medium'
                    : 'border-transparent text-[#637381] dark:text-[#94A3B8] font-normal hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {subTab === 'laundry' ? (
        <div className="flex-1 overflow-y-auto pr-0.5 space-y-3.5">
          {/* Batch Selection Bar */}
          <div className="haravan-card rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-sm font-medium text-[#212B36] dark:text-[#F1F5F9]">
                {effectiveSelectedRows.length > 0 ? (
                  <>
                    Đã chọn{' '}
                    <span className="font-tabular font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                      {effectiveSelectedRows.length}
                    </span>{' '}
                    dòng · Tổng{' '}
                    <span className="font-tabular font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                      {totalSelectedLaundryPieces} chiếc
                    </span>{' '}
                    sẽ chuyển về Sẵn sàng
                  </>
                ) : (
                  <>
                    Danh sách đồ chờ giặt ({laundryRows.length} dòng ·{' '}
                    <span className="font-tabular font-semibold">
                      {totalVisibleLaundryPieces}
                    </span>{' '}
                    chiếc)
                  </>
                )}
              </div>
              <div className="text-[13px] font-normal text-[#637381] dark:text-[#94A3B8]">
                Chọn nhiều dòng để đánh dấu giặt xong hàng loạt. Mặc định hoàn tất toàn bộ số
                chiếc đang giặt, có thể giảm số lượng nếu chỉ xong một phần.
              </div>
            </div>

            <div className="flex items-center gap-2">
              {effectiveSelectedRows.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => setSelectedLaundryCounts({})}
                    className="min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer"
                  >
                    Bỏ chọn
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmLaundryBatch}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-4 py-1.5 text-[13px] font-medium btn-haravan-primary rounded-md cursor-pointer"
                  >
                    <Check weight="bold" className="w-4 h-4" />
                    Giặt xong ({totalSelectedLaundryPieces} chiếc)
                  </button>
                </>
              ) : (
                laundryRows.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllLaundry}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer"
                  >
                    <Sparkle className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                    Chọn tất cả ({totalVisibleLaundryPieces} chiếc)
                  </button>
                )
              )}
            </div>
          </div>

          {laundryNotice && (
            <div className="flex items-center justify-between gap-3 bg-[#E6F6F0] dark:bg-emerald-500/15 border border-[#B7E4D3] dark:border-emerald-500/30 text-[#007B55] dark:text-emerald-300 rounded-lg px-4 py-3 text-sm font-normal">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0" />
                <span>{laundryNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setLaundryNotice(null)}
                className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
                aria-label="Đóng thông báo"
              >
                <X weight="bold" className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="haravan-card rounded-lg overflow-hidden">
            {laundryRows.length === 0 ? (
              <div className="p-14 text-center space-y-3">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-lg bg-[#E6F6F0] dark:bg-emerald-500/15 text-[#007B55] dark:text-emerald-400">
                  <CheckCircle className="w-6 h-6" />
                </div>
                <div className="text-base font-medium text-[#212B36] dark:text-[#F1F5F9]">
                  {searchQuery.trim()
                    ? 'Không tìm thấy mẫu đang giặt nào khớp với từ khóa'
                    : 'Hiện không có áo dài nào đang chờ giặt'}
                </div>
                <p className="text-sm text-[#637381] dark:text-[#94A3B8] max-w-md mx-auto">
                  Khi khách mang đồ tới trả đơn, toàn bộ áo dài sẽ tự động xuất hiện tại bảng này để
                  bạn đánh dấu sau khi giặt xong.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('units')}
                  className="inline-flex items-center gap-2 min-h-[38px] px-4 py-2 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer"
                >
                  Xem Tồn kho theo Size
                </button>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#F9FAFB] dark:bg-[#1E293B] border-b border-[#DFE3E8] dark:border-[#2D3748] text-xs font-medium text-[#637381] dark:text-[#94A3B8]">
                  <tr>
                    <th className="py-3 pl-5 pr-2 w-12">
                      <label className="inline-flex items-center justify-center w-8 h-8 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allLaundrySelected}
                          onChange={toggleSelectAllLaundry}
                          aria-label="Chọn tất cả đồ đang giặt"
                          className="w-4 h-4 rounded border-[#C4CDD5] accent-[#0066FF] cursor-pointer"
                        />
                      </label>
                    </th>
                    <th className="py-3 px-4 font-medium">Mẫu áo dài &amp; SKU</th>
                    <th className="py-3 px-4 text-center font-medium">Size</th>
                    <th className="py-3 px-4 text-center font-medium">Đang giặt</th>
                    <th className="py-3 px-4 font-medium">Số lượng giặt xong</th>
                    <th className="py-3 px-5 font-medium">Ghi chú &amp; Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748] text-sm">
                  {laundryRows.map((row) => {
                    const isChecked = selectedLaundryCounts[row.key] !== undefined;
                    const chosenCount = isChecked
                      ? Math.max(
                          1,
                          Math.min(
                            row.laundry,
                            Math.floor(selectedLaundryCounts[row.key]) || row.laundry
                          )
                        )
                      : row.laundry;
                    return (
                      <tr
                        key={row.key}
                        className={`transition-colors ${
                          isChecked
                            ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/15'
                            : 'hover:bg-[#F9FAFB] dark:hover:bg-white/[0.03]'
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-2">
                          <label className="inline-flex items-center justify-center w-8 h-8 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleLaundryRow(row.key, row.laundry)}
                              aria-label={`Chọn ${row.product.name} size ${row.size}`}
                              className="w-4 h-4 rounded border-[#C4CDD5] accent-[#0066FF] cursor-pointer"
                            />
                          </label>
                        </td>

                        <td
                          onClick={() => toggleLaundryRow(row.key, row.laundry)}
                          className="py-3.5 px-4 cursor-pointer"
                        >
                          <div className="flex items-center gap-3">
                            <img
                              src={row.product.image}
                              alt={row.product.name}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-md object-cover border border-[#DFE3E8] dark:border-[#2D3748] shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-[#212B36] dark:text-[#F1F5F9] truncate">
                                {row.product.name}
                              </div>
                              <div className="text-xs font-tabular font-normal text-[#637381] dark:text-[#94A3B8] mt-0.5">
                                {row.product.sku} · {row.product.category}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-center font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                          {row.size}
                        </td>

                        <td className="py-3.5 px-4 text-center font-tabular">
                          <span className="text-[15px] font-semibold text-[#B76E00] dark:text-amber-400">
                            {row.laundry}
                          </span>
                          <span className="text-xs text-[#637381] dark:text-[#94A3B8] ml-1">
                            chiếc
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <div
                              className={`inline-flex items-center border rounded-md bg-white dark:bg-[#1E293B] ${
                                isChecked
                                  ? 'border-[#0066FF]'
                                  : 'border-[#C4CDD5] dark:border-[#374151]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setRowCompleteCount(
                                    row.key,
                                    row.laundry,
                                    (isChecked ? chosenCount : row.laundry) - 1
                                  )
                                }
                                disabled={isChecked && chosenCount <= 1}
                                className="p-2 text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer rounded-l-md"
                                aria-label="Giảm số lượng giặt xong"
                              >
                                <Minus weight="bold" className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min={1}
                                max={row.laundry}
                                value={isChecked ? chosenCount : row.laundry}
                                onChange={(e) =>
                                  setRowCompleteCount(
                                    row.key,
                                    row.laundry,
                                    Number(e.target.value)
                                  )
                                }
                                onFocus={() => {
                                  if (!isChecked) {
                                    setRowCompleteCount(row.key, row.laundry, row.laundry);
                                  }
                                }}
                                aria-label={`Số lượng giặt xong ${row.product.name} size ${row.size}`}
                                className="w-12 py-1 text-center text-sm font-tabular font-medium bg-transparent text-[#212B36] dark:text-[#F1F5F9] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setRowCompleteCount(
                                    row.key,
                                    row.laundry,
                                    (isChecked ? chosenCount : row.laundry) + 1
                                  )
                                }
                                disabled={isChecked && chosenCount >= row.laundry}
                                className="p-2 text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer rounded-r-md"
                                aria-label="Tăng số lượng giặt xong"
                              >
                                <Plus weight="bold" className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <span className="text-xs font-normal text-[#637381] dark:text-[#94A3B8]">
                              {!isChecked
                                ? `Mặc định xong hết (${row.laundry})`
                                : chosenCount < row.laundry
                                ? `Còn ${row.laundry - chosenCount} chiếc vẫn giặt`
                                : `Xong hết ${row.laundry}/${row.laundry}`}
                            </span>
                          </div>
                        </td>

                        <td className="py-3.5 px-5 text-[13px] font-normal text-[#454F5B] dark:text-[#CBD5E1]">
                          <div className="truncate max-w-xs">{row.latestNote}</div>
                          {row.latestUpdatedAt && (
                            <div className="text-xs font-tabular text-[#919EAB] dark:text-[#64748B] mt-0.5">
                              {formatDateTimeVn(row.latestUpdatedAt)}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : subTab === 'units' ? (
        <div className="flex-1 overflow-y-auto pr-0.5 space-y-3.5">
          {/* 4-column Live Inventory Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-[#1E2430] text-white border border-[#2D3748] rounded-lg p-4 shadow-xs">
              <div className="text-[13px] text-slate-300 font-normal">
                Tổng số chiếc toàn tiệm
              </div>
              <div className="mt-1.5 font-tabular text-2xl font-semibold text-white">
                {unitCounts.all} chiếc
              </div>
            </div>
            <div className="haravan-card rounded-lg p-4">
              <div className="text-[13px] text-[#637381] dark:text-[#94A3B8] font-normal">
                Sẵn sàng cho thuê
              </div>
              <div className="mt-1.5 font-tabular text-2xl font-semibold text-[#007B55] dark:text-emerald-400">
                {unitCounts.available} chiếc
              </div>
            </div>
            <div className="haravan-card rounded-lg p-4">
              <div className="text-[13px] text-[#637381] dark:text-[#94A3B8] font-normal">
                Đang ở nhà khách
              </div>
              <div className="mt-1.5 font-tabular text-2xl font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                {unitCounts.rented} chiếc
              </div>
            </div>
            <div className="haravan-card rounded-lg p-4">
              <div className="text-[13px] text-[#637381] dark:text-[#94A3B8] font-normal">
                Đang giặt &amp; Đang sửa
              </div>
              <div className="mt-1.5 font-tabular text-2xl font-semibold text-[#B76E00] dark:text-amber-300">
                {unitCounts.laundry + unitCounts.maintenance} chiếc
              </div>
            </div>
          </div>

          {/* Grouped SKU + Size Table */}
          <div className="haravan-card rounded-lg overflow-hidden">
            {sizeRows.length === 0 ? (
              <div className="p-14 text-center text-sm text-[#637381] dark:text-[#94A3B8]">
                Không có dòng sản phẩm nào khớp với bộ lọc hiện tại.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#F9FAFB] dark:bg-[#1E293B] border-b border-[#DFE3E8] dark:border-[#2D3748] text-xs font-medium text-[#637381] dark:text-[#94A3B8]">
                  <tr>
                    <th className="py-3 px-5 font-medium">Mẫu áo dài &amp; SKU</th>
                    <th className="py-3 px-4 text-center font-medium">Size</th>
                    <th className="py-3 px-4 text-center font-medium">Tổng kho</th>
                    <th className="py-3 px-4 text-center font-medium">Sẵn sàng</th>
                    <th className="py-3 px-4 text-center font-medium">Đang thuê</th>
                    <th className="py-3 px-4 text-center font-medium">Đang giặt</th>
                    <th className="py-3 px-4 text-center font-medium">Đang sửa</th>
                    <th className="py-3 px-5 text-right font-medium">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748] text-sm">
                  {sizeRows.map((row) => (
                    <tr
                      key={row.key}
                      className="hover:bg-[#F9FAFB] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <img
                            src={row.product.image}
                            alt={row.product.name}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-md object-cover border border-[#DFE3E8] dark:border-[#2D3748] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-[#212B36] dark:text-[#F1F5F9] truncate">
                              {row.product.name}
                            </div>
                            <div className="text-xs font-tabular font-normal text-[#637381] dark:text-[#94A3B8] mt-0.5">
                              {row.product.sku} · {row.product.category}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-center font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                        {row.size}
                      </td>

                      <td className="py-3.5 px-4 text-center font-tabular font-normal text-[#454F5B] dark:text-[#CBD5E1]">
                        {row.total}
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <div className="font-tabular text-[15px] font-semibold text-[#007B55] dark:text-emerald-400">
                          {row.availablePhysical}
                        </div>
                        {row.availableForDates < row.availablePhysical && (
                          <div className="text-[11px] text-[#637381] dark:text-[#94A3B8] font-tabular">
                            ({row.availableForDates} trống hôm nay)
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-center font-tabular font-normal text-[#0066FF] dark:text-[#60A5FA]">
                        {row.rented > 0 ? (
                          row.rented
                        ) : (
                          <span className="text-[#CBD5E1] dark:text-[#4B5563]">0</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-center font-tabular font-normal">
                        {row.laundry > 0 ? (
                          <span className="text-[#B76E00] dark:text-amber-400 font-medium">
                            {row.laundry}
                          </span>
                        ) : (
                          <span className="text-[#CBD5E1] dark:text-[#4B5563]">0</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-center font-tabular font-normal">
                        {row.maintenance > 0 ? (
                          <span className="text-[#B72136] dark:text-rose-400 font-medium">
                            {row.maintenance}
                          </span>
                        ) : (
                          <span className="text-[#CBD5E1] dark:text-[#4B5563]">0</span>
                        )}
                      </td>

                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setStatusBoardTarget({
                              product: row.product,
                              size: row.size,
                              total: row.total,
                              availablePhysical: row.availablePhysical,
                              rented: row.rented,
                              laundry: row.laundry,
                              maintenance: row.maintenance,
                            })
                          }
                          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 text-[13px] font-medium rounded-md cursor-pointer btn-haravan-secondary"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          Điều chỉnh
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto pr-0.5">
          <div className="haravan-card rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F9FAFB] dark:bg-[#1E293B] border-b border-[#DFE3E8] dark:border-[#2D3748] text-xs font-medium text-[#637381] dark:text-[#94A3B8]">
                <tr>
                  <th className="py-3 px-5 font-medium">Sản phẩm</th>
                  <th className="py-3 px-4 font-medium">SKU / Barcode</th>
                  <th className="py-3 px-4 font-medium">Danh mục</th>
                  <th className="py-3 px-4 font-medium">Size &amp; Tình trạng hôm nay</th>
                  <th className="py-3 px-4 text-right font-medium">Đơn giá (1 ngày)</th>
                  <th className="py-3 px-4 text-right font-medium">Phụ thu/ngày</th>
                  <th className="py-3 px-5 text-right font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748] text-sm">
                {filteredProducts.map((p) => {
                  const summary = getProductUnitSummary(
                    p,
                    store.units,
                    store.orders,
                    today,
                    today
                  );
                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-[#F9FAFB] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <img
                            src={p.image}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-md object-cover border border-[#DFE3E8] dark:border-[#2D3748] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                              {p.name}
                            </div>
                            <div className="text-[12.5px] font-normal text-[#637381] dark:text-[#94A3B8] truncate mt-0.5">
                              {p.fabric}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-tabular text-[13px] font-medium text-[#212B36] dark:text-[#E2E8F0]">
                          {p.sku}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs font-tabular text-[#637381] dark:text-[#94A3B8] mt-0.5">
                          <Barcode className="w-3.5 h-3.5" />
                          {p.barcode}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[13px] font-normal text-[#454F5B] dark:text-[#CBD5E1]">
                        {p.category}
                      </td>
                      <td className="py-3.5 px-4 text-[13px]">
                        <div className="font-tabular text-[#212B36] dark:text-[#F1F5F9] font-normal">
                          {p.sizes.map((s) => `${s.size}:${s.stock}`).join(' · ')}
                        </div>
                        <div className="text-xs text-[#637381] dark:text-[#94A3B8] mt-1 font-tabular">
                          Sẵn sàng {summary.available}/{summary.total}
                          {summary.laundryCount > 0 && ` · ${summary.laundryCount} đang giặt`}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-tabular font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                        {formatVnd(p.rentalPrice3Days)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-tabular text-[13px] font-normal text-[#454F5B] dark:text-[#CBD5E1]">
                        {formatVnd(p.extraDayFee)}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(p);
                              setIsModalOpen(true);
                            }}
                            aria-label={`Sửa ${p.name}`}
                            className="p-2 text-[#637381] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08] rounded-md cursor-pointer transition-colors"
                          >
                            <PencilSimple className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteProduct(p.id)}
                            aria-label={`Xóa ${p.name}`}
                            className="p-2 text-[#919EAB] hover:text-[#B72136] dark:hover:text-rose-400 hover:bg-[#FFEBE9] dark:hover:bg-rose-500/10 rounded-md cursor-pointer transition-colors"
                          >
                            <Trash className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {statusBoardTarget && (
        <SizeStatusBoardModal
          target={statusBoardTarget}
          onClose={() => setStatusBoardTarget(null)}
          onConfirm={(fromStatus, toStatus, count, note) => {
            onTransitionSizeUnits(
              statusBoardTarget.product.id,
              statusBoardTarget.size,
              fromStatus,
              toStatus,
              count,
              note
            );
            setStatusBoardTarget(null);
          }}
        />
      )}

      {isModalOpen && (
        <ProductFormModal
          initial={editingProduct}
          categories={availableCategories}
          onAddCategory={onAddCategory}
          onClose={() => setIsModalOpen(false)}
          onSave={(prod) => {
            onUpsertProduct(prod);
            setIsModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

const BOARD_STATUS_META: {
  id: Exclude<GarmentUnitStatus, 'rented'>;
  label: string;
  textColor: string;
  activeBg: string;
  Icon: ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'available',
    label: 'Sẵn sàng',
    textColor: 'text-[#007B55] dark:text-emerald-400',
    activeBg:
      'bg-[#E6F6F0] border-[#B7E4D3] text-[#007B55] dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-300',
    Icon: CheckCircle,
  },
  {
    id: 'laundry',
    label: 'Đang giặt',
    textColor: 'text-[#B76E00] dark:text-amber-400',
    activeBg:
      'bg-[#FFF7E6] border-[#FFE1A8] text-[#B76E00] dark:bg-amber-500/15 dark:border-amber-500/40 dark:text-amber-200',
    Icon: Sparkle,
  },
  {
    id: 'maintenance',
    label: 'Đang sửa',
    textColor: 'text-[#B72136] dark:text-rose-400',
    activeBg:
      'bg-[#FFEBE9] border-[#FFCAC4] text-[#B72136] dark:bg-rose-500/15 dark:border-rose-500/40 dark:text-rose-300',
    Icon: Wrench,
  },
];

const QUICK_REASON_CHIPS: Record<Exclude<GarmentUnitStatus, 'rented'>, string[]> = {
  laundry: ['Khách thử bị dính bụi', 'Giặt hấp định kỳ', 'Xử lý vết bẩn nhẹ'],
  maintenance: ['Sứt chỉ / đứt cúc', 'Sửa khóa kéo', 'Là ủi phục hồi dáng'],
  available: ['Đã giặt ủi thơm sạch', 'Đã sửa xong, treo lại sào'],
};

function SizeStatusBoardModal({
  target,
  onClose,
  onConfirm,
}: {
  target: {
    product: AoDaiProduct;
    size: string;
    total: number;
    availablePhysical: number;
    rented: number;
    laundry: number;
    maintenance: number;
    initialFrom?: GarmentUnitStatus;
    initialTo?: GarmentUnitStatus;
  };
  onClose: () => void;
  onConfirm: (
    fromStatus: GarmentUnitStatus,
    toStatus: GarmentUnitStatus,
    count: number,
    note?: string
  ) => void;
}) {
  const counts: Record<Exclude<GarmentUnitStatus, 'rented'>, number> = {
    available: target.availablePhysical,
    laundry: target.laundry,
    maintenance: target.maintenance,
  };

  const defaultFrom: Exclude<GarmentUnitStatus, 'rented'> =
    target.initialFrom &&
    target.initialFrom !== 'rented' &&
    counts[target.initialFrom] > 0
      ? target.initialFrom
      : counts.available > 0
      ? 'available'
      : counts.laundry > 0
      ? 'laundry'
      : 'maintenance';

  const defaultTo: Exclude<GarmentUnitStatus, 'rented'> =
    target.initialTo && target.initialTo !== 'rented' && target.initialTo !== defaultFrom
      ? target.initialTo
      : defaultFrom === 'available'
      ? 'laundry'
      : 'available';

  const [fromStatus, setFromStatus] =
    useState<Exclude<GarmentUnitStatus, 'rented'>>(defaultFrom);
  const [toStatus, setToStatus] =
    useState<Exclude<GarmentUnitStatus, 'rented'>>(defaultTo);
  const [count, setCount] = useState<number>(1);
  const [note, setNote] = useState<string>('');

  const maxMovable = counts[fromStatus];
  const safeCount = maxMovable > 0 ? Math.max(1, Math.min(maxMovable, count)) : 0;

  function handleSelectFrom(nextFrom: Exclude<GarmentUnitStatus, 'rented'>) {
    if (counts[nextFrom] <= 0) return;
    setFromStatus(nextFrom);
    if (nextFrom === toStatus) {
      setToStatus(nextFrom === 'available' ? 'laundry' : 'available');
    }
    setCount((prev) => Math.max(1, Math.min(counts[nextFrom], prev)));
  }

  const fromLabel = BOARD_STATUS_META.find((m) => m.id === fromStatus)?.label ?? '';
  const toLabel = BOARD_STATUS_META.find((m) => m.id === toStatus)?.label ?? '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4">
      <div className="w-full max-w-lg haravan-card rounded-lg shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#DFE3E8] dark:border-[#2D3748]">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={target.product.image}
              alt={target.product.name}
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-md object-cover border border-[#DFE3E8] dark:border-[#2D3748] shrink-0"
            />
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold text-[#212B36] dark:text-[#F1F5F9] truncate">
                Bảng chỉnh sửa trạng thái kho
              </h2>
              <p className="text-xs font-tabular text-[#637381] dark:text-[#94A3B8] truncate mt-0.5">
                {target.product.name} · Size {target.size} · Tổng {target.total} chiếc
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng chỉnh sửa"
            className="p-1.5 text-[#637381] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/10 rounded-md cursor-pointer transition-colors"
          >
            <X weight="bold" className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* 4-column Current Status Board */}
          <div>
            <div className="text-xs font-medium text-[#637381] dark:text-[#94A3B8] mb-2">
              Hiện trạng thực tế tại tiệm
            </div>
            <div className="grid grid-cols-4 gap-2.5">
              <div className="haravan-subtle rounded-md p-2.5 text-center">
                <div className="text-[11px] text-[#637381] dark:text-[#94A3B8]">Sẵn sàng</div>
                <div className="font-tabular text-lg font-semibold text-[#007B55] dark:text-emerald-400 mt-0.5">
                  {target.availablePhysical}
                </div>
              </div>
              <div className="haravan-subtle rounded-md p-2.5 text-center">
                <div className="text-[11px] text-[#637381] dark:text-[#94A3B8]">Đang thuê</div>
                <div className="font-tabular text-lg font-semibold text-[#0066FF] dark:text-[#60A5FA] mt-0.5">
                  {target.rented}
                </div>
              </div>
              <div className="haravan-subtle rounded-md p-2.5 text-center">
                <div className="text-[11px] text-[#637381] dark:text-[#94A3B8]">Đang giặt</div>
                <div className="font-tabular text-lg font-semibold text-[#B76E00] dark:text-amber-400 mt-0.5">
                  {target.laundry}
                </div>
              </div>
              <div className="haravan-subtle rounded-md p-2.5 text-center">
                <div className="text-[11px] text-[#637381] dark:text-[#94A3B8]">Đang sửa</div>
                <div className="font-tabular text-lg font-semibold text-[#B72136] dark:text-rose-400 mt-0.5">
                  {target.maintenance}
                </div>
              </div>
            </div>
          </div>

          {target.availablePhysical + target.laundry + target.maintenance === 0 ? (
            <div className="haravan-subtle rounded-md p-4 text-sm text-[#454F5B] dark:text-[#CBD5E1]">
              Toàn bộ {target.total} chiếc size {target.size} hiện đang ở nhà khách. Khi khách trả
              đồ, hệ thống sẽ tự động chuyển sang mục <strong>Đồ đang giặt</strong>.
            </div>
          ) : (
            <>
              {/* From -> To Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-3 items-center">
                <div>
                  <div className="text-xs font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                    1. Chuyển từ
                  </div>
                  <div className="space-y-1.5">
                    {BOARD_STATUS_META.map((opt) => {
                      const avail = counts[opt.id];
                      const isSelected = fromStatus === opt.id;
                      const Icon = opt.Icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={avail <= 0}
                          onClick={() => handleSelectFrom(opt.id)}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-md border text-[13px] transition-colors ${
                            avail <= 0
                              ? 'opacity-40 cursor-not-allowed border-[#DFE3E8] dark:border-[#2D3748] text-[#919EAB]'
                              : isSelected
                              ? `${opt.activeBg} font-medium cursor-pointer`
                              : 'border-[#DFE3E8] dark:border-[#2D3748] text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F9FAFB] dark:hover:bg-white/[0.06] cursor-pointer'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <Icon className={`w-3.5 h-3.5 ${opt.textColor}`} />
                            {opt.label}
                          </span>
                          <span className="font-tabular text-xs">{avail}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="hidden sm:flex items-center justify-center pt-5">
                  <div className="w-8 h-8 rounded-md haravan-subtle flex items-center justify-center text-[#637381]">
                    <ArrowRight className="w-4 h-4" />
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                    2. Chuyển sang
                  </div>
                  <div className="space-y-1.5">
                    {BOARD_STATUS_META.filter((opt) => opt.id !== fromStatus).map((opt) => {
                      const isSelected = toStatus === opt.id;
                      const Icon = opt.Icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setToStatus(opt.id)}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-md border text-[13px] cursor-pointer transition-colors ${
                            isSelected
                              ? `${opt.activeBg} font-medium`
                              : 'border-[#DFE3E8] dark:border-[#2D3748] text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F9FAFB] dark:hover:bg-white/[0.06]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <Icon className={`w-3.5 h-3.5 ${opt.textColor}`} />
                            {opt.label}
                          </span>
                          <span className="font-tabular text-xs">{counts[opt.id]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Quantity & Note */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                      Số lượng chuyển
                    </span>
                    {maxMovable > 1 && (
                      <button
                        type="button"
                        onClick={() => setCount(maxMovable)}
                        className="text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                      >
                        Tất cả ({maxMovable})
                      </button>
                    )}
                  </div>
                  <div className="inline-flex items-center border border-[#C4CDD5] dark:border-[#374151] rounded-md bg-white dark:bg-[#1E293B]">
                    <button
                      type="button"
                      disabled={safeCount <= 1}
                      onClick={() => setCount(Math.max(1, safeCount - 1))}
                      className="p-2 text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer rounded-l-md"
                    >
                      <Minus weight="bold" className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={maxMovable}
                      value={safeCount}
                      onChange={(e) =>
                        setCount(
                          Math.max(1, Math.min(maxMovable, Number(e.target.value) || 1))
                        )
                      }
                      className="w-14 py-1 text-center text-sm font-tabular font-semibold bg-transparent text-[#212B36] dark:text-[#F1F5F9] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={safeCount >= maxMovable}
                      onClick={() => setCount(Math.min(maxMovable, safeCount + 1))}
                      className="p-2 text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer rounded-r-md"
                    >
                      <Plus weight="bold" className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                    Lý do / Ghi chú (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="VD: Đính lại cúc áo, giặt hấp..."
                    className="w-full min-h-[36px] px-3 py-1.5 text-[13px] rounded-md bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] focus:outline-none focus:border-[#0066FF]"
                  />
                </div>
              </div>

              {/* Quick Reason Suggestions */}
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REASON_CHIPS[toStatus].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setNote(chip)}
                    className={`px-2.5 py-1 text-[11.5px] rounded border cursor-pointer transition-colors ${
                      note === chip
                        ? 'bg-[#EEF4FF] border-[#C5DCFF] text-[#0066FF] dark:bg-[#0066FF]/20 dark:border-[#0066FF]/40 dark:text-[#60A5FA] font-medium'
                        : 'haravan-subtle text-[#454F5B] dark:text-[#CBD5E1] hover:text-[#212B36] dark:hover:text-white'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {/* Before -> After Summary Preview */}
              {safeCount > 0 && (
                <div className="rounded-md bg-[#EEF4FF] dark:bg-[#0066FF]/15 border border-[#C5DCFF] dark:border-[#0066FF]/30 px-3.5 py-2.5 text-[13px] text-[#212B36] dark:text-[#F1F5F9] font-tabular">
                  Sau khi lưu: <strong>{fromLabel}</strong> {counts[fromStatus]} →{' '}
                  <strong>{counts[fromStatus] - safeCount} chiếc</strong> ·{' '}
                  <strong>{toLabel}</strong> {counts[toStatus]} →{' '}
                  <strong>{counts[toStatus] + safeCount} chiếc</strong>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-[#DFE3E8] dark:border-[#2D3748]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer"
          >
            Đóng
          </button>
          {safeCount > 0 && (
            <button
              type="button"
              onClick={() =>
                onConfirm(fromStatus, toStatus, safeCount, note.trim() || undefined)
              }
              className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
            >
              Chuyển {safeCount} chiếc
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ProductFormModal({
  initial,
  categories,
  onAddCategory,
  onClose,
  onSave,
}: {
  initial: AoDaiProduct | null;
  categories: string[];
  onAddCategory: (categoryName: string) => void;
  onClose: () => void;
  onSave: (p: AoDaiProduct) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [sku, setSku] = useState(initial?.sku ?? `AD-${Date.now().toString().slice(-4)}`);
  const [barcode, setBarcode] = useState(
    initial?.barcode ?? `8935001${Date.now().toString().slice(-6)}`
  );
  const [category, setCategory] = useState<string>(
    initial?.category ?? categories[0] ?? 'Áo Dài Truyền Thống'
  );
  const [showNewCategoryInput, setShowNewCategoryInput] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [localAddedCategories, setLocalAddedCategories] = useState<string[]>([]);
  const [fabric, setFabric] = useState(initial?.fabric ?? 'Lụa tơ tằm');
  const [rentalPrice3Days, setRentalPrice3Days] = useState(
    initial?.rentalPrice3Days ?? 500000
  );
  const [extraDayFee, setExtraDayFee] = useState(initial?.extraDayFee ?? 100000);
  const [replacementValue, setReplacementValue] = useState(
    initial?.replacementValue ?? 2500000
  );
  const [securityDeposit, setSecurityDeposit] = useState(
    initial?.securityDeposit ?? 0
  );
  const [image, setImage] = useState(initial?.image ?? PRESET_IMAGES[0].url);
  const [uploadError, setUploadError] = useState('');
  const [stockError, setStockError] = useState('');
  const imageUploadRef = useRef<HTMLInputElement>(null);
  const [sizes, setSizes] = useState<ProductSizeStock[]>(
    initial?.sizes ?? [
      { size: 'S', stock: 0 },
      { size: 'M', stock: 0 },
      { size: 'L', stock: 0 },
    ]
  );

  const modalCategories = useMemo(
    () =>
      Array.from(
        new Set([
          ...categories,
          ...localAddedCategories,
          ...(category ? [category] : []),
        ])
      ),
    [categories, localAddedCategories, category]
  );

  function handleConfirmAddCategory() {
    const cleaned = newCategoryName.trim();
    if (!cleaned || cleaned === 'Tất cả') return;
    onAddCategory(cleaned);
    setLocalAddedCategories((prev) =>
      prev.includes(cleaned) ? prev : [...prev, cleaned]
    );
    setCategory(cleaned);
    setNewCategoryName('');
    setShowNewCategoryInput(false);
  }

  async function handleUploadImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadError('');
      const dataUrl = await compressImageToDataUrl(file, 720);
      setImage(dataUrl);
    } catch {
      setUploadError('Không thể đọc file ảnh. Vui lòng chọn ảnh JPG/PNG khác.');
    }
    e.target.value = '';
  }

  function handleSizeChange(idx: number, field: 'size' | 'stock', value: string) {
    setSizes((prev) => {
      const next = prev.map((s, i) =>
        i === idx
          ? {
              ...s,
              [field]:
                field === 'stock'
                  ? Math.max(0, Number(value.replace(/\D/g, '')) || 0)
                  : value,
            }
          : s
      );
      if (field === 'stock') {
        const nextTotal = next
          .filter((s) => s.size.trim())
          .reduce((sum, s) => sum + (Number(s.stock) || 0), 0);
        if (nextTotal > 0) {
          setStockError('');
        }
      }
      return next;
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !sku.trim()) return;
    const validSizes = sizes.filter((s) => s.size.trim());
    const totalStock = validSizes.reduce((sum, s) => sum + (Number(s.stock) || 0), 0);
    if (totalStock <= 0) {
      setStockError('Bạn vẫn chưa nhập số lượng hàng.');
      return;
    }
    setStockError('');
    onSave({
      id: initial?.id ?? `prod-${Date.now()}`,
      name: name.trim(),
      sku: sku.trim().toUpperCase(),
      barcode: barcode.trim(),
      category,
      fabric: fabric.trim(),
      rentalPrice3Days,
      extraDayFee,
      replacementValue,
      securityDeposit,
      image,
      sizes: validSizes,
    });
  }

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4 overflow-y-auto">
      <div className="w-full max-w-xl haravan-card rounded-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFE3E8] dark:border-[#2D3748]">
          <h2 className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
            {initial ? 'Chỉnh sửa mẫu áo dài' : 'Thêm mẫu áo dài mới'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#637381] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/10 rounded-md cursor-pointer transition-colors"
          >
            <X weight="bold" className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-3.5">
            <div className="col-span-2">
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Tên mẫu áo dài / phụ kiện *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Mã SKU *
              </label>
              <input
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Mã vạch (Barcode)
              </label>
              <input
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Danh mục
                </label>
                <button
                  type="button"
                  onClick={() => setShowNewCategoryInput((v) => !v)}
                  className="text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                >
                  {showNewCategoryInput ? 'Đóng' : '+ Thêm danh mục'}
                </button>
              </div>
              {showNewCategoryInput ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleConfirmAddCategory();
                      }
                    }}
                    placeholder="Tên danh mục mới..."
                    className={`flex-1 min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={handleConfirmAddCategory}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
                  >
                    Thêm
                  </button>
                </div>
              ) : (
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                >
                  {modalCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Chất liệu / Mô tả ngắn
              </label>
              <input
                type="text"
                value={fabric}
                onChange={(e) => setFabric(e.target.value)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Đơn giá thuê / 1 ngày (₫)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={rentalPrice3Days > 0 ? String(rentalPrice3Days) : ''}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
                  setRentalPrice3Days(Number(cleaned) || 0);
                }}
                placeholder="0"
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Phụ thu mỗi ngày thuê thêm (₫)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={extraDayFee > 0 ? String(extraDayFee) : ''}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
                  setExtraDayFee(Number(cleaned) || 0);
                }}
                placeholder="0"
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Giá đền nếu hỏng hoặc mất (₫)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={replacementValue > 0 ? String(replacementValue) : ''}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
                  setReplacementValue(Number(cleaned) || 0);
                }}
                placeholder="0"
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Tiền cọc (0 = chỉ cần ảnh CCCD)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={securityDeposit > 0 ? String(securityDeposit) : ''}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
                  setSecurityDeposit(Number(cleaned) || 0);
                }}
                placeholder="0"
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                Phân bổ số lượng từng chiếc theo Size
              </label>
              <button
                type="button"
                onClick={() => setSizes((prev) => [...prev, { size: 'XL', stock: 0 }])}
                className="text-[13px] font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                + Thêm size
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {sizes.map((s, idx) => (
                <div
                  key={idx}
                  className={`flex items-center gap-1.5 haravan-subtle rounded-md p-2 ${
                    stockError ? 'ring-1 ring-[#D72C0D] dark:ring-rose-500/60' : ''
                  }`}
                >
                  <input
                    type="text"
                    value={s.size}
                    onChange={(e) => handleSizeChange(idx, 'size', e.target.value)}
                    placeholder="Size"
                    className={`w-16 px-2 py-1 text-[13px] font-medium rounded ${inputBase}`}
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={s.stock > 0 ? String(s.stock) : ''}
                    onChange={(e) => {
                      const cleaned = e.target.value
                        .replace(/\D/g, '')
                        .replace(/^0+(?=\d)/, '');
                      handleSizeChange(idx, 'stock', cleaned);
                    }}
                    placeholder="0"
                    className={`w-16 px-2 py-1 text-[13px] font-tabular text-right placeholder:text-[#637381] dark:placeholder:text-[#94A3B8] rounded ${inputBase}`}
                  />
                  {sizes.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSizes((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1 text-[#919EAB] hover:text-[#B72136] cursor-pointer"
                    >
                      <X weight="bold" className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {stockError && (
              <div className="mt-2 flex items-center gap-2 rounded-md border border-[#FFCAC4] dark:border-rose-500/35 bg-[#FFEBE9] dark:bg-rose-500/15 px-3 py-2 text-[12.5px] font-medium text-[#B72136] dark:text-rose-200">
                <Warning className="w-4 h-4 shrink-0" />
                <span>{stockError}</span>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                Hình ảnh mẫu
              </label>
              <button
                type="button"
                onClick={() => imageUploadRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0052CC] dark:text-[#60A5FA] bg-[#EEF4FF] dark:bg-[#0066FF]/20 border border-[#C5DCFF] dark:border-[#0066FF]/35 rounded-md hover:bg-[#E0ECFF] cursor-pointer transition-colors"
              >
                <Image className="w-3.5 h-3.5" />
                Tải ảnh từ máy
              </button>
              <input
                ref={imageUploadRef}
                type="file"
                accept="image/*"
                onChange={handleUploadImage}
                className="hidden"
              />
            </div>

            <div className="flex items-center gap-3.5 mb-2.5 haravan-subtle rounded-md p-2.5">
              <img
                src={image}
                alt="Ảnh xem trước mẫu áo dài"
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-md object-cover border border-[#DFE3E8] dark:border-[#2D3748] shrink-0 bg-white"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs font-medium text-[#212B36] dark:text-[#F1F5F9]">
                  {image.startsWith('data:image')
                    ? 'Đang dùng ảnh tải lên từ thiết bị'
                    : 'Đang dùng ảnh mẫu có sẵn'}
                </div>
                <div className="text-[11.5px] text-[#637381] dark:text-[#94A3B8]">
                  Bấm &ldquo;Tải ảnh từ máy&rdquo; để up ảnh chụp thật của tiệm hoặc chọn nhanh ảnh mẫu bên dưới.
                </div>
                {uploadError && (
                  <div className="text-[11.5px] text-[#B72136] dark:text-rose-400">
                    {uploadError}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-6 gap-2.5">
              {PRESET_IMAGES.map((img) => (
                <button
                  key={img.url}
                  type="button"
                  onClick={() => setImage(img.url)}
                  title={img.label}
                  className={`aspect-[4/3] rounded-md overflow-hidden border-2 cursor-pointer transition-all ${
                    image === img.url
                      ? 'border-[#0066FF] ring-2 ring-[#0066FF]/25'
                      : 'border-transparent hover:border-[#C4CDD5] dark:hover:border-white/25'
                  }`}
                >
                  <img
                    src={img.url}
                    alt={img.label}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3.5 border-t border-[#DFE3E8] dark:border-[#2D3748]">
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
              Lưu mẫu áo dài
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
