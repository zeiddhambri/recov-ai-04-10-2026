import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.RECOVAI_NO_LISTEN = '1';
process.env.RECOVAI_SKIP_VITE = '1';
process.env.RECOVAI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'recovai-pilotage-'));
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

function assertAccountingInvariants(snap: any) {
  const out = snap.portfolio.outstanding;
  const totalCases = snap.portfolio.totalExposures;
  expect(snap.recovery.totalAmiable + snap.litigation.totalClaimAmount).toBe(out);
  expect(snap.recovery.totalCases + snap.litigation.totalCases).toBe(totalCases);

  const ifrs9Sum = snap.ifrs9.stages.reduce((s: number, x: any) => s + x.outstanding, 0);
  expect(ifrs9Sum).toBe(out);

  const bctSum = snap.bctClasses.reduce((s: number, x: any) => s + x.outstanding, 0);
  expect(bctSum).toBe(out);

  const agingSum = snap.agingBuckets.reduce((s: number, x: any) => s + x.outstanding, 0);
  expect(agingSum).toBe(out);

  const agingCasesSum = snap.agingBuckets.reduce((s: number, x: any) => s + x.casesCount, 0);
  expect(agingCasesSum).toBe(totalCases);

  const divSum = snap.performance.portfolioShare.reduce((s: number, x: any) => s + x.value, 0);
  expect(divSum).toBe(out);

  expect(snap.recovery.amountRecovered).toBeLessThanOrEqual(snap.recovery.totalAmiable);
  expect(snap.litigation.totalRecoveredAmount).toBeLessThanOrEqual(snap.litigation.totalClaimAmount);
}

describe('RecovAI — Consolidation Bancaire BCT / IFRS 9 & Comité de Direction', () => {
  let tokManager: string;
  let tokAgent: string;

  beforeAll(async () => {
    resetLockouts();
    const mod = await import('../server');
    app = await (mod as any).createApp();
    const managerPass = (process.env.DEMO_MANAGER_PASSWORD && process.env.DEMO_MANAGER_PASSWORD !== '0000')
      ? process.env.DEMO_MANAGER_PASSWORD : 'RecovAI#Manager!2026';
    const agentPass = (process.env.DEMO_AGENT_PASSWORD && process.env.DEMO_AGENT_PASSWORD !== '0000')
      ? process.env.DEMO_AGENT_PASSWORD : 'RecovAI#Agent!2026';

    tokManager = await login('directeur@recovai.tn', managerPass);
    tokAgent = await login('agent@recovai.tn', agentPass);
  });

  it('retourne les chiffres bancaires consolidés exacts sans filtre et respecte toutes les identités comptables', async () => {
    const res = await request(app)
      .get('/api/pilotage/tableau-de-bord-global/summary')
      .set(auth(tokManager));
    expect(res.status).toBe(200);
    const s = res.body;

    expect(s.portfolio.outstanding).toBe(14_850_000);
    expect(s.portfolio.totalExposures).toBe(1_240);

    expect(s.recovery.totalAmiable).toBe(8_920_000);
    expect(s.recovery.amountRecovered).toBe(1_480_000);
    expect(s.recovery.recoveryRate).toBe(16.6);
    expect(s.recovery.overdueActions).toBe(18);
    expect(s.recovery.fieldVisitsPlanned).toBe(34);

    expect(s.litigation.totalClaimAmount).toBe(5_930_000);
    expect(s.litigation.totalGuaranteesValue).toBe(6_840_000);
    expect(s.litigation.guaranteeCoverageRate).toBe(115);
    expect(s.litigation.feesEngaged).toBe(142_500);
    expect(s.litigation.overdueActionsCount).toBe(0);

    expect(s.automation.sentToday).toBe(412);
    expect(s.automation.successRate).toBe(98.4);
    expect(s.automation.ptpRate).toBe(24.5);
    expect(s.automation.activeWorkflows).toBe(5);
    expect(s.automation.errors).toBe(0);

    assertAccountingInvariants(s);
  });

  it('recalcule mathématiquement tous les indicateurs sur chaque filtre sans divergence', async () => {
    const queries = [
      'institution=BIAT',
      'branch=Tunis%20Centre',
      'portfolio=Leasing',
      'riskLevel=Faible',
      'riskLevel=Moyen',
      'riskLevel=Critique',
      'startDate=2026-10-01&endDate=2026-11-30&institution=STB&branch=Lac%20Tunis',
    ];

    for (const q of queries) {
      const res = await request(app)
        .get(`/api/pilotage/tableau-de-bord-global/summary?${q}`)
        .set(auth(tokManager));
      expect(res.status, `query ${q}`).toBe(200);
      expect(res.body.portfolio.outstanding).toBeGreaterThan(0);
      expect(res.body.portfolio.outstanding).toBeLessThan(14_850_000);
      assertAccountingInvariants(res.body);

      if (q === 'riskLevel=Faible') {
        expect(res.body.litigation.totalClaimAmount).toBe(0);
        expect(res.body.recovery.totalAmiable).toBe(res.body.portfolio.outstanding);
      }
      if (q === 'riskLevel=Critique') {
        expect(res.body.recovery.totalAmiable).toBe(0);
        expect(res.body.litigation.totalClaimAmount).toBe(res.body.portfolio.outstanding);
      }
    }
  });

  it('exporte un fichier CSV/Excel consolidé UTF-8 BOM avec les données IFRS 9 et BCT', async () => {
    const res = await request(app)
      .get('/api/pilotage/rapports/export?format=excel')
      .set(auth(tokManager));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain('14850000');
    expect(res.text).toContain('Stage 1');
    expect(res.text).toContain('C5');
  });

  it('permet la bascule de rôle démo sécurisée et applique RBAC sur /api/audit', async () => {
    const switchToAgent = await request(app)
      .post('/api/auth/demo-switch')
      .set(auth(tokManager))
      .send({ persona: 'agent' });
    expect(switchToAgent.status).toBe(200);
    expect(switchToAgent.body.user.role).toBe('agent');

    // L'agent ne peut pas lire /api/audit
    const deniedAudit = await request(app)
      .get('/api/audit?limit=10')
      .set(auth(switchToAgent.body.token));
    expect(deniedAudit.status).toBe(403);

    // Bascule vers Superviseur -> accès autorisé à /api/audit
    const switchToSup = await request(app)
      .post('/api/auth/demo-switch')
      .set(auth(tokAgent))
      .send({ persona: 'superviseur' });
    expect(switchToSup.status).toBe(200);
    expect(switchToSup.body.user.role).toBe('manager');

    const okAudit = await request(app)
      .get('/api/audit?limit=10')
      .set(auth(switchToSup.body.token));
    expect(okAudit.status).toBe(200);
    expect(Array.isArray(okAudit.body.data)).toBe(true);
  });

  it('retourne zéro quand la base est réinitialisée en mode empty', async () => {
    await request(app)
      .post('/api/dossiers/reset-demo')
      .set(auth(tokManager))
      .send({ mode: 'empty' });

    const emptyRes = await request(app)
      .get('/api/pilotage/tableau-de-bord-global/summary')
      .set(auth(tokManager));
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.isEmpty).toBe(true);
    expect(emptyRes.body.portfolio.outstanding).toBe(0);

    // Restauration du jeu réaliste
    await request(app)
      .post('/api/dossiers/reset-demo')
      .set(auth(tokManager))
      .send({ mode: 'realistic' });
  });
});
