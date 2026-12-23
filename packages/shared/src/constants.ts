import type { LogType } from './types';

export const QR_CODE_VALUE = 'PONTO_KITCHEN_2026';

export const LOG_TYPE_LABELS: Record<LogType, string> = {
  clock_in: 'Entrada',
  clock_out: 'Saída',
  lunch_start: 'Saí para o almoço',
  lunch_end: 'Voltei do almoço',
} as const;

export const LOG_TYPE_COLORS: Record<LogType, string> = {
  clock_in: '#14743F',
  clock_out: '#B3261E',
  lunch_start: '#FFC93C',
  lunch_end: '#1457A8',
} as const;

export const LOG_TYPE_TEXT_COLORS: Record<LogType, string> = {
  clock_in: '#FFFFFF',
  clock_out: '#FFFFFF',
  lunch_start: '#16211B',
  lunch_end: '#FFFFFF',
} as const;

export const PIN_MAX_ATTEMPTS = 5;

export const PIN_LOCKOUT_MINUTES = 15;

export const LUNCH_BREAK_DEFAULT_MINUTES = 60;
