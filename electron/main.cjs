const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const DB_FILENAME = 'pos-database.json';
const CONFIG_FILENAME = 'storage-config.json';
const DAILY_BACKUP_DIR_NAME = 'backups';
const DAILY_BACKUP_RETENTION_COUNT = 30;
const DAILY_BACKUP_FILE_REGEX = /^pos-database-(\d{4}-\d{2}-\d{2})\.json$/;
const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';
const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

let mainWindow = null;
let staticServer = null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function getConfigPath() {
  return path.join(app.getPath('userData'), CONFIG_FILENAME);
}

function getDefaultDataDir() {
  try {
    const docsDir = app.getPath('documents');
    const preferred = path.join(docsDir, 'LamAn-POS-Data');
    if (!fs.existsSync(preferred)) {
      fs.mkdirSync(preferred, { recursive: true });
    }
    return preferred;
  } catch {
    const fallback = path.join(app.getPath('userData'), 'data');
    if (!fs.existsSync(fallback)) {
      fs.mkdirSync(fallback, { recursive: true });
    }
    return fallback;
  }
}

function loadActiveDataDir() {
  const cfgPath = getConfigPath();
  if (fs.existsSync(cfgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
      if (parsed && typeof parsed.dataDir === 'string' && parsed.dataDir.trim()) {
        const dir = path.resolve(parsed.dataDir);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        return dir;
      }
    } catch {
      // ignore corrupted config and use default
    }
  }
  return getDefaultDataDir();
}

function saveActiveDataDir(dirPath) {
  const userDataDir = app.getPath('userData');
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }
  const resolved = path.resolve(dirPath);
  fs.writeFileSync(
    getConfigPath(),
    JSON.stringify({ dataDir: resolved }, null, 2),
    'utf-8'
  );
  return resolved;
}

function isValidStorePayload(payload) {
  return Boolean(
    payload &&
      typeof payload === 'object' &&
      Array.isArray(payload.products) &&
      Array.isArray(payload.customers) &&
      Array.isArray(payload.orders) &&
      Array.isArray(payload.promotions) &&
      payload.settings &&
      typeof payload.settings === 'object'
  );
}

function readLocalDb(dataDir) {
  const dbPath = path.join(dataDir, DB_FILENAME);
  if (!fs.existsSync(dbPath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
    return isValidStorePayload(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function getVietnamDateIso(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: VIETNAM_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);

    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;

    if (year && month && day) {
      const formatted = `${year}-${month}-${day}`;
      if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
        return formatted;
      }
    }
  } catch {
    // fallback to UTC+7 offset
  }
  return new Date(date.getTime() + VIETNAM_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

function ensureDailyBackup(dataDir, now = new Date()) {
  try {
    const dbPath = path.join(dataDir, DB_FILENAME);
    if (!fs.existsSync(dbPath)) {
      return false;
    }

    const backupDir = path.join(dataDir, DAILY_BACKUP_DIR_NAME);
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    const todayIso = getVietnamDateIso(now);
    const backupPath = path.join(backupDir, `pos-database-${todayIso}.json`);

    if (!fs.existsSync(backupPath)) {
      const tmpBackupPath = `${backupPath}.tmp`;
      fs.copyFileSync(dbPath, tmpBackupPath);
      fs.renameSync(tmpBackupPath, backupPath);
    }

    const entries = fs.readdirSync(backupDir);
    const matched = entries
      .map((name) => {
        const match = DAILY_BACKUP_FILE_REGEX.exec(name);
        return match ? { name, dateIso: match[1] } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.dateIso.localeCompare(a.dateIso));

    if (matched.length > DAILY_BACKUP_RETENTION_COUNT) {
      for (const oldEntry of matched.slice(DAILY_BACKUP_RETENTION_COUNT)) {
        try {
          fs.unlinkSync(path.join(backupDir, oldEntry.name));
        } catch (pruneErr) {
          console.error(
            `[backup] Không thể xóa bản sao lưu cũ "${oldEntry.name}":`,
            pruneErr
          );
        }
      }
    }
    return true;
  } catch (err) {
    console.error('[backup] Lỗi sao lưu hằng ngày (Electron):', err);
    return false;
  }
}

function writeLocalDb(dataDir, payload) {
  if (!isValidStorePayload(payload)) {
    throw new Error('Cấu trúc dữ liệu POS không hợp lệ.');
  }
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = path.join(dataDir, DB_FILENAME);
  const tmpPath = path.join(dataDir, `${DB_FILENAME}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
  fs.renameSync(tmpPath, dbPath);
  ensureDailyBackup(dataDir);
  return new Date().toISOString();
}

function startDistStaticServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        let pathname = decodeURIComponent(reqUrl.pathname);
        if (pathname === '/') pathname = '/index.html';

        const candidatePath = path.resolve(distDir, `.${pathname}`);
        if (!candidatePath.startsWith(distDir)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        let targetFile = candidatePath;
        if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
          targetFile = path.join(distDir, 'index.html');
        }

        const ext = path.extname(targetFile).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000',
        });
        fs.createReadStream(targetFile).pipe(res);
      } catch {
        res.writeHead(500);
        res.end('Internal Error');
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to bind local desktop server'));
        return;
      }
      resolve({ server, url: `http://127.0.0.1:${address.port}` });
    });
  });
}

function setupAppMenu() {
  if (process.platform === 'darwin') {
    const template = [
      {
        label: app.name,
        submenu: [
          { role: 'about', label: 'Giới thiệu Lâm An POS' },
          { type: 'separator' },
          { role: 'hide', label: 'Ẩn cửa sổ' },
          { role: 'hideOthers', label: 'Ẩn ứng dụng khác' },
          { role: 'unhide', label: 'Hiện tất cả' },
          { type: 'separator' },
          { role: 'quit', label: 'Thoát Lâm An POS' },
        ],
      },
      {
        label: 'Tệp',
        submenu: [
          {
            label: 'In hóa đơn',
            accelerator: 'CmdOrCtrl+P',
            click: () => mainWindow?.webContents.print(),
          },
          { role: 'close', label: 'Đóng cửa sổ' },
        ],
      },
      {
        label: 'Chỉnh sửa',
        submenu: [
          { role: 'undo', label: 'Hoàn tác' },
          { role: 'redo', label: 'Làm lại' },
          { type: 'separator' },
          { role: 'cut', label: 'Cắt' },
          { role: 'copy', label: 'Sao chép' },
          { role: 'paste', label: 'Dán' },
          { role: 'selectAll', label: 'Chọn tất cả' },
        ],
      },
      {
        label: 'Cửa sổ',
        submenu: [
          { role: 'reload', label: 'Tải lại' },
          { role: 'togglefullscreen', label: 'Toàn màn hình' },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else {
    Menu.setApplicationMenu(null);
  }
}

async function createMainWindow() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');

  mainWindow = new BrowserWindow({
    title: 'Lâm An — POS Cho Thuê Áo Dài',
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    autoHideMenuBar: true,
    backgroundColor: '#F4F6F9',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    const distDir = path.resolve(__dirname, '..', 'dist');
    const started = await startDistStaticServer(distDir);
    staticServer = started.server;
    await mainWindow.loadURL(started.url);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.handle('pos:get-storage-info', () => {
    const dataDir = loadActiveDataDir();
    return {
      dataDir,
      dbFilePath: path.join(dataDir, DB_FILENAME),
      platform: process.platform,
    };
  });

  ipcMain.handle('pos:read-store', () => {
    const dataDir = loadActiveDataDir();
    return readLocalDb(dataDir);
  });

  ipcMain.handle('pos:write-store', (_event, payload) => {
    const dataDir = loadActiveDataDir();
    const savedAt = writeLocalDb(dataDir, payload);
    return {
      ok: true,
      savedAt,
      dataDir,
      dbFilePath: path.join(dataDir, DB_FILENAME),
    };
  });

  ipcMain.handle('pos:ensure-daily-backup', () => {
    const dataDir = loadActiveDataDir();
    const ok = ensureDailyBackup(dataDir);
    return { ok };
  });

  ipcMain.handle('pos:choose-data-folder', async () => {
    const currentDir = loadActiveDataDir();
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Chọn thư mục lưu dữ liệu Lâm An POS',
      defaultPath: currentDir,
      properties: ['openDirectory', 'createDirectory'],
    });

    if (result.canceled || !result.filePaths?.[0]) {
      return { cancelled: true };
    }

    const nextDir = path.resolve(result.filePaths[0]);
    const existingTargetDb = readLocalDb(nextDir);
    const currentDb = readLocalDb(currentDir);

    saveActiveDataDir(nextDir);

    if (!existingTargetDb && currentDb) {
      writeLocalDb(nextDir, currentDb);
    }

    return {
      cancelled: false,
      dataDir: nextDir,
      dbFilePath: path.join(nextDir, DB_FILENAME),
      migratedData: existingTargetDb || currentDb || null,
    };
  });

  ipcMain.handle('pos:open-data-folder', async () => {
    const dataDir = loadActiveDataDir();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const err = await shell.openPath(dataDir);
    return { ok: !err, error: err || null };
  });
}

app.whenReady().then(async () => {
  setupAppMenu();
  registerIpcHandlers();
  await createMainWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (staticServer) {
    staticServer.close();
    staticServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
