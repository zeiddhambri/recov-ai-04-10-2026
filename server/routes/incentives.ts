import { Router, Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { db } from '../db/dataStore';
import { getRepository, scopedDossiers, type ActorRef } from '../db/repo';
import { requireRole } from '../auth';
import { validate } from '../validation';
import {
  computeStakeholderKpisAndIncentives,
  roundMillimes,
  type DpdBucketFilter,
  type PeriodFilter,
  type RoleIncentiveRule,
  type StakeholderRoleType,
} from '../lib/incentiveEngine';

const router = Router();

function actorOf(req: Request): ActorRef {
  const auth = req.auth!;
  return { sub: auth.sub, email: auth.email, role: auth.role, institution: auth.institution ?? null };
}

function parseFilters(req: Request) {
  const q = req.query || {};
  const periodRaw = String(q.period || 'month');
  const period: PeriodFilter = ['day', 'week', 'month', 'quarter', 'year'].includes(periodRaw)
    ? (periodRaw as PeriodFilter)
    : 'month';
  const dpdRaw = String(q.dpdBucket || 'all');
  const dpdBucket: DpdBucketFilter = ['all', '0-30', '31-60', '61-90', '90+'].includes(dpdRaw)
    ? (dpdRaw as DpdBucketFilter)
    : 'all';
  const roleRaw = String(q.roleType || 'all');
  const roleType: 'all' | StakeholderRoleType = ['all', 'amiable', 'terrain', 'contentieux', 'superviseur'].includes(roleRaw)
    ? (roleRaw as 'all' | StakeholderRoleType)
    : 'all';

  return {
    period,
    portfolio: String(q.portfolio || 'all'),
    dpdBucket,
    roleType,
    stakeholderId: String(q.stakeholderId || 'all'),
    institution: req.auth?.institution || null,
  };
}

async function computeDashboardState(filters: ReturnType<typeof parseFilters>, overrideRules?: Record<string, RoleIncentiveRule>, targetScalePct = 100) {
  const dossiers = await scopedDossiers(filters.institution);
  const rulesByRole = overrideRules || db.getIncentiveRules();

  return computeStakeholderKpisAndIncentives({
    dossiers,
    payments: db.getRecoveryPayments(),
    promises: db.getPromises(),
    visits: db.getFieldVisits(),
    litigationCases: db.getLitigationCases(),
    relanceLogs: db.getRelanceLogs(),
    dailyTaskMeta: db.getDailyTaskMeta(),
    stakeholders: db.getStakeholders(),
    rulesByRole,
    statements: db.getIncentiveStatements(),
    filters: { ...filters, targetScalePct },
  });
}

// ======================================================
// 1. DASHBOARD KPIs & INCENTIVES TEMPS RÉEL
// ======================================================
router.get('/dashboard', async (req: Request, res: Response) => {
  try {
    const filters = parseFilters(req);
    const result = await computeDashboardState(filters);
    res.json({
      ...result,
      rulesByRole: db.getIncentiveRules(),
      generatedAt: new Date().toISOString(),
    });
  } catch (e: any) {
    console.error('[incentives.dashboard]', e?.message);
    res.status(500).json({ error: 'Erreur lors du calcul des KPIs et incentives.' });
  }
});

// ======================================================
// 2. BARÈMES & RÈGLES PARAMÉTRABLES
// ======================================================
router.get('/rules', (_req: Request, res: Response) => {
  res.json({ rulesByRole: db.getIncentiveRules() });
});

const roleRuleSchema = z.object({
  label: z.string().min(2).max(120).optional(),
  triggerThresholdPct: z.coerce.number().min(0).max(100),
  acceleratorThresholdPct: z.coerce.number().min(50).max(200),
  baseCommissionRatePct: z.coerce.number().min(0).max(20),
  acceleratorMultiplier: z.coerce.number().min(1).max(5),
  capAmountTnd: z.coerce.number().min(500).max(250000),
  tierWeights: z.object({
    amiableSimple: z.coerce.number().min(0.1).max(5),
    brokenPromiseRecovered: z.coerce.number().min(0.1).max(5),
    fieldVisitRecovery: z.coerce.number().min(0.1).max(5),
    litigationExecution: z.coerce.number().min(0.1).max(5),
  }),
  activityBonuses: z.object({
    keptPromiseBonusTnd: z.coerce.number().min(0).max(5000),
    compliantVisitBonusTnd: z.coerce.number().min(0).max(5000),
    assetDetectionBonusTnd: z.coerce.number().min(0).max(5000),
    executiveTitleBonusTnd: z.coerce.number().min(0).max(10000),
    guaranteeActivationBonusTnd: z.coerce.number().min(0).max(10000),
    slaExcellenceBonusTnd: z.coerce.number().min(0).max(5000),
  }),
  qualityMalus: z.object({
    rejectedPaymentPenaltyPct: z.coerce.number().min(0).max(100),
    highRejectionRateThresholdPct: z.coerce.number().min(1).max(100),
    highRejectionRateMalusPct: z.coerce.number().min(0).max(100),
    complianceBreachPenaltyTnd: z.coerce.number().min(0).max(5000),
  }),
});

const updateRulesSchema = z.object({
  roleType: z.enum(['amiable', 'terrain', 'contentieux', 'superviseur']),
  rule: roleRuleSchema,
});

router.put('/rules', requireRole('admin', 'manager'), validate(updateRulesSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const { roleType, rule } = req.body as { roleType: StakeholderRoleType; rule: RoleIncentiveRule };
  if (rule.acceleratorThresholdPct < rule.triggerThresholdPct) {
    return res.status(400).json({ error: 'Le seuil accélérateur doit être supérieur ou égal au seuil de déclenchement.' });
  }

  const allRules = db.getIncentiveRules();
  const prev = allRules[roleType];
  allRules[roleType] = {
    ...prev,
    ...rule,
    label: rule.label || prev?.label || roleType,
  };
  db.setIncentiveRules(allRules);

  await getRepository().appendAudit({
    action: 'INCENTIVE_RULES_UPDATED',
    details: `Barème incentive mis à jour pour profil ${roleType} (taux ${rule.baseCommissionRatePct}%, seuil ${rule.triggerThresholdPct}%)`,
    actorEmail: actor.email,
    actorRole: actor.role,
    actorId: actor.sub,
    entityType: 'incentive_rules',
    entityId: roleType,
    before: prev,
    after: allRules[roleType],
  });

  res.json({ success: true, roleType, rulesByRole: allRules });
});

// ======================================================
// 3. SIMULATEUR D'IMPACT SUR LA MASSE DE PRIMES
// ======================================================
const simulateSchema = z.object({
  roleType: z.enum(['amiable', 'terrain', 'contentieux', 'superviseur']),
  rule: roleRuleSchema,
  targetScalePct: z.coerce.number().min(50).max(200).default(100),
  period: z.enum(['day', 'week', 'month', 'quarter', 'year']).default('month'),
  portfolio: z.string().default('all'),
  dpdBucket: z.enum(['all', '0-30', '31-60', '61-90', '90+']).default('all'),
});

router.post('/simulate', validate(simulateSchema), async (req: Request, res: Response) => {
  try {
    const { roleType, rule, targetScalePct, period, portfolio, dpdBucket } = req.body;
    const filters = {
      period: period as PeriodFilter,
      portfolio,
      dpdBucket: dpdBucket as DpdBucketFilter,
      roleType: 'all' as const,
      stakeholderId: 'all',
      institution: req.auth?.institution || null,
    };

    const currentRules = db.getIncentiveRules();
    const baseline = await computeDashboardState(filters, currentRules, 100);

    const simulatedRules = {
      ...currentRules,
      [roleType]: {
        ...currentRules[roleType],
        ...rule,
      },
    };
    const simulated = await computeDashboardState(filters, simulatedRules, targetScalePct);

    const perStakeholderDelta = simulated.scorecards.map(simCard => {
      const baseCard = baseline.scorecards.find(b => b.stakeholderId === simCard.stakeholderId);
      const baseAcquired = baseCard?.incentive.acquiredTotalTnd || 0;
      const simAcquired = simCard.incentive.acquiredTotalTnd;
      return {
        stakeholderId: simCard.stakeholderId,
        name: simCard.name,
        roleType: simCard.roleType,
        roleLabel: simCard.roleLabel,
        baselineAcquiredTnd: baseAcquired,
        simulatedAcquiredTnd: simAcquired,
        deltaTnd: roundMillimes(simAcquired - baseAcquired),
        baselineAttainmentPct: baseCard?.attainmentPct || 0,
        simulatedAttainmentPct: simCard.attainmentPct,
      };
    });

    res.json({
      baselineSummary: baseline.summary,
      simulatedSummary: simulated.summary,
      payrollDeltaTnd: roundMillimes(simulated.summary.totalAcquiredPayrollTnd - baseline.summary.totalAcquiredPayrollTnd),
      provisionalDeltaTnd: roundMillimes(simulated.summary.totalProvisionalPayrollTnd - baseline.summary.totalProvisionalPayrollTnd),
      perStakeholderDelta,
    });
  } catch (e: any) {
    console.error('[incentives.simulate]', e?.message);
    res.status(500).json({ error: 'Erreur lors de la simulation du barème.' });
  }
});

// ======================================================
// 4. APPROBATION DE DÉCOMPTE MENSUEL (MANAGER / ADMIN)
// ======================================================
const approveStatementSchema = z.object({
  period: z.enum(['day', 'week', 'month', 'quarter', 'year']).default('month'),
  comment: z.string().max(500).optional(),
});

router.post('/statements/:stakeholderId/approve', requireRole('admin', 'manager'), validate(approveStatementSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const stakeholderId = String(req.params.stakeholderId);
  const { period, comment } = req.body;

  const filters = {
    period: period as PeriodFilter,
    portfolio: 'all',
    dpdBucket: 'all' as DpdBucketFilter,
    roleType: 'all' as const,
    stakeholderId,
    institution: actor.institution ?? null,
  };

  const state = await computeDashboardState(filters);
  const card = state.scorecards.find(s => s.stakeholderId === stakeholderId);
  if (!card) return res.status(404).json({ error: 'Intervenant introuvable dans votre périmètre.' });

  const statements = db.getIncentiveStatements();
  const existingIdx = statements.findIndex(st => st.stakeholderId === stakeholderId && st.period === period);
  const record = {
    id: existingIdx >= 0 ? statements[existingIdx].id : `INC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`,
    stakeholderId,
    stakeholderName: card.name,
    roleType: card.roleType,
    period,
    status: 'approved',
    acquiredTotalTnd: card.incentive.acquiredTotalTnd,
    provisionalTotalTnd: card.incentive.provisionalTotalTnd,
    malusDeductionTnd: card.incentive.malusDeductionTnd,
    attainmentPct: card.attainmentPct,
    approvedBy: actor.email,
    approvedAt: new Date().toISOString(),
    comment: comment || 'Décompte vérifié et approuvé pour mise en paiement.',
  };

  if (existingIdx >= 0) statements[existingIdx] = record;
  else statements.unshift(record);

  db.save();
  await getRepository().appendAudit({
    action: 'INCENTIVE_STATEMENT_APPROVED',
    details: `Décompte incentive ${record.id} approuvé pour ${card.name} (${card.incentive.acquiredTotalTnd.toLocaleString('fr-TN')} TND acquis)`,
    actorEmail: actor.email,
    actorRole: actor.role,
    actorId: actor.sub,
    entityType: 'incentive_statement',
    entityId: record.id,
    after: record,
  });

  res.json({ success: true, statement: record });
});

// ======================================================
// 5. EXPORT CSV AUDITABLE DES RELEVÉS
// ======================================================
router.get('/export', async (req: Request, res: Response) => {
  const filters = parseFilters(req);
  const state = await computeDashboardState(filters);

  const header = 'ID Intervenant;Collaborateur;Profil;Institution;Période;Objectif (TND);Encaissé Validé (TND);Atteinte (%);Encaissé Provisionnel (TND);Conversion PTP (%);DSO (j);Taux Rejet (%);Palier;Prime Commission (TND);Primes Activité/Jalons (TND);Malus Qualité (TND);Prime Acquise À Payer (TND);Prime Provisionnelle (TND);Statut Décompte';
  const rows = state.scorecards.map(s => [
    s.stakeholderId,
    `"${s.name.replace(/"/g, '""')}"`,
    `"${s.roleLabel.replace(/"/g, '""')}"`,
    `"${(s.institution || 'Transverse').replace(/"/g, '""')}"`,
    filters.period,
    s.targetAmount.toFixed(3),
    s.kpis.acquiredRecoveredNet.toFixed(3),
    s.attainmentPct.toFixed(2),
    s.kpis.provisionalRecoveredNet.toFixed(3),
    s.kpis.ptpConversionRatePct.toFixed(1),
    String(s.kpis.avgDaysToRecover),
    s.kpis.rejectionRatePct.toFixed(1),
    `"${s.incentive.tierLabel}"`,
    s.incentive.acquiredCommissionTnd.toFixed(3),
    s.incentive.activityBonusTnd.toFixed(3),
    s.incentive.malusDeductionTnd.toFixed(3),
    s.incentive.acquiredTotalTnd.toFixed(3),
    s.incentive.provisionalTotalTnd.toFixed(3),
    s.statement.status === 'approved' ? `Approuvé (${s.statement.approvedBy || ''})` : 'Brouillon / En cours',
  ].join(';'));

  const csv = '\uFEFF' + [header, ...rows].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="relevé-incentives-${filters.period}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

// ======================================================
// 6. COACHING & DÉTECTION ANOMALIES IA (Gemini 4 Hydrogen)
// ======================================================
const aiCoachSchema = z.object({
  stakeholderId: z.string().min(1),
  period: z.enum(['day', 'week', 'month', 'quarter', 'year']).default('month'),
});

router.post('/ai-coach', validate(aiCoachSchema), async (req: Request, res: Response) => {
  const { stakeholderId, period } = req.body;
  const filters = {
    period: period as PeriodFilter,
    portfolio: 'all',
    dpdBucket: 'all' as DpdBucketFilter,
    roleType: 'all' as const,
    stakeholderId: 'all',
    institution: req.auth?.institution || null,
  };

  const state = await computeDashboardState(filters);
  const card = state.scorecards.find(s => s.stakeholderId === stakeholderId) || state.scorecards[0];
  if (!card) return res.status(404).json({ error: 'Aucun intervenant disponible dans votre périmètre.' });

  const relevantAnomalies = state.anomalies.filter(a => a.stakeholderId === card.stakeholderId);
  const nextTier = card.incentive.nextTierInfo;
  const topOpp = card.priorityOpportunities[0];

  const deterministicCoach = {
    headline: nextTier
      ? `${card.name} : encore ${nextTier.remainingToNextTierTnd.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND pour atteindre ${nextTier.nextTierLabel}`
      : `${card.name} : palier accélérateur atteint (${card.attainmentPct}%)`,
    tierProjectionText: nextTier
      ? `En encaissant ${nextTier.remainingToNextTierTnd.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND supplémentaires sur la période, vous débloquez un gain additionnel estimé à +${nextTier.estimatedAdditionalIncentiveTnd.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND (hors primes d'activité).`
      : `Vous bénéficiez déjà du multiplicateur accélérateur sur l'ensemble de vos encaissements validés. Plafond restant disponible : ${roundMillimes(Math.max(0, card.incentive.capAmountTnd - card.incentive.acquiredTotalTnd)).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND.`,
    recommendedFocusDossiers: card.priorityOpportunities.map(o => ({
      clientCode: o.clientCode,
      debtorName: o.debtorName,
      estimatedGainTnd: o.estimatedIncentiveTnd,
      action: card.roleType === 'terrain'
        ? 'Planifier visite ciblée avec justificatif GPS + exiger virement certifié'
        : card.roleType === 'contentieux'
        ? 'Activer exécution / garantie inscrite et notifier commandement de payer'
        : 'Déclencher relance directe DAF + proposer échéancier sécurisé par acompte',
    })),
    anomalyCommentary: relevantAnomalies.length > 0
      ? `${relevantAnomalies.length} signal(aux) de vigilance détecté(s) : ${relevantAnomalies.map(a => a.title).join(' ; ')}. Contrôle humain requis avant approbation du décompte.`
      : 'Aucune anomalie comportementale ou de rejet détectée sur les encaissements de la période.',
    guardrailNotice: 'Aide à la décision IA — Toutes les projections sont basées sur les soldes factuels en base et nécessitent une validation humaine.',
  };

  let engine = 'deterministic-incentive-coach';
  let coaching = deterministicCoach;

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== '0000') {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const factsPayload = {
        collaborator: card.name,
        role: card.roleLabel,
        attainmentPct: card.attainmentPct,
        acquiredRecoveredNetTnd: card.kpis.acquiredRecoveredNet,
        provisionalRecoveredNetTnd: card.kpis.provisionalRecoveredNet,
        targetTnd: card.targetAmount,
        acquiredIncentiveTnd: card.incentive.acquiredTotalTnd,
        provisionalIncentiveTnd: card.incentive.provisionalTotalTnd,
        nextTier: nextTier,
        topOpportunities: card.priorityOpportunities,
        anomalies: relevantAnomalies,
        topDossierCode: topOpp?.clientCode || null,
      };

      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Tu es un coach performance bancaire et auditeur conformité pour RecovAI (Tunisie).
À partir UNIQUEMENT des faits vérifiés ci-dessous (ne jamais inventer un chiffre, un dossier ou une règle), produis un coaching concis et actionnable en français :
${JSON.stringify(factsPayload, null, 2)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              tierProjectionText: { type: Type.STRING },
              anomalyCommentary: { type: Type.STRING },
            },
            required: ['headline', 'tierProjectionText', 'anomalyCommentary'],
          },
        },
      });

      const parsed = JSON.parse((resp.text || '{}').trim());
      if (parsed.headline && parsed.tierProjectionText) {
        coaching = {
          ...deterministicCoach,
          headline: parsed.headline,
          tierProjectionText: parsed.tierProjectionText,
          anomalyCommentary: parsed.anomalyCommentary || deterministicCoach.anomalyCommentary,
        };
        engine = 'gemini-4-hydrogen';
      }
    } catch (err: any) {
      console.warn('[incentives.ai-coach]', err?.message);
    }
  }

  res.json({
    engine,
    stakeholderId: card.stakeholderId,
    factualSnapshot: {
      attainmentPct: card.attainmentPct,
      acquiredIncentiveTnd: card.incentive.acquiredTotalTnd,
      provisionalIncentiveTnd: card.incentive.provisionalTotalTnd,
      nextTierInfo: card.incentive.nextTierInfo,
    },
    coaching,
    anomalies: relevantAnomalies,
    requiresHumanValidation: true,
  });
});

export default router;
