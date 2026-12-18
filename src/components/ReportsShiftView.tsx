import { useMemo, useState } from 'react';
import {
  CaretDown,
  CaretLeft,
  CaretRight,
  DownloadSimple,
  LockKey,
  LockKeyOpen,
} from '@phosphor-icons/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CashShift,
  CashTransaction,
  PaymentMethod,
  PosStoreData,
} from '../types/pos';
import { calculateShiftCashMetrics } from '../utils/availability';
import {
  addDaysIso,
  formatDateTimeVn,
  formatDateTimeWeekdayVn,
  formatDateVn,
  formatShortWeekdayDateVn,
  formatTimeHmVn,
  formatVnd,
  formatWeekdayDateVn,
  getOrderStatusInfo,
  getPaymentMethodLabel,
  getPaymentStatusInfo,
  getTodayIso,
  toLocalIsoDate,
} from '../utils/format';
import {
  getCashTransactionLabel,
  getOrderBaseTotal,
  getOrderHeldSecurityDeposit,
  getShiftCancelAndRefundRows,
  normalizeCashLedger,
} from '../utils/ledger';

type ReportPeriod = 'day' | 'week' | 'month' | 'custom';

interface ReportsShiftViewProps {
  store: PosStoreData;
  activeShift: CashShift | null;
  onOpenShiftClick: () => void;
  onCloseShiftClick: () => void;
}

function getTagToneClass(tone: 'emerald' | 'amber' | 'blue' | 'red' | 'slate') {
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

function formatCompactVndAxis(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    const m = value / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}tr`;
  }
  if (abs >= 1_000) {
    return `${Math.round(value / 1_000)}k`;
  }
  return String(Math.round(value));
}

function getMondayIsoOfWeek(baseIso: string, weekOffset: number): string {
  const d = new Date(`${baseIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return baseIso;
  const day = d.getDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday + weekOffset * 7);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

interface WeeklyBarPoint {
  iso: string;
  shortLabel: string;
  weekdayName: string;
  fullLabel: string;
  revenue: number;
  revenueRaw: number;
  collected: number;
  collectedRaw: number;
  ordersCount: number;
  isToday: boolean;
}

function WeeklyRevenueTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: WeeklyBarPoint }[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-[#1E2430] text-white rounded-md px-3.5 py-2.5 text-xs border border-[#2D3748] shadow-lg space-y-1.5 min-w-[215px]">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-1.5">
        <span className="font-medium text-slate-100">{point.fullLabel}</span>
        <span className="font-tabular text-slate-300">{point.ordersCount} đơn mới</span>
      </div>
      <div className="flex items-center justify-between gap-3 font-tabular">
        <span className="inline-flex items-center gap-1.5 text-slate-300">
          <span className="w-2 h-2 rounded-xs bg-[#0066FF]" />
          Doanh thu thuần
        </span>
        <span className="font-semibold text-white">{formatVnd(point.revenueRaw)}</span>
      </div>
      <div className="flex items-center justify-between gap-3 font-tabular">
        <span className="inline-flex items-center gap-1.5 text-slate-300">
          <span className="w-2 h-2 rounded-xs bg-[#10B981]" />
          Thực thu trong ngày
        </span>
        <span className="font-semibold text-emerald-300">
          {formatVnd(point.collectedRaw)}
        </span>
      </div>
    </div>
  );
}

export function ReportsShiftView({
  store,
  activeShift,
  onOpenShiftClick,
  onCloseShiftClick,
}: ReportsShiftViewProps) {
  const today = getTodayIso();
  const [period, setPeriod] = useState<ReportPeriod>('day');
  const [customStart, setCustomStart] = useState<string>(addDaysIso(today, -6));
  const [customEnd, setCustomEnd] = useState<string>(today);
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [showDetails, setShowDetails] = useState(false);
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');

  const { startDate, endDate, periodLabel } = useMemo(() => {
    if (period === 'day') {
      return {
        startDate: today,
        endDate: today,
        periodLabel: `Hôm nay (${formatWeekdayDateVn(today)})`,
      };
    }
    if (period === 'week') {
      const start = addDaysIso(today, -6);
      return {
        startDate: start,
        endDate: today,
        periodLabel: `7 ngày (${formatWeekdayDateVn(start)} → ${formatWeekdayDateVn(today)})`,
      };
    }
    if (period === 'month') {
      const monthStart = `${today.slice(0, 7)}-01`;
      return {
        startDate: monthStart,
        endDate: today,
        periodLabel: `Tháng ${today.slice(5, 7)}/${today.slice(0, 4)}`,
      };
    }
    return {
      startDate: customStart,
      endDate: customEnd,
      periodLabel: `${formatWeekdayDateVn(customStart)} → ${formatWeekdayDateVn(customEnd)}`,
    };
  }, [period, today, customStart, customEnd]);

  const ledger = useMemo(
    () => normalizeCashLedger(store.orders, store.cashTransactions),
    [store.orders, store.cashTransactions]
  );

  const reportData = useMemo(() => {
    const ordersInPeriod = store.orders.filter((o) => {
      const createdDay = toLocalIsoDate(o.createdAt);
      return createdDay >= startDate && createdDay <= endDate;
    });

    const activeOrdersInPeriod = ordersInPeriod.filter((o) => o.status !== 'cancelled');

    let baseNewOrdersValue = 0;
    let feesAssessedInPeriod = 0;
    let cancelRetainedInPeriod = 0;
    let orderRefundsInPeriod = 0;
    let newOrdersPaidAmount = 0;
    let newOrdersRemainingAmount = 0;

    let cashflowRentalFeeIn = 0;
    let cashflowDepositIn = 0;
    let cashflowOut = 0;
    let cashflowOffsetInternal = 0;
    let txCountInPeriod = 0;

    let allActiveRemainingDebt = 0;
    let securityDepositHeld = 0;

    const txEventsInPeriod: CashTransaction[] = [];

    const methodNetTotals: Record<PaymentMethod, number> = {
      cash: 0,
      transfer: 0,
      card: 0,
      ewallet: 0,
    };

    const methodGrossInTotals: Record<PaymentMethod, number> = {
      cash: 0,
      transfer: 0,
      card: 0,
      ewallet: 0,
    };

    const productRentalCounts = new Map<
      string,
      { name: string; sku: string; qty: number; revenue: number }
    >();

    for (const o of store.orders) {
      if (o.status !== 'cancelled') {
        if (o.remainingAmount > 0) {
          allActiveRemainingDebt += o.remainingAmount;
        }
        securityDepositHeld += getOrderHeldSecurityDeposit(o);

        const extraFees = (o.lateFee || 0) + (o.damageFee || 0);
        if (extraFees > 0) {
          const feeDay = toLocalIsoDate(o.feeAssessedAt || o.actualReturnedAt || o.createdAt);
          if (feeDay >= startDate && feeDay <= endDate) {
            feesAssessedInPeriod += extraFees;
          }
        }
      } else {
        const cancelForfeit =
          (o.cancelRetainedAmount || 0) + (o.depositForfeitedAmount || 0);
        if (cancelForfeit > 0) {
          const cancelDay = toLocalIsoDate(o.cancelledAt || o.createdAt);
          if (cancelDay >= startDate && cancelDay <= endDate) {
            cancelRetainedInPeriod += cancelForfeit;
          }
        }
      }
    }

    for (const tx of ledger) {
      const txDay = toLocalIsoDate(tx.timestamp);
      if (txDay >= startDate && txDay <= endDate) {
        txEventsInPeriod.push(tx);
        txCountInPeriod += 1;

        if (tx.direction === 'internal') {
          cashflowOffsetInternal += tx.amount;
        } else if (tx.direction === 'in') {
          methodNetTotals[tx.method] += tx.amount;
          methodGrossInTotals[tx.method] += tx.amount;
          if (tx.type === 'deposit_in') {
            cashflowDepositIn += tx.amount;
          } else {
            cashflowRentalFeeIn += tx.amount;
          }
        } else {
          methodNetTotals[tx.method] -= tx.amount;
          cashflowOut += tx.amount;
          if (tx.type === 'order_refund') {
            orderRefundsInPeriod += tx.amount;
          }
        }
      }
    }

    txEventsInPeriod.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    for (const o of activeOrdersInPeriod) {
      baseNewOrdersValue += getOrderBaseTotal(o);
      newOrdersPaidAmount += o.paidAmount;
      newOrdersRemainingAmount += o.remainingAmount;
      for (const item of o.items) {
        const cur = productRentalCounts.get(item.productId) ?? {
          name: item.name,
          sku: item.sku,
          qty: 0,
          revenue: 0,
        };
        cur.qty += item.quantity;
        cur.revenue += item.unitPrice * item.quantity;
        productRentalCounts.set(item.productId, cur);
      }
    }

    const totalEarnedRevenueInPeriod =
      baseNewOrdersValue +
      feesAssessedInPeriod +
      cancelRetainedInPeriod -
      orderRefundsInPeriod;
    const netCashflowInPeriod = cashflowRentalFeeIn + cashflowDepositIn - cashflowOut;
    const totalGrossInInPeriod = cashflowRentalFeeIn + cashflowDepositIn;

    const topProducts = Array.from(productRentalCounts.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    return {
      ordersInPeriod,
      txEventsInPeriod,
      activeOrdersCount: activeOrdersInPeriod.length,
      baseNewOrdersValue,
      feesAssessedInPeriod,
      cancelRetainedInPeriod,
      orderRefundsInPeriod,
      totalEarnedRevenueInPeriod,
      newOrdersPaidAmount,
      newOrdersRemainingAmount,
      cashflowRentalFeeIn,
      cashflowDepositIn,
      cashflowOut,
      cashflowOffsetInternal,
      netCashflowInPeriod,
      totalGrossInInPeriod,
      txCountInPeriod,
      allActiveRemainingDebt,
      securityDepositHeld,
      methodNetTotals,
      methodGrossInTotals,
      topProducts,
    };
  }, [store.orders, ledger, startDate, endDate]);

  const weeklyChartData = useMemo(() => {
    const mondayIso = getMondayIsoOfWeek(today, weekOffset);
    const sundayIso = addDaysIso(mondayIso, 6);
    const weekdayLabels = [
      'Thứ 2',
      'Thứ 3',
      'Thứ 4',
      'Thứ 5',
      'Thứ 6',
      'Thứ 7',
      'Chủ nhật',
    ];
    const series: WeeklyBarPoint[] = [];

    for (let i = 0; i < 7; i++) {
      const d = addDaysIso(mondayIso, i);
      let dayNetCash = 0;
      let dayEarnedRev = 0;
      let dayOrders = 0;

      for (const o of store.orders) {
        if (o.status !== 'cancelled') {
          if (toLocalIsoDate(o.createdAt) === d) {
            dayEarnedRev += getOrderBaseTotal(o);
            dayOrders += 1;
          }
          const extraFees = (o.lateFee || 0) + (o.damageFee || 0);
          if (
            extraFees > 0 &&
            toLocalIsoDate(o.feeAssessedAt || o.actualReturnedAt || o.createdAt) === d
          ) {
            dayEarnedRev += extraFees;
          }
        } else {
          const cancelForfeit =
            (o.cancelRetainedAmount || 0) + (o.depositForfeitedAmount || 0);
          if (
            cancelForfeit > 0 &&
            toLocalIsoDate(o.cancelledAt || o.createdAt) === d
          ) {
            dayEarnedRev += cancelForfeit;
          }
        }
      }

      for (const tx of ledger) {
        if (toLocalIsoDate(tx.timestamp) === d) {
          if (tx.direction === 'in') dayNetCash += tx.amount;
          else if (tx.direction === 'out') dayNetCash -= tx.amount;
          if (tx.type === 'order_refund') {
            dayEarnedRev -= tx.amount;
          }
        }
      }

      const shortWeekday = formatShortWeekdayDateVn(d);
      series.push({
        iso: d,
        shortLabel: shortWeekday,
        weekdayName: weekdayLabels[i] ?? shortWeekday,
        fullLabel: formatWeekdayDateVn(d),
        revenue: Math.max(0, dayEarnedRev),
        revenueRaw: dayEarnedRev,
        collected: Math.max(0, dayNetCash),
        collectedRaw: dayNetCash,
        ordersCount: dayOrders,
        isToday: d === today,
      });
    }

    const totalRevenue = series.reduce((sum, item) => sum + item.revenueRaw, 0);
    const totalCollected = series.reduce((sum, item) => sum + item.collectedRaw, 0);
    const totalOrders = series.reduce((sum, item) => sum + item.ordersCount, 0);
    const peakDay =
      series.reduce<WeeklyBarPoint | null>(
        (best, cur) => (cur.revenueRaw > (best?.revenueRaw ?? 0) ? cur : best),
        null
      ) ?? null;

    return {
      mondayIso,
      sundayIso,
      series,
      totalRevenue,
      totalCollected,
      totalOrders,
      peakDay,
    };
  }, [store.orders, ledger, today, weekOffset]);

  const todayCollected = useMemo(() => {
    let total = 0;
    for (const tx of ledger) {
      if (toLocalIsoDate(tx.timestamp) === today) {
        if (tx.direction === 'in') total += tx.amount;
        else if (tx.direction === 'out') total -= tx.amount;
      }
    }
    return total;
  }, [ledger, today]);

  const activeShiftMetrics = useMemo(
    () =>
      activeShift
        ? calculateShiftCashMetrics(activeShift, store.orders, store.shifts, ledger)
        : null,
    [activeShift, store.orders, store.shifts, ledger]
  );

  const sortedShifts = useMemo(
    () => [...store.shifts].sort((a, b) => b.openedAt.localeCompare(a.openedAt)),
    [store.shifts]
  );

  const targetShift = useMemo(() => {
    if (selectedShiftId) {
      const found = sortedShifts.find((s) => s.id === selectedShiftId);
      if (found) return found;
    }
    return activeShift ?? sortedShifts[0] ?? null;
  }, [selectedShiftId, sortedShifts, activeShift]);

  const shiftCancelAndRefundRows = useMemo(
    () =>
      targetShift
        ? getShiftCancelAndRefundRows(targetShift, store.orders, store.shifts, ledger)
        : [],
    [targetShift, store.orders, store.shifts, ledger]
  );

  function handleExportCsv() {
    const headers = [
      'Ma don',
      'Thoi gian tao',
      'Khach hang',
      'SDT',
      'Ngay nhan',
      'Ngay tra',
      'Gia tri thue goc',
      'Phu phi tre/hu hong',
      'Ngay phat sinh phu phi',
      'Tong cong',
      'Da thu / Can tru',
      'Con thieu',
      'Trang thai don',
      'Trang thai thanh toan',
    ];
    const rows = reportData.ordersInPeriod.map((o) => [
      o.orderNumber,
      formatDateTimeVn(o.createdAt),
      o.customerName,
      o.customerPhone,
      formatWeekdayDateVn(o.pickupDate),
      formatWeekdayDateVn(o.returnDate),
      String(getOrderBaseTotal(o)),
      String((o.lateFee || 0) + (o.damageFee || 0)),
      o.feeAssessedAt ? formatDateTimeVn(o.feeAssessedAt) : '',
      String(o.totalAmount),
      String(o.paidAmount),
      String(o.remainingAmount),
      getOrderStatusInfo(o).label,
      getPaymentStatusInfo(o).label,
    ]);
    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
        .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bao-cao-aodai-emlua-${startDate}-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="h-screen overflow-y-auto p-4 space-y-3.5">
      <header className="haravan-card rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#212B36] dark:text-[#F1F5F9]">
            Báo cáo
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center border border-[#DFE3E8] dark:border-[#2D3748] bg-[#F9FAFB] dark:bg-[#1E293B] rounded-md p-0.5">
            {(
              [
                { id: 'day', label: 'Hôm nay' },
                { id: 'week', label: '7 ngày' },
                { id: 'month', label: 'Tháng này' },
                { id: 'custom', label: 'Tùy chọn' },
              ] as { id: ReportPeriod; label: string }[]
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`px-3 py-1.5 text-[13px] rounded cursor-pointer whitespace-nowrap transition-colors ${
                  period === p.id
                    ? 'bg-white dark:bg-[#0F141C] text-[#0066FF] dark:text-[#60A5FA] font-medium shadow-xs border border-[#DFE3E8] dark:border-[#2D3748]'
                    : 'text-[#637381] dark:text-[#94A3B8] font-normal hover:text-[#212B36] dark:hover:text-white border border-transparent'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="flex items-center gap-2 bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] rounded-md px-3 min-h-[36px] text-[13px] font-tabular text-[#212B36] dark:text-[#F1F5F9]">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="bg-transparent focus:outline-none"
              />
              <span className="text-[#919EAB]">→</span>
              <input
                type="date"
                value={customEnd}
                min={customStart}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="bg-transparent focus:outline-none"
              />
            </div>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
          >
            <DownloadSimple className="w-4 h-4" />
            Xuất CSV
          </button>
        </div>
      </header>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="haravan-card rounded-lg p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#637381] dark:text-[#94A3B8]">
              Tiền mặt trong két
            </span>
            {activeShift ? (
              <button
                type="button"
                onClick={onCloseShiftClick}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
              >
                <LockKey className="w-3 h-3" />
                Đóng ca
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenShiftClick}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
              >
                <LockKeyOpen className="w-3 h-3" />
                Mở ca
              </button>
            )}
          </div>
          <div className="font-tabular text-2xl font-semibold text-[#0066FF] dark:text-[#60A5FA]">
            {activeShift && activeShiftMetrics
              ? formatVnd(activeShiftMetrics.expectedClosingCash)
              : '—'}
          </div>
          <div className="text-xs text-[#637381] dark:text-[#94A3B8]">
            {activeShift
              ? `Ca của ${activeShift.staffName}`
              : 'Chưa mở ca'}
          </div>
        </div>

        <div className="haravan-card rounded-lg p-4 flex flex-col justify-between gap-2">
          <div className="text-[13px] font-medium text-[#637381] dark:text-[#94A3B8]">
            Thu hôm nay
          </div>
          <div className="font-tabular text-2xl font-semibold text-[#007B55] dark:text-emerald-400">
            {formatVnd(todayCollected)}
          </div>
          <div className="text-xs text-[#637381] dark:text-[#94A3B8]">
            {formatWeekdayDateVn(today)}
          </div>
        </div>

        <div className="haravan-card rounded-lg p-4 flex flex-col justify-between gap-2">
          <div className="text-[13px] font-medium text-[#637381] dark:text-[#94A3B8]">
            Khách còn nợ
          </div>
          <div className="font-tabular text-2xl font-semibold text-[#92400E] dark:text-amber-300">
            {formatVnd(reportData.allActiveRemainingDebt)}
          </div>
          <div className="text-xs text-[#637381] dark:text-[#94A3B8]">
            Đơn đang mở toàn tiệm
          </div>
        </div>

        <div className="haravan-card rounded-lg p-4 flex flex-col justify-between gap-2">
          <div className="text-[13px] font-medium text-[#637381] dark:text-[#94A3B8]">
            Cọc đang giữ
          </div>
          <div className="font-tabular text-2xl font-semibold text-[#212B36] dark:text-[#F1F5F9]">
            {formatVnd(reportData.securityDepositHeld)}
          </div>
          <div className="text-xs text-[#637381] dark:text-[#94A3B8]">
            Trả lại khi nhận đủ áo
          </div>
        </div>
      </div>

      {/* Weekly Revenue Bar Chart (Recharts) */}
      <div className="haravan-card rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
              Doanh thu theo ngày trong tuần
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#637381] dark:text-[#94A3B8] mt-1 font-tabular">
              <span>
                {formatDateVn(weeklyChartData.mondayIso)} →{' '}
                {formatDateVn(weeklyChartData.sundayIso)}
              </span>
              <span>·</span>
              <span>
                Tổng doanh thu tuần:{' '}
                <strong className="text-[#212B36] dark:text-[#F1F5F9]">
                  {formatVnd(weeklyChartData.totalRevenue)}
                </strong>
              </span>
              <span>·</span>
              <span>{weeklyChartData.totalOrders} đơn mới</span>
              {weeklyChartData.peakDay && weeklyChartData.peakDay.revenueRaw > 0 && (
                <>
                  <span>·</span>
                  <span className="text-[#0066FF] dark:text-[#60A5FA] font-medium">
                    Cao nhất: {weeklyChartData.peakDay.weekdayName} (
                    {formatVnd(weeklyChartData.peakDay.revenueRaw)})
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWeekOffset((w) => w - 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
            >
              <CaretLeft weight="bold" className="w-3.5 h-3.5" />
              Tuần trước
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset(0)}
              disabled={weekOffset === 0}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap border transition-colors ${
                weekOffset === 0
                  ? 'bg-[#EEF4FF] text-[#0052CC] border-[#C5DCFF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA] dark:border-[#0066FF]/40 cursor-default'
                  : 'btn-haravan-secondary cursor-pointer'
              }`}
            >
              Tuần này
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset((w) => Math.min(0, w + 1))}
              disabled={weekOffset >= 0}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium btn-haravan-secondary rounded-md whitespace-nowrap ${
                weekOffset >= 0 ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              Tuần sau
              <CaretRight weight="bold" className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="w-full min-w-0 h-[270px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={weeklyChartData.series}
              margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
              barGap={6}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#DFE3E8"
                strokeOpacity={0.65}
              />
              <XAxis
                dataKey="shortLabel"
                axisLine={{ stroke: '#DFE3E8' }}
                tickLine={false}
                tick={{ fill: '#637381', fontSize: 12 }}
                dy={6}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickFormatter={formatCompactVndAxis}
                tick={{ fill: '#637381', fontSize: 12 }}
                width={52}
              />
              <Tooltip
                cursor={{ fill: 'rgba(0, 102, 255, 0.06)' }}
                content={<WeeklyRevenueTooltip />}
              />
              <Legend
                verticalAlign="top"
                align="left"
                iconType="square"
                iconSize={10}
                wrapperStyle={{ fontSize: '12px', paddingBottom: '12px' }}
              />
              <Bar
                dataKey="revenue"
                name="Doanh thu thuần (đơn + phụ phí − hoàn tiền)"
                fill="#0066FF"
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
              <Bar
                dataKey="collected"
                name="Thực thu ròng trong ngày"
                fill="#10B981"
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Hủy và hoàn trong ca */}
      <div className="haravan-card rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#DFE3E8] dark:border-[#2D3748] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
              Hủy và hoàn trong ca ({shiftCancelAndRefundRows.length})
            </h2>
            {targetShift && (
              <p className="text-xs text-[#637381] dark:text-[#94A3B8] mt-0.5 font-tabular">
                Ca của {targetShift.staffName} · {formatDateVn(targetShift.date)} (
                {targetShift.status === 'open' ? 'Đang mở' : 'Đã đóng'})
              </p>
            )}
          </div>
          {sortedShifts.length > 1 && (
            <select
              aria-label="Chọn ca để xem hủy và hoàn"
              value={targetShift?.id ?? ''}
              onChange={(e) => setSelectedShiftId(e.target.value)}
              className="min-h-[34px] px-2.5 py-1 text-xs rounded-md bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9]"
            >
              {sortedShifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatDateVn(s.date)} · {s.staffName} (
                  {s.status === 'open' ? 'Đang mở' : 'Đã đóng'})
                </option>
              ))}
            </select>
          )}
        </div>

        {!targetShift ? (
          <div className="p-8 text-center text-sm text-[#637381] dark:text-[#94A3B8]">
            Chưa có dữ liệu ca làm việc.
          </div>
        ) : shiftCancelAndRefundRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#637381] dark:text-[#94A3B8]">
            Chưa có thao tác hủy đơn hoặc hoàn tiền nào trong ca này.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F9FAFB] dark:bg-[#1E293B] border-b border-[#DFE3E8] dark:border-[#2D3748] text-xs font-medium text-[#637381] dark:text-[#94A3B8]">
                <tr>
                  <th className="py-3 px-5 font-medium">Giờ</th>
                  <th className="py-3 px-4 font-medium">Người trực ca</th>
                  <th className="py-3 px-4 font-medium">Mã đơn</th>
                  <th className="py-3 px-4 font-medium">Việc</th>
                  <th className="py-3 px-4 text-right font-medium">Số tiền</th>
                  <th className="py-3 px-5 font-medium">Lý do</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748] text-[13px]">
                {shiftCancelAndRefundRows.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-[#F9FAFB] dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="py-3 px-5 font-tabular text-[#454F5B] dark:text-[#CBD5E1] whitespace-nowrap">
                      {formatTimeHmVn(row.at)}
                    </td>
                    <td className="py-3 px-4 text-[#212B36] dark:text-[#F1F5F9] whitespace-nowrap">
                      {row.staffName}
                    </td>
                    <td className="py-3 px-4 font-tabular font-medium text-[#0066FF] dark:text-[#60A5FA] whitespace-nowrap">
                      {row.orderNumber}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 text-[11.5px] font-medium rounded border ${getTagToneClass(
                          row.action === 'Hủy đơn' ? 'red' : 'blue'
                        )}`}
                      >
                        {row.action}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-tabular font-semibold text-[#B72136] dark:text-rose-400 whitespace-nowrap">
                      {formatVnd(row.amount)}
                      {row.retainedAmount > 0 && (
                        <span className="block text-[11px] font-normal text-[#637381] dark:text-[#94A3B8]">
                          Tiệm giữ {formatVnd(row.retainedAmount)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-[#454F5B] dark:text-[#CBD5E1]">
                      {row.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Collapsible Details Toggle */}
      <div className="haravan-card rounded-lg px-4 py-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          aria-expanded={showDetails}
          className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9] cursor-pointer"
        >
          {showDetails ? (
            <CaretDown weight="bold" className="w-4 h-4 text-[#637381]" />
          ) : (
            <CaretRight weight="bold" className="w-4 h-4 text-[#637381]" />
          )}
          Chi tiết
        </button>
        <span className="text-xs text-[#637381] dark:text-[#94A3B8] font-tabular">
          {periodLabel}
        </span>
      </div>

      {showDetails && (
        <div className="w-full space-y-3.5">
          {/* Financial Summary Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 items-stretch">
            {/* Card 1: Net Cash Flow in Session (Ledger-driven) */}
            <div className="bg-[#0066FF] text-white border border-[#0052CC] rounded-lg p-5 shadow-xs space-y-3">
              <div>
                <div className="text-[13px] text-blue-100 font-medium">
                  Sổ quỹ · Dòng tiền thực tế trong phiên
                </div>
                <div className="text-[11.5px] text-blue-100/85 mt-0.5">
                  Tổng Thu - Hoàn trong khoảng thời gian ({reportData.txCountInPeriod} bút toán)
                </div>
              </div>
              <div className="font-tabular text-2xl font-semibold tracking-tight">
                {formatVnd(reportData.netCashflowInPeriod)}
              </div>
              <div className="pt-2.5 border-t border-white/20 space-y-1.5 text-[12px] font-tabular">
                <div className="flex items-center justify-between text-blue-50">
                  <span>+ Thu tiền thuê &amp; phụ phí:</span>
                  <span className="font-medium">
                    +{formatVnd(reportData.cashflowRentalFeeIn)}
                  </span>
                </div>
                {reportData.cashflowDepositIn > 0 && (
                  <div className="flex items-center justify-between text-blue-50">
                    <span>+ Nhận tiền cọc:</span>
                    <span className="font-medium">
                      +{formatVnd(reportData.cashflowDepositIn)}
                    </span>
                  </div>
                )}
                {reportData.cashflowOut > 0 && (
                  <div className="flex items-center justify-between text-rose-100">
                    <span>- Trả cọc &amp; hoàn tiền:</span>
                    <span className="font-medium">
                      -{formatVnd(reportData.cashflowOut)}
                    </span>
                  </div>
                )}
                {reportData.cashflowOffsetInternal > 0 && (
                  <div className="flex items-center justify-between text-blue-100/90">
                    <span>⇄ Trừ từ tiền cọc (nội bộ):</span>
                    <span className="font-medium">
                      {formatVnd(reportData.cashflowOffsetInternal)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Earned Revenue in Period */}
            <div className="bg-[#1E2430] text-white border border-[#2D3748] rounded-lg p-5 shadow-xs space-y-3">
              <div>
                <div className="text-[13px] text-slate-200 font-medium">
                  Doanh thu thuần đúng ngày ({reportData.activeOrdersCount} đơn mới)
                </div>
                <div className="text-[11.5px] text-slate-400 mt-0.5">
                  Đơn gốc + phụ phí ngày trả + phí hủy − hoàn tiền
                </div>
              </div>
              <div className="font-tabular text-2xl font-semibold tracking-tight">
                {formatVnd(reportData.totalEarnedRevenueInPeriod)}
              </div>
              <div className="pt-2.5 border-t border-white/15 space-y-1.5 text-[12px] font-tabular">
                <div className="flex items-center justify-between text-slate-200">
                  <span>Giá trị thuê gốc đơn mới:</span>
                  <span className="font-medium">
                    {formatVnd(reportData.baseNewOrdersValue)}
                  </span>
                </div>
                {reportData.feesAssessedInPeriod > 0 && (
                  <div className="flex items-center justify-between text-amber-300">
                    <span>Phụ phí trễ / hư hỏng phát sinh:</span>
                    <span className="font-medium">
                      +{formatVnd(reportData.feesAssessedInPeriod)}
                    </span>
                  </div>
                )}
                {reportData.cancelRetainedInPeriod > 0 && (
                  <div className="flex items-center justify-between text-emerald-300">
                    <span>Phí hủy đơn tiệm giữ:</span>
                    <span className="font-medium">
                      +{formatVnd(reportData.cancelRetainedInPeriod)}
                    </span>
                  </div>
                )}
                {reportData.orderRefundsInPeriod > 0 && (
                  <div className="flex items-center justify-between text-rose-300">
                    <span>Hoàn tiền cho khách:</span>
                    <span className="font-medium">
                      -{formatVnd(reportData.orderRefundsInPeriod)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between text-slate-300 pt-1 border-t border-white/10">
                  <span>Đơn mới còn thiếu:</span>
                  <span className="font-medium">
                    {formatVnd(reportData.newOrdersRemainingAmount)}
                  </span>
                </div>
              </div>
            </div>

            {/* Card 3: Total Unpaid Debt & Held Security Deposits */}
            <div className="haravan-card rounded-lg p-5 space-y-3 flex flex-col justify-between">
              <div>
                <div className="text-[13px] text-[#454F5B] dark:text-[#CBD5E1] font-medium">
                  Khách còn nợ
                </div>
                <div className="text-[11.5px] text-[#637381] dark:text-[#94A3B8] mt-0.5">
                  Tổng tiền thuê chưa thu đủ của các đơn đang mở
                </div>
                <div className="mt-2 font-tabular text-2xl font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                  {formatVnd(reportData.allActiveRemainingDebt)}
                </div>
              </div>
              <div className="pt-3 border-t border-[#DFE3E8] dark:border-[#2D3748] space-y-1">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-[#454F5B] dark:text-[#CBD5E1] font-medium">
                    Cọc đang giữ:
                  </span>
                  <span className="font-tabular font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                    {formatVnd(reportData.securityDepositHeld)}
                  </span>
                </div>
                <div className="text-[11px] text-[#637381] dark:text-[#94A3B8]">
                  Trả lại cho khách khi nhận lại áo dài nguyên vẹn
                </div>
              </div>
            </div>
          </div>

          {/* 2-Column Middle Cards: Payment Methods & Top Rented */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="haravan-card rounded-lg p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2 border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
                <h3 className="text-[15px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                  Dòng tiền ròng theo hình thức
                </h3>
                <span className="text-[11.5px] font-normal text-[#637381] dark:text-[#94A3B8] truncate">
                  {period === 'day' ? formatWeekdayDateVn(today) : periodLabel}
                </span>
              </div>
              <div className="space-y-3 text-sm">
                {(['cash', 'transfer', 'card', 'ewallet'] as PaymentMethod[]).map((m) => {
                  const netAmt = reportData.methodNetTotals[m];
                  const grossIn = reportData.methodGrossInTotals[m];
                  const pct =
                    reportData.totalGrossInInPeriod > 0
                      ? Math.round((grossIn / reportData.totalGrossInInPeriod) * 100)
                      : 0;
                  return (
                    <div key={m} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="text-[#454F5B] dark:text-[#CBD5E1] font-normal">
                          {getPaymentMethodLabel(m)}
                        </span>
                        <span className="font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9]">
                          {formatVnd(netAmt)}{' '}
                          <span className="text-xs text-[#637381] dark:text-[#94A3B8] font-normal">
                            ({pct}% thu)
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded bg-[#DFE3E8] dark:bg-[#2D3748] overflow-hidden">
                        <div
                          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                          className="h-full rounded bg-[#0066FF] dark:bg-[#3B82F6]"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="haravan-card rounded-lg p-5 space-y-3.5">
              <h3 className="text-[15px] font-semibold text-[#212B36] dark:text-[#F1F5F9] border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
                Mẫu áo dài được thuê nhiều
              </h3>
              {reportData.topProducts.length === 0 ? (
                <p className="text-sm text-[#637381] dark:text-[#94A3B8]">
                  Chưa có lượt thuê mới trong phiên bán hàng này.
                </p>
              ) : (
                <div className="space-y-3 text-sm">
                  {reportData.topProducts.map((tp, idx) => (
                    <div key={tp.sku} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-md bg-[#EEF4FF] dark:bg-[#0066FF]/20 text-[#0066FF] dark:text-[#60A5FA] font-tabular text-xs font-semibold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="truncate text-[#212B36] dark:text-[#F1F5F9] font-normal text-[13.5px]">
                          {tp.name}
                        </span>
                      </div>
                      <span className="font-tabular text-[13px] font-normal text-[#637381] dark:text-[#94A3B8] shrink-0">
                        {tp.qty} lượt
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Immutable Cash Transactions Ledger */}
          <div className="haravan-card rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#DFE3E8] dark:border-[#2D3748] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                  Sổ cái dòng tiền ({reportData.txEventsInPeriod.length})
                </h2>
                <p className="text-xs text-[#637381] dark:text-[#94A3B8] mt-0.5">
                  Từ {formatWeekdayDateVn(startDate)} đến {formatWeekdayDateVn(endDate)}
                </p>
              </div>
            </div>
            {reportData.txEventsInPeriod.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#637381] dark:text-[#94A3B8]">
                Chưa có giao dịch dòng tiền nào trong khoảng thời gian này.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#F9FAFB] dark:bg-[#1E293B] border-b border-[#DFE3E8] dark:border-[#2D3748] text-xs font-medium text-[#637381] dark:text-[#94A3B8]">
                    <tr>
                      <th className="py-3 px-5 font-medium">Thời gian ghi sổ</th>
                      <th className="py-3 px-4 font-medium">Mã đơn &amp; Khách hàng</th>
                      <th className="py-3 px-4 font-medium">Loại bút toán &amp; Diễn giải</th>
                      <th className="py-3 px-4 font-medium">Hình thức &amp; Tài khoản</th>
                      <th className="py-3 px-5 text-right font-medium">Biến động quỹ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748] text-[13px]">
                    {reportData.txEventsInPeriod.map((tx) => {
                      const tone =
                        tx.type === 'rental_in'
                          ? 'emerald'
                          : tx.type === 'fee_in'
                          ? 'amber'
                          : tx.type === 'deposit_in'
                          ? 'blue'
                          : tx.type === 'deposit_offset' || tx.type === 'deposit_forfeit'
                          ? 'slate'
                          : 'red';
                      const amountColor =
                        tx.direction === 'in'
                          ? 'text-[#007B55] dark:text-emerald-400'
                          : tx.direction === 'out'
                          ? 'text-[#B72136] dark:text-rose-400'
                          : 'text-[#0052CC] dark:text-[#60A5FA]';
                      const prefix =
                        tx.direction === 'in' ? '+' : tx.direction === 'out' ? '-' : '⇄ ';

                      return (
                        <tr
                          key={tx.id}
                          className="hover:bg-[#F9FAFB] dark:hover:bg-white/[0.03] transition-colors"
                        >
                          <td className="py-3.5 px-5 font-tabular text-[#454F5B] dark:text-[#CBD5E1] whitespace-nowrap">
                            {formatDateTimeWeekdayVn(tx.timestamp)}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-tabular font-medium text-[#0066FF] dark:text-[#60A5FA]">
                                {tx.orderNumber}
                              </span>
                              <span className="text-[#919EAB]">·</span>
                              <span className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                                {tx.customerName}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 text-[11.5px] font-medium rounded border ${getTagToneClass(
                                tone
                              )}`}
                            >
                              {getCashTransactionLabel(tx.type)}
                            </span>
                            {tx.note && (
                              <div className="text-[11.5px] text-[#637381] dark:text-[#94A3B8] mt-1">
                                {tx.note}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="text-[#212B36] dark:text-[#F1F5F9]">
                              {tx.direction === 'internal'
                                ? 'Nội bộ'
                                : getPaymentMethodLabel(tx.method)}
                            </div>
                            {tx.bankLabel && (
                              <div className="text-[11.5px] font-tabular text-[#637381] dark:text-[#94A3B8] mt-0.5">
                                {tx.bankLabel}
                              </div>
                            )}
                          </td>
                          <td
                            className={`py-3.5 px-5 text-right font-tabular font-semibold whitespace-nowrap ${amountColor}`}
                          >
                            {prefix}
                            {formatVnd(tx.amount)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Orders Created in Selected Session */}
          <div className="haravan-card rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#DFE3E8] dark:border-[#2D3748] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                  Đơn thuê tạo trong phiên bán hàng ({reportData.ordersInPeriod.length})
                </h2>
                <p className="text-xs text-[#637381] dark:text-[#94A3B8] mt-0.5">
                  Liệt kê các đơn được tạo từ {formatWeekdayDateVn(startDate)} đến{' '}
                  {formatWeekdayDateVn(endDate)}
                </p>
              </div>
            </div>
            {reportData.ordersInPeriod.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#637381] dark:text-[#94A3B8]">
                Không có đơn nào được tạo trong phiên bán hàng đã chọn.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#F9FAFB] dark:bg-[#1E293B] border-b border-[#DFE3E8] dark:border-[#2D3748] text-xs font-medium text-[#637381] dark:text-[#94A3B8]">
                    <tr>
                      <th className="py-3 px-5 font-medium">Mã đơn</th>
                      <th className="py-3 px-4 font-medium">Thời gian tạo</th>
                      <th className="py-3 px-4 font-medium">Khách hàng</th>
                      <th className="py-3 px-4 font-medium">Lịch thuê</th>
                      <th className="py-3 px-4 text-right font-medium">Tổng tiền</th>
                      <th className="py-3 px-4 text-right font-medium">Đã thu</th>
                      <th className="py-3 px-5 font-medium">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748] text-[13px]">
                    {reportData.ordersInPeriod.map((o) => {
                      const st = getOrderStatusInfo(o);
                      const paySt = getPaymentStatusInfo(o);
                      return (
                        <tr
                          key={o.id}
                          className="hover:bg-[#F9FAFB] dark:hover:bg-white/[0.03] transition-colors"
                        >
                          <td className="py-3.5 px-5 font-tabular font-medium text-[#0066FF] dark:text-[#60A5FA] whitespace-nowrap">
                            {o.orderNumber}
                          </td>
                          <td className="py-3.5 px-4 font-tabular font-normal text-[#454F5B] dark:text-[#CBD5E1] whitespace-nowrap">
                            {formatDateTimeWeekdayVn(o.createdAt)}
                          </td>
                          <td className="py-3.5 px-4 text-[#212B36] dark:text-[#F1F5F9] font-medium">
                            {o.customerName}
                          </td>
                          <td className="py-3.5 px-4 font-tabular font-normal text-[#454F5B] dark:text-[#CBD5E1] whitespace-nowrap">
                            {formatDateVn(o.pickupDate)} → {formatDateVn(o.returnDate)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-tabular font-medium text-[#212B36] dark:text-[#F1F5F9] whitespace-nowrap">
                            {formatVnd(o.totalAmount)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-tabular text-[#007B55] dark:text-emerald-400 font-medium whitespace-nowrap">
                            {formatVnd(o.paidAmount)}
                          </td>
                          <td className="py-3.5 px-5 whitespace-nowrap">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 text-[11.5px] font-medium rounded border ${getTagToneClass(
                                  st.tone
                                )}`}
                              >
                                {st.label}
                              </span>
                              {o.status !== 'cancelled' && (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${getTagToneClass(
                                    paySt.tone
                                  )}`}
                                >
                                  {paySt.label}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
