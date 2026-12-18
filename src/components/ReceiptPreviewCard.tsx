import { DEFAULT_RECEIPT_DESIGN } from '../data/seedData';
import type { PaymentMethod, ReceiptDesignConfig, RentalOrder, ShopSettings } from '../types/pos';
import { getLineItemNetTotal } from '../utils/availability';
import {
  formatDateTimeVn,
  formatDateVn,
  formatVnd,
  getCollateralLabel,
  getPaymentMethodLabel,
} from '../utils/format';

interface ReceiptPreviewCardProps {
  order: RentalOrder;
  settings: ShopSettings;
  isTempBill?: boolean;
  designOverride?: ReceiptDesignConfig;
  id?: string;
}

function CornerRibbonBow({
  color,
  className = '',
}: {
  color: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={`w-11 h-11 pointer-events-none select-none ${className}`}
      aria-hidden="true"
    >
      {/* Sparkle Star */}
      <path
        d="M12 6L13.9 10.6L18.5 12.5L13.9 14.4L12 19L10.1 14.4L5.5 12.5L10.1 10.6L12 6Z"
        fill={color}
      />
      {/* Left Ribbon Loop */}
      <path
        d="M31 24C24 14 14 14 14 21C14 27 24 27 31 24Z"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      {/* Right Ribbon Loop */}
      <path
        d="M31 24C38 14 48 14 48 21C48 27 38 27 31 24Z"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      {/* Ribbon Tails */}
      <path
        d="M30 25C25 34 18 41 11 52"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M32 25C36 35 42 43 49 52"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="31" cy="24" r="2.6" fill={color} />
    </svg>
  );
}

function DecorativeBarcode({
  seedText,
  color,
}: {
  seedText: string;
  color: string;
}) {
  const bars: { x: number; w: number; opacity: number }[] = [];
  let x = 2;
  for (let i = 0; i < 38; i++) {
    const code = seedText.charCodeAt(i % Math.max(1, seedText.length)) || 65;
    const width = ((code + i * 7) % 3 === 0 ? 3.5 : (code + i) % 2 === 0 ? 2 : 1.2);
    const gap = ((code * 3 + i) % 3 === 0 ? 2.8 : 1.7);
    const opacity = i % 5 === 0 ? 0.65 : 0.92;
    bars.push({ x, w: width, opacity });
    x += width + gap;
  }

  return (
    <svg
      viewBox={`0 0 ${Math.ceil(x + 2)} 34`}
      className="w-48 h-8 mx-auto"
      aria-label={`Mã vạch đơn ${seedText}`}
    >
      {bars.map((b, idx) => (
        <rect
          key={idx}
          x={b.x}
          y={2}
          width={b.w}
          height={30}
          rx={0.4}
          fill={color}
          opacity={b.opacity}
        />
      ))}
    </svg>
  );
}

export function ReceiptPreviewCard({
  order,
  settings,
  isTempBill = false,
  designOverride,
  id,
}: ReceiptPreviewCardProps) {
  const design: ReceiptDesignConfig = {
    ...DEFAULT_RECEIPT_DESIGN,
    ...(settings.receiptDesign ?? {}),
    ...(designOverride ?? {}),
  };

  const isClassic = design.template === 'classic';
  const isCoquette = design.template === 'coquette_ribbon';
  const isEditorial = design.template === 'atelier_editorial';

  const accent = isClassic ? '#111827' : design.accentColor || '#E57399';
  const paperBg = isClassic ? '#FFFFFF' : design.paperTint || '#FFFFFF';

  const titleFontClass =
    design.titleFont === 'script'
      ? 'font-receipt-script text-[30px] leading-none'
      : design.titleFont === 'serif'
      ? 'font-receipt-serif text-[23px] font-bold tracking-wide'
      : 'text-[20px] font-semibold tracking-tight';

  const activeMethodsSet = new Set<PaymentMethod>(
    order.paymentHistory
      .filter((p) => p.category !== 'deposit_offset' && p.amount > 0)
      .map((p) => p.method)
  );

  const displayTitle = isTempBill
    ? 'Phiếu Tạm Tính'
    : design.receiptTitle.trim() || settings.shopName;

  const bankLabel =
    order.paymentHistory.find((p) => p.bankLabel)?.bankLabel || settings.bankInfo;

  return (
    <div
      id={id}
      style={{ backgroundColor: paperBg }}
      className={`w-full max-w-[356px] p-4 rounded-md shadow-xs text-slate-800 text-xs leading-relaxed relative overflow-hidden ${
        isClassic ? 'border border-slate-200' : 'border border-slate-200/80'
      }`}
    >
      {/* Decorative Corner Bows for Coquette / Boutique Templates */}
      {!isClassic && design.showCornerBows && (
        <>
          <CornerRibbonBow color={accent} className="absolute top-1 left-1 opacity-85" />
          <CornerRibbonBow
            color={accent}
            className="absolute top-1 right-1 -scale-x-100 opacity-85"
          />
          <CornerRibbonBow
            color={accent}
            className="absolute bottom-1 left-1 -scale-y-100 opacity-85"
          />
          <CornerRibbonBow
            color={accent}
            className="absolute bottom-1 right-1 -scale-x-100 -scale-y-100 opacity-85"
          />
        </>
      )}

      {/* Inner Frame */}
      <div
        style={{
          borderColor: !isClassic && design.showDashedFrame ? `${accent}70` : 'transparent',
        }}
        className={`relative z-10 ${
          !isClassic && design.showDashedFrame
            ? isEditorial
              ? 'border-2 border-double p-3.5 rounded-sm'
              : 'border-[1.5px] border-dashed p-3.5 rounded-sm'
            : 'p-1'
        }`}
      >
        {/* Header */}
        <div
          style={{ borderColor: isClassic ? '#CBD5E1' : `${accent}66` }}
          className="text-center border-b pb-3"
        >
          {design.logoImage && (
            <img
              src={design.logoImage}
              alt={settings.shopName}
              className="w-12 h-12 mx-auto mb-1.5 rounded-full object-cover border"
              style={{ borderColor: `${accent}55` }}
            />
          )}

          <div style={{ color: accent }} className={titleFontClass}>
            {displayTitle}
          </div>

          {!isClassic && design.receiptSubtitle.trim() && (
            <div
              style={{ color: accent }}
              className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em]"
            >
              {design.receiptSubtitle}
            </div>
          )}

          <div className="mt-1.5 font-medium text-[11.5px] text-slate-800">
            {settings.shopName}
          </div>
          <div className="text-[10.5px] text-slate-600">{settings.address}</div>
          <div className="text-[10.5px] text-slate-600 font-tabular">
            ĐT: {settings.phone}
          </div>
        </div>

        {/* Order Meta Bar (Double Line Accent like sample) */}
        <div
          style={{
            borderColor: isClassic ? '#CBD5E1' : `${accent}66`,
          }}
          className="py-2 border-b space-y-1 text-[11px]"
        >
          <div className="flex items-center justify-between gap-2 font-tabular">
            <span style={{ color: isClassic ? '#475569' : accent }} className="font-medium">
              MÃ ĐƠN: <strong className="text-slate-900">{order.orderNumber}</strong>
            </span>
            <span style={{ color: isClassic ? '#475569' : accent }} className="font-medium">
              {formatDateTimeVn(order.createdAt)}
            </span>
          </div>

          <div className="flex justify-between gap-2 pt-0.5">
            <span className="text-slate-600">Khách hàng:</span>
            <span className="font-medium text-right text-slate-900">{order.customerName}</span>
          </div>
          {order.customerPhone && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-600">Điện thoại:</span>
              <span className="font-tabular">{order.customerPhone}</span>
            </div>
          )}
          {order.customerCccd && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-600">CCCD:</span>
              <span className="font-tabular">{order.customerCccd}</span>
            </div>
          )}
          <div className="flex justify-between gap-2 font-medium">
            <span className="text-slate-600">Lịch thuê ({order.rentalDays} ngày):</span>
            <span className="font-tabular text-slate-900">
              {formatDateVn(order.pickupDate)} → {formatDateVn(order.returnDate)}
            </span>
          </div>
        </div>

        {/* Items Header + Rows */}
        <div
          style={{ borderColor: isClassic ? '#CBD5E1' : `${accent}66` }}
          className="py-2.5 border-b"
        >
          <div
            style={{
              borderColor: isClassic ? '#E2E8F0' : `${accent}55`,
              color: isClassic ? '#475569' : accent,
            }}
            className="grid grid-cols-12 font-semibold text-[10.5px] uppercase tracking-wider pb-1 border-b"
          >
            <span className="col-span-6">Sản phẩm</span>
            <span className="col-span-2 text-center">SL</span>
            <span className="col-span-4 text-right">Thành tiền</span>
          </div>

          <div className="divide-y divide-slate-100">
            {order.items.map((item) => {
              const lineTotal = getLineItemNetTotal(item, order.rentalDays);
              return (
                <div key={item.lineId} className="py-1.5">
                  <div className="grid grid-cols-12 items-start">
                    <div className="col-span-6 pr-1">
                      <div className="font-medium text-slate-900">{item.name}</div>
                      <div className="text-[10px] text-slate-500">
                        {item.sku} · Size {item.size}
                      </div>
                    </div>
                    <div className="col-span-2 text-center font-tabular text-slate-800">
                      {item.quantity}
                    </div>
                    <div className="col-span-4 text-right font-tabular font-normal text-slate-900">
                      {formatVnd(lineTotal)}
                    </div>
                  </div>
                  {item.itemNote && (
                    <div className="text-[10px] text-slate-600 italic mt-0.5">
                      * {item.itemNote}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Totals */}
        <div
          style={{ borderColor: isClassic ? '#CBD5E1' : `${accent}66` }}
          className="py-2.5 border-b space-y-1"
        >
          <div className="flex justify-between text-[11.5px]">
            <span className="text-slate-600">Tạm tính:</span>
            <span className="font-tabular">{formatVnd(order.subtotal)}</span>
          </div>
          {order.discountTotal > 0 && (
            <div className="flex justify-between text-[11.5px]">
              <span className="text-slate-600">
                Giảm giá {order.promoCodeUsed ? `(${order.promoCodeUsed})` : ''}:
              </span>
              <span className="font-tabular">-{formatVnd(order.discountTotal)}</span>
            </div>
          )}
          {order.shippingFee > 0 && (
            <div className="flex justify-between text-[11.5px]">
              <span className="text-slate-600">Phí ship:</span>
              <span className="font-tabular">{formatVnd(order.shippingFee)}</span>
            </div>
          )}
          {(order.rescheduleFee || 0) > 0 && (
            <div className="flex justify-between text-[11.5px]">
              <span className="text-slate-600">Phí dời lịch:</span>
              <span className="font-tabular">+{formatVnd(order.rescheduleFee || 0)}</span>
            </div>
          )}
          {order.lateFee > 0 && (
            <div className="flex justify-between text-[11.5px] text-rose-700">
              <span>Phí trả muộn:</span>
              <span className="font-tabular">+{formatVnd(order.lateFee)}</span>
            </div>
          )}
          {order.damageFee > 0 && (
            <div className="flex justify-between text-[11.5px] text-rose-700">
              <span>Phí hư hỏng / giặt tẩy:</span>
              <span className="font-tabular">+{formatVnd(order.damageFee)}</span>
            </div>
          )}

          <div
            style={{ borderColor: isClassic ? '#E2E8F0' : `${accent}55` }}
            className="flex items-baseline justify-between pt-1.5 pb-1 border-t"
          >
            <span
              style={{ color: isClassic ? '#0F172A' : accent }}
              className={
                isCoquette && design.titleFont === 'script'
                  ? 'font-receipt-script text-[20px] leading-none'
                  : 'text-sm font-semibold'
              }
            >
              {isCoquette ? 'Total:' : 'Tổng tiền thuê:'}
            </span>
            <span
              style={{ color: isClassic ? '#0F172A' : accent }}
              className="font-tabular text-[15px] font-semibold"
            >
              {formatVnd(order.totalAmount)}
            </span>
          </div>

          {!isTempBill && (
            <>
              <div className="flex justify-between text-[11.5px]">
                <span className="text-slate-600">Đã thanh toán / Cọc:</span>
                <span className="font-tabular font-medium">
                  {formatVnd(order.paidAmount)}
                </span>
              </div>
              <div className="flex justify-between text-[11.5px] font-semibold">
                <span>Còn lại phải thu:</span>
                <span className="font-tabular">{formatVnd(order.remainingAmount)}</span>
              </div>
            </>
          )}
        </div>

        {/* Heart Payment Selector (like sample image) + Collateral Info */}
        <div
          style={{ borderColor: isClassic ? '#CBD5E1' : `${accent}66` }}
          className="py-2.5 border-b space-y-1.5 text-[11px]"
        >
          {!isClassic && design.showPaymentHearts && (
            <div
              style={{ color: accent }}
              className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 py-1 text-[10px] font-medium tracking-wide uppercase"
            >
              {(
                [
                  { id: 'cash', label: 'TIỀN MẶT' },
                  { id: 'transfer', label: 'CHUYỂN KHOẢN' },
                  { id: 'card', label: 'QUẸT THẺ' },
                  { id: 'ewallet', label: 'VÍ ĐIỆN TỬ' },
                ] as { id: PaymentMethod; label: string }[]
              ).map((m) => {
                const selected = activeMethodsSet.has(m.id);
                return (
                  <span key={m.id} className="inline-flex items-center gap-1">
                    <span className="text-[11px] leading-none">
                      {selected ? '♥' : '♡'}
                    </span>
                    <span className={selected ? 'underline font-semibold' : ''}>
                      {m.label}
                    </span>
                  </span>
                );
              })}
            </div>
          )}

          {!isTempBill && order.paymentHistory.length > 1 && (
            <div className="space-y-0.5 pt-0.5 pb-1 border-b border-dashed border-slate-200">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Chi tiết các khoản thanh toán:
              </div>
              {order.paymentHistory.map((p) => (
                <div key={p.id} className="flex justify-between gap-2 text-[10.5px]">
                  <span className="text-slate-600 truncate">
                    {p.category === 'deposit_offset'
                      ? 'Cấn trừ tiền cọc'
                      : getPaymentMethodLabel(p.method)}
                    {p.bankLabel ? ` (${p.bankLabel.split(' · ')[0]})` : ''}
                  </span>
                  <span className="font-tabular font-medium shrink-0">
                    {formatVnd(p.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-between">
            <span className="text-slate-600">Tiền cọc:</span>
            <span className="font-medium">
              {getCollateralLabel(order.collateralType, order.cccdVerifiedNoDeposit)}
            </span>
          </div>
          {order.securityDeposit > 0 && (
            <div className="flex justify-between">
              <span className="text-slate-600">
                Số tiền cọc{order.depositMethod ? ` (${getPaymentMethodLabel(order.depositMethod)})` : ''}:
              </span>
              <span className="font-tabular font-medium">
                {formatVnd(order.securityDeposit)}
              </span>
            </div>
          )}
          {(order.depositOffsetAmount || 0) > 0 && (
            <div className="flex justify-between text-slate-700">
              <span>Đã cấn trừ từ tiền cọc:</span>
              <span className="font-tabular font-medium">
                {formatVnd(order.depositOffsetAmount || 0)}
              </span>
            </div>
          )}
          {order.collateralNote && (
            <div className="text-slate-600">Chi tiết tiền cọc: {order.collateralNote}</div>
          )}
          {order.isDeliveryLater && (
            <div className="text-slate-700 space-y-0.5">
              <div className="font-medium">
                Giao tận nơi: {formatDateVn(order.deliveryDate || order.pickupDate)}
                {order.deliveryTime ? ` lúc ${order.deliveryTime}` : ''}
              </div>
              {order.shippingAddress && (
                <div className="text-slate-600">Địa chỉ: {order.shippingAddress}</div>
              )}
            </div>
          )}
          {order.orderNote && (
            <div className="text-slate-600">Ghi chú: {order.orderNote}</div>
          )}
          {(isClassic || !design.showPaymentHearts) &&
            order.paymentHistory.length === 1 &&
            !isTempBill && (
              <div className="text-slate-600">
                Hình thức: {getPaymentMethodLabel(order.paymentHistory[0].method)}
                {order.paymentHistory[0].bankLabel
                  ? ` (${order.paymentHistory[0].bankLabel})`
                  : ''}
              </div>
            )}
        </div>

        {/* Footer & Decorative Barcode */}
        <div className="pt-2.5 text-center text-[10.5px] text-slate-600 space-y-2">
          {design.showBankInfo && bankLabel && (
            <div
              style={{
                backgroundColor: isClassic ? '#F8FAFC' : `${accent}12`,
                borderColor: isClassic ? '#E2E8F0' : `${accent}33`,
              }}
              className="text-[10px] font-tabular text-slate-700 p-1.5 rounded border"
            >
              CK: {bankLabel}
            </div>
          )}

          {settings.receiptFooterNote && (
            <p className="leading-snug">{settings.receiptFooterNote}</p>
          )}

          {!isClassic && design.showBarcode && (
            <div className="pt-1 space-y-1">
              {design.barcodeCaption.trim() && (
                <div
                  style={{ color: accent }}
                  className="text-[9px] font-semibold uppercase tracking-[0.1em]"
                >
                  {design.barcodeCaption}
                </div>
              )}
              <DecorativeBarcode seedText={order.orderNumber} color={accent} />
            </div>
          )}

          <p className="font-medium text-slate-800 pt-0.5">
            {isTempBill
              ? 'Phiếu tạm tính — Chưa xuất đồ'
              : 'Xin cảm ơn và hẹn gặp lại!'}
          </p>
        </div>
      </div>
    </div>
  );
}
