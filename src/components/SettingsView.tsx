import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowSquareOut,
  ArrowsClockwise,
  Buildings,
  Check,
  DownloadSimple,
  FolderOpen,
  HardDrive,
  Image,
  LinkBreak,
  LockKey,
  Palette,
  Plus,
  Printer,
  Sparkle,
  Star,
  Trash,
  UploadSimple,
  Warning,
  X,
} from '@phosphor-icons/react';
import { DEFAULT_RECEIPT_DESIGN } from '../data/seedData';
import type {
  BankAccount,
  PosStoreData,
  ReceiptDesignConfig,
  ReceiptTemplateStyle,
  ReceiptTitleFont,
  RentalOrder,
  ShopSettings,
} from '../types/pos';
import {
  compressImageToDataUrl,
  formatBankAccountLabel,
  getTodayIso,
} from '../utils/format';
import { getVietnamDateIso } from '../utils/dailyBackup';
import type { StorageStatus } from '../utils/localPersistence';
import { ReceiptPreviewCard } from './ReceiptPreviewCard';

const POPULAR_BANKS = [
  'Vietcombank',
  'Techcombank',
  'MB Bank',
  'ACB',
  'BIDV',
  'VietinBank',
  'VPBank',
  'TPBank',
  'Sacombank',
  'Agribank',
  'VIB',
  'HDBank',
];

const RESET_APP_PIN = '14061992';

interface SettingsViewProps {
  store: PosStoreData;
  storageStatus: StorageStatus;
  isSaving?: boolean;
  onUpdateSettings: (s: ShopSettings) => void;
  onImportStore: (data: PosStoreData) => void;
  onResetSeed: () => void | Promise<void>;
  onChooseLocalFolder: () => Promise<{ ok: boolean; message: string }>;
  onReconnectLocalFolder: () => Promise<{ ok: boolean; message: string }>;
  onDisconnectLocalFolder: () => Promise<void>;
  onOpenLocalFolder: () => Promise<void>;
  onEnsureDailyBackup?: () => Promise<void>;
}

const RECEIPT_ACCENT_PRESETS = [
  { label: 'Hồng Phấn', color: '#E57399', tint: '#FFF9FB' },
  { label: 'Đỏ Son', color: '#C93B4B', tint: '#FFF9FA' },
  { label: 'Xanh Lam', color: '#0066FF', tint: '#F8FAFF' },
  { label: 'Nâu Trà Sữa', color: '#8D6E63', tint: '#FDFBF9' },
  { label: 'Đen Cổ Điển', color: '#1E2430', tint: '#FFFFFF' },
];

export function SettingsView({
  store,
  storageStatus,
  isSaving = false,
  onUpdateSettings,
  onImportStore,
  onResetSeed,
  onChooseLocalFolder,
  onReconnectLocalFolder,
  onDisconnectLocalFolder,
  onOpenLocalFolder,
  onEnsureDailyBackup,
}: SettingsViewProps) {
  const [settingsTab, setSettingsTab] = useState<'general' | 'receipt'>('general');
  const [settingsForm, setSettingsForm] = useState<ShopSettings>(store.settings);
  const [savedNotice, setSavedNotice] = useState('');
  const [isFolderBusy, setIsFolderBusy] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetPinInput, setResetPinInput] = useState('');
  const [resetPinError, setResetPinError] = useState('');
  const [isResettingApp, setIsResettingApp] = useState(false);

  const [newBankName, setNewBankName] = useState('');
  const [newAccountNumber, setNewAccountNumber] = useState('');
  const [newAccountHolder, setNewAccountHolder] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSettingsForm(store.settings);
  }, [store.settings]);

  const receiptDesign: ReceiptDesignConfig = useMemo(
    () => ({
      ...DEFAULT_RECEIPT_DESIGN,
      ...(settingsForm.receiptDesign ?? {}),
    }),
    [settingsForm.receiptDesign]
  );

  const sampleReceiptOrder: RentalOrder = useMemo(() => {
    const today = getTodayIso();
    return (
      store.orders[0] ?? {
        id: 'sample-preview',
        orderNumber: 'AD-2611-008',
        createdAt: new Date().toISOString(),
        status: 'renting',
        customerId: null,
        customerName: 'Nguyễn Minh Thư',
        customerPhone: '0908 123 456',
        customerCccd: '079196001234',
        pickupDate: today,
        returnDate: today,
        rentalDays: 1,
        items: [
          {
            lineId: 'sample-line-1',
            productId: 'prod-1',
            sku: 'AD-CUOI-01',
            name: 'Áo Dài Cưới Phượng Hoàng Lụa Đỏ',
            size: 'M',
            quantity: 1,
            originalPrice: 950000,
            unitPrice: 950000,
            discountAmount: 0,
            extraDayFee: 180000,
            itemNote: '',
            image: '',
          },
          {
            lineId: 'sample-line-2',
            productId: 'prod-6',
            sku: 'PK-KD-06',
            name: 'Bộ Khăn Đóng Nhung & Ví Thêu Tay',
            size: 'FreeSize',
            quantity: 1,
            originalPrice: 180000,
            unitPrice: 180000,
            discountAmount: 0,
            extraDayFee: 40000,
            itemNote: '',
            image: '',
          },
        ],
        subtotal: 1130000,
        discountTotal: 0,
        shippingFee: 0,
        totalAmount: 1130000,
        paidAmount: 600000,
        remainingAmount: 530000,
        securityDeposit: 0,
        cccdVerifiedNoDeposit: true,
        collateralType: 'none',
        collateralNote: 'Đã xác minh CCCD',
        lateFee: 0,
        damageFee: 0,
        depositRefunded: false,
        isDeliveryLater: false,
        shippingAddress: '',
        orderNote: '',
        paymentHistory: [
          {
            id: 'sample-pay-1',
            amount: 600000,
            method: 'cash',
            note: 'Trả trước',
            timestamp: new Date().toISOString(),
          },
        ],
      }
    );
  }, [store.orders]);

  function updateReceiptDesign(patch: Partial<ReceiptDesignConfig>, notice?: string) {
    applySettingsUpdate(
      {
        ...settingsForm,
        receiptDesign: {
          ...receiptDesign,
          ...patch,
        },
      },
      notice
    );
  }

  function applyReceiptTemplatePreset(template: ReceiptTemplateStyle) {
    if (template === 'coquette_ribbon') {
      updateReceiptDesign(
        {
          template: 'coquette_ribbon',
          accentColor: '#E57399',
          paperTint: '#FFF9FB',
          titleFont: 'script',
          receiptTitle: 'Receipt',
          receiptSubtitle: 'THANK YOU FOR YOUR PURCHASE!',
          barcodeCaption: 'CẢM ƠN QUÝ KHÁCH ĐÃ ĐỒNG HÀNH CÙNG TIỆM',
          showCornerBows: true,
          showDashedFrame: true,
          showBarcode: true,
          showPaymentHearts: true,
        },
        'Đã áp dụng mẫu hóa đơn Nơ Hồng.'
      );
      return;
    }
    if (template === 'atelier_editorial') {
      updateReceiptDesign(
        {
          template: 'atelier_editorial',
          accentColor: '#8D6E63',
          paperTint: '#FDFBF9',
          titleFont: 'serif',
          receiptTitle: 'Phiếu Thuê Áo Dài',
          receiptSubtitle: 'TRÂN TRỌNG CẢM ƠN QUÝ KHÁCH',
          barcodeCaption: 'MÃ ĐƠN ĐỐI SOÁT KHI TRẢ ĐỒ',
          showCornerBows: false,
          showDashedFrame: true,
          showBarcode: true,
          showPaymentHearts: false,
        },
        'Đã áp dụng mẫu hóa đơn Atelier Thanh Lịch.'
      );
      return;
    }
    updateReceiptDesign(
      {
        template: 'classic',
        accentColor: '#1E2430',
        paperTint: '#FFFFFF',
        titleFont: 'sans',
        receiptTitle: settingsForm.shopName || 'Áo Dài Em Lụa',
        receiptSubtitle: 'PHIẾU THUÊ ÁO DÀI',
        showCornerBows: false,
        showDashedFrame: false,
        showBarcode: false,
        showPaymentHearts: false,
      },
      'Đã chuyển về mẫu hóa đơn in nhiệt cơ bản.'
    );
  }

  async function handleUploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 320);
      updateReceiptDesign({ logoImage: dataUrl }, 'Đã tải logo lên hóa đơn.');
    } catch {
      showNotice('Không thể đọc file ảnh logo.');
    }
    e.target.value = '';
  }

  function showNotice(msg: string) {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(''), 2800);
  }

  function openResetModal() {
    setResetPinInput('');
    setResetPinError('');
    setShowResetModal(true);
  }

  function closeResetModal() {
    if (isResettingApp) return;
    setShowResetModal(false);
    setResetPinInput('');
    setResetPinError('');
  }

  async function handleConfirmResetApp(e: React.FormEvent) {
    e.preventDefault();
    if (resetPinInput.trim() !== RESET_APP_PIN) {
      setResetPinError('Mã PIN xác nhận không đúng. Vui lòng thử lại.');
      return;
    }
    setIsResettingApp(true);
    try {
      await onResetSeed();
      setShowResetModal(false);
      setResetPinInput('');
      setResetPinError('');
      showNotice('Đã khôi phục ứng dụng về trạng thái trống.');
    } finally {
      setIsResettingApp(false);
    }
  }

  function applySettingsUpdate(next: ShopSettings, notice?: string) {
    const primary =
      next.bankAccounts.find((b) => b.isDefault) ?? next.bankAccounts[0];
    const synced: ShopSettings = {
      ...next,
      bankInfo: primary ? formatBankAccountLabel(primary) : '',
    };
    setSettingsForm(synced);
    onUpdateSettings(synced);
    if (notice) showNotice(notice);
  }

  function handleFieldChange<K extends keyof ShopSettings>(
    key: K,
    value: ShopSettings[K]
  ) {
    applySettingsUpdate({ ...settingsForm, [key]: value });
  }

  function handleAddBankAccount(e: React.FormEvent) {
    e.preventDefault();
    const bankName = newBankName.trim();
    const accountNumber = newAccountNumber.trim();
    const accountHolder = newAccountHolder.trim().toUpperCase();
    if (!bankName || !accountNumber || !accountHolder) {
      showNotice('Vui lòng nhập đầy đủ Tên ngân hàng, Số tài khoản và Người nhận.');
      return;
    }

    const newEntry: BankAccount = {
      id: `bank-${Date.now()}`,
      bankName,
      accountNumber,
      accountHolder,
      isDefault: settingsForm.bankAccounts.length === 0,
    };
    applySettingsUpdate(
      {
        ...settingsForm,
        bankAccounts: [...settingsForm.bankAccounts, newEntry],
      },
      `Đã thêm tài khoản ${bankName} và tự động lưu.`
    );
    setNewBankName('');
    setNewAccountNumber('');
    setNewAccountHolder('');
  }

  function handleSetDefaultBank(bankId: string) {
    applySettingsUpdate(
      {
        ...settingsForm,
        bankAccounts: settingsForm.bankAccounts.map((b) => ({
          ...b,
          isDefault: b.id === bankId,
        })),
      },
      'Đã đặt tài khoản ngân hàng mặc định.'
    );
  }

  function handleDeleteBank(bankId: string) {
    const remaining = settingsForm.bankAccounts.filter((b) => b.id !== bankId);
    if (remaining.length > 0 && !remaining.some((b) => b.isDefault)) {
      remaining[0] = { ...remaining[0], isDefault: true };
    }
    applySettingsUpdate(
      {
        ...settingsForm,
        bankAccounts: remaining,
      },
      'Đã xóa tài khoản ngân hàng.'
    );
  }

  function handleExportJson() {
    void onEnsureDailyBackup?.();
    const blob = new Blob([JSON.stringify(store, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = getVietnamDateIso();
    a.href = url;
    a.download = `aodai-emlua-backup-${dateStamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as PosStoreData;
        if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.orders)) {
          showNotice('File sao lưu không đúng định dạng dữ liệu POS.');
          return;
        }
        onImportStore(parsed);
        showNotice('Đã khôi phục toàn bộ dữ liệu từ file sao lưu.');
      } catch {
        showNotice('Không thể đọc file JSON sao lưu.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function handleChooseFolder() {
    setIsFolderBusy(true);
    try {
      const res = await onChooseLocalFolder();
      showNotice(res.message);
    } finally {
      setIsFolderBusy(false);
    }
  }

  async function handleReconnectFolder() {
    setIsFolderBusy(true);
    try {
      const res = await onReconnectLocalFolder();
      showNotice(res.message);
    } finally {
      setIsFolderBusy(false);
    }
  }

  const storageModeLabel =
    storageStatus.mode === 'browser-folder'
      ? 'Thư mục máy tính đã liên kết (File System Access)'
      : storageStatus.mode === 'local-server'
      ? 'Máy chủ cục bộ (data/pos-database.json)'
      : 'Bộ nhớ trình duyệt & Máy chủ cục bộ';

  const inputBase =
    'bg-white dark:bg-[#1E293B] border border-[#C4CDD5] dark:border-[#374151] text-[#212B36] dark:text-[#F1F5F9] placeholder:text-[#919EAB] dark:placeholder:text-[#64748B] focus:outline-none focus:border-[#0066FF] focus:ring-2 focus:ring-[#0066FF]/15 transition-colors';

  return (
    <div className="h-screen overflow-y-auto p-4 space-y-3.5">
      <header className="haravan-card rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#212B36] dark:text-[#F1F5F9]">
            Cài đặt
          </h1>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {savedNotice ? (
            <span className="text-[12.5px] font-medium text-[#007B55] dark:text-emerald-300 bg-[#E6F6F0] dark:bg-emerald-500/15 border border-[#B7E4D3] dark:border-emerald-500/30 px-3 py-1 rounded">
              {savedNotice}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#007B55] dark:text-emerald-300 bg-[#E6F6F0] dark:bg-emerald-500/15 border border-[#B7E4D3] dark:border-emerald-500/30 px-3 py-1 rounded">
              <Check weight="bold" className="w-3.5 h-3.5" />
              {isSaving ? 'Đang tự động lưu...' : 'Tự động lưu mỗi thao tác'}
            </span>
          )}
        </div>
      </header>

      <div className="haravan-card rounded-lg px-4 flex items-center gap-6">
        <button
          type="button"
          onClick={() => setSettingsTab('general')}
          className={`py-2.5 text-[13.5px] border-b-2 cursor-pointer whitespace-nowrap transition-colors ${
            settingsTab === 'general'
              ? 'border-[#0066FF] text-[#0066FF] dark:text-[#60A5FA] font-medium'
              : 'border-transparent text-[#637381] dark:text-[#94A3B8] font-normal hover:text-[#212B36] dark:hover:text-[#F1F5F9]'
          }`}
        >
          Cửa hàng, Ngân hàng &amp; Sao lưu
        </button>
        <button
          type="button"
          onClick={() => setSettingsTab('receipt')}
          className={`inline-flex items-center gap-1.5 py-2.5 text-[13.5px] border-b-2 cursor-pointer whitespace-nowrap transition-colors ${
            settingsTab === 'receipt'
              ? 'border-[#0066FF] text-[#0066FF] dark:text-[#60A5FA] font-medium'
              : 'border-transparent text-[#637381] dark:text-[#94A3B8] font-normal hover:text-[#212B36] dark:hover:text-[#F1F5F9]'
          }`}
        >
          <Palette className="w-4 h-4" />
          Thiết kế hóa đơn in ra
        </button>
      </div>

      <div className="w-full">
        {settingsTab === 'receipt' ? (
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-3.5 pb-6 items-start">
            {/* Left: Receipt Designer Controls */}
            <div className="lg:col-span-7 space-y-3.5">
              {/* Template Picker */}
              <div className="haravan-card rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
                  <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9] flex items-center gap-2">
                    <Sparkle className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                    Chọn phong cách mẫu hóa đơn
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'coquette_ribbon',
                        title: 'Nơ Hồng Cổ Điển',
                        desc: 'Viền nét đứt, nơ 4 góc, chữ ký & mã vạch trang trí',
                      },
                      {
                        id: 'atelier_editorial',
                        title: 'Atelier Thanh Lịch',
                        desc: 'Khung viền đôi, chữ serif trang nhã cho tiệm áo dài',
                      },
                      {
                        id: 'classic',
                        title: 'Cơ bản (Nhiệt 80mm)',
                        desc: 'Đen trắng tối giản, tiết kiệm mực máy in nhiệt',
                      },
                    ] as { id: ReceiptTemplateStyle; title: string; desc: string }[]
                  ).map((tpl) => {
                    const active = receiptDesign.template === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyReceiptTemplatePreset(tpl.id)}
                        className={`text-left p-3 rounded-lg border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#EEF4FF] border-[#0066FF] dark:bg-[#0066FF]/15 dark:border-[#60A5FA]'
                            : 'haravan-subtle hover:border-[#919EAB]'
                        }`}
                      >
                        <div className="text-[13px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                          {tpl.title}
                        </div>
                        <div className="text-[11.5px] text-[#637381] dark:text-[#94A3B8] mt-1 leading-snug">
                          {tpl.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Colors, Fonts & Decorations */}
              <div className="haravan-card rounded-lg p-5 space-y-4">
                <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9] border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
                  Màu sắc, Phông chữ &amp; Họa tiết
                </h2>

                <div>
                  <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-2">
                    Màu chủ đạo trên hóa đơn
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {RECEIPT_ACCENT_PRESETS.map((preset) => {
                      const active =
                        receiptDesign.accentColor.toLowerCase() ===
                        preset.color.toLowerCase();
                      return (
                        <button
                          key={preset.color}
                          type="button"
                          onClick={() =>
                            updateReceiptDesign({
                              accentColor: preset.color,
                              paperTint: preset.tint,
                              template:
                                receiptDesign.template === 'classic'
                                  ? 'coquette_ribbon'
                                  : receiptDesign.template,
                            })
                          }
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs cursor-pointer transition-colors ${
                            active
                              ? 'border-[#0066FF] bg-[#EEF4FF] dark:bg-[#0066FF]/20 font-medium text-[#212B36] dark:text-white'
                              : 'btn-haravan-secondary'
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-black/10 shrink-0"
                            style={{ backgroundColor: preset.color }}
                          />
                          {preset.label}
                        </button>
                      );
                    })}

                    <label className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-[#C4CDD5] dark:border-[#374151] bg-white dark:bg-[#1E293B] text-xs cursor-pointer">
                      <input
                        type="color"
                        value={receiptDesign.accentColor}
                        onChange={(e) =>
                          updateReceiptDesign({
                            accentColor: e.target.value,
                            template:
                              receiptDesign.template === 'classic'
                                ? 'coquette_ribbon'
                                : receiptDesign.template,
                          })
                        }
                        className="w-5 h-5 border-0 p-0 bg-transparent cursor-pointer"
                      />
                      <span className="text-[#454F5B] dark:text-[#CBD5E1]">Tùy chọn màu</span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                      Phông chữ tiêu đề
                    </label>
                    <select
                      value={receiptDesign.titleFont}
                      onChange={(e) =>
                        updateReceiptDesign({
                          titleFont: e.target.value as ReceiptTitleFont,
                        })
                      }
                      className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                    >
                      <option value="script">Chữ viết tay uốn lượn (Script)</option>
                      <option value="serif">Chữ có chân sang trọng (Serif)</option>
                      <option value="sans">Chữ hiện đại rõ nét (Sans)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                      Logo tiệm đầu hóa đơn (tùy chọn)
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer"
                      >
                        <Image className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                        {receiptDesign.logoImage ? 'Đổi ảnh logo' : 'Tải logo lên'}
                      </button>
                      {receiptDesign.logoImage && (
                        <button
                          type="button"
                          onClick={() =>
                            updateReceiptDesign({ logoImage: '' }, 'Đã gỡ logo khỏi hóa đơn.')
                          }
                          className="px-2.5 py-1.5 text-xs text-[#B72136] hover:underline cursor-pointer"
                        >
                          Gỡ logo
                        </button>
                      )}
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleUploadLogo}
                        className="hidden"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
                  <label className="flex items-center justify-between text-[13px] text-[#212B36] dark:text-[#E2E8F0] cursor-pointer haravan-subtle rounded-md px-3 py-2">
                    <span>Họa tiết nơ 4 góc</span>
                    <input
                      type="checkbox"
                      checked={receiptDesign.showCornerBows}
                      onChange={(e) =>
                        updateReceiptDesign({ showCornerBows: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0066FF]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[13px] text-[#212B36] dark:text-[#E2E8F0] cursor-pointer haravan-subtle rounded-md px-3 py-2">
                    <span>Khung viền nét đứt / viền đôi</span>
                    <input
                      type="checkbox"
                      checked={receiptDesign.showDashedFrame}
                      onChange={(e) =>
                        updateReceiptDesign({ showDashedFrame: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0066FF]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[13px] text-[#212B36] dark:text-[#E2E8F0] cursor-pointer haravan-subtle rounded-md px-3 py-2">
                    <span>Icon trái tim ♡ thanh toán</span>
                    <input
                      type="checkbox"
                      checked={receiptDesign.showPaymentHearts}
                      onChange={(e) =>
                        updateReceiptDesign({ showPaymentHearts: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0066FF]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[13px] text-[#212B36] dark:text-[#E2E8F0] cursor-pointer haravan-subtle rounded-md px-3 py-2">
                    <span>Mã vạch trang trí cuối phiếu</span>
                    <input
                      type="checkbox"
                      checked={receiptDesign.showBarcode}
                      onChange={(e) =>
                        updateReceiptDesign({ showBarcode: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0066FF]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[13px] text-[#212B36] dark:text-[#E2E8F0] cursor-pointer haravan-subtle rounded-md px-3 py-2 sm:col-span-2">
                    <span>Hiển thị số tài khoản ngân hàng chuyển khoản cuối hóa đơn</span>
                    <input
                      type="checkbox"
                      checked={receiptDesign.showBankInfo}
                      onChange={(e) =>
                        updateReceiptDesign({ showBankInfo: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#0066FF]"
                    />
                  </label>
                </div>
              </div>

              {/* Editable Copy Fields */}
              <div className="haravan-card rounded-lg p-5 space-y-3.5">
                <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9] border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
                  Nội dung chữ hiển thị trên hóa đơn
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                      Tiêu đề lớn (VD: Receipt / Phiếu Thuê)
                    </label>
                    <input
                      type="text"
                      value={receiptDesign.receiptTitle}
                      onChange={(e) =>
                        updateReceiptDesign({ receiptTitle: e.target.value })
                      }
                      placeholder="Receipt"
                      className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                      Dòng chào dưới tiêu đề
                    </label>
                    <input
                      type="text"
                      value={receiptDesign.receiptSubtitle}
                      onChange={(e) =>
                        updateReceiptDesign({ receiptSubtitle: e.target.value })
                      }
                      placeholder="THANK YOU FOR YOUR PURCHASE!"
                      className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                    Dòng chữ phía trên mã vạch
                  </label>
                  <input
                    type="text"
                    value={receiptDesign.barcodeCaption}
                    onChange={(e) =>
                      updateReceiptDesign({ barcodeCaption: e.target.value })
                    }
                    placeholder="QUÉT MÃ ĐƠN KHI NHẬN / TRẢ ÁO DÀI"
                    className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                    Lời dặn &amp; Quy định cuối hóa đơn
                  </label>
                  <textarea
                    rows={2}
                    value={settingsForm.receiptFooterNote}
                    onChange={(e) =>
                      handleFieldChange('receiptFooterNote', e.target.value)
                    }
                    className={`w-full px-3 py-2 text-sm rounded-md resize-none ${inputBase}`}
                  />
                </div>
              </div>
            </div>

            {/* Right: Live Preview */}
            <div className="lg:col-span-5 haravan-card rounded-lg p-5 space-y-3.5 lg:sticky lg:top-0">
              <div className="flex items-center justify-between gap-2 border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                    Xem trước hóa đơn thực tế
                  </h3>
                  <p className="text-[12px] text-[#637381] dark:text-[#94A3B8]">
                    Mọi thay đổi tự động áp dụng khi in phiếu
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  In thử
                </button>
              </div>

              <div className="rounded-lg bg-[#F4F6F8] dark:bg-black/35 p-4 flex justify-center overflow-x-auto">
                <ReceiptPreviewCard
                  id="printable-receipt"
                  order={sampleReceiptOrder}
                  settings={settingsForm}
                  designOverride={receiptDesign}
                />
              </div>
            </div>
          </div>
        ) : (
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-3.5 pb-4">
          {/* Left Column: Shop Info & POS Rules */}
          <div className="lg:col-span-6 haravan-card rounded-lg p-5 space-y-4 h-fit">
            <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9] border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
              Thông tin cửa hàng &amp; Quy tắc POS
            </h2>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Tên cửa hàng / Tiệm áo dài (đồng bộ góc trên trái &amp; hóa đơn)
              </label>
              <input
                type="text"
                value={settingsForm.shopName}
                onChange={(e) => handleFieldChange('shopName', e.target.value)}
                placeholder="Áo Dài Em Lụa"
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                  Số điện thoại in bill
                </label>
                <input
                  type="text"
                  value={settingsForm.phone}
                  onChange={(e) => handleFieldChange('phone', e.target.value)}
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                  Số ngày thuê mặc định
                </label>
                <input
                  type="number"
                  min={1}
                  max={14}
                  value={settingsForm.defaultRentalDays}
                  onChange={(e) =>
                    handleFieldChange(
                      'defaultRentalDays',
                      Math.max(1, Number(e.target.value) || 1)
                    )
                  }
                  className={`w-full min-h-[38px] px-3 py-1.5 text-sm font-tabular rounded-md ${inputBase}`}
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Địa chỉ cửa hàng
              </label>
              <input
                type="text"
                value={settingsForm.address}
                onChange={(e) => handleFieldChange('address', e.target.value)}
                className={`w-full min-h-[38px] px-3 py-1.5 text-sm rounded-md ${inputBase}`}
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#454F5B] dark:text-[#CBD5E1] mb-1.5">
                Lời dặn &amp; Quy định cuối hóa đơn
              </label>
              <textarea
                rows={2}
                value={settingsForm.receiptFooterNote}
                onChange={(e) => handleFieldChange('receiptFooterNote', e.target.value)}
                className={`w-full px-3 py-2 text-sm rounded-md resize-none ${inputBase}`}
              />
            </div>

            <div className="space-y-3 pt-2 border-t border-[#DFE3E8] dark:border-[#2D3748]">
              <label className="flex items-center justify-between text-sm font-normal text-[#212B36] dark:text-[#E2E8F0] cursor-pointer">
                <span>Cho phép điều chỉnh giá thuê trực tiếp trong giỏ hàng</span>
                <input
                  type="checkbox"
                  checked={settingsForm.allowPriceEdit}
                  onChange={(e) => handleFieldChange('allowPriceEdit', e.target.checked)}
                  className="w-4 h-4 rounded border-[#C4CDD5] accent-[#0066FF]"
                />
              </label>
              <label className="flex items-center justify-between text-sm font-normal text-[#212B36] dark:text-[#E2E8F0] cursor-pointer">
                <span>Cho phép in hóa đơn tạm tính trước khi thanh toán</span>
                <input
                  type="checkbox"
                  checked={settingsForm.allowTempBill}
                  onChange={(e) => handleFieldChange('allowTempBill', e.target.checked)}
                  className="w-4 h-4 rounded border-[#C4CDD5] accent-[#0066FF]"
                />
              </label>
              <label className="flex items-center justify-between text-sm font-normal text-[#212B36] dark:text-[#E2E8F0] cursor-pointer">
                <span>Mở hộp thoại in hóa đơn ngay sau khi tạo đơn</span>
                <input
                  type="checkbox"
                  checked={settingsForm.autoPrintReceipt}
                  onChange={(e) => handleFieldChange('autoPrintReceipt', e.target.checked)}
                  className="w-4 h-4 rounded border-[#C4CDD5] accent-[#0066FF]"
                />
              </label>
            </div>
          </div>

          {/* Right Column: Bank Accounts Manager & Backup */}
          <div className="lg:col-span-6 space-y-4">
            {/* Multi-Bank Accounts Card */}
            <div className="haravan-card rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
                <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9] flex items-center gap-2">
                  <Buildings className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                  Tài khoản ngân hàng nhận chuyển khoản ({settingsForm.bankAccounts.length})
                </h2>
              </div>

              <p className="text-[12.5px] text-[#637381] dark:text-[#94A3B8] leading-relaxed">
                Thêm các tài khoản ngân hàng của tiệm để thu ngân chọn chính xác tài khoản khách chuyển vào khi thanh toán.
              </p>

              {settingsForm.bankAccounts.length === 0 ? (
                <div className="haravan-subtle rounded-md p-4 text-xs text-[#637381] dark:text-[#94A3B8] text-center">
                  Chưa có tài khoản ngân hàng nào. Thêm tài khoản ở biểu mẫu bên dưới.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {settingsForm.bankAccounts.map((bank) => (
                    <div
                      key={bank.id}
                      className={`rounded-md p-3.5 border flex items-center justify-between gap-3 ${
                        bank.isDefault
                          ? 'bg-[#EEF4FF] border-[#C5DCFF] dark:bg-[#0066FF]/15 dark:border-[#0066FF]/40'
                          : 'haravan-subtle'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                          <span>{bank.bankName}</span>
                          {bank.isDefault && (
                            <span className="text-[11px] font-medium text-[#0066FF] dark:text-[#60A5FA]">
                              · Mặc định
                            </span>
                          )}
                        </div>
                        <div className="text-[13px] font-tabular text-[#212B36] dark:text-[#E2E8F0] mt-0.5">
                          STK: {bank.accountNumber}
                        </div>
                        <div className="text-xs text-[#454F5B] dark:text-[#CBD5E1] mt-0.5">
                          Người nhận: {bank.accountHolder}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!bank.isDefault && (
                          <button
                            type="button"
                            onClick={() => handleSetDefaultBank(bank.id)}
                            title="Đặt làm mặc định"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium btn-haravan-secondary rounded-md cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5" />
                            Mặc định
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteBank(bank.id)}
                          aria-label={`Xóa tài khoản ${bank.bankName}`}
                          className="p-1.5 text-[#919EAB] hover:text-[#B72136] dark:hover:text-rose-400 rounded-md hover:bg-[#FFEBE9] dark:hover:bg-rose-500/10 cursor-pointer transition-colors"
                        >
                          <Trash className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleAddBankAccount}
                className="haravan-subtle rounded-md p-4 space-y-3"
              >
                <div className="text-[13px] font-medium text-[#212B36] dark:text-[#F1F5F9]">
                  Thêm tài khoản ngân hàng mới
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-[#637381] dark:text-[#94A3B8] mb-1">
                      Ngân hàng *
                    </label>
                    <input
                      type="text"
                      list="vn-banks-list"
                      value={newBankName}
                      onChange={(e) => setNewBankName(e.target.value)}
                      placeholder="VD: Vietcombank, MB Bank..."
                      className={`w-full px-3 py-1.5 text-[13px] rounded-md ${inputBase}`}
                    />
                    <datalist id="vn-banks-list">
                      {POPULAR_BANKS.map((b) => (
                        <option key={b} value={b} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-xs text-[#637381] dark:text-[#94A3B8] mb-1">
                      Số tài khoản (STK) *
                    </label>
                    <input
                      type="text"
                      value={newAccountNumber}
                      onChange={(e) => setNewAccountNumber(e.target.value)}
                      placeholder="VD: 0071001284921"
                      className={`w-full px-3 py-1.5 text-[13px] font-tabular rounded-md ${inputBase}`}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="flex-1 min-w-[180px]">
                    <label className="block text-xs text-[#637381] dark:text-[#94A3B8] mb-1">
                      Tên người nhận *
                    </label>
                    <input
                      type="text"
                      value={newAccountHolder}
                      onChange={(e) => setNewAccountHolder(e.target.value)}
                      placeholder="VD: AO DAI EM LUA"
                      className={`w-full px-3 py-1.5 text-[13px] uppercase rounded-md ${inputBase}`}
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-primary rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Plus weight="bold" className="w-4 h-4" />
                    Thêm ngân hàng
                  </button>
                </div>
              </form>
            </div>

            {/* Data Storage & Backup Card */}
            <div className="haravan-card rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#DFE3E8] dark:border-[#2D3748] pb-3">
                <h2 className="text-[15.5px] font-semibold text-[#212B36] dark:text-[#F1F5F9] flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                  Lưu trữ tự động &amp; Sao lưu dữ liệu
                </h2>
              </div>

              <div className="haravan-subtle rounded-md p-3.5 space-y-1.5">
                <div className="text-[12px] font-medium text-[#454F5B] dark:text-[#CBD5E1]">
                  Chế độ lưu hiện tại
                </div>
                <div className="text-[13.5px] font-medium text-[#212B36] dark:text-[#F1F5F9]">
                  {storageModeLabel}
                </div>
                <div className="text-[12.5px] font-tabular text-[#637381] dark:text-[#94A3B8] break-all">
                  {storageStatus.pathLabel}
                </div>
                {storageStatus.lastSavedAt && (
                  <div className="text-[11.5px] font-tabular text-[#007B55] dark:text-emerald-300">
                    Lưu gần nhất:{' '}
                    {new Date(storageStatus.lastSavedAt).toLocaleTimeString('vi-VN')}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {storageStatus.canChooseFolder && (
                  <button
                    type="button"
                    disabled={isFolderBusy}
                    onClick={handleChooseFolder}
                    className="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium haravan-dark-pill rounded-md cursor-pointer disabled:opacity-60"
                  >
                    <FolderOpen className="w-4 h-4" />
                    Chọn thư mục lưu trên máy
                  </button>
                )}

                {storageStatus.needsFolderPermission && (
                  <button
                    type="button"
                    disabled={isFolderBusy}
                    onClick={handleReconnectFolder}
                    className="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-primary rounded-md cursor-pointer disabled:opacity-60"
                  >
                    <ArrowsClockwise className="w-4 h-4" />
                    Kết nối lại thư mục
                  </button>
                )}

                {storageStatus.canOpenFolder && (
                  <button
                    type="button"
                    onClick={() => void onOpenLocalFolder()}
                    className="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer"
                  >
                    <ArrowSquareOut className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                    Mở thư mục dữ liệu
                  </button>
                )}

                {storageStatus.mode === 'browser-folder' && (
                  <button
                    type="button"
                    onClick={() => void onDisconnectLocalFolder()}
                    className="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer"
                  >
                    <LinkBreak className="w-4 h-4" />
                    Ngắt liên kết
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer"
                >
                  <DownloadSimple className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                  Xuất sao lưu (.json)
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer"
                >
                  <UploadSimple className="w-4 h-4 text-[#0066FF] dark:text-[#60A5FA]" />
                  Khôi phục từ file
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={openResetModal}
                  className="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 text-[13px] font-medium text-[#B72136] dark:text-rose-400 bg-[#FFEBE9] dark:bg-rose-500/10 border border-[#FFCAC4] dark:border-rose-500/25 rounded-md hover:bg-[#FFDCD8] dark:hover:bg-rose-500/15 cursor-pointer transition-colors"
                >
                  <ArrowCounterClockwise className="w-4 h-4" />
                  Khôi phục ứng dụng trống
                </button>
              </div>
            </div>
          </div>
        </div>
        )}
      </div>

      {showResetModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={closeResetModal}
        >
          <div
            className="w-full max-w-md haravan-card rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#DFE3E8] dark:border-[#2D3748]">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-lg bg-[#FFEBE9] dark:bg-rose-500/15 text-[#B72136] dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Warning className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-[15px] font-semibold text-[#212B36] dark:text-[#F1F5F9]">
                    Khôi phục ứng dụng trống
                  </h3>
                  <p className="text-[12px] text-[#637381] dark:text-[#94A3B8]">
                    Thao tác này sẽ xóa sạch toàn bộ dữ liệu hiện có
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeResetModal}
                disabled={isResettingApp}
                className="p-1.5 rounded-md text-[#637381] hover:text-[#212B36] dark:hover:text-[#F1F5F9] hover:bg-[#F4F6F8] dark:hover:bg-[#1E293B] cursor-pointer disabled:opacity-50"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmResetApp} className="p-5 space-y-4">
              <div className="rounded-lg bg-[#FFF5F5] dark:bg-rose-500/10 border border-[#FFCAC4] dark:border-rose-500/25 px-3.5 py-3 text-[12.5px] leading-relaxed text-[#7A0C2E] dark:text-rose-200">
                Toàn bộ <strong>áo dài trong kho, đơn thuê, khách hàng, ca trực, sổ quỹ, mã giảm giá và tài khoản ngân hàng</strong> sẽ bị xóa hoàn toàn về trống (không còn dữ liệu mẫu). Bạn nên xuất sao lưu (.json) trước nếu cần giữ lại.
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reset-app-pin-input"
                  className="block text-[12.5px] font-medium text-[#212B36] dark:text-[#E2E8F0]"
                >
                  Nhập mã PIN xác nhận để tiếp tục
                </label>
                <div className="relative">
                  <LockKey className="w-4 h-4 text-[#637381] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reset-app-pin-input"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    autoFocus
                    value={resetPinInput}
                    onChange={(e) => {
                      setResetPinInput(e.target.value);
                      if (resetPinError) setResetPinError('');
                    }}
                    placeholder="Nhập mã PIN..."
                    className="w-full h-10 pl-9 pr-3 text-[13.5px] font-tabular haravan-input rounded-md"
                  />
                </div>
                {resetPinError && (
                  <p className="text-[12px] font-medium text-[#B72136] dark:text-rose-400">
                    {resetPinError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeResetModal}
                  disabled={isResettingApp}
                  className="min-h-[36px] px-4 py-1.5 text-[13px] font-medium btn-haravan-secondary rounded-md cursor-pointer disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isResettingApp || !resetPinInput.trim()}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-4 py-1.5 text-[13px] font-medium text-white bg-[#D92D20] hover:bg-[#B42318] rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  <ArrowCounterClockwise className="w-4 h-4" />
                  {isResettingApp ? 'Đang khôi phục...' : 'Xác nhận xóa hết'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
