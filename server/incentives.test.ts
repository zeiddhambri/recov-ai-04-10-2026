import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.RECOVAI_NO_LISTEN = '1';
process.env.RECOVAI_SKIP_VITE = '1';
process.env.RECOVAI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'recovai-inc-'));
delete process.env.DATABASE_URL;
delete process.env.GEMINI_API_KEY;

import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetLockouts } from './lib/lockout';

let app: any;

async function login(email: string, password: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status, `login ${email} -> ${res.status} ${JSON.stringify(res.body)}`).toBe(200);
  return res.body.token as string;
}

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('RecovAI — Module Pilotage KPIs & Incentives (Multi-profils, Provisionnel vs Acquis, Simulateur & IA)', () => {
  let tokManager: string;
  let tokAgentAll: string;
  let tokAgentAmen: string;

  beforeAll(async () => {
    resetLockouts();
    const mod = await import('../server');
    app = await (mod as any).createApp();

    const managerPass = (process.env.DEMO_MANAGER_PASSWORD && process.env.DEMO_MANAGER_PASSWORD !== '0000')
      ? process.env.DEMO_MANAGER_PASSWORD
      : 'RecovAI#Manager!2026';
    const agentPass = (process.env.DEMO_AGENT_PASSWORD && process.env.DEMO_AGENT_PASSWORD !== '0000')
      ? process.env.DEMO_AGENT_PASSWORD
      : 'RecovAI#Agent!2026';
    const tenantPass = (process.env.DEMO_TENANT_PASSWORD && process.env.DEMO_TENANT_PASSWORD !== '0000')
      ? process.env.DEMO_TENANT_PASSWORD
      : 'RecovAI#Tenant!2026';

    tokManager = await login('directeur@recovai.tn', managerPass);
    tokAgentAll = await login('agent@recovai.tn', agentPass);
    tokAgentAmen = await login('agent.amen@recovai.tn', tenantPass);
  });

  it('calcule les KPIs et primes pour les 4 profils et respecte le cloisonnement institutionnel', async () => {
    const res = await request(app).get('/api/incentives/dashboard?period=month').set(auth(tokManager));
    expect(res.status).toBe(200);

    const cards = res.body.scorecards as any[];
    expect(cards.length).toBe(6);

    const roleTypes = new Set(cards.map(c => c.roleType));
    expect(roleTypes.has('amiable')).toBe(true);
    expect(roleTypes.has('terrain')).toBe(true);
    expect(roleTypes.has('contentieux')).toBe(true);
    expect(roleTypes.has('superviseur')).toBe(true);

    // Kamel Riahi (amiable Amen Bank) doit avoir PAY-2026-001 (acquis) et PAY-2026-003 (provisionnel)
    const kamel = cards.find(c => c.stakeholderId === 'STK-AMI-01');
    expect(kamel).toBeTruthy();
    expect(kamel.kpis.acquiredRecoveredNet).toBeGreaterThanOrEqual(29000);
    expect(kamel.kpis.provisionalRecoveredNet).toBeGreaterThanOrEqual(35000);
    expect(kamel.incentive.provisionalTotalTnd).toBeGreaterThan(0);

    // Karim Mansour (terrain) a visite conforme VIS-2026-006 + actif détecté + paiement PAY-2026-006
    const karim = cards.find(c => c.stakeholderId === 'STK-TER-01');
    expect(karim).toBeTruthy();
    expect(karim.kpis.compliantVisitsCount).toBeGreaterThanOrEqual(1);
    expect(karim.kpis.assetsOrAddressDetectedCount).toBeGreaterThanOrEqual(1);
    expect(karim.incentive.activityBonusTnd).toBeGreaterThan(0);

    // Nadia Gharbi (contentieux) a titre exécutoire + garantie activée + PAY-2026-007
    const nadia = cards.find(c => c.stakeholderId === 'STK-CTX-01');
    expect(nadia).toBeTruthy();
    expect(nadia.kpis.executiveTitlesCount).toBeGreaterThanOrEqual(1);
    expect(nadia.kpis.guaranteesActivatedCount).toBeGreaterThanOrEqual(1);

    // Cloisonnement Amen Bank : ne voit pas les intervenants Tunisie Leasing / Enda Tamweel
    const amenRes = await request(app).get('/api/incentives/dashboard?period=month').set(auth(tokAgentAmen));
    expect(amenRes.status).toBe(200);
    const amenCards = amenRes.body.scorecards as any[];
    expect(amenCards.some(c => c.institution === 'Tunisie Leasing')).toBe(false);
    expect(amenCards.some(c => c.institution === 'Enda Tamweel')).toBe(false);
  });

  it('distingue strictement Provisionnel vs Acquis et applique le malus en cas de rejet de paiement', async () => {
    // Création d'un dossier Amen Bank / Factoring neuf assigné à Kamel Riahi
    const createdDossier = await request(app)
      .post('/api/dossiers')
      .set(auth(tokAgentAmen))
      .send({
        debtor_name: 'Client Incentive Live Sync SARL',
        amount: 40000,
        status: 'a_relancer',
        portfolio: 'Factoring',
        assigned_to: 'Kamel Riahi',
        delay_days: 35,
      });
    expect(createdDossier.status).toBe(201);
    const dossierId = String(createdDossier.body.id);

    const beforeRes = await request(app).get('/api/incentives/dashboard?period=month').set(auth(tokManager));
    const beforeKamel = beforeRes.body.scorecards.find((c: any) => c.stakeholderId === 'STK-AMI-01');
    const beforeAcquired = beforeKamel.incentive.acquiredTotalTnd;
    const beforeProvisional = beforeKamel.incentive.provisionalTotalTnd;

    // 1) Paiement en attente de validation -> augmente uniquement le provisionnel
    const pPending = await request(app)
      .post('/api/recouvrement/payments')
      .set(auth(tokManager))
      .send({
        dossierId,
        amount: 25000,
        channel: 'Virement BCT',
        status: 'pending_validation',
        attribution: 'manual',
      });
    expect(pPending.status).toBe(201);

    const midRes = await request(app).get('/api/incentives/dashboard?period=month').set(auth(tokManager));
    const midKamel = midRes.body.scorecards.find((c: any) => c.stakeholderId === 'STK-AMI-01');
    expect(midKamel.incentive.acquiredTotalTnd).toBe(beforeAcquired);
    expect(midKamel.incentive.provisionalTotalTnd).toBeGreaterThan(beforeProvisional);

    // 2) Validation du paiement -> bascule en Acquis
    const recOk = await request(app)
      .patch(`/api/recouvrement/payments/${pPending.body.id}/reconcile`)
      .set(auth(tokManager))
      .send({ action: 'validate' });
    expect(recOk.status).toBe(200);

    const afterValidateRes = await request(app).get('/api/incentives/dashboard?period=month').set(auth(tokManager));
    const afterValKamel = afterValidateRes.body.scorecards.find((c: any) => c.stakeholderId === 'STK-AMI-01');
    expect(afterValKamel.incentive.acquiredTotalTnd).toBeGreaterThan(beforeAcquired);

    // 3) Nouveau chèque puis rejet -> applique un malus qualité
    const pToReject = await request(app)
      .post('/api/recouvrement/payments')
      .set(auth(tokManager))
      .send({
        dossierId,
        amount: 10000,
        channel: 'Chèque',
        status: 'pending_validation',
        attribution: 'manual',
      });
    expect(pToReject.status).toBe(201);

    const recReject = await request(app)
      .patch(`/api/recouvrement/payments/${pToReject.body.id}/reconcile`)
      .set(auth(tokManager))
      .send({ action: 'reject', rejectionReason: 'Provision insuffisante test' });
    expect(recReject.status).toBe(200);

    const afterRejectRes = await request(app).get('/api/incentives/dashboard?period=month').set(auth(tokManager));
    const afterRejKamel = afterRejectRes.body.scorecards.find((c: any) => c.stakeholderId === 'STK-AMI-01');
    expect(afterRejKamel.kpis.rejectedPaymentsCount).toBeGreaterThanOrEqual(1);
    expect(afterRejKamel.incentive.malusDeductionTnd).toBeGreaterThan(0);
    const rejectedLine = afterRejKamel.incentive.paymentLines.find((l: any) => l.paymentId === pToReject.body.id);
    expect(rejectedLine).toBeTruthy();
    expect(rejectedLine.statusBucket).toBe('rejected_malus');
    expect(rejectedLine.qualityAdjustmentTnd).toBeLessThan(0);
  });

  it('simule un nouveau barème sans modifier les règles actives, puis vérifie RBAC manager vs agent', async () => {
    const rulesRes = await request(app).get('/api/incentives/rules').set(auth(tokManager));
    expect(rulesRes.status).toBe(200);
    const amiableRule = rulesRes.body.rulesByRole.amiable;

    // Simulation avec taux doublé et seuil abaissé
    const simRes = await request(app)
      .post('/api/incentives/simulate')
      .set(auth(tokManager))
      .send({
        roleType: 'amiable',
        rule: {
          ...amiableRule,
          baseCommissionRatePct: 3.0,
          triggerThresholdPct: 30,
        },
        targetScalePct: 100,
        period: 'month',
      });
    expect(simRes.status).toBe(200);
    expect(simRes.body.payrollDeltaTnd).toBeGreaterThan(0);

    // Vérifie que la règle en base n'a pas changé après simulation
    const checkRules = await request(app).get('/api/incentives/rules').set(auth(tokManager));
    expect(checkRules.body.rulesByRole.amiable.baseCommissionRatePct).toBe(amiableRule.baseCommissionRatePct);

    // Un agent ne peut ni modifier les barèmes ni approuver un décompte
    const forbiddenRule = await request(app)
      .put('/api/incentives/rules')
      .set(auth(tokAgentAll))
      .send({ roleType: 'amiable', rule: { ...amiableRule, baseCommissionRatePct: 2.5 } });
    expect(forbiddenRule.status).toBe(403);

    const forbiddenApprove = await request(app)
      .post('/api/incentives/statements/STK-AMI-01/approve')
      .set(auth(tokAgentAll))
      .send({ period: 'month' });
    expect(forbiddenApprove.status).toBe(403);

    // Le manager peut mettre à jour le barème et approuver un décompte
    const okRule = await request(app)
      .put('/api/incentives/rules')
      .set(auth(tokManager))
      .send({ roleType: 'amiable', rule: { ...amiableRule, baseCommissionRatePct: 1.5 } });
    expect(okRule.status).toBe(200);
    expect(okRule.body.rulesByRole.amiable.baseCommissionRatePct).toBe(1.5);

    const okApprove = await request(app)
      .post('/api/incentives/statements/STK-AMI-01/approve')
      .set(auth(tokManager))
      .send({ period: 'month', comment: 'Validé comité direction' });
    expect(okApprove.status).toBe(200);
    expect(okApprove.body.statement.status).toBe('approved');
    expect(okApprove.body.statement.approvedBy).toBe('directeur@recovai.tn');
  });

  it('exporte un CSV UTF-8 BOM auditable et fournit un coaching IA avec contrôle humain', async () => {
    const csvRes = await request(app).get('/api/incentives/export?period=month').set(auth(tokManager));
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Kamel Riahi');
    expect(csvRes.text).toContain('Nadia Gharbi');

    const aiRes = await request(app)
      .post('/api/incentives/ai-coach')
      .set(auth(tokManager))
      .send({ stakeholderId: 'STK-AMI-01', period: 'month' });
    expect(aiRes.status).toBe(200);
    expect(aiRes.body.requiresHumanValidation).toBe(true);
    expect(aiRes.body.coaching.headline).toBeTruthy();
    expect(aiRes.body.coaching.tierProjectionText).toBeTruthy();
    expect(Array.isArray(aiRes.body.coaching.recommendedFocusDossiers)).toBe(true);
  });
});
