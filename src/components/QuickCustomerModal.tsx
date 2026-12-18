import { useMemo, useRef, useState } from 'react';
import { Camera, Trash, X } from '@phosphor-icons/react';
import type { Customer } from '../types/pos';
import { compressImageToDataUrl } from '../utils/format';

interface QuickCustomerModalProps {
  initialCustomer?: Customer | null;
  initialPhoneOrName?: string;
  existingCustomers?: Customer[];
  onSelectExistingCustomer?: (customer: Customer) => void;
  onClose: () => void;
  onSave: (customer: Customer) => void;
}

export function QuickCustomerModal({
  initialCustomer,
  initialPhoneOrName = '',
  existingCustomers = [],
  onSelectExistingCustomer,
  onClose,
  onSave,
}: QuickCustomerModalProps) {
  const isDigitOnly = /^\d+$/.test(initialPhoneOrName.trim());
  const [name, setName] = useState(
    initialCustomer?.name ?? (!isDigitOnly ? initialPhoneOrName : '')
  );
  const [phone, setPhone] = useState(
    initialCustomer?.phone ?? (isDigitOnly ? initialPhoneOrName : '')
  );
  const [cccd, setCccd] = useState(initialCustomer?.cccd ?? '');
  const [cccdImage, setCccdImage] = useState(initialCustomer?.cccdImage ?? '');
  const [address, setAddress] = useState(initialCustomer?.address ?? '');
  const [measurementsNote, setMeasurementsNote] = useState(
    initialCustomer?.measurementsNote ?? ''
  );
  const [nameError, setNameError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [imageError, setImageError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const duplicateCustomer = useMemo(() => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 6) return null;
    return (
      existingCustomers.find(
        (c) =>
          c.id !== initialCustomer?.id &&
          c.phone.replace(/\D/g, '') === digits
      ) ?? null
    );
  }, [existingCustomers, phone, initialCustomer?.id]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageError('');
    try {
      const dataUrl = await compressImageToDataUrl(file, 720);
      setCccdImage(dataUrl);
    } catch {
      setImageError('Không thể đọc file ảnh CCCD.');
    }
    e.target.value = '';
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nextNameErr = !name.trim() ? 'Cần nhập tên khách.' : '';
    const nextPhoneErr = !phone.trim() ? 'Cần nhập số điện thoại.' : '';
    setNameError(nextNameErr);
    setPhoneError(nextPhoneErr);
    if (nextNameErr || nextPhoneErr) return;

    onSave({
      id: initialCustomer?.id ?? `cust-${Date.now()}`,
      name: name.trim(),
      phone: phone.trim(),
      cccd: cccd.trim(),
      cccdImage: cccdImage || undefined,
      address: address.trim(),
      measurementsNote: measurementsNote.trim(),
      createdAt: initialCustomer?.createdAt ?? new Date().toISOString(),
    });
  }

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] placeholder:text-[#919EAB] dark:placeholder:text-[#64748B] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="customer-modal-title"
        className="w-full max-w-md haravan-card rounded-lg shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFE3E8] dark:border-[#2D3748]">
          <h2 id="customer-modal-title" className="text-[17px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
            {initialCustomer ? 'Sửa thông tin khách' : 'Thêm khách'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 inline-flex items-center justify-center text-[#454F5B] hover:text-[#212B36] dark:hover:text-white rounded-md hover:bg-[#F4F6F8] dark:hover:bg-white/10 cursor-pointer transition-colors"
          >
            <X weight="bold" className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          <div>
            <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
              Họ và tên <span className="text-[#B72136]">*</span>
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError && e.target.value.trim()) setNameError('');
              }}
              placeholder="Ví dụ: Nguyễn Thị Lan Anh"
              className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
            />
            {nameError && (
              <p className="mt-1 text-xs font-medium text-[#B72136] dark:text-rose-300">
                {nameError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Số điện thoại <span className="text-[#B72136]">*</span>
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (phoneError && e.target.value.trim()) setPhoneError('');
                }}
                placeholder="090xxxxxxx"
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
              {phoneError && (
                <p className="mt-1 text-xs font-medium text-[#B72136] dark:text-rose-300">
                  {phoneError}
                </p>
              )}
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Số CCCD / Giấy tờ
              </label>
              <input
                type="text"
                value={cccd}
                onChange={(e) => setCccd(e.target.value)}
                placeholder="12 số CCCD"
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
              />
            </div>
          </div>

          {duplicateCustomer && (
            <div className="px-3.5 py-2.5 rounded-md border border-[#FFE1A8] dark:border-amber-500/35 bg-[#FFF7E6] dark:bg-amber-500/15 text-[13px] text-[#7A4F01] dark:text-amber-200 flex items-center justify-between gap-2">
              <span>
                Số này đã có trong hồ sơ của{' '}
                <strong className="font-semibold">{duplicateCustomer.name}</strong>
              </span>
              {onSelectExistingCustomer && (
                <button
                  type="button"
                  onClick={() => onSelectExistingCustomer(duplicateCustomer)}
                  className="px-2.5 py-1 text-xs font-medium bg-white dark:bg-[#1E293B] border border-[#FFE1A8] dark:border-amber-500/40 rounded text-[#7A4F01] dark:text-amber-200 hover:bg-[#FFFDF7] cursor-pointer shrink-0"
                >
                  Dùng hồ sơ này
                </button>
              )}
            </div>
          )}

          <div>
            <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
              {cccdImage ? 'Đã có ảnh CCCD, không cần chụp lại' : 'Ảnh CCCD'}
            </label>
            {cccdImage ? (
              <div className="relative haravan-subtle rounded-md overflow-hidden">
                <img
                  src={cccdImage}
                  alt="Ảnh CCCD khách hàng"
                  className="w-full max-h-44 object-contain"
                />
                <button
                  type="button"
                  onClick={() => setCccdImage('')}
                  className="absolute top-2 right-2 p-1.5 bg-white dark:bg-[#18202C] text-[#B72136] dark:text-rose-400 rounded-md border border-[#DFE3E8] dark:border-[#2D3748] hover:bg-[#FFEBE9] cursor-pointer"
                  aria-label="Xóa ảnh CCCD"
                >
                  <Trash className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-3.5 px-4 border border-dashed border-[#C4CDD5] dark:border-[#374151] rounded-md text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] hover:border-[#0066FF] hover:text-[#0066FF] dark:hover:text-[#60A5FA] hover:bg-[#EEF4FF] dark:hover:bg-[#0066FF]/10 flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Camera className="w-4 h-4" />
                Tải lên hoặc chụp ảnh CCCD
              </button>
            )}
            {imageError && (
              <p className="mt-1 text-xs font-medium text-[#B72136] dark:text-rose-300">
                {imageError}
              </p>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
              Địa chỉ
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Số nhà, đường, quận/huyện..."
              className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
              Số đo và ghi chú
            </label>
            <textarea
              rows={2}
              value={measurementsNote}
              onChange={(e) => setMeasurementsNote(e.target.value)}
              placeholder="Ví dụ: Cao 1m60, nặng 49kg, hay lên gấu 2cm..."
              className={`w-full px-3 py-2 text-sm rounded-md resize-none ${inputBase}`}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DFE3E8] dark:border-[#2D3748]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium btn-haravan-secondary rounded-md cursor-pointer whitespace-nowrap"
            >
              Đóng
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
            >
              Lưu khách hàng
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
