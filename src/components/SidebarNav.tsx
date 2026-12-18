import type { ComponentType } from 'react';
import {
  Bell,
  ChartBar,
  Check,
  ClipboardText,
  Dress,
  GearSix,
  LockKey,
  LockKeyOpen,
  Moon,
  ShoppingBag,
  Sun,
  Ticket,
  Users,
} from '@phosphor-icons/react';
import type { CashShift } from '../types/pos';
import { formatVnd } from '../utils/format';

export type NavTab =
  | 'pos'
  | 'orders'
  | 'inventory'
  | 'customers'
  | 'vouchers'
  | 'reports'
  | 'settings';

interface SidebarNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  shopName: string;
  activeRentalsCount: number;
  overdueCount: number;
  laundryCount: number;
  notificationsCount: number;
  onOpenNotifications: () => void;
  activeShift: CashShift | null;
  onOpenShiftClick: () => void;
  onCloseShiftClick: () => void;
  theme: 'light' | 'dark';
  onChangeTheme: (next: 'light' | 'dark') => void;
  isSaving?: boolean;
  lastSavedAt?: string | null;
}

export function SidebarNav({
  activeTab,
  onSelectTab,
  shopName,
  activeRentalsCount,
  overdueCount,
  laundryCount,
  notificationsCount,
  onOpenNotifications,
  activeShift,
  onOpenShiftClick,
  onCloseShiftClick,
  theme,
  onChangeTheme,
  isSaving = false,
  lastSavedAt,
}: SidebarNavProps) {
  const displayShopName = shopName.trim() || 'Áo Dài Em Lụa';

  const navItems: {
    id: NavTab;
    label: string;
    icon: ComponentType<{ className?: string }>;
    meta?: string;
    alert?: boolean;
  }[] = [
    { id: 'pos', label: 'Tạo đơn thuê', icon: ShoppingBag },
    {
      id: 'orders',
      label: 'Đơn hàng',
      icon: ClipboardText,
      meta:
        overdueCount > 0
          ? `${overdueCount} quá hạn`
          : activeRentalsCount > 0
          ? `${activeRentalsCount}`
          : undefined,
      alert: overdueCount > 0,
    },
    {
      id: 'inventory',
      label: 'Kho áo',
      icon: Dress,
      meta: laundryCount > 0 ? `${laundryCount} giặt` : undefined,
      alert: laundryCount > 0,
    },
    { id: 'customers', label: 'Khách hàng', icon: Users },
    { id: 'vouchers', label: 'Mã giảm giá', icon: Ticket },
    { id: 'reports', label: 'Báo cáo', icon: ChartBar },
    { id: 'settings', label: 'Cài đặt', icon: GearSix },
  ];

  return (
    <aside className="w-[236px] shrink-0 h-screen sticky top-0 select-none bg-[#1E2430] dark:bg-[#11161F] text-[#C4CDD5] border-r border-[#2B3342] dark:border-[#1E293B] flex flex-col justify-between overflow-hidden">
      <div>
        <div className="px-4 py-3.5 border-b border-white/[0.08]">
          <div className="flex items-center justify-between gap-2">
            <div
              title={displayShopName}
              className="h-[30px] w-[96px] overflow-hidden flex items-center justify-start min-w-0"
            >
              <img
                src="/assets/aistudio/Artboard_1_4cb60f1b.png"
                alt={displayShopName}
                className="w-[96px] h-[96px] shrink-0 object-contain mix-blend-screen brightness-110 contrast-125 select-none pointer-events-none"
              />
            </div>

            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Việc cần làm (${notificationsCount})`}
              title={`Việc cần làm (${notificationsCount})`}
              className="relative p-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[#C4CDD5] hover:text-white cursor-pointer shrink-0 transition-colors"
            >
              <Bell className="w-4 h-4" />
              {notificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#E53935] text-white text-[10px] font-tabular font-semibold flex items-center justify-center">
                  {notificationsCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <nav className="px-3 py-3.5 space-y-2.5" aria-label="Điều hướng chính">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-md text-[13.5px] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0066FF] ${
                  isActive
                    ? 'bg-[#2B3444] text-white font-medium border-l-[3px] border-[#0066FF] pl-[11px]'
                    : 'text-[#C4CDD5] font-normal hover:bg-[#252D3B] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-[17px] h-[17px] shrink-0 ${
                      isActive ? 'text-[#60A5FA]' : 'text-[#919EAB]'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.meta && (
                  <span
                    className={`text-[11px] font-tabular shrink-0 ml-2 px-1.5 py-0.5 rounded ${
                      item.alert
                        ? 'bg-amber-500/20 text-amber-300 font-medium'
                        : isActive
                        ? 'bg-white/10 text-white/90'
                        : 'text-[#919EAB]'
                    }`}
                  >
                    {item.meta}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-3 border-t border-white/[0.08] space-y-2.5 bg-[#191E29] dark:bg-[#0D1118]">
        {/* Shift Card */}
        <div className="bg-[#252C3A] dark:bg-[#161C27] text-white border border-white/[0.08] rounded-lg p-3 space-y-2.5">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium text-white/90">
              {activeShift ? 'Ca đang mở' : 'Chưa mở ca'}
            </span>
            {activeShift && (
              <span className="font-tabular text-[12px] font-normal text-emerald-300">
                {formatVnd(activeShift.openingFloat)}
              </span>
            )}
          </div>
          {activeShift ? (
            <button
              type="button"
              onClick={onCloseShiftClick}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-white btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
            >
              <LockKey className="w-3.5 h-3.5" />
              Đóng ca
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenShiftClick}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#212B36] bg-white rounded-md hover:bg-[#F4F6F8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <LockKeyOpen className="w-3.5 h-3.5" />
              Mở ca
            </button>
          )}
        </div>

        {/* Light / Dark Switcher */}
        <div
          className="grid grid-cols-2 p-0.5 rounded-md bg-[#252C3A] border border-white/[0.08]"
          role="group"
          aria-label="Chế độ giao diện"
        >
          <button
            type="button"
            onClick={() => onChangeTheme('light')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded text-[12px] transition-colors cursor-pointer whitespace-nowrap ${
              theme === 'light'
                ? 'bg-white text-[#212B36] font-medium'
                : 'text-[#919EAB] hover:text-white font-normal'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            Sáng
          </button>
          <button
            type="button"
            onClick={() => onChangeTheme('dark')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded text-[12px] transition-colors cursor-pointer whitespace-nowrap ${
              theme === 'dark'
                ? 'bg-[#0066FF] text-white font-medium'
                : 'text-[#919EAB] hover:text-white font-normal'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
            Tối
          </button>
        </div>

        <div className="text-[11px] text-[#919EAB] px-0.5 space-y-1">
          <div className="flex items-center justify-between font-tabular">
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <Check weight="bold" className="w-3 h-3" />
              {isSaving
                ? 'Đang tự động lưu...'
                : lastSavedAt
                ? `Đã lưu ${new Date(lastSavedAt).toLocaleTimeString('vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}`
                : 'Tự động lưu'}
            </span>
          </div>
          <div className="text-[10.5px] text-[#919EAB]/90 leading-snug">
            Phím tắt: F2 Tìm áo · F4 Khách · F9 Tạo đơn
          </div>
        </div>
      </div>
    </aside>
  );
}
