import { useState, useMemo } from 'react';
import {
  Coins, AlertTriangle, CheckCircle2, Sparkles, Plus, X, TrendingUp, Ban
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { LitigationTabProps, fmtTnd, fmtDate } from './types';

const FEE_CATEGORIES: Record<string, string> = {
  huissier: 'Acte d’huissier de justice',
  enregistrement_greffe: 'Greffe & Enregistrement',
  honoraire_avocat_forfait: 'Honoraire avocat (Forfait)',
  honoraire_avocat_resultat: 'Honoraire avocat (Succès)',
  expertise: 'Expertise judiciaire',
  publicite_legale: 'Publicité légale / Enchères',
};

export default function FraisContentieuxTab({ workspace, onRefresh, canManage }: LitigationTabProps) {
  const { fees, cases, caseRoiList } = workspace;

  const [caseFilter, setCaseFilter] = useState<string>('all');
  const [roiAlertThresholdPct, setRoiAlertThresholdPct] = useState<number>(8);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState<boolean>(false);

  // New Fee form
  const [fCaseId, setFCaseId] = useState<string>(cases[0]?.id || '');
  const [fCat, setFCat] = useState<string>('huissier');
  const [fDesc, setFDesc] = useState<string>('');
  const [fAux, setFAux] = useState<string>('Huissier Mohamed Jaziri');
  const [fRef, setFRef] = useState<string>('');
  const [fAmt, setFAmt] = useState<string>('650');
  const [fRepeatable, setFRepeatable] = useState<boolean>(true);

  const filteredFees = useMemo(
    () => fees.filter((f) => (caseFilter === 'all' ? true : f.litigationCaseId === caseFilter)),
    [fees, caseFilter]
  );

  const totals = useMemo(() => {
    const active = filteredFees.filter((f) => f.status !== 'rejected');
    const repeatable = active.filter((f) => f.repeatable).reduce((s, f) => s + (Number(f.amountTnd) || 0), 0);
    const nonRepeatable = active.filter((f) => !f.repeatable).reduce((s, f) => s + (Number(f.amountTnd) || 0), 0);
    const pendingAudit = filteredFees.filter((f) => f.status === 'pending_audit').length;
    return { repeatable, nonRepeatable, total: repeatable + nonRepeatable, pendingAudit };
  }, [filteredFees]);

  const handleValidateFee = async (id: string, action: 'approve' | 'pay' | 'reject') => {
    setBusyId(id);
    try {
      await api.contentieux.validateFee(id, action);
      toast({
        title: action === 'approve' ? 'Frais approuvé' : action === 'pay' ? 'Frais réglé & imputé' : 'Facture rejetée',
        description: 'Solde créance et coût/recouvrement actualisés.',
      });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Action refusée', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fCaseId || !fDesc.trim() || !fRef.trim()) return;
    setBusyId('create');
    try {
      const res = await api.contentieux.createFee({
        litigationCaseId: fCaseId,
        category: fCat,
        description: fDesc.trim(),
        auxiliaryName: fAux.trim(),
        invoiceRef: fRef.trim(),
        amountTnd: Number(fAmt),
        repeatable: fRepeatable,
      });
      const flag = !res.fee.aiAudit?.conformsConvention || res.fee.aiAudit?.duplicateFlag;
      toast({
        title: flag ? 'Frais enregistré sous contrôle IA (Audit Manager requis)' : 'Frais conforme enregistré',
        description: res.fee.aiAudit?.alertMessage,
        variant: flag ? 'destructive' : 'default',
      });
      setShowAdd(false);
      setFDesc('');
      setFRef('');
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur saisie frais', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Totals & ROI Threshold Bar */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Total frais engagés</div>
          <div className="text-xl font-semibold text-foreground tabular-nums mt-1">{fmtTnd(totals.total)}</div>
          <div className="text-[11px] text-muted-foreground mt-1">{totals.pendingAudit} facture(s) en attente d’audit</div>
        </div>
        <div className="bg-card border border-border rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-emerald-400">Frais répétibles (Imputés débiteur)</div>
          <div className="text-xl font-semibold text-emerald-400 tabular-nums mt-1">{fmtTnd(totals.repeatable)}</div>
          <div className="text-[11px] text-muted-foreground mt-1">Intégrés au solde exigible</div>
        </div>
        <div className="bg-card border border-border rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-amber-400">Frais non répétibles (Charge banque)</div>
          <div className="text-xl font-semibold text-amber-300 tabular-nums mt-1">{fmtTnd(totals.nonRepeatable)}</div>
          <div className="text-[11px] text-muted-foreground mt-1">Non refacturables au client</div>
        </div>
        <div className="bg-card border border-border rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-muted-foreground">
            <span>Seuil d’alerte Ratio Coût / Recouvr.</span>
            <span className="font-semibold text-foreground tabular-nums">{roiAlertThresholdPct}%</span>
          </div>
          <input
            type="range"
            min={2}
            max={25}
            value={roiAlertThresholdPct}
            onChange={(e) => setRoiAlertThresholdPct(Number(e.target.value))}
            className="w-full accent-primary cursor-pointer mt-2"
          />
          <div className="text-[11px] text-muted-foreground">Alerte si Frais / Montant encaissé &gt; {roiAlertThresholdPct}%</div>
        </div>
      </div>

      {/* Filter & Add Fee */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl p-4">
        <select
          value={caseFilter}
          onChange={(e) => setCaseFilter(e.target.value)}
          className="px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
        >
          <option value="all">Tous les dossiers ({fees.length} factures)</option>
          {cases.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.debtor?.name}</option>)}
        </select>

        <button
          onClick={() => setShowAdd(true)}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground cursor-pointer"
        >
          <Plus size={14} /> Saisir note / facture de frais
        </button>
      </div>

      {/* Per-case ROI Table */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <TrendingUp size={14} className="text-primary" /> Ratio Coût / Recouvrement par dossier
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {caseRoiList.map((r) => {
            const alert = r.costToRecoveryRatioPct > roiAlertThresholdPct;
            return (
              <div
                key={r.litigationCaseId}
                className={cn(
                  'p-3 rounded-xl border text-xs space-y-1',
                  alert ? 'bg-rose-500/10 border-rose-500/30' : 'bg-secondary/35 border-border'
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-foreground">{r.litigationCaseId}</span>
                  <span className={cn('font-semibold tabular-nums', alert ? 'text-rose-400' : 'text-emerald-400')}>
                    Ratio {r.costToRecoveryRatioPct}%
                  </span>
                </div>
                <div className="text-muted-foreground truncate">{r.debtorName}</div>
                <div className="flex justify-between pt-1 text-[11px] tabular-nums">
                  <span className="text-muted-foreground">Frais : {fmtTnd(r.totalFeesTnd)}</span>
                  <span className="text-emerald-400">Encaissé : {fmtTnd(r.recoveredTnd)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Fee Ledger */}
      <div className="bg-card border border-border rounded-xl overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground bg-secondary/30">
              <th className="text-left py-3 px-4">Facture / Dossier</th>
              <th className="text-left py-3 px-3">Auxiliaire & Nature</th>
              <th className="text-left py-3 px-3">Imputation</th>
              <th className="text-left py-3 px-3">Audit IA Barème & Doublon</th>
              <th className="text-right py-3 px-3">Montant</th>
              <th className="text-left py-3 px-3">Statut</th>
              <th className="text-right py-3 px-4">Validation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filteredFees.map((f) => {
              const hasAlert = !f.aiAudit?.conformsConvention || f.aiAudit?.duplicateFlag;
              return (
                <tr key={f.id} className="hover:bg-secondary/25">
                  <td className="py-3 px-4">
                    <div className="font-mono font-semibold text-foreground">{f.invoiceRef}</div>
                    <div className="text-[11px] text-muted-foreground">{f.litigationCaseId} · {fmtDate(f.incurredAt)}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-medium text-foreground">{f.auxiliaryName}</div>
                    <div className="text-[11px] text-muted-foreground">{FEE_CATEGORIES[f.category] || f.category} — {f.description}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span className={f.repeatable ? 'text-emerald-400 font-medium' : 'text-amber-300 font-medium'}>
                      {f.repeatable ? 'Répétible (Débiteur)' : 'Non répétible (Banque)'}
                    </span>
                  </td>
                  <td className="py-3 px-3 max-w-xs">
                    <div className={cn('text-[11px] flex items-start gap-1.5', hasAlert ? 'text-rose-300' : 'text-indigo-200')}>
                      {hasAlert ? <AlertTriangle size={13} className="text-rose-400 shrink-0 mt-0.5" /> : <Sparkles size={13} className="text-indigo-400 shrink-0 mt-0.5" />}
                      <span>{f.aiAudit?.alertMessage}</span>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums font-semibold text-foreground">
                    {fmtTnd(f.amountTnd)}
                  </td>
                  <td className="py-3 px-3">
                    <span className={cn(
                      'font-medium',
                      f.status === 'paid' || f.status === 'approved'
                        ? 'text-emerald-400'
                        : f.status === 'rejected'
                        ? 'text-muted-foreground line-through'
                        : 'text-amber-400'
                    )}>
                      {f.status === 'paid' ? 'Payée' : f.status === 'approved' ? 'Approuvée' : f.status === 'rejected' ? 'Rejetée' : 'Audit requis'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    {f.status === 'pending_audit' || f.status === 'approved' ? (
                      <div className="inline-flex items-center gap-1.5">
                        {f.status === 'pending_audit' && (
                          <button
                            onClick={() => handleValidateFee(f.id, 'approve')}
                            disabled={!canManage || busyId === f.id}
                            className="px-2.5 py-1 rounded text-[11px] font-semibold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                          >
                            {canManage ? 'Approuver' : 'Manager'}
                          </button>
                        )}
                        <button
                          onClick={() => handleValidateFee(f.id, 'pay')}
                          disabled={!canManage || busyId === f.id}
                          className="px-2.5 py-1 rounded text-[11px] font-medium bg-secondary border border-border text-foreground hover:bg-secondary/70 disabled:opacity-40 cursor-pointer"
                        >
                          Payer
                        </button>
                        <button
                          onClick={() => handleValidateFee(f.id, 'reject')}
                          disabled={!canManage || busyId === f.id}
                          className="px-2 py-1 rounded text-[11px] text-rose-400 hover:bg-rose-500/15 disabled:opacity-40 cursor-pointer"
                        >
                          Rejeter
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">{f.validatedBy || '—'}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add Fee Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowAdd(false)}>
          <form onSubmit={handleCreateFee} onClick={(e) => e.stopPropagation()} className="bg-card border border-border rounded-xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Saisir une facture / note de frais contentieux</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-muted-foreground cursor-pointer"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-muted-foreground block mb-1">Dossier contentieux</label>
                <select value={fCaseId} onChange={(e) => setFCaseId(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground">
                  {cases.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.debtor?.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Catégorie de frais</label>
                <select value={fCat} onChange={(e) => setFCat(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground">
                  {Object.entries(FEE_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="text-muted-foreground block mb-1">Libellé de l’acte / prestation</label>
                <input required value={fDesc} onChange={(e) => setFDesc(e.target.value)} placeholder="Ex : Signification commandement préalable à saisie" className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Auxiliaire / Bénéficiaire</label>
                <input required value={fAux} onChange={(e) => setFAux(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Référence facture</label>
                <input required value={fRef} onChange={(e) => setFRef(e.target.value)} placeholder="Ex : NOTE-HJ-2026-510" className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Montant (TND)</label>
                <input type="number" step="0.001" required value={fAmt} onChange={(e) => setFAmt(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground tabular-nums" />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 cursor-pointer text-foreground">
                  <input type="checkbox" checked={fRepeatable} onChange={(e) => setFRepeatable(e.target.checked)} />
                  Frais répétible (imputable au débiteur)
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-2 text-xs text-muted-foreground cursor-pointer">Annuler</button>
              <button type="submit" disabled={busyId === 'create'} className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground cursor-pointer">
                Soumettre au contrôle IA
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
