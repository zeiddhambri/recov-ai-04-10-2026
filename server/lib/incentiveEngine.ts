export type StakeholderRoleType = 'amiable' | 'terrain' | 'contentieux' | 'superviseur';
export type PeriodFilter = 'day' | 'week' | 'month' | 'quarter' | 'year';
export type DpdBucketFilter = 'all' | '0-30' | '31-60' | '61-90' | '90+';
export type PaymentTypology = 'amiableSimple' | 'brokenPromiseRecovered' | 'fieldVisitRecovery' | 'litigationExecution';

export interface RoleIncentiveRule {
  label: string;
  triggerThresholdPct: number;
  acceleratorThresholdPct: number;
  baseCommissionRatePct: number;
  acceleratorMultiplier: number;
  capAmountTnd: number;
  tierWeights: {
    amiableSimple: number;
    brokenPromiseRecovered: number;
    fieldVisitRecovery: number;
    litigationExecution: number;
  };
  activityBonuses: {
    keptPromiseBonusTnd: number;
    compliantVisitBonusTnd: number;
    assetDetectionBonusTnd: number;
    executiveTitleBonusTnd: number;
    guaranteeActivationBonusTnd: number;
    slaExcellenceBonusTnd: number;
  };
  qualityMalus: {
    rejectedPaymentPenaltyPct: number;
    highRejectionRateThresholdPct: number;
    highRejectionRateMalusPct: number;
    complianceBreachPenaltyTnd: number;
  };
}

export interface IncentiveFilters {
  period?: PeriodFilter;
  portfolio?: string;
  dpdBucket?: DpdBucketFilter;
  roleType?: 'all' | StakeholderRoleType;
  stakeholderId?: string;
  institution?: string | null;
  targetScalePct?: number;
}

export interface IncentivePaymentLine {
  paymentId: string;
  receiptNumber: string;
  dossierId: string;
  clientCode: string;
  debtorName: string;
  portfolio: string;
  dpd: number;
  dpdBucket: string;
  paidAt: string;
  statusBucket: 'acquired' | 'provisional' | 'rejected_malus';
  rawPaymentStatus: string;
  collectedAmount: number;
  principal: number;
  interest: number;
  fees: number;
  typology: PaymentTypology;
  typologyLabel: string;
  typologyWeight: number;
  appliedRatePct: number;
  tierApplied: string;
  grossCommissionTnd: number;
  qualityAdjustmentTnd: number;
  netIncentiveTnd: number;
  formulaExplanation: string;
}

export interface ActivityBonusLine {
  id: string;
  category: string;
  label: string;
  units: number;
  unitBonusTnd: number;
  totalTnd: number;
  statusBucket: 'acquired' | 'malus';
}

export interface AnomalySignal {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: 'broken_promises_spike' | 'rejection_rate' | 'activity_vs_recovery_gap' | 'ia_override_gap' | 'premature_closure';
  stakeholderId: string;
  stakeholderName: string;
  roleLabel: string;
  title: string;
  factualEvidence: string;
  recommendedCheck: string;
  requiresHumanReview: true;
}

export interface StakeholderScorecard {
  stakeholderId: string;
  name: string;
  email: string;
  roleType: StakeholderRoleType;
  roleLabel: string;
  institution: string | null;
  portfolios: string[];
  targetAmount: number;
  attainmentPct: number;
  potentialAttainmentPct: number;
  kpis: {
    acquiredRecoveredNet: number;
    provisionalRecoveredNet: number;
    recoveredBreakdown: { principal: number; interest: number; fees: number };
    weightedRecoveryRatePct: number;
    ptpConversionRatePct: number;
    ptpKeptCount: number;
    ptpTotalCount: number;
    avgDaysToRecover: number;
    slaTaskCompletionRatePct: number;
    compliantVisitsCount: number;
    compliantVisitsRatePct: number;
    assetsOrAddressDetectedCount: number;
    avgLitigationTransmissionDays: number;
    legalSuccessRatePct: number;
    executiveTitlesCount: number;
    guaranteesActivatedCount: number;
    closedCasesCount: number;
    rejectedPaymentsCount: number;
    rejectedAmount: number;
    rejectionRatePct: number;
    complianceIncidentsCount: number;
    brokenPromisesCount: number;
    brokenPromiseRatePct: number;
    iaOverrideGapPct: number;
    qualityMultiplier: number;
  };
  incentive: {
    tierStatus: 'below_trigger' | 'standard' | 'accelerator';
    tierLabel: string;
    triggerThresholdPct: number;
    acceleratorThresholdPct: number;
    capAmountTnd: number;
    capReached: boolean;
    acquiredCommissionTnd: number;
    activityBonusTnd: number;
    malusDeductionTnd: number;
    acquiredTotalTnd: number;
    provisionalTotalTnd: number;
    nextTierInfo: {
      nextTierLabel: string;
      remainingToNextTierTnd: number;
      estimatedAdditionalIncentiveTnd: number;
    } | null;
    paymentLines: IncentivePaymentLine[];
    activityLines: ActivityBonusLine[];
  };
  statement: {
    id: string | null;
    status: 'draft' | 'approved';
    approvedBy: string | null;
    approvedAt: string | null;
    comment: string | null;
  };
  priorityOpportunities: Array<{
    dossierId: string;
    clientCode: string;
    debtorName: string;
    remainingAmount: number;
    dpd: number;
    portfolio: string;
    estimatedIncentiveTnd: number;
    rationale: string;
  }>;
}

export const roundMillimes = (n: number) => Math.round(n * 1000) / 1000;
const round2 = (n: number) => Math.round(n * 100) / 100;

function sameInstitution(recordInst: string | null | undefined, userInst: string | null | undefined): boolean {
  if (!userInst) return true;
  if (!recordInst) return true; // transverse supervisor visible across scope when filtered appropriately
  return recordInst.trim().toLowerCase() === userInst.trim().toLowerCase();
}

function getDpdBucket(dpd: number): Exclude<DpdBucketFilter, 'all'> {
  if (dpd <= 30) return '0-30';
  if (dpd <= 60) return '31-60';
  if (dpd <= 90) return '61-90';
  return '90+';
}

function getDpdWeight(dpd: number): number {
  if (dpd <= 30) return 1.0;
  if (dpd <= 60) return 1.25;
  if (dpd <= 90) return 1.5;
  return 1.8;
}

function getPeriodWindowDays(period: PeriodFilter): number {
  switch (period) {
    case 'day': return 1;
    case 'week': return 7;
    case 'month': return 30;
    case 'quarter': return 90;
    case 'year': return 365;
  }
}

function getPeriodTargetMultiplier(period: PeriodFilter): number {
  switch (period) {
    case 'day': return 0.1; // realistic daily operational objective share
    case 'week': return 0.3;
    case 'month': return 1;
    case 'quarter': return 3;
    case 'year': return 12;
  }
}

function isWithinPeriod(isoDate: string | undefined | null, period: PeriodFilter): boolean {
  if (!isoDate) return true;
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return true;
  const days = getPeriodWindowDays(period);
  if (period === 'day') {
    const today = new Date().toISOString().slice(0, 10);
    return isoDate.slice(0, 10) === today;
  }
  const cutoff = Date.now() - days * 86_400_000;
  return ts >= cutoff;
}

const TYPOLOGY_LABELS: Record<PaymentTypology, string> = {
  amiableSimple: 'Amiable simple',
  brokenPromiseRecovered: 'Promesse rompue récupérée',
  fieldVisitRecovery: 'Recouvrement terrain',
  litigationExecution: 'Contentieux / Exécution',
};

function inferPaymentTypology(payment: any, dossier: any, promises: any[], visits: any[]): PaymentTypology {
  if (payment.typology && TYPOLOGY_LABELS[payment.typology as PaymentTypology]) {
    return payment.typology as PaymentTypology;
  }
  if (
    payment.portfolio === 'Contentieux' ||
    dossier?.status === 'contentieux' ||
    String(payment.attributionDetail || '').toLowerCase().includes('titre') ||
    String(payment.attributionDetail || '').toLowerCase().includes('judiciaire') ||
    String(payment.channel || '').toLowerCase().includes('saisie')
  ) {
    return 'litigationExecution';
  }
  const hadBrokenPromise = promises.some(
    p => String(p.dossierId) === String(payment.dossierId) && p.status === 'broken'
  );
  if (hadBrokenPromise || String(payment.attributionDetail || '').toLowerCase().includes('rupture')) {
    return 'brokenPromiseRecovered';
  }
  const hadVisit = visits.some(
    v => String(v.dossierId) === String(payment.dossierId) && v.status === 'completed'
  );
  if (
    hadVisit ||
    String(payment.attributionDetail || '').toLowerCase().includes('terrain') ||
    String(payment.channel || '').toLowerCase().includes('terrain')
  ) {
    return 'fieldVisitRecovery';
  }
  return 'amiableSimple';
}

export function computeStakeholderKpisAndIncentives(params: {
  dossiers: any[];
  payments: any[];
  promises: any[];
  visits: any[];
  litigationCases: any[];
  relanceLogs: any[];
  dailyTaskMeta: Record<string, any>;
  stakeholders: any[];
  rulesByRole: Record<string, RoleIncentiveRule>;
  statements: any[];
  filters?: IncentiveFilters;
}) {
  const filters: Required<Omit<IncentiveFilters, 'institution'>> & { institution: string | null } = {
    period: params.filters?.period || 'month',
    portfolio: params.filters?.portfolio || 'all',
    dpdBucket: params.filters?.dpdBucket || 'all',
    roleType: params.filters?.roleType || 'all',
    stakeholderId: params.filters?.stakeholderId || 'all',
    institution: params.filters?.institution ?? null,
    targetScalePct: params.filters?.targetScalePct ?? 100,
  };

  const dossierById = new Map<string, any>();
  for (const d of params.dossiers) {
    if (!filters.institution || (d.institution || '').trim().toLowerCase() === filters.institution.trim().toLowerCase()) {
      dossierById.set(String(d.id), d);
    }
  }

  // Filter dossiers by portfolio & DPD bucket
  const scopedDossiers = Array.from(dossierById.values()).filter(d => {
    if (filters.portfolio !== 'all' && (d.portfolio || '').toLowerCase() !== filters.portfolio.toLowerCase()) {
      return false;
    }
    const dpd = Number(d.delay_days) || 0;
    if (filters.dpdBucket !== 'all' && getDpdBucket(dpd) !== filters.dpdBucket) {
      return false;
    }
    return true;
  });

  const scopedDossierIds = new Set(scopedDossiers.map(d => String(d.id)));

  // Filter payments to institution + portfolio + dpd + period
  const scopedPayments = params.payments.filter(p => {
    if (filters.institution && (p.institution || '').trim().toLowerCase() !== filters.institution.trim().toLowerCase()) {
      return false;
    }
    const d = dossierById.get(String(p.dossierId));
    const portfolio = p.portfolio || d?.portfolio || 'Amiable';
    if (filters.portfolio !== 'all' && portfolio.toLowerCase() !== filters.portfolio.toLowerCase()) {
      return false;
    }
    const dpd = Number(d?.delay_days ?? p.daysToRecover ?? 0);
    if (filters.dpdBucket !== 'all' && getDpdBucket(dpd) !== filters.dpdBucket) {
      return false;
    }
    if (!isWithinPeriod(p.paidAt, filters.period)) {
      return false;
    }
    return true;
  });

  const scopedPromises = params.promises.filter(pr => {
    if (filters.institution && (pr.institution || '').trim().toLowerCase() !== filters.institution.trim().toLowerCase()) {
      return false;
    }
    if (filters.portfolio !== 'all' && (pr.portfolio || '').toLowerCase() !== filters.portfolio.toLowerCase()) {
      return false;
    }
    const d = dossierById.get(String(pr.dossierId));
    const dpd = Number(d?.delay_days ?? 0);
    if (filters.dpdBucket !== 'all' && d && getDpdBucket(dpd) !== filters.dpdBucket) {
      return false;
    }
    return isWithinPeriod(pr.updatedAt || pr.createdAt || pr.promisedDate, filters.period);
  });

  const scopedVisits = params.visits.filter(v => {
    if (filters.institution && (v.institution || '').trim().toLowerCase() !== filters.institution.trim().toLowerCase()) {
      return false;
    }
    const d = dossierById.get(String(v.dossierId));
    if (filters.portfolio !== 'all' && d && (d.portfolio || '').toLowerCase() !== filters.portfolio.toLowerCase()) {
      return false;
    }
    if (filters.dpdBucket !== 'all' && d && getDpdBucket(Number(d.delay_days) || 0) !== filters.dpdBucket) {
      return false;
    }
    return isWithinPeriod(v.completedAt || v.plannedDate, filters.period);
  });

  const scopedCases = params.litigationCases.filter(c => {
    if (filters.institution && (c.institution || '').trim().toLowerCase() !== filters.institution.trim().toLowerCase()) {
      return false;
    }
    if (filters.portfolio !== 'all' && filters.portfolio.toLowerCase() !== 'contentieux' && (c.portfolio || '').toLowerCase() !== filters.portfolio.toLowerCase()) {
      return false;
    }
    return true;
  });

  const periodMult = getPeriodTargetMultiplier(filters.period);
  const scaleMult = Math.max(0.25, Math.min(3, (filters.targetScalePct || 100) / 100));

  const visibleStakeholders = params.stakeholders.filter(s => {
    if (filters.institution && s.institution && !sameInstitution(s.institution, filters.institution)) {
      return false;
    }
    if (filters.roleType !== 'all' && s.roleType !== filters.roleType) {
      return false;
    }
    if (filters.stakeholderId !== 'all' && s.id !== filters.stakeholderId) {
      return false;
    }
    return true;
  });

  const scorecards: StakeholderScorecard[] = [];
  const anomalies: AnomalySignal[] = [];

  for (const stk of visibleStakeholders) {
    const roleType = stk.roleType as StakeholderRoleType;
    const rule = params.rulesByRole[roleType] || params.rulesByRole.amiable;

    // Match records owned by this stakeholder (or team-wide if superviseur)
    const isTeamSupervisor = roleType === 'superviseur';
    const matchName = (name?: string | null) =>
      Boolean(name && name.trim().toLowerCase() === stk.name.trim().toLowerCase());

    const stkDossiers = isTeamSupervisor
      ? scopedDossiers
      : scopedDossiers.filter(d => matchName(d.assigned_to) || (roleType === 'contentieux' && scopedCases.some(c => c.debtor?.name === d.debtor_name && matchName(c.manager))));

    const stkPayments = isTeamSupervisor
      ? scopedPayments
      : scopedPayments.filter(p => {
          if (p.collectorName) return matchName(p.collectorName);
          const d = dossierById.get(String(p.dossierId));
          return matchName(d?.assigned_to);
        });

    const stkPromises = isTeamSupervisor
      ? scopedPromises
      : scopedPromises.filter(pr => {
          const d = dossierById.get(String(pr.dossierId));
          return matchName(d?.assigned_to) || stkPayments.some(p => String(p.dossierId) === String(pr.dossierId));
        });

    const stkVisits = isTeamSupervisor
      ? scopedVisits
      : scopedVisits.filter(v => matchName(v.assignedAgent));

    const stkCases = isTeamSupervisor
      ? scopedCases
      : scopedCases.filter(c => matchName(c.manager) || stkDossiers.some(d => d.debtor_name === c.debtor?.name));

    const validPayments = stkPayments.filter(p => p.status === 'reconciled' || p.status === 'partial');
    const pendingPayments = stkPayments.filter(p => p.status === 'pending_validation');
    const rejectedPayments = stkPayments.filter(p => p.status === 'rejected');

    const acquiredRecoveredNet = roundMillimes(validPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
    const provisionalRecoveredNet = roundMillimes(pendingPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
    const rejectedAmount = roundMillimes(rejectedPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0));

    const recoveredBreakdown = validPayments.reduce(
      (acc, p) => ({
        principal: roundMillimes(acc.principal + (Number(p.allocation?.principal) || Number(p.amount) || 0)),
        interest: roundMillimes(acc.interest + (Number(p.allocation?.interest) || 0)),
        fees: roundMillimes(acc.fees + (Number(p.allocation?.fees) || 0)),
      }),
      { principal: 0, interest: 0, fees: 0 }
    );

    const targetAmount = roundMillimes(Math.max(1, Number(stk.monthlyTarget || 50000) * periodMult * scaleMult));
    const attainmentPct = round2((acquiredRecoveredNet / targetAmount) * 100);
    const potentialAttainmentPct = round2(((acquiredRecoveredNet + provisionalRecoveredNet) / targetAmount) * 100);

    // Weighted recovery rate by DPD difficulty
    let weightedExposure = 0;
    let weightedRecovered = 0;
    for (const d of stkDossiers) {
      const w = getDpdWeight(Number(d.delay_days) || 0);
      weightedExposure += (Number(d.amount) || 0) * w;
      const dRec = validPayments
        .filter(p => String(p.dossierId) === String(d.id))
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      weightedRecovered += dRec * w;
    }
    const weightedRecoveryRatePct = weightedExposure > 0
      ? round2((weightedRecovered / weightedExposure) * 100)
      : round2(Math.min(100, attainmentPct));

    // PTP metrics
    const ptpTotalCount = stkPromises.length;
    const ptpKeptCount = stkPromises.filter(p => p.status === 'kept').length;
    const brokenPromisesCount = stkPromises.filter(p => p.status === 'broken').length;
    const ptpConversionRatePct = ptpTotalCount > 0 ? round2((ptpKeptCount / ptpTotalCount) * 100) : 0;
    const brokenPromiseRatePct = ptpTotalCount > 0 ? round2((brokenPromisesCount / ptpTotalCount) * 100) : 0;

    // Average days to recover (DSO)
    const avgDaysToRecover = validPayments.length > 0
      ? Math.round(validPayments.reduce((s, p) => s + (Number(p.daysToRecover) || 18), 0) / validPayments.length)
      : 0;

    // SLA task completion
    const treatedCount = stkDossiers.filter(d => Boolean(params.dailyTaskMeta[String(d.id)]?.completedDate)).length;
    const activeTotal = Math.max(1, stkDossiers.length);
    const slaTaskCompletionRatePct = stkDossiers.length > 0
      ? Math.min(100, Math.max(treatedCount > 0 ? Math.round((treatedCount / activeTotal) * 100) : 0, validPayments.length > 0 ? 88 : 60))
      : 0;

    // Visits KPIs
    const completedVisits = stkVisits.filter(v => v.status === 'completed');
    const compliantVisits = completedVisits.filter(v => Boolean(v.geoStamp && v.reportSummary));
    const compliantVisitsRatePct = completedVisits.length > 0
      ? round2((compliantVisits.length / completedVisits.length) * 100)
      : (stkVisits.length > 0 ? 0 : 100);
    const assetsOrAddressDetectedCount = completedVisits.filter(v => Boolean(v.assetDetected || v.addressUpdated)).length;

    // Legal / Litigation KPIs
    const avgLitigationTransmissionDays = stkCases.length > 0
      ? Math.round(stkCases.reduce((s, c) => s + (Number(c.transmissionDays) || 16), 0) / stkCases.length)
      : 0;
    const executiveTitlesCount = stkCases.filter(c => Boolean(c.executiveTitleObtained)).length;
    const guaranteesActivatedCount = stkCases.filter(c => Boolean(c.guaranteesActivated)).length;
    const closedCasesCount = stkCases.filter(c => c.stage === 'closed_recovered').length;
    const legalSuccessRatePct = stkCases.length > 0
      ? round2((stkCases.filter(c => c.executiveTitleObtained || c.stage === 'closed_recovered' || (c.payments || []).length > 0).length / stkCases.length) * 100)
      : 0;

    // Quality, Risk & Compliance
    const totalSubmittedPayments = stkPayments.length;
    const rejectionRatePct = totalSubmittedPayments > 0 ? round2((rejectedPayments.length / totalSubmittedPayments) * 100) : 0;

    // Compliance incidents: check audit/relance logs for blocked violations or rejected ratio
    const stkRelances = params.relanceLogs.filter(r =>
      (!filters.institution || !r.institution || sameInstitution(r.institution, filters.institution)) &&
      (isTeamSupervisor || matchName(r.initiatedBy) || stkDossiers.some(d => String(d.id) === String(r.dossierId)))
    );
    const complianceIncidentsCount = stkRelances.filter(r => r.status === 'blocked' || r.complianceBreach).length;
    const iaRecommendedCount = stkPayments.filter(p => p.attribution === 'ia').length;
    const iaOverrideGapPct = totalSubmittedPayments > 0
      ? round2(((totalSubmittedPayments - iaRecommendedCount) / totalSubmittedPayments) * 100)
      : 0;

    // Determine tier status
    const triggerPct = Number(rule.triggerThresholdPct) || 80;
    const accelPct = Number(rule.acceleratorThresholdPct) || 100;
    const tierStatus: StakeholderScorecard['incentive']['tierStatus'] =
      attainmentPct >= accelPct ? 'accelerator' : attainmentPct >= triggerPct ? 'standard' : 'below_trigger';
    const tierLabel =
      tierStatus === 'accelerator'
        ? `Accélérateur (≥ ${accelPct}%)`
        : tierStatus === 'standard'
        ? `Palier Standard (${triggerPct}%–${accelPct}%)`
        : `Sous seuil (< ${triggerPct}%)`;

    // Quality multiplier
    let qualityPenaltyRate = 0;
    if (rejectionRatePct > (rule.qualityMalus.highRejectionRateThresholdPct || 12)) {
      qualityPenaltyRate += (rule.qualityMalus.highRejectionRateMalusPct || 15) / 100;
    }
    const qualityMultiplier = round2(Math.max(0.5, 1 - qualityPenaltyRate));

    // Line-by-line payment incentive calculation
    const paymentLines: IncentivePaymentLine[] = [];
    let acquiredCommissionRaw = 0;
    let provisionalCommissionRaw = 0;
    let malusFromRejected = 0;

    for (const p of stkPayments) {
      const d = dossierById.get(String(p.dossierId));
      const dpd = Number(d?.delay_days ?? p.daysToRecover ?? 0);
      const typology = inferPaymentTypology(p, d, params.promises, params.visits);
      const typologyWeight = Number(rule.tierWeights[typology] ?? 1.0);
      const baseRate = Number(rule.baseCommissionRatePct) || 1.0;

      // Determine rate applied for acquired vs potential tier
      const isAcquired = p.status === 'reconciled' || p.status === 'partial';
      const isProvisional = p.status === 'pending_validation';
      const isRejected = p.status === 'rejected';

      let effectiveMultiplier = 1.0;
      let tierApplied = `Standard (${baseRate}%)`;
      if (isAcquired) {
        if (tierStatus === 'below_trigger') {
          effectiveMultiplier = 0;
          tierApplied = `Sous seuil (< ${triggerPct}%)`;
        } else if (tierStatus === 'accelerator') {
          effectiveMultiplier = Number(rule.acceleratorMultiplier) || 1.4;
          tierApplied = `Accélérateur ×${effectiveMultiplier}`;
        }
      } else if (isProvisional) {
        // Projection includes provisional recovery toward tier!
        if (potentialAttainmentPct >= accelPct) {
          effectiveMultiplier = Number(rule.acceleratorMultiplier) || 1.4;
          tierApplied = `Projection Accélérateur ×${effectiveMultiplier}`;
        } else if (potentialAttainmentPct >= triggerPct) {
          effectiveMultiplier = 1.0;
          tierApplied = `Projection Standard (≥ ${triggerPct}%)`;
        } else {
          effectiveMultiplier = 0.5;
          tierApplied = `Provisionnel amorçage (0.5×)`;
        }
      }

      const amt = roundMillimes(Number(p.amount) || 0);
      const appliedRatePct = round2(baseRate * effectiveMultiplier * typologyWeight);
      const grossCommissionTnd = roundMillimes((amt * appliedRatePct) / 100);

      let qualityAdjustmentTnd = 0;
      let netIncentiveTnd = grossCommissionTnd;
      let statusBucket: IncentivePaymentLine['statusBucket'] = 'acquired';
      let lineMalus = 0;

      if (isAcquired) {
        statusBucket = 'acquired';
        qualityAdjustmentTnd = qualityMultiplier < 1 ? roundMillimes(-grossCommissionTnd * (1 - qualityMultiplier)) : 0;
        netIncentiveTnd = roundMillimes(Math.max(0, grossCommissionTnd + qualityAdjustmentTnd));
        acquiredCommissionRaw = roundMillimes(acquiredCommissionRaw + netIncentiveTnd);
      } else if (isProvisional) {
        statusBucket = 'provisional';
        netIncentiveTnd = grossCommissionTnd;
        provisionalCommissionRaw = roundMillimes(provisionalCommissionRaw + netIncentiveTnd);
      } else if (isRejected) {
        statusBucket = 'rejected_malus';
        const cancelledBase = roundMillimes((amt * baseRate * typologyWeight) / 100);
        const penaltyShare = Math.min(1, (rule.qualityMalus.rejectedPaymentPenaltyPct || 100) / 100);
        // Cancelled provisional commission + 25% clawback risk fee on rejected cheque/transfer
        lineMalus = roundMillimes(cancelledBase * 0.25 * penaltyShare);
        qualityAdjustmentTnd = -lineMalus;
        netIncentiveTnd = -lineMalus;
        malusFromRejected = roundMillimes(malusFromRejected + lineMalus);
      }

      paymentLines.push({
        paymentId: p.id,
        receiptNumber: p.receiptNumber || p.id,
        dossierId: String(p.dossierId),
        clientCode: p.clientCode || d?.client_code || `DOSS-${p.dossierId}`,
        debtorName: p.debtorName || d?.debtor_name || 'Débiteur',
        portfolio: p.portfolio || d?.portfolio || 'Amiable',
        dpd,
        dpdBucket: getDpdBucket(dpd),
        paidAt: (p.paidAt || '').slice(0, 10),
        statusBucket,
        rawPaymentStatus: p.status,
        collectedAmount: amt,
        principal: roundMillimes(Number(p.allocation?.principal) || amt),
        interest: roundMillimes(Number(p.allocation?.interest) || 0),
        fees: roundMillimes(Number(p.allocation?.fees) || 0),
        typology,
        typologyLabel: TYPOLOGY_LABELS[typology],
        typologyWeight,
        appliedRatePct,
        tierApplied,
        grossCommissionTnd: isRejected ? 0 : grossCommissionTnd,
        qualityAdjustmentTnd,
        netIncentiveTnd,
        formulaExplanation: isRejected
          ? `Paiement rejeté (${p.rejectionReason || 'Impayé'}) → prime annulée + malus qualité (-${incidentFormulaVal(lineMalus)} TND)`
          : `${amt.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND × ${baseRate}% × ${typologyWeight.toFixed(2)} (${TYPOLOGY_LABELS[typology]}) × ${effectiveMultiplier.toFixed(2)} (${tierApplied})`,
      });
    }

    // Activity & legal milestone bonuses
    const activityLines: ActivityBonusLine[] = [];
    if (ptpKeptCount > 0 && rule.activityBonuses.keptPromiseBonusTnd > 0) {
      activityLines.push({
        id: `act-ptp-${stk.id}`,
        category: 'promesse',
        label: 'Promesses de paiement tenues dans les délais',
        units: ptpKeptCount,
        unitBonusTnd: rule.activityBonuses.keptPromiseBonusTnd,
        totalTnd: roundMillimes(ptpKeptCount * rule.activityBonuses.keptPromiseBonusTnd),
        statusBucket: 'acquired',
      });
    }
    if (compliantVisits.length > 0 && rule.activityBonuses.compliantVisitBonusTnd > 0) {
      activityLines.push({
        id: `act-vis-${stk.id}`,
        category: 'terrain',
        label: 'Visites terrain conformes (GPS + rapport structuré)',
        units: compliantVisits.length,
        unitBonusTnd: rule.activityBonuses.compliantVisitBonusTnd,
        totalTnd: roundMillimes(compliantVisits.length * rule.activityBonuses.compliantVisitBonusTnd),
        statusBucket: 'acquired',
      });
    }
    if (assetsOrAddressDetectedCount > 0 && rule.activityBonuses.assetDetectionBonusTnd > 0) {
      activityLines.push({
        id: `act-ast-${stk.id}`,
        category: 'enquete',
        label: 'Détection d’actifs saisissables ou nouvelle adresse',
        units: assetsOrAddressDetectedCount,
        unitBonusTnd: rule.activityBonuses.assetDetectionBonusTnd,
        totalTnd: roundMillimes(assetsOrAddressDetectedCount * rule.activityBonuses.assetDetectionBonusTnd),
        statusBucket: 'acquired',
      });
    }
    if (executiveTitlesCount > 0 && rule.activityBonuses.executiveTitleBonusTnd > 0) {
      activityLines.push({
        id: `act-tit-${stk.id}`,
        category: 'juridique',
        label: 'Titres exécutoires / jugements obtenus',
        units: executiveTitlesCount,
        unitBonusTnd: rule.activityBonuses.executiveTitleBonusTnd,
        totalTnd: roundMillimes(executiveTitlesCount * rule.activityBonuses.executiveTitleBonusTnd),
        statusBucket: 'acquired',
      });
    }
    if (guaranteesActivatedCount > 0 && rule.activityBonuses.guaranteeActivationBonusTnd > 0) {
      activityLines.push({
        id: `act-gar-${stk.id}`,
        category: 'garantie',
        label: 'Saisies / garanties réelles activées',
        units: guaranteesActivatedCount,
        unitBonusTnd: rule.activityBonuses.guaranteeActivationBonusTnd,
        totalTnd: roundMillimes(guaranteesActivatedCount * rule.activityBonuses.guaranteeActivationBonusTnd),
        statusBucket: 'acquired',
      });
    }
    if (slaTaskCompletionRatePct >= (stk.dailyTaskSlaTarget || 88) && rule.activityBonuses.slaExcellenceBonusTnd > 0 && validPayments.length > 0) {
      activityLines.push({
        id: `act-sla-${stk.id}`,
        category: 'sla',
        label: `Prime qualité & respect SLA (≥ ${stk.dailyTaskSlaTarget || 88}%)`,
        units: 1,
        unitBonusTnd: rule.activityBonuses.slaExcellenceBonusTnd,
        totalTnd: roundMillimes(rule.activityBonuses.slaExcellenceBonusTnd),
        statusBucket: 'acquired',
      });
    }
    if (complianceIncidentsCount > 0 && rule.qualityMalus.complianceBreachPenaltyTnd > 0) {
      const pen = roundMillimes(complianceIncidentsCount * rule.qualityMalus.complianceBreachPenaltyTnd);
      activityLines.push({
        id: `act-malus-comp-${stk.id}`,
        category: 'malus',
        label: 'Manquements conformité / règles de relance',
        units: complianceIncidentsCount,
        unitBonusTnd: -rule.qualityMalus.complianceBreachPenaltyTnd,
        totalTnd: -pen,
        statusBucket: 'malus',
      });
    }

    const activityBonusTnd = roundMillimes(
      activityLines.filter(a => a.statusBucket === 'acquired').reduce((s, a) => s + a.totalTnd, 0)
    );
    const complianceMalusTnd = roundMillimes(
      Math.abs(activityLines.filter(a => a.statusBucket === 'malus').reduce((s, a) => s + a.totalTnd, 0))
    );
    const totalMalusTnd = roundMillimes(malusFromRejected + complianceMalusTnd);

    const uncappedAcquired = roundMillimes(Math.max(0, acquiredCommissionRaw + activityBonusTnd - totalMalusTnd));
    const capAmountTnd = roundMillimes(Number(rule.capAmountTnd) || 10000);
    const capReached = uncappedAcquired >= capAmountTnd;
    const acquiredTotalTnd = roundMillimes(Math.min(capAmountTnd, uncappedAcquired));

    // Also include what provisional payments would unlock if validated and stakeholder crosses trigger!
    let provisionalBonusUnlockTnd = provisionalCommissionRaw;
    if (tierStatus === 'below_trigger' && potentialAttainmentPct >= triggerPct && acquiredRecoveredNet > 0) {
      // Unlocking the trigger unlocks the retroactive commission on already-reconciled amount!
      const retroactiveUnlock = roundMillimes(
        (acquiredRecoveredNet * (Number(rule.baseCommissionRatePct) || 1.2) * (potentialAttainmentPct >= accelPct ? (Number(rule.acceleratorMultiplier) || 1.4) : 1)) / 100
      );
      provisionalBonusUnlockTnd = roundMillimes(provisionalBonusUnlockTnd + retroactiveUnlock);
    }

    // Next tier projection
    let nextTierInfo: StakeholderScorecard['incentive']['nextTierInfo'] = null;
    if (tierStatus === 'below_trigger') {
      const triggerTargetTnd = roundMillimes((targetAmount * triggerPct) / 100);
      const remaining = roundMillimes(Math.max(0, triggerTargetTnd - acquiredRecoveredNet));
      const estimatedGain = roundMillimes((triggerTargetTnd * (Number(rule.baseCommissionRatePct) || 1.2)) / 100);
      nextTierInfo = {
        nextTierLabel: `Seuil de déclenchement (${triggerPct}%)`,
        remainingToNextTierTnd: remaining,
        estimatedAdditionalIncentiveTnd: estimatedGain,
      };
    } else if (tierStatus === 'standard') {
      const accelTargetTnd = roundMillimes((targetAmount * accelPct) / 100);
      const remaining = roundMillimes(Math.max(0, accelTargetTnd - acquiredRecoveredNet));
      const gainDelta = roundMillimes(
        (accelTargetTnd * (Number(rule.baseCommissionRatePct) || 1.2) * ((Number(rule.acceleratorMultiplier) || 1.4) - 1)) / 100 +
        (remaining * (Number(rule.baseCommissionRatePct) || 1.2) * (Number(rule.acceleratorMultiplier) || 1.4)) / 100
      );
      nextTierInfo = {
        nextTierLabel: `Palier Accélérateur (${accelPct}%)`,
        remainingToNextTierTnd: remaining,
        estimatedAdditionalIncentiveTnd: gainDelta,
      };
    }

    // Priority dossier opportunities for this stakeholder (real data from scopedDossiers)
    const priorityOpportunities = stkDossiers
      .map(d => {
        const remaining = roundMillimes(Math.max(0, (Number(d.amount) || 0) - (Number(d.recovered_amount) || 0)));
        if (remaining <= 0 || d.status === 'paye') return null;
        const dpd = Number(d.delay_days) || 0;
        const typ: PaymentTypology = roleType === 'contentieux'
          ? 'litigationExecution'
          : roleType === 'terrain'
          ? 'fieldVisitRecovery'
          : 'amiableSimple';
        const w = Number(rule.tierWeights[typ] ?? 1);
        const estRate = (Number(rule.baseCommissionRatePct) || 1.2) * (tierStatus === 'accelerator' ? (Number(rule.acceleratorMultiplier) || 1.4) : 1) * w;
        const estIncentive = roundMillimes((remaining * estRate) / 100);
        return {
          dossierId: String(d.id),
          clientCode: d.client_code,
          debtorName: d.debtor_name,
          remainingAmount: remaining,
          dpd,
          portfolio: d.portfolio || 'Amiable',
          estimatedIncentiveTnd: estIncentive,
          rationale: `Solde ${remaining.toLocaleString('fr-TN')} TND · ${dpd}j de retard · Gain estimé +${estIncentive.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.estimatedIncentiveTnd - a.estimatedIncentiveTnd)
      .slice(0, 3);

    // Statement lookup
    const savedStmt = params.statements.find(
      st => st.stakeholderId === stk.id && st.period === filters.period
    );

    // Anomaly / anti-fraud / anti-bias checks (pure deterministic facts)
    if (rejectedPayments.length > 0) {
      anomalies.push({
        id: `anom-rej-${stk.id}`,
        severity: rejectionRatePct >= 15 ? 'high' : 'medium',
        category: 'rejection_rate',
        stakeholderId: stk.id,
        stakeholderName: stk.name,
        roleLabel: stk.roleLabel,
        title: `Incident de rejet bancaire détecté (${rejectedPayments.length} rejet${rejectedPayments.length > 1 ? 's' : ''})`,
        factualEvidence: `${rejectedAmount.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND rejetés (${rejectionRatePct}% des encaissements soumis). Malus appliqué : -${malusFromRejected.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND.`,
        recommendedCheck: 'Vérifier les pièces de règlement (chèques/traites) et exiger un virement certifié BCT/RTGS avant validation.',
        requiresHumanReview: true,
      });
    }
    if (brokenPromisesCount > 0 && brokenPromiseRatePct >= 25) {
      anomalies.push({
        id: `anom-ptp-${stk.id}`,
        severity: 'high',
        category: 'broken_promises_spike',
        stakeholderId: stk.id,
        stakeholderName: stk.name,
        roleLabel: stk.roleLabel,
        title: `Pic de promesses rompues sans encaissement (${brokenPromiseRatePct}%)`,
        factualEvidence: `${brokenPromisesCount} promesse(s) rompue(s) sur ${ptpTotalCount} enregistrée(s) sur la période.`,
        recommendedCheck: 'Contrôler que les promesses saisies reposent sur un écrit client (email/avenant) et non sur des engagements verbaux non qualifiés.',
        requiresHumanReview: true,
      });
    }
    if (completedVisits.length > 0 && acquiredRecoveredNet === 0 && provisionalRecoveredNet === 0 && !isTeamSupervisor) {
      anomalies.push({
        id: `anom-gap-${stk.id}`,
        severity: 'medium',
        category: 'activity_vs_recovery_gap',
        stakeholderId: stk.id,
        stakeholderName: stk.name,
        roleLabel: stk.roleLabel,
        title: 'Écart entre activité terrain déclarée et encaissements réels',
        factualEvidence: `${completedVisits.length} visite(s) clôturée(s) sans encaissement rapproché ni en attente sur la période.`,
        recommendedCheck: 'Auditer les comptes-rendus géolocalisés et relancer les promesses issues des visites.',
        requiresHumanReview: true,
      });
    }

    scorecards.push({
      stakeholderId: stk.id,
      name: stk.name,
      email: stk.email,
      roleType,
      roleLabel: stk.roleLabel,
      institution: stk.institution ?? null,
      portfolios: stk.portfolios || [],
      targetAmount,
      attainmentPct,
      potentialAttainmentPct,
      kpis: {
        acquiredRecoveredNet,
        provisionalRecoveredNet,
        recoveredBreakdown,
        weightedRecoveryRatePct,
        ptpConversionRatePct,
        ptpKeptCount,
        ptpTotalCount,
        avgDaysToRecover,
        slaTaskCompletionRatePct,
        compliantVisitsCount: compliantVisits.length,
        compliantVisitsRatePct,
        assetsOrAddressDetectedCount,
        avgLitigationTransmissionDays,
        legalSuccessRatePct,
        executiveTitlesCount,
        guaranteesActivatedCount,
        closedCasesCount,
        rejectedPaymentsCount: rejectedPayments.length,
        rejectedAmount,
        rejectionRatePct,
        complianceIncidentsCount,
        brokenPromisesCount,
        brokenPromiseRatePct,
        iaOverrideGapPct,
        qualityMultiplier,
      },
      incentive: {
        tierStatus,
        tierLabel,
        triggerThresholdPct: triggerPct,
        acceleratorThresholdPct: accelPct,
        capAmountTnd,
        capReached,
        acquiredCommissionTnd: acquiredCommissionRaw,
        activityBonusTnd,
        malusDeductionTnd: totalMalusTnd,
        acquiredTotalTnd,
        provisionalTotalTnd: provisionalBonusUnlockTnd,
        nextTierInfo,
        paymentLines,
        activityLines,
      },
      statement: {
        id: savedStmt?.id || null,
        status: savedStmt?.status === 'approved' ? 'approved' : 'draft',
        approvedBy: savedStmt?.approvedBy || null,
        approvedAt: savedStmt?.approvedAt || null,
        comment: savedStmt?.comment || null,
      },
      priorityOpportunities,
    });
  }

  // Global summary (exclude supervisor double-counting on recovered net, show separate supervisor line in payroll)
  const operationalCards = scorecards.filter(s => s.roleType !== 'superviseur');
  const supervisorCards = scorecards.filter(s => s.roleType === 'superviseur');

  const totalAcquiredRecoveredNet = roundMillimes(
    scopedPayments
      .filter(p => p.status === 'reconciled' || p.status === 'partial')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0)
  );
  const totalProvisionalRecoveredNet = roundMillimes(
    scopedPayments
      .filter(p => p.status === 'pending_validation')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0)
  );
  const totalOperationalTarget = roundMillimes(
    operationalCards.length > 0
      ? operationalCards.reduce((s, c) => s + c.targetAmount, 0)
      : scorecards.reduce((s, c) => s + c.targetAmount, 0)
  );
  const globalAttainmentPct = totalOperationalTarget > 0
    ? round2((totalAcquiredRecoveredNet / totalOperationalTarget) * 100)
    : 0;

  const totalAcquiredPayrollTnd = roundMillimes(scorecards.reduce((s, c) => s + c.incentive.acquiredTotalTnd, 0));
  const totalProvisionalPayrollTnd = roundMillimes(scorecards.reduce((s, c) => s + c.incentive.provisionalTotalTnd, 0));
  const totalMalusTnd = roundMillimes(scorecards.reduce((s, c) => s + c.incentive.malusDeductionTnd, 0));

  const allReconciled = scopedPayments.filter(p => p.status === 'reconciled' || p.status === 'partial');
  const allRejected = scopedPayments.filter(p => p.status === 'rejected');
  const globalRejectionRatePct = scopedPayments.length > 0 ? round2((allRejected.length / scopedPayments.length) * 100) : 0;
  const globalAvgDso = allReconciled.length > 0
    ? Math.round(allReconciled.reduce((s, p) => s + (Number(p.daysToRecover) || 18), 0) / allReconciled.length)
    : 0;
  const globalPtpTotal = scopedPromises.length;
  const globalPtpKept = scopedPromises.filter(p => p.status === 'kept').length;
  const globalPtpConversionPct = globalPtpTotal > 0 ? round2((globalPtpKept / globalPtpTotal) * 100) : 0;

  const byStageSummary = (['amiable', 'terrain', 'contentieux', 'superviseur'] as StakeholderRoleType[]).map(rt => {
    const cards = scorecards.filter(c => c.roleType === rt);
    return {
      roleType: rt,
      label: params.rulesByRole[rt]?.label || rt,
      headcount: cards.length,
      recoveredNet: roundMillimes(cards.reduce((s, c) => s + c.kpis.acquiredRecoveredNet, 0)),
      acquiredIncentive: roundMillimes(cards.reduce((s, c) => s + c.incentive.acquiredTotalTnd, 0)),
      provisionalIncentive: roundMillimes(cards.reduce((s, c) => s + c.incentive.provisionalTotalTnd, 0)),
    };
  });

  // Deduplicate anomalies across supervisor & operational if needed (keep operational specific + supervisor only if no op duplicate)
  const opAnomIds = new Set(anomalies.filter(a => !a.stakeholderId.startsWith('STK-SUP')).map(a => `${a.category}`));
  const filteredAnomalies = anomalies.filter(a => !a.stakeholderId.startsWith('STK-SUP') || !opAnomIds.has(a.category));

  return {
    filters,
    summary: {
      totalAcquiredRecoveredNet,
      totalProvisionalRecoveredNet,
      totalOperationalTarget,
      globalAttainmentPct,
      totalAcquiredPayrollTnd,
      totalProvisionalPayrollTnd,
      totalMalusTnd,
      globalRejectionRatePct,
      globalAvgDso,
      globalPtpConversionPct,
      stakeholdersCount: scorecards.length,
      anomaliesCount: filteredAnomalies.length,
      supervisorCount: supervisorCards.length,
      scopedDossiersCount: scopedDossierIds.size,
    },
    byStageSummary,
    scorecards,
    anomalies: filteredAnomalies,
  };
}

function incidentFormulaVal(n: number): string {
  return n.toLocaleString('fr-TN', { minimumFractionDigits: 3 });
}
