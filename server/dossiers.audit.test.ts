import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.RECOVAI_NO_LISTEN = '1';
process.env.RECOVAI_SKIP_VITE = '1';
process.env.RECOVAI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'recovai-audit-'));
delete process.env.DATABASE_URL;
delete process.env.GEMINI_API_KEY; // Force heuristic fallback for deterministic verification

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

describe('Audit Recouvrement IA — Agents 1 à 5 (Sécurité, Métier, IA, Workflows)', () => {
  let tokAgent: string;
  let tokManager: string;

  beforeAll(async () => {
    resetLockouts();
    const mod = await import('../server');
    app = await (mod as any).createApp();
    const tenantPass = (process.env.DEMO_TENANT_PASSWORD && process.env.DEMO_TENANT_PASSWORD !== '0000') ? process.env.DEMO_TENANT_PASSWORD : 'RecovAI#Tenant!2026';
    const managerPass = (process.env.DEMO_MANAGER_PASSWORD && process.env.DEMO_MANAGER_PASSWORD !== '0000') ? process.env.DEMO_MANAGER_PASSWORD : 'RecovAI#Manager!2026';

    tokAgent = await login('agent.amen@recovai.tn', tenantPass);
    tokManager = await login('directeur@recovai.tn', managerPass);
  });

  it('RBAC : interdit reset-demo aux agents standard (403) et l’autorise au manager (200)', async () => {
    const denied = await request(app).post('/api/dossiers/reset-demo').set(auth(tokAgent)).send({ mode: 'empty' });
    expect(denied.status).toBe(403);

    const ok = await request(app).post('/api/dossiers/reset-demo').set(auth(tokManager)).send({ mode: 'realistic' });
    expect(ok.status).toBe(200);
    expect(ok.body.success).toBe(true);
  });

  it('Extraction IA (fallback déterministe) : extrait les entités exactes et n’invente aucune donnée manquante', async () => {
    const res = await request(app)
      .post('/api/dossiers/ai-extract')
      .set(auth(tokAgent))
      .send({
        documents: [
          {
            name: 'Contrat_Test_STB.pdf',
            type: 'application/pdf',
            size: 12000,
            text: `Entre la Société Tunisienne de Banque (STB) et la Société Alpha Plasturgie SARL, MF 1234567/A/M/000.
Total créance brute réclamée : 85 400.500 TND.
Date d'échéance : 15/10/2025.
Garanties : Hypothèque 1er rang Titre Foncier 99881 Tunis.`
          }
        ]
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const ex = res.body.extracted;
    expect(ex.debtor_name).toContain('Alpha Plasturgie');
    expect(ex.tax_id).toBe('1234567/A/M/000');
    expect(ex.amount).toBe(85400.5);
    expect(ex.due_date).toBe('2025-10-15');
    // Champs absents du document : ne doivent JAMAIS être inventés
    expect(ex.debtor_email).toBeNull();
    expect(ex.debtor_phone).toBeNull();
    expect(ex.branch).toBeNull();
    expect(ex.provenance.amount.sourceDoc).toBe('Contrat_Test_STB.pdf');
    expect(Array.isArray(ex.missing_critical_fields)).toBe(true);
  });

  it('Règles financières : rejette paiements nuls/négatifs, trop-perçus et dossiers déjà soldés', async () => {
    const created = await request(app)
      .post('/api/dossiers')
      .set(auth(tokAgent))
      .send({ debtor_name: 'Client Règles Financières', amount: 500 });
    expect(created.status).toBe(201);
    const id = created.body.id;

    // Montant nul refusé
    const zeroPay = await request(app)
      .post(`/api/dossiers/${id}/actions`)
      .set(auth(tokAgent))
      .send({ type: 'payment', amount: 0 });
    expect(zeroPay.status).toBe(400);
    expect(zeroPay.body.code).toBe('INVALID_PAYMENT_AMOUNT');

    // Trop-perçu supérieur au solde refusé
    const overPay = await request(app)
      .post(`/api/dossiers/${id}/actions`)
      .set(auth(tokAgent))
      .send({ type: 'payment', amount: 600 });
    expect(overPay.status).toBe(400);
    expect(overPay.body.code).toBe('OVERPAYMENT_EXCEEDS_BALANCE');

    // Paiement exact soldant le dossier
    const exactPay = await request(app)
      .post(`/api/dossiers/${id}/actions`)
      .set(auth(tokAgent))
      .send({ type: 'payment', amount: 500 });
    expect(exactPay.status).toBe(201);
    expect(exactPay.body.dossier.status).toBe('paye');

    // Nouveau paiement sur dossier soldé refusé (409)
    const payAfterSold = await request(app)
      .post(`/api/dossiers/${id}/actions`)
      .set(auth(tokAgent))
      .send({ type: 'payment', amount: 10 });
    expect(payAfterSold.status).toBe(409);
    expect(payAfterSold.body.code).toBe('ALREADY_PAID');
  });

  it('Garde-fous relances : bloque les relances sur dossier payé, promesse en cours ou litige', async () => {
    const created = await request(app)
      .post('/api/dossiers')
      .set(auth(tokAgent))
      .send({ debtor_name: 'Client Garde-Fou Relance', amount: 2000, debtor_phone: '+216 71 111 222' });
    const id = created.body.id;

    // Enregistrement d'une promesse de paiement -> bloque la relance automatique pour un agent
    await request(app)
      .post(`/api/dossiers/${id}/actions`)
      .set(auth(tokAgent))
      .send({ type: 'promise', note: 'Engagement règlement vendredi' });

    const blockedPromise = await request(app)
      .post('/api/relances/send')
      .set(auth(tokAgent))
      .send({ dossierId: id, channel: 'sms' });
    expect(blockedPromise.status).toBe(409);
    expect(blockedPromise.body.code).toBe('RELANCE_BLOCKED_WORKFLOW');

    // Paiement intégral -> bloque définitivement toute relance (même pour un manager)
    await request(app)
      .post(`/api/dossiers/${id}/actions`)
      .set(auth(tokAgent))
      .send({ type: 'payment', amount: 2000 });

    const blockedPaid = await request(app)
      .post('/api/relances/send')
      .set(auth(tokManager))
      .send({ dossierId: id, channel: 'sms', forceOverride: true });
    expect(blockedPaid.status).toBe(409);
    expect(blockedPaid.body.code).toBe('RELANCE_BLOCKED_PAID');
  });
});
