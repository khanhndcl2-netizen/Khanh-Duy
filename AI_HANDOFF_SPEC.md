# Đặc Tả Kiến Trúc & Bàn Giao Mã Nguồn — Áo Dài Em Lụa POS

Tài liệu này dùng để bàn giao toàn bộ ứng dụng **Áo Dài Em Lụa — POS Cho Thuê Áo Dài** cho một AI lập trình hoặc kỹ sư khác xem xét giao diện hiện tại và **viết lại toàn bộ tầng logic nghiệp vụ** (quản lý trạng thái, tính tiền, kiểm tra lịch thuê, sổ cái dòng tiền, ca làm việc, lưu trữ dữ liệu) mà vẫn giữ nguyên lớp giao diện (UI) và trải nghiệm người dùng hiện có.

---

## 1. Mục tiêu Handoff & Ranh giới Kiến trúc

Ứng dụng được xây dựng theo kiến trúc **React 19 + TypeScript + Tailwind CSS v4 + Express (Node.js) + Electron (Desktop tuỳ chọn)**. Toàn bộ hệ thống được tách thành hai lớp rõ ràng:

### 1.1. Lớp Giao Diện Cần Giữ Nguyên (`UI Presentation Layer`)
AI tiếp nhận nên giữ nguyên cấu trúc JSX, CSS tokens, bố cục lưới và luồng tương tác trong các file sau:
- `index.html`, `src/index.css` — Hệ thống font (`Google Sans`), bảng màu Light/Dark, lớp Haravan flat card/button và CSS in nhiệt `@media print`.
- `src/App.tsx` — Khung điều phối 7 màn hình chính, quản lý theme (`light`/`dark`), modal ca làm việc và thanh điều hướng.
- `src/components/SidebarNav.tsx` — Thanh điều hướng trái, hiển thị logo, badge cảnh báo, trạng thái ca làm việc, nút chuyển Light/Dark và đồng bộ dữ liệu.
- `src/components/PosWorkspace.tsx` — Màn hình Thuê & Trả đồ / Bán hàng POS đa giỏ hàng.
- `src/components/OrdersView.tsx` & `src/components/OrderDetailPanel.tsx` — Quản lý đơn thuê, lọc trạng thái, thanh toán bổ sung, giao đồ, quyết toán trả đồ và hủy đơn.
- `src/components/InventoryView.tsx` — Quản lý danh mục, sản phẩm áo dài/phụ kiện, bảng theo dõi từng chiếc (`GarmentUnit`) và quy trình giặt là / bảo trì.
- `src/components/CustomersView.tsx` & `src/components/QuickCustomerModal.tsx` — Danh bạ khách hàng, ảnh CCCD, số đo và lịch sử đơn thuê.
- `src/components/VouchersView.tsx` — Tạo và bật/tắt mã giảm giá (`Promotion`).
- `src/components/ReportsShiftView.tsx` & `src/components/ShiftModal.tsx` — Báo cáo doanh thu, sổ cái dòng tiền bất biến, đối soát két tiền theo ca (`CashShift`).
- `src/components/SettingsView.tsx` — Cài đặt cửa hàng, tài khoản ngân hàng QR, thiết kế mẫu hóa đơn, sao lưu/khôi phục và Handoff cho AI.
- `src/components/ReceiptModal.tsx` & `src/components/ReceiptPreviewCard.tsx` — Xem trước và in hóa đơn 80mm / A5 theo 3 phong cách (`classic`, `coquette_ribbon`, `atelier_editorial`).
- `src/components/RentalDatePicker.tsx`, `src/components/NotificationCenter.tsx`, `src/components/OfflineIndicator.tsx`, `src/components/PWAInstallButton.tsx`.

### 1.2. Lớp Nghiệp Vụ & Lưu Trữ Dành Cho AI Viết Lại (`Business Logic & Persistence Layer`)
Đây là nơi AI mới có thể thiết kế lại kiến trúc (ví dụ chuyển sang PostgreSQL/SQLite, tách API backend, viết lại state store bằng Zustand/Redux/React Query, bổ sung phân quyền, đồng bộ đa chi nhánh...):
- `src/types/pos.ts` — Hợp đồng dữ liệu lõi (`PosStoreData` và mọi entity).
- `src/hooks/usePosStore.ts` — State store trung tâm, các action nghiệp vụ (`addOrder`, `settleOrderPayment`, `handoverOrder`, `completeOrderReturn`, `cancelOrder`, `openShift`, `closeShift`, `transitionProductSizeUnits`, `completeLaundryBatch`, v.v.) và cơ chế đồng bộ 4 tầng.
- `src/utils/availability.ts` — Tính tồn kho khả dụng theo khoảng ngày trùng lịch, tính giá dòng hàng, tính tài chính giỏ hàng (`calculateCartFinancials`) và đối soát két tiền ca (`calculateShiftCashMetrics`).
- `src/utils/ledger.ts` — Sổ cái dòng tiền bất biến (`CashTransaction`), đóng băng tổng thuê gốc (`getOrderBaseTotal`), tính tiền cọc đang giữ (`getOrderHeldSecurityDeposit`) và migrate đơn cũ (`backfillCashTransactionsFromOrders`).
- `src/utils/format.ts` — Chuẩn hóa ngày giờ địa phương Việt Nam, format tiền tệ VNĐ, tìm kiếm bỏ dấu tiếng Việt, nén ảnh.
- `src/utils/localPersistence.ts` — Cầu nối File System Access API trên trình duyệt và nhận diện Electron Desktop.
- `src/data/seedData.ts` — Dữ liệu khởi tạo ban đầu và `buildUnitsFromProductsAndOrders`.
- `server.ts` & `electron/main.cjs`, `electron/preload.cjs` — Backend REST API (`/api/store`) và lưu trữ file cục bộ `data/pos-database.json`.

---

## 2. Phân Hệ Màn Hình, Luồng Người Dùng & Hợp Đồng Props

### 2.1. Điều hướng tổng thể (`src/App.tsx` & `SidebarNav.tsx`)
Ứng dụng gồm 7 tab định danh qua `NavTab = 'pos' | 'orders' | 'inventory' | 'customers' | 'vouchers' | 'reports' | 'settings'`:
1. **`pos`** — **Thuê & Trả đồ** *(Quầy POS)*
2. **`orders`** — **Đơn hàng**
3. **`inventory`** — **Kho sản phẩm**
4. **`customers`** — **Khách hàng**
5. **`vouchers`** — **Mã giảm giá**
6. **`reports`** — **Báo cáo & Ca làm**
7. **`settings`** — **Cài đặt cửa hàng**

Ngoài 7 tab chính, toàn cục còn có:
- **Ngăn kéo Thông báo (`NotificationCenter`)**: Tổng hợp đơn chờ giao sau, đơn khách hẹn ghé lấy hôm nay/ngày mai và đơn đang thuê quá hạn trả; cho phép mở nhanh đơn sang tab `orders` hoặc xác nhận giao đồ ngay (`onHandoverOrder`).
- **Modal Mở ca / Chốt ca (`OpenShiftModal`, `CloseShiftModal`)**: Bắt buộc mở ca trước mọi thao tác thu/chi tiền.

### 2.2. Luồng nghiệp vụ chuẩn trên 7 màn hình
1. **Luồng Tạo đơn tại POS (`PosWorkspace`)**:
   - Nhân viên mở nhiều giỏ hàng song song (`DraftCart[]` lưu tạm ở `localStorage` key `emlua_pos_draft_carts_v1`).
   - Chọn khoảng ngày `pickupDate` → `returnDate` qua `RentalDatePicker` (mặc định số ngày thuê từ `store.settings.defaultRentalDays`).
   - Tìm/quét mã sản phẩm, chọn Size — giao diện tự hiển thị tồn kho khả dụng cho đúng khoảng ngày đã chọn (đã trừ giỏ hiện tại và các đơn trùng lịch).
   - Chọn hoặc tạo nhanh khách hàng (`QuickCustomerModal`), có thể chụp/tải ảnh CCCD trực tiếp để bật chế độ miễn tiền đặt cọc (`cccdVerifiedNoDeposit = true`).
   - Chọn hình thức thế chân (`cccd`, `cash_deposit`, `none`), nhập số tiền đặt cọc + hình thức nhận cọc (`depositMethod`, `depositBankId`) nếu là cọc tiền mặt/chuyển khoản.
   - Áp dụng giảm giá thủ công hoặc mã voucher (`promoCode`), chọn **Giao hàng sau** (`isDeliveryLater`, ngày/giờ/địa chỉ/phí ship) nếu khách chưa lấy đồ ngay.
   - Chọn **1 hình thức thanh toán** hoặc **Chia nhiều hình thức** (`isSplitPayment` + `paymentSplits[]` — giao diện tự dồn phần tiền còn lại xuống dòng dưới). Nếu có thu tiền mặt, nhập `cashReceived` để tính tiền thừa trả khách (`changeDue`).
   - Bấm **Hoàn tất đơn** → kiểm tra ca đang mở (`activeShift`) + kiểm tra tồn kho khả dụng lần cuối → gọi `onCreateOrder(order, activeShift.id)` → in phiếu/hóa đơn qua `ReceiptModal`.
2. **Luồng Vòng đời Đơn hàng (`OrdersView` & `OrderDetailPanel`)**:
   - Trạng thái đơn: `deposited` (đặt cọc / chờ lấy / chờ giao sau) → `renting` (đang thuê) → `returned` (đã trả & hoàn tất) hoặc `cancelled` (đã hủy).
   - **Giao đồ (`handoverOrder`)**: Chuyển đơn `deposited` → `renting`, gán từng chiếc vật lý (`GarmentUnit`) từ `available` sang `rented`.
   - **Thu thêm tiền thiếu (`settleOrderPayment`)**: Ghi nhận giao dịch bổ sung vào `paymentHistory` và sổ cái `cashTransactions` theo ca hiện tại.
   - **Nhận trả đồ (`completeOrderReturn`)**:
     - Chia số lượng từng dòng áo/phụ kiện vào 3 luồng: `toLaundry` (giặt là), `toAvailable` (sẵn sàng ngay), `toMaintenance` (sửa/bảo trì).
     - Nhập phụ phí trễ hạn (`lateFee`) và hư hỏng (`damageFee`) nếu có.
     - Chọn chế độ xử lý tiền đặt cọc: `offset_deposit` (cấn trừ thẳng vào tiền còn thiếu/phụ phí rồi hoàn phần dư) hoặc `separate_refund` (thu riêng tiền thiếu và hoàn đủ tiền đặt cọc).
   - **Hủy đơn có kiểm soát (`cancelOrder`)**: Trả các `GarmentUnit` của đơn về `available`, quyết định số tiền hoàn cọc (`refundDepositAmount`) và số tiền thuê hoàn lại/giữ lại (`refundRentalAmount` / `cancelRetainedAmount`) trong ca hiện tại mà **không xóa lịch sử thu của ca cũ**.
3. **Luồng Kho & Giặt là (`InventoryView`)**:
   - Tạo/sửa/xóa mẫu sản phẩm (`upsertProduct`, `deleteProduct`), thêm danh mục (`addCategory`), tự động đồng bộ danh sách chiếc vật lý (`GarmentUnit`) theo từng size.
   - Theo dõi từng chiếc theo trạng thái `available` / `rented` / `laundry` / `maintenance` và hoàn tất giặt theo lô (`completeLaundryBatch` hoặc `transitionProductSizeUnits`).
4. **Luồng Khách hàng & Voucher (`CustomersView`, `VouchersView`)**:
   - Quản lý hồ sơ khách hàng (SĐT, CCCD, ảnh CCCD, số đo, tổng chi tiêu & lịch sử đơn).
   - Tạo mã giảm giá (`%` hoặc số tiền cố định `VNĐ`, trần giảm tối đa, đơn tối thiểu, thời hạn, giới hạn lượt dùng, gán riêng cho 1 khách hàng).
5. **Luồng Ca làm việc & Báo cáo (`ReportsShiftView`, `ShiftModal`)**:
   - Lọc báo cáo theo Ngày / Tuần / Tháng / Tùy chỉnh: Doanh thu gộp, Phụ phí phát sinh, Tiền đặt cọc đang giữ hộ, Công nợ còn phải thu, Sổ quỹ thu/chi thực tế.
   - Đối soát két tiền mặt theo từng ca (`expectedClosingCash` vs `actualClosingCash` → `discrepancy`).
6. **Luồng Cài đặt & Handoff (`SettingsView`)**:
   - Cấu hình thông tin cửa hàng, danh sách tài khoản ngân hàng QR, tùy chọn mặc định POS.
   - Tùy biến giao diện phiếu hóa đơn (`ReceiptDesignConfig`) với xem trước trực tiếp (`ReceiptPreviewCard`).
   - Quản lý thư mục lưu trữ cục bộ, xuất/nhập JSON, khôi phục dữ liệu mẫu và tải gói Handoff mã nguồn + đặc tả cho AI.

### 2.3. Bảng Hợp Đồng Giao Diện (UI Props Contract)
Khi viết lại `usePosStore` hoặc backend mới, chỉ cần cung cấp đúng các props sau thì toàn bộ UI hoạt động nguyên vẹn:

| Component | Input Props chính | Callbacks bắt buộc |
|---|---|---|
| `SidebarNav` | `activeTab`, `shopName`, `activeRentalsCount`, `overdueCount`, `laundryCount`, `notificationsCount`, `activeShift`, `theme`, `isSaving`, `lastSavedAt` | `onSelectTab`, `onOpenNotifications`, `onOpenShiftClick`, `onCloseShiftClick`, `onChangeTheme` |
| `PosWorkspace` | `store`, `activeShift` | `onOpenShiftClick`, `onCreateOrder(order, shiftId?)`, `onSaveCustomer(c)`, `onUpdateCustomer(c)`, `onOpenOrder(orderId)`, `onHandoverOrder(orderId)` |
| `OrdersView` | `store`, `activeShift`, `focusedOrderId?` | `onOpenShiftClick`, `onClearFocusedOrder?`, `onSettleOrderPayment(orderId, payload)`, `onHandoverOrder(orderId)`, `onCompleteOrderReturn(orderId, payload)`, `onCancelOrderWithRefund(orderId, payload)` |
| `OrderDetailPanel` | `order`, `isShiftLocked?`, `compact?` | `onPrintReceipt(order)`, `onHandoverOrder?`, `onOpenSettleModal?`, `onOpenReturnModal?`, `onCancelOrder?` |
| `InventoryView` | `store` | `onUpsertProduct(p)`, `onDeleteProduct(id)`, `onAddCategory(name)`, `onUpdateUnitStatus(ids, status, note?)`, `onTransitionSizeUnits(productId, size, from, to, count, note?)`, `onCompleteLaundryBatch(entries)` |
| `CustomersView` | `store` | `onAddCustomer(c)`, `onUpdateCustomer(c)`, `onHandoverOrder?(orderId)` |
| `VouchersView` | `store` | `onUpsertPromo(p)`, `onDeletePromo(id)` |
| `ReportsShiftView` | `store`, `activeShift` | `onOpenShiftClick`, `onCloseShiftClick` |
| `SettingsView` | `store`, `storageStatus`, `isSaving?` | `onUpdateSettings(s)`, `onImportStore(data)`, `onResetSeed()`, `onChooseLocalFolder()`, `onReconnectLocalFolder()`, `onDisconnectLocalFolder()`, `onOpenLocalFolder()` |
| `OpenShiftModal` | `existingTodayShift?` | `onClose()`, `onOpenShift(shift)` |
| `CloseShiftModal` | `shift`, `orders`, `allShifts?`, `cashTransactions?` | `onClose()`, `onConfirmClose({ actualClosingCash, expectedClosingCash, closeNote })` |
| `NotificationCenter` | `orders`, `isDrawerOpen` | `onCloseDrawer()`, `onOpenOrder(orderId)`, `onHandoverOrder(orderId)` |
| `ReceiptModal` | `order`, `settings`, `isTempBill?` | `onClose()` |

---

## 3. Schema Dữ Liệu Đầy Đủ (`src/types/pos.ts`)

### 3.1. Các Enum / Union Types
- `PaymentMethod`: `'cash' | 'transfer' | 'card' | 'ewallet'`
- `CollateralType`: `'cccd' | 'cash_deposit' | 'none'`
- `OrderStatus`: `'deposited' | 'renting' | 'returned' | 'cancelled'`
- `GarmentUnitStatus`: `'available' | 'rented' | 'laundry' | 'maintenance'`
- `CashTransactionType`: `'rental_in' | 'fee_in' | 'deposit_in' | 'deposit_refund' | 'deposit_offset' | 'cancel_refund'`
- `CashTransactionDirection`: `'in' | 'out' | 'internal'`
- `ReceiptTemplateStyle`: `'classic' | 'coquette_ribbon' | 'atelier_editorial'`
- `ReceiptTitleFont`: `'script' | 'serif' | 'sans'`

### 3.2. Root Store (`PosStoreData`)
```ts
export interface PosStoreData {
  products: AoDaiProduct[];
  categories?: string[];
  units: GarmentUnit[];
  customers: Customer[];
  promotions: Promotion[];
  orders: RentalOrder[];
  shifts: CashShift[];
  cashTransactions?: CashTransaction[];
  settings: ShopSettings;
}
```

### 3.3. Chi tiết từng Entity

#### Sản phẩm & Đơn vị vật lý
- **`AoDaiProduct`**:
  - `id`, `sku`, `barcode`, `name`, `category`
  - `sizes: { size: string; stock: number }[]`
  - `rentalPrice3Days: number` *(giá thuê tiêu chuẩn gói 3 ngày)*
  - `extraDayFee: number` *(phụ phí mỗi ngày vượt quá 3 ngày)*
  - `replacementValue: number` *(giá trị đền bù nếu mất/hư hỏng nặng)*
  - `image: string`, `fabric: string`, `notes?: string`
- **`GarmentUnit`** *(mỗi chiếc áo thực tế ngoài tiệm)*:
  - `id`, `productId`, `unitCode` *(VD: `AD-CUOI-01-M-01`)*, `size`, `status: GarmentUnitStatus`
  - `currentOrderId?: string`, `laundryNote?: string`, `updatedAt: string`

#### Khách hàng & Mã giảm giá
- **`Customer`**: `id`, `name`, `phone`, `cccd`, `cccdImage?`, `address`, `measurementsNote`, `createdAt`
- **`Promotion`**: `id`, `code`, `name`, `type: 'percent' | 'fixed'`, `value`, `maxDiscount?`, `minOrderAmount`, `validFrom?`, `validTo?`, `usageLimit?`, `usedCount`, `customerId?: string | null`, `active: boolean`

#### Giỏ hàng tạm & Đơn thuê
- **`DraftCart`** *(trạng thái làm việc trên POS)*:
  - `id`, `label`, `customerId`, `pickupDate`, `returnDate`, `items: CartItem[]`
  - `promoCode`, `manualDiscount`
  - `cccdVerifiedNoDeposit`, `collateralType`, `collateralNote`, `securityDeposit`, `depositMethod?`, `depositBankId?`
  - `isDeliveryLater`, `deliveryDate`, `deliveryTime`, `shippingAddress`, `shippingFee`, `orderNote`
  - `paymentMethod`, `selectedBankId`, `paidAmount`, `cashReceived`
  - `isSplitPayment?`, `paymentSplits?: PaymentSplitLine[]`
- **`CartItem`**: `lineId`, `productId`, `sku`, `name`, `size`, `quantity`, `originalPrice`, `unitPrice`, `customTotalOverride?`, `discountAmount`, `extraDayFee`, `itemNote`, `image`, `assignedUnitIds?`
- **`PaymentSplitLine`**: `id`, `method: PaymentMethod`, `amount: number`, `bankAccountId?: string`
- **`RentalOrder`**:
  - Định danh & thời gian: `id`, `orderNumber`, `createdAt`, `status`, `pickupDate`, `returnDate`, `actualReturnedAt?`, `rentalDays`
  - Khách hàng snapshot: `customerId`, `customerName`, `customerPhone`, `customerCccd`
  - Hàng hóa & doanh thu: `items: CartItem[]`, `subtotal`, `discountTotal`, `promoCodeUsed?`, `shippingFee`, `baseTotalAmount?` *(đóng băng tiền thuê gốc lúc tạo đơn)*, `totalAmount` *(= baseTotalAmount + lateFee + damageFee)*, `paidAmount`, `remainingAmount`
  - Thế chân & tiền đặt cọc: `securityDeposit`, `depositMethod?`, `depositBankId?`, `depositBankLabel?`, `cccdVerifiedNoDeposit?`, `collateralType`, `collateralNote`
  - Quyết toán trả đồ: `lateFee`, `damageFee`, `feeAssessedAt?`, `depositRefunded`, `depositRefundedAmount?`, `depositRefundMethod?`, `depositRefundBankLabel?`, `depositOffsetAmount?`, `depositSettlementMode?: 'offset_deposit' | 'separate_refund'`
  - Hủy đơn: `cancelledAt?`, `cancelRefundAmount?`, `cancelRefundMethod?`, `cancelRetainedAmount?`, `cancelReason?`
  - Giao sau & lịch sử thu: `isDeliveryLater`, `deliveryDate?`, `deliveryTime?`, `shippingAddress`, `orderNote`, `paymentHistory: PaymentRecord[]`

#### Sổ cái & Ca làm việc
- **`PaymentRecord`**: `id`, `shiftId?`, `category?: 'rental' | 'fee' | 'deposit_offset'`, `amount`, `method`, `bankAccountId?`, `bankLabel?`, `note`, `timestamp`
- **`CashTransaction`** *(bút toán sổ quỹ bất biến)*: `id`, `shiftId?`, `orderId`, `orderNumber`, `customerName`, `type: CashTransactionType`, `direction: CashTransactionDirection`, `amount`, `method`, `bankAccountId?`, `bankLabel?`, `note`, `timestamp`
- **`CashShift`**: `id`, `date` *(YYYY-MM-DD)*, `staffName`, `openedAt`, `closedAt?`, `status: 'open' | 'closed'`, `openingFloat`, `actualClosingCash?`, `expectedClosingCash?`, `discrepancy?`, `closeNote?`

#### Cài đặt cửa hàng
- **`ShopSettings`**: `shopName`, `phone`, `address`, `bankInfo`, `bankAccounts: BankAccount[]`, `defaultRentalDays`, `allowPriceEdit`, `autoPrintReceipt`, `allowTempBill`, `receiptFooterNote`, `receiptDesign?: ReceiptDesignConfig`

### 3.4. Kiến trúc Lưu trữ Hiện Tại (4 lớp Fallback)
1. **Electron Desktop (`electron-disk`)**: Giao tiếp IPC qua `window.electronStore` đọc/ghi trực tiếp file `pos-database.json` trên ổ đĩa OS.
2. **Browser File System Access API (`browser-folder`)**: Lưu `FileSystemDirectoryHandle` vào IndexedDB (`laman-pos-fs-handles`) để ghi trực tiếp `pos-database.json` vào thư mục người dùng chọn (Chrome/Edge).
3. **Local Express Server (`local-server`)**: `GET /api/store`, `PUT /api/store`, `POST /api/store/reset` đọc/ghi nguyên tử (write `.tmp` rồi `renameSync`) vào `data/pos-database.json`.
4. **Local Cache (`browser-cache`)**: `localStorage` key `emlua_aodai_pos_cache_v3` giúp load tức thì và làm fallback khi offline.

---

## 4. Logic Nghiệp Vụ Chi Tiết (Công Thức & Bất Biến)

### 4.1. Tính ngày thuê & Giá từng dòng sản phẩm (`src/utils/format.ts`, `src/utils/availability.ts`)
- **Số ngày thuê (`calcRentalDays`)**: Tính bao gồm cả ngày nhận và ngày trả:
  $$\text{rentalDays} = \max\left(1,\ \text{round}\left(\frac{\text{returnDate} - \text{pickupDate}}{86{,}400{,}000}\right) + 1\right)$$
- **Số ngày vượt gói 3 ngày**:
  $$\text{extraDays} = \max(0,\ \text{rentalDays} - 3)$$
- **Thành tiền 1 dòng hàng (`getLineItemNetTotal`)**:
  - Nếu có `customTotalOverride` (nhân viên sửa tay tổng tiền dòng): $\max(0,\ \text{customTotalOverride})$.
  - Ngược lại:
    $$\text{lineTotal} = \max\left(0,\ (\text{unitPrice} + \text{extraDays} \times \text{extraDayFee}) \times \text{quantity} - \text{discountAmount} \times \text{quantity}\right)$$

### 4.2. Tính tài chính giỏ hàng & Thanh toán chia nhiều hình thức (`calculateCartFinancials`)
- `subtotal` = tổng `getLineItemNetTotal` của tất cả item trong giỏ.
- **Kiểm tra Voucher (`promotions`)** theo thứ tự:
  1. Tồn tại & `active === true`.
  2. Trong khoảng `validFrom <= today <= validTo`.
  3. `usedCount < usageLimit` (nếu có giới hạn).
  4. Nếu `promo.customerId` được chỉ định thì phải khớp `cart.customerId`.
  5. `subtotal >= promo.minOrderAmount`.
  6. Giá trị giảm: nếu `type === 'percent'` thì $\text{round}(\text{subtotal} \times \text{value} / 100)$ và chặn trần bởi `maxDiscount` nếu có; nếu `type === 'fixed'` thì lấy `value`.
- **Tổng giảm giá & Tổng thanh toán**:
  $$\text{discountTotal} = \min(\text{subtotal},\ \text{promoDiscount} + \max(0,\ \text{manualDiscount}))$$
  $$\text{shippingFee} = \text{isDeliveryLater} \ ? \ \max(0,\ \text{shippingFee}) : 0$$
  $$\text{totalAmount} = \max(0,\ \text{subtotal} - \text{discountTotal} + \text{shippingFee})$$
- **Thanh toán 1 hình thức vs Chia nhiều hình thức (`isSplitPayment`)**:
  - Khi bật `isSplitPayment`, `rawPaidInput` = tổng `amount > 0` của các dòng `paymentSplits[]`. Nếu `rawPaidInput > totalAmount` → gắn cờ `splitOverpaid = true` và chặn tạo đơn.
  - Trên UI POS, khi sửa số tiền của dòng trên trong chế độ chia nhiều hình thức, phần tiền còn thiếu (`totalAmount - tổng các dòng phía trên`) tự động dồn xuống dòng tiếp theo.
  - `paidAmount = min(totalAmount, rawPaidInput)`, `remainingAmount = max(0, totalAmount - paidAmount)`.
  - **Tiền thừa trả khách (`changeDue`)**: Chỉ tính khi khách đưa tiền mặt (`cashReceived > cashTarget`), trong đó `cashTarget` là phần `cash` trong `paymentSplits` (nếu chia nhiều hình thức) hoặc `paidAmount` (nếu thanh toán 1 hình thức bằng tiền mặt).

### 4.3. Thuật toán Tồn Kho Khả Dụng Theo Khoảng Ngày (`getAvailableStockForSize`)
Hai khoảng ngày $[start_A, end_A]$ và $[start_B, end_B]$ trùng lịch (`datesOverlap`) khi:
$$start_A \le end_B \quad \land \quad start_B \le end_A$$
- **Số lượng đã bị giữ chỗ (`getBookedQuantityForRange`)**:
  - Duyệt mọi đơn có `status` là `'deposited'` hoặc `'renting'`.
  - **Quy tắc đơn đang thuê bị trễ hạn**: Nếu `order.status === 'renting'` và `order.returnDate < today`, ngày trả hiệu lực được kéo dài thành `today` (`effectiveReturn = today`) để không cho thuê trùng chiếc áo chưa được khách mang trả.
  - Nếu khoảng ngày đặt mới trùng với `[order.pickupDate, effectiveReturn]`, cộng dồn `item.quantity`.
- **Số lượng khả dụng cuối cùng**:
  - Lấy số lượng `GarmentUnit` của `(productId, size)` đang có trạng thái `'available'` hoặc `'rented'` (**tuyệt đối loại trừ** `'laundry'` và `'maintenance'` vì áo đang giặt/sửa không được tính sẵn sàng cho thuê mới).
  - Trừ đi `booked` (đơn trùng lịch) và `inCart` (đã thêm vào giỏ hiện tại):
    $$\text{available} = \max(0,\ \text{eligibleCount} - \text{booked} - \text{inCart})$$

### 4.4. Vòng đời đơn hàng & Trạng thái ban đầu
- Khi tạo đơn từ POS (`buildOrderObject`):
  - Nếu `isDeliveryLater === true` **hoặc** `pickupDate > today` → `status = 'deposited'` (Chờ lấy / Chờ giao sau). Ngược lại lấy ngay hôm nay → `status = 'renting'` và tự động chuyển đủ số `GarmentUnit` có `status === 'available'` sang `rented` (lưu `assignedUnitIds` vào từng `CartItem`).
- Khi giao đồ (`handoverOrder`): chuyển đơn `deposited` → `renting` và gán các `GarmentUnit` từ `available` sang `rented`.

### 4.5. Sổ Cái Dòng Tiền Bất Biến (`CashTransaction`) & Đóng Băng Tổng Gốc
- **Nguyên tắc bất biến**: Mọi dòng tiền phát sinh tạo mới một bản ghi `CashTransaction` gắn `shiftId` và `timestamp` tại thời điểm phát sinh thực tế. Không sửa/xóa giao dịch của các ca đã chốt.
- **Đóng băng tiền thuê gốc (`baseTotalAmount`)**:
  - `baseTotalAmount` là tổng tiền thuê được chốt lúc tạo đơn (không bao gồm phụ phí trả muộn/hư hỏng phát sinh lúc trả đồ).
  - Khi trả đồ mới cộng thêm `lateFee + damageFee`, cập nhật `totalAmount = baseTotalAmount + lateFee + damageFee` và đánh dấu `feeAssessedAt = now`. Nhờ đó báo cáo doanh thu theo ngày tạo đơn không bị sai lệch doanh thu quá khứ.
- **6 loại giao dịch trong sổ cái (`CashTransactionType`)**:
  1. `rental_in` (`direction: 'in'`): Thu tiền thuê (lúc tạo đơn hoặc thu bổ sung).
  2. `fee_in` (`direction: 'in'`): Thu phụ phí trễ hạn / hư hỏng khi trả đồ.
  3. `deposit_in` (`direction: 'in'`): Nhận tiền đặt cọc thế chân (tiền giữ hộ khách).
  4. `deposit_refund` (`direction: 'out'`): Hoàn trả tiền đặt cọc thế chân cho khách khi trả đồ hoặc hủy đơn.
  5. `deposit_offset` (`direction: 'internal'`): Cấn trừ tiền đặt cọc sang thanh toán công nợ thuê/phụ phí (**lưu ý**: `direction: 'internal'` vì tiền đã nằm sẵn trong két/tài khoản từ lúc `deposit_in`, không tính là tiền mới chảy vào két lần 2!).
  6. `cancel_refund` (`direction: 'out'`): Hoàn trả phần tiền thuê đã thu khi hủy đơn.

### 4.6. Quyết Toán Trả Đồ (`completeOrderReturn`) & 2 Chế Độ Tiền Đặt Cọc
Khi nhận khách trả đồ:
1. `finalTotal = baseTotal + lateFee + damageFee`
2. `baseDebtBefore = max(0, baseTotal - order.paidAmount)`
3. `totalDueBefore = max(0, finalTotal - order.paidAmount)`
4. `heldDeposit = getOrderHeldSecurityDeposit(order)` *(chỉ > 0 khi `collateralType === 'cash_deposit'`, `!cccdVerifiedNoDeposit`, và `!depositRefunded`)*.
5. **Xử lý theo `depositSettlementMode`**:
   - **`'offset_deposit'` (Cấn trừ tiền đặt cọc)**:
     - `offsetAmount = min(heldDeposit, totalDueBefore)` → ghi nhận `CashTransaction` loại `'deposit_offset'` (`direction: 'internal'`).
     - Số còn phải thu thêm sau cấn trừ: `remainingAfterOffset = max(0, totalDueBefore - offsetAmount)`.
     - Phần cọc còn dư tối đa có thể hoàn: `maxRefundableDeposit = max(0, heldDeposit - offsetAmount)`.
   - **`'separate_refund'` (Thu riêng & Hoàn đủ cọc)**:
     - `offsetAmount = 0`, thu riêng tiền thiếu/phụ phí (`actualCollected`) và hoàn trả riêng tiền đặt cọc (`actualRefundDeposit`).
6. **Phân bổ số tiền thu thêm (`actualCollected`)**:
   - Ưu tiên bù nợ tiền thuê gốc trước: `collectedForRental = min(max(0, baseDebtBefore - offsetAmount), actualCollected)` → log `rental_in`.
   - Phần còn lại tính vào phụ phí: `collectedForFee = max(0, actualCollected - collectedForRental)` → log `fee_in`.
7. **Cập nhật vật lý từng chiếc áo**: Dựa vào `itemReturnSplits[lineId]` (`toLaundry`, `toAvailable`, `toMaintenance`), chuyển các `GarmentUnit` từ `rented` sang trạng thái tương ứng và xóa `currentOrderId`.

### 4.7. Hủy Đơn Có Kiểm Soát (`cancelOrder`)
- Giải phóng mọi `GarmentUnit` có `currentOrderId === orderId` về `'available'`.
- Giữ nguyên toàn bộ bút toán `rental_in` và `deposit_in` đã ghi ở các ca trước.
- Ghi mới vào sổ cái của ca hiện tại tối đa 2 bút toán chi (`direction: 'out'`):
  - `deposit_refund`: số tiền đặt cọc thực hoàn (`min(heldDeposit, refundDepositAmount)`).
  - `cancel_refund`: số tiền thuê thực hoàn (`min(order.paidAmount, refundRentalAmount)`).
- Số tiền thuê giữ lại không hoàn được lưu ở `cancelRetainedAmount = order.paidAmount - actualRefundRental`.

### 4.8. Đối Soát Két Tiền Theo Ca (`calculateShiftCashMetrics`) & Quy Tắc Bắt Buộc Mở Ca
- **Bắt buộc mở ca**: Khi `activeShift === null`, không cho phép tạo đơn mới (`PosWorkspace`), thu thêm tiền, trả đồ phát sinh tiền, hoặc hủy đơn; các nút thao tác khóa hoặc điều hướng sang `OpenShiftModal`.
- **Công thức Két Tiền Mặt Lý Thuyết cuối ca (`expectedClosingCash`)**:
  $$\text{expectedClosingCash} = \text{openingFloat} + \text{cashRentalCollected} + \text{cashSecurityCollected} - \text{cashSecurityRefunded} - \text{cashCancelRefunded}$$
  *(Lưu ý: chỉ cộng/trừ các giao dịch `method === 'cash'` thuộc `shift.id` và bỏ qua `direction === 'internal'`; các giao dịch `transfer` / `card` / `ewallet` được thống kê riêng để đối soát sao kê ngân hàng).*
- **Chênh lệch két**: `discrepancy = actualClosingCash - expectedClosingCash`.

---

## 5. Hệ Thống UI Design Tokens (`index.html`, `src/index.css`)

### 5.1. Bảng màu Light & Dark Mode (Haravan Flat UI)
| Token / Vai trò | Light Mode | Dark Mode (`.dark`) |
|---|---|---|
| Nền tổng thể (`.haravan-canvas`) | `#F4F6F8` | `#0F141C` |
| Nền thẻ nội dung (`.haravan-card`) | `#FFFFFF` | `#18202C` |
| Nền khối phụ (`.haravan-subtle`) | `#F9FAFB` | `#1E293B` |
| Viền thẻ chuẩn | `1px solid #DFE3E8` | `1px solid #2D3748` |
| Viền input / nút phụ | `#C4CDD5` | `#374151` |
| Chữ chính | `#212B36` | `#F1F5F9` |
| Chữ phụ / nhãn | `#637381` / `#454F5B` | `#94A3B8` / `#CBD5E1` |
| Chữ mờ / placeholder | `#919EAB` | `#64748B` |
| Xanh thương hiệu (Primary `.btn-haravan-primary`) | `#0066FF` (hover `#0052CC`) | `#0066FF` (nhấn sáng `#60A5FA`) |
| Thành công / Sẵn sàng (`emerald`) | Nền `#E6F6F0` / Chữ `#007B55` / Viền `#B7E4D3` | `emerald-500/15` / `emerald-300` |
| Cảnh báo / Chờ lấy / Giặt (`amber`) | Nền `#FFF7E6` / Chữ `#B76E00` / Viền `#FFE1A8` | `amber-500/15` / `amber-300` |
| Nguy hiểm / Quá hạn / Lỗi (`red`) | Nền `#FFEBE9` / Chữ `#B72136` / Viền `#FFCAC4` | `rose-500/15` / `rose-300` |
| Đang thuê / Thông tin (`blue`) | Nền `#EEF4FF` / Chữ `#0052CC` / Viền `#C5DCFF` | `#0066FF/20` / `#60A5FA` |

### 5.2. Typography, Khoảng cách & Bo góc
- **Font chữ chính**: `'Google Sans', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif` (`html` root `font-size: 15.5px`, `line-height: 1.5`, `letter-spacing: -0.01em`).
- **Font hóa đơn tùy chọn**: `'Dancing Script'` (`.font-receipt-script`) và `'Cormorant Garamond'` (`.font-receipt-serif`).
- **Số liệu tiền & mã đơn**: Bắt buộc dùng `.font-tabular` / `.tabular-nums` (`font-variant-numeric: tabular-nums`) để các cột số thẳng hàng.
- **Nhịp khoảng cách & Bo góc**: Padding khung chính `p-4` (`16px`), khoảng cách Bento grid `gap-3.5` / `space-y-3.5` (`14px`), bo góc thẻ `rounded-lg` (`8px`), bo góc nút/input/khối con `rounded-md` (`6px`), chiều cao tối thiểu nút thao tác `min-h-[36px]`.
- **In nhiệt (`@media print`)**: Ẩn toàn bộ DOM trừ `#printable-receipt` với `max-width: 84mm`, `padding: 6mm 4mm`, nền `#ffffff !important` và `-webkit-print-color-adjust: exact`.
