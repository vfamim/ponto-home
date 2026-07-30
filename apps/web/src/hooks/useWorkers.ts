import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@ponto/shared';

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

  const createWorker = async (worker: { full_name: string; pin_code: string; phone?: string }) => {
    // Tenta primeiro a funcao RPC direta no banco
    const { error: rpcError } = await supabase.rpc('create_worker_profile', {
      input_full_name: worker.full_name,
      input_pin_code: worker.pin_code,
      input_phone: worker.phone || null,
    });

    if (rpcError) {
      console.warn('RPC create_worker_profile unavailable or failed:', rpcError.message);
      // Tenta fallback para a Edge Function caso a RPC nao esteja criada
      const { error: fnError } = await supabase.functions.invoke('create-worker', {
        body: worker,
      });

      if (fnError) {
        if (rpcError.message.includes('Could not find the function') || rpcError.code === 'PGRST202') {
          throw new Error('A função do banco de dados (create_worker_profile) ainda não foi criada no Supabase SQL Editor. Por favor, rode o script SQL no Supabase.');
        }
        throw new Error(rpcError.message || fnError.message);
      }
    }

    await fetchWorkers();
  };

  const updateWorker = async (id: string, updates: Partial<Profile>) => {
    const { error } = await supabase.from('profiles').update(updates).eq('id', id);
    if (error) throw error;
    await fetchWorkers();
  };

  const toggleWorkerActive = async (id: string, active: boolean) => {
    const { error } = await supabase.from('profiles').update({ active }).eq('id', id);
    if (error) throw error;
    await fetchWorkers();
  };

  return { workers, loading, createWorker, updateWorker, toggleWorkerActive, refetch: fetchWorkers };
}
