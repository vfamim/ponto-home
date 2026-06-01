import { useState } from 'react';
import { useWorkers } from '@/hooks/useWorkers';
import { WorkerForm } from '@/components/WorkerForm';
import { WorkerTable } from '@/components/WorkerTable';

export default function WorkersPage() {
  const { workers, loading, createWorker, toggleWorkerActive } = useWorkers();
  const [showForm, setShowForm] = useState(false);

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-400" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white">Colaboradores</h1>
          <p className="text-slate-400 text-sm mt-1">Gerencie os perfis, senhas e PINs rápidos dos colaboradores.</p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-emerald-400 hover:bg-emerald-555 text-slate-950 px-5 py-2.5 rounded-xl transition-colors font-bold text-sm shadow-md shadow-emerald-400/10 cursor-pointer"
        >
          {showForm ? 'Cancelar' : 'Novo Colaborador'}
        </button>
      </div>

      {showForm && (
        <WorkerForm
          onSubmit={createWorker}
          onCancel={() => setShowForm(false)}
        />
      )}

      <div className="bg-slate-900/40 border border-slate-800/80 rounded-2xl overflow-hidden shadow-sm">
        <WorkerTable workers={workers} onToggleActive={toggleWorkerActive} />
      </div>
    </div>
  );
}

