import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Award, Download, Printer, Sliders, Sparkles, AlertTriangle,
  CheckCircle2, Clock, ShieldAlert, TrendingUp, RefreshCw, Check,
  Calculator, UserCheck, Eye
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend
} from 'recharts';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';

type ActiveTab = 'team' | 'statement' | 'simulator' | 'ai_anomalies';
type PeriodKey = 'day' | 'week' | 'month' | 'quarter' | 'year';
type RoleTypeKey = 'amiable' | 'terrain' | 'contentieux' | 'superviseur';

const PERIOD_OPTIONS: Array<{ id: PeriodKey; label: string }> = [
  { id: 'day', label: 'Jour' },
  { id: 'week', label: 'Semaine' },
  { id: 'month', label: 'Mois' },
  { id: 'quarter', label: 'Trimestre' },
  { id: 'year', label: 'Année' },
];

const ROLE_LABELS: Record<string, string> = {
  all: 'Tous les profils',
  amiable: 'Chargés Amiable',
  terrain: 'Agents Terrain',
  contentieux: 'Précontentieux & Contentieux',
  superviseur: 'Superviseurs & Dir. Juridique',
};

const fmtTnd = (v: number) =>
  `${Number(v || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} TND`;

const fmtShortTnd = (v: number) =>
  `${Number(v || 0).toLocaleString('fr-TN', { maximumFractionDigits: 0 })} TND`;

export default function KpisIncentives() {
  const { role: userRole } = useAuth();
  const canManage = userRole === 'admin' || userRole === 'manager';

  const [activeTab, setActiveTab] = useState<ActiveTab>('team');
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [roleType, setRoleType] = useState<string>('all');
  const [portfolio, setPortfolio] = useState<string>('all');
  const [dpdBucket, setDpdBucket] = useState<string>('all');

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<any>(null);

  // Selected collaborator for Statement / AI Coaching
  const [selectedStakeholderId, setSelectedStakeholderId] = useState<string>('');
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [approvalComment, setApprovalComment] = useState<string>('');

  // Simulator & Rules Editor state
  const [simRole, setSimRole] = useState<RoleTypeKey>('amiable');
  const [draftRule, setDraftRule] = useState<any>(null);
  const [targetScalePct, setTargetScalePct] = useState<number>(100);
  const [simulating, setSimulating] = useState<boolean>(false);
  const [savingRules, setSavingRules] = useState<boolean>(false);
  const [simResult, setSimResult] = useState<any>(null);

  // AI Coach & Anomalies state
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiResult, setAiResult] = useState<any>(null);
  const [reviewedAnomalies, setReviewedAnomalies] = useState<Record<string, 'confirmed' | 'dismissed'>>({});

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.incentives.getDashboard({
        period,
        roleType,
        portfolio,
        dpdBucket,
      });
      setDashboard(data);
      const cards = data?.scorecards || [];
      setSelectedStakeholderId((prev) => {
        if (prev && cards.some((c: any) => c.stakeholderId === prev)) return prev;
        return cards[0]?.stakeholderId || '';
      });
      if (data?.rulesByRole?.[simRole]) {
        setDraftRule((prev: any) => prev || structuredClone(data.rulesByRole[simRole]));
      }
    } catch (e: any) {
      const msg = e?.message || 'Erreur lors du chargement des KPIs et incentives.';
      setError(msg);
      toast({ title: 'Erreur chargement KPIs & Incentives', description: msg, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [period, roleType, portfolio, dpdBucket, simRole]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const handler = () => loadDashboard();
    window.addEventListener('recovai:recouvrement-updated', handler);
    return () => window.removeEventListener('recovai:recouvrement-updated', handler);
  }, [loadDashboard]);

  useEffect(() => {
    if (dashboard?.rulesByRole?.[simRole]) {
      setDraftRule(structuredClone(dashboard.rulesByRole[simRole]));
      setSimResult(null);
    }
  }, [simRole, dashboard?.rulesByRole]);

  const scorecards: any[] = useMemo(() => dashboard?.scorecards || [], [dashboard?.scorecards]);
  const summary = dashboard?.summary || {
    totalAcquiredRecoveredNet: 0,
    totalProvisionalRecoveredNet: 0,
    totalOperationalTarget: 0,
    globalAttainmentPct: 0,
    totalAcquiredPayrollTnd: 0,
    totalProvisionalPayrollTnd: 0,
    totalMalusTnd: 0,
    globalRejectionRatePct: 0,
    globalAvgDso: 0,
    globalPtpConversionPct: 0,
    anomaliesCount: 0,
  };
  const byStageSummary: any[] = dashboard?.byStageSummary || [];
  const anomalies: any[] = dashboard?.anomalies || [];

  const selectedCard = useMemo(
    () => scorecards.find((c) => c.stakeholderId === selectedStakeholderId) || scorecards[0] || null,
    [scorecards, selectedStakeholderId]
  );

  const chartData = useMemo(
    () =>
      scorecards.map((c) => ({
        name: c.name.split(' ')[0],
        Acquis: Number(c.incentive.acquiredTotalTnd.toFixed(2)),
        Provisionnel: Number(c.incentive.provisionalTotalTnd.toFixed(2)),
        Malus: Number(c.incentive.malusDeductionTnd.toFixed(2)),
      })),
    [scorecards]
  );

  const handleOpenStatement = (stakeholderId: string) => {
    setSelectedStakeholderId(stakeholderId);
    setActiveTab('statement');
  };

  const handleApproveStatement = async (stakeholderId: string) => {
    if (!canManage) return;
    setApprovingId(stakeholderId);
    try {
      await api.incentives.approveStatement(stakeholderId, period, approvalComment || undefined);
      toast({
        title: 'Décompte approuvé',
        description: 'Le relevé de prime validée a été figé et journalisé dans le registre d’audit.',
      });
      setApprovalComment('');
      await loadDashboard();
    } catch (e: any) {
      toast({ title: 'Approbation impossible', description: e?.message, variant: 'destructive' });
    } finally {
      setApprovingId(null);
    }
  };

  const handleSimulate = async () => {
    if (!draftRule) return;
    setSimulating(true);
    try {
      const res = await api.incentives.simulate({
        roleType: simRole,
        rule: draftRule,
        targetScalePct,
        period,
        portfolio,
        dpdBucket,
      });
      setSimResult(res);
      toast({
        title: 'Simulation calculée',
        description: `Impact net sur les primes acquises : ${res.payrollDeltaTnd >= 0 ? '+' : ''}${fmtTnd(res.payrollDeltaTnd)}`,
      });
    } catch (e: any) {
      toast({ title: 'Erreur simulation', description: e?.message, variant: 'destructive' });
    } finally {
      setSimulating(false);
    }
  };

  const handleSaveRules = async () => {
    if (!draftRule || !canManage) return;
    setSavingRules(true);
    try {
      await api.incentives.updateRules(simRole, draftRule);
      toast({
        title: 'Barème enregistré',
        description: `Les nouvelles règles pour le profil ${ROLE_LABELS[simRole] || simRole} sont actives.`,
      });
      setSimResult(null);
      await loadDashboard();
    } catch (e: any) {
      toast({ title: 'Enregistrement refusé', description: e?.message, variant: 'destructive' });
    } finally {
      setSavingRules(false);
    }
  };

  const handleRunAiCoach = async (targetId?: string) => {
    const id = targetId || selectedStakeholderId || scorecards[0]?.stakeholderId;
    if (!id) return;
    setAiLoading(true);
    try {
      const res = await api.incentives.runAiCoach(id, period);
      setAiResult(res);
    } catch (e: any) {
      toast({ title: 'Coaching IA indisponible', description: e?.message, variant: 'destructive' });
    } finally {
      setAiLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'ai_anomalies' && selectedStakeholderId) {
      handleRunAiCoach(selectedStakeholderId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedStakeholderId, period]);

  const handleExportCsv = async () => {
    try {
      const csv = await api.incentives.exportCsv({ period, roleType, portfolio, dpdBucket });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `recovai-kpis-incentives-${period}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast({ title: 'Relevé CSV téléchargé', description: 'Export auditable généré (UTF-8 BOM, compatible Excel).' });
    } catch (e: any) {
      toast({ title: 'Erreur export CSV', description: e?.message, variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Award className="text-amber-500 shrink-0" size={24} />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Pilotage KPIs & Incentives
            </h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Performance opérationnelle et juridique par intervenant, calcul transparent des primes acquises vs provisionnelles et coaching IA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Printer size={13} /> Vue imprimable
          </button>
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 cursor-pointer whitespace-nowrap"
          >
            <Download size={14} /> Exporter relevé CSV
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => setPeriod(opt.id)}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                period === opt.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1 lg:max-w-2xl">
          <select
            aria-label="Filtrer par profil intervenant"
            value={roleType}
            onChange={(e) => setRoleType(e.target.value)}
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            {Object.entries(ROLE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>

          <select
            aria-label="Filtrer par portefeuille"
            value={portfolio}
            onChange={(e) => setPortfolio(e.target.value)}
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            <option value="all">Tous portefeuilles</option>
            <option value="Factoring">Factoring</option>
            <option value="Leasing">Leasing</option>
            <option value="Microfinance">Microfinance</option>
            <option value="Contentieux">Contentieux</option>
          </select>

          <select
            aria-label="Filtrer par ancienneté DPD"
            value={dpdBucket}
            onChange={(e) => setDpdBucket(e.target.value)}
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            <option value="all">Toutes anciennetés (DPD)</option>
            <option value="0-30">0 – 30 jours</option>
            <option value="31-60">31 – 60 jours</option>
            <option value="61-90">61 – 90 jours</option>
            <option value="90+">+90 jours</option>
          </select>
        </div>
      </div>

      {/* 4 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Encaissé net validé</span>
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {summary.globalAttainmentPct}% obj.
            </span>
          </div>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {fmtTnd(summary.totalAcquiredRecoveredNet)}
          </p>
          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
            Objectif : {fmtShortTnd(summary.totalOperationalTarget)} · En attente : {fmtShortTnd(summary.totalProvisionalRecoveredNet)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Primes acquises / à payer</span>
            <CheckCircle2 size={14} className="text-emerald-500" />
          </div>
          <p className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {fmtTnd(summary.totalAcquiredPayrollTnd)}
          </p>
          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
            Paiements rapprochés · Malus déduits : -{fmtTnd(summary.totalMalusTnd)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Primes provisionnelles</span>
            <Clock size={14} className="text-amber-500" />
          </div>
          <p className="text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {fmtTnd(summary.totalProvisionalPayrollTnd)}
          </p>
          <p className="text-[11px] text-slate-500">
            Suspendues jusqu’au rapprochement bancaire définitif
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Qualité, Conversion & DSO</span>
            <ShieldAlert size={14} className={summary.anomaliesCount > 0 ? 'text-rose-500' : 'text-slate-400'} />
          </div>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {summary.globalPtpConversionPct}% PTP · {summary.globalAvgDso}j
          </p>
          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
            Taux rejet : {summary.globalRejectionRatePct}% · {summary.anomaliesCount} alerte(s) vigilance
          </p>
        </div>
      </div>

      {/* Main Module Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {([
          { id: 'team', label: 'Performance & KPIs Équipe', icon: TrendingUp },
          { id: 'statement', label: 'Audit & Décompte Ligne par Ligne', icon: Calculator },
          { id: 'simulator', label: 'Simulateur & Barèmes', icon: Sliders },
          { id: 'ai_anomalies', label: `Coaching IA & Anomalies (${anomalies.length})`, icon: Sparkles },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                activeTab === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              )}
            >
              <Icon size={14} /> {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-600 dark:text-rose-300 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={loadDashboard} className="underline font-semibold cursor-pointer">Réessayer</button>
        </div>
      )}

      {/* TAB 1: TEAM KPIS & OVERVIEW */}
      {activeTab === 'team' && (
        <div className="space-y-6">
          {/* Stage Breakdown & Chart */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Primes acquises vs provisionnelles par intervenant (TND)
                </h2>
                <span className="text-xs text-slate-500">Données temps réel</span>
              </div>
              <div className="h-64 w-full">
                {loading ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">Calcul en cours...</div>
                ) : chartData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">Aucune donnée pour ce filtre.</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#1e293b',
                          borderRadius: '8px',
                          fontSize: '12px',
                          color: '#f8fafc',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="Acquis" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Provisionnel" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Malus" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Ventilation par profil métier
              </h2>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {byStageSummary.map((st) => (
                  <div key={st.roleType} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{st.label}</span>
                      <span className="text-slate-500 font-mono tabular-nums">{st.headcount} collab.</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-emerald-600 dark:text-emerald-400">Acquis : {fmtTnd(st.acquiredIncentive)}</span>
                      <span className="text-amber-600 dark:text-amber-400">Prov. : {fmtTnd(st.provisionalIncentive)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Stakeholder Scorecard Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Tableau de pilotage KPIs & primes par intervenant
              </h2>
              <span className="text-xs text-slate-500 font-mono tabular-nums">{scorecards.length} intervenant(s)</span>
            </div>
            {loading ? (
              <div className="p-10 text-center text-xs text-slate-500">Chargement des indicateurs...</div>
            ) : scorecards.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">Aucun intervenant ne correspond aux filtres actifs.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 text-[11px]">
                    <tr>
                      <th className="p-3.5">Intervenant & Profil</th>
                      <th className="p-3.5 text-right">Encaissé / Objectif</th>
                      <th className="p-3.5 text-right">Atteinte & Pondéré</th>
                      <th className="p-3.5">KPIs Opérationnels / Juridiques</th>
                      <th className="p-3.5">Qualité & Malus</th>
                      <th className="p-3.5 text-right">Prime Provisionnelle</th>
                      <th className="p-3.5 text-right">Prime Acquise</th>
                      <th className="p-3.5 text-right">Audit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {scorecards.map((c) => (
                      <tr key={c.stakeholderId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{c.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {c.roleLabel} · {c.institution || 'Transverse'}
                          </div>
                        </td>
                        <td className="p-3.5 text-right font-mono tabular-nums">
                          <div className="font-bold text-slate-900 dark:text-white">{fmtShortTnd(c.kpis.acquiredRecoveredNet)}</div>
                          <div className="text-[11px] text-slate-500">/ {fmtShortTnd(c.targetAmount)}</div>
                        </td>
                        <td className="p-3.5 text-right font-mono tabular-nums">
                          <div className={cn(
                            'font-bold',
                            c.incentive.tierStatus === 'accelerator'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : c.incentive.tierStatus === 'standard'
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-amber-600 dark:text-amber-400'
                          )}>
                            {c.attainmentPct}%
                          </div>
                          <div className="text-[11px] text-slate-500">Pondéré DPD : {c.kpis.weightedRecoveryRatePct}%</div>
                        </td>
                        <td className="p-3.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {c.roleType === 'terrain' ? (
                            <>
                              <div>Visites conf. : {c.kpis.compliantVisitsRatePct}% ({c.kpis.compliantVisitsCount})</div>
                              <div>Actifs/Adresses : {c.kpis.assetsOrAddressDetectedCount} · DSO : {c.kpis.avgDaysToRecover}j</div>
                            </>
                          ) : c.roleType === 'contentieux' ? (
                            <>
                              <div>Titres exéc. : {c.kpis.executiveTitlesCount} · Garanties : {c.kpis.guaranteesActivatedCount}</div>
                              <div>Succès proc. : {c.kpis.legalSuccessRatePct}% · Transm. : {c.kpis.avgLitigationTransmissionDays}j</div>
                            </>
                          ) : (
                            <>
                              <div>PTP tenues : {c.kpis.ptpConversionRatePct}% ({c.kpis.ptpKeptCount}/{c.kpis.ptpTotalCount})</div>
                              <div>SLA tâches : {c.kpis.slaTaskCompletionRatePct}% · DSO : {c.kpis.avgDaysToRecover}j</div>
                            </>
                          )}
                        </td>
                        <td className="p-3.5 font-mono text-[11px]">
                          <div className={c.kpis.rejectedPaymentsCount > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400'}>
                            Rejets : {c.kpis.rejectionRatePct}% ({c.kpis.rejectedPaymentsCount})
                          </div>
                          <div className="text-slate-500">
                            Ruptures PTP : {c.kpis.brokenPromisesCount} · Coeff : ×{c.kpis.qualityMultiplier}
                          </div>
                        </td>
                        <td className="p-3.5 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400 font-semibold">
                          {fmtTnd(c.incentive.provisionalTotalTnd)}
                        </td>
                        <td className="p-3.5 text-right font-mono tabular-nums">
                          <div className="font-bold text-emerald-600 dark:text-emerald-400">{fmtTnd(c.incentive.acquiredTotalTnd)}</div>
                          <div className="text-[10px] text-slate-500">
                            {c.statement.status === 'approved' ? 'Décompte approuvé' : c.incentive.tierLabel}
                          </div>
                        </td>
                        <td className="p-3.5 text-right">
                          <button
                            onClick={() => handleOpenStatement(c.stakeholderId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                          >
                            <Eye size={12} /> Détail
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: TRANSPARENT LINE-BY-LINE AUDIT & STATEMENT */}
      {activeTab === 'statement' && selectedCard && (
        <div className="space-y-5">
          {/* Collaborator selector & status */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">Collaborateur :</label>
                <select
                  aria-label="Sélectionner un intervenant"
                  value={selectedCard.stakeholderId}
                  onChange={(e) => setSelectedStakeholderId(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100"
                >
                  {scorecards.map((c) => (
                    <option key={c.stakeholderId} value={c.stakeholderId}>
                      {c.name} — {c.roleLabel}
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 pt-1">
                <span>Palier : {selectedCard.incentive.tierLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Atteinte : {selectedCard.attainmentPct}% ({selectedCard.potentialAttainmentPct}% avec provisionnel)</span>
                <span aria-hidden="true">·</span>
                <span>Plafond : {fmtShortTnd(selectedCard.incentive.capAmountTnd)}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedCard.statement.status === 'approved' ? (
                <div className="px-3.5 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5">
                  <UserCheck size={14} />
                  Décompte approuvé par {selectedCard.statement.approvedBy} ({selectedCard.statement.id})
                </div>
              ) : canManage ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={approvalComment}
                    onChange={(e) => setApprovalComment(e.target.value)}
                    placeholder="Note d’approbation (optionnel)"
                    className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <button
                    disabled={approvingId === selectedCard.stakeholderId}
                    onClick={() => handleApproveStatement(selectedCard.stakeholderId)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap"
                  >
                    <Check size={14} />
                    {approvingId === selectedCard.stakeholderId ? 'Validation...' : 'Approuver le décompte'}
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-500">Approbation finale réservée au superviseur / directeur</span>
              )}
            </div>
          </div>

          {/* Waterfall summary of the collaborator's statement */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Commission sur encaissements</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                {fmtTnd(selectedCard.incentive.acquiredCommissionTnd)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                Princ: {fmtShortTnd(selectedCard.kpis.recoveredBreakdown.principal)} · Int/Fr: {fmtShortTnd(selectedCard.kpis.recoveredBreakdown.interest + selectedCard.kpis.recoveredBreakdown.fees)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Primes jalons & activité</div>
              <div className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                +{fmtTnd(selectedCard.incentive.activityBonusTnd)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Visites GPS, titres, garanties, PTP tenues
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Malus qualité / rejets</div>
              <div className="text-lg font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
                -{fmtTnd(selectedCard.incentive.malusDeductionTnd)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {selectedCard.kpis.rejectedPaymentsCount} rejet(s) · {selectedCard.kpis.complianceIncidentsCount} incident(s)
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-950/20 p-4">
              <div className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold">Net Acquis vs Provisionnel</div>
              <div className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                {fmtTnd(selectedCard.incentive.acquiredTotalTnd)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                + {fmtTnd(selectedCard.incentive.provisionalTotalTnd)} en attente
              </div>
            </div>
          </div>

          {/* Line-by-line Payment Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Détail ligne par ligne des encaissements et formules appliquées
              </h3>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {selectedCard.incentive.paymentLines.length} ligne(s)
              </span>
            </div>
            {selectedCard.incentive.paymentLines.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">Aucun encaissement enregistré pour cet intervenant sur la période.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 text-[11px]">
                    <tr>
                      <th className="p-3.5">Dossier / Quittance</th>
                      <th className="p-3.5">Typologie & Pondération</th>
                      <th className="p-3.5 text-right">Montant encaissé</th>
                      <th className="p-3.5">Formule de calcul auditée</th>
                      <th className="p-3.5">Statut prime</th>
                      <th className="p-3.5 text-right">Prime nette</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {selectedCard.incentive.paymentLines.map((line: any) => (
                      <tr key={`${selectedCard.stakeholderId}-${line.paymentId}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{line.debtorName}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {line.clientCode} · {line.receiptNumber} · {line.paidAt}
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{line.typologyLabel}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            Coeff ×{line.typologyWeight.toFixed(2)} · DPD {line.dpd}j ({line.dpdBucket})
                          </div>
                        </td>
                        <td className="p-3.5 text-right font-mono tabular-nums">
                          <div className="font-bold text-slate-900 dark:text-white">{fmtTnd(line.collectedAmount)}</div>
                          <div className="text-[10px] text-slate-500">
                            P:{fmtShortTnd(line.principal)} · I:{fmtShortTnd(line.interest)}
                          </div>
                        </td>
                        <td className="p-3.5 text-[11px] text-slate-600 dark:text-slate-300 max-w-xs">
                          {line.formulaExplanation}
                        </td>
                        <td className="p-3.5">
                          {line.statusBucket === 'acquired' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Acquis / À payer</span>
                          ) : line.statusBucket === 'provisional' ? (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">Provisionnel (En attente)</span>
                          ) : (
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">Rejeté / Malus</span>
                          )}
                        </td>
                        <td className={cn(
                          'p-3.5 text-right font-mono tabular-nums font-bold',
                          line.statusBucket === 'acquired'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : line.statusBucket === 'provisional'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                        )}>
                          {line.netIncentiveTnd >= 0 ? '' : '-'}{fmtTnd(Math.abs(line.netIncentiveTnd))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Activity & Legal Milestone Bonus Table */}
          {selectedCard.incentive.activityLines.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Primes d’activité, jalons juridiques & ajustements conformité
                </h3>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {selectedCard.incentive.activityLines.map((al: any) => (
                  <div key={al.id} className="p-3.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{al.label}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {al.units} unité(s) × {fmtTnd(al.unitBonusTnd)}
                      </div>
                    </div>
                    <div className={cn(
                      'font-mono tabular-nums font-bold',
                      al.statusBucket === 'malus' ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400'
                    )}>
                      {al.totalTnd >= 0 ? '+' : '-'}{fmtTnd(Math.abs(al.totalTnd))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SIMULATOR & RULES CONFIG */}
      {activeTab === 'simulator' && draftRule && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Paramétrage des barèmes & simulateur
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Testez un changement de seuil, taux ou objectif avant de publier le barème.
                </p>
              </div>
              <select
                aria-label="Profil barème"
                value={simRole}
                onChange={(e) => setSimRole(e.target.value as RoleTypeKey)}
                className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-slate-100"
              >
                <option value="amiable">Chargés Amiable</option>
                <option value="terrain">Agents Terrain</option>
                <option value="contentieux">Précontentieux & Contentieux</option>
                <option value="superviseur">Superviseurs & Dir. Juridique</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300">Seuil déclenchement (%)</label>
                <input
                  type="number"
                  value={draftRule.triggerThresholdPct}
                  onChange={(e) => setDraftRule({ ...draftRule, triggerThresholdPct: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300">Seuil accélérateur (%)</label>
                <input
                  type="number"
                  value={draftRule.acceleratorThresholdPct}
                  onChange={(e) => setDraftRule({ ...draftRule, acceleratorThresholdPct: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300">Taux commission base (%)</label>
                <input
                  type="number"
                  step="0.05"
                  value={draftRule.baseCommissionRatePct}
                  onChange={(e) => setDraftRule({ ...draftRule, baseCommissionRatePct: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300">Multiplicateur accélérateur</label>
                <input
                  type="number"
                  step="0.05"
                  value={draftRule.acceleratorMultiplier}
                  onChange={(e) => setDraftRule({ ...draftRule, acceleratorMultiplier: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300">Plafond prime (TND)</label>
                <input
                  type="number"
                  step="100"
                  value={draftRule.capAmountTnd}
                  onChange={(e) => setDraftRule({ ...draftRule, capAmountTnd: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300">Ajustement objectifs (%)</label>
                <input
                  type="number"
                  step="5"
                  value={targetScalePct}
                  onChange={(e) => setTargetScalePct(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">Pondérations par typologie de créance</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">Amiable simple</label>
                  <input
                    type="number"
                    step="0.05"
                    value={draftRule.tierWeights.amiableSimple}
                    onChange={(e) => setDraftRule({ ...draftRule, tierWeights: { ...draftRule.tierWeights, amiableSimple: Number(e.target.value) } })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">PTP rompue récup.</label>
                  <input
                    type="number"
                    step="0.05"
                    value={draftRule.tierWeights.brokenPromiseRecovered}
                    onChange={(e) => setDraftRule({ ...draftRule, tierWeights: { ...draftRule.tierWeights, brokenPromiseRecovered: Number(e.target.value) } })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">Visite terrain</label>
                  <input
                    type="number"
                    step="0.05"
                    value={draftRule.tierWeights.fieldVisitRecovery}
                    onChange={(e) => setDraftRule({ ...draftRule, tierWeights: { ...draftRule.tierWeights, fieldVisitRecovery: Number(e.target.value) } })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">Contentieux / Exéc.</label>
                  <input
                    type="number"
                    step="0.05"
                    value={draftRule.tierWeights.litigationExecution}
                    onChange={(e) => setDraftRule({ ...draftRule, tierWeights: { ...draftRule.tierWeights, litigationExecution: Number(e.target.value) } })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                disabled={simulating}
                onClick={handleSimulate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 cursor-pointer"
              >
                <Calculator size={14} /> {simulating ? 'Simulation...' : 'Simuler l’impact sur la masse de primes'}
              </button>

              {canManage ? (
                <button
                  disabled={savingRules}
                  onClick={handleSaveRules}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                >
                  <Check size={14} /> {savingRules ? 'Enregistrement...' : 'Enregistrer le barème officiel'}
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">Enregistrement officiel réservé au rôle manager / admin</span>
              )}
            </div>
          </div>

          {/* Simulation Impact Panel */}
          <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Résultat de simulation budgétaire
            </h3>
            {!simResult ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Ajustez les paramètres à gauche puis cliquez sur « Simuler l’impact sur la masse de primes » pour visualiser le delta financier avant/après.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block">Masse actuelle acquise</span>
                    <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                      {fmtTnd(simResult.baselineSummary.totalAcquiredPayrollTnd)}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block">Masse simulée acquise</span>
                    <span className="font-mono font-bold text-sm text-blue-600 dark:text-blue-400">
                      {fmtTnd(simResult.simulatedSummary.totalAcquiredPayrollTnd)}
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Écart net sur masse de primes</span>
                  <span className={cn(
                    'font-mono font-bold',
                    simResult.payrollDeltaTnd > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                  )}>
                    {simResult.payrollDeltaTnd >= 0 ? '+' : ''}{fmtTnd(simResult.payrollDeltaTnd)}
                  </span>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {simResult.perStakeholderDelta.map((row: any) => (
                    <div key={row.stakeholderId} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{row.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Atteinte : {row.baselineAttainmentPct}% → {row.simulatedAttainmentPct}%
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="font-bold text-slate-900 dark:text-white">{fmtTnd(row.simulatedAcquiredTnd)}</div>
                        <div className={cn(
                          'text-[11px]',
                          row.deltaTnd > 0 ? 'text-emerald-600 dark:text-emerald-400' : row.deltaTnd < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'
                        )}>
                          {row.deltaTnd >= 0 ? '+' : ''}{fmtTnd(row.deltaTnd)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: AI COACHING & ANTI-FRAUD ANOMALY DETECTION */}
      {activeTab === 'ai_anomalies' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* AI Coaching & Projection Panel */}
          <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles size={18} className="text-violet-500" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Coaching & Projection de Palier IA
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Aide à la décision basée sur les soldes réels · Validation humaine requise
                  </p>
                </div>
              </div>
              <select
                aria-label="Collaborateur coaching IA"
                value={selectedStakeholderId}
                onChange={(e) => setSelectedStakeholderId(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100"
              >
                {scorecards.map((c) => (
                  <option key={c.stakeholderId} value={c.stakeholderId}>{c.name}</option>
                ))}
              </select>
            </div>

            {selectedCard && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Faits vérifiés en base</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {selectedCard.name} · Atteinte {selectedCard.attainmentPct}% · Prime acquise {fmtTnd(selectedCard.incentive.acquiredTotalTnd)}
                  </span>
                </div>
                {selectedCard.incentive.nextTierInfo && (
                  <span className="font-mono font-bold text-violet-600 dark:text-violet-400">
                    Manque {fmtShortTnd(selectedCard.incentive.nextTierInfo.remainingToNextTierTnd)} → {selectedCard.incentive.nextTierInfo.nextTierLabel}
                  </span>
                )}
              </div>
            )}

            {aiLoading ? (
              <div className="py-8 text-center text-xs text-slate-500">Analyse IA des dossiers et paliers en cours...</div>
            ) : aiResult?.coaching ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl border border-violet-500/30 bg-violet-500/5 space-y-2">
                  <div className="text-[11px] font-semibold text-violet-600 dark:text-violet-300">
                    Proposition IA ({aiResult.engine})
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{aiResult.coaching.headline}</p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {aiResult.coaching.tierProjectionText}
                  </p>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Dossiers prioritaires à meilleur rendement / effort
                  </h3>
                  {(aiResult.coaching.recommendedFocusDossiers || []).length === 0 ? (
                    <div className="text-xs text-slate-500">Aucun dossier ouvert restant sur ce périmètre.</div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                      {aiResult.coaching.recommendedFocusDossiers.map((d: any) => (
                        <div key={d.clientCode} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {d.clientCode} · {d.debtorName}
                            </div>
                            <div className="text-[11px] text-slate-500">{d.action}</div>
                          </div>
                          <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                            +{fmtTnd(d.estimatedGainTnd)} estimé
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-500">{aiResult.coaching.guardrailNotice}</p>
              </div>
            ) : null}
          </div>

          {/* Anti-Fraud & Anomaly Detection Panel */}
          <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle size={18} className="text-amber-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Détection d’anomalies & Anti-biais
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-500">{anomalies.length} signal(aux)</span>
            </div>

            {anomalies.length === 0 ? (
              <div className="py-10 text-center text-xs text-emerald-600 dark:text-emerald-400">
                Aucune anomalie détectée (rejets, pics de promesses non suivies ou écarts activité/encaissement).
              </div>
            ) : (
              <div className="space-y-3">
                {anomalies.map((a) => {
                  const decision = reviewedAnomalies[a.id];
                  return (
                    <div key={a.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn(
                          'font-bold',
                          a.severity === 'high' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
                        )}>
                          {a.title}
                        </span>
                        <span className="text-[11px] text-slate-500">{a.stakeholderName}</span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300">{a.factualEvidence}</p>
                      <p className="text-[11px] text-slate-500">Contrôle suggéré : {a.recommendedCheck}</p>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] text-slate-500">
                          {decision === 'confirmed'
                            ? 'Alerte confirmée pour audit'
                            : decision === 'dismissed'
                            ? 'Justifié après contrôle humain'
                            : 'Décision humaine requise'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setReviewedAnomalies((prev) => ({ ...prev, [a.id]: 'confirmed' }))}
                            className={cn(
                              'px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer',
                              decision === 'confirmed'
                                ? 'bg-rose-600 text-white'
                                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                            )}
                          >
                            Confirmer alerte
                          </button>
                          <button
                            onClick={() => setReviewedAnomalies((prev) => ({ ...prev, [a.id]: 'dismissed' }))}
                            className={cn(
                              'px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer',
                              decision === 'dismissed'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                            )}
                          >
                            Justifié
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
