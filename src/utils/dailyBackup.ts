export const DAILY_BACKUP_DIR_NAME = 'backups';
export const DAILY_BACKUP_RETENTION_COUNT = 30;
export const DAILY_BACKUP_FILE_REGEX = /^pos-database-(\d{4}-\d{2}-\d{2})\.json$/;

const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';
const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Returns today's date in Vietnam timezone (UTC+7 / Asia/Ho_Chi_Minh) as YYYY-MM-DD.
 */
export function getVietnamDateIso(date: Date = new Date()): string {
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
    // Fallback to fixed UTC+7 offset if Intl timezone data is unavailable
  }

  return new Date(date.getTime() + VIETNAM_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

export function getDailyBackupFilename(dateIso: string): string {
  return `pos-database-${dateIso}.json`;
}

export function parseBackupDateFromFilename(filename: string): string | null {
  const match = DAILY_BACKUP_FILE_REGEX.exec(filename);
  return match ? match[1] : null;
}

/**
 * Given a list of filenames inside `backups/`, returns the filenames that exceed
 * the `maxKeep` newest daily backups (sorted by YYYY-MM-DD descending).
 */
export function selectBackupsToPrune(
  filenames: string[],
  maxKeep: number = DAILY_BACKUP_RETENTION_COUNT
): string[] {
  const matched = filenames
    .map((name) => {
      const dateIso = parseBackupDateFromFilename(name);
      return dateIso ? { name, dateIso } : null;
    })
    .filter((entry): entry is { name: string; dateIso: string } => entry !== null);

  matched.sort((a, b) => b.dateIso.localeCompare(a.dateIso));
  if (matched.length <= maxKeep) {
    return [];
  }
  return matched.slice(maxKeep).map((entry) => entry.name);
}
