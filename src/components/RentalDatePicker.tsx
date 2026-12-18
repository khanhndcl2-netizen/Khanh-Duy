import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarBlank, CaretLeft, CaretRight } from '@phosphor-icons/react';
import { addDaysIso, formatDateVn, getTodayIso } from '../utils/format';

interface RentalDatePickerProps {
  pickupDate: string;
  returnDate: string;
  rentalDays: number;
  defaultRentalDays: number;
  onChangeRange: (nextPickup: string, nextReturn: string) => void;
}

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function toIso(year: number, monthIndex: number, day: number): string {
  const d = new Date(year, monthIndex, day);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export function RentalDatePicker({
  pickupDate,
  returnDate,
  rentalDays,
  defaultRentalDays,
  onChangeRange,
}: RentalDatePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [selectingStep, setSelectingStep] = useState<'pickup' | 'return'>('pickup');
  const [viewCursor, setViewCursor] = useState<{ year: number; month: number }>(() => {
    const base = pickupDate || getTodayIso();
    const [y, m] = base.split('-').map(Number);
    return {
      year: y || new Date().getFullYear(),
      month: (m || new Date().getMonth() + 1) - 1,
    };
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const todayIso = getTodayIso();

  useEffect(() => {
    if (!isOpen) return;
    function onDocMouseDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, [isOpen]);

  function openPicker(step: 'pickup' | 'return') {
    const anchor = (step === 'return' ? returnDate : pickupDate) || todayIso;
    const [y, m] = anchor.split('-').map(Number);
    if (y && m) {
      setViewCursor({ year: y, month: m - 1 });
    }
    setSelectingStep(step);
    setIsOpen(true);
  }

  function shiftMonth(delta: number) {
    setViewCursor((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewCursor.year, viewCursor.month, 1);
    // Monday = 0 ... Sunday = 6
    const jsDay = firstOfMonth.getDay();
    const mondayOffset = jsDay === 0 ? 6 : jsDay - 1;
    const daysInMonth = new Date(viewCursor.year, viewCursor.month + 1, 0).getDate();

    const cells: { iso: string; dayNum: number; inMonth: boolean }[] = [];

    for (let i = mondayOffset - 1; i >= 0; i--) {
      const d = new Date(viewCursor.year, viewCursor.month, -i);
      cells.push({
        iso: toIso(d.getFullYear(), d.getMonth(), d.getDate()),
        dayNum: d.getDate(),
        inMonth: false,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        iso: toIso(viewCursor.year, viewCursor.month, d),
        dayNum: d,
        inMonth: true,
      });
    }

    while (cells.length < 42) {
      const nextOffset = cells.length - (mondayOffset + daysInMonth) + 1;
      const d = new Date(viewCursor.year, viewCursor.month + 1, nextOffset);
      cells.push({
        iso: toIso(d.getFullYear(), d.getMonth(), d.getDate()),
        dayNum: d.getDate(),
        inMonth: false,
      });
    }

    return cells;
  }, [viewCursor]);

  function handleDayClick(iso: string) {
    if (selectingStep === 'pickup') {
      const nextReturn =
        returnDate < iso
          ? addDaysIso(iso, Math.max(0, defaultRentalDays - 1))
          : returnDate;
      onChangeRange(iso, nextReturn);
      setSelectingStep('return');
    } else {
      if (iso < pickupDate) {
        onChangeRange(iso, pickupDate);
      } else {
        onChangeRange(pickupDate, iso);
      }
      setIsOpen(false);
    }
  }

  const monthLabel = `Tháng ${viewCursor.month + 1}, ${viewCursor.year}`;

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-2 bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] rounded-md px-3 min-h-[38px]">
        <CalendarBlank className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA] shrink-0" />
        <button
          type="button"
          onClick={() => openPicker('pickup')}
          className={`text-[12.5px] font-tabular font-normal tracking-[0.01em] px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
            isOpen && selectingStep === 'pickup'
              ? 'bg-[#EEF4FF] text-[#0066FF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA]'
              : 'text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06]'
          }`}
          title="Chọn ngày nhận đồ"
        >
          {formatDateVn(pickupDate)}
        </button>
        <span className="text-[#919EAB] text-xs">→</span>
        <button
          type="button"
          onClick={() => openPicker('return')}
          className={`text-[12.5px] font-tabular font-normal tracking-[0.01em] px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
            isOpen && selectingStep === 'return'
              ? 'bg-[#EEF4FF] text-[#0066FF] dark:bg-[#0066FF]/20 dark:text-[#60A5FA]'
              : 'text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06]'
          }`}
          title="Chọn ngày trả đồ"
        >
          {formatDateVn(returnDate)}
        </button>
        <span className="text-[12.5px] font-tabular text-[#0066FF] dark:text-[#60A5FA] font-medium pl-2 border-l border-[#DFE3E8] dark:border-[#374151] whitespace-nowrap">
          {rentalDays} ngày
        </span>
      </div>

      {isOpen && (
        <div className="absolute right-0 top-full mt-2 z-50 w-[304px] max-w-[calc(100vw-2rem)] haravan-card rounded-lg shadow-[0_12px_32px_rgba(16,24,40,0.16)] p-4 select-none">
          {/* Step Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-md bg-[#F4F6F8] dark:bg-[#11161F] mb-3">
            <button
              type="button"
              onClick={() => setSelectingStep('pickup')}
              className={`py-1 px-2 rounded text-[11.5px] font-normal tracking-[0.01em] cursor-pointer transition-colors ${
                selectingStep === 'pickup'
                  ? 'bg-white dark:bg-[#1E293B] text-[#0066FF] dark:text-[#60A5FA] font-medium shadow-2xs'
                  : 'text-[#637381] dark:text-[#94A3B8]'
              }`}
            >
              Ngày lấy: <span className="font-tabular">{formatDateVn(pickupDate)}</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectingStep('return')}
              className={`py-1 px-2 rounded text-[11.5px] font-normal tracking-[0.01em] cursor-pointer transition-colors ${
                selectingStep === 'return'
                  ? 'bg-white dark:bg-[#1E293B] text-[#0066FF] dark:text-[#60A5FA] font-medium shadow-2xs'
                  : 'text-[#637381] dark:text-[#94A3B8]'
              }`}
            >
              Ngày trả: <span className="font-tabular">{formatDateVn(returnDate)}</span>
            </button>
          </div>

          {/* Month Header */}
          <div className="flex items-center justify-between mb-3 px-0.5">
            <span className="text-[13px] font-medium tracking-[0.01em] text-[#212B36] dark:text-[#F1F5F9]">
              {monthLabel}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Tháng trước"
                className="p-1.5 rounded-md text-[#637381] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08] cursor-pointer transition-colors"
              >
                <CaretLeft weight="bold" className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Tháng sau"
                className="p-1.5 rounded-md text-[#637381] hover:text-[#212B36] dark:hover:text-white hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08] cursor-pointer transition-colors"
              >
                <CaretRight weight="bold" className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1.5 mb-1.5">
            {WEEKDAY_HEADERS.map((wd) => (
              <div
                key={wd}
                className="text-center text-[10.5px] font-normal tracking-[0.05em] text-[#637381] dark:text-[#94A3B8] py-0.5"
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Day Grid with relaxed spacing and lighter weight */}
          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell) => {
              const isStart = cell.iso === pickupDate;
              const isEnd = cell.iso === returnDate;
              const isInRange = cell.iso > pickupDate && cell.iso < returnDate;
              const isToday = cell.iso === todayIso;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => handleDayClick(cell.iso)}
                  className={`h-8 w-full rounded-md flex items-center justify-center text-[11.5px] font-tabular tracking-[0.02em] transition-colors cursor-pointer ${
                    isStart || isEnd
                      ? 'bg-[#0066FF] text-white font-medium'
                      : isInRange
                      ? 'bg-[#EEF4FF] dark:bg-[#0066FF]/20 text-[#0052CC] dark:text-[#60A5FA] font-normal'
                      : !cell.inMonth
                      ? 'text-[#B0BAC5] dark:text-[#4B5563] font-normal hover:bg-[#F4F6F8] dark:hover:bg-white/[0.04]'
                      : 'text-[#454F5B] dark:text-[#CBD5E1] font-normal hover:bg-[#F4F6F8] dark:hover:bg-white/[0.08]'
                  } ${
                    isToday && !isStart && !isEnd
                      ? 'ring-1 ring-[#0066FF]/55'
                      : ''
                  }`}
                >
                  {cell.dayNum}
                </button>
              );
            })}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between pt-3 mt-3 border-t border-[#DFE3E8] dark:border-[#2D3748] text-[12px]">
            <button
              type="button"
              onClick={() => {
                const nextRet = addDaysIso(todayIso, Math.max(0, defaultRentalDays - 1));
                onChangeRange(todayIso, nextRet);
                const [y, m] = todayIso.split('-').map(Number);
                if (y && m) setViewCursor({ year: y, month: m - 1 });
              }}
              className="text-[#0066FF] dark:text-[#60A5FA] font-normal hover:underline cursor-pointer"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-2.5 py-1 rounded btn-haravan-secondary text-[11.5px] font-normal cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
