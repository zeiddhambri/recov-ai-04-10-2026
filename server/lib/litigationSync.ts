import { db } from '../db/dataStore';
import { getRepository, type ActorRef } from '../db/repo';

export const roundMillimes = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;

export interface CaseFinancialStatement {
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

export function computeCaseFinancials(litCase: any, allFees: any[] = db.getLegalFees()): CaseFinancialStatement {
  const principal = roundMillimes(Number(litCase?.amount?.principal) || 0);
  const interest = roundMillimes(Number(litCase?.amount?.interest) || 0);
  const penalties = roundMillimes(Number(litCase?.amount?.penalties) || 0);

  const caseFees = allFees.filter(
    (f) => String(f.litigationCaseId) === String(litCase?.id) && f.status !== 'rejected'
  );

  const repeatableFees = caseFees.length > 0
    ? roundMillimes(caseFees.filter((f) => Boolean(f.repeatable)).reduce((s, f) => s + (Number(f.amountTnd) || 0), 0))
    : roundMillimes((Number(litCase?.amount?.legalFees) || 0) + (Number(litCase?.amount?.bailiffFees) || 0));

  const nonRepeatableFees = roundMillimes(
    caseFees.filter((f) => !f.repeatable).reduce((s, f) => s + (Number(f.amountTnd) || 0), 0)
  );

  const totalClaim = roundMillimes(principal + interest + penalties + repeatableFees);
  const totalPaid = roundMillimes(
    (litCase?.payments || []).reduce((s: number, p: any) => s + (Number(p.amount) || 0), 0)
  );
  const netBalance = roundMillimes(Math.max(0, totalClaim - totalPaid));
  const recoveryRatePct = totalClaim > 0 ? Math.min(100, Math.round((totalPaid / totalClaim) * 1000) / 10) : 0;

  return {
    principal,
    interest,
    penalties,
    repeatableFees,
    nonRepeatableFees,
    totalClaim,
    totalPaid,
    netBalance,
    recoveryRatePct,
    canReleaseGuarantee: netBalance <= 0.001,
  };
}

export function refreshGuaranteeSnapshots(litigationCaseId: string) {
  const litCase = db.getLitigationCases().find((c) => String(c.id) === String(litigationCaseId));
  if (!litCase) return;
  const fin = computeCaseFinancials(litCase);
  for (const g of db.getLegalGuarantees()) {
    if (String(g.litigationCaseId) === String(litigationCaseId)) {
      g.claimBalanceSnapshot = fin.netBalance;
      if (fin.canReleaseGuarantee && g.status === 'mainlevee_bloquee') {
        g.status = 'active';
      }
    }
  }
}

export function syncLitigationOnValidatedPayment(params: {
  dossierId?: string | null;
  clientCode?: string | null;
  amount: number;
  reference: string;
  paymentId: string;
  paidAt?: string;
}) {
  const cases = db.getLitigationCases();
  const matched = cases.find(
    (c) =>
      (params.dossierId && c.dossierId && String(c.dossierId) === String(params.dossierId)) ||
      (params.clientCode && c.clientCode && String(c.clientCode) === String(params.clientCode))
  );
  if (!matched) return null;

  matched.payments = matched.payments || [];
  const alreadyExists = matched.payments.some(
    (p: any) => String(p.reference) === String(params.reference) || String(p.paymentId) === String(params.paymentId)
  );

  if (!alreadyExists) {
    matched.payments.push({
      id: `lp-${params.paymentId}`,
      paymentId: params.paymentId,
      date: (params.paidAt || new Date().toISOString()).slice(0, 10),
      amount: roundMillimes(params.amount),
      reference: params.reference,
      type: 'reconciled_recovery',
    });
  }

  const fin = computeCaseFinancials(matched);
  matched.lastUpdate = new Date().toISOString().slice(0, 10);
  if (fin.canReleaseGuarantee) {
    matched.stage = 'closed_recovered';
    matched.workflowStage = 'cloture_radie';
  }
  refreshGuaranteeSnapshots(matched.id);
  return { litigationCase: matched, financials: fin };
}

export async function recordJudicialPaymentToRecovery(params: {
  litigationCase: any;
  amount: number;
  reference: string;
  channel: string;
  type: 'partial' | 'judicial_seizure' | 'guarantee_realization' | 'settlement';
  actor: ActorRef;
}) {
  const { litigationCase, amount, reference, channel, type, actor } = params;
  const amt = roundMillimes(amount);
  const nowIso = new Date().toISOString();

  litigationCase.payments = litigationCase.payments || [];
  const paymentId = `PAY-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`;
  litigationCase.payments.push({
    id: `lp-${Date.now()}`,
    paymentId,
    date: nowIso.slice(0, 10),
    amount: amt,
    reference,
    type,
  });

  const fin = computeCaseFinancials(litigationCase);
  litigationCase.lastUpdate = nowIso.slice(0, 10);
  if (fin.canReleaseGuarantee) {
    litigationCase.stage = 'closed_recovered';
    litigationCase.workflowStage = 'cloture_radie';
  }
  refreshGuaranteeSnapshots(litigationCase.id);

  // Sync to recoveryPayments so Paiements récupérés & KPIs/Incentives update live
  const feeShare = Math.min(amt, Math.min(450, roundMillimes(amt * 0.02)));
  const interestShare = Math.min(roundMillimes(amt - feeShare), roundMillimes(litigationCase.amount?.interest || 0));
  const principalShare = roundMillimes(Math.max(0, amt - feeShare - interestShare));

  const recPayment = {
    id: paymentId,
    dossierId: String(litigationCase.dossierId || litigationCase.id),
    clientCode: litigationCase.clientCode || litigationCase.id,
    debtorName: litigationCase.debtor?.name || 'Débiteur Contentieux',
    institution: litigationCase.institution || null,
    portfolio: litigationCase.portfolio || 'Contentieux',
    amount: amt,
    dossierTotalDue: fin.totalClaim,
    remainingBalanceAfter: fin.netBalance,
    status: fin.canReleaseGuarantee ? 'reconciled' : 'partial',
    attribution: 'manual',
    attributionDetail: `Encaissement judiciaire (${litigationCase.id})`,
    collectorName: litigationCase.manager || 'Nadia Gharbi',
    typology: 'litigationExecution',
    channel,
    bankRef: reference,
    receiptNumber: `QUIT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`,
    allocation: {
      fees: feeShare,
      interest: interestShare,
      principal: principalShare,
    },
    daysToRecover: Number(litigationCase.transmissionDays) || 30,
    paidAt: nowIso,
    reconciledAt: nowIso,
    reconciledBy: actor.email,
  };
  db.getRecoveryPayments().unshift(recPayment);

  // Sync underlying dossier if linked
  if (litigationCase.dossierId) {
    const repo = getRepository();
    const dossier = await repo.getDossierForInstitution(String(litigationCase.dossierId), actor.institution);
    if (dossier) {
      const nextRecovered = roundMillimes((Number(dossier.recovered_amount) || 0) + amt);
      const nextStatus = nextRecovered >= (Number(dossier.amount) || 0) ? 'paye' : 'partiellement_paye';
      await repo.patchDossier(String(dossier.id), { recovered_amount: nextRecovered, status: nextStatus }, actor, null);
    }
  }

  db.save();
  return { financials: fin, recoveryPayment: recPayment };
}
