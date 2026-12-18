import { useMemo, useState } from 'react';
import {
  Camera,
  CaretDown,
  CaretRight,
  Check,
  Copy,
  Eye,
  EyeSlash,
  MagnifyingGlass,
  PencilSimple,
  ShoppingBag,
  UserPlus,
  X,
} from '@phosphor-icons/react';
import type { Customer, OrderStatus, PosStoreData, RentalOrder } from '../types/pos';
import { formatDateVn, formatVnd, getOrderStatusInfo, normalizeSearchText } from '../utils/format';
import { OrderDetailPanel } from './OrderDetailPanel';
import { QuickCustomerModal } from './QuickCustomerModal';
import { ReceiptModal } from './ReceiptModal';

interface CustomersViewProps {
  store: PosStoreData;
  onAddCustomer: (c: Customer) => void;
  onUpdateCustomer: (c: Customer) => void;
  onCreateOrderForCustomer?: (customerId: string) => void;
  onOpenOrderInOrders?: (orderId: string) => void;
}

type CustomerFilter = 'all' | 'renting' | 'debt' | 'no_cccd' | 'loyal';
type CustomerSort = 'recent' | 'collected' | 'name';
type HistoryFilter = 'all' | 'renting' | 'returned' | 'cancelled';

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

function maskCccd(cccd: string): string {
  const clean = cccd.trim();
  if (!clean) return '—';
  if (clean.length <= 4) return clean;
  return `•••• •••• ${clean.slice(-4)}`;
}

function formatOrderItemsPreview(order: RentalOrder): string {
  if (order.items.length === 0) return 'Không có áo';
  const first = order.items[0];
  const extraCount = order.items.length - 1;
  return `${first.name} (${first.size})${extraCount > 0 ? ` +${extraCount} áo` : ''}`;
}

export function CustomersView({
  store,
  onAddCustomer,
  onUpdateCustomer,
  onCreateOrderForCustomer,
  onOpenOrderInOrders,
}: CustomersViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<CustomerFilter>('all');
  const [sortMode, setSortMode] = useState<CustomerSort>('recent');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    store.customers[0]?.id ?? null
  );
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<RentalOrder | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  const [showFullCccd, setShowFullCccd] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);

  const customerMetricsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        rentalCount: number;
        totalCollected: number;
        debt: number;
        lastPickup: string;
        rentingOrders: RentalOrder[];
      }
    >();

    for (const o of store.orders) {
      if (!o.customerId || o.status === 'cancelled') continue;
      const cur = map.get(o.customerId) ?? {
        rentalCount: 0,
        totalCollected: 0,
        debt: 0,
        lastPickup: '',
        rentingOrders: [],
      };
      cur.rentalCount += 1;
      cur.totalCollected += Math.max(0, (o.paidAmount || 0) - (o.refundedAmount || 0));
      if (o.status === 'renting' || o.status === 'returned') {
        cur.debt += Math.max(0, o.remainingAmount || 0);
      }
      if (o.pickupDate && (!cur.lastPickup || o.pickupDate > cur.lastPickup)) {
        cur.lastPickup = o.pickupDate;
      }
      if (o.status === 'renting') {
        cur.rentingOrders.push(o);
      }
      map.set(o.customerId, cur);
    }
    return map;
  }, [store.orders]);

  const filterCounts = useMemo(() => {
    let renting = 0;
    let debt = 0;
    let noCccd = 0;
    let loyal = 0;
    for (const c of store.customers) {
      const m = customerMetricsMap.get(c.id);
      if ((m?.rentingOrders.length ?? 0) > 0) renting++;
      if ((m?.debt ?? 0) > 0) debt++;
      if (!c.cccdImage) noCccd++;
      if ((m?.rentalCount ?? 0) >= 3) loyal++;
    }
    return {
      all: store.customers.length,
      renting,
      debt,
      no_cccd: noCccd,
      loyal,
    };
  }, [store.customers, customerMetricsMap]);

  const filteredCustomers = useMemo(() => {
    const nq = normalizeSearchText(searchQuery);
    const matched = store.customers.filter((c) => {
      const m = customerMetricsMap.get(c.id);
      if (filterMode === 'renting' && (m?.rentingOrders.length ?? 0) === 0) return false;
      if (filterMode === 'debt' && (m?.debt ?? 0) <= 0) return false;
      if (filterMode === 'no_cccd' && Boolean(c.cccdImage)) return false;
      if (filterMode === 'loyal' && (m?.rentalCount ?? 0) < 3) return false;

      if (!nq) return true;
      const hay = normalizeSearchText(
        `${c.name ?? ''} ${c.phone ?? ''} ${c.cccd ?? ''} ${c.address ?? ''} ${c.measurementsNote ?? ''}`
      );
      return hay.includes(nq);
    });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      const ma = customerMetricsMap.get(a.id);
      const mb = customerMetricsMap.get(b.id);
      if (sortMode === 'collected') {
        const diff = (mb?.totalCollected ?? 0) - (ma?.totalCollected ?? 0);
        if (diff !== 0) return diff;
      } else if (sortMode === 'name') {
        return a.name.localeCompare(b.name, 'vi');
      } else {
        const la = ma?.lastPickup || '';
        const lb = mb?.lastPickup || '';
        if (la !== lb) return lb.localeCompare(la);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });

    return sorted;
  }, [store.customers, customerMetricsMap, searchQuery, filterMode, sortMode]);

  const selectedCustomer = useMemo(
    () =>
      store.customers.find((c) => c.id === selectedCustomerId) ??
      filteredCustomers[0] ??
      null,
    [store.customers, selectedCustomerId, filteredCustomers]
  );

  const selectedMetrics = useMemo(() => {
    if (!selectedCustomer) {
      return {
        rentalCount: 0,
        totalCollected: 0,
        debt: 0,
        lastPickup: '',
        rentingOrders: [] as RentalOrder[],
      };
    }
    return (
      customerMetricsMap.get(selectedCustomer.id) ?? {
        rentalCount: 0,
        totalCollected: 0,
        debt: 0,
        lastPickup: '',
        rentingOrders: [],
      }
    );
  }, [selectedCustomer, customerMetricsMap]);

  const selectedCustomerOrders = useMemo(() => {
    if (!selectedCustomer) return [];
    return store.orders
      .filter((o) => o.customerId === selectedCustomer.id)
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) ||
          b.pickupDate.localeCompare(a.pickupDate)
      );
  }, [store.orders, selectedCustomer]);

  const filteredHistoryOrders = useMemo(() => {
    if (historyFilter === 'all') return selectedCustomerOrders;
    return selectedCustomerOrders.filter(
      (o) => o.status === (historyFilter as OrderStatus)
    );
  }, [selectedCustomerOrders, historyFilter]);

  function handleSelectCustomer(id: string) {
    setSelectedCustomerId(id);
    setExpandedOrderId(null);
    setShowFullCccd(false);
    setHistoryFilter('all');
  }

  function handleCopyPhone(phone: string) {
    if (!phone) return;
    navigator.clipboard?.writeText(phone).catch(() => {});
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 1800);
  }

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] placeholder:text-[#919EAB] dark:placeholder:text-[#64748B] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  const filterPills: { id: CustomerFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Tất cả', count: filterCounts.all },
    { id: 'renting', label: 'Đang thuê', count: filterCounts.renting },
    { id: 'debt', label: 'Còn nợ', count: filterCounts.debt },
    { id: 'no_cccd', label: 'Chưa có ảnh CCCD', count: filterCounts.no_cccd },
    { id: 'loyal', label: 'Khách quen', count: filterCounts.loyal },
  ];

  return (
    <div className="flex flex-col h-screen overflow-hidden p-4 gap-3.5">
      <header className="haravan-card rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <h1 className="text-[20px] font-semibold tracking-tight text-[#212B36] dark:text-[#F1F5F9]">
          Khách hàng
        </h1>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="relative w-64 sm:w-72">
            <MagnifyingGlass className="w-4 h-4 text-[#919EAB] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên, SĐT, CCCD..."
              className={`w-full min-h-[38px] pl-9 pr-3.5 py-1.5 text-sm rounded-md ${inputBase}`}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingCustomer(null);
              setIsModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 text-[13.5px] font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            Thêm khách
          </button>
        </div>
      </header>

      <div className="haravan-card rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterPills.map((pill) => {
            const active = filterMode === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilterMode(pill.id)}
                className={`min-h-[32px] px-3 py-1 rounded-md text-[12.5px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0066FF] text-white'
                    : 'bg-[#F4F6F8] dark:bg-white/[0.06] text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#EAECEF] dark:hover:bg-white/[0.1]'
                }`}
              >
                {pill.label}{' '}
                <span className={`font-tabular ${active ? 'text-white/85' : 'text-[#637381] dark:text-[#94A3B8]'}`}>
                  ({pill.count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="customer-sort-select"
            className="text-xs font-medium text-[#637381] dark:text-[#94A3B8] whitespace-nowrap"
          >
            Sắp xếp:
          </label>
          <select
            id="customer-sort-select"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as CustomerSort)}
            className={`min-h-[34px] px-2.5 py-1 text-[13px] rounded-md ${inputBase}`}
          >
            <option value="recent">Thuê gần nhất</option>
            <option value="collected">Tổng đã thu</option>
            <option value="name">Tên</option>
          </select>
        </div>
      </div>

      <div className="flex-1 grid grid-cols-12 gap-3.5 min-h-0 overflow-hidden">
        <div className="col-span-12 lg:col-span-6 haravan-card rounded-lg overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-[#F9FAFB] dark:bg-[#1E293B] border-b border-[#DFE3E8] dark:border-[#2D3748] text-xs font-medium text-[#637381] dark:text-[#94A3B8]">
              <tr>
                <th className="py-3 px-4 font-medium">Khách</th>
                <th className="py-3 px-3 font-medium">Đang thuê / Lần cuối</th>
                <th className="py-3 px-3 text-right font-medium">Còn nợ</th>
                <th className="py-3 px-3 text-right font-medium">Tổng đã thu</th>
                <th className="py-3 px-4 text-center font-medium">CCCD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748] text-sm">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-12 px-4 text-center text-sm text-[#637381] dark:text-[#94A3B8]"
                  >
                    Không tìm thấy khách hàng phù hợp.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((c) => {
                  const m = customerMetricsMap.get(c.id);
                  const rentingCount = m?.rentingOrders.length ?? 0;
                  const debt = m?.debt ?? 0;
                  const totalCollected = m?.totalCollected ?? 0;
                  const lastPickup = m?.lastPickup ?? '';
                  const isSelected = selectedCustomer?.id === c.id;
                  return (
                    <tr
                      key={c.id}
                      tabIndex={0}
                      onClick={() => handleSelectCustomer(c.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectCustomer(c.id);
                        }
                      }}
                      className={`cursor-pointer transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#0066FF] ${
                        isSelected
                          ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/15'
                          : 'hover:bg-[#F9FAFB] dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                          {c.name}
                        </div>
                        <div className="text-[12.5px] font-tabular font-normal text-[#637381] dark:text-[#94A3B8] mt-0.5">
                          {c.phone || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[12.5px]">
                        {rentingCount > 0 ? (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 font-medium rounded border ${getTagToneClass(
                              'blue'
                            )}`}
                          >
                            Đang thuê {rentingCount} đơn
                          </span>
                        ) : lastPickup ? (
                          <span className="font-tabular text-[#454F5B] dark:text-[#CBD5E1]">
                            {formatDateVn(lastPickup)}
                          </span>
                        ) : (
                          <span className="text-[#919EAB] dark:text-[#64748B]">
                            Chưa thuê
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-tabular text-[13px]">
                        {debt > 0 ? (
                          <span className="font-semibold text-[#92400E] dark:text-amber-300">
                            {formatVnd(debt)}
                          </span>
                        ) : (
                          <span className="text-[#919EAB] dark:text-[#64748B]">0 ₫</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9] text-[13px]">
                        {formatVnd(totalCollected)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          title={c.cccdImage ? 'Đã có ảnh CCCD' : 'Chưa có ảnh CCCD'}
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-full ${
                            c.cccdImage
                              ? 'bg-[#E6F6F0] text-[#007B55] dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'bg-[#F4F6F8] text-[#919EAB] dark:bg-white/[0.06] dark:text-[#64748B]'
                          }`}
                        >
                          <Camera className="w-3.5 h-3.5" />
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="col-span-12 lg:col-span-6 overflow-y-auto pr-0.5">
          {!selectedCustomer ? (
            <div className="h-full haravan-card rounded-lg flex items-center justify-center text-sm text-[#637381] dark:text-[#94A3B8]">
              Chọn khách hàng để xem hồ sơ chi tiết.
            </div>
          ) : (
            <div className="haravan-card rounded-lg p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DFE3E8] dark:border-[#2D3748] pb-4">
                <div className="min-w-0">
                  <h2 className="text-[19px] font-semibold tracking-tight text-[#212B36] dark:text-[#F1F5F9]">
                    {selectedCustomer.name}
                  </h2>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <span className="text-[13px] font-tabular text-[#454F5B] dark:text-[#CBD5E1]">
                      {selectedCustomer.phone || 'Chưa có SĐT'}
                    </span>
                    {selectedCustomer.phone && (
                      <button
                        type="button"
                        onClick={() => handleCopyPhone(selectedCustomer.phone)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium btn-haravan-secondary rounded cursor-pointer"
                      >
                        {copiedPhone ? (
                          <>
                            <Check weight="bold" className="w-3 h-3 text-[#007B55]" />
                            Đã chép
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Sao chép
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onCreateOrderForCustomer && (
                    <button
                      type="button"
                      onClick={() => onCreateOrderForCustomer(selectedCustomer.id)}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      Tạo đơn thuê
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCustomer(selectedCustomer);
                      setIsModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <PencilSimple className="w-3.5 h-3.5 text-[#0066FF] dark:text-[#60A5FA]" />
                    Sửa
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="haravan-subtle rounded-lg p-3">
                  <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Số lần thuê</div>
                  <div className="text-[16px] font-semibold font-tabular text-[#212B36] dark:text-[#F1F5F9] mt-1">
                    {selectedMetrics.rentalCount}
                  </div>
                </div>
                <div className="haravan-subtle rounded-lg p-3">
                  <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Tổng đã thu</div>
                  <div className="text-[16px] font-semibold font-tabular text-[#007B55] dark:text-emerald-400 mt-1">
                    {formatVnd(selectedMetrics.totalCollected)}
                  </div>
                </div>
                <div className="haravan-subtle rounded-lg p-3">
                  <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Lần cuối</div>
                  <div className="text-[15px] font-semibold font-tabular text-[#212B36] dark:text-[#F1F5F9] mt-1">
                    {selectedMetrics.lastPickup ? formatDateVn(selectedMetrics.lastPickup) : '—'}
                  </div>
                </div>
                <div className="haravan-subtle rounded-lg p-3">
                  <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Còn nợ</div>
                  <div
                    className={`text-[16px] font-semibold font-tabular mt-1 ${
                      selectedMetrics.debt > 0
                        ? 'text-[#92400E] dark:text-amber-300'
                        : 'text-[#212B36] dark:text-[#F1F5F9]'
                    }`}
                  >
                    {formatVnd(selectedMetrics.debt)}
                  </div>
                </div>
              </div>

              {selectedMetrics.rentingOrders.length > 0 && (
                <div className="rounded-lg border border-[#C5DCFF] dark:border-[#0066FF]/35 bg-[#EEF4FF]/70 dark:bg-[#0066FF]/12 p-3.5 space-y-2">
                  <div className="text-[13px] font-semibold text-[#0052CC] dark:text-[#60A5FA]">
                    Đang thuê ({selectedMetrics.rentingOrders.length})
                  </div>
                  <div className="space-y-1.5">
                    {selectedMetrics.rentingOrders.map((o) => (
                      <div
                        key={o.id}
                        className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#18202C] rounded-md px-3 py-2 text-[13px] border border-[#DFE3E8] dark:border-[#2D3748]"
                      >
                        <div className="min-w-0">
                          <span className="font-tabular font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                            {o.orderNumber}
                          </span>
                          <span className="text-[#454F5B] dark:text-[#CBD5E1] ml-2">
                            {formatOrderItemsPreview(o)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 font-tabular text-xs">
                          <span className="text-[#637381] dark:text-[#94A3B8]">
                            Trả {formatDateVn(o.returnDate)}
                          </span>
                          {o.remainingAmount > 0 && (
                            <span className="font-medium text-[#92400E] dark:text-amber-300">
                              Còn thiếu {formatVnd(o.remainingAmount)}
                            </span>
                          )}
                          {onOpenOrderInOrders && (
                            <button
                              type="button"
                              onClick={() => onOpenOrderInOrders(o.id)}
                              className="font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                            >
                              Mở trong Đơn hàng
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="haravan-subtle rounded-lg p-3.5 space-y-3 text-[13px]">
                <div className="font-semibold text-[#212B36] dark:text-[#F1F5F9]">Hồ sơ</div>

                {selectedCustomer.cccdImage && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[#007B55] dark:text-emerald-300">
                      Đã có ảnh CCCD, không cần chụp lại
                    </div>
                    <img
                      src={selectedCustomer.cccdImage}
                      alt={`CCCD ${selectedCustomer.name}`}
                      onClick={() => setZoomImage(selectedCustomer.cccdImage!)}
                      className="w-full max-h-40 object-contain rounded-md bg-white dark:bg-black/30 border border-[#DFE3E8] dark:border-[#2D3748] cursor-zoom-in"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Số CCCD</div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                        {selectedCustomer.cccd
                          ? showFullCccd
                            ? selectedCustomer.cccd
                            : maskCccd(selectedCustomer.cccd)
                          : 'Chưa lưu'}
                      </span>
                      {selectedCustomer.cccd && (
                        <button
                          type="button"
                          onClick={() => setShowFullCccd((v) => !v)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                        >
                          {showFullCccd ? (
                            <>
                              <EyeSlash className="w-3 h-3" />
                              Ẩn
                            </>
                          ) : (
                            <>
                              <Eye className="w-3 h-3" />
                              Hiện
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#637381] dark:text-[#94A3B8]">Địa chỉ</div>
                    <div className="text-[#212B36] dark:text-[#F1F5F9] mt-0.5">
                      {selectedCustomer.address || 'Chưa cập nhật'}
                    </div>
                  </div>
                </div>

                <div className="rounded-md bg-white dark:bg-[#18202C] border border-[#DFE3E8] dark:border-[#2D3748] p-3">
                  <div className="text-xs font-medium text-[#637381] dark:text-[#94A3B8]">
                    Số đo và ghi chú
                  </div>
                  <div className="text-[13.5px] font-medium text-[#212B36] dark:text-[#F1F5F9] mt-1">
                    {selectedCustomer.measurementsNote || 'Chưa ghi chú số đo'}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                    Lịch sử đơn ({selectedCustomerOrders.length})
                  </h3>
                  {selectedCustomerOrders.length > 0 && (
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'all', label: 'Tất cả' },
                          { id: 'renting', label: 'Đang thuê' },
                          { id: 'returned', label: 'Đã trả' },
                          { id: 'cancelled', label: 'Đã hủy' },
                        ] as { id: HistoryFilter; label: string }[]
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setHistoryFilter(tab.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer transition-colors ${
                            historyFilter === tab.id
                              ? 'bg-[#0066FF] text-white'
                              : 'bg-[#F4F6F8] dark:bg-white/[0.06] text-[#454F5B] dark:text-[#CBD5E1]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {selectedCustomerOrders.length === 0 ? (
                  <div className="haravan-subtle rounded-lg py-8 px-4 text-center space-y-3">
                    <p className="text-sm text-[#637381] dark:text-[#94A3B8]">
                      Chưa thuê lần nào
                    </p>
                    {onCreateOrderForCustomer && (
                      <button
                        type="button"
                        onClick={() => onCreateOrderForCustomer(selectedCustomer.id)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-4 py-1.5 text-[13px] font-medium btn-haravan-primary rounded-md cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        Tạo đơn thuê
                      </button>
                    )}
                  </div>
                ) : filteredHistoryOrders.length === 0 ? (
                  <div className="haravan-subtle rounded-lg py-6 px-4 text-center text-xs text-[#637381] dark:text-[#94A3B8]">
                    Không có đơn nào trong mục này.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredHistoryOrders.map((o) => {
                      const st = getOrderStatusInfo(o);
                      const isExpanded = expandedOrderId === o.id;
                      return (
                        <div
                          key={o.id}
                          className="haravan-subtle rounded-lg overflow-hidden transition-all"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedOrderId((cur) => (cur === o.id ? null : o.id))
                            }
                            className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/60 dark:hover:bg-white/[0.04] cursor-pointer transition-colors"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              {isExpanded ? (
                                <CaretDown weight="bold" className="w-4 h-4 shrink-0 text-[#637381]" />
                              ) : (
                                <CaretRight weight="bold" className="w-4 h-4 shrink-0 text-[#637381]" />
                              )}
                              <div className="min-w-0">
                                <div className="text-[13px] text-[#212B36] dark:text-[#F1F5F9] truncate">
                                  <span className="font-tabular font-medium">
                                    {formatDateVn(o.pickupDate)}
                                  </span>
                                  <span className="text-[#919EAB] mx-1.5">·</span>
                                  <span>{formatOrderItemsPreview(o)}</span>
                                </div>
                                <div className="text-xs font-tabular text-[#637381] dark:text-[#94A3B8] mt-0.5">
                                  đã thu thực{' '}
                                  {formatVnd(
                                    Math.max(0, o.paidAmount - (o.refundedAmount || 0))
                                  )}{' '}
                                  / tổng {formatVnd(o.totalAmount)}
                                  {(o.refundedAmount || 0) > 0
                                    ? ` · đã hoàn ${formatVnd(o.refundedAmount || 0)}`
                                    : ''}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border shrink-0 ${getTagToneClass(
                                st.tone
                              )}`}
                            >
                              {st.label}
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="px-4 pb-4 pt-3 border-t border-[#DFE3E8] dark:border-[#2D3748] bg-white dark:bg-[#18202C] space-y-3">
                              {onOpenOrderInOrders && (
                                <div className="flex justify-end">
                                  <button
                                    type="button"
                                    onClick={() => onOpenOrderInOrders(o.id)}
                                    className="text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                                  >
                                    Mở trong Đơn hàng →
                                  </button>
                                </div>
                              )}
                              <OrderDetailPanel
                                order={o}
                                cashTransactions={store.cashTransactions}
                                units={store.units}
                                readOnly
                                onPrintReceipt={setReceiptOrder}
                                compact
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {isModalOpen && (
        <QuickCustomerModal
          initialCustomer={editingCustomer}
          existingCustomers={store.customers}
          onSelectExistingCustomer={(existing) => {
            handleSelectCustomer(existing.id);
            setIsModalOpen(false);
          }}
          onClose={() => setIsModalOpen(false)}
          onSave={(c) => {
            if (editingCustomer) {
              onUpdateCustomer(c);
            } else {
              onAddCustomer(c);
            }
            handleSelectCustomer(c.id);
            setIsModalOpen(false);
          }}
        />
      )}

      {receiptOrder && (
        <ReceiptModal
          order={receiptOrder}
          settings={store.settings}
          onClose={() => setReceiptOrder(null)}
        />
      )}

      {zoomImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setZoomImage(null)}
        >
          <div
            className="haravan-card rounded-lg p-4 max-w-lg w-full space-y-3 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-sm font-medium text-[#212B36] dark:text-[#F1F5F9]">
              <span>Ảnh CCCD</span>
              <button
                type="button"
                onClick={() => setZoomImage(null)}
                aria-label="Đóng"
                className="w-9 h-9 inline-flex items-center justify-center text-[#454F5B] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/10 rounded-md cursor-pointer"
              >
                <X weight="bold" className="w-4 h-4" />
              </button>
            </div>
            <img
              src={zoomImage}
              alt="Ảnh CCCD phóng to"
              className="w-full max-h-[70vh] object-contain rounded-md bg-[#F4F6F8] dark:bg-white/[0.04]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
