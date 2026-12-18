import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowsLeftRight,
  ArrowCounterClockwise,
  CalendarBlank,
  CurrencyCircleDollar,
  DotsThree,
  Package,
  Printer,
  Wallet,
  XCircle,
} from '@phosphor-icons/react';
import type { RentalOrder } from '../types/pos';
import { getOrderCancelEligibility } from '../utils/orderRules';

interface OrderActionsMenuProps {
  order: RentalOrder;
  onEditOrder?: (order: RentalOrder) => void;
  onChangeSize?: (order: RentalOrder) => void;
  onSettlePayment?: (order: RentalOrder) => void;
  onRefundOrder?: (order: RentalOrder) => void;
  onHandoverOrder?: (orderId: string) => void;
  onReturnOrder?: (order: RentalOrder) => void;
  onCancelOrder?: (order: RentalOrder) => void;
  onPrintReceipt?: (order: RentalOrder) => void;
  compact?: boolean;
}

export function OrderActionsMenu({
  order,
  onEditOrder,
  onChangeSize,
  onSettlePayment,
  onRefundOrder,
  onHandoverOrder,
  onReturnOrder,
  onCancelOrder,
  onPrintReceipt,
  compact = false,
}: OrderActionsMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuWidth = 200;
    const estimatedHeight = 250;
    const openUp = rect.bottom + estimatedHeight > window.innerHeight - 12 && rect.top > estimatedHeight;
    const top = openUp ? Math.max(8, rect.top - estimatedHeight) : rect.bottom + 4;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    setCoords({ top, left });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handlePointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setIsOpen(false);
    }
    function handleScroll() {
      setIsOpen(false);
    }
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isOpen]);

  if (order.status === 'cancelled') {
    return null;
  }

  const netCollected = Math.max(0, (order.paidAmount || 0) - (order.refundedAmount || 0));
  const cancelEligibility = getOrderCancelEligibility(order);

  const itemBase =
    'w-full flex items-center gap-2 px-3 py-2 text-[13px] text-left transition-colors rounded';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Thao tác đơn ${order.orderNumber}`}
        aria-expanded={isOpen}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        className={`inline-flex items-center justify-center rounded-md border border-[#DFE3E8] dark:border-[#2D3748] bg-white dark:bg-[#1E293B] text-[#454F5B] dark:text-[#CBD5E1] hover:bg-[#F4F6F8] dark:hover:bg-white/10 cursor-pointer transition-colors ${
          compact ? 'w-8 h-8' : 'w-9 h-9'
        }`}
      >
        <DotsThree weight="bold" className="w-4 h-4" />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-50 w-52 haravan-card rounded-lg shadow-xl border border-[#DFE3E8] dark:border-[#2D3748] p-1.5 space-y-0.5"
          >
            {order.status === 'deposited' && (
              <>
                {onEditOrder && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onEditOrder(order);
                    }}
                    className={`${itemBase} text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer`}
                  >
                    <CalendarBlank className="w-4 h-4 text-[#637381] dark:text-[#94A3B8]" />
                    Sửa đơn
                  </button>
                )}

                {order.remainingAmount > 0 && onSettlePayment && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onSettlePayment(order);
                    }}
                    className={`${itemBase} text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer`}
                  >
                    <Wallet className="w-4 h-4 text-[#B76E00] dark:text-amber-300" />
                    Thu thêm
                  </button>
                )}

                {onRefundOrder && (
                  <button
                    type="button"
                    disabled={netCollected <= 0}
                    title={
                      netCollected <= 0
                        ? 'Đơn chưa thu tiền hoặc đã hoàn hết.'
                        : undefined
                    }
                    onClick={() => {
                      if (netCollected <= 0) return;
                      setIsOpen(false);
                      onRefundOrder(order);
                    }}
                    className={`${itemBase} ${
                      netCollected <= 0
                        ? 'text-[#919EAB] dark:text-[#64748B] opacity-55 cursor-not-allowed'
                        : 'text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer'
                    }`}
                  >
                    <CurrencyCircleDollar className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                    Hoàn tiền
                  </button>
                )}

                {onHandoverOrder && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onHandoverOrder(order.id);
                    }}
                    className={`${itemBase} text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer`}
                  >
                    <Package className="w-4 h-4 text-[#007B55] dark:text-emerald-400" />
                    Giao đồ
                  </button>
                )}

                {onCancelOrder && (
                  <>
                    <div className="my-1 border-t border-[#DFE3E8] dark:border-[#2D3748]" />
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        onCancelOrder(order);
                      }}
                      className={`${itemBase} text-[#D1606B] dark:text-rose-400/85 hover:bg-[#FFEBE9]/70 dark:hover:bg-rose-500/10 cursor-pointer`}
                    >
                      <XCircle className="w-4 h-4" />
                      Hủy đơn
                    </button>
                  </>
                )}
              </>
            )}

            {order.status === 'renting' && (
              <>
                {onChangeSize && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onChangeSize(order);
                    }}
                    className={`${itemBase} text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer`}
                  >
                    <ArrowsLeftRight className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                    Đổi size
                  </button>
                )}

                {order.remainingAmount > 0 && onSettlePayment && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onSettlePayment(order);
                    }}
                    className={`${itemBase} text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer`}
                  >
                    <Wallet className="w-4 h-4 text-[#B76E00] dark:text-amber-300" />
                    Thu thêm
                  </button>
                )}

                {onRefundOrder && (
                  <button
                    type="button"
                    disabled={netCollected <= 0}
                    title={
                      netCollected <= 0
                        ? 'Đơn chưa thu tiền hoặc đã hoàn hết.'
                        : undefined
                    }
                    onClick={() => {
                      if (netCollected <= 0) return;
                      setIsOpen(false);
                      onRefundOrder(order);
                    }}
                    className={`${itemBase} ${
                      netCollected <= 0
                        ? 'text-[#919EAB] dark:text-[#64748B] opacity-55 cursor-not-allowed'
                        : 'text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer'
                    }`}
                  >
                    <CurrencyCircleDollar className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                    Hoàn tiền
                  </button>
                )}

                {onReturnOrder && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onReturnOrder(order);
                    }}
                    className={`${itemBase} text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer`}
                  >
                    <ArrowCounterClockwise className="w-4 h-4 text-[#007B55] dark:text-emerald-400" />
                    Trả đồ
                  </button>
                )}

                {onCancelOrder && (
                  <>
                    <div className="my-1 border-t border-[#DFE3E8] dark:border-[#2D3748]" />
                    <button
                      type="button"
                      aria-disabled={!cancelEligibility.allowed}
                      title={cancelEligibility.tooltip}
                      onClick={() => {
                        if (!cancelEligibility.allowed) return;
                        setIsOpen(false);
                        onCancelOrder(order);
                      }}
                      className={`${itemBase} ${
                        cancelEligibility.allowed
                          ? 'text-[#D1606B] dark:text-rose-400/85 hover:bg-[#FFEBE9]/70 dark:hover:bg-rose-500/10 cursor-pointer'
                          : 'text-[#D1606B]/55 dark:text-rose-400/45 cursor-not-allowed opacity-70'
                      }`}
                    >
                      <XCircle className="w-4 h-4" />
                      Hủy đơn
                    </button>
                  </>
                )}
              </>
            )}

            {order.status === 'returned' && (
              <>
                {order.remainingAmount > 0 && onSettlePayment && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onSettlePayment(order);
                    }}
                    className={`${itemBase} text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer`}
                  >
                    <Wallet className="w-4 h-4 text-[#B76E00] dark:text-amber-300" />
                    Thu thêm
                  </button>
                )}

                {onRefundOrder && (
                  <button
                    type="button"
                    disabled={netCollected <= 0}
                    title={
                      netCollected <= 0
                        ? 'Đơn chưa thu tiền hoặc đã hoàn hết.'
                        : undefined
                    }
                    onClick={() => {
                      if (netCollected <= 0) return;
                      setIsOpen(false);
                      onRefundOrder(order);
                    }}
                    className={`${itemBase} ${
                      netCollected <= 0
                        ? 'text-[#919EAB] dark:text-[#64748B] opacity-55 cursor-not-allowed'
                        : 'text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer'
                    }`}
                  >
                    <CurrencyCircleDollar className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                    Hoàn tiền
                  </button>
                )}

                {onPrintReceipt && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onPrintReceipt(order);
                    }}
                    className={`${itemBase} text-[#212B36] dark:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-white/[0.06] cursor-pointer`}
                  >
                    <Printer className="w-4 h-4 text-[#637381] dark:text-[#94A3B8]" />
                    In phiếu
                  </button>
                )}
              </>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
