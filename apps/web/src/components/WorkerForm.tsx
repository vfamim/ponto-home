import { useEffect, useState } from 'react';
import { StatusBanner } from '@/components/StatusBanner';
import { ui } from '@/components/ui';
import { ScheduleFields } from '@/components/ScheduleFields';
import { emptySchedule, hasWorkDays, validateSchedule, type ScheduleDraft } from '@/lib/schedule';
import { fetchLunchMinutes } from '@/lib/scheduleApi';

interface WorkerFormProps {
  onSubmit: (data: { full_name: string; pin_code: string; phone: string; schedule?: ScheduleDraft }) => Promise<void>;
  onCancel: () => void;
}

export function WorkerForm({ onSubmit, onCancel }: WorkerFormProps) {
  const [fullName, setFullName] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [phone, setPhone] = useState('');
  const [schedule, setSchedule] = useState(() => emptySchedule());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Só muda dias ainda não marcados, para não apagar o que a pessoa já digitou.
    fetchLunchMinutes().then((minutes) =>
      setSchedule((current) => ({
        ...current,
        days: current.days.map((day) => (day.enabled ? day : { ...day, breakMinutes: String(minutes) })),
      }))
    ).catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const withSchedule = hasWorkDays(schedule);
    const problem = withSchedule ? validateSchedule(schedule) : null;
    if (problem) {
      setError(problem);
      return;
    }
    setLoading(true);
    setError(null);

    try {
      await onSubmit({ full_name: fullName, pin_code: pinCode, phone, ...(withSchedule && { schedule }) });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Não foi possível criar. Tente de novo.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className={`${ui.card} max-w-2xl space-y-5 p-5`}>
      {error && (
        <StatusBanner type="error" message={error} />
      )}

      <div>
        <label htmlFor="worker-name" className={ui.label}>Nome completo</label>
        <input
          id="worker-name"
          type="text"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          required
          className={ui.field}
        />
      </div>

      <div>
        <label htmlFor="worker-pin" className={ui.label}>PIN (4 dígitos)</label>
        <input
          id="worker-pin"
          type="text"
          inputMode="numeric"
          maxLength={4}
          value={pinCode}
          onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ''))}
          required
          className={`${ui.field} text-center text-xl tracking-[0.4em]`}
        />
      </div>

      <div>
        <label htmlFor="worker-phone" className={ui.label}>Telefone</label>
        <input
          id="worker-phone"
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className={ui.field}
        />
      </div>

      <div>
        <label htmlFor="worker-photo" className={ui.label}>Foto de perfil</label>
        <input
          id="worker-photo"
          type="file"
          accept="image/*"
          className="w-full text-sub file:mr-4 file:min-h-11 file:cursor-pointer file:rounded-xl file:border-0 file:bg-ink/8 file:px-4 file:font-semibold file:text-ink"
        />
      </div>

      <ScheduleFields value={schedule} onChange={setSchedule} />
      <p className="text-[0.9375rem] text-sub">Se preferir, deixe os dias desmarcados e cadastre a jornada depois. Sem ela, não há saldo de horas nem aviso de falta.</p>

      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={loading}
          className={`${ui.primary} flex-1`}
        >
          {loading ? 'Criando...' : 'Criar funcionário'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className={ui.secondary}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

