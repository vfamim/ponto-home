import { WEEKDAYS, WEEK_ORDER, hasWorkDays, repeatFirstDay, type DayDraft, type ScheduleDraft } from '@/lib/schedule';

interface ScheduleFieldsProps {
  value: ScheduleDraft;
  onChange: (value: ScheduleDraft) => void;
}

const input =
  'bg-slate-950 border border-slate-800/80 rounded-lg px-2 py-1.5 text-white text-sm focus:ring-2 focus:ring-emerald-500/30 focus:outline-none';
const label = 'block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5';

export function ScheduleFields({ value, onChange }: ScheduleFieldsProps) {
  const setDay = (weekday: number, changes: Partial<DayDraft>) =>
    onChange({ ...value, days: value.days.map((day, i) => (i === weekday ? { ...day, ...changes } : day)) });

  return (
    <fieldset className="space-y-4">
      <legend className={label}>Dias e horários combinados</legend>

      <div className="space-y-2">
        {WEEK_ORDER.map((weekday) => {
          const day = value.days[weekday];
          const name = WEEKDAYS[weekday];
          return (
            <div key={weekday} className="flex flex-wrap items-center gap-2 min-h-9 text-sm text-slate-300">
              <label className="flex items-center gap-2 w-28 font-semibold cursor-pointer">
                <input type="checkbox" checked={day.enabled} onChange={(e) => setDay(weekday, { enabled: e.target.checked })} />
                {name}
              </label>
              {day.enabled && (
                <>
                  <input type="time" aria-label={`${name}: entrada`} className={input}
                    value={day.startsAt} onChange={(e) => setDay(weekday, { startsAt: e.target.value })} />
                  <span>às</span>
                  <input type="time" aria-label={`${name}: saída`} className={input}
                    value={day.endsAt} onChange={(e) => setDay(weekday, { endsAt: e.target.value })} />
                  <input type="number" min={0} aria-label={`${name}: minutos de almoço`} className={`${input} w-20`}
                    value={day.breakMinutes} onChange={(e) => setDay(weekday, { breakMinutes: e.target.value })} />
                  <span>min de almoço</span>
                </>
              )}
            </div>
          );
        })}
      </div>

      {hasWorkDays(value) && (
        <button type="button" onClick={() => onChange(repeatFirstDay(value))}
          className="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800/40 cursor-pointer">
          Repetir o primeiro horário em todos os dias marcados
        </button>
      )}

      <div className="flex flex-wrap gap-4">
        <label className="text-sm">
          <span className={label}>Vale a partir de</span>
          <input type="date" className={input} value={value.startsOn}
            onChange={(e) => onChange({ ...value, startsOn: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className={label}>Avisar atraso depois de (minutos)</span>
          <input type="number" min={0} max={240} className={`${input} w-24`} value={value.toleranceMinutes}
            onChange={(e) => onChange({ ...value, toleranceMinutes: e.target.value })} />
        </label>
      </div>
    </fieldset>
  );
}
