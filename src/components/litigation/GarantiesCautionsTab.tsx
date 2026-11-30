import { useState, useMemo } from 'react';
import {
  Shield, Lock, Unlock, AlertTriangle, CheckCircle2, Gavel, PhoneCall,
  CircleDollarSign, Plus, X
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { LitigationTabProps, fmtTnd, fmtDate } from './types';

const GUARANTEE_KINDS: Record<string, string> = {
  hypotheque: 'Hypothèque immobilière',
  nantissement_fdc: 'Nantissement fonds de commerce / stock',
  nantissement_materiel: 'Nantissement matériel / réserve propriété',
  gage_vehicule: 'Gage véhicule',
  nantissement_compte: 'Nantissement compte / dépôt',
  caution_personnelle: 'Caution personnelle & solidaire',
  garantie_premiere_demande: 'Garantie à première demande',
};

export default function GarantiesCautionsTab({ workspace, onRefresh, canManage }: LitigationTabProps) {
  const { guarantees, cases } = workspace;

  const [caseFilter, setCaseFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [realizeTarget, setRealizeTarget] = useState<any | null>(null);
  const [proceedsAmt, setProceedsAmt] = useState<string>('');
  const [showAdd, setShowAdd] = useState<boolean>(false);

  // Add guarantee form
  const [gCaseId, setGCaseId] = useState<string>(cases[0]?.id || '');
  const [gKind, setGKind] = useState<string>('hypotheque');
  const [gTitle, setGTitle] = useState<string>('');
  const [gRank, setGRank] = useState<string>('1er rang CPF');
  const [gGuarantor, setGGuarantor] = useState<string>('');
  const [gExpiry, setGExpiry] = useState<string>('2030-12-31');
  const [gValue, setGValue] = useState<string>('120000');

  const filtered = useMemo(() => {
    return guarantees.filter((g) => (caseFilter === 'all' ? true : g.litigationCaseId === caseFilter));
  }, [guarantees, caseFilter]);

  const totalCovered = useMemo(
    () => filtered.reduce((s, g) => s + (Number(g.estimatedValueTnd) || 0), 0),
    [filtered]
  );
  const expiringCount = useMemo(() => filtered.filter((g) => g.isExpiringSoon).length, [filtered]);

  const handleCallGuarantor = async (id: string) => {
    setBusyId(id);
    try {
      await api.contentieux.callGuarantor(id);
      toast({ title: 'Caution solidaire appelée en paiement', description: 'Mise en demeure caution journalisée.' });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSeize = async (id: string) => {
    setBusyId(id);
    try {
      await api.contentieux.seizeGuarantee(id);
      toast({ title: 'Saisie de sûreté engagée', description: 'Dossier basculé en phase Exécution forcée / Saisies.' });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRealize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!realizeTarget || !Number(proceedsAmt)) return;
    setBusyId(realizeTarget.id);
    try {
      const res = await api.contentieux.realizeGuarantee(realizeTarget.id, {
        proceedsAmountTnd: Number(proceedsAmt),
      });
      toast({
        title: 'Produit de réalisation affecté à la créance',
        description: `Nouveau solde net : ${fmtTnd(res.financials?.netBalance)}. Paiements & KPIs mis à jour.`,
      });
      setRealizeTarget(null);
      setProceedsAmt('');
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur affectation', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRelease = async (g: any) => {
    setBusyId(g.id);
    try {
      await api.contentieux.releaseGuarantee(g.id);
      toast({ title: 'Mainlevée totale accordée', description: `${g.id} levée suite à apurement complet du dossier.` });
      await onRefresh();
    } catch (e: any) {
      toast({
        title: 'Mainlevée strictement bloquée',
        description: e?.message || 'Le solde créance doit être exactement à 0,000 TND.',
        variant: 'destructive',
      });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateGuarantee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gCaseId || !gTitle.trim() || !gGuarantor.trim()) return;
    setBusyId('create');
    try {
      await api.contentieux.createGuarantee({
        litigationCaseId: gCaseId,
        kind: gKind,
        title: gTitle.trim(),
        rankOrScope: gRank,
        guarantorName: gGuarantor.trim(),
        expiryDate: gExpiry,
        estimatedValueTnd: Number(gValue),
      });
      toast({ title: 'Garantie inscrite au registre des sûretés' });
      setShowAdd(false);
      setGTitle('');
      setGGuarantor('');
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur inscription', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={caseFilter}
            onChange={(e) => setCaseFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
          >
            <option value="all">Tous les dossiers ({guarantees.length} sûretés)</option>
            {cases.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.debtor?.name}</option>)}
          </select>

          <div className="text-xs text-muted-foreground tabular-nums">
            Assiette totale : <span className="font-semibold text-foreground">{fmtTnd(totalCovered)}</span>
            {expiringCount > 0 && (
              <span className="text-amber-400 ml-3 font-medium">
                {expiringCount} renouvellement(s) proche(s)
              </span>
            )}
          </div>
        </div>

        <button
          onClick={() => setShowAdd(true)}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground cursor-pointer"
        >
          <Plus size={14} /> Inscrire sûreté / caution
        </button>
      </div>

      {/* Guarantee Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filtered.length === 0 && (
          <div className="lg:col-span-2 bg-card border border-border rounded-xl p-8 text-center text-xs text-muted-foreground">
            Aucune garantie enregistrée pour ce filtre.
          </div>
        )}
        {filtered.map((g) => (
          <div key={g.id} className="bg-card border border-border rounded-xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-mono text-muted-foreground">
                  {g.id} · {g.litigationCaseId} · {GUARANTEE_KINDS[g.kind] || g.kind}
                </div>
                <h4 className="text-sm font-semibold text-foreground mt-0.5">{g.title}</h4>
                <div className="text-xs text-muted-foreground mt-0.5">
                  Garant / Titulaire : <span className="text-foreground">{g.guarantorName}</span> · {g.rankOrScope} · N° {g.registrationNumber}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-semibold text-foreground tabular-nums">{fmtTnd(g.estimatedValueTnd)}</div>
                <div className={cn(
                  'text-[11px] font-medium mt-0.5',
                  g.status === 'mainlevee_accordee'
                    ? 'text-emerald-400'
                    : g.status === 'mainlevee_bloquee'
                    ? 'text-rose-400'
                    : 'text-sky-400'
                )}>
                  {g.status === 'mainlevee_accordee'
                    ? 'Mainlevée accordée'
                    : g.status === 'mainlevee_bloquee'
                    ? 'Mainlevée bloquée'
                    : g.status === 'realisee'
                    ? 'Réalisée'
                    : g.status === 'saisie_en_cours'
                    ? 'Saisie en cours'
                    : g.status === 'appel_caution'
                    ? 'Caution appelée'
                    : 'Active'}
                </div>
              </div>
            </div>

            {/* Certified Coverage & Balance Metrics */}
            <div className="grid grid-cols-3 gap-3 bg-secondary/35 border border-border rounded-lg p-3 text-xs tabular-nums">
              <div>
                <span className="text-muted-foreground block">Solde créance lié</span>
                <span className="font-semibold text-foreground">{fmtTnd(g.claimBalanceSnapshot)}</span>
              </div>
              <div>
                <span className="text-muted-foreground block">Ratio LTV / Couverture</span>
                <span className="font-semibold text-emerald-400">{g.ltvPct}% LTV · {g.coveragePct}% couv.</span>
              </div>
              <div>
                <span className="text-muted-foreground block">Validité / Renouvellement</span>
                <span className={g.isExpiringSoon ? 'font-semibold text-amber-400' : 'text-foreground'}>
                  {fmtDate(g.expiryDate)}
                </span>
              </div>
            </div>

            {g.realizedProceedsTnd > 0 && (
              <div className="text-xs text-emerald-400 tabular-nums">
                Produit déjà réalisé et affecté : {fmtTnd(g.realizedProceedsTnd)}
              </div>
            )}

            {/* Strict Mainlevée Lock Indicator */}
            {!g.canRelease && g.status !== 'mainlevee_accordee' && (
              <div className="bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2 text-[11px] text-rose-200 flex items-center gap-2">
                <Lock size={13} className="text-rose-400 shrink-0" />
                <span>{g.releaseBlockReason}</span>
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
              <div className="flex flex-wrap items-center gap-2">
                {(g.kind === 'caution_personnelle' || g.kind === 'garantie_premiere_demande') && g.status !== 'mainlevee_accordee' && (
                  <button
                    onClick={() => handleCallGuarantor(g.id)}
                    disabled={busyId === g.id}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-amber-500/15 border border-amber-500/30 text-amber-200 cursor-pointer"
                  >
                    <PhoneCall size={12} /> Appeler caution
                  </button>
                )}
                {g.status !== 'mainlevee_accordee' && (
                  <>
                    <button
                      onClick={() => handleSeize(g.id)}
                      disabled={busyId === g.id}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-secondary border border-border text-foreground hover:bg-secondary/70 cursor-pointer"
                    >
                      <Gavel size={12} /> Saisie / Vente
                    </button>
                    <button
                      onClick={() => {
                        setRealizeTarget(g);
                        setProceedsAmt(String(Math.min(g.estimatedValueTnd, g.claimBalanceSnapshot || g.estimatedValueTnd)));
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 cursor-pointer"
                    >
                      <CircleDollarSign size={12} /> Affecter produit
                    </button>
                  </>
                )}
              </div>

              {g.status !== 'mainlevee_accordee' && (
                <button
                  onClick={() => handleRelease(g)}
                  disabled={!canManage || busyId === g.id}
                  title={!g.canRelease ? 'Bloquée tant que solde > 0 TND' : 'Accorder la mainlevée'}
                  className={cn(
                    'flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-45',
                    g.canRelease
                      ? 'bg-emerald-600 border-emerald-500 text-white hover:bg-emerald-500'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  )}
                >
                  {g.canRelease ? <Unlock size={12} /> : <Lock size={12} />}
                  {canManage ? 'Mainlevée' : 'Manager requis'}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Realize Guarantee Proceeds Modal */}
      {realizeTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setRealizeTarget(null)}>
          <form onSubmit={handleRealize} onClick={(e) => e.stopPropagation()} className="bg-card border border-border rounded-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Affecter le produit de réalisation ({realizeTarget.id})</h3>
              <button type="button" onClick={() => setRealizeTarget(null)} className="text-muted-foreground cursor-pointer"><X size={16} /></button>
            </div>
            <div className="text-xs text-muted-foreground">
              Dossier {realizeTarget.litigationCaseId} — Solde net actuel : <span className="font-semibold text-foreground tabular-nums">{fmtTnd(realizeTarget.claimBalanceSnapshot)}</span>
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Montant encaissé net (TND)</label>
              <input
                type="number"
                step="0.001"
                required
                value={proceedsAmt}
                onChange={(e) => setProceedsAmt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button type="button" onClick={() => setRealizeTarget(null)} className="px-3 py-2 text-xs text-muted-foreground cursor-pointer">Annuler</button>
              <button type="submit" disabled={busyId === realizeTarget.id} className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white cursor-pointer">
                Imputer sur la créance
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Guarantee Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowAdd(false)}>
          <form onSubmit={handleCreateGuarantee} onClick={(e) => e.stopPropagation()} className="bg-card border border-border rounded-xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Inscrire une nouvelle garantie / caution</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-muted-foreground cursor-pointer"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-muted-foreground block mb-1">Dossier contentieux</label>
                <select value={gCaseId} onChange={(e) => setGCaseId(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground">
                  {cases.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.debtor?.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Nature de la sûreté</label>
                <select value={gKind} onChange={(e) => setGKind(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground">
                  {Object.entries(GUARANTEE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="text-muted-foreground block mb-1">Désignation précise</label>
                <input required value={gTitle} onChange={(e) => setGTitle(e.target.value)} placeholder="Ex : Hypothèque 1er rang TF 99210 Ariana" className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Garant / Titulaire</label>
                <input required value={gGuarantor} onChange={(e) => setGGuarantor(e.target.value)} placeholder="Nom complet" className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Rang / Portée</label>
                <input value={gRank} onChange={(e) => setGRank(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Valeur estimée (TND)</label>
                <input type="number" step="0.001" required value={gValue} onChange={(e) => setGValue(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground tabular-nums" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Date d’expiration / renouvellement</label>
                <input type="date" required value={gExpiry} onChange={(e) => setGExpiry(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-2 text-xs text-muted-foreground cursor-pointer">Annuler</button>
              <button type="submit" disabled={busyId === 'create'} className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground cursor-pointer">Enregistrer sûreté</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
