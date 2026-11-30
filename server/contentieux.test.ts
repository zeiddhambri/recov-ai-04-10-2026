import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.RECOVAI_NO_LISTEN = '1';
process.env.RECOVAI_SKIP_VITE = '1';
process.env.RECOVAI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'recovai-ctx-'));
delete process.env.DATABASE_URL;
delete process.env.GEMINI_API_KEY;

import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetLockouts } from './lib/lockout';

let app: any;

async function login(email: string, password: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status, `login ${email} -> ${res.status}`).toBe(200);
  return res.body.token as string;
}

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('RecovAI — Module Contentieux & Juridique (7 Sections, RBAC, IA & Synchronisation)', () => {
  let tokManager: string;
  let tokAgent: string;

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

    tokManager = await login('directeur@recovai.tn', managerPass);
    tokAgent = await login('agent@recovai.tn', agentPass);
  });

  it('1. Charge le workspace consolidé des 7 modules avec données tunisiennes et décompte financier exact', async () => {
    const res = await request(app).get('/api/contentieux/workspace').set(auth(tokManager));
    expect(res.status).toBe(200);
    expect(res.body.intakeQueue.length).toBeGreaterThanOrEqual(3);
    expect(res.body.cases.length).toBeGreaterThanOrEqual(3);
    expect(res.body.preLitigationCases.length).toBeGreaterThanOrEqual(3);
    expect(res.body.actions.length).toBeGreaterThanOrEqual(4);
    expect(res.body.documents.length).toBeGreaterThanOrEqual(5);
    expect(res.body.guarantees.length).toBeGreaterThanOrEqual(4);
    expect(res.body.fees.length).toBeGreaterThanOrEqual(5);

    const lit1 = res.body.cases.find((c: any) => c.id === 'LIT-2026-0001');
    expect(lit1).toBeTruthy();
    expect(lit1.financials.totalClaim).toBeGreaterThan(0);
    expect(lit1.financials.netBalance).toBeGreaterThan(0);
    expect(lit1.financials.canReleaseGuarantee).toBe(false);
  });

  it('2. SAS Nouveaux dossiers : audit IA, admission contentieux + synchronisation Tâches du jour et RBAC passage en perte', async () => {
    // Recalculate AI audit on INT-2026-001
    const aiRes = await request(app).post('/api/contentieux/intake/INT-2026-001/ai-check').set(auth(tokAgent));
    expect(aiRes.status).toBe(200);
    expect(aiRes.body.item.aiRecoverabilityScore).toBeGreaterThan(0);

    // Admit INT-2026-001 -> creates LIT case + initial action + updates dossier 7 status='contentieux'
    const admitRes = await request(app)
      .post('/api/contentieux/intake/INT-2026-001/decide')
      .set(auth(tokAgent))
      .send({ decision: 'admit' });
    expect(admitRes.status).toBe(201);
    expect(admitRes.body.status).toBe('admitted');
    expect(admitRes.body.litigationCase.id).toMatch(/^LIT-/);

    // Verify dossier appears in Tâches du jour with contentieux status
    const tasksRes = await request(app).get('/api/recouvrement/tasks').set(auth(tokAgent));
    expect(tasksRes.status).toBe(200);
    const transitTask = tasksRes.body.data.find((t: any) => t.clientCode === 'RCV-2026-007');
    expect(transitTask).toBeTruthy();
    expect(transitTask.status).toBe('contentieux');

    // Propose write-off on INT-2026-003 (allowed for agent), then verify RBAC 403 for agent approval vs 200 for manager
    const propRes = await request(app)
      .post('/api/contentieux/intake/INT-2026-003/decide')
      .set(auth(tokAgent))
      .send({ decision: 'propose_write_off' });
    expect(propRes.status).toBe(200);
    expect(propRes.body.status).toBe('write_off_proposed');

    const agentApprove = await request(app)
      .post('/api/contentieux/intake/INT-2026-003/approve-writeoff')
      .set(auth(tokAgent))
      .send({});
    expect(agentApprove.status).toBe(403);

    const mgrApprove = await request(app)
      .post('/api/contentieux/intake/INT-2026-003/approve-writeoff')
      .set(auth(tokManager))
      .send({ reason: 'Prescription imminente sans garantie réelle — validé comité' });
    expect(mgrApprove.status).toBe(200);
    expect(mgrApprove.body.status).toBe('written_off');
  });

  it('3. Pré-contentieux : rédaction IA avec jetons verrouillés, validation humaine et alerte rupture protocole', async () => {
    const draftRes = await request(app)
      .post('/api/contentieux/pre-litigation/PL-2026-0002/draft-notice')
      .set(auth(tokAgent))
      .send({ noticeType: 'decheance_terme', noticeChannel: 'huissier', legalDelayDays: 15 });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.preLitigationCase.legalNoticeStatus).toBe('pending_validation');
    expect(draftRes.body.preLitigationCase.draftBody).toContain('LSG-2026-001');

    const sendRes = await request(app)
      .post('/api/contentieux/pre-litigation/PL-2026-0002/validate-send')
      .set(auth(tokAgent))
      .send({ editedBody: draftRes.body.preLitigationCase.draftBody, noticeChannel: 'huissier' });
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.legalNoticeStatus).toBe('sent');

    const protoRes = await request(app)
      .post('/api/contentieux/pre-litigation/PL-2026-0001/protocol')
      .set(auth(tokAgent))
      .send({ downPayment: 5000, installmentCount: 4, interestWaiverPct: 25, activate: true });
    expect(protoRes.status).toBe(200);
    expect(protoRes.body.protocolProposal.active).toBe(true);

    const breakRes = await request(app)
      .patch('/api/contentieux/pre-litigation/PL-2026-0001/protocol-event')
      .set(auth(tokAgent))
      .send({ event: 'rupture' });
    expect(breakRes.status).toBe(200);
    expect(breakRes.body.protocolProposal.brokenAlert).toBe(true);
    expect(breakRes.body.status).toBe('pret_contentieux');
  });

  it('4. Actions & Documents : relance auxiliaire, recommandation IA, OCR avec détection d’écart et plaidoirie', async () => {
    const relRes = await request(app).post('/api/contentieux/actions/ACT-2026-003/relance-auxiliary').set(auth(tokAgent));
    expect(relRes.status).toBe(200);
    expect(relRes.body.action.relanceCount).toBeGreaterThanOrEqual(2);

    const aiActRes = await request(app)
      .post('/api/contentieux/actions/ai-recommend')
      .set(auth(tokAgent))
      .send({ litigationCaseId: 'LIT-2026-0001' });
    expect(aiActRes.status).toBe(200);
    expect(aiActRes.body.recommendedTitle).toBeTruthy();

    // Create a document with deliberate 300 TND mismatch on LIT-2026-0002 (certified interest = 1850 TND)
    const upRes = await request(app)
      .post('/api/contentieux/documents')
      .set(auth(tokAgent))
      .send({
        litigationCaseId: 'LIT-2026-0002',
        category: 'preuves_decompte',
        name: 'Decompte_Test_Ecart.pdf',
        rawTextPreview: 'Intérêts calculés manuellement : 2150 TND pour LSG-2026-001.',
      });
    expect(upRes.status).toBe(201);
    expect(upRes.body.timestampHash).toMatch(/^sha256:/);

    const ocrRes = await request(app).post(`/api/contentieux/documents/${upRes.body.id}/ocr-analyze`).set(auth(tokAgent));
    expect(ocrRes.status).toBe(200);
    expect(ocrRes.body.document.ocrAnalysis.inconsistencies.length).toBeGreaterThan(0);

    const plaidRes = await request(app).get('/api/contentieux/documents/plaidoyer/LIT-2026-0001').set(auth(tokAgent));
    expect(plaidRes.status).toBe(200);
    expect(plaidRes.body.indexedDocuments.length).toBeGreaterThan(0);
  });

  it('5. Frais contentieux : audit IA doublon/plafond, distinction répétible/non-répétible et validation Manager', async () => {
    // Fee exceeding cap (huissier cap = 900 TND) -> pending_audit
    const feeRes = await request(app)
      .post('/api/contentieux/fees')
      .set(auth(tokAgent))
      .send({
        litigationCaseId: 'LIT-2026-0002',
        category: 'huissier',
        description: 'Acte de saisie conservatoire étendue',
        auxiliaryName: 'Huissier Tarek Khemir',
        invoiceRef: 'NOTE-HJ-2026-991',
        amountTnd: 1350,
        repeatable: true,
      });
    expect(feeRes.status).toBe(201);
    expect(feeRes.body.fee.status).toBe('pending_audit');
    expect(feeRes.body.fee.aiAudit.conformsConvention).toBe(false);

    // Agent cannot validate pending_audit fee -> 403
    const agentVal = await request(app)
      .post(`/api/contentieux/fees/${feeRes.body.fee.id}/validate`)
      .set(auth(tokAgent))
      .send({ action: 'approve' });
    expect(agentVal.status).toBe(403);

    // Manager approves -> 200
    const mgrVal = await request(app)
      .post(`/api/contentieux/fees/${feeRes.body.fee.id}/validate`)
      .set(auth(tokManager))
      .send({ action: 'approve' });
    expect(mgrVal.status).toBe(200);
    expect(mgrVal.body.fee.status).toBe('approved');
  });

  it('6. Garanties & Cautions : blocage strict 409 de la mainlevée tant que solde > 0, puis déblocage après rapprochement bancaire complet', async () => {
    // Attempt mainlevee on GAR-2026-001 (LIT-2026-0001 has unpaid balance) -> 409 MAINLEVEE_BLOCKED_BALANCE_DUE
    const blockedRes = await request(app)
      .post('/api/contentieux/guarantees/GAR-2026-001/release')
      .set(auth(tokManager))
      .send({});
    expect(blockedRes.status).toBe(409);
    expect(blockedRes.body.code).toBe('MAINLEVEE_BLOCKED_BALANCE_DUE');
    expect(blockedRes.body.netBalance).toBeGreaterThan(0);

    // Check remaining balance of LIT-2026-0001
    const caseRes = await request(app).get('/api/contentieux/dossiers/LIT-2026-0001').set(auth(tokManager));
    expect(caseRes.status).toBe(200);
    const remainingToZero = caseRes.body.financials.netBalance;
    expect(remainingToZero).toBeGreaterThan(0);

    // Pay exact remaining balance via /api/recouvrement/payments (pending_validation) then reconcile via PATCH validate!
    // Note: dossier 1 has amount 145000, recovered 42000 -> remaining dossier balance is 103000;
    // Wait: if remainingToZero > 103000 (because of interest/fees), let's record judicial payment via contentieux/dossiers/:id/payments
    // AND verify reconcile hook works on dossier 2 as well. Let's test judicial payment settling LIT-2026-0001 to 0.000 TND:
    const settleRes = await request(app)
      .post('/api/contentieux/dossiers/LIT-2026-0001/payments')
      .set(auth(tokManager))
      .send({
        amount: remainingToZero,
        channel: 'Virement BCT',
        type: 'settlement',
        reference: 'VIR-SOLDE-FINAL-0001',
      });
    expect(settleRes.status).toBe(201);
    expect(settleRes.body.financials.netBalance).toBe(0);
    expect(settleRes.body.financials.canReleaseGuarantee).toBe(true);

    // Now mainlevee on GAR-2026-001 MUST succeed (200)
    const releaseRes = await request(app)
      .post('/api/contentieux/guarantees/GAR-2026-001/release')
      .set(auth(tokManager))
      .send({});
    expect(releaseRes.status).toBe(200);
    expect(releaseRes.body.guarantee.status).toBe('mainlevee_accordee');

    // Also test cross-module payment reconciliation hook: PAY-2026-005 (8 500 TND on dossierId '2' / LIT-2026-0002)
    const beforeLit2 = await request(app).get('/api/contentieux/dossiers/LIT-2026-0002').set(auth(tokManager));
    const paidBefore2 = beforeLit2.body.financials.totalPaid;

    const recRes = await request(app)
      .patch('/api/recouvrement/payments/PAY-2026-005/reconcile')
      .set(auth(tokManager))
      .send({ action: 'validate' });
    expect(recRes.status).toBe(200);

    const afterLit2 = await request(app).get('/api/contentieux/dossiers/LIT-2026-0002').set(auth(tokManager));
    expect(afterLit2.body.financials.totalPaid).toBeCloseTo(paidBefore2 + 8500, 2);

    // Verify KPIs & Incentives reflects the judicial settlements live
    const incRes = await request(app).get('/api/incentives/dashboard?period=month').set(auth(tokManager));
    expect(incRes.status).toBe(200);
    const nadia = incRes.body.scorecards.find((c: any) => c.stakeholderId === 'STK-CTX-01');
    expect(nadia.kpis.acquiredRecoveredNet).toBeGreaterThan(42000);
  });
});
