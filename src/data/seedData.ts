import {
  DEFAULT_PRODUCT_CATEGORIES,
  type AoDaiProduct,
  type GarmentUnit,
  type PosStoreData,
  type ReceiptDesignConfig,
  type RentalOrder,
} from '../types/pos';
import { addDaysIso, getTodayIso } from '../utils/format';
import { backfillCashTransactionsFromOrders } from '../utils/ledger';

export const DEFAULT_RECEIPT_DESIGN: ReceiptDesignConfig = {
  template: 'classic',
  accentColor: '#E57399',
  paperTint: '#FFF9FB',
  titleFont: 'script',
  receiptTitle: 'Phiếu Thuê Áo Dài',
  receiptSubtitle: 'CẢM ƠN QUÝ KHÁCH ĐÃ TIN CHỌN!',
  barcodeCaption: 'QUÉT MÃ ĐƠN KHI NHẬN / TRẢ ÁO DÀI:',
  showCornerBows: true,
  showDashedFrame: true,
  showBarcode: true,
  showPaymentHearts: true,
  showBankInfo: true,
  logoImage: '',
};

export function buildUnitsFromProductsAndOrders(
  products: AoDaiProduct[],
  orders: RentalOrder[],
  existingUnits: GarmentUnit[] = []
): GarmentUnit[] {
  const now = new Date().toISOString();
  const units: GarmentUnit[] = [];

  for (const prod of products) {
    for (const sizeEntry of prod.sizes) {
      const existingForSize = existingUnits.filter(
        (u) => u.productId === prod.id && u.size === sizeEntry.size
      );

      for (let idx = 1; idx <= sizeEntry.stock; idx++) {
        const existing = existingForSize[idx - 1];
        if (existing) {
          units.push(existing);
        } else {
          const code = `${prod.sku}-${sizeEntry.size}-${String(idx).padStart(2, '0')}`;
          units.push({
            id: `unit-${prod.id}-${sizeEntry.size}-${idx}`,
            productId: prod.id,
            unitCode: code,
            size: sizeEntry.size,
            status: 'available',
            updatedAt: now,
          });
        }
      }
    }
  }

  // Sync currently renting orders onto units if units were freshly generated
  if (existingUnits.length === 0) {
    for (const ord of orders) {
      if (ord.status !== 'renting') continue;
      for (const item of ord.items) {
        let needed = item.quantity;
        for (const u of units) {
          if (
            needed > 0 &&
            u.productId === item.productId &&
            u.size === item.size &&
            u.status === 'available'
          ) {
            u.status = 'rented';
            u.currentOrderId = ord.id;
            needed--;
          }
        }
      }
    }

    // Mark 1 returned item as currently in laundry so user immediately sees the laundry workflow
    const returnedOrder = orders.find((o) => o.status === 'returned');
    if (returnedOrder && returnedOrder.items[0]) {
      const targetItem = returnedOrder.items[0];
      const u = units.find(
        (unit) =>
          unit.productId === targetItem.productId &&
          unit.size === targetItem.size &&
          unit.status === 'available'
      );
      if (u) {
        u.status = 'laundry';
        u.laundryNote = `Giặt hấp sau đơn ${returnedOrder.orderNumber}`;
      }
    }
  }

  return units;
}

export function createSeedData(): PosStoreData {
  const today = getTodayIso();
  const yesterday = addDaysIso(today, -1);
  const tomorrow = addDaysIso(today, 1);
  const prev5Days = addDaysIso(today, -5);
  const prev3Days = addDaysIso(today, -3);

  const products: AoDaiProduct[] = [
    {
      id: 'prod-1',
      sku: 'AD-CUOI-01',
      barcode: '8935001000018',
      name: 'Áo Dài Cưới Phượng Hoàng Lụa Đỏ',
      category: 'Áo Dài Cưới',
      sizes: [
        { size: 'S', stock: 1 },
        { size: 'M', stock: 2 },
        { size: 'L', stock: 1 },
      ],
      rentalPrice3Days: 950000,
      extraDayFee: 180000,
      replacementValue: 4500000,
      securityDeposit: 500000,
      image: '/src/assets/images/aodai_red_bridal_1795268938167.jpg',
      fabric: 'Lụa tơ tằm thêu tay chỉ vàng',
      notes: 'Kèm quần lụa đỏ đồng bộ',
    },
    {
      id: 'prod-2',
      sku: 'AD-CUOI-02',
      barcode: '8935001000025',
      name: 'Áo Dài Cô Dâu Ngọc Trai Trắng Ngà',
      category: 'Áo Dài Cưới',
      sizes: [
        { size: 'S', stock: 2 },
        { size: 'M', stock: 2 },
        { size: 'L', stock: 1 },
      ],
      rentalPrice3Days: 880000,
      extraDayFee: 160000,
      replacementValue: 3900000,
      securityDeposit: 500000,
      image: '/src/assets/images/aodai_ivory_pearl_1795268940274.jpg',
      fabric: 'Lụa satin Nhật đính ngọc trai',
      notes: 'Phù hợp lễ gia tiên hoặc rước dâu',
    },
    {
      id: 'prod-3',
      sku: 'AD-TT-03',
      barcode: '8935001000032',
      name: 'Áo Dài Nhung Ngọc Lục Bảo Hoa Sen',
      category: 'Áo Dài Truyền Thống',
      sizes: [
        { size: 'M', stock: 2 },
        { size: 'L', stock: 2 },
        { size: 'XL', stock: 1 },
      ],
      rentalPrice3Days: 650000,
      extraDayFee: 120000,
      replacementValue: 2800000,
      securityDeposit: 300000,
      image: '/src/assets/images/aodai_emerald_velvet_1795268941212.jpg',
      fabric: 'Nhung the cao cấp vẽ tay',
      notes: 'Phù hợp mẹ cô dâu, sự kiện trang trọng',
    },
    {
      id: 'prod-4',
      sku: 'AD-CT-04',
      barcode: '8935001000049',
      name: 'Áo Dài Cách Tân Tơ Hồng Phấn',
      category: 'Áo Dài Cách Tân',
      sizes: [
        { size: 'S', stock: 3 },
        { size: 'M', stock: 3 },
        { size: 'L', stock: 2 },
      ],
      rentalPrice3Days: 420000,
      extraDayFee: 80000,
      replacementValue: 1650000,
      securityDeposit: 0,
      image: '/src/assets/images/aodai_pastel_cach_tan_1795268940626.jpg',
      fabric: 'Tơ organza kèm chân váy xếp ly',
      notes: 'Kèm chân váy kem dập ly',
    },
    {
      id: 'prod-5',
      sku: 'AD-NAM-05',
      barcode: '8935001000056',
      name: 'Áo Dài Nam Gấm Xanh Than',
      category: 'Áo Dài Nam',
      sizes: [
        { size: 'M', stock: 2 },
        { size: 'L', stock: 3 },
        { size: 'XL', stock: 2 },
      ],
      rentalPrice3Days: 550000,
      extraDayFee: 100000,
      replacementValue: 2400000,
      securityDeposit: 0,
      image: '/src/assets/images/aodai_navy_male_1795268941039.jpg',
      fabric: 'Gấm dệt họa tiết chìm',
      notes: 'Kèm quần tây âu xanh than',
    },
    {
      id: 'prod-6',
      sku: 'PK-KD-06',
      barcode: '8935001000063',
      name: 'Bộ Khăn Đóng Nhung & Ví Thêu Tay',
      category: 'Phụ Kiện & Khăn Đóng',
      sizes: [{ size: 'FreeSize', stock: 4 }],
      rentalPrice3Days: 180000,
      extraDayFee: 40000,
      replacementValue: 850000,
      securityDeposit: 0,
      image: '/src/assets/images/aodai_accessories_khan_dong_1795268941525.jpg',
      fabric: 'Nhung thêu kim tuyến & ngọc trai',
      notes: 'Cho thuê lẻ hoặc kèm áo dài cưới',
    },
    {
      id: 'prod-7',
      sku: 'AD-TT-07',
      barcode: '8935001000070',
      name: 'Áo Dài Bưng Quả Lụa Trắng Ngọc',
      category: 'Áo Dài Truyền Thống',
      sizes: [
        { size: 'S', stock: 4 },
        { size: 'M', stock: 6 },
        { size: 'L', stock: 4 },
      ],
      rentalPrice3Days: 260000,
      extraDayFee: 50000,
      replacementValue: 1100000,
      securityDeposit: 0,
      image: '/src/assets/images/aodai_ivory_pearl_1795268940274.jpg',
      fabric: 'Lụa Mỹ mềm rũ thoáng mát',
      notes: 'Có đủ bộ cho đội bưng quả 6–10 người',
    },
    {
      id: 'prod-8',
      sku: 'AD-NAM-08',
      barcode: '8935001000087',
      name: 'Áo Dài Chú Rể Đỏ Son Phượng Long',
      category: 'Áo Dài Nam',
      sizes: [
        { size: 'M', stock: 1 },
        { size: 'L', stock: 2 },
        { size: 'XL', stock: 1 },
      ],
      rentalPrice3Days: 680000,
      extraDayFee: 130000,
      replacementValue: 3200000,
      securityDeposit: 300000,
      image: '/src/assets/images/aodai_red_bridal_1795268938167.jpg',
      fabric: 'Gấm lụa đỏ son dệt nổi',
      notes: 'Đồng bộ với Áo Dài Cưới AD-CUOI-01',
    },
  ];

  const orders: RentalOrder[] = [
    {
      id: 'ord-1',
      orderNumber: 'AD-2611-001',
      createdAt: `${yesterday}T10:30:00.000Z`,
      status: 'renting',
      customerId: 'cust-1',
      customerName: 'Trần Minh Thư',
      customerPhone: '0912345678',
      customerCccd: '079196004521',
      pickupDate: yesterday,
      returnDate: tomorrow,
      rentalDays: 3,
      items: [
        {
          lineId: 'line-1',
          productId: 'prod-1',
          sku: 'AD-CUOI-01',
          name: 'Áo Dài Cưới Phượng Hoàng Lụa Đỏ',
          size: 'M',
          quantity: 1,
          originalPrice: 950000,
          unitPrice: 950000,
          discountAmount: 0,
          extraDayFee: 180000,
          baseDays: 3,
          itemNote: 'Lên gấu nhẹ 1.5cm',
          image: '/src/assets/images/aodai_red_bridal_1795268938167.jpg',
        },
        {
          lineId: 'line-2',
          productId: 'prod-6',
          sku: 'PK-KD-06',
          name: 'Bộ Khăn Đóng Nhung & Ví Thêu Tay',
          size: 'FreeSize',
          quantity: 1,
          originalPrice: 180000,
          unitPrice: 180000,
          discountAmount: 0,
          extraDayFee: 40000,
          baseDays: 3,
          itemNote: '',
          image: '/src/assets/images/aodai_accessories_khan_dong_1795268941525.jpg',
        },
      ],
      subtotal: 1130000,
      discountTotal: 0,
      shippingFee: 0,
      baseTotalAmount: 1130000,
      totalAmount: 1130000,
      paidAmount: 600000,
      remainingAmount: 530000,
      securityDeposit: 0,
      cccdVerifiedNoDeposit: true,
      collateralType: 'none',
      collateralNote: 'Đã xác minh ảnh CCCD 079196004521 (miễn tiền cọc)',
      lateFee: 0,
      damageFee: 0,
      depositRefunded: false,
      isDeliveryLater: false,
      shippingAddress: '',
      orderNote: 'Khách đã nhận đồ chiều hôm qua',
      paymentHistory: [
        {
          id: 'pay-1',
          amount: 600000,
          method: 'transfer',
          note: 'Cọc trước khi lấy đồ',
          timestamp: `${yesterday}T10:30:00.000Z`,
        },
      ],
    },
    {
      id: 'ord-2',
      orderNumber: 'AD-2611-002',
      createdAt: `${today}T08:45:00.000Z`,
      status: 'deposited',
      customerId: 'cust-2',
      customerName: 'Nguyễn Hoàng Nam',
      customerPhone: '0987654321',
      customerCccd: '079094012388',
      pickupDate: tomorrow,
      returnDate: addDaysIso(tomorrow, 2),
      rentalDays: 3,
      items: [
        {
          lineId: 'line-3',
          productId: 'prod-5',
          sku: 'AD-NAM-05',
          name: 'Áo Dài Nam Gấm Xanh Than',
          size: 'L',
          quantity: 1,
          originalPrice: 550000,
          unitPrice: 550000,
          discountAmount: 0,
          extraDayFee: 100000,
          baseDays: 3,
          itemNote: '',
          image: '/src/assets/images/aodai_navy_male_1795268941039.jpg',
        },
        {
          lineId: 'line-4',
          productId: 'prod-2',
          sku: 'AD-CUOI-02',
          name: 'Áo Dài Cô Dâu Ngọc Trai Trắng Ngà',
          size: 'M',
          quantity: 1,
          originalPrice: 880000,
          unitPrice: 880000,
          discountAmount: 0,
          extraDayFee: 160000,
          baseDays: 3,
          itemNote: '',
          image: '/src/assets/images/aodai_ivory_pearl_1795268940274.jpg',
        },
      ],
      subtotal: 1430000,
      discountTotal: 0,
      shippingFee: 0,
      baseTotalAmount: 1430000,
      totalAmount: 1430000,
      paidAmount: 500000,
      remainingAmount: 930000,
      securityDeposit: 0,
      cccdVerifiedNoDeposit: true,
      collateralType: 'none',
      collateralNote: 'Đã xác minh CCCD khi đặt lịch',
      lateFee: 0,
      damageFee: 0,
      depositRefunded: false,
      isDeliveryLater: false,
      shippingAddress: '',
      orderNote: 'Khách hẹn 9h sáng mai ghé thử lại và lấy áo',
      paymentHistory: [
        {
          id: 'pay-2',
          amount: 500000,
          method: 'cash',
          note: 'Trả trước',
          timestamp: `${today}T08:45:00.000Z`,
        },
      ],
    },
    {
      id: 'ord-3',
      orderNumber: 'AD-2611-003',
      createdAt: `${prev5Days}T15:10:00.000Z`,
      status: 'returned',
      customerId: 'cust-3',
      customerName: 'Lê Ngọc Bích',
      customerPhone: '0909887766',
      customerCccd: '079188009112',
      pickupDate: prev5Days,
      returnDate: prev3Days,
      actualReturnedAt: `${prev3Days}T17:30:00.000Z`,
      rentalDays: 3,
      items: [
        {
          lineId: 'line-5',
          productId: 'prod-3',
          sku: 'AD-TT-03',
          name: 'Áo Dài Nhung Ngọc Lục Bảo Hoa Sen',
          size: 'L',
          quantity: 1,
          originalPrice: 650000,
          unitPrice: 650000,
          discountAmount: 0,
          extraDayFee: 120000,
          baseDays: 3,
          itemNote: '',
          image: '/src/assets/images/aodai_emerald_velvet_1795268941212.jpg',
        },
      ],
      subtotal: 650000,
      discountTotal: 0,
      shippingFee: 0,
      baseTotalAmount: 650000,
      totalAmount: 650000,
      paidAmount: 650000,
      remainingAmount: 0,
      securityDeposit: 500000,
      depositMethod: 'cash',
      collateralType: 'cash_deposit',
      collateralNote: 'Đã hoàn lại tiền cọc 500.000₫',
      lateFee: 0,
      damageFee: 0,
      depositRefunded: true,
      depositRefundedAmount: 500000,
      depositRefundMethod: 'cash',
      isDeliveryLater: false,
      shippingAddress: '',
      orderNote: 'Áo đang được gửi giặt hấp sau khi trả',
      paymentHistory: [
        {
          id: 'pay-3',
          amount: 650000,
          method: 'cash',
          note: 'Thanh toán đủ',
          timestamp: `${prev5Days}T15:10:00.000Z`,
        },
      ],
    },
  ];

  return {
    settings: {
      shopName: 'Áo Dài Em Lụa',
      phone: '0908 612 889',
      address: '142 Võ Văn Tần, Phường Võ Thị Sáu, Quận 3, TP.HCM',
      bankInfo: 'Vietcombank · 0071001284921 · AO DAI EM LUA',
      bankAccounts: [
        {
          id: 'bank-1',
          bankName: 'Vietcombank',
          accountNumber: '0071001284921',
          accountHolder: 'AO DAI EM LUA',
          isDefault: true,
        },
        {
          id: 'bank-2',
          bankName: 'Techcombank',
          accountNumber: '19036888999012',
          accountHolder: 'AO DAI EM LUA',
          isDefault: false,
        },
      ],
      defaultRentalDays: 1,
      allowPriceEdit: true,
      autoPrintReceipt: false,
      allowTempBill: true,
      receiptFooterNote:
        'Quý khách vui lòng giữ gìn trang phục, không tự giặt tẩy bằng chất tẩy mạnh. Cảm ơn quý khách.',
      receiptDesign: DEFAULT_RECEIPT_DESIGN,
    },
    products,
    categories: [...DEFAULT_PRODUCT_CATEGORIES],
    units: buildUnitsFromProductsAndOrders(products, orders),
    customers: [
      {
        id: 'cust-1',
        name: 'Trần Minh Thư',
        phone: '0912345678',
        cccd: '079196004521',
        address: '28 Nguyễn Đình Chiểu, Q.1, TP.HCM',
        measurementsNote: 'Cao 1m62, 50kg · Eo 65cm · Hay đi guốc 7cm',
        createdAt: `${prev5Days}T09:15:00.000Z`,
      },
      {
        id: 'cust-2',
        name: 'Nguyễn Hoàng Nam',
        phone: '0987654321',
        cccd: '079094012388',
        address: '45 Lê Văn Sỹ, Q.Phú Nhuận, TP.HCM',
        measurementsNote: 'Cao 1m75, 70kg · Vai rộng, mặc size L',
        createdAt: `${prev3Days}T14:20:00.000Z`,
      },
      {
        id: 'cust-3',
        name: 'Lê Ngọc Bích',
        phone: '0909887766',
        cccd: '079188009112',
        address: '112 Cách Mạng Tháng 8, Q.3, TP.HCM',
        measurementsNote: 'Thuê cho mẹ cô dâu, size L, lên gấu 2cm',
        createdAt: `${yesterday}T10:05:00.000Z`,
      },
    ],
    promotions: [],
    orders,
    orderCounter: {
      month: today.replace(/-/g, '').slice(2, 6),
      seq: orders.reduce((max, o) => {
        const ym = today.replace(/-/g, '').slice(2, 6);
        const m = new RegExp(`^AD-${ym}-(\\d+)$`).exec(o.orderNumber);
        return m ? Math.max(max, Number(m[1]) || 0) : max;
      }, 0),
    },
    shifts: [],
    cashTransactions: backfillCashTransactionsFromOrders(orders),
  };
}

export function createEmptyStoreData(): PosStoreData {
  const today = getTodayIso();
  return {
    settings: {
      shopName: 'Áo Dài Em Lụa',
      phone: '',
      address: '',
      bankInfo: '',
      bankAccounts: [],
      defaultRentalDays: 1,
      allowPriceEdit: true,
      autoPrintReceipt: false,
      allowTempBill: true,
      receiptFooterNote:
        'Quý khách vui lòng giữ gìn trang phục, không tự giặt tẩy bằng chất tẩy mạnh. Cảm ơn quý khách.',
      receiptDesign: DEFAULT_RECEIPT_DESIGN,
    },
    products: [],
    categories: [...DEFAULT_PRODUCT_CATEGORIES],
    units: [],
    customers: [],
    promotions: [],
    orders: [],
    orderCounter: {
      month: today.replace(/-/g, '').slice(2, 6),
      seq: 0,
    },
    shifts: [],
    cashTransactions: [],
  };
}

