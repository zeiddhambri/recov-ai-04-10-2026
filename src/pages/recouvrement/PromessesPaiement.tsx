import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Calendar, Sparkles, AlertTriangle, CheckCircle2, XCircle,
  Plus, BellRing, Calculator, Loader2, X, ArrowUpRight, Layers
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { Link } from 'react-router-dom';

type PromiseStatus = 'all' | 'pending' | 'due_today' | 'kept' | 'broken' | 'installment_plan';

const statusMeta: Record<string, { label: string; badge: string }> = {
  pending: { label: 'En attente d’échéance', badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  due_today: { label: 'Échéance aujourd’hui', badge: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30' },
  kept: { label: 'Tenue', badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  broken: { label: 'Rupture (Broken PTP)', badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30' },
  installment_plan: { label: 'Échéancier actif', badge: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30' },
};

const roundMillimes = (n: number) => Math.round(n * 1000) / 1000;

export default function PromessesPaiement() {
  const [promises, setPromises] = useState<any[]>([]);
  const [dossiers, setDossiers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<PromiseStatus>('all');
  const [actingId, setActingId] = useState<string | null>(null);

  // Simulator / Creator Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedDossierId, setSelectedDossierId] = useState('');
  const [isPlanMode, setIsPlanMode] = useState(true);
  const [downPayment, setDownPayment] = useState('0');
  const [installmentCount, setInstallmentCount] = useState(4);
  const [frequencyDays, setFrequencyDays] = useState(30);
  const [firstDueDate, setFirstDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [singleAmount, setSingleAmount] = useState('');
  const [aiRationale, setAiRationale] = useState('');
  const [simulatingAi, setSimulatingAi] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, dRes] = await Promise.all([
        api.recouvrement.getPromises(),
        api.dossiers.getAll(),
      ]);
      setPromises(pRes.data || []);
      const dList = (dRes.data || []).filter((d: any) => d.status !== 'paye');
      setDossiers(dList);
      setSelectedDossierId((prev) => {
        if (prev && dList.some((d: any) => String(d.id) === prev)) return prev;
        if (dList.length > 0) {
          const first = dList[0];
          const rem = roundMillimes(Math.max(0, (Number(first.amount) || 0) - (Number(first.recovered_amount) || 0)));
          setSingleAmount(String(rem));
          return String(first.id);
        }
        return '';
      });
    } catch (e: any) {
      toast({ title: 'Erreur chargement promesses', description: e?.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const alerts48h = useMemo(
    () => promises.filter((p) => p.alert48h && (p.status === 'pending' || p.status === 'due_today')),
    [promises]
  );

  const filtered = useMemo(
    () => (statusFilter === 'all' ? promises : promises.filter((p) => p.status === statusFilter)),
    [promises, statusFilter]
  );

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: promises.length, pending: 0, due_today: 0, kept: 0, broken: 0, installment_plan: 0 };
    for (const p of promises) map[p.status] = (map[p.status] || 0) + 1;
    return map;
  }, [promises]);

  const selectedDossier = dossiers.find((d) => String(d.id) === selectedDossierId);
  const selectedRemaining = selectedDossier
    ? roundMillimes(Math.max(0, (Number(selectedDossier.amount) || 0) - (Number(selectedDossier.recovered_amount) || 0)))
    : 0;

  // Client-side preview of exact millime-safe installment schedule
  const previewSchedule = useMemo(() => {
    if (!isPlanMode || selectedRemaining <= 0) return [];
    const dp = roundMillimes(Math.min(selectedRemaining, Math.max(0, Number(downPayment) || 0)));
    const rest = roundMillimes(selectedRemaining - dp);
    const n = Math.max(1, Math.min(24, installmentCount));
    const list: Array<{ label: string; dueDate: string; amount: number }> = [];
    if (dp > 0) {
      list.push({ label: 'Acompte immédiat', dueDate: new Date().toISOString().slice(0, 10), amount: dp });
    }
    if (rest > 0) {
      const base = roundMillimes(Math.floor((rest / n) * 1000) / 1000);
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const part = i === n - 1 ? roundMillimes(rest - acc) : base;
        acc = roundMillimes(acc + part);
        const dt = new Date(`${firstDueDate}T00:00:00Z`);
        if (!Number.isNaN(dt.getTime())) dt.setUTCDate(dt.getUTCDate() + i * frequencyDays);
        list.push({
          label: i === n - 1 ? `Solde final (${i + 1}/${n})` : `Échéance ${i + 1}/${n}`,
          dueDate: Number.isNaN(dt.getTime()) ? firstDueDate : dt.toISOString().slice(0, 10),
          amount: part,
        });
      }
    }
    return list;
  }, [isPlanMode, selectedRemaining, downPayment, installmentCount, frequencyDays, firstDueDate]);

  const previewSum = roundMillimes(previewSchedule.reduce((s, r) => s + r.amount, 0));

  const handleSuggestPlan = async () => {
    if (!selectedDossierId) return;
    setSimulatingAi(true);
    try {
      const plan = await api.recouvrement.suggestPtpPlan({
        dossierId: selectedDossierId,
        installmentCount,
        downPaymentPct: 15,
        frequencyDays,
      });
      setIsPlanMode(true);
      setDownPayment(String(plan.downPayment || 0));
      setInstallmentCount(plan.installmentCount || 3);
      setFirstDueDate(plan.firstDueDate || firstDueDate);
      setAiRationale(plan.rationale || '');
    } catch (e: any) {
      toast({ title: 'Erreur simulation IA', description: e?.message, variant: 'destructive' });
    } finally {
      setSimulatingAi(false);
    }
  };

  const handleCreatePromise = async () => {
    if (!selectedDossierId) return;
    const totalPromised = isPlanMode ? selectedRemaining : roundMillimes(Number(singleAmount) || 0);
    if (totalPromised <= 0) {
      toast({ title: 'Montant invalide', description: 'Veuillez saisir un montant valide.', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      await api.recouvrement.createPromise({
        dossierId: selectedDossierId,
        promisedAmount: totalPromised,
        promisedDate: firstDueDate,
        isInstallmentPlan: isPlanMode,
        downPayment: isPlanMode ? Number(downPayment) || 0 : 0,
        installmentCount: isPlanMode ? installmentCount : 1,
        frequencyDays,
        notes: aiRationale || undefined,
      });
      toast({
        title: isPlanMode ? 'Échéancier actif créé' : 'Promesse enregistrée',
        description: `Montant engagé : ${totalPromised.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND.`,
      });
      setModalOpen(false);
      await loadData();
    } catch (e: any) {
      toast({ title: 'Erreur création', description: e?.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: 'kept' | 'broken') => {
    setActingId(id);
    try {
      await api.recouvrement.updatePromiseStatus(id, nextStatus);
      toast({
        title: nextStatus === 'broken' ? 'Rupture déclarée — Escalade immédiate' : 'Promesse marquée Tenue',
        description:
          nextStatus === 'broken'
            ? 'Le dossier a été basculé automatiquement en priorité haute dans Tâches du jour.'
            : 'Accord honoré et synchronisé.',
      });
      await loadData();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setActingId(null);
    }
  };

  const handlePreventiveReminder = async (id: string) => {
    setActingId(id);
    try {
      await api.recouvrement.sendPreventiveReminder(id);
      toast({ title: 'Rappel préventif doux envoyé', description: 'Le SMS de courtoisie 48h a été transmis.' });
      await loadData();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setActingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Calendar className="text-blue-500 shrink-0" size={24} />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Promesses de paiement (PTP) & Échéanciers
            </h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Prévention des ruptures 48h avant échéance, simulateur d’échéancier au millime exact et escalade automatique.
          </p>
        </div>

        <button
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus size={15} /> Créer un échéancier / PTP
        </button>
      </div>

      {/* Predictive 48h Alerts Banner */}
      {alerts48h.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-200">
            <BellRing size={16} className="text-amber-500" />
            Alertes prédictives IA — {alerts48h.length} promesse(s) à risque de rupture sous 48h
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {alerts48h.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-3 rounded-lg bg-white dark:bg-slate-900 border border-amber-500/30 p-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {a.debtorName} · <span className="font-mono">{Number(a.promisedAmount).toLocaleString('fr-TN')} TND</span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Échéance {a.promisedDate} · Risque IA : {a.riskScore}%
                  </p>
                </div>
                <button
                  disabled={actingId === a.id || a.preventiveReminderSent}
                  onClick={() => handlePreventiveReminder(a.id)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer',
                    a.preventiveReminderSent
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                      : 'bg-amber-600 text-white hover:bg-amber-500'
                  )}
                >
                  {a.preventiveReminderSent ? 'Rappel envoyé ✓' : 'Rappel préventif doux'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {([
          { id: 'all', label: `Tout (${counts.all})` },
          { id: 'pending', label: `En attente d'échéance (${counts.pending})` },
          { id: 'due_today', label: `Échéance aujourd'hui (${counts.due_today})` },
          { id: 'installment_plan', label: `Échéancier actif (${counts.installment_plan})` },
          { id: 'kept', label: `Tenue (${counts.kept})` },
          { id: 'broken', label: `Rupture (${counts.broken})` },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setStatusFilter(tab.id)}
            className={cn(
              'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              statusFilter === tab.id
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Promises Table / List */}
      {loading ? (
        <div className="h-40 rounded-xl bg-slate-200/50 dark:bg-slate-900 animate-pulse" />
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          Aucune promesse dans ce statut.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => {
            const st = statusMeta[p.status] || statusMeta.pending;
            return (
              <div key={p.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">{p.id} · {p.clientCode}</span>
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{p.debtorName}</h3>
                      <span className={cn('px-2 py-0.5 rounded-md text-[11px] font-semibold border', st.badge)}>
                        {st.label}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30">
                        <Sparkles size={11} /> Risque rupture IA : {p.riskScore}%
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <span>
                        Engagé : <strong className="font-mono tabular-nums text-slate-900 dark:text-white">{Number(p.promisedAmount).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND</strong>
                      </span>
                      <span>
                        Échéance : <strong className="font-mono text-slate-900 dark:text-white">{p.promisedDate}</strong>
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">Origine : {p.channelOrigin}</span>
                    </div>

                    {p.aiReason && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">{p.aiReason}</p>
                    )}

                    {p.status === 'broken' && p.escalatedToTasks && (
                      <Link
                        to="/recouvrement/taches"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-rose-500 hover:underline"
                      >
                        Escaladée en priorité haute dans Tâches du jour <ArrowUpRight size={13} />
                      </Link>
                    )}
                  </div>

                  {/* Actions */}
                  {(p.status === 'pending' || p.status === 'due_today' || p.status === 'installment_plan') && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        disabled={actingId === p.id}
                        onClick={() => handleStatusChange(p.id, 'kept')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                      >
                        <CheckCircle2 size={13} /> Marquer Tenue
                      </button>
                      <button
                        disabled={actingId === p.id}
                        onClick={() => handleStatusChange(p.id, 'broken')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <XCircle size={13} /> Déclarer Rupture
                      </button>
                    </div>
                  )}
                </div>

                {/* Installment Plan Schedule */}
                {Array.isArray(p.installments) && p.installments.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
                      <Layers size={12} /> Détail de l’échéancier ({p.installments.length} échéances)
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {p.installments.map((inst: any) => (
                        <div
                          key={inst.id}
                          className={cn(
                            'rounded-lg border p-2.5 text-xs',
                            inst.status === 'paid'
                              ? 'border-emerald-500/30 bg-emerald-500/10'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50'
                          )}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">{inst.label}</span>
                            <span className={cn('text-[10px] font-bold', inst.status === 'paid' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500')}>
                              {inst.status === 'paid' ? 'Payée' : 'À venir'}
                            </span>
                          </div>
                          <p className="font-mono font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                            {Number(inst.amount).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND
                          </p>
                          <p className="font-mono text-[10px] text-slate-500">{inst.dueDate}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* AI Installment Simulator & Creator Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calculator className="text-blue-500" size={18} />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Simulateur & Créateur d’échéancier assisté par IA
                </h3>
              </div>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-200 cursor-pointer"><X size={18} /></button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Dossier débiteur</label>
                <select
                  value={selectedDossierId}
                  onChange={(e) => {
                    setSelectedDossierId(e.target.value);
                    const d = dossiers.find((x) => String(x.id) === e.target.value);
                    if (d) setSingleAmount(String(roundMillimes((Number(d.amount) || 0) - (Number(d.recovered_amount) || 0))));
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                >
                  {dossiers.map((d) => {
                    const rem = roundMillimes(Math.max(0, (Number(d.amount) || 0) - (Number(d.recovered_amount) || 0)));
                    return (
                      <option key={d.id} value={String(d.id)}>
                        {d.client_code} — {d.debtor_name} (Solde : {rem.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  <button
                    onClick={() => setIsPlanMode(true)}
                    className={cn('px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer', isPlanMode ? 'bg-blue-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300')}
                  >
                    Échéancier multi-dates
                  </button>
                  <button
                    onClick={() => setIsPlanMode(false)}
                    className={cn('px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer', !isPlanMode ? 'bg-blue-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300')}
                  >
                    Promesse unique (1 versement)
                  </button>
                </div>

                <button
                  disabled={simulatingAi || !selectedDossierId}
                  onClick={handleSuggestPlan}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-600 text-white hover:bg-violet-500 cursor-pointer"
                >
                  {simulatingAi ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                  Calibrer le plan par IA
                </button>
              </div>

              {isPlanMode ? (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Acompte immédiat (TND)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={downPayment}
                      onChange={(e) => setDownPayment(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Nombre d’échéances (2–12)</label>
                    <input
                      type="number"
                      min={2}
                      max={12}
                      value={installmentCount}
                      onChange={(e) => setInstallmentCount(Math.max(2, Math.min(12, Number(e.target.value) || 2)))}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">1ère échéance</label>
                    <input
                      type="date"
                      value={firstDueDate}
                      onChange={(e) => setFirstDueDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Périodicité</label>
                    <select
                      value={frequencyDays}
                      onChange={(e) => setFrequencyDays(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                    >
                      <option value={15}>Bimensuelle (15 jours)</option>
                      <option value={30}>Mensuelle (30 jours)</option>
                    </select>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Montant promis (TND)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={singleAmount}
                      onChange={(e) => setSingleAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Date d’engagement</label>
                    <input
                      type="date"
                      value={firstDueDate}
                      onChange={(e) => setFirstDueDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </>
              )}
            </div>

            {aiRationale && (
              <div className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-3 text-xs text-violet-800 dark:text-violet-200 flex items-start gap-2">
                <Sparkles size={14} className="shrink-0 mt-0.5 text-violet-500" />
                <span>{aiRationale}</span>
              </div>
            )}

            {isPlanMode && previewSchedule.length > 0 && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 flex justify-between items-center text-xs font-semibold">
                  <span>Tableau d’apurement exact (millime TND)</span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">
                    Total : {previewSum.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} / {selectedRemaining.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND (Écart : {(selectedRemaining - previewSum).toFixed(3)})
                  </span>
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-48 overflow-y-auto">
                  {previewSchedule.map((row, idx) => (
                    <div key={idx} className="px-3.5 py-2 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{row.label}</span>
                      <span className="font-mono text-slate-500">{row.dueDate}</span>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {row.amount.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                Annuler
              </button>
              <button
                disabled={submitting}
                onClick={handleCreatePromise}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
              >
                {submitting ? 'Enregistrement...' : 'Valider et activer l’engagement'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
