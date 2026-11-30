import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import {
  Scale, Gavel, FileText, ShieldAlert, Coins, Clock, ListChecks,
  FolderPlus, RotateCcw, RefreshCw, AlertTriangle
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api, notifyRecouvrementUpdated } from '@/services/api';
import { authorizedFetch } from '@/lib/authorizedFetch';
import { toast } from '@/hooks/use-toast';

import { LitigationWorkspace, fmtTnd } from '@/components/litigation/types';
import NouveauDossierModule from '@/components/litigation/NouveauDossierModule';
import DossiersContentieuxTab from '@/components/litigation/DossiersContentieuxTab';
import PreContentieuxTab from '@/components/litigation/PreContentieuxTab';
import ActionsJuridiquesTab from '@/components/litigation/ActionsJuridiquesTab';
import DocumentsJuridiquesTab from '@/components/litigation/DocumentsJuridiquesTab';
import GarantiesCautionsTab from '@/components/litigation/GarantiesCautionsTab';
import FraisContentieuxTab from '@/components/litigation/FraisContentieuxTab';

export default function Litigation() {
  const { user, role } = useAuth();
  const userEmail = user?.email || 'user@recovai.tn';
  const canManage = role === 'admin' || role === 'manager';

  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'dossiers';

  const [workspace, setWorkspace] = useState<LitigationWorkspace | null>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState<boolean>(false);

  const loadWorkspace = useCallback(async () => {
    setError(null);
    try {
      const [ws, logs] = await Promise.all([
        api.contentieux.getWorkspace(),
        api.audit.getLogs(40).catch(() => ({ logs: [] })),
      ]);
      setWorkspace(ws);
      const rawLogs = Array.isArray(logs?.logs) ? logs.logs : Array.isArray(logs) ? logs : [];
      setAuditLogs(rawLogs.slice(0, 12));
    } catch (e: any) {
      setError(e?.message || 'Erreur lors du chargement du pôle Contentieux & Juridique.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    const handler = () => loadWorkspace();
    window.addEventListener('recovai:recouvrement-updated', handler);
    return () => window.removeEventListener('recovai:recouvrement-updated', handler);
  }, [loadWorkspace]);

  const handleReset = async (mode: 'realistic' | 'empty') => {
    setIsResetting(true);
    try {
      await authorizedFetch('/api/dossiers/reset-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      notifyRecouvrementUpdated();
      await loadWorkspace();
      toast({
        title: mode === 'empty' ? 'Portefeuille contentieux réinitialisé à zéro' : 'Jeu de données contentieux 2026 chargé',
        description: mode === 'empty'
          ? 'Tous les dossiers judiciaires, pré-contentieux et pièces ont été vidés.'
          : 'Données bancaires et juridiques tunisiennes synchronisées sur tous les modules.',
      });
    } catch (e: any) {
      toast({ title: 'Erreur réinitialisation', description: e?.message, variant: 'destructive' });
    } finally {
      setIsResetting(false);
    }
  };

  const kpis = workspace?.kpis || {
    pendingIntakeCount: 0,
    activeCasesCount: 0,
    totalCasesCount: 0,
    preLitigationCount: 0,
    urgentRigorAlertsCount: 0,
    totalClaimTnd: 0,
    totalRecoveredTnd: 0,
    totalNetBalanceTnd: 0,
    recoveryRatePct: 0,
    totalFeesTnd: 0,
    pendingFeesAuditCount: 0,
  };

  const tabsConfig = [
    { id: 'nouveaux-dossiers', label: 'Nouveaux dossiers', icon: FolderPlus, count: kpis.pendingIntakeCount },
    { id: 'dossiers', label: 'Dossiers contentieux', icon: Gavel, count: kpis.activeCasesCount },
    { id: 'pre-contentieux', label: 'Pré-contentieux', icon: ShieldAlert, count: kpis.preLitigationCount },
    { id: 'actions', label: 'Actions juridiques', icon: ListChecks, count: kpis.urgentRigorAlertsCount },
    { id: 'documents', label: 'Documents juridiques', icon: FileText },
    { id: 'garanties', label: 'Garanties & cautions', icon: Coins },
    { id: 'frais', label: 'Frais contentieux', icon: Clock, count: kpis.pendingFeesAuditCount },
  ];

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground tracking-tight flex items-center gap-2.5">
            <Scale className="text-primary" size={24} />
            Contentieux & Juridique
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            SAS d’admission, pilotage judiciaire, délais de rigueur, coffre-fort probant, sûretés et contrôle des frais.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => loadWorkspace()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-secondary/60 border border-border text-foreground hover:bg-secondary cursor-pointer"
          >
            <RefreshCw size={13} /> Actualiser
          </button>
          <button
            onClick={() => handleReset('empty')}
            disabled={isResetting}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-card border border-border text-muted-foreground hover:text-rose-400 hover:border-rose-500/40 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw size={13} /> Vider (0)
          </button>
          <button
            onClick={() => handleReset('realistic')}
            disabled={isResetting}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw size={13} /> Démo réaliste 2026
          </button>
        </div>
      </div>

      {/* 4 Certified Global KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Portefeuille judiciaire actif</div>
          <div className="text-2xl font-semibold text-foreground tabular-nums mt-1">
            {kpis.activeCasesCount} <span className="text-sm font-normal text-muted-foreground">/ {kpis.totalCasesCount}</span>
          </div>
          <div className="text-[11px] text-muted-foreground mt-1 tabular-nums">
            SAS à qualifier : {kpis.pendingIntakeCount} · Pré-contentieux : {kpis.preLitigationCount}
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Créances réclamées (Solde net)</div>
          <div className="text-2xl font-semibold text-foreground tabular-nums mt-1">{fmtTnd(kpis.totalNetBalanceTnd)}</div>
          <div className="text-[11px] text-muted-foreground mt-1 tabular-nums">
            Brut engagé : {fmtTnd(kpis.totalClaimTnd)}
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-emerald-400">Encaissements judiciaires</div>
          <div className="text-2xl font-semibold text-emerald-400 tabular-nums mt-1">{fmtTnd(kpis.totalRecoveredTnd)}</div>
          <div className="text-[11px] text-emerald-400/90 mt-1 tabular-nums">
            Taux de récupération : {kpis.recoveryRatePct}%
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-amber-400">Délais de rigueur & frais</div>
          <div className={cn('text-2xl font-semibold tabular-nums mt-1', kpis.urgentRigorAlertsCount > 0 ? 'text-rose-400' : 'text-foreground')}>
            {kpis.urgentRigorAlertsCount} alerte(s)
          </div>
          <div className="text-[11px] text-muted-foreground mt-1 tabular-nums">
            Frais engagés : {fmtTnd(kpis.totalFeesTnd)}
          </div>
        </div>
      </div>

      {/* 7-Section Navigation Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-border">
        {tabsConfig.map((t) => {
          const IconComp = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSearchParams({ tab: t.id })}
              className={cn(
                'flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition cursor-pointer',
                active
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              <IconComp size={14} className={active ? 'text-primary' : 'text-muted-foreground'} />
              <span>{t.label}</span>
              {typeof t.count === 'number' && t.count > 0 && (
                <span className="text-[10px] font-mono text-amber-300 tabular-nums">({t.count})</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Error / Loading / Active Section */}
      {error && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 flex items-center gap-2 text-xs text-rose-200">
          <AlertTriangle size={15} className="text-rose-400" /> {error}
        </div>
      )}

      {loading && !workspace ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center text-xs text-muted-foreground">
          Chargement du référentiel Contentieux & Juridique...
        </div>
      ) : workspace ? (
        <div>
          {activeTab === 'nouveaux-dossiers' && (
            <NouveauDossierModule
              workspace={workspace}
              onRefresh={loadWorkspace}
              canManage={canManage}
              userEmail={userEmail}
              onNavigateTab={(tab) => setSearchParams({ tab })}
            />
          )}
          {activeTab === 'dossiers' && (
            <DossiersContentieuxTab workspace={workspace} onRefresh={loadWorkspace} canManage={canManage} userEmail={userEmail} />
          )}
          {activeTab === 'pre-contentieux' && (
            <PreContentieuxTab workspace={workspace} onRefresh={loadWorkspace} canManage={canManage} userEmail={userEmail} />
          )}
          {activeTab === 'actions' && (
            <ActionsJuridiquesTab workspace={workspace} onRefresh={loadWorkspace} canManage={canManage} userEmail={userEmail} />
          )}
          {activeTab === 'documents' && (
            <DocumentsJuridiquesTab workspace={workspace} onRefresh={loadWorkspace} canManage={canManage} userEmail={userEmail} />
          )}
          {activeTab === 'garanties' && (
            <GarantiesCautionsTab workspace={workspace} onRefresh={loadWorkspace} canManage={canManage} userEmail={userEmail} />
          )}
          {activeTab === 'frais' && (
            <FraisContentieuxTab workspace={workspace} onRefresh={loadWorkspace} canManage={canManage} userEmail={userEmail} />
          )}
        </div>
      ) : null}

      {/* Server-Signed Audit Trail */}
      <section className="bg-card border border-border rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
              Journal d’audit juridique horodaté (SHA-256)
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Traçabilité immuable des admissions, validations de mise en demeure, saisies, frais et mainlevées.
            </p>
          </div>
        </div>
        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
          {auditLogs.length === 0 && (
            <div className="text-xs text-muted-foreground py-3">Aucune trace récente enregistrée.</div>
          )}
          {auditLogs.map((log: any) => (
            <div
              key={log.id}
              className="text-[11px] bg-secondary/35 px-3 py-2 rounded-lg border border-border/60 flex flex-wrap items-center gap-3 font-mono text-muted-foreground"
            >
              <span className="text-foreground shrink-0">{new Date(log.timestamp).toLocaleTimeString('fr-FR')}</span>
              <span className="text-primary shrink-0">[{log.action}]</span>
              <span className="text-foreground/90 font-sans flex-1 min-w-[200px]">{log.details}</span>
              <span className="text-[10px] shrink-0">{log.actor || log.actorEmail || 'système'}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
