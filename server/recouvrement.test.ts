import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.RECOVAI_NO_LISTEN = '1';
process.env.RECOVAI_SKIP_VITE = '1';
process.env.RECOVAI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'recovai-recov-'));
delete process.env.DATABASE_URL;

import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetLockouts } from './lib/lockout';
import { buildInstallmentSchedule, computeAccountingAllocation } from './routes/recouvrement';

let app: any;

async function login(email: string, password: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status, `login ${email} -> ${res.status} ${JSON.stringify(res.body)}`).toBe(200);
  return res.body.token as string;
}

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('RecovAI — 5 modules Recouvrement & garde-fous métier', () => {
  let tokAll: string;
  let tokAmen: string;

  beforeAll(async () => {
    resetLockouts();
    const mod = await import('../server');
    app = await (mod as any).createApp();
    const tenantPass = (process.env.DEMO_TENANT_PASSWORD && process.env.DEMO_TENANT_PASSWORD !== '0000')
      ? process.env.DEMO_TENANT_PASSWORD
      : 'RecovAI#Tenant!2026';
    const agentPass = (process.env.DEMO_AGENT_PASSWORD && process.env.DEMO_AGENT_PASSWORD !== '0000')
      ? process.env.DEMO_AGENT_PASSWORD
      : 'RecovAI#Agent!2026';

    tokAll = await login('agent@recovai.tn', agentPass);
    tokAmen = await login('agent.amen@recovai.tn', tenantPass);
  });

  it('calcule un échéancier PTP au millime exact sans erreur d’arrondi', () => {
    const schedule = buildInstallmentSchedule(1000.005, 100.002, 3, '2026-12-01', 30);
    expect(schedule.length).toBe(4); // acompte + 3 échéances
    const total = schedule.reduce((sum, item) => Math.round((sum + item.amount) * 1000) / 1000, 0);
    expect(total).toBe(1000.005);
  });

  it('applique la cascade comptable Frais -> Intérêts -> Principal', () => {
    const allocation = computeAccountingAllocation(
      3000,
      { amount: 10000, interest_amount: 600 },
      []
    );
    expect(allocation.fees).toBe(150); // min(450, 1.5% de 10000)
    expect(allocation.interest).toBe(600);
    expect(allocation.principal).toBe(2250);
    expect(allocation.fees + allocation.interest + allocation.principal).toBe(3000);
  });

  it('retourne /api/recouvrement/summary avec le compteur exact de paiements à valider/rejetés', async () => {
    const res = await request(app).get('/api/recouvrement/summary').set(auth(tokAll));
    expect(res.status).toBe(200);
    // Seeds initiaux : PAY-2026-003 (pending_validation), PAY-2026-004 (rejected), PAY-2026-005 (pending_validation) = 3
    expect(res.body.pendingPaymentsAlertCount).toBe(3);
    expect(res.body.brokenPromisesCount).toBeGreaterThanOrEqual(1);
  });

  it('priorise les tâches du jour, escalade les ruptures PTP et verrouille les paiements en rapprochement', async () => {
    const res = await request(app).get('/api/recouvrement/tasks').set(auth(tokAll));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);

    // Dossier 1 (Amen Bank) a PAY-2026-003 en pending_validation -> doit être verrouillé
    const taskD1 = res.body.data.find((t: any) => t.dossierId === '1');
    expect(taskD1).toBeTruthy();
    expect(taskD1.locked).toBe(true);
    expect(taskD1.lockReason).toContain('rapprochement');

    // Dossier 5 (Enda Tamweel) a PTP-2026-003 broken -> déverrouillé et escaladé en tête de file
    const taskD5 = res.body.data.find((t: any) => t.dossierId === '5');
    expect(taskD5).toBeTruthy();
    expect(taskD5.locked).toBe(false);
    expect(taskD5.brokenPromiseEscalation).toBe(true);
    expect(res.body.data[0].brokenPromiseEscalation).toBe(true);
  });

  it('bloque les relances hors plage horaire légale, sur paiement en attente, et après 3 relances en 7 jours', async () => {
    // 1) Plage horaire illégale (22h)
    const outsideHours = await request(app)
      .post('/api/relances/send')
      .set(auth(tokAmen))
      .send({
        dossierId: '4',
        channel: 'sms',
        customMessage: 'Test plage horaire',
        enforceLegalHours: true,
        simulatedHour: 22,
      });
    expect(outsideHours.status).toBe(409);
    expect(outsideHours.body.code).toBe('RELANCE_OUTSIDE_LEGAL_HOURS');

    // 2) Dossier avec paiement pending_validation (dossier 1)
    const pendingPay = await request(app)
      .post('/api/relances/send')
      .set(auth(tokAmen))
      .send({
        dossierId: '1',
        channel: 'sms',
        customMessage: 'Test paiement en cours',
        enforceLegalHours: true,
        simulatedHour: 10,
      });
    expect(pendingPay.status).toBe(409);
    expect(pendingPay.body.code).toBe('RELANCE_BLOCKED_PAYMENT_PENDING');

    // 3) Création d’un dossier neuf pour tester le plafond anti-harcèlement 3 / 7 jours
    const created = await request(app)
      .post('/api/dossiers')
      .set(auth(tokAmen))
      .send({
        debtor_name: 'Client Plafond Anti-Harcelement',
        debtor_phone: '+216 71 222 333',
        debtor_email: 'harcelement@recovai.tn',
        amount: 5000,
        status: 'a_relancer',
      });
    expect(created.status).toBe(201);
    const id = String(created.body.id);

    for (let i = 0; i < 3; i++) {
      const ok = await request(app)
        .post('/api/relances/send')
        .set(auth(tokAmen))
        .send({
          dossierId: id,
          channel: 'sms',
          customMessage: `Relance conforme ${i + 1}`,
          enforceLegalHours: true,
          simulatedHour: 11,
        });
      expect(ok.status).toBe(201);
    }

    const capped = await request(app)
      .post('/api/relances/send')
      .set(auth(tokAmen))
      .send({
        dossierId: id,
        channel: 'sms',
        customMessage: '4ème relance interdite',
        enforceLegalHours: true,
        simulatedHour: 11,
      });
    expect(capped.status).toBe(409);
    expect(capped.body.code).toBe('RELANCE_FREQUENCY_CAP');
  });

  it('bascule une promesse en Rupture (broken) et ré-escalade immédiatement le dossier dans Tâches du jour', async () => {
    const created = await request(app)
      .post('/api/dossiers')
      .set(auth(tokAmen))
      .send({ debtor_name: 'Client Rupture PTP', amount: 12000, status: 'a_relancer', delay_days: 20 });
    const dossierId = String(created.body.id);

    const ptp = await request(app)
      .post('/api/recouvrement/promises')
      .set(auth(tokAmen))
      .send({
        dossierId,
        promisedAmount: 4000,
        promisedDate: '2026-12-15',
      });
    expect(ptp.status).toBe(201);

    // Snooze la tâche d’abord
    await request(app)
      .post(`/api/recouvrement/tasks/${dossierId}/action`)
      .set(auth(tokAmen))
      .send({ action: 'snooze', snoozeUntil: '2099-01-01', note: 'Report test' });

    // Passage en rupture
    const broken = await request(app)
      .patch(`/api/recouvrement/promises/${ptp.body.id}/status`)
      .set(auth(tokAmen))
      .send({ status: 'broken', note: 'Virement non reçu à J+1' });
    expect(broken.status).toBe(200);
    expect(broken.body.status).toBe('broken');
    expect(broken.body.escalatedToTasks).toBe(true);

    // Vérifie que la tâche est immédiatement non-snoozée et escaladée
    const tasks = await request(app).get('/api/recouvrement/tasks').set(auth(tokAmen));
    const task = tasks.body.data.find((t: any) => t.dossierId === dossierId);
    expect(task).toBeTruthy();
    expect(task.brokenPromiseEscalation).toBe(true);
    expect(task.snoozedUntil).toBeNull();
  });

  it('synchronise un compte-rendu de visite terrain (paiement remis) vers Paiements récupérés et solde un dossier après rapprochement', async () => {
    // Paiement intégral sur dossier neuf puis validation
    const created = await request(app)
      .post('/api/dossiers')
      .set(auth(tokAll))
      .send({ debtor_name: 'Client Solde Complet', amount: 2500, status: 'a_relancer' });
    const dossierId = String(created.body.id);

    const pay = await request(app)
      .post('/api/recouvrement/payments')
      .set(auth(tokAll))
      .send({
        dossierId,
        amount: 2500,
        channel: 'Virement BCT',
        status: 'pending_validation',
        attribution: 'ia',
      });
    expect(pay.status).toBe(201);
    expect(pay.body.status).toBe('pending_validation');

    const rec = await request(app)
      .patch(`/api/recouvrement/payments/${pay.body.id}/reconcile`)
      .set(auth(tokAll))
      .send({ action: 'validate' });
    expect(rec.status).toBe(200);
    expect(rec.body.status).toBe('reconciled');
    expect(rec.body.remainingBalanceAfter).toBe(0);

    const dossierCheck = await request(app).get(`/api/dossiers/${dossierId}`).set(auth(tokAll));
    expect(dossierCheck.status).toBe(200);
    expect(dossierCheck.body.status).toBe('paye');
    expect(dossierCheck.body.recovered_amount).toBe(2500);

    // Export CSV UTF-8 BOM
    const csv = await request(app).get('/api/recouvrement/payments/export').set(auth(tokAll));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('Client Solde Complet');

    // Compte-rendu visite terrain sur VIS-2026-001 avec paiement remis
    const visit = await request(app)
      .post('/api/recouvrement/visits/VIS-2026-001/report')
      .set(auth(tokAll))
      .send({
        outcome: 'payment_collected',
        reportSummary: 'Chèque certifié remis par le gérant sur place.',
        collectedAmount: 10000,
        paymentChannel: 'Chèque certifié terrain',
      });
    expect(visit.status).toBe(200);
    expect(visit.body.createdPayment).toBeTruthy();
    expect(visit.body.createdPayment.status).toBe('pending_validation');
  });

  it('trie les tâches reportées/traitées après les tâches actives, met à jour les échéanciers à chaque paiement et restaure le solde sur rejet', async () => {
    const created = await request(app)
      .post('/api/dossiers')
      .set(auth(tokAmen))
      .send({ debtor_name: 'Client Échéancier & Rejet', amount: 3000, status: 'a_relancer', delay_days: 35 });
    expect(created.status).toBe(201);
    const dossierId = String(created.body.id);

    // Création d'un échéancier en 3 fois
    const plan = await request(app)
      .post('/api/recouvrement/promises')
      .set(auth(tokAmen))
      .send({
        dossierId,
        promisedAmount: 3000,
        promisedDate: '2026-12-20',
        isInstallmentPlan: true,
        downPayment: 0,
        installmentCount: 3,
      });
    expect(plan.status).toBe(201);
    expect(plan.body.installments.length).toBe(3);

    // 1er paiement réconcilié de 1000 -> la 1ère échéance passe à paid
    const p1 = await request(app)
      .post('/api/recouvrement/payments')
      .set(auth(tokAmen))
      .send({ dossierId, amount: 1000, channel: 'Virement', status: 'reconciled', attribution: 'manual' });
    expect(p1.status).toBe(201);
    expect(p1.body.status).toBe('partial');

    const promisesRes1 = await request(app).get('/api/recouvrement/promises').set(auth(tokAmen));
    const plan1 = promisesRes1.body.data.find((pr: any) => pr.id === plan.body.id);
    expect(plan1.installments[0].status).toBe('paid');
    expect(plan1.installments[1].status).toBe('upcoming');
    expect(plan1.status).toBe('installment_plan');

    // Paiement en attente de 2000 puis rejet -> remainingBalanceAfter doit redevenir 2000 (3000 - 1000)
    const pRej = await request(app)
      .post('/api/recouvrement/payments')
      .set(auth(tokAmen))
      .send({ dossierId, amount: 2000, channel: 'Chèque', status: 'pending_validation', attribution: 'manual' });
    expect(pRej.status).toBe(201);
    expect(pRej.body.remainingBalanceAfter).toBe(0);

    const rejected = await request(app)
      .patch(`/api/recouvrement/payments/${pRej.body.id}/reconcile`)
      .set(auth(tokAmen))
      .send({ action: 'reject', rejectionReason: 'Provision insuffisante' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.status).toBe('rejected');
    expect(rejected.body.remainingBalanceAfter).toBe(2000);

    // Règlement des 2000 restants -> toutes les échéances sont soldées et la promesse passe à kept
    const p2 = await request(app)
      .post('/api/recouvrement/payments')
      .set(auth(tokAmen))
      .send({ dossierId, amount: 2000, channel: 'Virement', status: 'reconciled', attribution: 'ia' });
    expect(p2.status).toBe(201);
    expect(p2.body.status).toBe('reconciled');

    const promisesRes2 = await request(app).get('/api/recouvrement/promises').set(auth(tokAmen));
    const plan2 = promisesRes2.body.data.find((pr: any) => pr.id === plan.body.id);
    expect(plan2.installments.every((inst: any) => inst.status === 'paid')).toBe(true);
    expect(plan2.status).toBe('kept');

    // Vérifie que la tâche traitée aujourd'hui est classée après les tâches actives non traitées
    const activeClient = await request(app)
      .post('/api/dossiers')
      .set(auth(tokAmen))
      .send({ debtor_name: 'Client Actif Non Traité', amount: 1500, status: 'a_relancer', delay_days: 15 });
    const activeId = String(activeClient.body.id);

    const treatedClient = await request(app)
      .post('/api/dossiers')
      .set(auth(tokAmen))
      .send({ debtor_name: 'Client Déjà Traité', amount: 90000, status: 'a_relancer', delay_days: 60 });
    const treatedId = String(treatedClient.body.id);

    await request(app)
      .post(`/api/recouvrement/tasks/${treatedId}/action`)
      .set(auth(tokAmen))
      .send({ action: 'complete', channel: 'appel', note: 'Contact établi' });

    const tasksRes = await request(app).get('/api/recouvrement/tasks').set(auth(tokAmen));
    const idxActive = tasksRes.body.data.findIndex((t: any) => t.dossierId === activeId);
    const idxTreated = tasksRes.body.data.findIndex((t: any) => t.dossierId === treatedId);
    expect(idxActive).toBeGreaterThanOrEqual(0);
    expect(idxTreated).toBeGreaterThan(idxActive);
  });
});

