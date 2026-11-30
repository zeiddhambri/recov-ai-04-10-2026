import React, { useEffect, useState } from 'react';
import { X, ShieldCheck, Lock, CheckCircle2, RefreshCw, ArrowRight } from 'lucide-react';
import { api } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';

interface AuditActivityDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const AuditActivityDrawer: React.FC<AuditActivityDrawerProps> = ({ open, onClose }) => {
  const { role, switchDemoRole } = useAuth();
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canViewAudit = role === 'admin' || role === 'manager';

  const loadAudit = async () => {
    if (!canViewAudit) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.audit.getLogs(40);
      setLogs(Array.isArray(res?.data) ? res.data : []);
    } catch (err: any) {
      setError(err?.message || 'Impossible de charger le journal d’audit.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && canViewAudit) {
      loadAudit();
    }
  }, [open, canViewAudit]);

  if (!open) return null;

  const formatActionLabel = (action: string) => {
    const map: Record<string, string> = {
      DEMO_ROLE_SWITCH: 'Bascule de profil (RBAC)',
      DASHBOARD_EXPORT: 'Export Comité / Excel',
      AI_EXECUTIVE_AUDIT: 'Synthèse IA générée',
      PRELIT_NOTICE_SENT: 'Validation humaine mise en demeure',
      RELANCE_APPROVED: 'Validation humaine relance IA',
      PAYMENT_RECONCILED: 'Rapprochement encaissement',
      INTAKE_DECIDED: 'Admission dossier contentieux',
      CREATE_DOSSIER: 'Création dossier',
      UPDATE_DOSSIER: 'Mise à jour dossier',
      LOGIN_SUCCESS: 'Authentification validée',
    };
    return map[action] || action;
  };

  return (
    <div className="fixed inset-0 z-[120] flex justify-end bg-slate-950/50 backdrop-blur-[2px] no-print" onClick={onClose}>
      <div
        className="w-full max-w-lg h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Journal d&apos;activité &amp; Audit
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Traçabilité horodatée · Chaînage SHA-256 · Validation humaine (HITL)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {!canViewAudit ? (
            <div className="p-5 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 space-y-3">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-semibold text-sm">
                <Lock size={16} />
                <span>Accès restreint par politique RBAC</span>
              </div>
              <p className="text-xs text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
                Le profil actuel (<strong>Chargé de Recouvrement / Juriste</strong>) ne dispose pas des droits de lecture du journal d&apos;audit complet. Seuls les profils <strong>Directeur des Risques</strong> et <strong>Superviseur</strong> peuvent auditer l&apos;historique cryptographique.
              </p>
              <button
                type="button"
                onClick={async () => {
                  await switchDemoRole('superviseur');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 transition-opacity"
              >
                <span>Basculer vers Superviseur</span>
                <ArrowRight size={13} />
              </button>
            </div>
          ) : loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="h-16 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <div className="p-4 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          ) : logs.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Aucune écriture d&apos;audit enregistrée pour cette session.
            </div>
          ) : (
            <div className="space-y-2.5">
              {logs.map((entry, idx) => (
                <div
                  key={entry.id || idx}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{formatActionLabel(entry.action)}</span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {entry.timestamp ? new Date(entry.timestamp).toLocaleString('fr-TN', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {entry.details}
                  </p>
                  <div className="flex items-center justify-between pt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    <span>{entry.actor || 'système'} ({entry.actorRole || 'system'})</span>
                    {entry.hash && (
                      <span title={`SHA-256: ${entry.hash}`}>
                        #{String(entry.hash).slice(0, 10)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            Données chiffrées · Piste d&apos;audit immuable
          </span>
          {canViewAudit && (
            <button
              type="button"
              onClick={loadAudit}
              className="inline-flex items-center gap-1.5 font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              <RefreshCw size={12} />
              <span>Actualiser</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
