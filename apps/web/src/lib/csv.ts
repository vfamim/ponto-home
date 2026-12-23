import type { TimeLog } from '@ponto/shared';

const HEADERS = ['worker_id', 'log_type', 'log_source', 'logged_at', 'qr_code_value', 'notes', 'photo_path'];

export function buildTimeLogsCsv(logs: TimeLog[]): string {
  const rows = logs.map((log) =>
    [
      log.worker_id,
      log.log_type,
      log.log_source,
      log.logged_at,
      log.qr_code_value,
      log.notes ? `"${log.notes.replace(/"/g, '""')}"` : '',
      log.photo_path ?? '',
    ].join(',')
  );
  return [HEADERS.join(','), ...rows].join('\n');
}
