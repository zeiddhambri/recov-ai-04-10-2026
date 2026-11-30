import { useState, useEffect, useMemo } from 'react';
import {
  CheckSquare, Phone, Send, CalendarPlus, Clock, Lock, Sparkles,
  AlertTriangle, CheckCircle2, RefreshCw, X, ShieldAlert, ArrowUpRight,
  Loader2, Filter, Undo2
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { Link } from 'react-router-dom';

type QuickFilter = 'all' | 'urgent_calls' | 'promises_watch' | 'pre_litigation';

interface DailyTask {
  id: string;
  dossierId: string;
  clientCode: string;
  debtorName: string;
  debtorPhone: string | null;
  debtorEmail: string | null;
  institution: string | null;
  portfolio: string;
  totalAmount: number;
  recoveredAmount: number;
  remainingAmount: number;
  dpd: number;
  status: string;
  riskLevel: string;
  recoveryProbability: number;
  priorityScore: number;
  recommendedChannel: 'appel' | 'whatsapp' | 'email' | 'sms' | 'visite' | 'mise_en_demeure';
  category: string;
  brokenPromiseEscalation: boolean;
  dueTodayPromise: { id: string; amount: number } | null;
  aiRationale: string;
  locked: boolean;
  lockReason: string | null;
  treatedToday: boolean;
  treatedNote: string | null;
  snoozedUntil: string | null;
  snoozeReason: string | null;
}

const channelMeta: Record<string, { label: string; color: string }> = {
  appel: { label: 'Appel direct', color: 'text-blue-700 dark:text-blue-300 bg-blue-500/15 border-blue-500/30' },
  whatsapp: { label: 'WhatsApp', color: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/30' },
  email: { label: 'Email formel', color: 'text-violet-700 dark:text-violet-300 bg-violet-500/15 border-violet-500/30' },
  sms: { label: 'SMS', color: 'text-sky-700 dark:text-sky-300 bg-sky-500/15 border-sky-500/30' },
  visite: { label: 'Visite terrain', color: 'text-amber-700 dark:text-amber-300 bg-amber-500/15 border-amber-500/30' },
  mise_en_demeure: { label: 'Mise en demeure', color: 'text-rose-700 dark:text-rose-300 bg-rose-500/15 border-rose-500/30' },
};

export default function TachesDuJour() {
  const [tasks, setTasks] = useState<DailyTask[]>([]);
  const [progress, setProgress] = useState({ completedToday: 0, dailyTarget: 6, securedAmountToday: 0, activeQueueCount: 0, lockedCount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<QuickFilter>('all');
  const [showLocked, setShowLocked] = useState(false);

  // Action Modals State
  const [activeCallTask, setActiveCallTask] = useState<DailyTask | null>(null);
  const [callNote, setCallNote] = useState('');
  const [callOutcome, setCallOutcome] = useState('Débiteur joint — règlement annoncé');

  const [activeRelanceTask, setActiveRelanceTask] = useState<DailyTask | null>(null);
  const [relanceChannel, setRelanceChannel] = useState<'sms' | 'email' | 'whatsapp' | 'appel' | 'lettre'>('sms');
  const [relanceMessage, setRelanceMessage] = useState('');
  const [loadingDraft, setLoadingDraft] = useState(false);

  const [activePtpTask, setActivePtpTask] = useState<DailyTask | null>(null);
  const [ptpAmount, setPtpAmount] = useState('');
  const [ptpDate, setPtpDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return d.toISOString().slice(0, 10);
  });

  const [activeSnoozeTask, setActiveSnoozeTask] = useState<DailyTask | null>(null);
  const [snoozeDate, setSnoozeDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().slice(0, 10);
  });
  const [snoozeReason, setSnoozeReason] = useState('Attente retour justificatif comptable');
  const [submitting, setSubmitting] = useState(false);

  const loadTasks = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.recouvrement.getTasks();
      setTasks(res.data || []);
      if (res.progress) setProgress(res.progress);
    } catch (e: any) {
      setError(e?.message || 'Impossible de charger les tâches du jour.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTasks();
  }, []);

  const visibleTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (!showLocked && t.locked) return false;
      if (filter === 'urgent_calls') return t.category === 'urgent_calls' || t.recommendedChannel === 'appel';
      if (filter === 'promises_watch') return t.category === 'promises_watch' || t.brokenPromiseEscalation || Boolean(t.dueTodayPromise);
      if (filter === 'pre_litigation') return t.category === 'pre_litigation' || t.dpd >= 45;
      return true;
    });
  }, [tasks, filter, showLocked]);

  const progressPct = progress.dailyTarget > 0 ? Math.min(100, Math.round((progress.completedToday / progress.dailyTarget) * 100)) : 0;

  const fetchDraftForTask = async (task: DailyTask, ch: string) => {
    setLoadingDraft(true);
    try {
      const draft = await api.recouvrement.draftRelanceAi({
        dossierId: task.dossierId,
        channel: ch,
        segment: task.dpd >= 45 ? 'precontentieux' : task.dpd >= 25 ? 'ferme' : 'amiable_leger',
      });
      setRelanceMessage(draft.aiBody || '');
    } catch {
      setRelanceMessage(`Bonjour ${task.debtorName}, sauf erreur de notre part, votre créance de ${task.remainingAmount.toLocaleString('fr-TN')} TND (Réf. ${task.clientCode}) reste en attente de règlement.`);
    } finally {
      setLoadingDraft(false);
    }
  };

  const handleOpenRelance = async (task: DailyTask) => {
    setActiveRelanceTask(task);
    const ch = (task.recommendedChannel === 'visite' ? 'sms' : task.recommendedChannel === 'mise_en_demeure' ? 'lettre' : task.recommendedChannel) as any;
    setRelanceChannel(ch);
    await fetchDraftForTask(task, ch);
  };

  const handleSwitchRelanceChannel = async (ch: 'sms' | 'email' | 'whatsapp' | 'appel' | 'lettre') => {
    setRelanceChannel(ch);
    if (activeRelanceTask) {
      await fetchDraftForTask(activeRelanceTask, ch);
    }
  };

  const handleSubmitCall = async () => {
    if (!activeCallTask) return;
    setSubmitting(true);
    try {
      await api.recouvrement.actOnTask(activeCallTask.dossierId, {
        action: 'complete',
        channel: 'appel',
        outcome: callOutcome,
        note: callNote || callOutcome,
      });
      toast({ title: 'Appel journalisé', description: `Dossier ${activeCallTask.clientCode} marqué traité pour aujourd'hui.` });
      setActiveCallTask(null);
      setCallNote('');
      await loadTasks();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendQuickRelance = async () => {
    if (!activeRelanceTask) return;
    setSubmitting(true);
    try {
      await api.relances.send({
        dossierId: activeRelanceTask.dossierId,
        channel: relanceChannel,
        customMessage: relanceMessage,
      });
      await api.recouvrement.actOnTask(activeRelanceTask.dossierId, {
        action: 'complete',
        channel: relanceChannel,
        note: `Relance ${relanceChannel.toUpperCase()} validée et envoyée`,
      });
      toast({ title: 'Relance envoyée', description: `Message ${relanceChannel.toUpperCase()} transmis avec preuve horodatée.` });
      setActiveRelanceTask(null);
      await loadTasks();
    } catch (e: any) {
      toast({ title: 'Envoi bloqué par conformité', description: e?.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePromise = async () => {
    if (!activePtpTask) return;
    const amt = Number(ptpAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast({ title: 'Montant invalide', description: 'Veuillez saisir un montant strictement positif.', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      await api.recouvrement.createPromise({
        dossierId: activePtpTask.dossierId,
        promisedAmount: amt,
        promisedDate: ptpDate,
        channelOrigin: 'Cockpit Tâches du jour',
      });
      await api.recouvrement.actOnTask(activePtpTask.dossierId, {
        action: 'complete',
        channel: 'promise',
        note: `Accord de ${amt.toLocaleString('fr-TN')} TND prévu le ${ptpDate}`,
      });
      toast({ title: 'Promesse enregistrée', description: `Accord synchronisé dans Promesses de paiement (${ptpDate}).` });
      setActivePtpTask(null);
      setPtpAmount('');
      await loadTasks();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSnoozeTask = async () => {
    if (!activeSnoozeTask) return;
    setSubmitting(true);
    try {
      await api.recouvrement.actOnTask(activeSnoozeTask.dossierId, {
        action: 'snooze',
        snoozeUntil: snoozeDate,
        note: snoozeReason,
      });
      toast({ title: 'Tâche reportée', description: `Dossier ${activeSnoozeTask.clientCode} reporté au ${snoozeDate}.` });
      setActiveSnoozeTask(null);
      await loadTasks();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReopenTask = async (dossierId: string) => {
    try {
      await api.recouvrement.actOnTask(dossierId, { action: 'reopen' });
      await loadTasks();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Daily Objective Progress */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <CheckSquare className="text-blue-500 shrink-0" size={24} />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Tâches du jour
            </h1>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30 flex items-center gap-1">
              <Sparkles size={12} /> Next Best Action IA
            </span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            File d’exécution priorisée par impact financier (probabilité de recouvrement × exposition × DPD).
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadTasks}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
          <Link
            to="/recouvrement/promesses"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 transition-colors"
          >
            Voir les promesses <ArrowUpRight size={14} />
          </Link>
        </div>
      </div>

      {/* Daily Progress & KPI Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-6 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Progression journalière du cockpit
              </span>
              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {progress.completedToday} / {progress.dailyTarget} tâches traitées ({progressPct}%)
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-300 rounded-full"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Règle bloquante active : {progress.lockedCount} dossier(s) verrouillé(s) (paiement en rapprochement, litige ouvert ou accord actif à jour).
            </p>
          </div>

          <div className="lg:col-span-6 grid grid-cols-3 gap-4 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 pt-4 lg:pt-0 lg:pl-6">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">File active</p>
              <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {progress.activeQueueCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Montant sécurisé (jour)</p>
              <p className="text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                {progress.securedAmountToday.toLocaleString('fr-TN')} <span className="text-xs font-medium">TND</span>
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Dossiers verrouillés</p>
              <p className="text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                {progress.lockedCount}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {([
            { id: 'all', label: 'Tout' },
            { id: 'urgent_calls', label: 'Appels urgents' },
            { id: 'promises_watch', label: 'Promesses à surveiller' },
            { id: 'pre_litigation', label: 'Escalades précontentieux' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                filter === tab.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          onClick={() => setShowLocked(!showLocked)}
          className={cn(
            'inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap',
            showLocked
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          )}
        >
          <Lock size={13} />
          {showLocked ? 'Masquer dossiers verrouillés' : `Voir dossiers verrouillés (${progress.lockedCount})`}
        </button>
      </div>

      {/* Main Queue */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-slate-200/60 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-center space-y-3">
          <AlertTriangle className="mx-auto text-rose-500" size={28} />
          <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p>
          <button onClick={loadTasks} className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer">
            Réessayer
          </button>
        </div>
      ) : visibleTasks.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
          <CheckCircle2 className="mx-auto text-emerald-500" size={32} />
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Aucune tâche active pour ce filtre
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tous les dossiers éligibles de ce segment ont été traités ou sont verrouillés par une règle métier.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleTasks.map((task) => {
            const ch = channelMeta[task.recommendedChannel] || channelMeta.appel;
            return (
              <div
                key={task.id}
                className={cn(
                  'rounded-xl border p-5 transition-colors bg-white dark:bg-slate-900',
                  task.locked
                    ? 'border-amber-500/30 opacity-80'
                    : task.brokenPromiseEscalation
                    ? 'border-rose-500/50'
                    : task.treatedToday
                    ? 'border-emerald-500/35'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                )}
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  {/* Left: Facts vs AI */}
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {task.clientCode}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                        {task.debtorName}
                      </h3>

                      {task.brokenPromiseEscalation && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                          <ShieldAlert size={12} /> Rupture PTP escaladée
                        </span>
                      )}

                      {task.dueTodayPromise && !task.brokenPromiseEscalation && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          Échéance PTP aujourd’hui ({task.dueTodayPromise.amount.toLocaleString('fr-TN')} TND)
                        </span>
                      )}

                      {task.treatedToday && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 size={12} /> Traité aujourd’hui
                        </span>
                      )}

                      {task.snoozedUntil && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          <Clock size={12} /> Reporté au {task.snoozedUntil}
                        </span>
                      )}
                    </div>

                    {/* Factual Metrics Strip */}
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Solde impayé : </span>
                        <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                          {task.remainingAmount.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Retard (DPD) : </span>
                        <span className={cn('font-mono font-bold tabular-nums', task.dpd >= 45 ? 'text-rose-500' : 'text-amber-500')}>
                          {task.dpd} j
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Portefeuille : </span>
                        <span className="font-medium">{task.portfolio}</span>
                      </div>
                      {task.debtorPhone && (
                        <div className="font-mono text-slate-500 dark:text-slate-400">{task.debtorPhone}</div>
                      )}
                    </div>

                    {/* Distinct AI Suggestion Strip */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30">
                        <Sparkles size={11} /> Score IA {task.priorityScore.toLocaleString('fr-TN')} · Probabilité {task.recoveryProbability}%
                      </span>
                      <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border', ch.color)}>
                        Canal IA : {ch.label}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">{task.aiRationale}</span>
                    </div>

                    {task.locked && task.lockReason && (
                      <div className="mt-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs font-medium text-amber-700 dark:text-amber-300">
                        <Lock size={13} /> {task.lockReason}
                      </div>
                    )}
                  </div>

                  {/* Right: 1-Click Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {task.locked ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        <Lock size={14} /> Verrouillé
                      </span>
                    ) : (
                      <>
                        <button
                          onClick={() => { setActiveCallTask(task); setCallNote(''); }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 transition-colors cursor-pointer"
                        >
                          <Phone size={13} /> Appeler
                        </button>
                        <button
                          onClick={() => handleOpenRelance(task)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-violet-600 text-white hover:bg-violet-500 transition-colors cursor-pointer"
                        >
                          <Send size={13} /> Envoyer relance
                        </button>
                        <button
                          onClick={() => { setActivePtpTask(task); setPtpAmount(String(Math.round(task.remainingAmount * 0.3))); }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 transition-colors cursor-pointer"
                        >
                          <CalendarPlus size={13} /> Enregistrer accord
                        </button>
                        {task.treatedToday || task.snoozedUntil ? (
                          <button
                            onClick={() => handleReopenTask(task.dossierId)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          >
                            <Undo2 size={13} /> Rouvrir
                          </button>
                        ) : (
                          <button
                            onClick={() => setActiveSnoozeTask(task)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          >
                            <Clock size={13} /> Reporter
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Call Modal */}
      {activeCallTask && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Compte-rendu d’appel</h3>
              <button onClick={() => setActiveCallTask(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="text-xs space-y-1 p-3 rounded-lg bg-slate-100 dark:bg-slate-800/70">
              <p className="font-bold text-slate-900 dark:text-slate-100">{activeCallTask.debtorName}</p>
              <p className="text-slate-500 dark:text-slate-400 font-mono">
                Tél : {activeCallTask.debtorPhone || 'Non renseigné'} · Reste : {activeCallTask.remainingAmount.toLocaleString('fr-TN')} TND
              </p>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Issue de l’appel</label>
              <select
                value={callOutcome}
                onChange={(e) => setCallOutcome(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              >
                <option>Débiteur joint — règlement annoncé</option>
                <option>Injoignable / Messagerie vocale</option>
                <option>Rappel demandé par la direction financière</option>
                <option>Contestation évoquée — justificatif attendu</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Notes de négociation</label>
              <textarea
                rows={3}
                value={callNote}
                onChange={(e) => setCallNote(e.target.value)}
                placeholder="Saisir les éléments factuels de l’échange..."
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setActiveCallTask(null)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Annuler</button>
              <button disabled={submitting} onClick={handleSubmitCall} className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 cursor-pointer">
                {submitting ? 'Enregistrement...' : 'Valider l’appel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Relance Modal */}
      {activeRelanceTask && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Envoi relance (Validation humaine)</h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-500/30">Copilote IA</span>
              </div>
              <button onClick={() => setActiveRelanceTask(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer"><X size={18} /></button>
            </div>

            <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <p className="font-semibold text-slate-500 dark:text-slate-400">Données factuelles injectées (non modifiables par l’IA) :</p>
              <p className="font-mono text-slate-900 dark:text-slate-100">
                {activeRelanceTask.debtorName} · Réf. {activeRelanceTask.clientCode} · Solde : {activeRelanceTask.remainingAmount.toLocaleString('fr-TN')} TND · DPD : {activeRelanceTask.dpd}j
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                Destinataire : {relanceChannel === 'email' ? (activeRelanceTask.debtorEmail || 'Email non renseigné') : (activeRelanceTask.debtorPhone || 'Téléphone non renseigné')}
              </p>
            </div>

            <div className="flex gap-2">
              {(['sms', 'email', 'whatsapp', 'appel', 'lettre'] as const).map((c) => (
                <button
                  key={c}
                  onClick={() => handleSwitchRelanceChannel(c)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-semibold uppercase border cursor-pointer',
                    relanceChannel === c ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  )}
                >
                  {c}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-violet-600 dark:text-violet-300 flex items-center gap-1">
                <Sparkles size={12} /> Message suggéré par l’IA (contrôler avant envoi)
              </label>
              {loadingDraft ? (
                <div className="h-24 flex items-center justify-center rounded-lg bg-slate-50 dark:bg-slate-800 text-xs text-slate-500">
                  <Loader2 size={16} className="animate-spin mr-2" /> Rédaction IA en cours...
                </div>
              ) : (
                <textarea
                  rows={4}
                  value={relanceMessage}
                  onChange={(e) => setRelanceMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-violet-500/30 text-sm text-slate-900 dark:text-slate-100"
                />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setActiveRelanceTask(null)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Annuler</button>
              <button disabled={submitting || loadingDraft} onClick={handleSendQuickRelance} className="px-4 py-2 rounded-lg text-xs font-semibold bg-violet-600 text-white hover:bg-violet-500 cursor-pointer">
                {submitting ? 'Envoi...' : 'Valider et envoyer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick PTP Modal */}
      {activePtpTask && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Enregistrer un accord / PTP</h3>
              <button onClick={() => setActivePtpTask(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer"><X size={18} /></button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Dossier : <strong className="text-slate-900 dark:text-white">{activePtpTask.debtorName}</strong> ({activePtpTask.remainingAmount.toLocaleString('fr-TN')} TND)
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Montant promis (TND)</label>
                <input
                  type="number"
                  step="0.001"
                  value={ptpAmount}
                  onChange={(e) => setPtpAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Date d’échéance</label>
                <input
                  type="date"
                  value={ptpDate}
                  onChange={(e) => setPtpDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setActivePtpTask(null)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Annuler</button>
              <button disabled={submitting} onClick={handleCreatePromise} className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer">
                {submitting ? 'Enregistrement...' : 'Enregistrer l’accord'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Snooze Modal */}
      {activeSnoozeTask && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Reporter la tâche</h3>
              <button onClick={() => setActiveSnoozeTask(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Nouvelle date de reprise</label>
              <input
                type="date"
                value={snoozeDate}
                onChange={(e) => setSnoozeDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Motif du report</label>
              <input
                type="text"
                value={snoozeReason}
                onChange={(e) => setSnoozeReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setActiveSnoozeTask(null)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Annuler</button>
              <button disabled={submitting} onClick={handleSnoozeTask} className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-600 text-white hover:bg-amber-500 cursor-pointer">
                Confirmer le report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
