import React from 'react';
import { X, Printer, ShieldCheck } from 'lucide-react';

interface CreditCommitteeReportModalProps {
  open: boolean;
  onClose: () => void;
  summary: any;
  filters: any;
  criticalItems: any[];
  aiAnalysis?: string;
  activeRoleLabel: string;
}

export const CreditCommitteeReportModal: React.FC<CreditCommitteeReportModalProps> = ({
  open,
  onClose,
  summary,
  filters,
  criticalItems,
  aiAnalysis,
  activeRoleLabel,
}) => {
  if (!open || !summary) return null;

  const fmtDT = (val: number) =>
    `${new Intl.NumberFormat('fr-TN', { maximumFractionDigits: 0 }).format(Number(val) || 0)} DT`;

  const pKPI = summary.portfolio;
  const rKPI = summary.recovery;
  const lKPI = summary.litigation;
  const ifrs9 = summary.ifrs9;
  const bctClasses = summary.bctClasses || [];
  const agingBuckets = summary.agingBuckets || [];

  return (
    <div className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div
        className="print-only-modal bg-white text-slate-900 rounded-xl border border-slate-200 shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Barre d'actions non imprimée */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between sticky top-0 z-10 no-print">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <ShieldCheck size={16} className="text-emerald-600" />
            <span>Aperçu Exécutif — Rapport Comité de Direction (Format PDF / Impression)</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 transition-colors"
            >
              <Printer size={14} />
              <span>Imprimer / Exporter PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors"
              aria-label="Fermer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Contenu du Rapport Comité */}
        <div className="p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-crimson mb-1">
                RecovAI · Gouvernance Bancaire &amp; Risques
              </div>
              <h1 className="text-2xl font-bold text-slate-900">
                Rapport Consolidé — Comité de Direction, Risques &amp; Juridique
              </h1>
              <p className="text-xs text-slate-600 mt-1">
                Période : {filters?.startDate || '2026-11-01'} au {filters?.endDate || '2026-11-30'} ·
                Institution : {filters?.institution === 'All' ? 'Consolidé Multi-Institutions' : filters?.institution} ·
                Portefeuille : {filters?.portfolio === 'All' ? 'Tous portefeuilles' : filters?.portfolio}
              </p>
            </div>
            <div className="text-left sm:text-right text-xs text-slate-500 font-mono tabular-nums">
              <div>Édité le {new Date().toLocaleDateString('fr-TN')}</div>
              <div>Profil : {activeRoleLabel}</div>
            </div>
          </div>

          {/* 4 Blocs KPI Exécutifs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
              <div className="text-[11px] text-slate-500 font-medium">Encours sous Gestion</div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-1">{fmtDT(pKPI.outstanding)}</div>
              <div className="text-[11px] text-slate-600 font-mono tabular-nums mt-1">{pKPI.totalExposures} dossiers · PAR30 {pKPI.par30}%</div>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
              <div className="text-[11px] text-slate-500 font-medium">Amiable (DPD 1–90j)</div>
              <div className="text-lg font-bold text-blue-700 font-mono tabular-nums mt-1">{fmtDT(rKPI.totalAmiable)}</div>
              <div className="text-[11px] text-emerald-700 font-mono tabular-nums mt-1">Encaissés : {fmtDT(rKPI.amountRecovered)} ({rKPI.recoveryRate}%)</div>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
              <div className="text-[11px] text-slate-500 font-medium">Contentieux (&gt; 90j)</div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-1">{fmtDT(lKPI.totalClaimAmount)}</div>
              <div className="text-[11px] text-slate-600 font-mono tabular-nums mt-1">Garanties : {lKPI.guaranteeCoverageRate}% · {fmtDT(lKPI.feesEngaged)} frais</div>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
              <div className="text-[11px] text-slate-500 font-medium">Provisions IFRS 9</div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-1">{fmtDT(ifrs9?.totalProvisions)}</div>
              <div className="text-[11px] text-emerald-700 font-mono tabular-nums mt-1">Reprises : +{fmtDT(ifrs9?.provisionWriteBacks)}</div>
            </div>
          </div>

          {/* Tableaux Réglementaires IFRS 9 & BCT */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h2 className="text-sm font-bold text-slate-900 mb-2">Ventilation IFRS 9</h2>
              <table className="w-full text-xs border-collapse border border-slate-200">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="p-2 text-left border-b border-slate-200">Stage</th>
                    <th className="p-2 text-right border-b border-slate-200">Encours</th>
                    <th className="p-2 text-right border-b border-slate-200">Provisions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {(ifrs9?.stages || []).map((st: any) => (
                    <tr key={st.stage}>
                      <td className="p-2 font-sans font-medium text-slate-800">{st.label}</td>
                      <td className="p-2 text-right">{fmtDT(st.outstanding)}</td>
                      <td className="p-2 text-right">{fmtDT(st.provisions)}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-bold">
                    <td className="p-2 font-sans">Total consolidé</td>
                    <td className="p-2 text-right">{fmtDT(pKPI.outstanding)}</td>
                    <td className="p-2 text-right">{fmtDT(ifrs9?.totalProvisions)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <h2 className="text-sm font-bold text-slate-900 mb-2">Classes de Risque BCT (Circulaire 91-24)</h2>
              <table className="w-full text-xs border-collapse border border-slate-200">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="p-2 text-left border-b border-slate-200">Classe</th>
                    <th className="p-2 text-right border-b border-slate-200">Encours</th>
                    <th className="p-2 text-right border-b border-slate-200">Part</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {bctClasses.map((b: any) => (
                    <tr key={b.code}>
                      <td className="p-2 font-sans font-medium text-slate-800">{b.label}</td>
                      <td className="p-2 text-right">{fmtDT(b.outstanding)}</td>
                      <td className="p-2 text-right">{b.sharePct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Balance Âgée */}
          <div>
            <h2 className="text-sm font-bold text-slate-900 mb-2">Balance Âgée (DPD) &amp; Score IA de Recouvrabilité</h2>
            <table className="w-full text-xs border-collapse border border-slate-200">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  <th className="p-2 text-left border-b border-slate-200">Tranche DPD</th>
                  <th className="p-2 text-left border-b border-slate-200">Segment</th>
                  <th className="p-2 text-right border-b border-slate-200">Dossiers</th>
                  <th className="p-2 text-right border-b border-slate-200">Encours</th>
                  <th className="p-2 text-right border-b border-slate-200">Score IA Moyen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                {agingBuckets.map((a: any) => (
                  <tr key={a.bucket}>
                    <td className="p-2 font-sans font-semibold text-slate-800">{a.bucket}</td>
                    <td className="p-2 font-sans text-slate-600">{a.segment}</td>
                    <td className="p-2 text-right">{a.casesCount}</td>
                    <td className="p-2 text-right">{fmtDT(a.outstanding)}</td>
                    <td className="p-2 text-right font-semibold">{a.aiRecoverabilityScore}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Top 5 Dossiers Prioritaires */}
          {criticalItems.length > 0 && (
            <div>
              <h2 className="text-sm font-bold text-slate-900 mb-2">Expositions Prioritaires Haut Risque (Top 5)</h2>
              <table className="w-full text-xs border-collapse border border-slate-200">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="p-2 text-left border-b border-slate-200">Débiteur</th>
                    <th className="p-2 text-left border-b border-slate-200">Origine</th>
                    <th className="p-2 text-right border-b border-slate-200">Encours</th>
                    <th className="p-2 text-right border-b border-slate-200">Retard</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {criticalItems.slice(0, 5).map((item, i) => (
                    <tr key={item.id + i}>
                      <td className="p-2 font-medium text-slate-800">{item.debtorName}</td>
                      <td className="p-2 text-slate-600">{item.origin}</td>
                      <td className="p-2 text-right font-mono tabular-nums font-semibold">{fmtDT(item.outstandingAmount)}</td>
                      <td className="p-2 text-right font-mono tabular-nums">{item.delayDays}j</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {aiAnalysis && (
            <div className="p-4 rounded-lg border border-slate-200 bg-slate-50">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                Note d&apos;Aide à la Décision IA (Validée pour Comité)
              </h2>
              <div className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                {aiAnalysis}
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between">
            <span>Document généré par RecovAI — Aide à la décision sous validation humaine (Human-in-the-Loop).</span>
            <span>Confidentiel — Direction des Risques &amp; Direction Juridique</span>
          </div>
        </div>
      </div>
    </div>
  );
};
