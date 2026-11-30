import { useState, useMemo } from 'react';
import {
  Search, Columns, List, Sparkles, Scale, CircleDollarSign, X,
  ArrowRight, Loader2, ShieldCheck, AlertCircle
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { LitigationTabProps, WORKFLOW_STAGES, fmtTnd, fmtShortTnd, fmtDate } from './types';

export default function DossiersContentieuxTab({
  workspace,
  onRefresh,
}: LitigationTabProps) {
  const { cases, lawyers, bailiffs } = workspace;

  const [viewMode, setViewMode] = useState<'pipeline' | 'table'>('pipeline');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [busySummary, setBusySummary] = useState(false);
  const [updatingStageId, setUpdatingStageId] = useState<string | null>(null);

  // Payment recording inside 360 drawer
  const [payAmount, setPayAmount] = useState('');
  const [payChannel, setPayChannel] = useState('Virement BCT');
  const [payType, setPayType] = useState<'partial' | 'judicial_seizure' | 'settlement'>('partial');
  const [submittingPayment, setSubmittingPayment] = useState(false);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter((c) => {
      if (stageFilter !== 'all' && c.workflowStage !== stageFilter) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        (c.debtor?.name || '').toLowerCase().includes(q) ||
        (c.rgNumber || '').toLowerCase().includes(q) ||
        (c.court || '').toLowerCase().includes(q) ||
        (c.lawyer?.name || '').toLowerCase().includes(q)
      );
    });
  }, [cases, search, stageFilter]);

  const selectedCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) || null,
    [cases, selectedCaseId]
  );

  const handleMoveStage = async (caseId: string, nextWorkflowStage: string) => {
    setUpdatingStageId(caseId);
    try {
      await api.contentieux.updateWorkflowStage(caseId, nextWorkflowStage);
      toast({ title: 'Stade procédural mis à jour', description: `${caseId} déplacé vers ${WORKFLOW_STAGES.find((s) => s.id === nextWorkflowStage)?.label}.` });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur mise à jour', description: e?.message, variant: 'destructive' });
    } finally {
      setUpdatingStageId(null);
    }
  };

  const handleRefreshAiSummary = async (caseId: string) => {
    setBusySummary(true);
    try {
      await api.contentieux.generateAiSummary(caseId);
      toast({ title: 'Synthèse IA régénérée', description: 'Résumé exécutif en 5 lignes actualisé.' });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur synthèse IA', description: e?.message, variant: 'destructive' });
    } finally {
      setBusySummary(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) return;

    setSubmittingPayment(true);
    try {
      const res = await api.contentieux.addPayment(selectedCase.id, {
        amount: amt,
        channel: payChannel,
        type: payType,
      });
      toast({
        title: 'Encaissement judiciaire enregistré & synchronisé',
        description: `Solde net restant : ${fmtTnd(res.financials?.netBalance)}. KPIs & Paiements récupérés mis à jour.`,
      });
      setPayAmount('');
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Encaissement refusé', description: e?.message, variant: 'destructive' });
    } finally {
      setSubmittingPayment(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher N° RG, dossier, débiteur, tribunal, avocat..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
            />
          </div>
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
          >
            <option value="all">Tous les stades ({cases.length})</option>
            {WORKFLOW_STAGES.map((st) => (
              <option key={st.id} value={st.id}>
                {st.label} ({cases.filter((c) => c.workflowStage === st.id).length})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 bg-secondary/50 p-1 rounded-lg border border-border">
          <button
            onClick={() => setViewMode('pipeline')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition',
              viewMode === 'pipeline' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Columns size={13} /> Pipeline (6 stades)
          </button>
          <button
            onClick={() => setViewMode('table')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition',
              viewMode === 'table' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <List size={13} /> Vue Tableau
          </button>
        </div>
      </div>

      {/* Pipeline View */}
      {viewMode === 'pipeline' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {WORKFLOW_STAGES.map((st) => {
            const colCases = filteredCases.filter((c) => c.workflowStage === st.id);
            const colTotal = colCases.reduce((s, c) => s + (c.financials?.netBalance || 0), 0);
            return (
              <div key={st.id} className="bg-card border border-border rounded-xl p-3.5 flex flex-col gap-3">
                <div className="flex items-center justify-between pb-2.5 border-b border-border">
                  <div>
                    <div className="text-xs font-semibold text-foreground">{st.label}</div>
                    <div className="text-[11px] text-muted-foreground tabular-nums mt-0.5">
                      {colCases.length} dossier(s) · {fmtShortTnd(colTotal)} net dû
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {colCases.length === 0 && (
                    <div className="text-[11px] text-muted-foreground py-6 text-center border border-dashed border-border rounded-lg">
                      Aucun dossier à ce stade
                    </div>
                  )}
                  {colCases.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => setSelectedCaseId(c.id)}
                      className="bg-secondary/35 hover:bg-secondary/60 border border-border rounded-xl p-3 space-y-2 cursor-pointer transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono text-muted-foreground">
                            {c.id} · {c.rgNumber || 'RG en cours'}
                          </div>
                          <div className="text-xs font-semibold text-foreground truncate">{c.debtor?.name}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-semibold text-foreground tabular-nums">
                            {fmtShortTnd(c.financials?.netBalance)}
                          </div>
                          <div className="text-[10px] text-emerald-400 tabular-nums">
                            {c.financials?.recoveryRatePct || 0}% recouvré
                          </div>
                        </div>
                      </div>

                      <div className="text-[11px] text-muted-foreground truncate">
                        {c.court} · {c.lawyer?.name}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60" onClick={(e) => e.stopPropagation()}>
                        <span className="text-[10px] text-indigo-300 tabular-nums">
                          Échéance : {fmtDate(c.nextCriticalDeadline)}
                        </span>
                        <select
                          disabled={updatingStageId === c.id}
                          value={c.workflowStage}
                          onChange={(e) => handleMoveStage(c.id, e.target.value)}
                          className="px-2 py-1 rounded bg-background border border-border text-[10px] text-foreground cursor-pointer"
                        >
                          {WORKFLOW_STAGES.map((opt) => (
                            <option key={opt.id} value={opt.id}>{opt.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Table View */
        <div className="bg-card border border-border rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground bg-secondary/30">
                <th className="text-left py-3 px-4">Dossier / N° RG</th>
                <th className="text-left py-3 px-3">Débiteur</th>
                <th className="text-left py-3 px-3">Juridiction & Avocat</th>
                <th className="text-left py-3 px-3">Stade</th>
                <th className="text-right py-3 px-3">Réclamé total</th>
                <th className="text-right py-3 px-3">Encaissé</th>
                <th className="text-right py-3 px-4">Solde net dû</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredCases.map((c) => {
                const stCfg = WORKFLOW_STAGES.find((s) => s.id === c.workflowStage);
                return (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedCaseId(c.id)}
                    className="hover:bg-secondary/35 cursor-pointer transition"
                  >
                    <td className="py-3 px-4 font-mono">
                      <div className="font-semibold text-foreground">{c.id}</div>
                      <div className="text-[11px] text-muted-foreground">{c.rgNumber || '—'}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-foreground">{c.debtor?.name}</div>
                      <div className="text-[11px] text-muted-foreground">{c.institution} · {c.portfolio}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="text-foreground">{c.court}</div>
                      <div className="text-[11px] text-muted-foreground">{c.lawyer?.name} · {c.manager}</div>
                    </td>
                    <td className="py-3 px-3">
                      <span className="text-foreground font-medium">{stCfg?.label || c.workflowStage}</span>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-muted-foreground">{fmtTnd(c.financials?.totalClaim)}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-emerald-400">{fmtTnd(c.financials?.totalPaid)}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-foreground">{fmtTnd(c.financials?.netBalance)}</td>
                  </tr>
                );
              })}
              {filteredCases.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted-foreground">Aucun dossier contentieux correspondant.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 360° Case Drawer */}
      {selectedCase && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex justify-end" onClick={() => setSelectedCaseId(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border-l border-border w-full max-w-2xl h-full overflow-y-auto p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-border">
              <div>
                <div className="text-xs font-mono text-muted-foreground">
                  {selectedCase.id} · {selectedCase.rgNumber || 'RG en cours'} · {selectedCase.institution}
                </div>
                <h2 className="text-xl font-semibold text-foreground mt-0.5">{selectedCase.debtor?.name}</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {selectedCase.court} · Gestionnaire : {selectedCase.manager} · Avocat : {selectedCase.lawyer?.name}
                </p>
              </div>
              <button onClick={() => setSelectedCaseId(null)} className="p-1.5 rounded-lg bg-secondary text-muted-foreground hover:text-foreground cursor-pointer">
                <X size={16} />
              </button>
            </div>

            {/* Certified Financial Statement (Facts) */}
            <div className="bg-secondary/35 border border-border rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <ShieldCheck size={13} className="text-emerald-400" /> Décompte financier certifié en temps réel
                </span>
                <span className="text-xs font-semibold text-emerald-400 tabular-nums">
                  {selectedCase.financials?.recoveryRatePct}% recouvré
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs pt-1">
                <div>
                  <div className="text-muted-foreground">Principal</div>
                  <div className="font-semibold text-foreground tabular-nums">{fmtTnd(selectedCase.financials?.principal)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Intérêts échus</div>
                  <div className="font-semibold text-foreground tabular-nums">{fmtTnd(selectedCase.financials?.interest)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Pénalités</div>
                  <div className="font-semibold text-foreground tabular-nums">{fmtTnd(selectedCase.financials?.penalties)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Frais répétibles</div>
                  <div className="font-semibold text-foreground tabular-nums">{fmtTnd(selectedCase.financials?.repeatableFees)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Paiements imputés</div>
                  <div className="font-semibold text-emerald-400 tabular-nums">- {fmtTnd(selectedCase.financials?.totalPaid)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Solde net exigible</div>
                  <div className="font-bold text-foreground tabular-nums">{fmtTnd(selectedCase.financials?.netBalance)}</div>
                </div>
              </div>
            </div>

            {/* AI 5-Line Executive Summary */}
            <div className="bg-indigo-500/10 border border-indigo-500/30 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                  <Sparkles size={13} /> Synthèse exécutive IA (5 lignes)
                </span>
                <button
                  onClick={() => handleRefreshAiSummary(selectedCase.id)}
                  disabled={busySummary}
                  className="text-[11px] text-indigo-200 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {busySummary ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} Actualiser
                </button>
              </div>
              {selectedCase.aiExecutiveSummary ? (
                <div className="space-y-1.5 text-xs text-indigo-100/90">
                  <div><span className="text-indigo-300 font-medium">1. Historique clé :</span> {selectedCase.aiExecutiveSummary.historiqueCle}</div>
                  <div><span className="text-indigo-300 font-medium">2. Dernière diligence :</span> {selectedCase.aiExecutiveSummary.derniereDiligence}</div>
                  <div><span className="text-indigo-300 font-medium">3. Blocage actuel :</span> {selectedCase.aiExecutiveSummary.blocageActuel}</div>
                  <div><span className="text-indigo-300 font-medium">4. Prochaine échéance :</span> {selectedCase.aiExecutiveSummary.prochaineEcheance}</div>
                  <div><span className="text-indigo-300 font-medium">5. Probabilité & sûretés :</span> {selectedCase.aiExecutiveSummary.probabiliteRecouvrement}</div>
                </div>
              ) : (
                <p className="text-xs text-indigo-200/80">Cliquez sur Actualiser pour générer la synthèse exécutive IA de ce dossier.</p>
              )}
            </div>

            {/* Update Assignment / Stage */}
            <div className="bg-secondary/30 border border-border rounded-xl p-4 space-y-3">
              <div className="text-xs font-semibold text-foreground">Pilotage procédural & intervenants</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">Stade pipeline</label>
                  <select
                    value={selectedCase.workflowStage}
                    onChange={(e) => handleMoveStage(selectedCase.id, e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs text-foreground"
                  >
                    {WORKFLOW_STAGES.map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">Avocat mandaté</label>
                  <select
                    value={selectedCase.lawyer?.id || ''}
                    onChange={(e) => api.contentieux.updateCase(selectedCase.id, { lawyer_id: e.target.value }).then(() => onRefresh())}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs text-foreground"
                  >
                    {lawyers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">Huissier</label>
                  <select
                    value={selectedCase.bailiff?.id || ''}
                    onChange={(e) => api.contentieux.updateCase(selectedCase.id, { bailiff_id: e.target.value }).then(() => onRefresh())}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs text-foreground"
                  >
                    {bailiffs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
              </div>
            </div>

            {/* Record Judicial Payment (syncs with Paiements récupérés & KPIs/Incentives) */}
            <form onSubmit={handleRecordPayment} className="bg-secondary/30 border border-border rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <CircleDollarSign size={14} className="text-emerald-400" /> Enregistrer un encaissement judiciaire / transactionnel
                </span>
                <span className="text-[10px] text-muted-foreground">Synchronisé KPIs & Paiements récupérés</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="number"
                  step="0.001"
                  required
                  placeholder="Montant TND"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
                />
                <select
                  value={payType}
                  onChange={(e) => setPayType(e.target.value as any)}
                  className="px-2.5 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                >
                  <option value="partial">Règlement partiel / total</option>
                  <option value="judicial_seizure">Exécution saisie-arrêt</option>
                  <option value="settlement">Échéance protocole</option>
                </select>
                <button
                  type="submit"
                  disabled={submittingPayment || (selectedCase.financials?.netBalance ?? 0) <= 0}
                  className="px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                >
                  {submittingPayment ? 'Enregistrement...' : 'Imputer encaissement'}
                </button>
              </div>

              {(selectedCase.payments || []).length > 0 && (
                <div className="pt-2 border-t border-border/60 space-y-1">
                  {selectedCase.payments.map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>{fmtDate(p.date)} · {p.reference}</span>
                      <span className="font-semibold text-emerald-400 tabular-nums">+ {fmtTnd(p.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
