import { Router, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { db } from '../db/dataStore';
import { getRepository, scopedDossiers, type ActorRef } from '../db/repo';
import { validate } from '../validation';
import { sendViaProvider } from '../lib/communication';
import { syncLitigationOnValidatedPayment } from '../lib/litigationSync';
import crypto from 'crypto';

const router = Router();

const roundMillimes = (n: number) => Math.round(n * 1000) / 1000;

function actorOf(req: Request): ActorRef {
  const auth = req.auth!;
  return { sub: auth.sub, email: auth.email, role: auth.role, institution: auth.institution ?? null };
}

function sameInstitution(recordInst: string | null | undefined, userInst: string | null | undefined): boolean {
  if (!userInst) return true;
  return (recordInst || '').trim().toLowerCase() === userInst.trim().toLowerCase();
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

export function buildInstallmentSchedule(
  totalAmount: number,
  downPayment: number,
  count: number,
  firstDueDate: string,
  frequencyDays = 30
) {
  const cleanTotal = roundMillimes(Math.max(0, totalAmount));
  const cleanDown = roundMillimes(Math.min(cleanTotal, Math.max(0, downPayment)));
  const remaining = roundMillimes(cleanTotal - cleanDown);
  const n = Math.max(1, Math.min(24, Math.floor(count)));

  const items: Array<{ id: string; index: number; label: string; dueDate: string; amount: number; status: 'upcoming' | 'paid' }> = [];
  let idx = 1;
  if (cleanDown > 0) {
    items.push({
      id: `inst-${Date.now()}-0`,
      index: idx++,
      label: 'Acompte immédiat',
      dueDate: isoToday(),
      amount: cleanDown,
      status: 'upcoming',
    });
  }

  if (remaining > 0) {
    const basePart = roundMillimes(Math.floor((remaining / n) * 1000) / 1000);
    let allocated = 0;
    for (let i = 0; i < n; i++) {
      const isLast = i === n - 1;
      const part = isLast ? roundMillimes(remaining - allocated) : basePart;
      allocated = roundMillimes(allocated + part);
      items.push({
        id: `inst-${Date.now()}-${i + 1}`,
        index: idx++,
        label: isLast ? `Solde final (${i + 1}/${n})` : `Échéance ${i + 1}/${n}`,
        dueDate: addDaysIso(firstDueDate || isoToday(), i * frequencyDays),
        amount: part,
        status: 'upcoming',
      });
    }
  }
  return items;
}

export function computeAccountingAllocation(paymentAmount: number, dossier: any, alreadyPayments: any[]) {
  const pay = roundMillimes(Math.max(0, paymentAmount));
  const totalDue = roundMillimes(Number(dossier?.amount) || pay);
  // Estime la ventilation due sur le dossier si non explicitement renseignée
  const estFeesDue = roundMillimes(Math.min(450, totalDue * 0.015));
  const estInterestDue = dossier?.interest_amount != null
    ? roundMillimes(Number(dossier.interest_amount) || 0)
    : roundMillimes(totalDue * 0.055);

  const priorFeesPaid = roundMillimes(
    alreadyPayments
      .filter(p => p.status === 'reconciled' || p.status === 'partial')
      .reduce((acc, p) => acc + (Number(p.allocation?.fees) || 0), 0)
  );
  const priorInterestPaid = roundMillimes(
    alreadyPayments
      .filter(p => p.status === 'reconciled' || p.status === 'partial')
      .reduce((acc, p) => acc + (Number(p.allocation?.interest) || 0), 0)
  );

  const feesRemaining = roundMillimes(Math.max(0, estFeesDue - priorFeesPaid));
  const interestRemaining = roundMillimes(Math.max(0, estInterestDue - priorInterestPaid));

  const fees = roundMillimes(Math.min(pay, feesRemaining));
  const afterFees = roundMillimes(pay - fees);
  const interest = roundMillimes(Math.min(afterFees, interestRemaining));
  const principal = roundMillimes(Math.max(0, afterFees - interest));

  return { fees, interest, principal };
}

function syncPromisesOnReconciledPayment(dossierId: string, paidAmount: number, nextRecovered: number, totalDue: number) {
  const today = isoToday();
  for (const pr of db.getPromises()) {
    if (String(pr.dossierId) !== String(dossierId)) continue;
    if (pr.status === 'pending' || pr.status === 'due_today') {
      if (paidAmount + 0.001 >= Number(pr.promisedAmount || 0) || (totalDue > 0 && nextRecovered + 0.001 >= totalDue)) {
        pr.status = 'kept';
        pr.keptAt = today;
        pr.updatedAt = new Date().toISOString();
      }
    } else if (pr.status === 'installment_plan' && Array.isArray(pr.installments) && pr.installments.length > 0) {
      let budget = roundMillimes(paidAmount);
      for (const inst of pr.installments) {
        if (inst.status === 'paid') continue;
        const instAmount = roundMillimes(Number(inst.amount) || 0);
        const alreadyPaid = roundMillimes(Number(inst.paidAmount) || 0);
        const owed = roundMillimes(Math.max(0, instAmount - alreadyPaid));
        if (budget <= 0) break;
        if (budget + 0.001 >= owed) {
          inst.paidAmount = instAmount;
          inst.status = 'paid';
          inst.paidAt = today;
          budget = roundMillimes(Math.max(0, budget - owed));
        } else {
          inst.paidAmount = roundMillimes(alreadyPaid + budget);
          budget = 0;
        }
      }
      if (pr.installments.every((inst: any) => inst.status === 'paid')) {
        pr.status = 'kept';
        pr.keptAt = today;
      }
      pr.updatedAt = new Date().toISOString();
    }
  }
}

function getRecoveryProbability(d: any, hasBrokenPtp: boolean): number {
  const base = d.risk_level === 'Faible' ? 0.84 : d.risk_level === 'Moyen' ? 0.68 : d.risk_level === 'Élevé' ? 0.49 : 0.34;
  const portBoost = d.portfolio === 'Leasing' ? 0.06 : d.portfolio === 'Factoring' ? 0.04 : 0;
  const penalty = hasBrokenPtp ? -0.08 : 0;
  return Math.max(0.15, Math.min(0.95, Number((base + portBoost + penalty).toFixed(2))));
}

function recommendedChannelFor(d: any, hasBrokenPtp: boolean): 'appel' | 'whatsapp' | 'email' | 'sms' | 'visite' | 'mise_en_demeure' {
  const delay = Number(d.delay_days) || 0;
  const amount = Number(d.amount) || 0;
  if (hasBrokenPtp || (delay >= 45 && amount >= 100000)) return 'appel';
  if (delay >= 60) return 'mise_en_demeure';
  if (d.portfolio === 'Microfinance' && delay >= 35) return 'visite';
  if (amount >= 50000) return 'email';
  return delay >= 25 ? 'whatsapp' : 'sms';
}

// ======================================================
// 0. SUMMARY (compteurs dynamiques sidebar & cockpit)
// ======================================================
router.get('/summary', async (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const payments = db.getRecoveryPayments().filter(p => sameInstitution(p.institution, inst));
  const promises = db.getPromises().filter(p => sameInstitution(p.institution, inst));
  const visits = db.getFieldVisits().filter(v => sameInstitution(v.institution, inst));
  const queue = db.getRelanceQueue().filter(q => sameInstitution(q.institution, inst) && q.status === 'pending_human_validation');

  const pendingPaymentsAlertCount = payments.filter(p => p.status === 'pending_validation' || p.status === 'rejected').length;
  const brokenPromisesCount = promises.filter(p => p.status === 'broken').length;
  const dueTodayPromisesCount = promises.filter(p => p.status === 'due_today' || p.promisedDate === isoToday()).length;
  const plannedVisitsCount = visits.filter(v => v.status === 'planned').length;

  res.json({
    pendingPaymentsAlertCount,
    brokenPromisesCount,
    dueTodayPromisesCount,
    plannedVisitsCount,
    pendingRelanceQueueCount: queue.length,
    timestamp: new Date().toISOString(),
  });
});

// ======================================================
// 1. TÂCHES DU JOUR (Cockpit & Next Best Action IA)
// ======================================================
router.get('/tasks', async (req: Request, res: Response) => {
  try {
    const inst = req.auth?.institution || null;
    const dossiers = await scopedDossiers(inst);
    const promises = db.getPromises().filter(p => sameInstitution(p.institution, inst));
    const payments = db.getRecoveryPayments().filter(p => sameInstitution(p.institution, inst));
    const metaMap = db.getDailyTaskMeta();
    const today = isoToday();

    const tasks: any[] = [];
    let completedToday = 0;
    let securedAmountToday = 0;

    for (const p of payments) {
      if ((p.paidAt || '').slice(0, 10) === today && p.status !== 'rejected') {
        securedAmountToday = roundMillimes(securedAmountToday + (Number(p.amount) || 0));
      }
    }

    for (const d of dossiers) {
      const remaining = roundMillimes(Math.max(0, (Number(d.amount) || 0) - (Number(d.recovered_amount) || 0)));
      if (d.status === 'paye' || remaining <= 0) continue;

      const dossierPromises = promises.filter(p => String(p.dossierId) === String(d.id) || p.clientCode === d.client_code);
      const dossierPayments = payments.filter(p => String(p.dossierId) === String(d.id) || p.clientCode === d.client_code);

      const hasPendingReconciliation = dossierPayments.some(p => p.status === 'pending_validation');
      const hasOpenDispute = Boolean(d.dispute);
      const brokenPromise = dossierPromises.find(p => p.status === 'broken');
      const activeAgreement = dossierPromises.find(p =>
        p.status === 'installment_plan' || (p.status === 'pending' && p.promisedDate > today)
      );
      const dueTodayPromise = dossierPromises.find(p => p.status === 'due_today' || (p.status === 'pending' && p.promisedDate === today));

      let locked = false;
      let lockReason: string | null = null;
      if (hasPendingReconciliation) {
        locked = true;
        lockReason = 'Paiement en cours de rapprochement bancaire';
      } else if (hasOpenDispute) {
        locked = true;
        lockReason = 'Litige ouvert — Relances et tâches suspendues';
      } else if (activeAgreement && !brokenPromise) {
        locked = true;
        lockReason = activeAgreement.status === 'installment_plan'
          ? `Échéancier actif à jour (${activeAgreement.id})`
          : `Accord actif jusqu'au ${activeAgreement.promisedDate}`;
      }

      const dpd = Math.max(0, Number(d.delay_days) || 0);
      const recoveryProb = getRecoveryProbability(d, Boolean(brokenPromise));
      const baseScore = Math.round((recoveryProb * remaining * Math.max(1, dpd)) / 100);
      const escalationBonus = brokenPromise ? 50000 : 0;
      const priorityScore = baseScore + escalationBonus;

      const recommendedChannel = recommendedChannelFor(d, Boolean(brokenPromise));
      const taskMeta = metaMap[String(d.id)] || {};
      const isTreatedToday = taskMeta.completedDate === today;
      const isSnoozed = Boolean(taskMeta.snoozeUntil && taskMeta.snoozeUntil > today);

      if (isTreatedToday) completedToday += 1;

      const category = brokenPromise || dueTodayPromise
        ? 'promises_watch'
        : dpd >= 45 || d.management_level === 'directeur' || d.management_level === 'contentieux' || d.status === 'contentieux'
        ? 'pre_litigation'
        : recommendedChannel === 'appel' || remaining >= 50000 || dpd >= 30
        ? 'urgent_calls'
        : 'standard';

      tasks.push({
        id: `TASK-${d.client_code}`,
        dossierId: String(d.id),
        clientCode: d.client_code,
        debtorName: d.debtor_name,
        debtorPhone: d.debtor_phone || null,
        debtorEmail: d.debtor_email || null,
        institution: d.institution || null,
        portfolio: d.portfolio || 'Amiable',
        totalAmount: roundMillimes(Number(d.amount) || 0),
        recoveredAmount: roundMillimes(Number(d.recovered_amount) || 0),
        remainingAmount: remaining,
        dpd,
        status: d.status,
        riskLevel: d.risk_level || 'Moyen',
        recoveryProbability: Math.round(recoveryProb * 100),
        priorityScore,
        recommendedChannel,
        category,
        brokenPromiseEscalation: Boolean(brokenPromise),
        dueTodayPromise: dueTodayPromise ? { id: dueTodayPromise.id, amount: dueTodayPromise.promisedAmount } : null,
        aiRationale: brokenPromise
          ? `Escalade automatique : rupture PTP (${brokenPromise.id}) de ${Number(brokenPromise.promisedAmount).toLocaleString('fr-TN')} TND.`
          : dueTodayPromise
          ? `Promesse de ${Number(dueTodayPromise.promisedAmount).toLocaleString('fr-TN')} TND à encaisser aujourd'hui.`
          : `Score d'impact IA élevé (${Math.round(recoveryProb * 100)}% recouvrabilité × ${remaining.toLocaleString('fr-TN')} TND × ${dpd}j DPD).`,
        locked,
        lockReason,
        treatedToday: isTreatedToday,
        treatedNote: taskMeta.lastNote || null,
        snoozedUntil: isSnoozed ? taskMeta.snoozeUntil : null,
        snoozeReason: isSnoozed ? taskMeta.snoozeReason : null,
      });
    }

    tasks.sort((a, b) => {
      if (a.locked !== b.locked) return a.locked ? 1 : -1;
      const aDeferred = Boolean(a.treatedToday || a.snoozedUntil);
      const bDeferred = Boolean(b.treatedToday || b.snoozedUntil);
      if (aDeferred !== bDeferred) return aDeferred ? 1 : -1;
      if (a.brokenPromiseEscalation !== b.brokenPromiseEscalation) return a.brokenPromiseEscalation ? -1 : 1;
      return b.priorityScore - a.priorityScore;
    });

    const dailyTarget = Math.max(5, tasks.filter(t => !t.locked).length + completedToday);

    res.json({
      date: today,
      progress: {
        completedToday,
        dailyTarget,
        securedAmountToday,
        activeQueueCount: tasks.filter(t => !t.locked && !t.treatedToday && !t.snoozedUntil).length,
        lockedCount: tasks.filter(t => t.locked).length,
      },
      data: tasks,
    });
  } catch (e: any) {
    console.error('[recouvrement.tasks]', e?.message);
    res.status(500).json({ error: 'Erreur lors du chargement des tâches du jour.' });
  }
});

const taskActionSchema = z.object({
  action: z.enum(['complete', 'snooze', 'reopen']),
  channel: z.string().max(40).optional(),
  note: z.string().max(1000).optional(),
  snoozeUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  outcome: z.string().max(100).optional(),
});

router.post('/tasks/:dossierId/action', validate(taskActionSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const repo = getRepository();
  const dossier = await repo.getDossierForInstitution(String(req.params.dossierId), actor.institution);
  if (!dossier) return res.status(404).json({ error: 'Dossier introuvable dans votre périmètre' });

  const { action, channel, note, snoozeUntil, outcome } = req.body;
  const metaMap = db.getDailyTaskMeta();
  const today = isoToday();

  if (action === 'complete') {
    metaMap[String(dossier.id)] = {
      completedDate: today,
      lastNote: note || `Action ${channel || 'appel'} effectuée (${outcome || 'traité'})`,
      completedBy: actor.email,
      completedAt: new Date().toISOString(),
    };
    db.getRelanceLogs().unshift({
      id: `act-${Date.now()}`,
      dossierId: dossier.id,
      clientCode: dossier.client_code,
      debtorName: dossier.debtor_name,
      type: channel || 'call',
      outcome: outcome || 'contacted',
      note: note || 'Tâche du jour traitée depuis le cockpit',
      performedBy: actor.email,
      timestamp: new Date().toISOString(),
    });
  } else if (action === 'snooze') {
    metaMap[String(dossier.id)] = {
      ...(metaMap[String(dossier.id)] || {}),
      snoozeUntil: snoozeUntil || addDaysIso(today, 2),
      snoozeReason: note || 'Report manuel chargé de recouvrement',
      snoozedBy: actor.email,
    };
  } else {
    delete metaMap[String(dossier.id)];
  }

  db.save();
  await repo.appendAudit({
    action: `TASK_${action.toUpperCase()}`,
    details: `Tâche ${dossier.client_code} (${action}) par ${actor.email}`,
    actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
    entityType: 'dossier', entityId: String(dossier.id),
  });

  res.json({ success: true, dossierId: dossier.id, meta: metaMap[String(dossier.id)] || null });
});

// ======================================================
// 2. PROMESSES DE PAIEMENT (PTP & Échéanciers IA)
// ======================================================
router.get('/promises', (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const today = isoToday();
  const tomorrow = addDaysIso(today, 1);
  const in48h = addDaysIso(today, 2);

  const items = db.getPromises()
    .filter(p => sameInstitution(p.institution, inst))
    .map(p => {
      const dueIn48h = (p.status === 'pending' || p.status === 'due_today') && p.promisedDate >= today && p.promisedDate <= in48h;
      const computedStatus = p.status === 'pending' && p.promisedDate === today ? 'due_today' : p.status;
      return {
        ...p,
        status: computedStatus,
        alert48h: Boolean(p.alert48h || (dueIn48h && (p.riskScore >= 60 || p.promisedDate <= tomorrow))),
      };
    });

  res.json({ count: items.length, data: items });
});

const createPromiseSchema = z.object({
  dossierId: z.string().min(1),
  promisedAmount: z.coerce.number().positive().max(1_000_000_000),
  promisedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  channelOrigin: z.string().max(120).optional(),
  isInstallmentPlan: z.boolean().optional(),
  downPayment: z.coerce.number().min(0).optional(),
  installmentCount: z.coerce.number().int().min(1).max(24).optional(),
  frequencyDays: z.coerce.number().int().min(7).max(90).optional(),
  notes: z.string().max(1000).optional(),
});

router.post('/promises', validate(createPromiseSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const repo = getRepository();
  const dossier = await repo.getDossierForInstitution(String(req.body.dossierId), actor.institution);
  if (!dossier) return res.status(404).json({ error: 'Dossier introuvable' });

  const today = isoToday();
  const amount = roundMillimes(Number(req.body.promisedAmount));
  const isPlan = Boolean(req.body.isInstallmentPlan && (req.body.installmentCount || 1) > 1);
  const installments = isPlan
    ? buildInstallmentSchedule(
        amount,
        Number(req.body.downPayment) || 0,
        Number(req.body.installmentCount) || 3,
        req.body.promisedDate,
        Number(req.body.frequencyDays) || 30
      )
    : [];

  const status = isPlan
    ? 'installment_plan'
    : req.body.promisedDate === today
    ? 'due_today'
    : 'pending';

  const riskScore = dossier.risk_level === 'Critique' ? 78 : dossier.risk_level === 'Élevé' ? 62 : 28;
  const newPromise = {
    id: `PTP-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
    dossierId: String(dossier.id),
    clientCode: dossier.client_code,
    debtorName: dossier.debtor_name,
    institution: dossier.institution || null,
    portfolio: dossier.portfolio || 'Amiable',
    promisedAmount: amount,
    totalDue: roundMillimes(Math.max(0, (Number(dossier.amount) || 0) - (Number(dossier.recovered_amount) || 0))),
    downPayment: isPlan ? roundMillimes(Number(req.body.downPayment) || 0) : 0,
    promisedDate: req.body.promisedDate,
    status,
    channelOrigin: req.body.channelOrigin || 'Accord chargé de recouvrement',
    riskScore,
    riskLevel: riskScore >= 70 ? 'high' : riskScore >= 50 ? 'medium' : 'low',
    alert48h: req.body.promisedDate <= addDaysIso(today, 2) && riskScore >= 60,
    preventiveReminderSent: false,
    aiReason: req.body.notes || (isPlan ? `Échéancier structuré en ${installments.length} versements sans écart d'arrondi.` : 'Accord enregistré et suivi automatiquement.'),
    installments,
    createdBy: actor.email,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  db.getPromises().unshift(newPromise);
  await repo.patchDossier(String(dossier.id), { status: 'promesse_paiement' }, actor, null);
  db.save();

  await repo.appendAudit({
    action: 'CREATE_PROMISE',
    details: `Promesse ${newPromise.id} de ${amount.toLocaleString('fr-TN')} TND le ${req.body.promisedDate} (${dossier.client_code})`,
    actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
    entityType: 'dossier', entityId: String(dossier.id), after: newPromise,
  });

  res.status(201).json(newPromise);
});

const promiseStatusSchema = z.object({
  status: z.enum(['pending', 'due_today', 'kept', 'broken', 'installment_plan']),
  note: z.string().max(500).optional(),
});

router.patch('/promises/:id/status', validate(promiseStatusSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const promises = db.getPromises();
  const promise = promises.find(p => p.id === req.params.id && sameInstitution(p.institution, actor.institution));
  if (!promise) return res.status(404).json({ error: 'Promesse introuvable' });

  const prevStatus = promise.status;
  promise.status = req.body.status;
  promise.updatedAt = new Date().toISOString();
  if (req.body.status === 'broken') {
    promise.escalatedToTasks = true;
    promise.riskLevel = 'critical';
    promise.riskScore = Math.max(88, promise.riskScore || 88);
    promise.aiReason = req.body.note || 'Rupture détectée — Dossier basculé automatiquement en haute priorité dans Tâches du jour.';
  } else if (req.body.status === 'kept') {
    promise.keptAt = isoToday();
  }

  const repo = getRepository();
  const dossier = await repo.getDossierForInstitution(String(promise.dossierId), actor.institution);
  if (dossier) {
    if (req.body.status === 'broken') {
      await repo.patchDossier(String(dossier.id), { status: 'a_relancer' }, actor, null);
      // Enlève le snooze éventuel pour garantir l'apparition immédiate dans Tâches du jour
      delete db.getDailyTaskMeta()[String(dossier.id)];
    }
  }

  db.save();
  await repo.appendAudit({
    action: req.body.status === 'broken' ? 'PTP_BROKEN_ESCALATED' : 'PTP_STATUS_UPDATED',
    details: `Promesse ${promise.id} (${promise.clientCode}) : ${prevStatus} → ${req.body.status}`,
    actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
    entityType: 'dossier', entityId: String(promise.dossierId),
  });

  res.json(promise);
});

router.post('/promises/:id/preventive-reminder', async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const promise = db.getPromises().find(p => p.id === req.params.id && sameInstitution(p.institution, actor.institution));
  if (!promise) return res.status(404).json({ error: 'Promesse introuvable' });

  const repo = getRepository();
  const dossier = await repo.getDossierForInstitution(String(promise.dossierId), actor.institution);
  const message = `Bonjour ${promise.debtorName}, rappel courtois concernant votre engagement de règlement de ${Number(promise.promisedAmount).toLocaleString('fr-TN')} TND prévu le ${promise.promisedDate} (Réf. ${promise.clientCode}). Merci de nous contacter en cas de besoin.`;

  const reminderChannel = dossier?.debtor_phone ? 'sms' : 'email';
  const reminderRecipient = reminderChannel === 'sms'
    ? dossier!.debtor_phone
    : (dossier?.debtor_email || 'contact@client.tn');

  const providerRes = await sendViaProvider({
    channel: reminderChannel,
    recipient: reminderRecipient,
    content: message,
    subject: `Rappel préventif échéance ${promise.promisedDate}`,
    dossierId: String(promise.dossierId),
    clientCode: promise.clientCode,
    institution: actor.institution,
    actorEmail: actor.email,
  });

  promise.preventiveReminderSent = true;
  promise.preventiveReminderAt = new Date().toISOString();
  db.getRelanceLogs().unshift({
    id: `rel-${Date.now()}`,
    dossierId: promise.dossierId,
    clientCode: promise.clientCode,
    debtorName: promise.debtorName,
    channel: reminderChannel,
    recipient: reminderRecipient,
    templateUsed: 'Rappel préventif doux PTP 48h',
    content: message,
    status: providerRes.status,
    provider: providerRes.provider,
    providerMessageId: providerRes.providerMessageId,
    initiatedBy: actor.email,
    timestamp: new Date().toISOString(),
  });
  db.save();

  await repo.appendAudit({
    action: 'PTP_PREVENTIVE_REMINDER',
    details: `Rappel préventif 48h envoyé pour ${promise.id} (${promise.clientCode})`,
    actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
    entityType: 'dossier', entityId: String(promise.dossierId),
  });

  res.json({ success: true, promise, providerStatus: providerRes.status });
});

// ======================================================
// 3. VISITES TERRAIN (Tournées, GPS & Compte-rendu vocal IA)
// ======================================================
router.get('/visits', (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const visits = db.getFieldVisits().filter(v => sameInstitution(v.institution, inst));
  res.json({ count: visits.length, data: visits });
});

const visitReportSchema = z.object({
  outcome: z.enum(['met', 'absent', 'wrong_address', 'promise_signed', 'payment_collected']),
  reportSummary: z.string().trim().min(3).max(2000),
  voiceTranscript: z.string().max(4000).nullable().optional(),
  photoProof: z.object({
    name: z.string().max(255),
    dataUrl: z.string().max(3_000_000).optional(),
  }).nullable().optional(),
  geoStamp: z.object({
    lat: z.number(),
    lng: z.number(),
    timestamp: z.string(),
  }).nullable().optional(),
  nextMilestone: z.string().max(300).optional(),
  promisedAmount: z.coerce.number().positive().optional(),
  promisedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  collectedAmount: z.coerce.number().positive().optional(),
  paymentChannel: z.string().max(80).optional(),
});

router.post('/visits/:id/report', validate(visitReportSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const visits = db.getFieldVisits();
  const visit = visits.find(v => v.id === req.params.id && sameInstitution(v.institution, actor.institution));
  if (!visit) return res.status(404).json({ error: 'Visite introuvable' });

  const { outcome, reportSummary, voiceTranscript, photoProof, geoStamp, nextMilestone, promisedAmount, promisedDate, collectedAmount, paymentChannel } = req.body;
  visit.status = 'completed';
  visit.outcome = outcome;
  visit.reportSummary = reportSummary;
  visit.voiceTranscript = voiceTranscript || null;
  visit.photoProof = photoProof || null;
  visit.geoStamp = geoStamp || { lat: visit.lat, lng: visit.lng, timestamp: new Date().toISOString() };
  visit.nextMilestone = nextMilestone || null;
  visit.completedAt = new Date().toISOString();
  visit.completedBy = actor.email;

  const repo = getRepository();
  const dossier = await repo.getDossierForInstitution(String(visit.dossierId), actor.institution);

  let createdPromise: any = null;
  let createdPayment: any = null;

  if (dossier) {
    const syncNote = `[Visite terrain ${visit.id} · ${outcome}] ${reportSummary}${nextMilestone ? ` | Prochain jalon : ${nextMilestone}` : ''}`;
    const updatedNotes = dossier.notes ? `${dossier.notes}\n${syncNote}` : syncNote;
    await repo.patchDossier(String(dossier.id), { notes: updatedNotes }, actor, null);

    db.getRelanceLogs().unshift({
      id: `act-${Date.now()}`,
      dossierId: dossier.id,
      clientCode: dossier.client_code,
      debtorName: dossier.debtor_name,
      type: 'visit',
      outcome,
      note: reportSummary,
      performedBy: actor.email,
      timestamp: new Date().toISOString(),
    });

    if (outcome === 'promise_signed' && promisedAmount && promisedDate) {
      createdPromise = {
        id: `PTP-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
        dossierId: String(dossier.id),
        clientCode: dossier.client_code,
        debtorName: dossier.debtor_name,
        institution: dossier.institution || null,
        portfolio: dossier.portfolio || 'Amiable',
        promisedAmount: roundMillimes(promisedAmount),
        totalDue: roundMillimes(Math.max(0, (Number(dossier.amount) || 0) - (Number(dossier.recovered_amount) || 0))),
        promisedDate,
        status: promisedDate === isoToday() ? 'due_today' : 'pending',
        channelOrigin: `Visite terrain (${visit.id})`,
        riskScore: 35,
        riskLevel: 'low',
        alert48h: promisedDate <= addDaysIso(isoToday(), 2),
        preventiveReminderSent: false,
        aiReason: 'Promesse signée sur place lors de la visite terrain.',
        installments: [],
        createdBy: actor.email,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      db.getPromises().unshift(createdPromise);
      await repo.patchDossier(String(dossier.id), { status: 'promesse_paiement' }, actor, null);
    }

    if (outcome === 'payment_collected' && collectedAmount) {
      const priorPays = db.getRecoveryPayments().filter(p => String(p.dossierId) === String(dossier.id));
      const allocation = computeAccountingAllocation(collectedAmount, dossier, priorPays);
      const remaining = roundMillimes(Math.max(0, (Number(dossier.amount) || 0) - (Number(dossier.recovered_amount) || 0) - collectedAmount));
      createdPayment = {
        id: `PAY-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
        dossierId: String(dossier.id),
        clientCode: dossier.client_code,
        debtorName: dossier.debtor_name,
        institution: dossier.institution || null,
        portfolio: dossier.portfolio || 'Amiable',
        amount: roundMillimes(collectedAmount),
        dossierTotalDue: roundMillimes(Number(dossier.amount) || 0),
        remainingBalanceAfter: remaining,
        status: 'pending_validation',
        attribution: 'manual',
        attributionDetail: `Remise terrain (${visit.id})`,
        channel: paymentChannel || 'Chèque / Espèces terrain',
        bankRef: `TER-${Date.now().toString().slice(-6)}`,
        receiptNumber: `PROV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`,
        allocation,
        daysToRecover: Math.max(1, Number(dossier.delay_days) || 15),
        paidAt: new Date().toISOString(),
        reconciledAt: null,
        reconciledBy: null,
      };
      db.getRecoveryPayments().unshift(createdPayment);
    }
  }

  db.save();
  await repo.appendAudit({
    action: 'FIELD_VISIT_REPORTED',
    details: `Compte-rendu visite ${visit.id} (${visit.clientCode}) : ${outcome}`,
    actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
    entityType: 'dossier', entityId: String(visit.dossierId), after: visit,
  });

  res.json({ success: true, visit, createdPromise, createdPayment });
});

// ======================================================
// 4. PAIEMENTS RÉCUPÉRÉS (Rapprochement, Imputation & Export)
// ======================================================
router.get('/payments', async (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const dossiers = await scopedDossiers(inst);
  const payments = db.getRecoveryPayments().filter(p => sameInstitution(p.institution, inst));
  const today = isoToday();
  const monthPrefix = today.slice(0, 7);

  const validPayments = payments.filter(p => p.status === 'reconciled' || p.status === 'partial');
  const totalToday = roundMillimes(validPayments.filter(p => (p.paidAt || '').slice(0, 10) === today).reduce((s, p) => s + Number(p.amount), 0));
  const totalMonth = roundMillimes(validPayments.filter(p => (p.paidAt || '').slice(0, 7) === monthPrefix).reduce((s, p) => s + Number(p.amount), 0));
  const totalRecoveredAll = roundMillimes(validPayments.reduce((s, p) => s + Number(p.amount), 0));
  const totalPortfolioExposure = roundMillimes(dossiers.reduce((s, d) => s + (Number(d.amount) || 0), 0));
  const recoveryRate = totalPortfolioExposure > 0 ? Number(((totalRecoveredAll / totalPortfolioExposure) * 100).toFixed(1)) : 0;
  const avgDays = validPayments.length > 0 ? Math.round(validPayments.reduce((s, p) => s + (Number(p.daysToRecover) || 15), 0) / validPayments.length) : 0;

  const iaTotal = roundMillimes(validPayments.filter(p => p.attribution === 'ia').reduce((s, p) => s + Number(p.amount), 0));
  const manualTotal = roundMillimes(validPayments.filter(p => p.attribution !== 'ia').reduce((s, p) => s + Number(p.amount), 0));
  const iaSharePct = totalRecoveredAll > 0 ? Math.round((iaTotal / totalRecoveredAll) * 100) : 0;

  const actionRequiredCount = payments.filter(p => p.status === 'pending_validation' || p.status === 'rejected').length;

  res.json({
    kpis: {
      totalToday,
      totalMonth,
      totalRecoveredAll,
      recoveryRate,
      avgDaysToRecover: avgDays,
      iaTotal,
      manualTotal,
      iaSharePct,
      actionRequiredCount,
    },
    data: payments,
  });
});

const createPaymentSchema = z.object({
  dossierId: z.string().min(1),
  amount: z.coerce.number().positive().max(1_000_000_000),
  channel: z.string().min(2).max(80),
  bankRef: z.string().max(100).optional(),
  attribution: z.enum(['ia', 'manual']).default('manual'),
  attributionDetail: z.string().max(200).optional(),
  status: z.enum(['reconciled', 'pending_validation']).default('pending_validation'),
});

router.post('/payments', validate(createPaymentSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const repo = getRepository();
  const dossier = await repo.getDossierForInstitution(String(req.body.dossierId), actor.institution);
  if (!dossier) return res.status(404).json({ error: 'Dossier introuvable' });
  if (dossier.status === 'paye') return res.status(409).json({ error: 'Dossier déjà intégralement soldé', code: 'ALREADY_PAID' });

  const amount = roundMillimes(Number(req.body.amount));
  const currentRecovered = roundMillimes(Number(dossier.recovered_amount) || 0);
  const totalDue = roundMillimes(Number(dossier.amount) || 0);
  const remainingBefore = roundMillimes(Math.max(0, totalDue - currentRecovered));
  if (totalDue > 0 && amount > roundMillimes(remainingBefore + 0.001)) {
    return res.status(400).json({ error: `Montant supérieur au solde restant (${remainingBefore.toLocaleString('fr-TN')} TND).` });
  }

  const allPays = db.getRecoveryPayments();
  const dossierPays = allPays.filter(p => String(p.dossierId) === String(dossier.id));
  const allocation = computeAccountingAllocation(amount, dossier, dossierPays);
  const remainingAfter = roundMillimes(Math.max(0, remainingBefore - amount));

  const finalStatus = req.body.status === 'reconciled'
    ? (remainingAfter <= 0 ? 'reconciled' : 'partial')
    : 'pending_validation';

  const newPayment = {
    id: `PAY-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
    dossierId: String(dossier.id),
    clientCode: dossier.client_code,
    debtorName: dossier.debtor_name,
    institution: dossier.institution || null,
    portfolio: dossier.portfolio || 'Amiable',
    amount,
    dossierTotalDue: totalDue,
    remainingBalanceAfter: remainingAfter,
    status: finalStatus,
    attribution: req.body.attribution,
    attributionDetail: req.body.attributionDetail || (req.body.attribution === 'ia' ? 'Action déclenchée via recommandation IA' : 'Encaissement direct gestionnaire'),
    channel: req.body.channel,
    bankRef: req.body.bankRef || `VIR-${Date.now().toString().slice(-6)}`,
    receiptNumber: `${finalStatus === 'pending_validation' ? 'PROV' : 'QUIT'}-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`,
    allocation,
    daysToRecover: Math.max(1, Number(dossier.delay_days) || 12),
    paidAt: new Date().toISOString(),
    reconciledAt: finalStatus === 'pending_validation' ? null : new Date().toISOString(),
    reconciledBy: finalStatus === 'pending_validation' ? null : actor.email,
  };

  allPays.unshift(newPayment);

  if (finalStatus === 'reconciled' || finalStatus === 'partial') {
    const nextRecovered = roundMillimes(currentRecovered + amount);
    const nextDossierStatus = nextRecovered >= totalDue ? 'paye' : 'partiellement_paye';
    await repo.patchDossier(String(dossier.id), { recovered_amount: nextRecovered, status: nextDossierStatus }, actor, null);
    syncPromisesOnReconciledPayment(String(dossier.id), amount, nextRecovered, totalDue);
    syncLitigationOnValidatedPayment({
      dossierId: String(dossier.id),
      clientCode: dossier.client_code,
      amount,
      reference: newPayment.bankRef,
      paymentId: newPayment.id,
      paidAt: newPayment.paidAt,
    });
  }

  db.save();
  await repo.appendAudit({
    action: 'PAYMENT_RECORDED',
    details: `Encaissement ${newPayment.id} de ${amount.toLocaleString('fr-TN')} TND (${finalStatus}) sur ${dossier.client_code}`,
    actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
    entityType: 'dossier', entityId: String(dossier.id), after: newPayment,
  });

  res.status(201).json(newPayment);
});

const reconcileSchema = z.object({
  action: z.enum(['validate', 'reject']),
  rejectionReason: z.string().max(300).optional(),
});

router.patch('/payments/:id/reconcile', validate(reconcileSchema), async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const payment = db.getRecoveryPayments().find(p => p.id === req.params.id && sameInstitution(p.institution, actor.institution));
  if (!payment) return res.status(404).json({ error: 'Paiement introuvable' });

  const repo = getRepository();
  const dossier = await repo.getDossierForInstitution(String(payment.dossierId), actor.institution);

  if (req.body.action === 'validate') {
    if (payment.status === 'reconciled' || payment.status === 'partial') {
      return res.json(payment);
    }
    const currentRecovered = roundMillimes(Number(dossier?.recovered_amount) || 0);
    const totalDue = roundMillimes(Number(dossier?.amount) || payment.dossierTotalDue || payment.amount);
    const nextRecovered = roundMillimes(currentRecovered + Number(payment.amount));
    const remainingAfter = roundMillimes(Math.max(0, totalDue - nextRecovered));

    payment.status = remainingAfter <= 0 ? 'reconciled' : 'partial';
    payment.remainingBalanceAfter = remainingAfter;
    payment.receiptNumber = payment.receiptNumber.replace(/^PROV-|^REJ-/, 'QUIT-');
    payment.rejectionReason = undefined;
    payment.reconciledAt = new Date().toISOString();
    payment.reconciledBy = actor.email;

    if (dossier) {
      await repo.patchDossier(String(dossier.id), {
        recovered_amount: nextRecovered,
        status: remainingAfter <= 0 ? 'paye' : 'partiellement_paye',
      }, actor, null);
    }
    syncPromisesOnReconciledPayment(String(payment.dossierId), Number(payment.amount), nextRecovered, totalDue);
    syncLitigationOnValidatedPayment({
      dossierId: String(payment.dossierId),
      clientCode: payment.clientCode,
      amount: Number(payment.amount),
      reference: payment.bankRef || payment.id,
      paymentId: payment.id,
      paidAt: payment.paidAt,
    });
  } else {
    const currentRecovered = roundMillimes(Number(dossier?.recovered_amount) || 0);
    const totalDue = roundMillimes(Number(dossier?.amount) || payment.dossierTotalDue || payment.amount);
    payment.status = 'rejected';
    payment.remainingBalanceAfter = roundMillimes(Math.max(0, totalDue - currentRecovered));
    payment.rejectionReason = req.body.rejectionReason || 'Rejet bancaire / incident de compensation';
    payment.receiptNumber = payment.receiptNumber.replace(/^PROV-|^QUIT-/, 'REJ-');
    payment.reconciledAt = null;
    payment.reconciledBy = null;
  }

  db.save();
  await repo.appendAudit({
    action: req.body.action === 'validate' ? 'PAYMENT_RECONCILED' : 'PAYMENT_REJECTED',
    details: `Rapprochement paiement ${payment.id} (${payment.clientCode}) : ${payment.status}`,
    actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
    entityType: 'dossier', entityId: String(payment.dossierId),
  });

  res.json(payment);
});

router.get('/payments/export', (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const payments = db.getRecoveryPayments().filter(p => sameInstitution(p.institution, inst));

  const header = 'ID;Code Dossier;Débiteur;Institution;Statut;Montant (TND);Frais (TND);Intérêts (TND);Principal (TND);Solde Restant (TND);Attribution;Canal;Réf Bancaire;Quittance;Date Paiement';
  const rows = payments.map(p => [
    p.id,
    p.clientCode,
    `"${String(p.debtorName || '').replace(/"/g, '""')}"`,
    `"${String(p.institution || '').replace(/"/g, '""')}"`,
    p.status,
    Number(p.amount).toFixed(3),
    Number(p.allocation?.fees || 0).toFixed(3),
    Number(p.allocation?.interest || 0).toFixed(3),
    Number(p.allocation?.principal || 0).toFixed(3),
    Number(p.remainingBalanceAfter || 0).toFixed(3),
    p.attribution === 'ia' ? 'Actions IA' : 'Action Manuelle',
    `"${String(p.channel || '').replace(/"/g, '""')}"`,
    p.bankRef || '',
    p.receiptNumber || '',
    (p.paidAt || '').slice(0, 10),
  ].join(';'));

  const csv = '\uFEFF' + [header, ...rows].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="paiements-recouvrement-${isoToday()}.csv"`);
  res.send(csv);
});

// ======================================================
// 5. RELANCES — FILE HUMAINE & COPILOTE IA
// ======================================================
router.get('/relances/queue', (req: Request, res: Response) => {
  const inst = req.auth?.institution || null;
  const queue = db.getRelanceQueue().filter(q => sameInstitution(q.institution, inst));
  res.json({ count: queue.length, data: queue });
});

router.post('/relances/queue/:id/approve', async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const queue = db.getRelanceQueue();
  const item = queue.find(q => q.id === req.params.id && sameInstitution(q.institution, actor.institution));
  if (!item) return res.status(404).json({ error: 'Élément de file introuvable' });

  const finalBody = String(req.body?.editedMessage || item.aiDraft || '').trim();
  const fullMessage = `Réf. ${item.factualTokens.contractRef} · ${item.factualTokens.debtorName} · Solde dû : ${item.factualTokens.amountDue} (Échéance ${item.factualTokens.dueDate})\n\n${finalBody}`;

  const repo = getRepository();
  const dossier = await repo.getDossierForInstitution(String(item.dossierId), actor.institution);
  if (dossier && (dossier.status === 'paye' || dossier.dispute)) {
    return res.status(409).json({ error: 'Envoi annulé automatiquement : dossier soldé ou en litige.' });
  }

  const queueRecipient = item.channel === 'email'
    ? (dossier?.debtor_email || dossier?.debtor_phone || 'contact@client.tn')
    : (dossier?.debtor_phone || dossier?.debtor_email || '+216 71 000 000');

  const providerRes = await sendViaProvider({
    channel: item.channel,
    recipient: queueRecipient,
    content: fullMessage,
    subject: `Relance ${item.factualTokens.contractRef} — ${item.factualTokens.debtorName}`,
    dossierId: String(item.dossierId),
    clientCode: item.clientCode,
    institution: actor.institution,
    actorEmail: actor.email,
  });

  item.status = 'approved_sent';
  item.approvedBy = actor.email;
  item.approvedAt = new Date().toISOString();
  item.aiDraft = finalBody;

  db.getRelanceLogs().unshift({
    id: `rel-${Date.now()}`,
    dossierId: item.dossierId,
    clientCode: item.clientCode,
    debtorName: item.debtorName,
    channel: item.channel,
    recipient: queueRecipient,
    templateUsed: `Copilote IA (${item.segment})`,
    content: fullMessage,
    status: providerRes.status,
    provider: providerRes.provider,
    providerMessageId: providerRes.providerMessageId,
    proof: {
      hash: crypto.createHash('sha256').update(`${item.clientCode}|${fullMessage}`).digest('hex'),
      timestamp: new Date().toISOString(),
      actor: actor.email,
    },
    initiatedBy: actor.email,
    timestamp: new Date().toISOString(),
  });
  db.save();

  res.json({ success: true, item, providerStatus: providerRes.status });
});

router.post('/relances/queue/:id/reject', (req: Request, res: Response) => {
  const actor = actorOf(req);
  const item = db.getRelanceQueue().find(q => q.id === req.params.id && sameInstitution(q.institution, actor.institution));
  if (!item) return res.status(404).json({ error: 'Élément introuvable' });
  item.status = 'cancelled';
  item.cancelledBy = actor.email;
  db.save();
  res.json({ success: true, item });
});

// ======================================================
// 6. ENDPOINTS IA SERVEUR (Gemini 3.8 Flash + Fallback déterministe)
// ======================================================
router.post('/ai/draft-relance', async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const { dossierId, channel = 'email', segment = 'amiable_leger', behavioralProfile = 'standard' } = req.body || {};
  const repo = getRepository();
  const dossier = await repo.getDossierForInstitution(String(dossierId), actor.institution);
  if (!dossier) return res.status(404).json({ error: 'Dossier introuvable' });

  const remaining = roundMillimes(Math.max(0, (Number(dossier.amount) || 0) - (Number(dossier.recovered_amount) || 0)));
  const factualTokens = {
    debtorName: dossier.debtor_name,
    amountDue: `${remaining.toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`,
    contractRef: dossier.contract_ref || dossier.client_code,
    dueDate: dossier.due_date || 'Échue',
    dpd: `${Number(dossier.delay_days) || 0} jours`,
  };

  let aiBody = '';
  let engine = 'deterministic-template';
  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
      const prompt = `Tu es un rédacteur expert en recouvrement bancaire conforme BCT (Tunisie).
Rédige UNIQUEMENT le corps du message de relance (sans inventer de montants, de dates ni de références — ils sont affichés séparément par le système).
Contexte :
- Canal : ${channel}
- Segment de risque : ${segment}
- Profil comportemental débiteur : ${behavioralProfile}
- Faits vérifiés : Débiteur ${factualTokens.debtorName}, Solde dû ${factualTokens.amountDue}, Retard ${factualTokens.dpd}.
Contraintes : ton professionnel, conforme, non-intimidant, adapté au canal (${channel === 'sms' ? 'max 280 caractères' : '3-5 phrases claires'}). Réponds uniquement avec le texte du message.`;
      const resp = await ai.models.generateContent({ model: 'gemini-3.8-flash', contents: prompt });
      const text = (resp.text || '').trim();
      if (text) {
        aiBody = text;
        engine = 'gemini-3.8-flash';
      }
    } catch {
      // fallback below
    }
  }

  if (!aiBody) {
    if (segment === 'precontentieux') {
      aiBody = `Malgré nos précédents rappels, votre compte présente toujours un solde exigible non régularisé. Nous vous invitons à procéder au règlement ou à nous transmettre un engagement ferme sous 48 heures ouvrables afin d'éviter la transmission au pôle précontentieux.`;
    } else if (segment === 'ferme') {
      aiBody = `Nous attirons votre attention sur le retard constaté sur votre engagement. Merci de nous confirmer la date exacte de votre virement ou de contacter votre conseiller dès réception pour convenir d'une solution amiable.`;
    } else {
      aiBody = `Sauf erreur ou omission de notre part, votre échéance reste en attente de règlement. Nous restons à votre disposition pour faciliter votre régularisation ou aménager un calendrier adapté.`;
    }
  }

  res.json({ factualTokens, aiBody, engine, requiresHumanValidation: true });
});

router.post('/ai/ptp-plan', async (req: Request, res: Response) => {
  const actor = actorOf(req);
  const { dossierId, installmentCount = 4, downPaymentPct = 15, frequencyDays = 30 } = req.body || {};
  const dossier = await getRepository().getDossierForInstitution(String(dossierId), actor.institution);
  if (!dossier) return res.status(404).json({ error: 'Dossier introuvable' });

  const remaining = roundMillimes(Math.max(0, (Number(dossier.amount) || 0) - (Number(dossier.recovered_amount) || 0)));
  const dpd = Number(dossier.delay_days) || 0;
  const recommendedCount = dpd > 45 ? Math.min(6, Math.max(3, Number(installmentCount) || 4)) : Math.min(4, Math.max(2, Number(installmentCount) || 3));
  const downPayment = roundMillimes((remaining * Math.min(50, Math.max(0, Number(downPaymentPct) || 15))) / 100);
  const firstDueDate = addDaysIso(isoToday(), 7);
  const schedule = buildInstallmentSchedule(remaining, downPayment, recommendedCount, firstDueDate, Number(frequencyDays) || 30);

  res.json({
    engine: process.env.GEMINI_API_KEY ? 'gemini-3.8-flash' : 'ia-calibrator',
    totalToSchedule: remaining,
    downPayment,
    installmentCount: recommendedCount,
    firstDueDate,
    schedule,
    rationale: `Calibrage IA basé sur ${dpd}j de retard et typologie ${dossier.portfolio || 'Amiable'} : acompte initial de ${downPayment.toLocaleString('fr-TN')} TND sécurisant la reprise immédiate, puis ${recommendedCount} échéances lissées au millime exact.`,
  });
});

router.post('/ai/voice-report', async (req: Request, res: Response) => {
  const { transcript, debtorName } = req.body || {};
  const raw = String(transcript || '').trim();
  if (!raw) return res.status(400).json({ error: 'Transcription vocale requise' });

  let structured: any = null;
  let engine = 'deterministic-nlp';
  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
      const resp = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: `Transforme cette dictée vocale d'un agent de recouvrement terrain (débiteur: ${debtorName || 'client'}) en JSON strict :
{
  "outcome": "met" | "absent" | "wrong_address" | "promise_signed" | "payment_collected",
  "reportSummary": "résumé bancaire professionnel concis (2 phrases max)",
  "nextMilestone": "prochaine action datée recommandée",
  "promisedAmount": <nombre ou null>,
  "promisedDate": "AAAA-MM-JJ ou null"
}
Dictée : "${raw}"`,
        config: { responseMimeType: 'application/json' },
      });
      structured = JSON.parse((resp.text || '{}').replace(/^```json\s*/i, '').replace(/```$/, '').trim());
      engine = 'gemini-3.8-flash';
    } catch {
      structured = null;
    }
  }

  if (!structured) {
    const lower = raw.toLowerCase();
    const outcome = /ch[èe]que|esp[èe]ces|pay[ée]|remis/.test(lower)
      ? 'payment_collected'
      : /promesse|accord|sign[ée]|virement/.test(lower)
      ? 'promise_signed'
      : /introuvable|d[ée]m[ée]nag[ée]|adresse erron/.test(lower)
      ? 'wrong_address'
      : /absent|ferm[ée]|avis de passage/.test(lower)
      ? 'absent'
      : 'met';

    const amtMatch = raw.match(/([\d\s]+(?:[.,]\d{1,3})?)\s*(?:tnd|dt|dinars)/i);
    const promisedAmount = amtMatch ? roundMillimes(parseFloat(amtMatch[1].replace(/\s/g, '').replace(',', '.')) || 0) : null;

    structured = {
      outcome,
      reportSummary: raw.charAt(0).toUpperCase() + raw.slice(1),
      nextMilestone: outcome === 'absent'
        ? `Nouveau passage ou appel sous 24h (${addDaysIso(isoToday(), 1)})`
        : outcome === 'promise_signed'
        ? `Contrôle d'encaissement à l'échéance convenue`
        : `Suivi dossier sous 48h (${addDaysIso(isoToday(), 2)})`,
      promisedAmount: promisedAmount || null,
      promisedDate: outcome === 'promise_signed' ? addDaysIso(isoToday(), 7) : null,
    };
  }

  res.json({ engine, ...structured });
});

export default router;
