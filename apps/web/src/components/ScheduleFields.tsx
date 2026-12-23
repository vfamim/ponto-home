import { WEEKDAYS, WEEK_ORDER, hasWorkDays, repeatFirstDay, type DayDraft, type ScheduleDraft } from '@/lib/schedule';
import { ui } from '@/components/ui';

interface ScheduleFieldsProps {
  value: ScheduleDraft;
  onChange: (value: ScheduleDraft) => void;
}

const input = 'min-h-11 rounded-xl border border-edge bg-white px-2.5 text-ink';

export function ScheduleFields({ value, onChange }: ScheduleFieldsProps) {
  const setDay = (weekday: number, changes: Partial<DayDraft>) =>
    onChange({ ...value, days: value.days.map((day, i) => (i === weekday ? { ...day, ...changes } : day)) });

  return (
    <fieldset className="space-y-4">
      <legend className={ui.label}>Dias e horários combinados</legend>

      <div>
        {WEEK_ORDER.map((weekday) => {
          const day = value.days[weekday];
          const name = WEEKDAYS[weekday];
          return (
            <div key={weekday} className="border-b border-line py-1.5 last:border-0">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
                <input type="checkbox" className="size-6 accent-brand" checked={day.enabled}
                  onChange={(e) => setDay(weekday, { enabled: e.target.checked })} />
                {name}
              </label>
              {day.enabled && (
                <div className="flex flex-wrap gap-x-6 gap-y-2 pb-2">
                  <span className="flex items-center gap-2">
                    <input type="time" aria-label={`${name}: entrada`} className={input}
                      value={day.startsAt} onChange={(e) => setDay(weekday, { startsAt: e.target.value })} />
                    às
                    <input type="time" aria-label={`${name}: saída`} className={input}
                      value={day.endsAt} onChange={(e) => setDay(weekday, { endsAt: e.target.value })} />
                  </span>
                  <span className="flex items-center gap-2">
                    Almoço
                    <input type="number" min={0} aria-label={`${name}: minutos de almoço`} className={`${input} w-20`}
                      value={day.breakMinutes} onChange={(e) => setDay(weekday, { breakMinutes: e.target.value })} />
                    min
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {hasWorkDays(value) && (
        <button type="button" onClick={() => onChange(repeatFirstDay(value))}
          className={ui.secondary}>
          Repetir o primeiro horário em todos os dias marcados
        </button>
      )}

      <div className="flex flex-wrap gap-4">
        <label className="block">
          <span className={ui.label}>Vale a partir de</span>
          <input type="date" className={input} value={value.startsOn}
            onChange={(e) => onChange({ ...value, startsOn: e.target.value })} />
        </label>
        <label className="block">
          <span className={ui.label}>Avisar atraso depois de (minutos)</span>
          <input type="number" min={0} max={240} className={`${input} w-24`} value={value.toleranceMinutes}
            onChange={(e) => onChange({ ...value, toleranceMinutes: e.target.value })} />
        </label>
      </div>
    </fieldset>
  );
}
