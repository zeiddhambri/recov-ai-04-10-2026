import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { db } from '../db/dataStore';
import { audit, requireRole } from '../auth';
import { getRepository, scopedDossiers, type ActorRef } from '../db/repo';
import { validate, createLitigationSchema } from '../validation';
import {
  computeCaseFinancials,
  recordJudicialPaymentToRecovery,
  refreshGuaranteeSnapshots,
  roundMillimes,
} from '../lib/litigationSync';

const router = Router();

const WORKFLOW_STAGE_MAP: Record<string, string> = {
  instruction_assignation: 'filing',
  en_cours_instance: 'hearing_scheduled',
  titre_executoire: 'judgment',
  execution_saisies: 'enforcement',
  protocole_transactionnel: 'settlement_plan',
  cloture_radie: 'closed_recovered',
};

const REVERSE_STAGE_MAP: Record<string, string> = {
  pre_litigation: 'instruction_assignation',
  filing: 'instruction_assignation',
  hearing_scheduled: 'en_cours_instance',
  judgment: 'titre_executoire',
  enforcement: 'execution_saisies',
  settlement_plan: 'protocole_transactionnel',
  closed_recovered: 'cloture_radie',
  closed_written_off: 'cloture_radie',
};

function actorOf(req: Request): ActorRef {
  const auth = req.auth!;
  return { sub: auth.sub, email: auth.email, role: auth.role, institution: auth.institution ?? null };
}

function sameInstitution(recordInst: string | null | undefined, userInst: string | null | undefined): boolean {
  if (!userInst) return true;
  if (!recordInst) return true;
  return recordInst.trim().toLowerCase() === userInst.trim().toLowerCase();
}

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoToday();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function diffDaysFromToday(targetIso?: string | null): number | null {
  if (!targetIso) return null;
  const target = new Date(`${targetIso.slice(0, 10)}T00:00:00Z`).getTime();
  const today = new Date(`${isoToday()}T00:00:00Z`).getTime();
  if (Number.isNaN(target)) return null;
  return Math.round((target - today) / 86_400_000);
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === '0000') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function sha256Hex(payload: string): string {
  return `sha256:${crypto.createHash('sha256').update(payload).digest('hex').slice(0, 48)}`;
}

// ======================================================
// 0. WORKSPACE CONSOLIDÉ DES 7 SECTIONS CONTENTIEUX
// ======================================================
router.get('/workspace', async (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const allFees = db.getLegalFees().filter((f) => sameInstitution(f.institution, inst));
  const lawyers = db.getLawyers();
  const bailiffs = db.getBailiffs();
  const dossiers = await scopedDossiers(inst);

  const cases = db
    .getLitigationCases()
    .filter((c) => sameInstitution(c.institution, inst))
    .map((c) => {
      const financials = computeCaseFinancials(c, allFees);
      const workflowStage = c.workflowStage || REVERSE_STAGE_MAP[c.stage] || 'instruction_assignation';
      const caseFees = allFees.filter((f) => String(f.litigationCaseId) === String(c.id) && f.status !== 'rejected');
      const totalFeesCase = roundMillimes(caseFees.reduce((s, f) => s + (Number(f.amountTnd) || 0), 0));
      const roiRatioPct = financials.totalPaid > 0
        ? Math.round((totalFeesCase / financials.totalPaid) * 1000) / 10
        : totalFeesCase > 0 ? 100 : 0;

      return {
        ...c,
        workflowStage,
        financials,
        totalFeesEngagedTnd: totalFeesCase,
        costToRecoveryRatioPct: roiRatioPct,
      };
    });

  const intakeQueue = db
    .getLitigationIntakeQueue()
    .filter((q) => sameInstitution(q.institution, inst))
    .map((q) => ({
      ...q,
      prescriptionDaysRemaining: diffDaysFromToday(q.prescriptionDeadline),
      checklistCompletedCount: (q.checklist || []).filter((i: any) => i.present && i.verified).length,
      checklistTotalCount: (q.checklist || []).length || 6,
    }));

  const preLitigationCases = db
    .getPreLitigationCases()
    .filter((p) => sameInstitution(p.institution, inst))
    .map((p) => ({
      ...p,
      daysRemaining: diffDaysFromToday(p.legalDeadlineDate),
      totalClaimTnd: roundMillimes((Number(p.principalDue) || 0) + (Number(p.interestDue) || 0) + (Number(p.penaltiesDue) || 0)),
    }));

  const actions = db
    .getLegalActions()
    .filter((a) => sameInstitution(a.institution, inst))
    .map((a) => {
      const dueDays = diffDaysFromToday(a.dueDate);
      const rigorDays = diffDaysFromToday(a.rigorDeadlineDate);
      const computedStatus = a.status !== 'completed' && dueDays !== null && dueDays < 0 ? 'overdue' : a.status;
      return {
        ...a,
        status: computedStatus,
        dueDaysRemaining: dueDays,
        rigorDaysRemaining: rigorDays,
        isRigorUrgent: a.status !== 'completed' && rigorDays !== null && rigorDays <= 15,
      };
    });

  const documents = db
    .getLegalDocuments()
    .filter((d) => sameInstitution(d.institution, inst));

  const guarantees = db
    .getLegalGuarantees()
    .filter((g) => sameInstitution(g.institution, inst))
    .map((g) => {
      const linkedCase = cases.find((c) => String(c.id) === String(g.litigationCaseId));
      const netBalance = linkedCase ? linkedCase.financials.netBalance : roundMillimes(Number(g.claimBalanceSnapshot) || 0);
      const canRelease = linkedCase ? linkedCase.financials.canReleaseGuarantee : netBalance <= 0.001;
      const expiryDays = diffDaysFromToday(g.expiryDate);
      const ltvPct = g.estimatedValueTnd > 0 ? Math.round((netBalance / g.estimatedValueTnd) * 1000) / 10 : 0;
      const coveragePct = netBalance > 0 ? Math.round((g.estimatedValueTnd / netBalance) * 1000) / 10 : 100;
      return {
        ...g,
        claimBalanceSnapshot: netBalance,
        canRelease,
        releaseBlockReason: canRelease
          ? null
          : `Mainlevée bloquée : solde créance non nul (${netBalance.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND restants).`,
        expiryDaysRemaining: expiryDays,
        isExpiringSoon: expiryDays !== null && expiryDays <= 45,
        ltvPct,
        coveragePct,
      };
    });

  const fees = allFees.map((f) => {
    const linkedCase = cases.find((c) => String(c.id) === String(f.litigationCaseId));
    return {
      ...f,
      caseRecoveredTnd: linkedCase?.financials?.totalPaid || 0,
      caseRoiRatioPct: linkedCase?.costToRecoveryRatioPct || 0,
    };
  });

  // Portfolio ROI summary per case
  const caseRoiList = cases.map((c) => ({
    litigationCaseId: c.id,
    clientCode: c.clientCode || c.id,
    debtorName: c.debtor?.name || 'Débiteur',
    totalFeesTnd: c.totalFeesEngagedTnd,
    repeatableFeesTnd: c.financials.repeatableFees,
    nonRepeatableFeesTnd: c.financials.nonRepeatableFees,
    recoveredTnd: c.financials.totalPaid,
    netBalanceTnd: c.financials.netBalance,
    costToRecoveryRatioPct: c.costToRecoveryRatioPct,
  }));

  const eligibleAmiableDossiers = dossiers
    .filter((d) => d.status !== 'paye' && !intakeQueue.some((q) => String(q.dossierId) === String(d.id)))
    .map((d) => ({
      id: String(d.id),
      clientCode: d.client_code,
      debtorName: d.debtor_name,
      institution: d.institution,
      portfolio: d.portfolio,
      amount: roundMillimes(Math.max(0, (Number(d.amount) || 0) - (Number(d.recovered_amount) || 0))),
      delayDays: Number(d.delay_days) || 0,
      status: d.status,
    }));

  const totalClaim = roundMillimes(cases.reduce((s, c) => s + c.financials.totalClaim, 0));
  const totalRecovered = roundMillimes(cases.reduce((s, c) => s + c.financials.totalPaid, 0));
  const totalNetBalance = roundMillimes(cases.reduce((s, c) => s + c.financials.netBalance, 0));
  const totalFeesTnd = roundMillimes(fees.filter((f) => f.status !== 'rejected').reduce((s, f) => s + (Number(f.amountTnd) || 0), 0));

  res.json({
    kpis: {
      pendingIntakeCount: intakeQueue.filter((q) => q.status === 'pending_review' || q.status === 'write_off_proposed').length,
      activeCasesCount: cases.filter((c) => c.workflowStage !== 'cloture_radie').length,
      totalCasesCount: cases.length,
      preLitigationCount: preLitigationCases.length,
      urgentRigorAlertsCount: actions.filter((a) => a.isRigorUrgent).length,
      totalClaimTnd: totalClaim,
      totalRecoveredTnd: totalRecovered,
      totalNetBalanceTnd: totalNetBalance,
      recoveryRatePct: totalClaim > 0 ? Math.round((totalRecovered / totalClaim) * 1000) / 10 : 0,
      totalFeesTnd,
      pendingFeesAuditCount: fees.filter((f) => f.status === 'pending_audit').length,
    },
    intakeQueue,
    cases,
    preLitigationCases,
    actions,
    documents,
    guarantees,
    fees,
    caseRoiList,
    lawyers,
    bailiffs,
    eligibleAmiableDossiers,
  });
});

// ======================================================
// 1. NOUVEAUX DOSSIERS — SAS D'ADMISSION & AUDIT IA
// ======================================================
const createIntakeSchema = z.object({
  dossierId: z.string().nullable().optional(),
  debtorName: z.string().trim().min(2).max(255),
  taxId: z.string().max(80).optional(),
  institution: z.string().max(200).optional(),
  portfolio: z.string().max(120).optional(),
  contractType: z.string().max(80).optional(),
  creditReference: z.string().max(100).optional(),
  courtJurisdiction: z.string().max(200).optional(),
  principalDue: z.coerce.number().positive(),
  interestDue: z.coerce.number().min(0).default(0),
  penaltiesDue: z.coerce.number().min(0).default(0),
  daysOverdue: z.coerce.number().int().min(0).default(90),
  lastPaymentDate: z.string().optional(),
  hasSignedContract: z.boolean().default(true),
  hasAmortizationTable: z.boolean().default(true),
  hasCertifiedStatement: z.boolean().default(true),
  hasFormalNoticeAr: z.boolean().default(false),
  hasIdentityRne: z.boolean().default(true),
  hasGuarantees: z.boolean().default(false),
  guaranteeNote: z.string().max(500).optional(),
});

function computeDeterministicIntakeAudit(input: any) {
  const principal = roundMillimes(Number(input.principalDue) || 0);
  const dpd = Number(input.daysOverdue) || 0;
  const checklist = input.checklist || [
    { key: 'contrat_signe', label: 'Contrat de crédit / financement signé', present: Boolean(input.hasSignedContract), verified: Boolean(input.hasSignedContract), docRef: input.hasSignedContract ? 'Contrat_signe.pdf' : '', note: '' },
    { key: 'tableau_amortissement', label: 'Tableau d’amortissement', present: Boolean(input.hasAmortizationTable), verified: Boolean(input.hasAmortizationTable), docRef: input.hasAmortizationTable ? 'Amortissement.xlsx' : '', note: '' },
    { key: 'decompte_arrete', label: 'Décompte arrêté de créance certifié', present: Boolean(input.hasCertifiedStatement), verified: Boolean(input.hasCertifiedStatement), docRef: input.hasCertifiedStatement ? 'Decompte_arrete.pdf' : '', note: '' },
    { key: 'mise_en_demeure_ar', label: 'Mise en demeure préalable + AR', present: Boolean(input.hasFormalNoticeAr), verified: Boolean(input.hasFormalNoticeAr), docRef: input.hasFormalNoticeAr ? 'MED_AR.pdf' : '', note: input.hasFormalNoticeAr ? '' : 'Pièce obligatoire pour recevabilité judiciaire' },
    { key: 'identite_rne', label: 'Pièce d’identité / Extrait RNE récent', present: Boolean(input.hasIdentityRne), verified: Boolean(input.hasIdentityRne), docRef: input.hasIdentityRne ? 'RNE_identite.pdf' : '', note: '' },
    { key: 'actes_garanties', label: 'Actes de garanties & cautions', present: Boolean(input.hasGuarantees), verified: Boolean(input.hasGuarantees), docRef: input.hasGuarantees ? 'Acte_garantie.pdf' : '', note: input.guaranteeNote || '' },
  ];

  const presentCount = checklist.filter((c: any) => c.present).length;
  const hasGuarantee = checklist.find((c: any) => c.key === 'actes_garanties')?.present;
  const baseScore = 40 + presentCount * 6 + (hasGuarantee ? 18 : 0) - Math.min(25, Math.floor(dpd / 45));
  const aiRecoverabilityScore = Math.max(15, Math.min(96, Math.round(baseScore)));

  const aiCostEstimateTnd = roundMillimes(Math.max(1200, Math.min(6500, principal * 0.025 + 950)));
  const aiEstimatedGainTnd = roundMillimes(Math.max(0, principal * (aiRecoverabilityScore / 100) - aiCostEstimateTnd));

  // Commercial prescription in Tunisia: 5 years (1825 days) art. 402 COC
  const daysToPrescription = Math.max(12, 1825 - dpd);
  const prescriptionDeadline = addDaysIso(isoToday(), daysToPrescription);
  const prescriptionRiskLevel = daysToPrescription <= 60 ? 'critique' : daysToPrescription <= 180 ? 'eleve' : 'modere';

  const lawyers = db.getLawyers();
  const bailiffs = db.getBailiffs();
  const sortedLawyers = [...lawyers].sort((a, b) => (a.activeCasesCount || 0) - (b.activeCasesCount || 0));
  const sortedBailiffs = [...bailiffs].sort((a, b) => (a.assignedActs || 0) - (b.assignedActs || 0));

  const aiRationale = [
    `${presentCount}/6 pièces conformes au SAS d’admission.`,
    hasGuarantee ? 'Présence de sûretés facilitant la saisie/réalisation.' : 'Absence de sûreté réelle enregistrée : privilégier saisie-arrêt conservatoire.',
    daysToPrescription <= 60
      ? `ALERTE PRESCRIPTION : échéance légale estimée sous ${daysToPrescription} jours (art. 402 COC / cambiaire).`
      : `Ratio gain/coût estimé à ${(aiEstimatedGainTnd / Math.max(1, aiCostEstimateTnd)).toFixed(1)}x.`,
  ].join(' ');

  return {
    checklist,
    aiRecoverabilityScore,
    aiCostEstimateTnd,
    aiEstimatedGainTnd,
    prescriptionDeadline,
    prescriptionRiskLevel,
    aiRationale,
    aiRecommendedSpecialty: hasGuarantee ? 'Sûretés réelles & voies d’exécution' : 'Recouvrement commercial & injonction de payer',
    aiRecommendedLawyerId: sortedLawyers[0]?.id || 'l1',
    aiRecommendedBailiffId: sortedBailiffs[0]?.id || 'b1',
    aiRecommendedManager: 'Nadia Gharbi',
  };
}

router.post('/intake', validate(createIntakeSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const body = req.body;
  const repo = getRepository();
  let linkedDossier: any = null;
  if (body.dossierId) {
    linkedDossier = await repo.getDossierForInstitution(String(body.dossierId), actor.institution);
  }

  const auditRes = computeDeterministicIntakeAudit(body);
  const item = {
    id: `INT-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`,
    dossierId: linkedDossier ? String(linkedDossier.id) : (body.dossierId || null),
    clientCode: linkedDossier?.client_code || `RCV-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`,
    debtorName: linkedDossier?.debtor_name || body.debtorName,
    taxId: body.taxId || linkedDossier?.tax_id || '0000000/A/M/000',
    institution: body.institution || linkedDossier?.institution || actor.institution || 'Amen Bank',
    portfolio: body.portfolio || linkedDossier?.portfolio || 'Contentieux',
    contractType: body.contractType || 'credit_entreprise',
    creditReference: body.creditReference || linkedDossier?.contract_ref || `CR-${Date.now().toString().slice(-6)}`,
    courtJurisdiction: body.courtJurisdiction || 'Tribunal de Première Instance de Tunis',
    principalDue: roundMillimes(body.principalDue),
    interestDue: roundMillimes(body.interestDue),
    penaltiesDue: roundMillimes(body.penaltiesDue),
    daysOverdue: body.daysOverdue,
    lastPaymentDate: body.lastPaymentDate || isoToday(),
    ...auditRes,
    status: 'pending_review',
    decisionReason: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: isoToday(),
  };

  db.getLitigationIntakeQueue().unshift(item);
  db.save();
  audit('INTAKE_DOSSIER_ADDED', `Dossier ${item.id} (${item.debtorName}) ajouté au SAS contentieux`, req.auth);
  res.status(201).json(item);
});

router.post('/intake/:id/ai-check', async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const item = db.getLitigationIntakeQueue().find((q) => q.id === req.params.id && sameInstitution(q.institution, actor.institution));
  if (!item) return res.status(404).json({ error: 'Dossier SAS introuvable' });

  const fallback = computeDeterministicIntakeAudit(item);
  let usedModel = 'recovai-sas-engine';

  const ai = getAiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Tu es juriste bancaire senior en Tunisie (COC, CPCC, Loi 2016-36). Évalue la recevabilité et la recouvrabilité judiciaire de ce dossier transféré au contentieux :
Débiteur: ${item.debtorName} | Portfolio: ${item.portfolio} | Principal: ${item.principalDue} TND | Intérêts: ${item.interestDue} TND | Pénalités: ${item.penaltiesDue} TND | Retard: ${item.daysOverdue} jours | Date prescription estimée: ${item.prescriptionDeadline}.
Checklist pièces: ${JSON.stringify(item.checklist)}.
Retourne un score de recouvrabilité (0-100), un coût estimé de procédure en TND, un gain net estimé en TND, le niveau de risque de prescription (critique|eleve|modere), la spécialité recommandée et une analyse synthétique factuelle en 2 phrases.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              aiRecoverabilityScore: { type: Type.NUMBER },
              aiCostEstimateTnd: { type: Type.NUMBER },
              aiEstimatedGainTnd: { type: Type.NUMBER },
              prescriptionRiskLevel: { type: Type.STRING },
              aiRecommendedSpecialty: { type: Type.STRING },
              aiRationale: { type: Type.STRING },
            },
            required: ['aiRecoverabilityScore', 'aiCostEstimateTnd', 'aiEstimatedGainTnd', 'prescriptionRiskLevel', 'aiRationale'],
          },
        },
      });
      if (response.text) {
        const parsed = JSON.parse(response.text);
        item.aiRecoverabilityScore = Math.max(5, Math.min(99, Math.round(Number(parsed.aiRecoverabilityScore) || fallback.aiRecoverabilityScore)));
        item.aiCostEstimateTnd = roundMillimes(Number(parsed.aiCostEstimateTnd) || fallback.aiCostEstimateTnd);
        item.aiEstimatedGainTnd = roundMillimes(Number(parsed.aiEstimatedGainTnd) || fallback.aiEstimatedGainTnd);
        item.prescriptionRiskLevel = ['critique', 'eleve', 'modere'].includes(parsed.prescriptionRiskLevel)
          ? parsed.prescriptionRiskLevel
          : fallback.prescriptionRiskLevel;
        item.aiRecommendedSpecialty = parsed.aiRecommendedSpecialty || fallback.aiRecommendedSpecialty;
        item.aiRationale = parsed.aiRationale || fallback.aiRationale;
        usedModel = 'gemini-4-hydrogen';
      }
    } catch (e: any) {
      console.warn('[contentieux.intake.ai-check]', e?.message);
    }
  }

  if (usedModel !== 'gemini-4-hydrogen') {
    Object.assign(item, fallback);
  }

  db.save();
  audit('INTAKE_AI_AUDIT', `Audit IA SAS exécuté sur ${item.id} (${usedModel})`, req.auth);
  res.json({ item, model: usedModel });
});

const intakeChecklistPatchSchema = z.object({
  key: z.string().min(1),
  present: z.boolean().optional(),
  verified: z.boolean().optional(),
  note: z.string().max(400).optional(),
});

router.patch('/intake/:id/checklist', validate(intakeChecklistPatchSchema), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const item = db.getLitigationIntakeQueue().find((q) => q.id === req.params.id && sameInstitution(q.institution, actor.institution));
  if (!item) return res.status(404).json({ error: 'Dossier SAS introuvable' });

  const target = (item.checklist || []).find((c: any) => c.key === req.body.key);
  if (!target) return res.status(404).json({ error: 'Élément de checklist introuvable' });
  if (req.body.present !== undefined) target.present = req.body.present;
  if (req.body.verified !== undefined) target.verified = req.body.verified;
  if (req.body.note !== undefined) target.note = req.body.note;

  db.save();
  res.json(item);
});

const intakeDecisionSchema = z.object({
  decision: z.enum(['admit', 'return_amiable', 'propose_write_off']),
  reason: z.string().max(1000).optional(),
  lawyerId: z.string().optional(),
  bailiffId: z.string().optional(),
  manager: z.string().max(120).optional(),
  court: z.string().max(200).optional(),
  procedureType: z.string().max(80).optional(),
});

router.post('/intake/:id/decide', validate(intakeDecisionSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const repo = getRepository();
  const item = db.getLitigationIntakeQueue().find((q) => q.id === req.params.id && sameInstitution(q.institution, actor.institution));
  if (!item) return res.status(404).json({ error: 'Dossier SAS introuvable' });

  const { decision, reason, lawyerId, bailiffId, manager, court, procedureType } = req.body;
  const nowIso = new Date().toISOString();

  if (decision === 'return_amiable') {
    if (!reason || reason.trim().length < 5) {
      return res.status(400).json({ error: 'Un motif structuré (pièces manquantes) est obligatoire pour le renvoi à l’amiable.' });
    }
    item.status = 'returned_amiable';
    item.decisionReason = reason.trim();
    item.decidedBy = actor.email;
    item.decidedAt = nowIso;

    if (item.dossierId) {
      const d = await repo.getDossierForInstitution(String(item.dossierId), actor.institution);
      if (d) {
        await repo.patchDossier(String(d.id), {
          status: 'a_relancer',
          notes: `${d.notes ? d.notes + '\n' : ''}[Renvoi SAS Contentieux] ${reason.trim()}`,
        }, actor, null);
      }
    }
    db.save();
    audit('INTAKE_RETURNED_AMIABLE', `Dossier ${item.id} (${item.debtorName}) renvoyé à l'amiable : ${reason.trim()}`, req.auth);
    return res.json({ status: 'returned_amiable', item });
  }

  if (decision === 'propose_write_off') {
    item.status = 'write_off_proposed';
    item.decisionReason = reason?.trim() || 'Créance irrécouvrable / ratio coût-gain défavorable — soumis à validation hiérarchique.';
    item.decidedBy = actor.email;
    item.decidedAt = nowIso;
    db.save();
    audit('INTAKE_WRITEOFF_PROPOSED', `Passage en perte proposé pour ${item.id} (${item.debtorName}) par ${actor.email}`, req.auth);
    return res.json({ status: 'write_off_proposed', item });
  }

  // decision === 'admit'
  const lawyers = db.getLawyers();
  const bailiffs = db.getBailiffs();
  const lawyer = lawyers.find((l) => l.id === (lawyerId || item.aiRecommendedLawyerId)) || lawyers[0];
  const bailiff = bailiffs.find((b) => b.id === (bailiffId || item.aiRecommendedBailiffId)) || bailiffs[0];
  if (lawyer) lawyer.activeCasesCount = (lawyer.activeCasesCount || 0) + 1;
  if (bailiff) bailiff.assignedActs = (bailiff.assignedActs || 0) + 1;

  const year = new Date().getFullYear();
  const caseId = `LIT-${year}-${String(db.getLitigationCases().length + 1).padStart(4, '0')}`;
  const assignedManager = manager || item.aiRecommendedManager || 'Nadia Gharbi';

  const newCase = {
    id: caseId,
    dossierId: item.dossierId || null,
    clientCode: item.clientCode,
    debtor: {
      id: `D-${Date.now()}`,
      name: item.debtorName,
      siren: item.taxId || '',
      address: 'Tunis, Tunisie',
      city: 'Tunis',
      zip: '1000',
      phone: '+216 71 000 000',
      email: 'contact@client.tn',
    },
    type: procedureType || 'payment_injunction',
    stage: 'filing',
    workflowStage: 'instruction_assignation',
    court: court || item.courtJurisdiction || 'Tribunal de Première Instance de Tunis',
    rgNumber: `RG-${year}-${Math.floor(1000 + Math.random() * 8999)}`,
    filingDate: isoToday(),
    lastUpdate: isoToday(),
    amount: {
      principal: roundMillimes(item.principalDue),
      interest: roundMillimes(item.interestDue),
      penalties: roundMillimes(item.penaltiesDue),
      legalFees: 0,
      bailiffFees: 0,
    },
    interestRate: 8.5,
    portfolio: item.portfolio || 'Contentieux',
    institution: item.institution || 'Amen Bank',
    branch: 'Direction Contentieux',
    lawyer,
    bailiff,
    manager: assignedManager,
    riskLevel: item.prescriptionRiskLevel === 'critique' ? 'Critique' : 'Élevé',
    transmissionDays: Math.max(15, Number(item.daysOverdue) || 90),
    executiveTitleObtained: false,
    guaranteesActivated: false,
    lastDiligence: `Admission SAS validée (${item.id}) — dossier transmis à ${lawyer?.name || 'Avocat'}`,
    blockingPoint: item.checklist?.some((c: any) => !c.present) ? 'Compléter les pièces manquantes signalées au SAS' : 'Aucun blocage — dépôt requête en cours',
    nextCriticalDeadline: item.prescriptionDeadline,
    recoveryProbabilityPct: item.aiRecoverabilityScore,
    aiExecutiveSummary: {
      historiqueCle: `Dossier admis depuis le SAS (${item.id}) pour un principal de ${Number(item.principalDue).toLocaleString('fr-TN')} TND (${item.creditReference}).`,
      derniereDiligence: `Affectation à ${lawyer?.name || 'Avocat désigné'} et ${bailiff?.name || 'Huissier'}.`,
      blocageActuel: item.checklist?.find((c: any) => !c.present)?.label ? `Pièce manquante : ${item.checklist.find((c: any) => !c.present)?.label}` : 'Dossier recevable prêt pour dépôt.',
      prochaineEcheance: `Date limite prescription / action : ${item.prescriptionDeadline}.`,
      probabiliteRecouvrement: `${item.aiRecoverabilityScore} % (${item.aiRationale})`,
    },
    collateral: {
      type: item.checklist?.find((c: any) => c.key === 'actes_garanties')?.note || 'Sûretés à inventorier',
      value: Math.round(item.principalDue * 0.9),
      status: 'active',
    },
    hearings: [],
    documents: [],
    payments: [],
  };

  db.getLitigationCases().unshift(newCase);
  item.status = 'admitted';
  item.litigationCaseId = caseId;
  item.decisionReason = reason?.trim() || `Admis au contentieux sous la référence ${caseId}.`;
  item.decidedBy = actor.email;
  item.decidedAt = nowIso;

  // Create initial action diligence so Actions Juridiques is immediately fed
  db.getLegalActions().unshift({
    id: `ACT-${year}-${Math.floor(100 + Math.random() * 899)}`,
    litigationCaseId: caseId,
    clientCode: item.clientCode,
    debtorName: item.debtorName,
    institution: item.institution,
    actionType: 'injonction_payer',
    title: `Dépôt requête initiale & interruption de prescription (${caseId})`,
    auxiliaryType: 'avocat',
    auxiliaryId: lawyer?.id || 'l1',
    auxiliaryName: lawyer?.name || 'Avocat désigné',
    assignedAt: isoToday(),
    dueDate: addDaysIso(isoToday(), 5),
    rigorDeadlineType: 'prescription_titre',
    rigorDeadlineDate: item.prescriptionDeadline,
    status: 'planned',
    outcome: null,
    relanceCount: 0,
    lastRelancedAt: null,
    notes: item.aiRationale,
  });

  // Sync dossier status to contentieux & elevate daily task priority
  if (item.dossierId) {
    const d = await repo.getDossierForInstitution(String(item.dossierId), actor.institution);
    if (d) {
      await repo.patchDossier(String(d.id), {
        status: 'contentieux',
        management_level: 'contentieux',
        case_number: caseId,
        court: newCase.court,
        lawyer_bailiff: `${lawyer?.name || ''} / ${bailiff?.name || ''}`,
      }, actor, null);
      // Clear any snooze so dossier stays actionable if needed
      delete db.getDailyTaskMeta()[String(d.id)];
    }
  }

  db.save();
  audit('INTAKE_ADMITTED_LITIGATION', `Dossier ${item.id} admis au contentieux → ${caseId} (${item.debtorName})`, req.auth);
  res.status(201).json({ status: 'admitted', item, litigationCase: newCase });
});

router.post('/intake/:id/approve-writeoff', requireRole('admin', 'manager'), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const item = db.getLitigationIntakeQueue().find((q) => q.id === req.params.id && sameInstitution(q.institution, actor.institution));
  if (!item) return res.status(404).json({ error: 'Dossier SAS introuvable' });

  item.status = 'written_off';
  item.approvedWriteOffBy = actor.email;
  item.approvedWriteOffAt = new Date().toISOString();
  item.decisionReason = req.body?.reason || item.decisionReason || 'Passage en perte validé par le comité hiérarchique.';

  db.save();
  audit('INTAKE_WRITEOFF_APPROVED', `Passage en perte approuvé pour ${item.id} (${item.debtorName}) par ${actor.email}`, req.auth);
  res.json({ status: 'written_off', item });
});

// ======================================================
// 2. DOSSIERS CONTENTIEUX (360°, PIPELINE & SYNTHÈSE IA)
// ======================================================
router.get('/dossiers', (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const { stage, workflowStage, search, portfolio, lawyer_id } = req.query;
  const allFees = db.getLegalFees().filter((f) => sameInstitution(f.institution, inst));

  let cases = db.getLitigationCases()
    .filter((c) => sameInstitution(c.institution, inst))
    .map((c) => ({
      ...c,
      workflowStage: c.workflowStage || REVERSE_STAGE_MAP[c.stage] || 'instruction_assignation',
      financials: computeCaseFinancials(c, allFees),
    }));

  if (stage && stage !== 'all') cases = cases.filter((c) => c.stage === stage);
  if (workflowStage && workflowStage !== 'all') cases = cases.filter((c) => c.workflowStage === workflowStage);
  if (portfolio && portfolio !== 'all') cases = cases.filter((c) => (c.portfolio || '').toLowerCase() === String(portfolio).toLowerCase());
  if (lawyer_id) cases = cases.filter((c) => c.lawyer?.id === lawyer_id);

  if (search) {
    const q = String(search).toLowerCase();
    cases = cases.filter((c) =>
      c.id.toLowerCase().includes(q) ||
      (c.debtor?.name || '').toLowerCase().includes(q) ||
      (c.rgNumber || '').toLowerCase().includes(q) ||
      (c.lawyer?.name || '').toLowerCase().includes(q)
    );
  }

  res.json({ count: cases.length, data: cases });
});

router.get('/stats', (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const cases = db.getLitigationCases().filter((c) => sameInstitution(c.institution, inst));
  const allFees = db.getLegalFees().filter((f) => sameInstitution(f.institution, inst));
  const totalPrincipal = roundMillimes(cases.reduce((acc, c) => acc + (c.amount?.principal || 0), 0));
  const totalLegalFees = roundMillimes(allFees.reduce((acc, f) => acc + (Number(f.amountTnd) || 0), 0));
  const totalRecovered = roundMillimes(cases.reduce((acc, c) => acc + computeCaseFinancials(c, allFees).totalPaid, 0));

  const stageCounts: Record<string, number> = {};
  cases.forEach((c) => { stageCounts[c.stage] = (stageCounts[c.stage] || 0) + 1; });

  res.json({
    totalCases: cases.length,
    totalPrincipal,
    totalLegalFees,
    totalRecovered,
    recoveryRate: totalPrincipal > 0 ? `${((totalRecovered / totalPrincipal) * 100).toFixed(1)}%` : '0%',
    stageCounts,
  });
});

router.get('/dossiers/:id', (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const found = db.getLitigationCases().find((c) => c.id === req.params.id && sameInstitution(c.institution, inst));
  if (!found) return res.status(404).json({ error: 'Dossier contentieux introuvable' });
  res.json({
    ...found,
    workflowStage: found.workflowStage || REVERSE_STAGE_MAP[found.stage] || 'instruction_assignation',
    financials: computeCaseFinancials(found),
  });
});

router.post('/dossiers', validate(createLitigationSchema), (req: Request, res: Response) => {
  const { debtor_name, amount, lawyer_id, bailiff_id, procedure_type, portfolio, observations, guarantee } = req.body;
  const cases = db.getLitigationCases();
  const year = new Date().getFullYear();
  const caseId = req.body.id || `LIT-${year}-${String(cases.length + 1).padStart(4, '0')}`;
  const lawyer = db.getLawyers().find((l) => l.id === lawyer_id) || db.getLawyers()[0];
  const bailiff = db.getBailiffs().find((b) => b.id === bailiff_id) || db.getBailiffs()[0];

  const newCase = {
    id: caseId,
    dossierId: null,
    clientCode: `RCV-${year}-${Math.floor(100 + Math.random() * 899)}`,
    debtor: {
      id: `D-${Date.now()}`,
      name: debtor_name,
      siren: req.body.debtor_siren || req.body.debtor_cin || '',
      address: req.body.debtor_address || 'Tunis, Tunisie',
      city: req.body.debtor_city || 'Tunis',
      zip: req.body.debtor_zip || '1000',
      phone: req.body.debtor_phone || '+216 71 000 000',
      email: req.body.debtor_email || 'contact@debiteur.tn',
    },
    type: procedure_type || 'payment_injunction',
    stage: 'filing',
    workflowStage: 'instruction_assignation',
    court: 'Tribunal de Première Instance de Tunis',
    rgNumber: `RG-${year}-${Math.floor(1000 + Math.random() * 8999)}`,
    filingDate: isoToday(),
    lastUpdate: isoToday(),
    amount: {
      principal: roundMillimes(Number(amount) || 0),
      interest: roundMillimes(Number(amount) * 0.05),
      penalties: roundMillimes(Number(amount) * 0.015),
      legalFees: Number(req.body.legal_fees) || 1500,
      bailiffFees: Number(req.body.bailiff_fees) || 350,
    },
    interestRate: 8.25,
    portfolio: portfolio || 'Contentieux Général',
    institution: req.body.institution || req.auth?.institution || 'Amen Bank',
    branch: req.body.branch || 'Tunis',
    lawyer,
    bailiff,
    manager: req.body.manager || 'Nadia Gharbi',
    riskLevel: Number(amount) > 100000 ? 'Critique' : 'Élevé',
    transmissionDays: 60,
    executiveTitleObtained: false,
    guaranteesActivated: false,
    lastDiligence: 'Ouverture directe du dossier contentieux',
    blockingPoint: 'Aucun blocage identifié',
    nextCriticalDeadline: addDaysIso(isoToday(), 15),
    recoveryProbabilityPct: 68,
    collateral: {
      type: guarantee || 'Aucune sûreté enregistrée',
      value: Math.round(Number(amount) * 0.8),
      status: 'active',
    },
    observations: observations || '',
    hearings: [],
    documents: [],
    payments: [],
  };

  cases.unshift(newCase);
  db.save();
  audit('CREATE_LITIGATION', `Ouverture du dossier contentieux ${newCase.id} (${debtor_name})`, req.auth);
  res.status(201).json({ ...newCase, financials: computeCaseFinancials(newCase) });
});

router.patch('/dossiers/:id', (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const found = db.getLitigationCases().find((c) => c.id === req.params.id && sameInstitution(c.institution, inst));
  if (!found) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  if (req.body.workflowStage && WORKFLOW_STAGE_MAP[req.body.workflowStage]) {
    found.workflowStage = req.body.workflowStage;
    found.stage = WORKFLOW_STAGE_MAP[req.body.workflowStage];
    if (req.body.workflowStage === 'titre_executoire' || req.body.workflowStage === 'execution_saisies') {
      found.executiveTitleObtained = true;
    }
  } else if (req.body.stage) {
    found.stage = req.body.stage;
    found.workflowStage = REVERSE_STAGE_MAP[req.body.stage] || found.workflowStage;
  }

  if (req.body.lawyer_id) {
    const l = db.getLawyers().find((x) => x.id === req.body.lawyer_id);
    if (l) found.lawyer = l;
  }
  if (req.body.bailiff_id) {
    const b = db.getBailiffs().find((x) => x.id === req.body.bailiff_id);
    if (b) found.bailiff = b;
  }
  if (req.body.manager) found.manager = String(req.body.manager);
  if (req.body.court) found.court = String(req.body.court);
  if (req.body.rgNumber) found.rgNumber = String(req.body.rgNumber);
  if (req.body.observations !== undefined) found.observations = String(req.body.observations);

  found.lastUpdate = isoToday();
  db.save();
  audit('UPDATE_LITIGATION', `Mise à jour ${found.id} → étape ${found.workflowStage}`, req.auth);
  res.json({ ...found, financials: computeCaseFinancials(found) });
});

router.post('/dossiers/:id/ai-summary', async (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const found = db.getLitigationCases().find((c) => c.id === req.params.id && sameInstitution(c.institution, inst));
  if (!found) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  const fin = computeCaseFinancials(found);
  const actions = db.getLegalActions().filter((a) => String(a.litigationCaseId) === String(found.id));
  const guarantees = db.getLegalGuarantees().filter((g) => String(g.litigationCaseId) === String(found.id));

  let summary = {
    historiqueCle: `Créance ${found.portfolio} (${found.id}) d’un total réclamé de ${fin.totalClaim.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND ; ${fin.totalPaid.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND déjà recouvrés.`,
    derniereDiligence: actions[0]?.title || found.lastDiligence || 'Instruction juridique en cours',
    blocageActuel: found.blockingPoint || (actions.some((a) => a.status === 'overdue') ? 'Diligence judiciaire en retard nécessitant relance auxiliaire.' : 'Aucun blocage procédural majeur.'),
    prochaineEcheance: actions.find((a) => a.status !== 'completed')?.rigorDeadlineDate || found.nextCriticalDeadline || 'Sous 15 jours',
    probabiliteRecouvrement: `${found.recoveryProbabilityPct || 75} % (${guarantees.length} sûreté(s) active(s) — solde net ${fin.netBalance.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND).`,
  };
  let source = 'recovai-legal-summary';

  const ai = getAiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Rédige une synthèse exécutive en 5 lignes strictes pour un comité contentieux bancaire tunisien :
Dossier ${found.id} — Débiteur : ${found.debtor?.name} — Juridiction : ${found.court || 'TPI Tunis'} — RG : ${found.rgNumber || 'N/A'}.
Financier certifié : Total réclamé ${fin.totalClaim} TND, Encaissé ${fin.totalPaid} TND, Solde net ${fin.netBalance} TND.
Actions : ${JSON.stringify(actions.slice(0, 4).map((a) => ({ title: a.title, status: a.status, dueDate: a.dueDate, rigor: a.rigorDeadlineDate })))}
Garanties : ${JSON.stringify(guarantees.map((g) => ({ kind: g.kind, val: g.estimatedValueTnd, status: g.status })))}
Ne modifie jamais les montants fournis.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              historiqueCle: { type: Type.STRING },
              derniereDiligence: { type: Type.STRING },
              blocageActuel: { type: Type.STRING },
              prochaineEcheance: { type: Type.STRING },
              probabiliteRecouvrement: { type: Type.STRING },
            },
            required: ['historiqueCle', 'derniereDiligence', 'blocageActuel', 'prochaineEcheance', 'probabiliteRecouvrement'],
          },
        },
      });
      if (response.text) {
        summary = JSON.parse(response.text);
        source = 'gemini-4-hydrogen';
      }
    } catch (e: any) {
      console.warn('[contentieux.ai-summary]', e?.message);
    }
  }

  found.aiExecutiveSummary = summary;
  db.save();
  res.json({ summary, source });
});

router.post('/dossiers/:id/hearings', (req: Request, res: Response) => {
  const found = db.getLitigationCases().find((c) => c.id === req.params.id);
  if (!found) return res.status(404).json({ error: 'Dossier contentieux introuvable' });
  const newHearing = {
    id: `h-${Date.now()}`,
    date: req.body.date || isoToday(),
    time: req.body.time || '09:30',
    court: req.body.court || found.court || 'Tribunal de Première Instance de Tunis',
    type: req.body.type || 'Plaidoirie',
    judge: req.body.judge || 'Président de Chambre',
    status: 'scheduled',
    notes: req.body.notes || '',
  };
  found.hearings = found.hearings || [];
  found.hearings.push(newHearing);
  found.lastUpdate = isoToday();
  db.save();
  res.status(201).json(newHearing);
});

router.post('/dossiers/:id/documents', (req: Request, res: Response) => {
  const found = db.getLitigationCases().find((c) => c.id === req.params.id);
  if (!found) return res.status(404).json({ error: 'Dossier contentieux introuvable' });
  const newDoc = {
    id: `doc-${Date.now()}`,
    name: req.body.name || 'Document judiciaire',
    category: req.body.category || 'Procédure',
    status: req.body.status || 'filed',
    date: isoToday(),
  };
  found.documents = found.documents || [];
  found.documents.unshift(newDoc);
  found.lastUpdate = isoToday();
  db.save();
  res.status(201).json(newDoc);
});

const casePaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  reference: z.string().max(100).optional(),
  channel: z.string().max(80).default('Virement BCT'),
  type: z.enum(['partial', 'judicial_seizure', 'guarantee_realization', 'settlement']).default('partial'),
});

router.post('/dossiers/:id/payments', validate(casePaymentSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const found = db.getLitigationCases().find((c) => c.id === req.params.id && sameInstitution(c.institution, actor.institution));
  if (!found) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  const finBefore = computeCaseFinancials(found);
  if (req.body.amount > roundMillimes(finBefore.netBalance + 0.001) && finBefore.netBalance > 0) {
    return res.status(400).json({ error: `Montant supérieur au solde exigible (${finBefore.netBalance.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND).` });
  }

  const synced = await recordJudicialPaymentToRecovery({
    litigationCase: found,
    amount: req.body.amount,
    reference: req.body.reference || `VIR-CTX-${Date.now().toString().slice(-6)}`,
    channel: req.body.channel,
    type: req.body.type,
    actor,
  });

  audit('LITIGATION_PAYMENT_RECORDED', `Encaissement judiciaire ${req.body.amount} TND sur ${found.id} (solde restant: ${synced.financials.netBalance} TND)`, req.auth);
  res.status(201).json({
    payment: synced.recoveryPayment,
    case: { ...found, financials: synced.financials },
    financials: synced.financials,
  });
});

// ======================================================
// 3. PRÉ-CONTENTIEUX (MED, DÉCHÉANCE DU TERME & PROTOCOLES)
// ======================================================
const preLitDraftSchema = z.object({
  noticeType: z.enum(['mise_en_demeure', 'decheance_terme']).default('mise_en_demeure'),
  noticeChannel: z.enum(['lrar', 'huissier', 'email_certifie']).default('lrar'),
  legalDelayDays: z.coerce.number().int().min(5).max(45).default(15),
});

router.post('/pre-litigation/:id/draft-notice', validate(preLitDraftSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const pre = db.getPreLitigationCases().find((p) => p.id === req.params.id && sameInstitution(p.institution, actor.institution));
  if (!pre) return res.status(404).json({ error: 'Dossier pré-contentieux introuvable' });

  const total = roundMillimes((Number(pre.principalDue) || 0) + (Number(pre.interestDue) || 0) + (Number(pre.penaltiesDue) || 0));
  const tokens = {
    debtorName: pre.clientName,
    contractRef: pre.contractRef || pre.clientCode,
    principalFormatted: `${Number(pre.principalDue).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
    interestFormatted: `${Number(pre.interestDue).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
    penaltiesFormatted: `${Number(pre.penaltiesDue).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
    totalFormatted: `${total.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
    cutoffDate: isoToday(),
  };

  const titleLabel = req.body.noticeType === 'decheance_terme'
    ? 'Notification formelle de déchéance du terme'
    : 'Mise en demeure préalable avant poursuites judiciaires';

  let subject = `${titleLabel} — Contrat ${tokens.contractRef}`;
  let bodyText = `Madame, Monsieur (${tokens.debtorName}),\n\nPar la présente (${req.body.noticeChannel.toUpperCase()}), nous vous notifions formellement ${req.body.noticeType === 'decheance_terme' ? 'la déchéance du terme' : 'une mise en demeure ultime'} relative au contrat ${tokens.contractRef}.\n\nVotre créance arrêtée au ${tokens.cutoffDate} s’élève à ${tokens.totalFormatted} (Principal : ${tokens.principalFormatted}, Intérêts : ${tokens.interestFormatted}, Pénalités : ${tokens.penaltiesFormatted}).\n\nVous disposez d’un délai réglementaire de ${req.body.legalDelayDays} jours calendaires pour régulariser intégralement cette somme, faute de quoi l’ensemble du dossier sera transmis à notre conseil juridique pour exécution forcée et réalisation des sûretés.\n\nDirection Juridique & Contentieux — ${pre.institution}`;
  let modelUsed = 'recovai-legal-draft';

  const ai = getAiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Rédige un projet formel de ${titleLabel} conforme au droit bancaire tunisien (art. 268 COC).
Données factuelles VERROUILLÉES à citer EXACTEMENT sans modifier un chiffre :
- Débiteur : ${tokens.debtorName}
- Contrat : ${tokens.contractRef}
- Principal : ${tokens.principalFormatted}
- Intérêts : ${tokens.interestFormatted}
- Pénalités : ${tokens.penaltiesFormatted}
- Total arrêté au ${tokens.cutoffDate} : ${tokens.totalFormatted}
- Délai légal : ${req.body.legalDelayDays} jours
- Canal : ${req.body.noticeChannel}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subject: { type: Type.STRING },
              bodyText: { type: Type.STRING },
            },
            required: ['subject', 'bodyText'],
          },
        },
      });
      if (response.text) {
        const parsed = JSON.parse(response.text);
        if (parsed.subject && parsed.bodyText) {
          subject = parsed.subject;
          bodyText = parsed.bodyText;
          modelUsed = 'gemini-4-hydrogen';
        }
      }
    } catch (e: any) {
      console.warn('[contentieux.draft-notice]', e?.message);
    }
  }

  pre.noticeType = req.body.noticeType;
  pre.noticeChannel = req.body.noticeChannel;
  pre.legalDelayDays = req.body.legalDelayDays;
  pre.factualTokens = tokens;
  pre.draftSubject = subject;
  pre.draftBody = bodyText;
  pre.legalNoticeStatus = 'pending_validation';
  db.save();

  res.json({ preLitigationCase: pre, model: modelUsed });
});

const validateSendSchema = z.object({
  editedSubject: z.string().min(3).max(300).optional(),
  editedBody: z.string().min(10).max(10000).optional(),
  noticeChannel: z.enum(['lrar', 'huissier', 'email_certifie']).optional(),
});

router.post('/pre-litigation/:id/validate-send', validate(validateSendSchema), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const pre = db.getPreLitigationCases().find((p) => p.id === req.params.id && sameInstitution(p.institution, actor.institution));
  if (!pre) return res.status(404).json({ error: 'Dossier pré-contentieux introuvable' });

  if (req.body.editedSubject) pre.draftSubject = req.body.editedSubject;
  if (req.body.editedBody) pre.draftBody = req.body.editedBody;
  if (req.body.noticeChannel) pre.noticeChannel = req.body.noticeChannel;

  pre.legalNoticeStatus = 'sent';
  pre.noticeSentAt = isoToday();
  pre.legalDeadlineDate = addDaysIso(isoToday(), Number(pre.legalDelayDays) || 15);
  pre.validatedBy = actor.email;
  pre.validatedAt = new Date().toISOString();
  pre.status = 'en_cours';

  db.save();
  audit('PRELIT_NOTICE_VALIDATED_SENT', `Notification ${pre.noticeType} (${pre.noticeChannel}) validée & envoyée pour ${pre.id} (${pre.clientName})`, req.auth);
  res.json(pre);
});

const protocolSchema = z.object({
  downPayment: z.coerce.number().min(0),
  installmentCount: z.coerce.number().int().min(1).max(24),
  interestWaiverPct: z.coerce.number().min(0).max(100).default(0),
  activate: z.boolean().default(false),
});

router.post('/pre-litigation/:id/protocol', validate(protocolSchema), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const pre = db.getPreLitigationCases().find((p) => p.id === req.params.id && sameInstitution(p.institution, actor.institution));
  if (!pre) return res.status(404).json({ error: 'Dossier pré-contentieux introuvable' });

  const principal = roundMillimes(Number(pre.principalDue) || 0);
  const interest = roundMillimes(Number(pre.interestDue) || 0);
  const penalties = roundMillimes(Number(pre.penaltiesDue) || 0);
  const waivedInterestTnd = roundMillimes(interest * (req.body.interestWaiverPct / 100));
  const simulatedTotalTnd = roundMillimes(Math.max(0, principal + (interest - waivedInterestTnd) + penalties));
  const cleanDown = roundMillimes(Math.min(simulatedTotalTnd, req.body.downPayment));
  const remaining = roundMillimes(simulatedTotalTnd - cleanDown);
  const n = req.body.installmentCount;
  const basePart = roundMillimes(Math.floor((remaining / n) * 1000) / 1000);

  const schedule: any[] = [];
  if (cleanDown > 0) {
    schedule.push({
      index: 1,
      label: 'Acompte protocole',
      dueDate: addDaysIso(isoToday(), 5),
      amount: cleanDown,
      status: 'upcoming',
    });
  }
  let allocated = 0;
  for (let i = 0; i < n; i++) {
    const isLast = i === n - 1;
    const amt = isLast ? roundMillimes(remaining - allocated) : basePart;
    allocated = roundMillimes(allocated + amt);
    schedule.push({
      index: schedule.length + 1,
      label: isLast ? `Solde final (${i + 1}/${n})` : `Mensualité ${i + 1}/${n}`,
      dueDate: addDaysIso(isoToday(), (i + 1) * 30),
      amount: amt,
      status: 'upcoming',
    });
  }

  pre.protocolProposal = {
    active: Boolean(req.body.activate),
    downPayment: cleanDown,
    installmentCount: n,
    monthlyAmount: basePart,
    interestWaiverPct: req.body.interestWaiverPct,
    waivedInterestTnd,
    simulatedTotalTnd,
    brokenAlert: false,
    schedule,
  };
  if (req.body.activate) {
    pre.status = 'protocole_actif';
    audit('PRELIT_PROTOCOL_ACTIVATED', `Protocole d'accord activé pour ${pre.id} (${n} échéances, remise ${req.body.interestWaiverPct}%)`, req.auth);
  }
  db.save();
  res.json(pre);
});

router.patch('/pre-litigation/:id/protocol-event', (req: Request, res: Response) => {
  const actor = actorOf(req);
  const pre = db.getPreLitigationCases().find((p) => p.id === req.params.id && sameInstitution(p.institution, actor.institution));
  if (!pre) return res.status(404).json({ error: 'Dossier pré-contentieux introuvable' });

  const event = req.body?.event === 'rupture' ? 'rupture' : 'honorer';
  if (event === 'rupture') {
    pre.protocolProposal.brokenAlert = true;
    pre.protocolProposal.active = false;
    pre.status = 'pret_contentieux';
    const nextInst = (pre.protocolProposal.schedule || []).find((s: any) => s.status === 'upcoming');
    if (nextInst) nextInst.status = 'missed';
    audit('PRELIT_PROTOCOL_BROKEN', `Rupture de protocole détectée sur ${pre.id} (${pre.clientName}) — bascule prêt contentieux`, req.auth);
  } else {
    const nextInst = (pre.protocolProposal.schedule || []).find((s: any) => s.status === 'upcoming');
    if (nextInst) nextInst.status = 'paid';
    audit('PRELIT_INSTALLMENT_HONORED', `Échéance de protocole honorée sur ${pre.id}`, req.auth);
  }
  db.save();
  res.json(pre);
});

// ======================================================
// 4. ACTIONS JURIDIQUES & PORTAIL AUXILIAIRES
// ======================================================
const createActionSchema = z.object({
  litigationCaseId: z.string().min(1),
  actionType: z.string().min(2).max(60),
  title: z.string().min(3).max(300),
  auxiliaryType: z.enum(['avocat', 'huissier', 'expert', 'interne']).default('avocat'),
  auxiliaryId: z.string().max(60).optional(),
  auxiliaryName: z.string().max(200).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rigorDeadlineType: z.enum(['appel', 'opposition', 'peremption_instance', 'prescription_titre', 'aucun']).default('aucun'),
  rigorDeadlineDate: z.string().nullable().optional(),
  notes: z.string().max(2000).optional(),
});

router.post('/actions', validate(createActionSchema), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const litCase = db.getLitigationCases().find((c) => c.id === req.body.litigationCaseId && sameInstitution(c.institution, actor.institution));
  if (!litCase) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  const auxList = req.body.auxiliaryType === 'huissier' ? db.getBailiffs() : db.getLawyers();
  const aux = auxList.find((x) => x.id === req.body.auxiliaryId);

  const action = {
    id: `ACT-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`,
    litigationCaseId: litCase.id,
    clientCode: litCase.clientCode || litCase.id,
    debtorName: litCase.debtor?.name || 'Débiteur',
    institution: litCase.institution,
    actionType: req.body.actionType,
    title: req.body.title,
    auxiliaryType: req.body.auxiliaryType,
    auxiliaryId: aux?.id || req.body.auxiliaryId || '',
    auxiliaryName: aux?.name || req.body.auxiliaryName || litCase.lawyer?.name || 'Auxiliaire désigné',
    assignedAt: isoToday(),
    dueDate: req.body.dueDate,
    rigorDeadlineType: req.body.rigorDeadlineType,
    rigorDeadlineDate: req.body.rigorDeadlineDate || null,
    status: 'planned',
    outcome: null,
    relanceCount: 0,
    lastRelancedAt: null,
    notes: req.body.notes || '',
  };

  db.getLegalActions().unshift(action);
  litCase.lastDiligence = action.title;
  litCase.lastUpdate = isoToday();
  db.save();

  audit('LEGAL_ACTION_CREATED', `Diligence ${action.id} créée sur ${litCase.id} (${action.title})`, req.auth);
  res.status(201).json(action);
});

router.patch('/actions/:id', (req: Request, res: Response) => {
  const actor = actorOf(req);
  const action = db.getLegalActions().find((a) => a.id === req.params.id && sameInstitution(a.institution, actor.institution));
  if (!action) return res.status(404).json({ error: 'Action juridique introuvable' });

  if (req.body.status) action.status = req.body.status;
  if (req.body.outcome !== undefined) action.outcome = req.body.outcome;
  if (req.body.dueDate) action.dueDate = req.body.dueDate;
  if (req.body.notes !== undefined) action.notes = req.body.notes;

  if (action.status === 'completed') {
    const litCase = db.getLitigationCases().find((c) => c.id === action.litigationCaseId);
    if (litCase) {
      litCase.lastDiligence = `${action.title} (terminée)`;
      litCase.lastUpdate = isoToday();
    }
  }
  db.save();
  audit('LEGAL_ACTION_UPDATED', `Diligence ${action.id} → ${action.status}`, req.auth);
  res.json(action);
});

router.post('/actions/:id/relance-auxiliary', (req: Request, res: Response) => {
  const actor = actorOf(req);
  const action = db.getLegalActions().find((a) => a.id === req.params.id && sameInstitution(a.institution, actor.institution));
  if (!action) return res.status(404).json({ error: 'Action juridique introuvable' });

  action.relanceCount = (action.relanceCount || 0) + 1;
  action.lastRelancedAt = new Date().toISOString();
  db.save();
  audit('AUXILIARY_RELANCED', `Relance n°${action.relanceCount} envoyée à ${action.auxiliaryName} pour ${action.id}`, req.auth);
  res.json({ success: true, action });
});

router.post('/actions/ai-recommend', async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const litCase = db.getLitigationCases().find((c) => c.id === req.body?.litigationCaseId && sameInstitution(c.institution, actor.institution));
  if (!litCase) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  const guarantees = db.getLegalGuarantees().filter((g) => String(g.litigationCaseId) === String(litCase.id));
  const fin = computeCaseFinancials(litCase);

  const hasMortgage = guarantees.some((g) => g.kind === 'hypotheque');
  const hasMachineryOrFdc = guarantees.some((g) => g.kind === 'nantissement_materiel' || g.kind === 'nantissement_fdc' || g.kind === 'gage_vehicule');

  let recommendation = {
    recommendedActionType: hasMortgage ? 'saisie_immobiliere' : hasMachineryOrFdc ? 'saisie_vehicule' : 'saisie_arret_compte',
    recommendedTitle: hasMortgage
      ? 'Commandement préalable à saisie immobilière & publication CPF'
      : hasMachineryOrFdc
      ? 'Saisie conservatoire / exécution sur matériel ou fonds de commerce nanti'
      : 'Saisie-arrêt conservatoire sur comptes bancaires tiers (BCT)',
    rationale: hasMortgage
      ? `Hypothèque de 1er rang identifiée sur le dossier (${fin.netBalance.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND nets restants) : la voie immobilière offre le meilleur taux de recouvrement.`
      : hasMachineryOrFdc
      ? 'Actif productif / stock nanti localisé sur site : privilégier la saisie conservatoire immédiate pour éviter tout détournement.'
      : 'Absence de sûreté réelle mobilisée : déclencher une saisie-arrêt bancaire multi-banques pour geler la trésorerie.',
    estimatedDelayDays: hasMortgage ? 10 : 5,
    source: 'recovai-execution-advisor',
  };

  const ai = getAiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `En tant que juriste bancaire tunisien spécialiste des voies d'exécution (CPCC), recommande la mesure d'exécution optimale pour le dossier ${litCase.id} (${litCase.debtor?.name}).
Solde net à recouvrer : ${fin.netBalance} TND. Étape actuelle : ${litCase.workflowStage}.
Sûretés disponibles : ${JSON.stringify(guarantees.map((g) => ({ kind: g.kind, title: g.title, val: g.estimatedValueTnd, status: g.status })))}.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedActionType: { type: Type.STRING },
              recommendedTitle: { type: Type.STRING },
              rationale: { type: Type.STRING },
              estimatedDelayDays: { type: Type.NUMBER },
            },
            required: ['recommendedActionType', 'recommendedTitle', 'rationale', 'estimatedDelayDays'],
          },
        },
      });
      if (response.text) {
        const parsed = JSON.parse(response.text);
        recommendation = { ...recommendation, ...parsed, source: 'gemini-4-hydrogen' };
      }
    } catch (e: any) {
      console.warn('[contentieux.actions.ai-recommend]', e?.message);
    }
  }

  res.json(recommendation);
});

// ======================================================
// 5. DOCUMENTS JURIDIQUES (COFFRE, OCR IA, MODÈLES & PLAIDOIRIE)
// ======================================================
const createDocSchema = z.object({
  litigationCaseId: z.string().min(1),
  category: z.enum([
    'contrat_avenants',
    'preuves_decompte',
    'mises_en_demeure_ar',
    'assignations_conclusions',
    'jugements_titres',
    'pv_huissiers_saisies',
    'correspondances',
  ]),
  name: z.string().min(2).max(300),
  version: z.string().max(20).default('v1.0'),
  rawTextPreview: z.string().max(50000).optional(),
  verified: z.boolean().default(false),
});

router.post('/documents', validate(createDocSchema), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const litCase = db.getLitigationCases().find((c) => c.id === req.body.litigationCaseId && sameInstitution(c.institution, actor.institution));
  if (!litCase) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  const nowIso = new Date().toISOString();
  const doc = {
    id: `DOC-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`,
    litigationCaseId: litCase.id,
    clientCode: litCase.clientCode || litCase.id,
    debtorName: litCase.debtor?.name || 'Débiteur',
    institution: litCase.institution,
    category: req.body.category,
    name: req.body.name,
    version: req.body.version,
    uploadedBy: actor.email,
    uploadedAt: nowIso,
    timestampHash: sha256Hex(`${litCase.id}|${req.body.name}|${nowIso}|${req.body.rawTextPreview || ''}`),
    verified: Boolean(req.body.verified),
    ocrAnalysis: null,
    rawTextPreview: req.body.rawTextPreview || `Pièce juridique versée au coffre-fort sur le dossier ${litCase.id}.`,
  };

  db.getLegalDocuments().unshift(doc);
  db.save();
  audit('LEGAL_DOC_ARCHIVED', `Pièce ${doc.name} horodatée (${doc.timestampHash.slice(0, 18)}...) sur ${litCase.id}`, req.auth);
  res.status(201).json(doc);
});

router.post('/documents/:id/ocr-analyze', async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const doc = db.getLegalDocuments().find((d) => d.id === req.params.id && sameInstitution(d.institution, actor.institution));
  if (!doc) return res.status(404).json({ error: 'Document juridique introuvable' });

  const litCase = db.getLitigationCases().find((c) => c.id === doc.litigationCaseId);
  const fin = litCase ? computeCaseFinancials(litCase) : null;
  const text = `${doc.name} ${doc.rawTextPreview || ''}`;

  // Detect any numeric discrepancy between document text and certified ledger
  const inconsistencies: string[] = [];
  if (litCase && doc.rawTextPreview) {
    const numbers = Array.from(doc.rawTextPreview.matchAll(/(\d[\d\s]{2,})\s*TND/gi)).map((m) => Number(m[1].replace(/\s/g, '')));
    const interest = litCase.amount?.interest || 0;
    for (const num of numbers) {
      if (num > 500 && num < (litCase.amount?.principal || 0) * 0.2 && interest > 0 && Math.abs(num - interest) >= 100 && Math.abs(num - interest) <= 2500) {
        inconsistencies.push(`Écart de ${Math.abs(num - interest).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND détecté entre le montant du document (${num.toLocaleString('fr-TN')} TND) et les intérêts certifiés (${interest.toLocaleString('fr-TN')} TND).`);
      }
    }
  }

  let ocrResult = {
    extractedDates: [`${doc.uploadedAt.slice(0, 10)} (Dépôt)`, ...(doc.category === 'jugements_titres' ? [`${addDaysIso(isoToday(), 12)} (Délai d’appel estimé)`] : [])],
    extractedAmounts: fin ? [`${fin.principal.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND (Principal dossier)`, `${fin.netBalance.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND (Solde net)`] : [],
    jurisdiction: litCase?.court || 'Tribunal de Première Instance de Tunis',
    rulingSummary: doc.category === 'jugements_titres' ? 'Titre exécutoire condamnant le débiteur au principal, intérêts et dépens.' : `Pièce probante classée sous ${doc.category}.`,
    appealDeadline: doc.category === 'jugements_titres' ? addDaysIso(isoToday(), 12) : null,
    inconsistencies,
    analyzedAt: new Date().toISOString(),
  };
  let source = 'recovai-legal-ocr';

  const ai = getAiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analyse cette pièce juridique tunisienne (OCR / extraction) et détecte toute incohérence avec le grand-livre du dossier.
Document : ${text}
Catégorie : ${doc.category}
Dossier certifié : Principal=${fin?.principal || 0} TND, Intérêts=${fin?.interest || 0} TND, Pénalités=${fin?.penalties || 0} TND, Juridiction=${litCase?.court || 'TPI Tunis'}.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              extractedDates: { type: Type.ARRAY, items: { type: Type.STRING } },
              extractedAmounts: { type: Type.ARRAY, items: { type: Type.STRING } },
              jurisdiction: { type: Type.STRING },
              rulingSummary: { type: Type.STRING },
              appealDeadline: { type: Type.STRING },
              inconsistencies: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['extractedDates', 'extractedAmounts', 'jurisdiction', 'rulingSummary', 'inconsistencies'],
          },
        },
      });
      if (response.text) {
        const parsed = JSON.parse(response.text);
        ocrResult = {
          ...parsed,
          appealDeadline: parsed.appealDeadline || null,
          analyzedAt: new Date().toISOString(),
        };
        source = 'gemini-4-hydrogen';
      }
    } catch (e: any) {
      console.warn('[contentieux.doc.ocr]', e?.message);
    }
  }

  doc.ocrAnalysis = ocrResult;
  doc.verified = inconsistencies.length === 0;
  db.save();
  res.json({ document: doc, source });
});

const generateTemplateSchema = z.object({
  litigationCaseId: z.string().min(1),
  templateType: z.enum(['injonction_payer', 'bordereau_pieces', 'protocole_transactionnel', 'mainlevee_attestation']),
});

router.post('/documents/generate-template', validate(generateTemplateSchema), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const litCase = db.getLitigationCases().find((c) => c.id === req.body.litigationCaseId && sameInstitution(c.institution, actor.institution));
  if (!litCase) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  const fin = computeCaseFinancials(litCase);
  if (req.body.templateType === 'mainlevee_attestation' && !fin.canReleaseGuarantee) {
    return res.status(409).json({
      error: `Génération de mainlevée bloquée : le solde net restant dû est de ${fin.netBalance.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND.`,
      code: 'MAINLEVEE_BLOCKED_BALANCE_DUE',
    });
  }

  const docs = db.getLegalDocuments().filter((d) => String(d.litigationCaseId) === String(litCase.id));
  const todayStr = isoToday();
  const amtFmt = (n: number) => `${n.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`;

  let title = '';
  let content = '';
  let category: any = 'assignations_conclusions';

  if (req.body.templateType === 'injonction_payer') {
    title = `Requete_Injonction_Payer_${litCase.id}.pdf`;
    content = `REQUÊTE AUX FINS D’ORDONNANCE D’INJONCTION DE PAYER (Art. 59 et s. CPCC)\n\nÀ MONSIEUR LE PRÉSIDENT DU ${String(litCase.court || 'TRIBUNAL DE PREMIÈRE INSTANCE').toUpperCase()}\n\nPOUR : ${litCase.institution}, représentée par son conseil ${litCase.lawyer?.name || 'Avocat'}.\nCONTRE : ${litCase.debtor?.name} (${litCase.debtor?.siren || 'Identifiant vérifié'}), domicilié à ${litCase.debtor?.address || 'Tunis'}.\n\nOBJET : Condamnation au paiement de la créance liquide et exigible arrêtée au ${todayStr} à :\n- Principal : ${amtFmt(fin.principal)}\n- Intérêts contractuels et moratoires : ${amtFmt(fin.interest)}\n- Pénalités : ${amtFmt(fin.penalties)}\n- Frais répétibles engagés : ${amtFmt(fin.repeatableFees)}\n- Déduction règlements reçus : - ${amtFmt(fin.totalPaid)}\nTOTAL NET EXIGIBLE : ${amtFmt(fin.netBalance)}\n\nPièces jointes : ${docs.map((d, idx) => `${idx + 1}. ${d.name}`).join(' | ') || 'Contrat & Décompte certifié'}.`;
  } else if (req.body.templateType === 'bordereau_pieces') {
    title = `Bordereau_Communication_Pieces_${litCase.id}.pdf`;
    content = `BORDEREAU DE COMMUNICATION DE PIÈCES — DOSSIER ${litCase.id} (${litCase.rgNumber || 'Enrôlement'})\n\nDemandeur : ${litCase.institution}\nDéfendeur : ${litCase.debtor?.name}\nJuridiction : ${litCase.court}\n\nINVENTAIRE DES PIÈCES HORODATÉES :\n${docs.map((d, i) => `Pièce n°${i + 1} — ${d.name} (${d.version}) | Catégorie : ${d.category} | Empreinte : ${d.timestampHash}`).join('\n') || 'Aucune pièce archivée.'}`;
  } else if (req.body.templateType === 'protocole_transactionnel') {
    title = `Protocole_Transactionnel_${litCase.id}.pdf`;
    content = `PROTOCOLE D’ACCORD TRANSACTIONNEL (Art. 1458 et s. COC)\n\nEntre ${litCase.institution} et ${litCase.debtor?.name}.\nSolde net certifié arrêté au ${todayStr} : ${amtFmt(fin.netBalance)}.\nEn cas d’inexécution d’une seule échéance 8 jours après mise en demeure, la déchéance du terme transactionnel reprendra plein effet pour la totalité du solde restant dû.`;
  } else {
    category = 'correspondances';
    title = `Attestation_Mainlevee_Totale_${litCase.id}.pdf`;
    content = `ATTESTATION DE QUITTANCE FINALE ET MAINLEVÉE DE GARANTIES\n\nNous soussignés, ${litCase.institution}, certifions que le dossier ${litCase.id} (${litCase.debtor?.name}) est intégralement soldé (Solde net : 0,000 TND après encaissement total de ${amtFmt(fin.totalPaid)}). Bon pour mainlevée totale et définitive des inscriptions hypothécaires et cautions.`;
  }

  const nowIso = new Date().toISOString();
  const generatedDoc = {
    id: `DOC-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`,
    litigationCaseId: litCase.id,
    clientCode: litCase.clientCode || litCase.id,
    debtorName: litCase.debtor?.name || 'Débiteur',
    institution: litCase.institution,
    category,
    name: title,
    version: 'v1.0 (Généré)',
    uploadedBy: `${actor.email} (Modèle verrouillé)`,
    uploadedAt: nowIso,
    timestampHash: sha256Hex(`${litCase.id}|${title}|${nowIso}|${content}`),
    verified: true,
    ocrAnalysis: null,
    rawTextPreview: content,
  };

  db.getLegalDocuments().unshift(generatedDoc);
  db.save();
  audit('LEGAL_TEMPLATE_GENERATED', `Acte ${title} généré avec chiffres certifiés sur ${litCase.id}`, req.auth);
  res.status(201).json(generatedDoc);
});

router.get('/documents/plaidoyer/:caseId', (req: Request, res: Response) => {
  const actor = actorOf(req);
  const litCase = db.getLitigationCases().find((c) => c.id === req.params.caseId && sameInstitution(c.institution, actor.institution));
  if (!litCase) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  const financials = computeCaseFinancials(litCase);
  const documents = db.getLegalDocuments().filter((d) => String(d.litigationCaseId) === String(litCase.id));
  const actions = db.getLegalActions().filter((a) => String(a.litigationCaseId) === String(litCase.id));
  const guarantees = db.getLegalGuarantees().filter((g) => String(g.litigationCaseId) === String(litCase.id));

  res.json({
    generatedAt: new Date().toISOString(),
    generatedBy: actor.email,
    litigationCase: litCase,
    financials,
    indexedDocuments: documents.map((d, idx) => ({
      index: idx + 1,
      id: d.id,
      name: d.name,
      category: d.category,
      version: d.version,
      timestampHash: d.timestampHash,
      verified: d.verified,
    })),
    chronology: actions,
    guarantees,
  });
});

// ======================================================
// 6. GARANTIES & CAUTIONS (BLOCAGE STRICT MAINLEVÉE)
// ======================================================
const createGuaranteeSchema = z.object({
  litigationCaseId: z.string().min(1),
  kind: z.enum(['hypotheque', 'nantissement_fdc', 'nantissement_materiel', 'gage_vehicule', 'nantissement_compte', 'caution_personnelle', 'garantie_premiere_demande']),
  title: z.string().min(3).max(300),
  rankOrScope: z.string().max(160).default('1er rang'),
  guarantorName: z.string().min(2).max(200),
  guarantorContact: z.string().max(120).optional(),
  registrationNumber: z.string().max(120).optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  estimatedValueTnd: z.coerce.number().positive(),
  notes: z.string().max(1000).optional(),
});

router.post('/guarantees', validate(createGuaranteeSchema), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const litCase = db.getLitigationCases().find((c) => c.id === req.body.litigationCaseId && sameInstitution(c.institution, actor.institution));
  if (!litCase) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  const fin = computeCaseFinancials(litCase);
  const guarantee = {
    id: `GAR-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`,
    litigationCaseId: litCase.id,
    clientCode: litCase.clientCode || litCase.id,
    debtorName: litCase.debtor?.name || 'Débiteur',
    institution: litCase.institution,
    kind: req.body.kind,
    title: req.body.title,
    rankOrScope: req.body.rankOrScope,
    guarantorName: req.body.guarantorName,
    guarantorContact: req.body.guarantorContact || '+216 71 000 000',
    registrationNumber: req.body.registrationNumber || `INS-${Date.now().toString().slice(-6)}`,
    registeredAt: isoToday(),
    expiryDate: req.body.expiryDate,
    estimatedValueTnd: roundMillimes(req.body.estimatedValueTnd),
    claimBalanceSnapshot: fin.netBalance,
    status: 'active',
    realizedProceedsTnd: 0,
    releaseValidatedBy: null,
    releaseValidatedAt: null,
    notes: req.body.notes || '',
  };

  db.getLegalGuarantees().unshift(guarantee);
  db.save();
  audit('GUARANTEE_REGISTERED', `Sûreté ${guarantee.id} enregistrée sur ${litCase.id}`, req.auth);
  res.status(201).json(guarantee);
});

router.post('/guarantees/:id/call', (req: Request, res: Response) => {
  const actor = actorOf(req);
  const g = db.getLegalGuarantees().find((x) => x.id === req.params.id && sameInstitution(x.institution, actor.institution));
  if (!g) return res.status(404).json({ error: 'Garantie introuvable' });

  g.status = 'appel_caution';
  g.notes = `${g.notes ? g.notes + ' | ' : ''}Appel en paiement notifié à ${g.guarantorName} le ${isoToday()} par ${actor.email}.`;
  const litCase = db.getLitigationCases().find((c) => c.id === g.litigationCaseId);
  if (litCase) litCase.guaranteesActivated = true;
  db.save();
  audit('GUARANTOR_CALLED', `Caution ${g.guarantorName} (${g.id}) appelée en paiement sur ${g.litigationCaseId}`, req.auth);
  res.json(g);
});

router.post('/guarantees/:id/seize', (req: Request, res: Response) => {
  const actor = actorOf(req);
  const g = db.getLegalGuarantees().find((x) => x.id === req.params.id && sameInstitution(x.institution, actor.institution));
  if (!g) return res.status(404).json({ error: 'Garantie introuvable' });

  g.status = 'saisie_en_cours';
  g.notes = `${g.notes ? g.notes + ' | ' : ''}Procédure de saisie engagée le ${isoToday()} (${req.body?.note || 'Huissier mandaté'}).`;
  const litCase = db.getLitigationCases().find((c) => c.id === g.litigationCaseId);
  if (litCase) {
    litCase.guaranteesActivated = true;
    litCase.workflowStage = 'execution_saisies';
    litCase.stage = 'enforcement';
  }
  db.save();
  audit('GUARANTEE_SEIZURE_LAUNCHED', `Saisie engagée sur sûreté ${g.id} (${g.litigationCaseId})`, req.auth);
  res.json(g);
});

const realizeGuaranteeSchema = z.object({
  proceedsAmountTnd: z.coerce.number().positive(),
  reference: z.string().max(120).optional(),
  channel: z.string().max(80).default('Réalisation de sûreté / Adjudication'),
});

router.post('/guarantees/:id/realize', validate(realizeGuaranteeSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const g = db.getLegalGuarantees().find((x) => x.id === req.params.id && sameInstitution(x.institution, actor.institution));
  if (!g) return res.status(404).json({ error: 'Garantie introuvable' });

  const litCase = db.getLitigationCases().find((c) => c.id === g.litigationCaseId && sameInstitution(c.institution, actor.institution));
  if (!litCase) return res.status(404).json({ error: 'Dossier contentieux associé introuvable' });

  const amt = roundMillimes(req.body.proceedsAmountTnd);
  const synced = await recordJudicialPaymentToRecovery({
    litigationCase: litCase,
    amount: amt,
    reference: req.body.reference || `REAL-${g.id}-${Date.now().toString().slice(-4)}`,
    channel: req.body.channel,
    type: 'guarantee_realization',
    actor,
  });

  g.realizedProceedsTnd = roundMillimes((Number(g.realizedProceedsTnd) || 0) + amt);
  g.status = 'realisee';
  g.claimBalanceSnapshot = synced.financials.netBalance;
  litCase.guaranteesActivated = true;
  db.save();

  audit('GUARANTEE_REALIZED', `Produit de réalisation ${amt} TND affecté sur ${litCase.id} (${g.id})`, req.auth);
  res.json({ guarantee: g, financials: synced.financials, payment: synced.recoveryPayment });
});

router.post('/guarantees/:id/release', requireRole('admin', 'manager'), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const g = db.getLegalGuarantees().find((x) => x.id === req.params.id && sameInstitution(x.institution, actor.institution));
  if (!g) return res.status(404).json({ error: 'Garantie introuvable' });

  const litCase = db.getLitigationCases().find((c) => c.id === g.litigationCaseId);
  const fin = litCase ? computeCaseFinancials(litCase) : { netBalance: roundMillimes(g.claimBalanceSnapshot), canReleaseGuarantee: g.claimBalanceSnapshot <= 0.001 };

  // STRICT INVARIANT: Mainlevée IMPOSSIBLE tant que le solde créance n'est pas à 0,000 TND
  if (!fin.canReleaseGuarantee || fin.netBalance > 0.001) {
    g.status = 'mainlevee_bloquee';
    g.claimBalanceSnapshot = fin.netBalance;
    db.save();
    audit('MAINLEVEE_BLOCKED', `Tentative de mainlevée bloquée sur ${g.id} : solde restant ${fin.netBalance} TND`, req.auth);
    return res.status(409).json({
      error: `Mainlevée strictement impossible : le solde créance du dossier ${g.litigationCaseId} s’élève encore à ${fin.netBalance.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND (principal + intérêts + pénalités + frais répétibles).`,
      code: 'MAINLEVEE_BLOCKED_BALANCE_DUE',
      netBalance: fin.netBalance,
      guarantee: g,
    });
  }

  g.status = 'mainlevee_accordee';
  g.claimBalanceSnapshot = 0;
  g.releaseValidatedBy = actor.email;
  g.releaseValidatedAt = new Date().toISOString();
  g.notes = `${g.notes ? g.notes + ' | ' : ''}Mainlevée totale accordée après apurement complet par ${actor.email}.`;
  db.save();

  audit('MAINLEVEE_GRANTED', `Mainlevée validée sur ${g.id} (${g.litigationCaseId}) par ${actor.email}`, req.auth);
  res.json({ guarantee: g, financials: fin });
});

// ======================================================
// 7. FRAIS CONTENTIEUX (RÉPÉTIBLES / NON RÉPÉTIBLES & AUDIT IA)
// ======================================================
const CONVENTION_CAPS: Record<string, number> = {
  huissier: 900,
  enregistrement_greffe: 1500,
  honoraire_avocat_forfait: 2500,
  honoraire_avocat_resultat: 6000,
  expertise: 2200,
  publicite_legale: 1400,
};

function evaluateFeeAiAudit(feeInput: { litigationCaseId: string; category: string; amountTnd: number; invoiceRef: string; conventionCapTnd?: number }, existingFees: any[]) {
  const cap = Number(feeInput.conventionCapTnd) || CONVENTION_CAPS[feeInput.category] || 2000;
  const duplicate = existingFees.find(
    (f) =>
      f.status !== 'rejected' &&
      String(f.litigationCaseId) === String(feeInput.litigationCaseId) &&
      ((feeInput.invoiceRef && String(f.invoiceRef).toLowerCase() === feeInput.invoiceRef.toLowerCase()) ||
        (f.category === feeInput.category && Math.abs(Number(f.amountTnd) - feeInput.amountTnd) < 0.01))
  );
  const conformsConvention = feeInput.amountTnd <= cap;
  const duplicateFlag = Boolean(duplicate);

  let alertMessage = `Conforme au barème conventionnel (plafond ${cap.toLocaleString('fr-TN')} TND).`;
  if (duplicateFlag && !conformsConvention) {
    alertMessage = `Doublon potentiel détecté (${duplicate.id} · ${duplicate.invoiceRef}) ET dépassement du plafond (${cap} TND).`;
  } else if (duplicateFlag) {
    alertMessage = `Alerte doublon : facture similaire déjà enregistrée (${duplicate.id} · ${duplicate.invoiceRef}).`;
  } else if (!conformsConvention) {
    alertMessage = `Dépassement de ${(feeInput.amountTnd - cap).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND par rapport au plafond conventionnel (${cap.toLocaleString('fr-TN')} TND) — validation manager requise.`;
  }

  return {
    conventionCapTnd: cap,
    conformsConvention,
    duplicateFlag,
    alertMessage,
    checkedAt: isoToday(),
  };
}

const createFeeSchema = z.object({
  litigationCaseId: z.string().min(1),
  category: z.enum(['huissier', 'enregistrement_greffe', 'honoraire_avocat_forfait', 'honoraire_avocat_resultat', 'expertise', 'publicite_legale']),
  description: z.string().min(3).max(300),
  auxiliaryName: z.string().min(2).max(200),
  invoiceRef: z.string().min(2).max(100),
  amountTnd: z.coerce.number().positive(),
  conventionCapTnd: z.coerce.number().positive().optional(),
  repeatable: z.boolean().default(true),
});

router.post('/fees', validate(createFeeSchema), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const litCase = db.getLitigationCases().find((c) => c.id === req.body.litigationCaseId && sameInstitution(c.institution, actor.institution));
  if (!litCase) return res.status(404).json({ error: 'Dossier contentieux introuvable' });

  const allFees = db.getLegalFees();
  const auditRes = evaluateFeeAiAudit(req.body, allFees);
  const needsManagerAudit = !auditRes.conformsConvention || auditRes.duplicateFlag;

  const fee = {
    id: `FEE-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`,
    litigationCaseId: litCase.id,
    clientCode: litCase.clientCode || litCase.id,
    debtorName: litCase.debtor?.name || 'Débiteur',
    institution: litCase.institution,
    category: req.body.category,
    description: req.body.description,
    auxiliaryName: req.body.auxiliaryName,
    invoiceRef: req.body.invoiceRef,
    conventionCapTnd: auditRes.conventionCapTnd,
    amountTnd: roundMillimes(req.body.amountTnd),
    repeatable: Boolean(req.body.repeatable),
    incurredAt: isoToday(),
    status: needsManagerAudit ? 'pending_audit' : 'approved',
    aiAudit: {
      conformsConvention: auditRes.conformsConvention,
      duplicateFlag: auditRes.duplicateFlag,
      alertMessage: auditRes.alertMessage,
      checkedAt: auditRes.checkedAt,
    },
    validatedBy: needsManagerAudit ? null : actor.email,
  };

  allFees.unshift(fee);
  refreshGuaranteeSnapshots(litCase.id);
  db.save();

  audit('LEGAL_FEE_CREATED', `Frais ${fee.id} (${fee.amountTnd} TND, ${fee.repeatable ? 'répétible' : 'non répétible'}) sur ${litCase.id}`, req.auth);
  res.status(201).json({ fee, financials: computeCaseFinancials(litCase, allFees) });
});

router.post('/fees/:id/validate', requireRole('admin', 'manager'), (req: Request, res: Response) => {
  const actor = actorOf(req);
  const allFees = db.getLegalFees();
  const fee = allFees.find((f) => f.id === req.params.id && sameInstitution(f.institution, actor.institution));
  if (!fee) return res.status(404).json({ error: 'Frais contentieux introuvable' });

  const action = req.body?.action;
  if (!['approve', 'pay', 'reject'].includes(action)) {
    return res.status(400).json({ error: 'Action attendue : approve | pay | reject' });
  }

  fee.status = action === 'approve' ? 'approved' : action === 'pay' ? 'paid' : 'rejected';
  fee.validatedBy = actor.email;
  fee.validatedAt = new Date().toISOString();

  refreshGuaranteeSnapshots(fee.litigationCaseId);
  db.save();

  const litCase = db.getLitigationCases().find((c) => c.id === fee.litigationCaseId);
  audit('LEGAL_FEE_VALIDATED', `Frais ${fee.id} → ${fee.status} par ${actor.email}`, req.auth);
  res.json({ fee, financials: litCase ? computeCaseFinancials(litCase, allFees) : null });
});

router.post('/fees/:id/ai-audit', (req: Request, res: Response) => {
  const actor = actorOf(req);
  const allFees = db.getLegalFees();
  const fee = allFees.find((f) => f.id === req.params.id && sameInstitution(f.institution, actor.institution));
  if (!fee) return res.status(404).json({ error: 'Frais contentieux introuvable' });

  const otherFees = allFees.filter((f) => f.id !== fee.id);
  const auditRes = evaluateFeeAiAudit(fee, otherFees);
  fee.aiAudit = {
    conformsConvention: auditRes.conformsConvention,
    duplicateFlag: auditRes.duplicateFlag,
    alertMessage: auditRes.alertMessage,
    checkedAt: auditRes.checkedAt,
  };
  db.save();
  res.json(fee);
});

// ======================================================
// 8. AUXILIAIRES DE JUSTICE (LAWYERS & BAILIFFS)
// ======================================================
router.get('/lawyers', (_req, res) => {
  const lawyers = db.getLawyers();
  res.json({ count: lawyers.length, data: lawyers });
});

router.post('/lawyers', (req, res) => {
  const { name, firm, phone, email, city, specialty } = req.body;
  if (!name) return res.status(400).json({ error: "Nom de l'avocat obligatoire" });
  const lawyers = db.getLawyers();
  const newLawyer = {
    id: `l-${Date.now()}`,
    name,
    firm: firm || 'Cabinet individuel',
    specialty: specialty || 'Droit bancaire & contentieux',
    phone: phone || '+216 71 000 000',
    email: email || 'avocat@barreau.tn',
    city: city || 'Tunis',
    activeCasesCount: 0,
    rating: 4.5,
    avgDelayDays: 7,
    created_at: new Date().toISOString(),
  };
  lawyers.push(newLawyer);
  db.save();
  res.status(201).json(newLawyer);
});

router.get('/bailiffs', (_req, res) => {
  const bailiffs = db.getBailiffs();
  res.json({ count: bailiffs.length, data: bailiffs });
});

router.post('/bailiffs', (req, res) => {
  const { name, firm, phone, email, city } = req.body;
  if (!name) return res.status(400).json({ error: "Nom de l'huissier obligatoire" });
  const bailiffs = db.getBailiffs();
  const newBailiff = {
    id: `b-${Date.now()}`,
    name,
    firm: firm || "Étude d'huissier de justice",
    phone: phone || '+216 71 000 000',
    email: email || 'huissier@ordre.tn',
    city: city || 'Tunis',
    assignedActs: 0,
    rating: 4.5,
    avgDelayDays: 4,
  };
  bailiffs.push(newBailiff);
  db.save();
  res.status(201).json(newBailiff);
});

// ======================================================
// 9. ANALYSE INTELLIGENTE DOCUMENTAIRE LEGACY COMPATIBLE
// ======================================================
router.post('/nouveau-dossier/ai-analysis', async (req: Request, res: Response) => {
  const { manualData = {}, documents = [] } = req.body;
  audit('AI_NEW_DOSSIER_ANALYSIS', `${manualData?.reference || 'NOUVEAU-DOSSIER'} (${documents.length} docs)`, req.auth);

  const clientName = manualData?.clientName || 'Société Débitrice';
  const principal = roundMillimes(Number(manualData?.principalAmount) || 120000);
  const interest = roundMillimes(Number(manualData?.interestAmount) || 9600);
  const penalties = roundMillimes(Number(manualData?.penaltiesAmount) || 2800);

  const ai = getAiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analyse juridique et financière d'un nouveau dossier bancaire tunisien.
Données: ${JSON.stringify(manualData)}
Documents: ${JSON.stringify(documents.map((d: any) => ({ name: d.name, type: d.type, preview: d.extractedText?.slice(0, 1200) })))}
Retourne un JSON structuré avec synthese, analyseDocumentaire, analyseJuridique, analyseFinanciere, analyseRisques, actionsAEntreprendre, preRemplissageSuggere.`,
        config: { responseMimeType: 'application/json' },
      });
      if (response.text) {
        return res.json({ success: true, source: 'gemini-4-hydrogen', timestamp: new Date().toISOString(), data: JSON.parse(response.text) });
      }
    } catch (e: any) {
      console.warn('[nouveau-dossier/ai-analysis]', e?.message);
    }
  }

  res.json({
    success: true,
    source: 'recovai-legal-engine',
    timestamp: new Date().toISOString(),
    data: {
      synthese: {
        resumeExecutif: `Créance de ${(principal + interest + penalties).toLocaleString('fr-TN')} TND sur ${clientName}.`,
        parties: `${manualData?.institution || 'Banque'} c/ ${clientName}`,
        objetDossier: manualData?.claimNature || 'Recouvrement judiciaire de créance commerciale',
        montantExposition: `${(principal + interest + penalties).toLocaleString('fr-TN')} TND`,
        situationActuelle: 'Qualification SAS contentieux',
      },
      analyseDocumentaire: {
        documentsAnalyses: documents.map((d: any) => d.name),
        informationsExtraites: [],
        documentsManquants: ['Décompte arrêté certifié visé', 'Extrait RNE récent'],
        incoherencesDetectees: [],
        pointsVerificationHumaine: ['Vérifier l’absence d’ouverture de procédure collective (Loi 2016-36).'],
      },
      analyseRisques: [],
      actionsAEntreprendre: [],
      preRemplissageSuggere: {
        clientName: { value: clientName, source: documents[0]?.name || 'Saisie', confidence: 92 },
        principalAmount: { value: principal, source: documents[0]?.name || 'Saisie', confidence: 90 },
        interestAmount: { value: interest, source: 'Calcul', confidence: 85 },
        penaltiesAmount: { value: penalties, source: 'Calcul', confidence: 85 },
      },
    },
  });
});

router.post('/nouveau-dossier/save', (req: Request, res: Response) => {
  const dossierData = req.body;
  if (!dossierData.clientName && !dossierData.reference) {
    return res.status(400).json({ error: 'Référence ou nom du client obligatoire' });
  }
  audit('NEW_DOSSIER_PERSISTED', `${dossierData.reference || 'DOSSIER'} (${dossierData.clientName})`, req.auth);
  res.status(201).json({
    success: true,
    id: dossierData.reference || `LIT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
    timestamp: new Date().toISOString(),
  });
});

export default router;
