import { useEffect, useMemo, useState } from 'react';
import { IconContext } from '@phosphor-icons/react';
import { CustomersView } from './components/CustomersView';
import { HandoverConfirmModal } from './components/HandoverConfirmModal';
import { InventoryView } from './components/InventoryView';
import {
  buildOrderNotifications,
  NotificationCenter,
} from './components/NotificationCenter';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OrdersView } from './components/OrdersView';
import { PosWorkspace } from './components/PosWorkspace';
import { ReportsShiftView } from './components/ReportsShiftView';
import { SettingsView } from './components/SettingsView';
import { CloseShiftModal, OpenShiftModal } from './components/ShiftModal';
import { type NavTab, SidebarNav } from './components/SidebarNav';
import { VouchersView } from './components/VouchersView';
import { usePosStore } from './hooks/usePosStore';
import { getTodayIso } from './utils/format';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('pos');
  const [focusedOrderId, setFocusedOrderId] = useState<string | null>(null);
  const [pendingOrderAction, setPendingOrderAction] = useState<{
    orderId: string;
    action: 'reschedule' | 'cancel' | 'return';
  } | null>(null);
  const [pendingPosCustomerId, setPendingPosCustomerId] = useState<string | null>(null);
  const [handoverOrderId, setHandoverOrderId] = useState<string | null>(null);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [showOpenShiftModal, setShowOpenShiftModal] = useState(false);
  const [showCloseShiftModal, setShowCloseShiftModal] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('laman-pos-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('laman-pos-theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  const {
    store,
    isLoading,
    isSaving,
    storageStatus,
    chooseLocalFolder,
    reconnectLocalFolder,
    disconnectLocalFolder,
    openLocalFolder,
    ensureDailyBackup,
    addOrder,
    settleOrderPayment,
    handoverOrder,
    rescheduleOrder,
    completeOrderReturn,
    cancelOrder,
    refundOrder,
    changeOrderSize,
    transitionProductSizeUnits,
    completeLaundryBatch,
    updateUnitStatus,
    addCustomer,
    updateCustomer,
    upsertProduct,
    deleteProduct,
    addCategory,
    upsertPromotion,
    deletePromotion,
    openShift,
    closeShift,
    updateSettings,
    importFullStore,
    resetToSeed,
  } = usePosStore();

  const today = getTodayIso();

  useEffect(() => {
    const name = store.settings.shopName.trim() || 'Áo Dài Em Lụa';
    document.title = `${name} — POS Cho Thuê Áo Dài`;
  }, [store.settings.shopName]);

  const { activeRentalsCount, overdueCount, laundryCount } = useMemo(() => {
    let active = 0;
    let overdue = 0;
    let laundry = 0;
    for (const o of store.orders) {
      if (o.status === 'renting' || o.status === 'deposited') active++;
      if (o.status === 'renting' && o.returnDate < today) overdue++;
    }
    for (const u of store.units) {
      if (u.status === 'laundry') laundry++;
    }
    return { activeRentalsCount: active, overdueCount: overdue, laundryCount: laundry };
  }, [store.orders, store.units, today]);

  const notificationsCount = useMemo(
    () =>
      buildOrderNotifications(store.orders).filter(
        (n) => n.urgency === 'overdue' || n.urgency === 'today'
      ).length,
    [store.orders]
  );

  const activeShift = useMemo(
    () => store.shifts.find((s) => s.status === 'open') ?? null,
    [store.shifts]
  );

  const existingTodayClosedShift = useMemo(
    () =>
      store.shifts.find((s) => s.date === today && s.status === 'closed') ?? null,
    [store.shifts, today]
  );

  const handoverOrderTarget = useMemo(
    () =>
      handoverOrderId
        ? store.orders.find(
            (o) => o.id === handoverOrderId && o.status === 'deposited'
          ) ?? null
        : null,
    [handoverOrderId, store.orders]
  );

  const handoverOrderCustomer = useMemo(
    () =>
      handoverOrderTarget?.customerId
        ? store.customers.find((c) => c.id === handoverOrderTarget.customerId) ?? null
        : null,
    [handoverOrderTarget, store.customers]
  );

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center haravan-canvas text-sm text-[#637381] dark:text-[#94A3B8]">
        Đang tải dữ liệu quầy cho thuê áo dài...
      </div>
    );
  }

  return (
    <IconContext.Provider value={{ weight: 'duotone' }}>
      <div className="min-h-screen flex haravan-canvas text-[#212B36] dark:text-[#F1F5F9]">
      <SidebarNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        shopName={store.settings.shopName}
        activeRentalsCount={activeRentalsCount}
        overdueCount={overdueCount}
        laundryCount={laundryCount}
        notificationsCount={notificationsCount}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        activeShift={activeShift}
        onOpenShiftClick={() => setShowOpenShiftModal(true)}
        onCloseShiftClick={() => setShowCloseShiftModal(true)}
        theme={theme}
        onChangeTheme={setTheme}
        isSaving={isSaving}
        lastSavedAt={storageStatus.lastSavedAt}
      />

      <main className="flex-1 min-w-0">
        {activeTab === 'pos' && (
          <PosWorkspace
            store={store}
            activeShift={activeShift}
            initialCustomerId={pendingPosCustomerId}
            onConsumeInitialCustomer={() => setPendingPosCustomerId(null)}
            onOpenShiftClick={() => setShowOpenShiftModal(true)}
            onCreateOrder={addOrder}
            onSaveCustomer={addCustomer}
            onUpdateCustomer={updateCustomer}
            onOpenOrder={(orderId) => {
              setFocusedOrderId(orderId);
              setActiveTab('orders');
            }}
            onRequestHandoverOrder={(orderId) => setHandoverOrderId(orderId)}
          />
        )}
        {activeTab === 'orders' && (
          <OrdersView
            store={store}
            activeShift={activeShift}
            onOpenShiftClick={() => setShowOpenShiftModal(true)}
            focusedOrderId={focusedOrderId}
            onClearFocusedOrder={() => setFocusedOrderId(null)}
            pendingOrderAction={pendingOrderAction}
            onClearPendingOrderAction={() => setPendingOrderAction(null)}
            onSettleOrderPayment={settleOrderPayment}
            onRequestHandoverOrder={(orderId) => setHandoverOrderId(orderId)}
            onRescheduleOrder={rescheduleOrder}
            onCompleteOrderReturn={completeOrderReturn}
            onCancelOrderWithRefund={cancelOrder}
            onRefundOrder={refundOrder}
            onChangeOrderSize={changeOrderSize}
          />
        )}
        {activeTab === 'inventory' && (
          <InventoryView
            store={store}
            onUpsertProduct={upsertProduct}
            onDeleteProduct={deleteProduct}
            onAddCategory={addCategory}
            onUpdateUnitStatus={updateUnitStatus}
            onTransitionSizeUnits={transitionProductSizeUnits}
            onCompleteLaundryBatch={completeLaundryBatch}
          />
        )}
        {activeTab === 'customers' && (
          <CustomersView
            store={store}
            onAddCustomer={addCustomer}
            onUpdateCustomer={updateCustomer}
            onCreateOrderForCustomer={(customerId) => {
              setPendingPosCustomerId(customerId);
              setActiveTab('pos');
            }}
            onOpenOrderInOrders={(orderId) => {
              setFocusedOrderId(orderId);
              setActiveTab('orders');
            }}
          />
        )}
        {activeTab === 'vouchers' && (
          <VouchersView
            store={store}
            onUpsertPromo={upsertPromotion}
            onDeletePromo={deletePromotion}
          />
        )}
        {activeTab === 'reports' && (
          <ReportsShiftView
            store={store}
            activeShift={activeShift}
            onOpenShiftClick={() => setShowOpenShiftModal(true)}
            onCloseShiftClick={() => setShowCloseShiftModal(true)}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsView
            store={store}
            storageStatus={storageStatus}
            isSaving={isSaving}
            onUpdateSettings={updateSettings}
            onImportStore={importFullStore}
            onResetSeed={resetToSeed}
            onChooseLocalFolder={chooseLocalFolder}
            onReconnectLocalFolder={reconnectLocalFolder}
            onDisconnectLocalFolder={disconnectLocalFolder}
            onOpenLocalFolder={openLocalFolder}
            onEnsureDailyBackup={ensureDailyBackup}
          />
        )}
      </main>

      <NotificationCenter
        orders={store.orders}
        isDrawerOpen={isNotificationsOpen}
        onOpenDrawer={() => setIsNotificationsOpen(true)}
        onCloseDrawer={() => setIsNotificationsOpen(false)}
        onOpenOrder={(orderId) => {
          setFocusedOrderId(orderId);
          setActiveTab('orders');
        }}
        onRequestHandoverOrder={(orderId) => setHandoverOrderId(orderId)}
        onOpenOrderAction={(orderId, action) => {
          setFocusedOrderId(orderId);
          setPendingOrderAction({ orderId, action });
          setActiveTab('orders');
        }}
      />

      {handoverOrderTarget && (
        <HandoverConfirmModal
          order={handoverOrderTarget}
          store={store}
          customer={handoverOrderCustomer}
          activeShift={activeShift}
          onOpenShiftClick={() => setShowOpenShiftModal(true)}
          onSettleOrderPayment={settleOrderPayment}
          onHandoverOrder={(orderId) => {
            handoverOrder(orderId);
            setHandoverOrderId(null);
          }}
          onClose={() => setHandoverOrderId(null)}
        />
      )}

      {showOpenShiftModal && (
        <OpenShiftModal
          existingTodayShift={existingTodayClosedShift}
          onClose={() => setShowOpenShiftModal(false)}
          onOpenShift={openShift}
        />
      )}

      {showCloseShiftModal && activeShift && (
        <CloseShiftModal
          shift={activeShift}
          orders={store.orders}
          allShifts={store.shifts}
          cashTransactions={store.cashTransactions}
          onClose={() => setShowCloseShiftModal(false)}
          onConfirmClose={(payload) => closeShift(activeShift.id, payload)}
        />
      )}

      <OfflineIndicator />
      </div>
    </IconContext.Provider>
  );
}
