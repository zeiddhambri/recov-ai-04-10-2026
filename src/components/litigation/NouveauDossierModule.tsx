import { useState, useMemo } from 'react';
import {
  FolderPlus, Sparkles, CheckCircle2, AlertTriangle, ArrowLeftRight,
  Trash2, Scale, UserCheck, ShieldAlert, Plus, Loader2, Check, X
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { LitigationTabProps, fmtTnd, fmtDate } from './types';

export default function NouveauDossierModule({
  workspace,
  onRefresh,
  canManage,
  onNavigateTab,
}: LitigationTabProps) {
  const { intakeQueue, lawyers, bailiffs, eligibleAmiableDossiers } = workspace;

  const [selectedId, setSelectedId] = useState<string>(intakeQueue[0]?.id || '');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending_review' | 'write_off_proposed' | 'admitted' | 'returned_amiable'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Assignation overrides
  const [lawyerId, setLawyerId] = useState<string>('');
  const [bailiffId, setBailiffId] = useState<string>('');
  const [managerName, setManagerName] = useState<string>('Nadia Gharbi');
  const [courtName, setCourtName] = useState<string>('');
  const [returnReason, setReturnReason] = useState<string>('');
  const [showReturnBox, setShowReturnBox] = useState<boolean>(false);

  // Add intake modal
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [selectedAmiableId, setSelectedAmiableId] = useState<string>('');
  const [newDebtorName, setNewDebtorName] = useState<string>('');
  const [newPrincipal, setNewPrincipal] = useState<string>('45000');
  const [newInterest, setNewInterest] = useState<string>('3200');
  const [newPenalties, setNewPenalties] = useState<string>('950');
  const [newDaysOverdue, setNewDaysOverdue] = useState<string>('110');
  const [newCourt, setNewCourt] = useState<string>('Tribunal de Première Instance de Tunis');
  const [hasFormalMed, setHasFormalMed] = useState<boolean>(true);
  const [hasGuarantees, setHasGuarantees] = useState<boolean>(true);

  const filteredQueue = useMemo(() => {
    return intakeQueue.filter((q) => (statusFilter === 'all' ? true : q.status === statusFilter));
  }, [intakeQueue, statusFilter]);

  const selected = useMemo(() => {
    return intakeQueue.find((q) => q.id === selectedId) || filteredQueue[0] || null;
  }, [intakeQueue, filteredQueue, selectedId]);

  const handleSelectItem = (q: any) => {
    setSelectedId(q.id);
    setLawyerId(q.aiRecommendedLawyerId || lawyers[0]?.id || '');
    setBailiffId(q.aiRecommendedBailiffId || bailiffs[0]?.id || '');
    setManagerName(q.aiRecommendedManager || 'Nadia Gharbi');
    setCourtName(q.courtJurisdiction || 'Tribunal de Première Instance de Tunis');
    setShowReturnBox(false);
    setReturnReason('');
  };

  const handleAiReAudit = async (id: string) => {
    setBusyId(id);
    try {
      const res = await api.contentieux.runIntakeAiCheck(id);
      toast({
        title: 'Audit de recevabilité IA actualisé',
        description: `Score de recouvrabilité : ${res.item.aiRecoverabilityScore}/100 (${res.model})`,
      });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur audit IA', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleChecklist = async (itemId: string, key: string, field: 'present' | 'verified', currentVal: boolean) => {
    try {
      await api.contentieux.toggleIntakeChecklist(itemId, { key, [field]: !currentVal });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur checklist', description: e?.message, variant: 'destructive' });
    }
  };

  const handleDecide = async (decision: 'admit' | 'return_amiable' | 'propose_write_off') => {
    if (!selected) return;
    if (decision === 'return_amiable' && returnReason.trim().length < 5) {
      setShowReturnBox(true);
      toast({
        title: 'Motif structuré requis',
        description: 'Précisez les pièces manquantes pour le retour au recouvrement amiable.',
        variant: 'destructive',
      });
      return;
    }

    setBusyId(selected.id);
    try {
      const res = await api.contentieux.decideIntake(selected.id, {
        decision,
        reason: decision === 'return_amiable' ? returnReason : undefined,
        lawyerId: lawyerId || selected.aiRecommendedLawyerId,
        bailiffId: bailiffId || selected.aiRecommendedBailiffId,
        manager: managerName || selected.aiRecommendedManager,
        court: courtName || selected.courtJurisdiction,
      });

      if (decision === 'admit') {
        toast({
          title: `Dossier admis au contentieux (${res.litigationCase?.id})`,
          description: 'Transféré dans Dossiers contentieux avec diligence initiale et synchronisation Tâches du jour.',
        });
        await onRefresh();
        onNavigateTab?.('dossiers');
      } else if (decision === 'return_amiable') {
        toast({ title: 'Dossier renvoyé à l’amiable', description: 'Motif journalisé et statut dossier mis à jour.' });
        setShowReturnBox(false);
        await onRefresh();
      } else {
        toast({ title: 'Passage en perte proposé', description: 'En attente de validation hiérarchique (Manager / Directeur).' });
        await onRefresh();
      }
    } catch (e: any) {
      toast({ title: 'Décision impossible', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveWriteOff = async (id: string) => {
    setBusyId(id);
    try {
      await api.contentieux.approveWriteOff(id);
      toast({ title: 'Passage en perte approuvé', description: 'Créance classée irrécouvrable avec trace d’audit signée.' });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Validation refusée', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateIntake = async (e: React.FormEvent) => {
    e.preventDefault();
    const amiable = eligibleAmiableDossiers.find((d) => d.id === selectedAmiableId);
    const debtorName = amiable ? amiable.debtorName : newDebtorName.trim();
    if (!debtorName) return;

    setBusyId('create');
    try {
      const created = await api.contentieux.createIntake({
        dossierId: amiable ? amiable.id : null,
        debtorName,
        institution: amiable?.institution,
        portfolio: amiable?.portfolio || 'Contentieux',
        principalDue: amiable ? amiable.amount : Number(newPrincipal),
        interestDue: Number(newInterest) || 0,
        penaltiesDue: Number(newPenalties) || 0,
        daysOverdue: amiable ? amiable.delayDays : Number(newDaysOverdue) || 90,
        courtJurisdiction: newCourt,
        hasFormalNoticeAr: hasFormalMed,
        hasGuarantees,
      });
      toast({ title: 'Dossier transféré au SAS d’admission', description: `${created.id} — Score IA ${created.aiRecoverabilityScore}/100` });
      setShowAddModal(false);
      setSelectedId(created.id);
      setNewDebtorName('');
      setSelectedAmiableId('');
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Création SAS impossible', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const statusLabel = (s: string) => {
    if (s === 'admitted') return { text: 'Admis contentieux', cls: 'text-emerald-400' };
    if (s === 'returned_amiable') return { text: 'Renvoyé amiable', cls: 'text-amber-400' };
    if (s === 'write_off_proposed') return { text: 'Perte proposée (N+1)', cls: 'text-rose-400' };
    if (s === 'written_off') return { text: 'Passé en perte', cls: 'text-muted-foreground' };
    return { text: 'À qualifier', cls: 'text-sky-400' };
  };

  return (
    <div className="space-y-5">
      {/* Top Action & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground mr-1">SAS d’admission :</span>
          {[
            { id: 'all', label: `Tout (${intakeQueue.length})` },
            { id: 'pending_review', label: `À qualifier (${intakeQueue.filter((q) => q.status === 'pending_review').length})` },
            { id: 'write_off_proposed', label: `Pertes proposées (${intakeQueue.filter((q) => q.status === 'write_off_proposed').length})` },
            { id: 'admitted', label: `Admis (${intakeQueue.filter((q) => q.status === 'admitted').length})` },
            { id: 'returned_amiable', label: `Renvoyés (${intakeQueue.filter((q) => q.status === 'returned_amiable').length})` },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setStatusFilter(f.id as any)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer',
                statusFilter === f.id
                  ? 'bg-primary/15 border-primary/40 text-foreground'
                  : 'bg-secondary/40 border-border text-muted-foreground hover:text-foreground'
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90 transition cursor-pointer"
        >
          <Plus size={14} /> Transférer un dossier au SAS
        </button>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Queue */}
        <div className="lg:col-span-5 space-y-2.5">
          {filteredQueue.length === 0 && (
            <div className="bg-card border border-border rounded-xl p-8 text-center text-sm text-muted-foreground">
              Aucun dossier dans cette file d’admission.
            </div>
          )}
          {filteredQueue.map((q) => {
            const st = statusLabel(q.status);
            const active = selected?.id === q.id;
            const totalExposable = Number(q.principalDue || 0) + Number(q.interestDue || 0) + Number(q.penaltiesDue || 0);
            return (
              <button
                key={q.id}
                onClick={() => handleSelectItem(q)}
                className={cn(
                  'w-full text-left p-4 rounded-xl border transition cursor-pointer',
                  active
                    ? 'bg-secondary/70 border-primary/60'
                    : 'bg-card border-border hover:bg-secondary/35'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-muted-foreground">
                      {q.id} · {q.clientCode} · <span className={st.cls}>{st.text}</span>
                    </div>
                    <div className="text-sm font-semibold text-foreground truncate mt-0.5">{q.debtorName}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {q.institution} · {q.portfolio} · {q.daysOverdue}j retard
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-semibold text-foreground tabular-nums">{fmtTnd(totalExposable)}</div>
                    <div className="text-[11px] text-indigo-400 tabular-nums mt-0.5">
                      Score IA : {q.aiRecoverabilityScore}/100
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-border/60 flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground tabular-nums">
                    Pièces : {q.checklistCompletedCount}/{q.checklistTotalCount} vérifiées
                  </span>
                  {q.prescriptionRiskLevel === 'critique' ? (
                    <span className="text-rose-400 font-medium flex items-center gap-1 tabular-nums">
                      <AlertTriangle size={12} /> Prescription J-{Math.max(0, q.prescriptionDaysRemaining ?? 0)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground tabular-nums">
                      Prescription : {fmtDate(q.prescriptionDeadline)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Right Audit & Decision Workbench */}
        <div className="lg:col-span-7">
          {!selected ? (
            <div className="bg-card border border-border rounded-xl p-10 text-center text-sm text-muted-foreground">
              Sélectionnez un dossier dans la file pour inspecter sa recevabilité juridique.
            </div>
          ) : (
            <div className="bg-card border border-border rounded-xl p-5 space-y-5">
              {/* Header + Factual Ledger */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-border">
                <div>
                  <div className="text-xs font-mono text-muted-foreground">
                    {selected.id} · Contrat {selected.creditReference} · MF/RNE {selected.taxId}
                  </div>
                  <h2 className="text-lg font-semibold text-foreground mt-0.5">{selected.debtorName}</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {selected.courtJurisdiction} · Dernier règlement : {fmtDate(selected.lastPaymentDate)}
                  </p>
                </div>
                <button
                  onClick={() => handleAiReAudit(selected.id)}
                  disabled={busyId === selected.id}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-500/25 transition cursor-pointer disabled:opacity-50"
                >
                  {busyId === selected.id ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                  Recalculer audit IA
                </button>
              </div>

              {/* Certified Financial Figures vs AI Assessment */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-secondary/35 border border-border rounded-xl p-4 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Données certifiées créance (Faits)
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Principal dû</span>
                    <span className="font-medium text-foreground tabular-nums">{fmtTnd(selected.principalDue)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Intérêts échus</span>
                    <span className="font-medium text-foreground tabular-nums">{fmtTnd(selected.interestDue)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Pénalités contractuelles</span>
                    <span className="font-medium text-foreground tabular-nums">{fmtTnd(selected.penaltiesDue)}</span>
                  </div>
                  <div className="pt-2 border-t border-border flex justify-between text-xs font-semibold">
                    <span className="text-foreground">Exposition totale</span>
                    <span className="text-foreground tabular-nums">
                      {fmtTnd(Number(selected.principalDue) + Number(selected.interestDue) + Number(selected.penaltiesDue))}
                    </span>
                  </div>
                </div>

                <div className="bg-indigo-500/10 border border-indigo-500/30 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                    <span className="flex items-center gap-1.5"><Sparkles size={12} /> Évaluation IA (Aide à la décision)</span>
                    <span className="tabular-nums font-bold">{selected.aiRecoverabilityScore}/100</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-indigo-200/75">Coût procédure estimé</span>
                    <span className="font-medium text-indigo-100 tabular-nums">{fmtTnd(selected.aiCostEstimateTnd)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-indigo-200/75">Gain net espéré</span>
                    <span className="font-medium text-emerald-300 tabular-nums">{fmtTnd(selected.aiEstimatedGainTnd)}</span>
                  </div>
                  <p className="text-[11px] text-indigo-200/90 leading-relaxed pt-1">{selected.aiRationale}</p>
                </div>
              </div>

              {/* Prescription Alert */}
              {selected.prescriptionRiskLevel === 'critique' && (
                <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-3.5 flex items-start gap-3">
                  <ShieldAlert size={16} className="text-rose-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-rose-200">
                    <span className="font-semibold">Alerte risque de prescription :</span> Échéance légale estimée au{' '}
                    <span className="font-mono font-semibold">{fmtDate(selected.prescriptionDeadline)}</span> (J-
                    {Math.max(0, selected.prescriptionDaysRemaining ?? 0)}). Action interruptive prioritaire requise.
                  </div>
                </div>
              )}

              {/* 6-Point Completeness Checklist */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Checklist de complétude juridique (6 pièces réglementaires)
                  </h3>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {selected.checklistCompletedCount}/{selected.checklistTotalCount} conformes
                  </span>
                </div>
                <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
                  {(selected.checklist || []).map((c: any) => (
                    <div key={c.key} className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-secondary/20 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-foreground">{c.label}</div>
                        {(c.docRef || c.note) && (
                          <div className="text-[11px] text-muted-foreground truncate">
                            {c.docRef ? `Pièce : ${c.docRef}` : ''} {c.docRef && c.note ? '·' : ''} {c.note}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => handleToggleChecklist(selected.id, c.key, 'present', Boolean(c.present))}
                          className={cn(
                            'px-2 py-1 rounded text-[11px] font-medium border cursor-pointer transition',
                            c.present
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                              : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                          )}
                        >
                          {c.present ? 'Présente' : 'Manquante'}
                        </button>
                        <button
                          onClick={() => handleToggleChecklist(selected.id, c.key, 'verified', Boolean(c.verified))}
                          className={cn(
                            'px-2 py-1 rounded text-[11px] font-medium border cursor-pointer transition',
                            c.verified
                              ? 'bg-primary/15 border-primary/40 text-foreground'
                              : 'bg-secondary border-border text-muted-foreground'
                          )}
                        >
                          {c.verified ? 'Vérifiée' : 'À vérifier'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Smart Assignment Selectors */}
              <div className="bg-secondary/30 border border-border rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <UserCheck size={14} className="text-primary" /> Affectation intelligente proposée ({selected.aiRecommendedSpecialty})
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] text-muted-foreground block mb-1">Avocat / Cabinet</label>
                    <select
                      value={lawyerId || selected.aiRecommendedLawyerId}
                      onChange={(e) => setLawyerId(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                    >
                      {lawyers.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name} ({l.city} · {l.activeCasesCount || 0} dos.)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground block mb-1">Huissier de justice</label>
                    <select
                      value={bailiffId || selected.aiRecommendedBailiffId}
                      onChange={(e) => setBailiffId(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                    >
                      {bailiffs.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.city} · {b.assignedActs || 0} actes)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground block mb-1">Juridiction & Gestionnaire</label>
                    <input
                      value={courtName || selected.courtJurisdiction}
                      onChange={(e) => setCourtName(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                    />
                  </div>
                </div>
              </div>

              {/* Optional Return Reason Box */}
              {showReturnBox && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 space-y-2">
                  <label className="text-xs font-medium text-amber-200 block">
                    Motif structuré de renvoi à l’amiable (pièces manquantes obligatoires)
                  </label>
                  <textarea
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    rows={2}
                    placeholder="Ex : Absence de PV de signification LRAR et de décompte certifié conforme..."
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                  />
                </div>
              )}

              {/* Decision Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
                {selected.status === 'write_off_proposed' ? (
                  <div className="flex items-center justify-between w-full gap-3">
                    <span className="text-xs text-rose-300">
                      Passage en perte proposé par {selected.decidedBy} — Validation hiérarchique requise.
                    </span>
                    <button
                      onClick={() => handleApproveWriteOff(selected.id)}
                      disabled={!canManage || busyId === selected.id}
                      className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-40 cursor-pointer"
                    >
                      {canManage ? 'Valider passage en perte (Manager)' : 'Réservé Manager / Admin'}
                    </button>
                  </div>
                ) : selected.status === 'admitted' ? (
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 size={14} /> Admis au contentieux sous {selected.litigationCaseId}
                    </span>
                    <button
                      onClick={() => onNavigateTab?.('dossiers')}
                      className="px-3.5 py-2 rounded-lg text-xs font-medium bg-secondary border border-border text-foreground hover:bg-secondary/70 cursor-pointer"
                    >
                      Ouvrir Dossiers contentieux
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => handleDecide('admit')}
                        disabled={busyId === selected.id}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 transition cursor-pointer disabled:opacity-50"
                      >
                        <Check size={14} /> Valider & ouvrir au contentieux
                      </button>
                      <button
                        onClick={() => {
                          if (!showReturnBox) setShowReturnBox(true);
                          else handleDecide('return_amiable');
                        }}
                        disabled={busyId === selected.id}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-200 hover:bg-amber-500/25 transition cursor-pointer"
                      >
                        <ArrowLeftRight size={14} /> {showReturnBox ? 'Confirmer renvoi amiable' : 'Renvoyer à l’amiable'}
                      </button>
                    </div>
                    <button
                      onClick={() => handleDecide('propose_write_off')}
                      disabled={busyId === selected.id}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-rose-500/15 border border-rose-500/30 text-rose-300 hover:bg-rose-500/25 transition cursor-pointer"
                    >
                      <Trash2 size={13} /> Proposer passage en perte
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add Intake Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowAddModal(false)}>
          <form
            onSubmit={handleCreateIntake}
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-xl w-full max-w-lg p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <FolderPlus size={16} className="text-primary" /> Transférer un dossier au SAS d’admission
              </h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-muted-foreground hover:text-foreground cursor-pointer">
                <X size={16} />
              </button>
            </div>

            {eligibleAmiableDossiers.length > 0 && (
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Dossier amiable existant (optionnel)</label>
                <select
                  value={selectedAmiableId}
                  onChange={(e) => setSelectedAmiableId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                >
                  <option value="">— Saisie libre d’un nouveau débiteur —</option>
                  {eligibleAmiableDossiers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.clientCode} · {d.debtorName} ({fmtTnd(d.amount)} · {d.delayDays}j)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!selectedAmiableId && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="md:col-span-2">
                  <label className="text-xs text-muted-foreground block mb-1">Nom / Raison sociale débiteur</label>
                  <input
                    required
                    value={newDebtorName}
                    onChange={(e) => setNewDebtorName(e.target.value)}
                    placeholder="Ex : STE CARTHAGE DISTRIBUTION SARL"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">Principal dû (TND)</label>
                  <input
                    type="number"
                    step="0.001"
                    required
                    value={newPrincipal}
                    onChange={(e) => setNewPrincipal(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">Intérêts + Pénalités (TND)</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="0.001"
                      value={newInterest}
                      onChange={(e) => setNewInterest(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
                    />
                    <input
                      type="number"
                      step="0.001"
                      value={newPenalties}
                      onChange={(e) => setNewPenalties(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">Retard (jours DPD)</label>
                  <input
                    type="number"
                    value={newDaysOverdue}
                    onChange={(e) => setNewDaysOverdue(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">Juridiction compétente</label>
                  <input
                    value={newCourt}
                    onChange={(e) => setNewCourt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-4 text-xs text-muted-foreground pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={hasFormalMed} onChange={(e) => setHasFormalMed(e.target.checked)} />
                Mise en demeure préalable + AR jointe
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={hasGuarantees} onChange={(e) => setHasGuarantees(e.target.checked)} />
                Actes de garanties / cautions disponibles
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button type="button" onClick={() => setShowAddModal(false)} className="px-3.5 py-2 rounded-lg text-xs text-muted-foreground hover:text-foreground cursor-pointer">
                Annuler
              </button>
              <button
                type="submit"
                disabled={busyId === 'create'}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90 cursor-pointer"
              >
                {busyId === 'create' ? 'Analyse IA en cours...' : 'Soumettre au SAS'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
