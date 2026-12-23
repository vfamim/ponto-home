import { describe, it, expect } from 'vitest';
import type { TimeLog } from '@ponto/shared';
import { buildTimeLogsCsv } from '@/lib/csv';

function timeLog(overrides: Partial<TimeLog> = {}): TimeLog {
  return {
    id: '1',
    worker_id: 'w1',
    boss_id: 'b1',
    log_type: 'clock_in',
    log_source: 'app',
    logged_at: '2026-05-05T08:00:00Z',
    qr_code_value: 'QR',
    location_latitude: null,
    location_longitude: null,
    location_accuracy_meters: null,
    location_captured_at: null,
    photo_path: null,
    photo_skipped_reason: null,
    notes: null,
    synced: true,
    created_at: '2026-05-05T08:00:00Z',
    ...overrides,
  };
}

const NAMES = { w1: 'Ana "Nina" Reis' };
const HEADER = 'worker_name,worker_id,log_type,log_source,logged_at,qr_code_value,notes,photo_path';

describe('buildTimeLogsCsv', () => {
  it('produces only the header when there are no logs', () => {
    expect(buildTimeLogsCsv([], NAMES)).toBe(HEADER);
  });

  it('produces one row per log, in order, with the worker name when known', () => {
    const csv = buildTimeLogsCsv([
      timeLog({ photo_path: 'w1/clock_in_1.jpg' }),
      timeLog({ worker_id: 'w2', log_type: 'clock_out', log_source: 'manual' }),
    ], NAMES);
    expect(csv.split('\n')).toEqual([
      HEADER,
      '"Ana ""Nina"" Reis",w1,clock_in,app,2026-05-05T08:00:00Z,QR,,w1/clock_in_1.jpg',
      ',w2,clock_out,manual,2026-05-05T08:00:00Z,QR,,',
    ]);
  });

  it('quotes notes so commas and quotes do not break columns', () => {
    const row = buildTimeLogsCsv([timeLog({ notes: 'Trânsito, "Av. Norte"' })], {}).split('\n')[1];
    expect(row).toBe(',w1,clock_in,app,2026-05-05T08:00:00Z,QR,"Trânsito, ""Av. Norte""",');
  });
});
