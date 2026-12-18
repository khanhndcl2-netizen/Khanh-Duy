import { useEffect, useMemo, useState } from 'react';
import {
  ArrowCounterClockwise,
  Bell,
  CalendarBlank,
  Check,
  Clock,
  Copy,
  Eye,
  Package,
  Truck,
  Warning,
  X,
  XCircle,
} from '@phosphor-icons/react';
import type { RentalOrder } from '../types/pos';
import {
  addDaysIso,
  formatShortWeekdayDateVn,
  formatVnd,
  getTodayIso,
} from '../utils/format';

export interface OrderNotificationItem {
  id: string;
  order: RentalOrder;
  kind: 'delivery' | 'pickup' | 'return_overdue';
  urgency: 'overdue' | 'today' | 'upcoming';
  targetDate: string;
  targetTime?: string;
  title: string;
  subtitle: string;
}

const TODO_POPUP_STATE_KEY = 'emlua_todo_popup_state_v1';

interface TodoPopupState {
  date: string;
  dismissedForDay?: boolean;
  snoozeUntil?: number;
}

function readTodoPopupState(today: string): TodoPopupState {
  try {
    const raw = localStorage.getItem(TODO_POPUP_STATE_KEY);
    if (!raw) return { date: today };
    const parsed = JSON.parse(raw) as TodoPopupState;
    if (!parsed || parsed.date !== today) {
      return { date: today };
    }
    return parsed;
  } catch {
    return { date: today };
  }
}

function writeTodoPopupState(state: TodoPopupState) {
  try {
    localStorage.setItem(TODO_POPUP_STATE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function calcLateDays(returnDateIso: string, todayIso: string): number {
  const start = new Date(`${returnDateIso}T00:00:00`);
  const end = new Date(`${todayIso}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
}

export function buildOrderNotifications(orders: RentalOrder[]): OrderNotificationItem[] {
  const today = getTodayIso();
  const tomorrow = addDaysIso(today, 1);
  const now = new Date();
  const currentHm = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  const list: OrderNotificationItem[] = [];

  for (const o of orders) {
    if (o.status === 'deposited' && o.isDeliveryLater) {
      const targetDate = o.deliveryDate || o.pickupDate;
      const targetTime = o.deliveryTime || '';
      const isOverdue =
        targetDate < today ||
        (targetDate === today && Boolean(targetTime) && targetTime <= currentHm);
      const isToday = targetDate === today;
      const urgency: OrderNotificationItem['urgency'] = isOverdue
        ? 'overdue'
        : isToday
        ? 'today'
        : 'upcoming';

      const title = isOverdue
        ? `Trễ giờ giao cho ${o.customerName}`
        : isToday
        ? `Giao cho ${o.customerName} lúc ${targetTime || 'hôm nay'}`
        : `Sắp giao cho ${o.customerName} · ${formatShortWeekdayDateVn(targetDate)}`;

      list.push({
        id: `notif-delivery-${o.id}`,
        order: o,
        kind: 'delivery',
        urgency,
        targetDate,
        targetTime,
        title,
        subtitle: `${o.customerName}${o.customerPhone ? ` · ${o.customerPhone}` : ''}`,
      });
    } else if (o.status === 'deposited' && o.pickupDate <= tomorrow) {
      const isOverdue = o.pickupDate < today;
      const isToday = o.pickupDate === today;
      const urgency: OrderNotificationItem['urgency'] = isOverdue
        ? 'overdue'
        : isToday
        ? 'today'
        : 'upcoming';

      const title = isOverdue
        ? `${o.customerName} chưa đến lấy đồ`
        : isToday
        ? `${o.customerName} đến lấy đồ hôm nay`
        : `Sắp giao cho ${o.customerName} · ${formatShortWeekdayDateVn(o.pickupDate)}`;

      list.push({
        id: `notif-pickup-${o.id}`,
        order: o,
        kind: 'pickup',
        urgency,
        targetDate: o.pickupDate,
        title,
        subtitle: `${o.customerName}${o.customerPhone ? ` · ${o.customerPhone}` : ''}`,
      });
    } else if (o.status === 'renting' && o.returnDate < today) {
      const lateDays = calcLateDays(o.returnDate, today);
      list.push({
        id: `notif-return-${o.id}`,
        order: o,
        kind: 'return_overdue',
        urgency: 'overdue',
        targetDate: o.returnDate,
        title: `${o.customerName} chưa trả đồ · trễ ${lateDays} ngày`,
        subtitle: `${o.customerName}${o.customerPhone ? ` · ${o.customerPhone}` : ''}`,
      });
    }
  }

  const urgencyScore = { overdue: 0, today: 1, upcoming: 2 };
  const overdueKindScore = { return_overdue: 0, delivery: 1, pickup: 2 };

  list.sort((a, b) => {
    if (urgencyScore[a.urgency] !== urgencyScore[b.urgency]) {
      return urgencyScore[a.urgency] - urgencyScore[b.urgency];
    }
    if (a.urgency === 'overdue') {
      if (overdueKindScore[a.kind] !== overdueKindScore[b.kind]) {
        return overdueKindScore[a.kind] - overdueKindScore[b.kind];
      }
      return `${a.targetDate} ${a.targetTime || ''}`.localeCompare(
        `${b.targetDate} ${b.targetTime || ''}`
      );
    }
    if (a.urgency === 'today') {
      const ta = a.targetTime || '23:59';
      const tb = b.targetTime || '23:59';
      if (ta !== tb) return ta.localeCompare(tb);
      return a.targetDate.localeCompare(b.targetDate);
    }
    return `${a.targetDate} ${a.targetTime || ''}`.localeCompare(
      `${b.targetDate} ${b.targetTime || ''}`
    );
  });

  return list;
}

interface NotificationCenterProps {
  orders: RentalOrder[];
  isDrawerOpen: boolean;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
  onOpenOrder: (orderId: string) => void;
  onRequestHandoverOrder: (orderId: string) => void;
  onOpenOrderAction: (
    orderId: string,
    action: 'reschedule' | 'cancel' | 'return'
  ) => void;
}

export function NotificationCenter({
  orders,
  isDrawerOpen,
  onOpenDrawer,
  onCloseDrawer,
  onOpenOrder,
  onRequestHandoverOrder,
  onOpenOrderAction,
}: NotificationCenterProps) {
  const [tick, setTick] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [popupState, setPopupState] = useState<TodoPopupState>(() =>
    readTodoPopupState(getTodayIso())
  );

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);

  const today = getTodayIso();

  const notifications = useMemo(() => {
    void tick;
    return buildOrderNotifications(orders);
  }, [orders, tick]);

  const overdueItems = useMemo(
    () => notifications.filter((n) => n.urgency === 'overdue'),
    [notifications]
  );
  const todayItems = useMemo(
    () => notifications.filter((n) => n.urgency === 'today'),
    [notifications]
  );
  const upcomingItems = useMemo(
    () => notifications.filter((n) => n.urgency === 'upcoming'),
    [notifications]
  );

  const dueCount = overdueItems.length + todayItems.length;

  const isPopupVisible = useMemo(() => {
    void tick;
    if (isDrawerOpen || dueCount <= 0) return false;
    if (popupState.date === today && popupState.dismissedForDay) return false;
    if (popupState.date === today && popupState.snoozeUntil && Date.now() < popupState.snoozeUntil) {
      return false;
    }
    return true;
  }, [isDrawerOpen, dueCount, popupState, today, tick]);

  function handleDismissPopupForDay() {
    const next: TodoPopupState = { date: today, dismissedForDay: true };
    setPopupState(next);
    writeTodoPopupState(next);
  }

  function handleSnoozePopupOneHour() {
    const next: TodoPopupState = {
      date: today,
      dismissedForDay: false,
      snoozeUntil: Date.now() + 60 * 60 * 1000,
    };
    setPopupState(next);
    writeTodoPopupState(next);
  }

  function handleCopyPhone(notifId: string, phone: string) {
    if (!phone) return;
    navigator.clipboard?.writeText(phone).catch(() => {});
    setCopiedId(notifId);
    setTimeout(() => setCopiedId((cur) => (cur === notifId ? null : cur)), 1800);
  }

  const sections: {
    key: 'overdue' | 'today' | 'upcoming';
    heading: string;
    items: OrderNotificationItem[];
  }[] = [
    { key: 'overdue', heading: 'Quá hạn', items: overdueItems },
    { key: 'today', heading: 'Hôm nay', items: todayItems },
    { key: 'upcoming', heading: 'Sắp tới', items: upcomingItems },
  ];

  return (
    <>
      {isPopupVisible && (
        <div
          role="alert"
          className="fixed top-4 right-4 z-40 w-[368px] max-w-[calc(100vw-2rem)] haravan-card border-[#FFE1A8] dark:border-amber-500/40 rounded-lg shadow-lg p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-md bg-[#FFF7E6] dark:bg-amber-500/15 text-[#92400E] dark:text-amber-300 flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#212B36] dark:text-[#F1F5F9] leading-snug">
                  Hôm nay có {dueCount} việc cần làm
                </div>
                <div className="text-[12.5px] text-[#454F5B] dark:text-[#CBD5E1] mt-0.5">
                  {overdueItems.length > 0
                    ? `${overdueItems.length} việc quá hạn · ${todayItems.length} việc hôm nay`
                    : `${todayItems.length} đơn cần xử lý trong hôm nay`}
                </div>
              </div>
            </div>
            <button
              type="button"
              aria-label="Đóng"
              onClick={handleDismissPopupForDay}
              className="w-9 h-9 inline-flex items-center justify-center text-[#454F5B] dark:text-[#CBD5E1] hover:text-[#212B36] dark:hover:text-white rounded-md hover:bg-[#F4F6F8] dark:hover:bg-white/10 cursor-pointer shrink-0"
            >
              <X weight="bold" className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onOpenDrawer();
              }}
              className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[13px] font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5" />
              Xem
            </button>
            <button
              type="button"
              onClick={handleSnoozePopupOneHour}
              className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
            >
              Nhắc lại sau 1 giờ
            </button>
          </div>
        </div>
      )}

      {isDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4"
          onClick={onCloseDrawer}
        >
          <div
            className="w-full max-w-xl haravan-card rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[86vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFE3E8] dark:border-[#2D3748]">
              <div className="flex items-center gap-2.5">
                <Bell className="w-5 h-5 text-[#0066FF] dark:text-[#60A5FA]" />
                <h2 className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                  Việc cần làm ({notifications.length})
                </h2>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={onCloseDrawer}
                className="w-9 h-9 inline-flex items-center justify-center text-[#454F5B] dark:text-[#CBD5E1] hover:text-[#212B36] dark:hover:text-white rounded-md hover:bg-[#F4F6F8] dark:hover:bg-white/10 cursor-pointer"
              >
                <X weight="bold" className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {notifications.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <Bell className="w-8 h-8 text-[#919EAB] dark:text-[#4B5563] mx-auto" />
                  <p className="text-sm font-medium text-[#454F5B] dark:text-[#94A3B8]">
                    Hôm nay không có việc cần xử lý
                  </p>
                </div>
              ) : (
                sections.map((section) => {
                  if (section.items.length === 0) return null;
                  return (
                    <div key={section.key} className="space-y-2.5">
                      <div className="flex items-center justify-between text-[13px] font-semibold text-[#454F5B] dark:text-[#CBD5E1] border-b border-[#DFE3E8] dark:border-[#2D3748] pb-1.5">
                        <span>{section.heading}</span>
                        <span className="font-tabular text-[#637381] dark:text-[#94A3B8]">
                          {section.items.length}
                        </span>
                      </div>

                      {section.items.map((n) => {
                        const firstItem = n.order.items[0];
                        const extraItems = Math.max(0, n.order.items.length - 1);
                        const itemSummary = firstItem
                          ? `${firstItem.name} (${firstItem.size})${
                              extraItems > 0 ? ` +${extraItems} áo` : ''
                            }`
                          : `${n.order.items.length} áo`;

                        const urgencyBadge =
                          n.urgency === 'overdue'
                            ? {
                                label: 'Quá hạn',
                                cls: 'bg-[#FFEBE9] text-[#991B1B] border-[#FFCAC4] dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/35',
                              }
                            : n.urgency === 'today'
                            ? {
                                label: 'Hôm nay',
                                cls: 'bg-[#FFF7E6] text-[#92400E] border-[#FFE1A8] dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/35',
                              }
                            : {
                                label: 'Sắp tới',
                                cls: 'bg-[#F4F6F8] text-[#454F5B] border-[#DFE3E8] dark:bg-white/10 dark:text-[#CBD5E1] dark:border-white/15',
                              };

                        const cardTone =
                          n.urgency === 'overdue'
                            ? 'border-[#FFCAC4] bg-[#FFEBE9]/45 dark:border-rose-500/35 dark:bg-rose-500/10'
                            : n.urgency === 'today'
                            ? 'border-[#FFE1A8] bg-[#FFF7E6]/50 dark:border-amber-500/35 dark:bg-amber-500/10'
                            : 'border-[#DFE3E8] bg-[#F9FAFB] dark:border-[#2D3748] dark:bg-[#1E293B]';

                        return (
                          <div
                            key={n.id}
                            className={`rounded-lg border p-3.5 space-y-2.5 ${cardTone}`}
                          >
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <div
                                  className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 ${
                                    n.kind === 'return_overdue'
                                      ? 'bg-[#FFEBE9] text-[#991B1B] dark:bg-rose-500/20 dark:text-rose-300'
                                      : n.kind === 'delivery'
                                      ? 'bg-[#FFF7E6] text-[#92400E] dark:bg-amber-500/20 dark:text-amber-300'
                                      : 'bg-[#EEF4FF] text-[#0052CC] dark:bg-[#0066FF]/20 dark:text-[#60A5FA]'
                                  }`}
                                >
                                  {n.kind === 'delivery' ? (
                                    <Truck className="w-4 h-4" />
                                  ) : n.kind === 'return_overdue' ? (
                                    <Warning className="w-4 h-4" />
                                  ) : (
                                    <Clock className="w-4 h-4" />
                                  )}
                                </div>

                                <div className="min-w-0 space-y-0.5">
                                  <div className="text-[14px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                                    {n.title}
                                  </div>
                                  <div className="text-[13px] text-[#454F5B] dark:text-[#CBD5E1]">
                                    {itemSummary}
                                  </div>
                                  <div className="flex items-center gap-2 flex-wrap text-[12.5px] text-[#454F5B] dark:text-[#CBD5E1]">
                                    <span className="font-tabular">
                                      {n.order.customerPhone || 'Không có SĐT'}
                                    </span>
                                    {n.order.customerPhone && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleCopyPhone(n.id, n.order.customerPhone)
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium btn-haravan-secondary rounded cursor-pointer"
                                      >
                                        {copiedId === n.id ? (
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
                                    <span className="font-tabular text-xs text-[#637381] dark:text-[#94A3B8]">
                                      {n.order.orderNumber}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <span
                                className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border shrink-0 ${urgencyBadge.cls}`}
                              >
                                {urgencyBadge.label}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                              <div className="text-[13px] font-tabular">
                                {n.order.remainingAmount > 0 ? (
                                  <span className="font-medium text-[#92400E] dark:text-amber-300">
                                    {n.kind === 'delivery'
                                      ? `Thu thêm khi giao: ${formatVnd(n.order.remainingAmount)}`
                                      : `Còn thiếu ${formatVnd(n.order.remainingAmount)}`}
                                  </span>
                                ) : (
                                  <span className="text-[#007B55] dark:text-emerald-400">
                                    Đã thanh toán đủ
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                {n.kind === 'return_overdue' ? (
                                  <>
                                    {n.order.customerPhone && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleCopyPhone(n.id, n.order.customerPhone)
                                        }
                                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                        Sao chép SĐT
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onOpenOrderAction(n.order.id, 'return');
                                        onCloseDrawer();
                                      }}
                                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
                                    >
                                      <ArrowCounterClockwise className="w-3.5 h-3.5" />
                                      Nhận lại đồ
                                    </button>
                                  </>
                                ) : n.kind === 'pickup' && n.urgency === 'overdue' ? (
                                  <>
                                    {n.order.customerPhone && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleCopyPhone(n.id, n.order.customerPhone)
                                        }
                                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                        Sao chép SĐT
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onOpenOrderAction(n.order.id, 'reschedule');
                                        onCloseDrawer();
                                      }}
                                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
                                    >
                                      <CalendarBlank className="w-3.5 h-3.5" />
                                      Sửa đơn
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onOpenOrderAction(n.order.id, 'cancel');
                                        onCloseDrawer();
                                      }}
                                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-[#B72136] dark:text-rose-300 bg-[#FFEBE9] dark:bg-rose-500/15 border border-[#FFCAC4] dark:border-rose-500/30 rounded-md cursor-pointer whitespace-nowrap"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      Hủy đơn
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onOpenOrder(n.order.id);
                                        onCloseDrawer();
                                      }}
                                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
                                    >
                                      Xem đơn
                                    </button>
                                    {n.order.status === 'deposited' && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onRequestHandoverOrder(n.order.id);
                                        }}
                                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
                                      >
                                        <Package className="w-3.5 h-3.5" />
                                        Giao đồ
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
