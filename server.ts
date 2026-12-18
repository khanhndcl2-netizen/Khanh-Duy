import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  buildUnitsFromProductsAndOrders,
  createEmptyStoreData,
  createSeedData,
  DEFAULT_RECEIPT_DESIGN,
} from './src/data/seedData.ts';
import { DEFAULT_PRODUCT_CATEGORIES, type PosStoreData } from './src/types/pos.ts';
import {
  DAILY_BACKUP_DIR_NAME,
  DAILY_BACKUP_RETENTION_COUNT,
  getDailyBackupFilename,
  getVietnamDateIso,
  selectBackupsToPrune,
} from './src/utils/dailyBackup.ts';
import { getOrderBaseTotal, normalizeCashLedger } from './src/utils/ledger.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'pos-database.json');

function parseLegacyBankInfo(bankInfo?: string) {
  const parts = (bankInfo || '')
    .split(/[·|\-]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return [];
  return [
    {
      id: 'bank-1',
      bankName: parts[0] || 'Ngân hàng',
      accountNumber: parts[1] || '',
      accountHolder: parts[2] || '',
      isDefault: true,
    },
  ];
}

function migrateStore(raw: PosStoreData): PosStoreData {
  const products = Array.isArray(raw.products) ? raw.products : [];
  const rawOrders = Array.isArray(raw.orders) ? raw.orders : [];
  const orders = rawOrders.map((o) => {
    const rawItems = Array.isArray(o.items) ? o.items : [];
    const needsBaseDaysCheck = rawItems.some((item) => item.baseDays === undefined);
    let inferredLegacyBaseDays = 1;
    if (needsBaseDaysCheck && o.rentalDays > 1) {
      const calcSubtotal = (bd: number) =>
        rawItems.reduce((sum, it) => {
          if (typeof it.customTotalOverride === 'number') {
            return sum + Math.max(0, it.customTotalOverride);
          }
          const extra = Math.max(0, o.rentalDays - bd);
          const line = (it.unitPrice + extra * it.extraDayFee) * it.quantity;
          return sum + Math.max(0, line - it.discountAmount * it.quantity);
        }, 0);
      const sub3 = calcSubtotal(3);
      const sub1 = calcSubtotal(1);
      if (o.subtotal === sub3 && sub3 !== sub1) {
        inferredLegacyBaseDays = 3;
      }
    }
    const items = rawItems.map((it) => ({
      ...it,
      baseDays:
        typeof it.baseDays === 'number' && Number.isFinite(it.baseDays) && it.baseDays >= 1
          ? Math.floor(it.baseDays)
          : inferredLegacyBaseDays,
    }));
    const withItems = { ...o, items };
    return {
      ...withItems,
      refundedAmount:
        typeof o.refundedAmount === 'number' && Number.isFinite(o.refundedAmount)
          ? Math.max(0, o.refundedAmount)
          : undefined,
      baseTotalAmount: getOrderBaseTotal(withItems),
    };
  });
  const existingUnits = Array.isArray(raw.units) ? raw.units : [];
  const units =
    existingUnits.length > 0
      ? existingUnits
      : buildUnitsFromProductsAndOrders(products, orders);
  const shifts = Array.isArray(raw.shifts) ? raw.shifts : [];
  const promotions = Array.isArray(raw.promotions)
    ? raw.promotions.map((p) => ({
        ...p,
        usedCount: typeof p.usedCount === 'number' ? p.usedCount : 0,
      }))
    : [];
  const rawSettings = raw.settings ?? createSeedData().settings;
  const bankAccounts =
    Array.isArray(rawSettings.bankAccounts) && rawSettings.bankAccounts.length > 0
      ? rawSettings.bankAccounts
      : Array.isArray(rawSettings.bankAccounts)
      ? []
      : parseLegacyBankInfo(rawSettings.bankInfo);
  const primaryBank = bankAccounts.find((b) => b.isDefault) ?? bankAccounts[0];
  const bankInfo = primaryBank
    ? [primaryBank.bankName, primaryBank.accountNumber, primaryBank.accountHolder]
        .filter(Boolean)
        .join(' · ')
    : rawSettings.bankInfo || '';

  const mergedCategories = Array.from(
    new Set(
      [
        ...(Array.isArray(raw.categories) && raw.categories.length > 0
          ? raw.categories
          : DEFAULT_PRODUCT_CATEGORIES),
        ...products.map((p) => (p.category || '').trim()),
      ]
        .map((c) => c.trim())
        .filter((c) => Boolean(c) && c !== 'Tất cả')
    )
  );

  return {
    ...raw,
    settings: {
      ...rawSettings,
      bankAccounts,
      bankInfo,
      receiptDesign: {
        ...DEFAULT_RECEIPT_DESIGN,
        ...(rawSettings.receiptDesign ?? {}),
      },
    },
    products,
    categories: mergedCategories,
    units,
    customers: Array.isArray(raw.customers) ? raw.customers : [],
    orders,
    shifts,
    promotions,
    cashTransactions: normalizeCashLedger(orders, raw.cashTransactions),
  };
}

export function ensureDailyBackupInDir(
  dataDir: string = DATA_DIR,
  dbFilePath: string = DB_FILE,
  now: Date = new Date()
): boolean {
  try {
    if (!fs.existsSync(dbFilePath)) {
      return false;
    }
    const backupDir = path.join(dataDir, DAILY_BACKUP_DIR_NAME);
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    const todayIso = getVietnamDateIso(now);
    const backupFilename = getDailyBackupFilename(todayIso);
    const backupPath = path.join(backupDir, backupFilename);

    if (!fs.existsSync(backupPath)) {
      const tmpBackupPath = `${backupPath}.tmp`;
      fs.copyFileSync(dbFilePath, tmpBackupPath);
      fs.renameSync(tmpBackupPath, backupPath);
    }

    const entries = fs.readdirSync(backupDir);
    const toDelete = selectBackupsToPrune(entries, DAILY_BACKUP_RETENTION_COUNT);
    for (const oldName of toDelete) {
      try {
        fs.unlinkSync(path.join(backupDir, oldName));
      } catch (pruneErr) {
        console.error(`[backup] Không thể xóa bản sao lưu cũ "${oldName}":`, pruneErr);
      }
    }
    return true;
  } catch (err) {
    console.error('[backup] Lỗi sao lưu hằng ngày (Express):', err);
    return false;
  }
}

function ensureDbFile(): PosStoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const initial = createSeedData();
    writeDbFile(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as PosStoreData;
    if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.orders)) {
      throw new Error('Invalid DB structure');
    }
    return migrateStore(parsed);
  } catch {
    const fallback = createSeedData();
    writeDbFile(fallback);
    return fallback;
  }
}

function writeDbFile(data: PosStoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
  ensureDailyBackupInDir(DATA_DIR, DB_FILE);
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '15mb' }));
  app.use('/data', (_req, res) => {
    res.status(403).end('Forbidden');
  });

  ensureDbFile();

  app.get('/api/store', (_req, res) => {
    try {
      const data = ensureDbFile();
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Không thể đọc dữ liệu cục bộ.' });
    }
  });

  app.put('/api/store', (req, res) => {
    try {
      const payload = req.body as PosStoreData;
      if (
        !payload ||
        !Array.isArray(payload.products) ||
        !Array.isArray(payload.customers) ||
        !Array.isArray(payload.orders) ||
        !Array.isArray(payload.promotions) ||
        !payload.settings
      ) {
        res.status(400).json({ error: 'Cấu trúc dữ liệu không hợp lệ.' });
        return;
      }
      writeDbFile(migrateStore(payload));
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Không thể lưu dữ liệu xuống ổ đĩa.' });
    }
  });

  app.post('/api/store/reset', (_req, res) => {
    try {
      const fresh = createEmptyStoreData();
      writeDbFile(fresh);
      res.json(fresh);
    } catch {
      res.status(500).json({ error: 'Không thể khôi phục ứng dụng trống.' });
    }
  });

  app.post('/api/store/backup', (_req, res) => {
    ensureDbFile();
    const ok = ensureDailyBackupInDir(DATA_DIR, DB_FILE);
    res.json({ ok });
  });

  if (process.env.NODE_ENV !== 'production') {
    let hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      plugins: [
        {
          name: 'noop-hmr-when-disabled',
          enforce: 'post',
          configResolved(resolvedConfig) {
            hmrDisabled =
              process.env.DISABLE_HMR === 'true' ||
              resolvedConfig.server.hmr === false ||
              resolvedConfig.server.ws === false;
          },
          transform(code, id) {
            if (
              hmrDisabled &&
              id.endsWith('/vite/dist/client/client.mjs') &&
              code.includes('await wsTransport.connect(handlers);')
            ) {
              return {
                code: code.replace('await wsTransport.connect(handlers);', 'return;'),
                map: null,
              };
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        ws: process.env.DISABLE_HMR !== 'true' ? { server: httpServer } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Ao Dai POS server running at http://localhost:${PORT}`);
  });
}

startServer();
