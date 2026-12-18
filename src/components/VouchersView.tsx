import { useState } from 'react';
import { ArrowsClockwise, Plus, Ticket, Trash } from '@phosphor-icons/react';
import type { PosStoreData, Promotion } from '../types/pos';
import { addDaysIso, formatDateVn, formatVnd, getTodayIso } from '../utils/format';

interface VouchersViewProps {
  store: PosStoreData;
  onUpsertPromo: (p: Promotion) => void;
  onDeletePromo: (id: string) => void;
}

export function VouchersView({
  store,
  onUpsertPromo,
  onDeletePromo,
}: VouchersViewProps) {
  const today = getTodayIso();

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<'percent' | 'fixed'>('percent');
  const [value, setValue] = useState<number>(10);
  const [maxDiscount, setMaxDiscount] = useState<number>(0);
  const [unlimitedMaxDiscount, setUnlimitedMaxDiscount] = useState<boolean>(true);
  const [minOrderAmount, setMinOrderAmount] = useState<number>(300000);
  const [validFrom, setValidFrom] = useState<string>(today);
  const [validTo, setValidTo] = useState<string>(addDaysIso(today, 30));
  const [usageLimit, setUsageLimit] = useState<number>(1);
  const [unlimitedUsage, setUnlimitedUsage] = useState<boolean>(false);
  const [customerId, setCustomerId] = useState<string>('');

  function generateRandomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    setCode(`LA-${suffix}`);
  }

  function handleCreateVoucher(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    onUpsertPromo({
      id: `promo-${Date.now()}`,
      code: code.trim().toUpperCase(),
      name: name.trim(),
      type,
      value: Math.max(0, value),
      maxDiscount:
        type === 'percent' && !unlimitedMaxDiscount && maxDiscount > 0
          ? maxDiscount
          : undefined,
      minOrderAmount: Math.max(0, minOrderAmount),
      validFrom: validFrom || undefined,
      validTo: validTo || undefined,
      usageLimit: !unlimitedUsage && usageLimit > 0 ? usageLimit : undefined,
      usedCount: 0,
      customerId: customerId || null,
      active: true,
    });
    setCode('');
    setName('');
    setCustomerId('');
  }

  const customerMap = new Map(store.customers.map((c) => [c.id, c]));

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] placeholder:text-[#919EAB] dark:placeholder:text-[#64748B] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="h-screen overflow-y-auto p-4 space-y-3.5">
      <header className="haravan-card rounded-lg px-5 py-3.5">
        <h1 className="text-[20px] font-semibold tracking-tight text-[#212B36] dark:text-[#F1F5F9]">
          Mã giảm giá
        </h1>
      </header>

      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        <form
          onSubmit={handleCreateVoucher}
          className="lg:col-span-5 haravan-card rounded-lg p-5 space-y-4 h-fit"
        >
          <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9] border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
            Tạo mã giảm giá mới
          </h2>

          <div>
            <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
              Mã giảm giá *
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="VD: VIPTHU20 hoặc LA-8A92B1"
                className={`flex-1 min-h-[38px] px-3 py-1.5 text-sm font-tabular uppercase rounded-md ${inputBase}`}
              />
              <button
                type="button"
                onClick={generateRandomCode}
                title="Tạo mã ngẫu nhiên"
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
              >
                <ArrowsClockwise className="w-3.5 h-3.5 text-[#0066FF] dark:text-[#60A5FA]" />
                Tạo mã ngẫu nhiên
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
              Tên chương trình / Ghi chú *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="VD: Mã giảm giá tặng cô dâu Minh Thư"
              className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Hình thức giảm
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as 'percent' | 'fixed')}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
              >
                <option value="percent">Giảm theo %</option>
                <option value="fixed">Giảm tiền cố định (₫)</option>
              </select>
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Giá trị giảm {type === 'percent' ? '(%)' : '(₫)'}
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={value}
                onChange={(e) => setValue(Number(e.target.value) || 0)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Đơn tối thiểu (₫)
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(Number(e.target.value) || 0)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>
            {type === 'percent' ? (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                    Giảm tối đa (₫)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#454F5B] dark:text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={unlimitedMaxDiscount}
                      onChange={(e) => setUnlimitedMaxDiscount(e.target.checked)}
                      className="rounded border-[#C4CDD5] text-[#0066FF]"
                    />
                    Không giới hạn
                  </label>
                </div>
                <input
                  type="number"
                  min={0}
                  step={1}
                  disabled={unlimitedMaxDiscount}
                  value={unlimitedMaxDiscount ? 0 : maxDiscount}
                  onChange={(e) => setMaxDiscount(Number(e.target.value) || 0)}
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md disabled:opacity-50 ${inputBase}`}
                />
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                    Số lượt dùng tối đa
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#454F5B] dark:text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={unlimitedUsage}
                      onChange={(e) => setUnlimitedUsage(e.target.checked)}
                      className="rounded border-[#C4CDD5] text-[#0066FF]"
                    />
                    Không giới hạn
                  </label>
                </div>
                <input
                  type="number"
                  min={1}
                  disabled={unlimitedUsage}
                  value={unlimitedUsage ? '' : usageLimit}
                  placeholder={unlimitedUsage ? 'Không giới hạn' : ''}
                  onChange={(e) => setUsageLimit(Math.max(1, Number(e.target.value) || 1))}
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md disabled:opacity-50 ${inputBase}`}
                />
              </div>
            )}
          </div>

          {type === 'percent' && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Số lượt dùng tối đa
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-[#454F5B] dark:text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={unlimitedUsage}
                    onChange={(e) => setUnlimitedUsage(e.target.checked)}
                    className="rounded border-[#C4CDD5] text-[#0066FF]"
                  />
                  Không giới hạn
                </label>
              </div>
              <input
                type="number"
                min={1}
                disabled={unlimitedUsage}
                value={unlimitedUsage ? '' : usageLimit}
                placeholder={unlimitedUsage ? 'Không giới hạn' : ''}
                onChange={(e) => setUsageLimit(Math.max(1, Number(e.target.value) || 1))}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md disabled:opacity-50 ${inputBase}`}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Hiệu lực từ ngày
              </label>
              <input
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-[13px] font-tabular rounded-md ${inputBase}`}
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Đến hết ngày
              </label>
              <input
                type="date"
                value={validTo}
                min={validFrom}
                onChange={(e) => setValidTo(e.target.value)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-[13px] font-tabular rounded-md ${inputBase}`}
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
              Phạm vi áp dụng
            </label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
            >
              <option value="">Tất cả khách hàng</option>
              {store.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  Riêng khách: {c.name} ({c.phone})
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer"
          >
            <Plus weight="bold" className="w-4 h-4" />
            Lưu mã giảm giá
          </button>
        </form>

        <div className="lg:col-span-7 haravan-card rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
            <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
              Danh sách mã giảm giá ({store.promotions.length})
            </h2>
          </div>

          {store.promotions.length === 0 ? (
            <div className="py-16 text-center">
              <Ticket className="w-10 h-10 text-[#919EAB] dark:text-[#4B5563] mx-auto mb-3" />
              <p className="text-sm font-medium text-[#212B36] dark:text-[#F1F5F9]">
                Chưa có mã giảm giá nào được tạo
              </p>
              <p className="text-[13px] text-[#637381] dark:text-[#94A3B8] mt-1">
                Sử dụng biểu mẫu bên trái để tạo mã giảm giá mới cho khách hàng.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#DFE3E8] dark:divide-[#2D3748]">
              {store.promotions.map((p) => {
                const targetCust = p.customerId ? customerMap.get(p.customerId) : null;
                return (
                  <div
                    key={p.id}
                    className="py-3.5 flex items-start justify-between gap-4 text-[13px]"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-tabular text-sm font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                          {p.code}
                        </span>
                        <span className="text-[#919EAB]">·</span>
                        <span className="font-medium text-[#212B36] dark:text-[#F1F5F9] text-sm">
                          {p.name}
                        </span>
                      </div>
                      <div className="text-[#454F5B] dark:text-[#CBD5E1] font-tabular font-normal">
                        Giảm{' '}
                        <span className="font-medium text-[#212B36] dark:text-[#F1F5F9]">
                          {p.type === 'percent' ? `${p.value}%` : formatVnd(p.value)}
                        </span>
                        {p.maxDiscount ? ` (tối đa ${formatVnd(p.maxDiscount)})` : ''} · Đơn từ{' '}
                        {formatVnd(p.minOrderAmount)}
                      </div>
                      <div className="text-[#637381] dark:text-[#94A3B8] flex flex-wrap items-center gap-2 font-tabular font-normal">
                        {p.validFrom && p.validTo && (
                          <span>
                            Hạn: {formatDateVn(p.validFrom)} → {formatDateVn(p.validTo)}
                          </span>
                        )}
                        <span>
                          · Đã dùng: {p.usedCount}
                          {p.usageLimit ? `/${p.usageLimit}` : ' (Không giới hạn)'}
                        </span>
                        {targetCust && (
                          <span className="text-[#0066FF] dark:text-[#60A5FA] font-medium">
                            · Riêng: {targetCust.name}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpsertPromo({ ...p, active: !p.active })}
                        className={`px-3 py-1 rounded border text-xs font-medium cursor-pointer transition-colors ${
                          p.active
                            ? 'bg-[#E6F6F0] border-[#B7E4D3] text-[#007B55] dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'
                            : 'bg-[#F4F6F8] border-[#DFE3E8] text-[#637381] dark:bg-white/[0.06] dark:border-white/[0.1] dark:text-[#94A3B8]'
                        }`}
                      >
                        {p.active ? 'Đang bật' : 'Tạm tắt'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePromo(p.id)}
                        aria-label="Xóa mã giảm giá"
                        className="p-1.5 text-[#919EAB] hover:text-[#B72136] dark:hover:text-rose-400 rounded-md hover:bg-[#FFEBE9] dark:hover:bg-rose-500/10 cursor-pointer transition-colors"
                      >
                        <Trash className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
