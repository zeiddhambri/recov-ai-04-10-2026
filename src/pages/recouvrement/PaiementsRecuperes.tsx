import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CheckCircle2, Plus, Download, FileText, Sparkles, AlertTriangle,
  Clock, XCircle, Check, X, Loader2, Printer
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';

type PaymentFilter = 'all' | 'reconciled' | 'pending_validation' | 'partial' | 'rejected';

const statusMeta: Record<string, { label: string; badge: string }> = {
  reconciled: { label: 'Rapproché', badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  pending_validation: { label: 'À valider', badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  partial: { label: 'Paiement partiel', badge: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30' },
  rejected: { label: 'Rejet / Impayé technique', badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30' },
};

const roundMillimes = (n: number) => Math.round(n * 1000) / 1000;

export default function PaiementsRecuperes() {
  const [payments, setPayments] = useState<any[]>([]);
  const [dossiers, setDossiers] = useState<any[]>([]);
  const [kpis, setKpis] = useState({
    totalToday: 0,
    totalMonth: 0,
    totalRecoveredAll: 0,
    recoveryRate: 0,
    avgDaysToRecover: 0,
    iaTotal: 0,
    manualTotal: 0,
    iaSharePct: 0,
    actionRequiredCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<PaymentFilter>('all');
  const [actingId, setActingId] = useState<string | null>(null);

  // Create Payment Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedDossierId, setSelectedDossierId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payChannel, setPayChannel] = useState('Virement BCT');
  const [bankRef, setBankRef] = useState('');
  const [attribution, setAttribution] = useState<'ia' | 'manual'>('ia');
  const [reconcileImmediately, setReconcileImmediately] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Receipt / Quittance Modal
  const [receiptPayment, setReceiptPayment] = useState<any | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, dRes] = await Promise.all([
        api.recouvrement.getPayments(),
        api.dossiers.getAll(),
      ]);
      setPayments(pRes.data || []);
      if (pRes.kpis) setKpis(pRes.kpis);
      const eligible = (dRes.data || []).filter((d: any) => d.status !== 'paye');
      setDossiers(eligible);
      setSelectedDossierId((prev) => {
        if (prev && eligible.some((d: any) => String(d.id) === prev)) return prev;
        return eligible.length > 0 ? String(eligible[0].id) : '';
      });
    } catch (e: any) {
      toast({ title: 'Erreur chargement paiements', description: e?.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(
    () => (filter === 'all' ? payments : payments.filter((p) => p.status === filter)),
    [payments, filter]
  );

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: payments.length, reconciled: 0, pending_validation: 0, partial: 0, rejected: 0 };
    for (const p of payments) c[p.status] = (c[p.status] || 0) + 1;
    return c;
  }, [payments]);

  // Live preview of waterfall accounting imputation: Fees -> Interest -> Principal
  const selectedDossier = dossiers.find((d) => String(d.id) === selectedDossierId);
  const remainingBefore = selectedDossier
    ? roundMillimes(Math.max(0, (Number(selectedDossier.amount) || 0) - (Number(selectedDossier.recovered_amount) || 0)))
    : 0;
  const parsedAmount = roundMillimes(Math.max(0, Number(payAmount) || 0));
  const previewImputation = useMemo(() => {
    if (!selectedDossier || parsedAmount <= 0) return { fees: 0, interest: 0, principal: 0, remainingAfter: remainingBefore };
    const estFees = roundMillimes(Math.min(450, (Number(selectedDossier.amount) || 0) * 0.015));
    const estInterest = roundMillimes((Number(selectedDossier.amount) || 0) * 0.055);
    const fees = roundMillimes(Math.min(parsedAmount, estFees));
    const afterFees = roundMillimes(parsedAmount - fees);
    const interest = roundMillimes(Math.min(afterFees, estInterest));
    const principal = roundMillimes(Math.max(0, afterFees - interest));
    const remainingAfter = roundMillimes(Math.max(0, remainingBefore - parsedAmount));
    return { fees, interest, principal, remainingAfter };
  }, [selectedDossier, parsedAmount, remainingBefore]);

  const handleCreatePayment = async () => {
    if (!selectedDossierId || parsedAmount <= 0) {
      toast({ title: 'Montant invalide', description: 'Veuillez saisir un montant strictement supérieur à 0.', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      const created = await api.recouvrement.createPayment({
        dossierId: selectedDossierId,
        amount: parsedAmount,
        channel: payChannel,
        bankRef: bankRef || undefined,
        attribution,
        status: reconcileImmediately ? 'reconciled' : 'pending_validation',
      });
      toast({
        title: reconcileImmediately ? 'Paiement rapproché & imputé' : 'Paiement enregistré (À valider)',
        description:
          created.remainingBalanceAfter <= 0 && reconcileImmediately
            ? `Solde à 0.000 TND — Dossier ${created.clientCode} automatiquement clôturé (Payé).`
            : `Quittance ${created.receiptNumber} générée.`,
      });
      setCreateOpen(false);
      setPayAmount('');
      setBankRef('');
      await loadData();
    } catch (e: any) {
      toast({ title: 'Erreur encaissement', description: e?.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReconcile = async (id: string, action: 'validate' | 'reject') => {
    setActingId(id);
    try {
      await api.recouvrement.reconcilePayment(
        id,
        action,
        action === 'reject' ? 'Rejet bancaire / Impayé signalé lors du rapprochement' : undefined
      );
      toast({
        title: action === 'validate' ? 'Paiement rapproché' : 'Rejet signalé',
        description:
          action === 'validate'
            ? 'Imputation comptable appliquée et solde dossier mis à jour.'
            : 'Incident enregistré — alerte maintenue pour traitement urgent.',
      });
      await loadData();
    } catch (e: any) {
      toast({ title: 'Erreur rapprochement', description: e?.message, variant: 'destructive' });
    } finally {
      setActingId(null);
    }
  };

  const handleExportCsv = async () => {
    try {
      const csvText = await api.recouvrement.exportPaymentsCsv();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `recovai-paiements-comptables-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast({ title: 'Export comptable téléchargé', description: 'Fichier CSV compatible Excel (UTF-8 BOM) avec ventilation Frais / Intérêts / Principal.' });
    } catch (e: any) {
      toast({ title: 'Erreur export', description: e?.message, variant: 'destructive' });
    }
  };

  const handleDownloadReceipt = (p: any) => {
    const content = [
      'RECOVAI — QUITTANCE / RECU DE PAIEMENT OFFICIEL',
      `Numéro de quittance : ${p.receiptNumber}`,
      `Date d'encaissement : ${(p.paidAt || '').slice(0, 16).replace('T', ' ')}`,
      `Dossier : ${p.clientCode} — ${p.debtorName}`,
      `Institution : ${p.institution || 'Portefeuille RecovAI'}`,
      `Canal / Référence : ${p.channel} (${p.bankRef || '—'})`,
      `Montant encaissé : ${Number(p.amount).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
      'Imputation comptable :',
      `  - Frais de recouvrement : ${Number(p.allocation?.fees || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
      `  - Intérêts & pénalités  : ${Number(p.allocation?.interest || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
      `  - Principal amorti      : ${Number(p.allocation?.principal || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
      `Solde résiduel après imputation : ${Number(p.remainingBalanceAfter || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
      `Statut rapprochement : ${statusMeta[p.status]?.label || p.status}`,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${p.receiptNumber || p.id}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="text-emerald-500 shrink-0" size={24} />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Paiements récupérés & Rapprochement
            </h1>
            {kpis.actionRequiredCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-600 text-white tabular-nums">
                {kpis.actionRequiredCount} action(s) requise(s)
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Réconciliation bancaire, imputation comptable (Frais → Intérêts → Principal), attribution IA et quittances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download size={14} /> Export comptable (CSV/Excel)
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
          >
            <Plus size={15} /> Enregistrer un encaissement
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400">Encaissé Jour / Mois</span>
          <p className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {kpis.totalToday.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} <span className="text-xs font-normal">TND</span>
          </p>
          <p className="text-[11px] font-mono text-slate-500">
            Mois : {kpis.totalMonth.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400">Taux de recouvrement actif</span>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">{kpis.recoveryRate}%</p>
          <p className="text-[11px] text-slate-500 font-mono">
            Total rapproché : {kpis.totalRecoveredAll.toLocaleString('fr-TN')} TND
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400">Délai moyen d’encaissement</span>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">{kpis.avgDaysToRecover} jours</p>
          <p className="text-[11px] text-slate-500">Entre prise en charge et règlement</p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Sparkles size={12} className="text-violet-500" /> Attribution IA vs Manuel
            </span>
            <span className="font-mono font-bold text-violet-600 dark:text-violet-400">{kpis.iaSharePct}% IA</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
            <div className="h-full bg-violet-500" style={{ width: `${kpis.iaSharePct}%` }} />
            <div className="h-full bg-blue-500" style={{ width: `${Math.max(0, 100 - kpis.iaSharePct)}%` }} />
          </div>
          <div className="flex justify-between text-[10px] font-mono text-slate-500">
            <span>IA : {kpis.iaTotal.toLocaleString('fr-TN')} TND</span>
            <span>Manuel : {kpis.manualTotal.toLocaleString('fr-TN')} TND</span>
          </div>
        </div>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {([
          { id: 'all', label: `Tout (${counts.all})` },
          { id: 'pending_validation', label: `À valider (${counts.pending_validation})` },
          { id: 'rejected', label: `Rejet / Impayé (${counts.rejected})` },
          { id: 'reconciled', label: `Rapproché (${counts.reconciled})` },
          { id: 'partial', label: `Paiement partiel (${counts.partial})` },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id)}
            className={cn(
              'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              filter === tab.id
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Ledger Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-500">Chargement du journal d’encaissements...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Aucun paiement dans ce filtre.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                <tr>
                  <th className="p-3.5">Quittance / Dossier</th>
                  <th className="p-3.5">Canal & Réf.</th>
                  <th className="p-3.5 text-right">Montant encaissé</th>
                  <th className="p-3.5">Imputation (Frais / Int. / Princ.)</th>
                  <th className="p-3.5">Attribution</th>
                  <th className="p-3.5">Statut</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filtered.map((p) => {
                  const st = statusMeta[p.status] || statusMeta.pending_validation;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3.5">
                        <span className="font-mono text-[11px] text-slate-500 block">{p.receiptNumber} · {p.clientCode}</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">{p.debtorName}</span>
                        {p.rejectionReason && (
                          <span className="block text-[11px] text-rose-500 mt-0.5">{p.rejectionReason}</span>
                        )}
                      </td>
                      <td className="p-3.5">
                        <span className="font-medium text-slate-800 dark:text-slate-200 block">{p.channel}</span>
                        <span className="font-mono text-[11px] text-slate-500">{p.bankRef}</span>
                      </td>
                      <td className="p-3.5 text-right">
                        <span className="font-mono font-bold tabular-nums text-sm text-slate-900 dark:text-white block">
                          {Number(p.amount).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          Reste : {Number(p.remainingBalanceAfter || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND
                        </span>
                      </td>
                      <td className="p-3.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        <div>Frais : {Number(p.allocation?.fees || 0).toFixed(3)}</div>
                        <div>Int. : {Number(p.allocation?.interest || 0).toFixed(3)}</div>
                        <div className="font-semibold text-slate-900 dark:text-white">Princ. : {Number(p.allocation?.principal || 0).toFixed(3)}</div>
                      </td>
                      <td className="p-3.5">
                        {p.attribution === 'ia' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30">
                            <Sparkles size={11} /> Action IA
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            Manuelle
                          </span>
                        )}
                        <span className="block text-[10px] text-slate-500 mt-0.5 max-w-[160px] truncate">{p.attributionDetail}</span>
                      </td>
                      <td className="p-3.5">
                        <span className={cn('inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap', st.badge)}>
                          {st.label}
                        </span>
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {(p.status === 'pending_validation' || p.status === 'rejected') && (
                            <button
                              disabled={actingId === p.id}
                              onClick={() => handleReconcile(p.id, 'validate')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                            >
                              <Check size={12} /> Valider
                            </button>
                          )}
                          {p.status === 'pending_validation' && (
                            <button
                              disabled={actingId === p.id}
                              onClick={() => handleReconcile(p.id, 'reject')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <XCircle size={12} /> Rejet
                            </button>
                          )}
                          <button
                            onClick={() => setReceiptPayment(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <FileText size={12} /> Quittance
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Payment Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Enregistrer un encaissement</h3>
              <button onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-slate-200 cursor-pointer"><X size={18} /></button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Dossier à imputer</label>
              <select
                value={selectedDossierId}
                onChange={(e) => setSelectedDossierId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              >
                {dossiers.map((d) => {
                  const rem = roundMillimes(Math.max(0, (Number(d.amount) || 0) - (Number(d.recovered_amount) || 0)));
                  return (
                    <option key={d.id} value={String(d.id)}>
                      {d.client_code} — {d.debtor_name} (Reste : {rem.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND)
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Montant (TND)</label>
                <input
                  type="number"
                  step="0.001"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder={`Max ${remainingBefore.toFixed(3)}`}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Canal d’encaissement</label>
                <select
                  value={payChannel}
                  onChange={(e) => setPayChannel(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option>Virement BCT</option>
                  <option>Virement SWIFT</option>
                  <option>Chèque compensé</option>
                  <option>Prélèvement / Traite</option>
                  <option>Espèces / Caisse agence</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Référence bancaire</label>
                <input
                  type="text"
                  value={bankRef}
                  onChange={(e) => setBankRef(e.target.value)}
                  placeholder="Ex: VIR-2026-9910"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Attribution</label>
                <select
                  value={attribution}
                  onChange={(e) => setAttribution(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="ia">Attribué aux actions IA</option>
                  <option value="manual">Action manuelle gestionnaire</option>
                </select>
              </div>
            </div>

            {/* Live Waterfall Imputation Preview */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 text-xs space-y-1.5">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                Ventilation comptable automatique (Frais → Intérêts → Principal) :
              </p>
              <div className="grid grid-cols-4 gap-2 font-mono">
                <div><span className="text-[10px] text-slate-500 block">Frais</span>{previewImputation.fees.toFixed(3)}</div>
                <div><span className="text-[10px] text-slate-500 block">Intérêts</span>{previewImputation.interest.toFixed(3)}</div>
                <div><span className="text-[10px] text-slate-500 block">Principal</span>{previewImputation.principal.toFixed(3)}</div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Solde résiduel</span>
                  <span className={previewImputation.remainingAfter === 0 && parsedAmount > 0 ? 'text-emerald-500 font-bold' : ''}>
                    {previewImputation.remainingAfter.toFixed(3)}
                  </span>
                </div>
              </div>
              {previewImputation.remainingAfter === 0 && parsedAmount > 0 && (
                <p className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  ✓ Solde ramené à zéro : le dossier sera automatiquement clôturé (Payé).
                </p>
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={reconcileImmediately}
                onChange={(e) => setReconcileImmediately(e.target.checked)}
              />
              Rapprocher immédiatement (décocher pour placer en file « À valider »)
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setCreateOpen(false)} className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                Annuler
              </button>
              <button
                disabled={submitting}
                onClick={handleCreatePayment}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
              >
                {submitting ? 'Enregistrement...' : 'Valider l’encaissement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Official Receipt / Quittance Modal */}
      {receiptPayment && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <p className="text-[11px] font-mono uppercase text-slate-500">Quittance de paiement</p>
                <h3 className="text-base font-bold text-slate-900 dark:text-white font-mono">{receiptPayment.receiptNumber}</h3>
              </div>
              <button onClick={() => setReceiptPayment(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer"><X size={18} /></button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">Débiteur :</span><span className="font-bold text-slate-900 dark:text-white">{receiptPayment.debtorName}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Réf. Dossier :</span><span className="font-mono">{receiptPayment.clientCode}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Canal / Réf. bancaire :</span><span className="font-mono">{receiptPayment.channel} · {receiptPayment.bankRef}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Montant encaissé :</span><span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{Number(receiptPayment.amount).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND</span></div>
              <div className="border-t border-slate-200 dark:border-slate-800 pt-2 space-y-1 font-mono text-[11px]">
                <div className="flex justify-between"><span className="text-slate-500">Imputation Frais :</span><span>{Number(receiptPayment.allocation?.fees || 0).toFixed(3)} TND</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Imputation Intérêts :</span><span>{Number(receiptPayment.allocation?.interest || 0).toFixed(3)} TND</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Imputation Principal :</span><span>{Number(receiptPayment.allocation?.principal || 0).toFixed(3)} TND</span></div>
                <div className="flex justify-between font-bold pt-1"><span className="text-slate-500">Solde restant dû :</span><span>{Number(receiptPayment.remainingBalanceAfter || 0).toFixed(3)} TND</span></div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Printer size={13} /> Imprimer
              </button>
              <button
                onClick={() => handleDownloadReceipt(receiptPayment)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 cursor-pointer"
              >
                <Download size={13} /> Télécharger quittance
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
