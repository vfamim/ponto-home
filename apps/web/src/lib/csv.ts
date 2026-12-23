import type { TimeLog } from '@ponto/shared';

const HEADERS = ['worker_name', 'worker_id', 'log_type', 'log_source', 'logged_at', 'qr_code_value', 'notes', 'photo_path'];

const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;

/** `names`: nome de cada pessoa pelo id. */
export function buildTimeLogsCsv(logs: TimeLog[], names: Record<string, string>): string {
  const rows = logs.map((log) =>
    [
      names[log.worker_id] ? quote(names[log.worker_id]) : '',
      log.worker_id,
      log.log_type,
      log.log_source,
      log.logged_at,
      log.qr_code_value,
      log.notes ? quote(log.notes) : '',
      log.photo_path ?? '',
    ].join(',')
  );
  return [HEADERS.join(','), ...rows].join('\n');
}
