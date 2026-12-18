import fs from 'node:fs';
import path from 'node:path';

export interface HandoffFileEntry {
  relPath: string;
  absPath: string;
  size: number;
  isText: boolean;
}

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'release',
  '.git',
  '.aistudio',
  'data',
  '.vite',
  '.cache',
]);

const EXCLUDED_FILES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  'bun.lock',
  'package-lock.json',
  'yarn.lock',
  '.DS_Store',
  'Thumbs.db',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.cjs',
  '.mjs',
  '.css',
  '.html',
  '.json',
  '.md',
  '.yml',
  '.yaml',
  '.example',
  '.txt',
]);

const KEEP_AISTUDIO_ASSETS = new Set(['Artboard_1_4cb60f1b.png']);

function isTextFile(relPath: string): boolean {
  const base = path.basename(relPath);
  if (base === '.gitignore' || base === '.env.example') return true;
  const ext = path.extname(relPath).toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

function shouldExcludeFile(relPath: string): boolean {
  const base = path.basename(relPath);
  if (EXCLUDED_FILES.has(base)) return true;
  if (relPath.startsWith('public/assets/aistudio/')) {
    return !KEEP_AISTUDIO_ASSETS.has(base);
  }
  return false;
}

export function collectHandoffFiles(rootDir: string): HandoffFileEntry[] {
  const entries: HandoffFileEntry[] = [];

  function walk(currentDir: string) {
    const dirents = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const dirent of dirents) {
      const absPath = path.join(currentDir, dirent.name);
      const relPath = path.relative(rootDir, absPath).split(path.sep).join('/');

      if (dirent.isDirectory()) {
        if (EXCLUDED_DIRS.has(dirent.name)) continue;
        walk(absPath);
        continue;
      }

      if (!dirent.isFile()) continue;
      if (shouldExcludeFile(relPath)) continue;

      const stat = fs.statSync(absPath);
      entries.push({
        relPath,
        absPath,
        size: stat.size,
        isText: isTextFile(relPath),
      });
    }
  }

  walk(rootDir);
  entries.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return entries;
}

function getFenceLang(relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  switch (ext) {
    case '.ts':
    case '.tsx':
      return ext.slice(1);
    case '.js':
    case '.jsx':
    case '.cjs':
    case '.mjs':
      return 'javascript';
    case '.css':
      return 'css';
    case '.html':
      return 'html';
    case '.json':
      return 'json';
    case '.md':
      return 'markdown';
    case '.yml':
    case '.yaml':
      return 'yaml';
    default:
      return '';
  }
}

function formatBytesLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function buildSingleContextMarkdown(rootDir: string): string {
  const files = collectHandoffFiles(rootDir);
  const specPath = path.join(rootDir, 'AI_HANDOFF_SPEC.md');
  const specContent = fs.existsSync(specPath)
    ? fs.readFileSync(specPath, 'utf-8').trim()
    : '# Đặc tả kiến trúc chưa được khởi tạo.';

  const textFiles = files.filter(
    (f) => f.isText && f.relPath !== 'AI_HANDOFF_SPEC.md'
  );
  const binaryFiles = files.filter((f) => !f.isText);

  const lines: string[] = [];
  lines.push(specContent);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## 6. Danh Sách Tệp Mã Nguồn & Tài Nguyên Trong Dự Án');
  lines.push('');
  lines.push(
    `Tổng cộng **${textFiles.length} tệp mã nguồn văn bản** được nhúng đầy đủ bên dưới và **${binaryFiles.length} tệp hình ảnh / biểu tượng tĩnh** đi kèm trong gói ZIP.`
  );
  lines.push('');
  lines.push('### 6.1. Tệp mã nguồn văn bản');
  for (const f of textFiles) {
    lines.push(`- \`${f.relPath}\` (${formatBytesLabel(f.size)})`);
  }
  if (binaryFiles.length > 0) {
    lines.push('');
    lines.push('### 6.2. Tài nguyên hình ảnh & biểu tượng tĩnh (không nhúng nhị phân)');
    for (const f of binaryFiles) {
      lines.push(`- \`${f.relPath}\` (${formatBytesLabel(f.size)})`);
    }
  }

  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## 7. Toàn Bộ Mã Nguồn Chi Tiết');
  lines.push('');

  for (const f of textFiles) {
    const content = fs.readFileSync(f.absPath, 'utf-8');
    const fence = content.includes('```') ? '````' : '```';
    const lang = getFenceLang(f.relPath);
    lines.push(`### \`${f.relPath}\``);
    lines.push('');
    lines.push(`${fence}${lang}`);
    lines.push(content.replace(/\r\n/g, '\n').trimEnd());
    lines.push(fence);
    lines.push('');
  }

  return lines.join('\n');
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

export function buildZipArchive(
  rootDir: string,
  archivePrefix = 'emlua-aodai-pos'
): Buffer {
  const files = collectHandoffFiles(rootDir);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  const now = new Date();
  const { dosTime, dosDate } = toDosDateTime(now);

  for (const file of files) {
    const data = fs.readFileSync(file.absPath);
    const crc = computeCrc32(data);
    const entryName = archivePrefix ? `${archivePrefix}/${file.relPath}` : file.relPath;
    const nameBuf = Buffer.from(entryName, 'utf-8');

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed to extract (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(0, 8); // compression method: 0 (STORE)
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length >>> 0, 18); // compressed size
    localHeader.writeUInt32LE(data.length >>> 0, 22); // uncompressed size
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, data);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(0, 10); // STORE
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length >>> 0, 20);
    centralHeader.writeUInt32LE(data.length >>> 0, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // file comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset >>> 0, 42); // relative offset of local header
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // start disk
  eocd.writeUInt16LE(files.length, 8); // entries on this disk
  eocd.writeUInt16LE(files.length, 10); // total entries
  eocd.writeUInt32LE(centralDirectory.length >>> 0, 12); // size of central directory
  eocd.writeUInt32LE(offset >>> 0, 16); // offset of central directory
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}
