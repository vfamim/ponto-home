import { useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile, WorkerStatus } from '@ponto/shared';

const PATHS = {
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  right: 'M9 5l7 7-7 7',
  left: 'M15 5l-7 7 7 7',
  down: 'M6 9l6 6 6-6',
  enter: 'M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M4 12h11M11 8l4 4-4 4',
  exit: 'M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M10 12h11M17 8l4 4-4 4',
  fork: 'M7 3v7a2.5 2.5 0 0 1-2.5 0V3M9.5 3v5a3 3 0 0 1-5 0M7 11v10M17 3c-2 1-3 3.5-3 6.5S15 14 17 14v7M17 3v11',
  back: 'M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3',
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z',
  people:
    'M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5a6.5 6.5 0 0 1 3.5 5.5',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M17 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  erase: 'M20 5H9l-6 7 6 7h11a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1zM12 9.5l5 5M17 9.5l-5 5',
  plus: 'M12 5v14M5 12h14',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v6h14v-6',
  pin: 'M12 21s7-6 7-11.5a7 7 0 0 0-14 0C5 15 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  check: 'M5 13l4 4L19 7',
  calendar: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.5v2',
  note: 'M5 5h14v11H10l-5 4z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5',
  alert: 'M12 8v5M12 16.5h.01M10.3 4.2L2.8 17.3A2 2 0 0 0 4.5 20h15a2 2 0 0 0 1.7-2.7L13.7 4.2a2 2 0 0 0-3.4 0z',
  dash: 'M7 12h10',
} as const;

export type IconName = keyof typeof PATHS;

/** O tamanho em rem acompanha o tamanho de letra escolhido no aparelho. */
export function Icon({ name, className = 'size-6', strokeWidth = 2 }: { name: IconName; className?: string; strokeWidth?: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}

const button = 'inline-flex items-center justify-center gap-2 rounded-2xl px-5 font-semibold text-center active:opacity-80 disabled:opacity-50';
export const ui = {
  primary: `${button} min-h-12 bg-brand text-white hover:bg-brand-dark`,
  secondary: `${button} min-h-12 bg-ink/8 text-ink hover:bg-ink/12`,
  danger: `${button} min-h-12 bg-white text-danger hover:bg-danger/8`,
  link: 'inline-flex min-h-11 items-center gap-1 font-semibold text-brand hover:text-brand-dark active:opacity-70 disabled:opacity-50',
  card: 'rounded-[1.25rem] bg-white',
  field: 'block w-full min-h-12 rounded-xl border border-edge bg-white px-4 text-ink',
  label: 'mb-1.5 block font-semibold',
  title: 'text-[2.125rem] leading-tight font-bold tracking-tight',
  heading: 'text-xl font-semibold',
  row: 'flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-ink/4 active:bg-ink/8',
};

export function Spinner() {
  return (
    <div role="status" aria-label="Carregando" className="flex justify-center py-12">
      <div className="size-9 animate-spin rounded-full border-4 border-line border-t-brand motion-reduce:animate-none" />
    </div>
  );
}

export function Avatar({ worker, large = false }: { worker: Profile; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  const size = large ? 'size-18 text-3xl' : 'size-11 text-lg';
  if (worker.profile_photo_path && !failed) {
    const { data } = supabase.storage.from('worker-photos').getPublicUrl(worker.profile_photo_path);
    return <img src={data.publicUrl} alt="" onError={() => setFailed(true)} className={`${size} shrink-0 rounded-full object-cover`} />;
  }
  return (
    <span aria-hidden="true"
      className={`${size} flex shrink-0 items-center justify-center rounded-full font-semibold ${worker.active ? 'bg-tint text-brand' : 'bg-line text-sub'}`}>
      {worker.full_name.charAt(0)}
    </span>
  );
}

export const STATUS: Record<WorkerStatus['status'], { label: string; icon: IconName; style: string }> = {
  clocked_in: { label: 'Presente', icon: 'check', style: 'bg-tint text-brand' },
  on_lunch: { label: 'No almoço', icon: 'fork', style: 'bg-[#ffefc2] text-[#6b4a00]' },
  clocked_out: { label: 'Saiu', icon: 'exit', style: 'bg-line text-ink' },
  absent: { label: 'Ausente', icon: 'dash', style: 'bg-[#fbe3e1] text-[#8c1d18]' },
  day_off: { label: 'Folga', icon: 'sun', style: 'bg-[#ddebfa] text-[#1457a8]' },
};

export function StatusPill({ status }: { status: WorkerStatus['status'] }) {
  const { label, icon, style } = STATUS[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full py-1 pr-3 pl-2 text-[0.9375rem] font-semibold ${style}`}>
      <Icon name={icon} className="size-4.5" strokeWidth={2.4} />
      {label}
    </span>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className={ui.heading}>{title}</h2>
      {children}
    </section>
  );
}
