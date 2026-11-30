import React, { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  TrendingUp, BarChart3, Sparkles, Scale, ShieldAlert, Cpu, Download,
  FileSpreadsheet, Play, FolderPlus, ShieldCheck, UserCheck, Clock, Activity
} from 'lucide-react';
import {
  PilotageFilters,
  FilterState,
  DEFAULT_FILTER_START_DATE,
  DEFAULT_FILTER_END_DATE,
} from '@/components/pilotage/PilotageFilters';
import { HierarchicalPortfolioExplorer } from '@/components/pilotage/HierarchicalPortfolioExplorer';
import { AuditActivityDrawer } from '@/components/pilotage/AuditActivityDrawer';
import { CreditCommitteeReportModal } from '@/components/pilotage/CreditCommitteeReportModal';
import {
  ComposedChart, Bar, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import { useToast } from '@/components/ui/use-toast';
import { api } from '@/services/api';
import { useAuth, DemoPersona } from '@/contexts/AuthContext';

const DIVISION_COLORS = ['#2563eb', '#0d9488', '#d97706', '#4f46e5', '#64748b'];

const PERSONA_OPTIONS: Array<{ value: DemoPersona; label: string }> = [
  { value: 'directeur', label: 'Directeur des Risques / Admin' },
  { value: 'superviseur', label: 'Superviseur Recouvrement & Contentieux' },
  { value: 'agent', label: 'Chargé de Recouvrement / Juriste' },
];

export default function TableauDeBordGlobal() {
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const { activePersona, switchDemoRole } = useAuth();

  const initialInst = searchParams.get('institution') || 'All';

  const [filters, setFilters] = useState<FilterState>({
    startDate: DEFAULT_FILTER_START_DATE,
    endDate: DEFAULT_FILTER_END_DATE,
    portfolio: 'All',
    institution: initialInst,
    branch: 'All',
    riskLevel: 'All',
    portfolioL1: 'All',
    categoryL2: 'All',
    subCategoryL3: 'All',
    productL4: 'All',
  });

  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<any>(null);
  const [charts, setCharts] = useState<any>(null);
  const [criticalItems, setCriticalItems] = useState<any[]>([]);
  const [switchingRole, setSwitchingRole] = useState(false);

  // Modales & Tiroirs
  const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);
  const [committeeModalOpen, setCommitteeModalOpen] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  // IA
  const [aiAnalysis, setAiAnalysis] = useState<string>('');
  const [analyzing, setAnalyzing] = useState(false);

  const buildQueryObj = (f: FilterState): Record<string, string> => {
    const out: Record<string, string> = {};
    (Object.keys(f) as Array<keyof FilterState>).forEach((k) => {
      const val = f[k];
      if (val) out[k] = String(val);
    });
    return out;
  };

  const fetchDashboardData = useCallback(async (currentFilters: FilterState) => {
    setLoading(true);
    try {
      const params = buildQueryObj(currentFilters);
      const [summaryData, chartsData, criticalData] = await Promise.all([
        api.pilotage.getDashboardSummary(params),
        api.pilotage.getDashboardCharts(params),
        api.pilotage.getCriticalItems(params),
      ]);

      setSummary(summaryData);
      setCharts(chartsData);
      const itemsList = Array.isArray(criticalData)
        ? criticalData
        : (Array.isArray(criticalData?.items) ? criticalData.items : []);
      setCriticalItems(itemsList);
    } catch (err: any) {
      toast({
        title: 'Erreur de synchronisation',
        description: err?.message || "Impossible de joindre l'API de consolidation.",
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchDashboardData(filters);
  }, [filters, fetchDashboardData]);

  const handlePersonaChange = async (persona: DemoPersona) => {
    if (persona === activePersona || switchingRole) return;
    setSwitchingRole(true);
    try {
      const updated = await switchDemoRole(persona);
      toast({
        title: 'Profil actif basculé',
        description: `Vue Comité : ${updated.title || persona}`,
      });
      fetchDashboardData(filters);
    } catch (err: any) {
      toast({
        title: 'Bascule de profil impossible',
        description: err?.message || 'Réservé aux sessions de démonstration.',
        variant: 'destructive',
      });
    } finally {
      setSwitchingRole(false);
    }
  };

  const runAiAudit = async () => {
    if (!summary) return;
    setAnalyzing(true);
    setAiAnalysis('');
    try {
      const data = await api.pilotage.runAiAnalysis({ summary, filters });
      setAiAnalysis(data.result || 'Aucun résultat généré.');
      toast({
        title: 'Note Comité IA prête',
        description: 'Synthèse chiffrée générée sous contrôle Human-in-the-Loop.',
      });
    } catch (err: any) {
      toast({
        title: "Échec de l'analyse IA",
        description: err?.message || 'Service indisponible.',
        variant: 'destructive',
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSelectTaxonomyLevel = (levels: {
    portfolioL1?: string;
    categoryL2?: string;
    subCategoryL3?: string;
    productL4?: string;
  }) => {
    const targetSelection = levels.productL4 || levels.subCategoryL3 || levels.categoryL2 || levels.portfolioL1 || 'All';
    const updated: FilterState = {
      ...filters,
      ...levels,
      portfolio: targetSelection,
    };
    setFilters(updated);
    toast({
      title: 'Filtre Portefeuille Appliqué',
      description: `Consolidation recalculée sur : ${targetSelection}`,
    });
  };

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      const csvText = await api.pilotage.exportDashboardExcel(buildQueryObj(filters));
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `recovai_tableau_bord_comite_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({
        title: 'Export Excel téléchargé',
        description: 'Fichier CSV consolidé (UTF-8, séparateur ;) prêt pour Excel.',
      });
    } catch (err: any) {
      toast({
        title: "Erreur d'exportation",
        description: err?.message || 'Impossible de générer le fichier.',
        variant: 'destructive',
      });
    } finally {
      setExportingExcel(false);
    }
  };

  // Formatage strict en DT avec séparateur de milliers français
  const formatDT = (val: number | undefined | null) => {
    if (val === undefined || val === null || Number.isNaN(Number(val))) return '—';
    return `${new Intl.NumberFormat('fr-TN', { maximumFractionDigits: 0 }).format(Math.round(Number(val)))} DT`;
  };

  const formatPct = (val: number | undefined | null) => {
    if (val === undefined || val === null || Number.isNaN(Number(val))) return '0,0 %';
    return `${new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Number(val))} %`;
  };

  if (loading && !summary) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[420px] gap-3">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
          Consolidation BCT / IFRS 9 en cours...
        </p>
      </div>
    );
  }

  const pKPI = summary?.portfolio || {
    outstanding: 0, overdue: 0, recovered: 0, overdueRate: 0, recoveryRate: 0,
    totalExposures: 0, overdueExposures: 0, criticalExposures: 0, par30: 0,
  };
  const rKPI = summary?.recovery || {
    totalCases: 0, inProgressCases: 0, totalAmiable: 0, amountInRecovery: 0,
    amountRecovered: 0, recoveryRate: 0, overdueActions: 0, brokenPromises: 0, fieldVisitsPlanned: 0,
  };
  const lKPI = summary?.litigation || {
    totalCases: 0, totalClaimAmount: 0, totalRecoveredAmount: 0, feesEngaged: 0,
    overdueActionsCount: 0, totalGuaranteesValue: 0, guaranteeCoverageRate: 0,
  };
  const aKPI = summary?.automation || {
    sentToday: 0, successRate: 0, ptpRate: 0, activeWorkflows: 0, errors: 0,
    channels: { sms: 0, email: 0, whatsapp: 0, calls: 0 },
  };
  const ifrs9 = summary?.ifrs9 || { stages: [], totalProvisions: 0, provisionCoveragePct: 0, provisionWriteBacks: 0 };
  const bctClasses = summary?.bctClasses || [];
  const agingBuckets = summary?.agingBuckets || [];
  const performance = summary?.performance || { cureRate: 0, dso: 0, monthlyTrend: [], portfolioShare: [] };

  const activeRoleLabel = PERSONA_OPTIONS.find(p => p.value === activePersona)?.label || 'Directeur des Risques / Admin';

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12" id="tableau-de-bord-global-page">
      {/* En-tête Exécutif & Séparation claire Gouvernance / Exports / Action Opérationnelle */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800 no-print">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Tableau de bord global
            </h1>
            <button
              type="button"
              onClick={() => setAuditDrawerOpen(true)}
              id="btn-open-audit-drawer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors"
              title="Ouvrir le journal d'activité & audit cryptographique"
            >
              <ShieldCheck size={13} className="shrink-0" />
              <span>Journal d&apos;audit actif · Human-in-the-Loop activé · Données chiffrées</span>
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Supervision consolidée Recouvrement Amiable, Contentieux Judiciaire &amp; Conformité BCT / IFRS 9
          </p>
        </div>

        {/* Contrôles droite : Rôle + Exports + Action Opérationnelle */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Bascule de rôle 1-clic */}
          <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1">
            <UserCheck size={13} className="text-blue-600 dark:text-blue-400 shrink-0" />
            <select
              aria-label="Sélecteur de profil Comité"
              id="header-role-switcher"
              value={activePersona}
              disabled={switchingRole}
              onChange={(e) => handlePersonaChange(e.target.value as DemoPersona)}
              className="text-xs font-medium bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none py-0.5 cursor-pointer"
            >
              {PERSONA_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="h-5 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block" />

          {/* Groupe Exports */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exportingExcel}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              id="btn-export-excel"
            >
              <FileSpreadsheet size={14} className="text-emerald-600 dark:text-emerald-400" />
              <span>{exportingExcel ? 'Export...' : 'Exporter Excel'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCommitteeModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              id="btn-export-pdf"
            >
              <Download size={14} className="text-blue-600 dark:text-blue-400" />
              <span>Rapport Comité PDF</span>
            </button>
          </div>

          <div className="h-5 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block" />

          {/* Action Opérationnelle distincte */}
          <Link
            to="/litigation?tab=nouveaux-dossiers"
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            id="btn-nouveaux-dossiers-dashboard"
          >
            <FolderPlus size={14} />
            <span>Nouveaux dossiers</span>
          </Link>
        </div>
      </div>

      {/* Filtres de consolidation multidimensionnels */}
      <PilotageFilters
        initialFilters={filters}
        onFilter={(updatedFilters) => setFilters(updatedFilters)}
      />

      {/* 4 Cartes KPI Exécutives (Zéro incohérence comptable, tabular-nums strict) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {/* 1. Encours sous Gestion */}
        <div
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between transition-colors"
          id="kpi-card-portefeuilles"
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                Encours sous Gestion
              </span>
              <TrendingUp size={16} className="text-emerald-600 dark:text-emerald-400" />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Portefeuille consolidé ({pKPI.totalExposures} dossiers)
            </p>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1">
              {formatDT(pKPI.outstanding)}
            </h2>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Amiable (1–90j)</p>
                <p className="font-semibold text-slate-800 dark:text-slate-200 font-mono tabular-nums mt-0.5">
                  {formatDT(rKPI.totalAmiable)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Contentieux (&gt;90j)</p>
                <p className="font-semibold text-slate-800 dark:text-slate-200 font-mono tabular-nums mt-0.5">
                  {formatDT(lKPI.totalClaimAmount)}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">PAR 30j : <strong className="font-mono tabular-nums text-amber-600 dark:text-amber-400">{formatPct(pKPI.par30)}</strong></span>
              <span className="text-slate-500 dark:text-slate-400">Apurement global : <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{formatPct(pKPI.recoveryRate)}</strong></span>
            </div>
          </div>
        </div>

        {/* 2. Recouvrement Amiable */}
        <div
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between transition-colors"
          id="kpi-card-recouvrement"
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                Recouvrement Amiable (DPD 1–90j)
              </span>
              <BarChart3 size={16} className="text-blue-600 dark:text-blue-400" />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Portefeuille amiable ({rKPI.totalCases} dossiers)
            </p>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1">
              {formatDT(rKPI.totalAmiable)}
            </h2>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Encaissés (période)</p>
                <p className="font-semibold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                  {formatDT(rKPI.amountRecovered)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Taux apurement</p>
                <p className="font-semibold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                  {formatPct(rKPI.recoveryRate)}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">Actions en retard : <strong className="font-mono tabular-nums text-rose-600 dark:text-rose-400">{rKPI.overdueActions}</strong></span>
              <span className="text-slate-500 dark:text-slate-400">Visites terrain : <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{rKPI.fieldVisitsPlanned}</strong></span>
            </div>
          </div>
        </div>

        {/* 3. Contentieux Judiciaire */}
        <div
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between transition-colors"
          id="kpi-card-contentieux"
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">
                Contentieux Judiciaire (DPD &gt; 90j)
              </span>
              <Scale size={16} className="text-indigo-600 dark:text-indigo-400" />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Encours classé ({lKPI.totalCases} dossiers)
            </p>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1">
              {formatDT(lKPI.totalClaimAmount)}
            </h2>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Garanties &amp; cautions</p>
                <p className="font-semibold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                  {formatDT(lKPI.totalGuaranteesValue)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Couverture / Frais</p>
                <p className="font-semibold text-slate-800 dark:text-slate-200 font-mono tabular-nums mt-0.5">
                  {lKPI.guaranteeCoverageRate}% · {formatDT(lKPI.feesEngaged)}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">Frais répétibles : <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{formatDT(lKPI.feesEngaged)}</strong></span>
              <span className="text-slate-500 dark:text-slate-400">Délais dépassés : <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{lKPI.overdueActionsCount}</strong></span>
            </div>
          </div>
        </div>

        {/* 4. Moteur d'Automatisation & IA */}
        <div
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between transition-colors"
          id="kpi-card-automatisation"
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                Moteur d&apos;Automatisation &amp; IA
              </span>
              <Cpu size={16} className="text-amber-600 dark:text-amber-400" />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Relances multicanales ce jour (SMS · Email · WA · Appels)
            </p>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1">
              {aKPI.sentToday} relances
            </h2>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Délivrabilité</p>
                <p className="font-semibold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                  {formatPct(aKPI.successRate)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Taux de promesse (PTP)</p>
                <p className="font-semibold text-blue-600 dark:text-blue-400 font-mono tabular-nums mt-0.5">
                  {formatPct(aKPI.ptpRate)}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">Scénarios actifs : <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{aKPI.activeWorkflows}</strong></span>
              <span className="text-slate-500 dark:text-slate-400">Erreurs d&apos;envoi : <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{aKPI.errors}</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION RÉGLEMENTAIRE BCT & IFRS 9 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6" id="section-bct-ifrs9">
        {/* Ventilation IFRS 9 */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 lg:col-span-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Ventilation Réglementaire IFRS 9 &amp; Provisionnement
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Réconciliation stricte avec l&apos;encours total ({formatDT(pKPI.outstanding)})
              </p>
            </div>
            <div className="text-left sm:text-right font-mono tabular-nums">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Stock de provisions</div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">{formatDT(ifrs9.totalProvisions)}</div>
            </div>
          </div>

          <div className="space-y-3.5">
            {(ifrs9.stages || []).map((st: any) => {
              const barColor =
                st.stage === 'Stage 1' ? 'bg-emerald-500' :
                st.stage === 'Stage 2' ? 'bg-amber-500' : 'bg-rose-600';
              return (
                <div key={st.stage} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{st.label}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">· {st.dpdRange} · {st.casesCount} dossiers</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="font-bold text-slate-900 dark:text-slate-100">{formatDT(st.outstanding)}</span>
                      <span className="text-slate-500 dark:text-slate-400 w-12 text-right">{st.sharePct}%</span>
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(100, Math.max(0, st.sharePct))}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>Taux de provisionnement : {st.provisionRatePct}%</span>
                    <span>Provisions : {formatDT(st.provisions)}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Couverture provisions / encours</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-0.5">
                {formatPct(ifrs9.provisionCoveragePct)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20">
              <p className="text-[11px] text-emerald-800 dark:text-emerald-300">Reprises de provisions (encaissements)</p>
              <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                + {formatDT(ifrs9.provisionWriteBacks)}
              </p>
            </div>
          </div>
        </div>

        {/* Classes de Risque BCT */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 lg:col-span-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Classes de Risque BCT (Circulaire 91-24)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Déclassement prudentiel des créances courantes aux actifs compromis
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
              {formatDT(pKPI.outstanding)}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-2">Classe BCT</th>
                  <th className="py-2 px-2">Ancienneté</th>
                  <th className="py-2 px-2 text-right">Encours</th>
                  <th className="py-2 px-2 text-right">Part</th>
                  <th className="py-2 pl-2 text-right">Provisions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {bctClasses.map((b: any) => (
                  <tr key={b.code} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-2 font-medium text-slate-900 dark:text-slate-100">
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mr-1.5">{b.code}</span>
                      {b.label}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">{b.dpdRange}</td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {formatDT(b.outstanding)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {b.sharePct}%
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatDT(b.provisions)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* SECTION COURBE 6 MOIS & BALANCE ÂGÉE (AGING BUCKETS) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Courbe 6 mois Amiable vs Contentieux vs Objectif + Cure Rate & DSO */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 lg:col-span-7 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Performance Recouvrement — 6 derniers mois (DT)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Encaissements Amiable vs Contentieux comparés aux objectifs mensuels
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <div className="flex items-center gap-1.5">
                <Activity size={14} className="text-emerald-600 dark:text-emerald-400" />
                <span className="text-slate-500 dark:text-slate-400">Taux de cure :</span>
                <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{formatPct(performance.cureRate)}</strong>
              </div>
              <div className="flex items-center gap-1.5">
                <Clock size={14} className="text-blue-600 dark:text-blue-400" />
                <span className="text-slate-500 dark:text-slate-400">DSO :</span>
                <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{performance.dso} j</strong>
              </div>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={charts?.monthlyTrend || performance.monthlyTrend || []} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
                <Tooltip formatter={(value: any) => formatDT(Number(value))} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="amiable" stackId="rec" name="Encaissements Amiable" fill="#2563eb" radius={[0, 0, 0, 0]} />
                <Bar dataKey="contentieux" stackId="rec" name="Encaissements Contentieux" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Line type="monotone" dataKey="cible" name="Objectif mensuel" stroke="#f59e0b" strokeWidth={2.5} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Balance âgée (6 tranches DPD + score IA de recouvrabilité) */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 lg:col-span-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Balance Âgée (DPD) &amp; Score IA
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Probabilité moyenne de recouvrabilité IA par tranche d&apos;ancienneté
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
              {pKPI.totalExposures} dossiers
            </span>
          </div>

          <div className="space-y-3">
            {agingBuckets.map((b: any) => {
              const barColor =
                b.segment === 'Amiable' ? 'bg-blue-600 dark:bg-blue-500' : 'bg-indigo-600 dark:bg-indigo-400';
              return (
                <div key={b.bucket} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100 w-16">{b.bucket}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {b.casesCount} dos. · Score IA {b.aiRecoverabilityScore}%
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-right">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{formatDT(b.outstanding)}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1.5">({b.sharePct}%)</span>
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(100, Math.max(0, b.sharePct * 2.5))}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Architecture Hiérarchique du Portefeuille Crédit (Synchronisée à l'encours consolidé) */}
      <HierarchicalPortfolioExplorer
        selectedPortfolioL1={filters.portfolioL1}
        selectedCategoryL2={filters.categoryL2}
        selectedSubCategoryL3={filters.subCategoryL3}
        selectedProductL4={filters.productL4}
        consolidatedOutstanding={pKPI.outstanding}
        consolidatedOverdue={pKPI.overdue}
        consolidatedCount={pKPI.totalExposures}
        onSelectLevel={handleSelectTaxonomyLevel}
      />

      {/* Bas de page : Expositions par division + Top 10 Critique + Conseiller IA */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Expositions par division */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 lg:col-span-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-1">
            Expositions par division
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Répartition exacte de l&apos;encours ({formatDT(pKPI.outstanding)})
          </p>
          <div className="h-44 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={charts?.portfolioShare || performance.portfolioShare || []}
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={74}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {(charts?.portfolioShare || performance.portfolioShare || []).map((_: any, index: number) => (
                    <Cell key={`cell-${index}`} fill={DIVISION_COLORS[index % DIVISION_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: any) => formatDT(Number(value))} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-2.5 mt-3">
            {(charts?.portfolioShare || performance.portfolioShare || []).map((entry: any, index: number) => (
              <div key={entry.name} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: DIVISION_COLORS[index % DIVISION_COLORS.length] }} />
                  <span className="text-slate-700 dark:text-slate-300 truncate">{entry.name}</span>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0 ml-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{formatDT(entry.value)}</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1">({entry.sharePct}%)</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top 10 Dossiers Critiques */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 lg:col-span-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Dossiers prioritaires haut risque
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Expositions majeures à arbitrer
              </p>
            </div>
            <span className="text-[11px] font-mono font-semibold text-rose-600 dark:text-rose-400">
              Top {Math.min(10, criticalItems.length)}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="pb-2">Débiteur</th>
                  <th className="pb-2 text-right">Encours</th>
                  <th className="pb-2 text-right">Retard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(!Array.isArray(criticalItems) || criticalItems.length === 0) ? (
                  <tr>
                    <td colSpan={3} className="py-6 text-center text-slate-500 dark:text-slate-400">
                      Aucun dossier critique sous ces filtres.
                    </td>
                  </tr>
                ) : (
                  criticalItems.slice(0, 6).map((item, idx) => (
                    <tr key={(item.id || '') + idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-2.5 pr-2 max-w-[160px]">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{item.debtorName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.origin} · {item.id}
                        </div>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {formatDT(item.outstandingAmount)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                        {item.delayDays}j
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Conseiller IA Décisionnel (Human-in-the-Loop) */}
        <div className="bg-slate-900 dark:bg-slate-900/95 border border-slate-800 rounded-xl p-5 lg:col-span-4 text-slate-100 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-emerald-500/15 text-emerald-400 rounded-lg">
                  <Sparkles size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Conseiller IA Décisionnel</h3>
                  <p className="text-[11px] text-slate-400">Synthèse Comité · Validation humaine requise</p>
                </div>
              </div>
              <button
                type="button"
                onClick={runAiAudit}
                disabled={analyzing}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 text-slate-950 font-semibold rounded-lg text-xs transition-colors whitespace-nowrap shrink-0"
                id="btn-run-ai-audit"
              >
                {analyzing ? (
                  <span>Analyse...</span>
                ) : (
                  <>
                    <Play size={11} fill="currentColor" />
                    <span>Générer note IA</span>
                  </>
                )}
              </button>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 h-[220px] overflow-y-auto text-xs leading-relaxed text-slate-300">
              {analyzing ? (
                <div className="space-y-2 text-emerald-400 font-mono text-[11px]">
                  <p>Consolidation des encours et provisions IFRS 9...</p>
                  <p>Vérification de cohérence des ratios BCT...</p>
                </div>
              ) : aiAnalysis ? (
                <div className="space-y-2 text-slate-200">
                  {aiAnalysis.split('\n').map((line, index) => {
                    if (line.startsWith('### ')) {
                      return <h4 key={index} className="text-emerald-400 font-bold text-xs pt-1">{line.replace('### ', '')}</h4>;
                    }
                    if (line.startsWith('#### ')) {
                      return <h5 key={index} className="text-blue-300 font-semibold text-xs pt-1">{line.replace('#### ', '')}</h5>;
                    }
                    if (line.startsWith('* ')) {
                      return <li key={index} className="ml-4 list-disc text-slate-300">{line.replace('* ', '').replace(/\*\*/g, '')}</li>;
                    }
                    if (!line.trim()) return null;
                    return <p key={index} className="text-xs text-slate-300">{line.replace(/\*\*/g, '')}</p>;
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center h-full text-center text-slate-400 gap-2 px-3">
                  <Sparkles size={20} className="text-emerald-400" />
                  <p className="text-xs">
                    Générez une note exécutive chiffrée basée uniquement sur les filtres actifs.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="text-[11px] text-slate-400 mt-3 pt-3 border-t border-slate-800 flex items-center justify-between">
            <span>Aide à la décision BCT / IFRS 9</span>
            <span className="text-emerald-400 flex items-center gap-1">
              <ShieldAlert size={11} /> Human-in-the-Loop
            </span>
          </div>
        </div>
      </div>

      {/* Tiroir d'Audit & Traçabilité */}
      <AuditActivityDrawer
        open={auditDrawerOpen}
        onClose={() => setAuditDrawerOpen(false)}
      />

      {/* Modale Rapport Comité PDF */}
      <CreditCommitteeReportModal
        open={committeeModalOpen}
        onClose={() => setCommitteeModalOpen(false)}
        summary={summary}
        filters={filters}
        criticalItems={criticalItems}
        aiAnalysis={aiAnalysis}
        activeRoleLabel={activeRoleLabel}
      />
    </div>
  );
}
