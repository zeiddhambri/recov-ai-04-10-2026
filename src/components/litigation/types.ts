export interface LitigationFinancials {
  principal: number;
  interest: number;
  penalties: number;
  repeatableFees: number;
  nonRepeatableFees: number;
  totalClaim: number;
  totalPaid: number;
  netBalance: number;
  recoveryRatePct: number;
  canReleaseGuarantee: boolean;
}

export interface LitigationWorkspace {
  kpis: {
    pendingIntakeCount: number;
    activeCasesCount: number;
    totalCasesCount: number;
    preLitigationCount: number;
    urgentRigorAlertsCount: number;
    totalClaimTnd: number;
    totalRecoveredTnd: number;
    totalNetBalanceTnd: number;
    recoveryRatePct: number;
    totalFeesTnd: number;
    pendingFeesAuditCount: number;
  };
  intakeQueue: any[];
  cases: any[];
  preLitigationCases: any[];
  actions: any[];
  documents: any[];
  guarantees: any[];
  fees: any[];
  caseRoiList: any[];
  lawyers: any[];
  bailiffs: any[];
  eligibleAmiableDossiers: any[];
}

export interface LitigationTabProps {
  workspace: LitigationWorkspace;
  onRefresh: () => Promise<void> | void;
  canManage: boolean;
  userEmail: string;
  onNavigateTab?: (tab: string) => void;
}

export const fmtTnd = (v: number | undefined | null) =>
  `${Number(v || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} TND`;

export const fmtShortTnd = (v: number | undefined | null) =>
  `${Number(v || 0).toLocaleString('fr-TN', { maximumFractionDigits: 0 })} TND`;

export const fmtDate = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const WORKFLOW_STAGES = [
  { id: 'instruction_assignation', label: 'Instruction & Assignation', color: 'text-sky-400 border-sky-500/30 bg-sky-500/10' },
  { id: 'en_cours_instance', label: "En cours d'instance", color: 'text-blue-400 border-blue-500/30 bg-blue-500/10' },
  { id: 'titre_executoire', label: 'Titre exécutoire obtenu', color: 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10' },
  { id: 'execution_saisies', label: 'Exécution forcée / Saisies', color: 'text-amber-400 border-amber-500/30 bg-amber-500/10' },
  { id: 'protocole_transactionnel', label: 'Protocole transactionnel', color: 'text-violet-400 border-violet-500/30 bg-violet-500/10' },
  { id: 'cloture_radie', label: 'Clôturé / Radié', color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' },
] as const;

export const DOC_CATEGORIES: Record<string, string> = {
  contrat_avenants: 'Contrat & avenants',
  preuves_decompte: 'Preuves & décomptes',
  mises_en_demeure_ar: 'Mises en demeure & AR',
  assignations_conclusions: 'Assignations & conclusions',
  jugements_titres: 'Jugements & titres exécutoires',
  pv_huissiers_saisies: 'PV huissiers & saisies',
  correspondances: 'Correspondances & mainlevées',
};
