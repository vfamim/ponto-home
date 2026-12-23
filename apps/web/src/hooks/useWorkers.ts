import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@ponto/shared';
import { saveSchedule } from '@/lib/scheduleApi';
import type { ScheduleDraft } from '@/lib/schedule';

// Erros das regras do banco (migration 017) em texto para a tela.
function toError(error: { code?: string; message: string }): Error {
  if (error.code === '23505' && error.message.includes('profiles_active_pin_key')) {
    return new Error('Este PIN não está disponível. Escolha outro.');
  }
  return new Error(error.message);
}

export function useWorkers() {
  const [workers, setWorkers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchWorkers = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('role', 'worker')
      .order('full_name');

    if (error) {
      console.error('Error fetching workers:', error.message);
    } else {
      setWorkers(data as Profile[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchWorkers();
  }, [fetchWorkers]);

  const createWorker = async (worker: { full_name: string; pin_code: string; phone?: string; schedule?: ScheduleDraft }) => {
    // Tenta primeiro a funcao RPC direta no banco
    const { data, error: rpcError } = await supabase.rpc('create_worker_profile', {
      input_full_name: worker.full_name,
      input_pin_code: worker.pin_code,
      input_phone: worker.phone || null,
    });

    let workerId = data as string | null;

    // A Edge Function só serve para bancos sem a RPC. Um cadastro recusado não deve ser tentado de novo.
    if (rpcError && rpcError.code !== 'PGRST202') throw toError(rpcError);
    if (rpcError) {
      console.warn('RPC create_worker_profile unavailable or failed:', rpcError.message);
      // Tenta fallback para a Edge Function caso a RPC nao esteja criada
      const { data: fnData, error: fnError } = await supabase.functions.invoke('create-worker', {
        body: { full_name: worker.full_name, pin_code: worker.pin_code, phone: worker.phone },
      });

      if (fnError) {
        throw new Error('A função do banco de dados (create_worker_profile) ainda não foi criada no Supabase SQL Editor. Por favor, rode o script SQL no Supabase.');
      }
      workerId = fnData?.worker_id ?? null;
    }

    let scheduleError: string | null = null;
    if (worker.schedule) {
      try {
        if (!workerId) throw new Error('cadastro sem identificação');
        await saveSchedule(workerId, worker.schedule);
      } catch (err: unknown) {
        scheduleError = err instanceof Error ? err.message : 'erro desconhecido';
      }
    }

    await fetchWorkers();
    return { scheduleError };
  };

  const updateWorker = async (id: string, updates: Partial<Profile>) => {
    const { error } = await supabase.from('profiles').update(updates).eq('id', id);
    if (error) throw toError(error);
    await fetchWorkers();
  };

  const toggleWorkerActive = async (id: string, active: boolean) => {
    const { error } = await supabase.from('profiles').update({ active }).eq('id', id);
    if (error) throw toError(error);
    await fetchWorkers();
  };

  return { workers, loading, createWorker, updateWorker, toggleWorkerActive, refetch: fetchWorkers };
}
