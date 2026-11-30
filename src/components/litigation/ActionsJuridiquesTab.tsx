import { useState, useMemo } from 'react';
import {
  ListChecks, AlertTriangle, CheckCircle2, Sparkles, BellRing, Plus,
  Calendar, UserCheck, Loader2, X
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { LitigationTabProps, fmtDate } from './types';

const ACTION_TYPES = [
  { id: 'injonction_payer', label: 'Injonction de payer' },
  { id: 'assignation_fond', label: 'Assignation au fond' },
  { id: 'signification', label: 'Signification par huissier' },
  { id: 'saisie_arret_compte', label: 'Saisie-arrêt sur comptes bancaires' },
  { id: 'saisie_vehicule', label: 'Saisie véhicule / matériel' },
  { id: 'saisie_immobiliere', label: 'Commandement / Saisie immobilière' },
  { id: 'audience_plaidoirie', label: 'Audience & plaidoirie' },
];

const RIGOR_LABELS: Record<string, string> = {
  appel: 'Délai d’appel',
  opposition: 'Délai d’opposition',
  peremption_instance: 'Péremption d’instance',
  prescription_titre: 'Prescription titre exécutoire',
  aucun: 'Sans délai de rigueur',
};

export default function ActionsJuridiquesTab({ workspace, onRefresh }: LitigationTabProps) {
  const { actions, cases, lawyers, bailiffs } = workspace;

  const [caseFilter, setCaseFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'rigor_urgent' | 'overdue' | 'planned' | 'completed'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [aiReco, setAiReco] = useState<any | null>(null);
  const [loadingAi, setLoadingAi] = useState<boolean>(false);

  // New Action modal
  const [showNew, setShowNew] = useState<boolean>(false);
  const [newCaseId, setNewCaseId] = useState<string>(cases[0]?.id || '');
  const [newActionType, setNewActionType] = useState<string>('saisie_arret_compte');
  const [newTitle, setNewTitle] = useState<string>('');
  const [newAuxType, setNewAuxType] = useState<'avocat' | 'huissier'>('avocat');
  const [newAuxId, setNewAuxId] = useState<string>(lawyers[0]?.id || '');
  const [newDueDate, setNewDueDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [newRigorType, setNewRigorType] = useState<string>('appel');
  const [newRigorDate, setNewRigorDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });

  const rigorUrgentActions = useMemo(
    () => actions.filter((a) => a.isRigorUrgent || a.status === 'overdue'),
    [actions]
  );

  const filteredActions = useMemo(() => {
    return actions.filter((a) => {
      if (caseFilter !== 'all' && a.litigationCaseId !== caseFilter) return false;
      if (statusFilter === 'rigor_urgent') return Boolean(a.isRigorUrgent);
      if (statusFilter === 'overdue') return a.status === 'overdue';
      if (statusFilter === 'planned') return a.status === 'planned' || a.status === 'in_progress';
      if (statusFilter === 'completed') return a.status === 'completed';
      return true;
    });
  }, [actions, caseFilter, statusFilter]);

  const handleCompleteAction = async (id: string) => {
    setBusyId(id);
    try {
      await api.contentieux.updateAction(id, { status: 'completed', outcome: 'Diligence exécutée et versée au dossier.' });
      toast({ title: 'Diligence marquée exécutée' });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRelanceAux = async (id: string, auxName: string) => {
    setBusyId(id);
    try {
      await api.contentieux.relanceAuxiliary(id);
      toast({ title: `Relance transmise à ${auxName}`, description: 'Rappel de délai enregistré dans la piste d’audit.' });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur relance', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRecommendAi = async () => {
    const targetCase = caseFilter !== 'all' ? caseFilter : cases[0]?.id;
    if (!targetCase) return;
    setLoadingAi(true);
    try {
      const res = await api.contentieux.recommendNextActionAi(targetCase);
      setAiReco({ ...res, caseId: targetCase });
    } catch (e: any) {
      toast({ title: 'Erreur recommandation IA', description: e?.message, variant: 'destructive' });
    } finally {
      setLoadingAi(false);
    }
  };

  const handleCreateAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCaseId || !newTitle.trim()) return;
    setBusyId('create');
    try {
      await api.contentieux.createAction({
        litigationCaseId: newCaseId,
        actionType: newActionType,
        title: newTitle.trim(),
        auxiliaryType: newAuxType,
        auxiliaryId: newAuxId,
        dueDate: newDueDate,
        rigorDeadlineType: newRigorType,
        rigorDeadlineDate: newRigorType === 'aucun' ? null : newRigorDate,
      });
      toast({ title: 'Action juridique planifiée', description: `Délai de rigueur suivi jusqu’au ${fmtDate(newRigorDate)}.` });
      setShowNew(false);
      setNewTitle('');
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Création impossible', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const auxiliaries = [...lawyers.map((l) => ({ ...l, kind: 'Avocat' })), ...bailiffs.map((b) => ({ ...b, kind: 'Huissier' }))];

  return (
    <div className="space-y-5">
      {/* Critical Rigor Deadlines Banner */}
      {rigorUrgentActions.length > 0 && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-100">
              <span className="font-semibold">Alertes délais de rigueur & retards :</span> {rigorUrgentActions.length} diligence(s)
              présentent un délai critique (appel, opposition, péremption) ou un retard d’exécution auxiliaire.
            </div>
          </div>
          <button
            onClick={() => setStatusFilter('rigor_urgent')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/20 border border-rose-500/40 text-rose-200 hover:bg-rose-500/30 cursor-pointer"
          >
            Filtrer les délais critiques
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={caseFilter}
            onChange={(e) => setCaseFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
          >
            <option value="all">Tous les dossiers ({cases.length})</option>
            {cases.map((c) => (
              <option key={c.id} value={c.id}>{c.id} · {c.debtor?.name}</option>
            ))}
          </select>

          {[
            { id: 'all', label: `Toutes (${actions.length})` },
            { id: 'rigor_urgent', label: 'Délais de rigueur' },
            { id: 'overdue', label: 'En retard' },
            { id: 'planned', label: 'À exécuter' },
            { id: 'completed', label: 'Terminées' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setStatusFilter(f.id as any)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition',
                statusFilter === f.id
                  ? 'bg-primary/15 border-primary/40 text-foreground'
                  : 'bg-secondary/40 border-border text-muted-foreground hover:text-foreground'
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleRecommendAi}
            disabled={loadingAi}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-500/15 border border-indigo-500/30 text-indigo-200 hover:bg-indigo-500/25 cursor-pointer"
          >
            {loadingAi ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            Recommander voie d’exécution IA
          </button>
          <button
            onClick={() => setShowNew(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90 cursor-pointer"
          >
            <Plus size={14} /> Planifier diligence
          </button>
        </div>
      </div>

      {/* AI Execution Recommendation Card */}
      {aiReco && (
        <div className="bg-indigo-500/10 border border-indigo-500/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
              <Sparkles size={13} /> Proposition IA ({aiReco.caseId}) — Délai conseillé : J+{aiReco.estimatedDelayDays}
            </div>
            <div className="text-sm font-semibold text-indigo-100">{aiReco.recommendedTitle}</div>
            <p className="text-xs text-indigo-200/85">{aiReco.rationale}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setNewCaseId(aiReco.caseId);
                setNewActionType(aiReco.recommendedActionType || 'saisie_arret_compte');
                setNewTitle(aiReco.recommendedTitle);
                setShowNew(true);
              }}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-500 cursor-pointer"
            >
              Pré-remplir la diligence
            </button>
            <button onClick={() => setAiReco(null)} className="p-1.5 text-indigo-300 hover:text-white cursor-pointer">
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* Main Layout: Chronology & Auxiliary Portal */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 space-y-2.5">
          {filteredActions.length === 0 && (
            <div className="bg-card border border-border rounded-xl p-8 text-center text-xs text-muted-foreground">
              Aucune diligence juridique dans ce filtre.
            </div>
          )}
          {filteredActions.map((a) => (
            <div key={a.id} className="bg-card border border-border rounded-xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-muted-foreground">
                    {a.id} · {a.litigationCaseId} · {a.debtorName}
                  </div>
                  <div className="text-sm font-semibold text-foreground mt-0.5">{a.title}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    Mandataire : <span className="text-foreground font-medium">{a.auxiliaryName}</span> ({a.auxiliaryType})
                    {' · '}Échéance : <span className="tabular-nums text-foreground">{fmtDate(a.dueDate)}</span>
                  </div>
                </div>

                <div className="text-right shrink-0 space-y-1">
                  <div className={cn(
                    'text-xs font-semibold',
                    a.status === 'completed' ? 'text-emerald-400' : a.status === 'overdue' ? 'text-rose-400' : 'text-sky-400'
                  )}>
                    {a.status === 'completed' ? 'Exécutée' : a.status === 'overdue' ? 'En retard' : a.status === 'in_progress' ? 'En cours' : 'Planifiée'}
                  </div>
                  {a.rigorDeadlineType && a.rigorDeadlineType !== 'aucun' && (
                    <div className={cn(
                      'text-[11px] tabular-nums',
                      a.isRigorUrgent ? 'text-rose-400 font-semibold' : 'text-amber-300'
                    )}>
                      {RIGOR_LABELS[a.rigorDeadlineType]} : {fmtDate(a.rigorDeadlineDate)}
                    </div>
                  )}
                </div>
              </div>

              {a.notes && <p className="text-xs text-muted-foreground">{a.notes}</p>}
              {a.outcome && <p className="text-xs text-emerald-400">Résultat : {a.outcome}</p>}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-border/60 text-xs">
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  Relances auxiliaire : {a.relanceCount || 0} {a.lastRelancedAt ? `(dernière : ${fmtDate(a.lastRelancedAt)})` : ''}
                </span>
                <div className="flex items-center gap-2">
                  {a.status !== 'completed' && (
                    <>
                      <button
                        onClick={() => handleRelanceAux(a.id, a.auxiliaryName)}
                        disabled={busyId === a.id}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-amber-500/15 border border-amber-500/30 text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                      >
                        <BellRing size={12} /> Relancer auxiliaire
                      </button>
                      <button
                        onClick={() => handleCompleteAction(a.id)}
                        disabled={busyId === a.id}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                      >
                        <CheckCircle2 size={12} /> Clôturer diligence
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Auxiliary Portal Sidebar */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-card border border-border rounded-xl p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <UserCheck size={14} className="text-primary" /> Portail Avocats & Huissiers (SLA)
            </h3>
            <div className="divide-y divide-border">
              {auxiliaries.map((aux) => {
                const pendingCount = actions.filter((a) => a.auxiliaryId === aux.id && a.status !== 'completed').length;
                const overdueCount = actions.filter((a) => a.auxiliaryId === aux.id && a.status === 'overdue').length;
                return (
                  <div key={aux.id} className="py-3 first:pt-1 last:pb-1 space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-foreground">{aux.name}</span>
                      <span className="text-[11px] text-amber-300 tabular-nums">Note {aux.rating ?? 4.6}/5</span>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {aux.kind} · {aux.firm} · {aux.city}
                    </div>
                    <div className="flex items-center justify-between text-[11px] tabular-nums pt-0.5">
                      <span className="text-muted-foreground">
                        Délai moyen : <span className="text-foreground">{aux.avgDelayDays ?? 6}j</span>
                      </span>
                      <span className={overdueCount > 0 ? 'text-rose-400 font-medium' : 'text-emerald-400'}>
                        {pendingCount} active(s) · {overdueCount} retard
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Create Action Modal */}
      {showNew && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowNew(false)}>
          <form
            onSubmit={handleCreateAction}
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-xl w-full max-w-lg p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Calendar size={15} className="text-primary" /> Planifier une action / diligence juridique
              </h3>
              <button type="button" onClick={() => setShowNew(false)} className="text-muted-foreground hover:text-foreground cursor-pointer">
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-muted-foreground block mb-1">Dossier contentieux</label>
                <select value={newCaseId} onChange={(e) => setNewCaseId(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground">
                  {cases.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.debtor?.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Type de procédure</label>
                <select value={newActionType} onChange={(e) => setNewActionType(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground">
                  {ACTION_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="text-muted-foreground block mb-1">Intitulé de la diligence</label>
                <input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ex : Saisie-arrêt auprès des banques primaires de Tunis"
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border text-foreground"
                />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Auxiliaire mandaté</label>
                <select
                  value={newAuxId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setNewAuxId(id);
                    setNewAuxType(bailiffs.some((b) => b.id === id) ? 'huissier' : 'avocat');
                  }}
                  className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground"
                >
                  {lawyers.map((l) => <option key={l.id} value={l.id}>{l.name} (Avocat)</option>)}
                  {bailiffs.map((b) => <option key={b.id} value={b.id}>{b.name} (Huissier)</option>)}
                </select>
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Date d’échéance diligence</label>
                <input type="date" required value={newDueDate} onChange={(e) => setNewDueDate(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Délai de rigueur légal</label>
                <select value={newRigorType} onChange={(e) => setNewRigorType(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground">
                  {Object.entries(RIGOR_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              {newRigorType !== 'aucun' && (
                <div>
                  <label className="text-muted-foreground block mb-1">Date limite de rigueur</label>
                  <input type="date" value={newRigorDate} onChange={(e) => setNewRigorDate(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button type="button" onClick={() => setShowNew(false)} className="px-3.5 py-2 rounded-lg text-xs text-muted-foreground hover:text-foreground cursor-pointer">
                Annuler
              </button>
              <button type="submit" disabled={busyId === 'create'} className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground cursor-pointer">
                Enregistrer diligence
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
