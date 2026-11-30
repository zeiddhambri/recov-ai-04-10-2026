// Typed API client for RecovAI Express Backend
// Lot P0 : chaque appel transporte le jeton Bearer émis par /api/auth/login.
// En cas de 401, la session locale est purgée et l'utilisateur est redirigé.

import { readStoredAuth, clearAuth } from '@/contexts/AuthContext';

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const auth = readStoredAuth();
  if (auth?.token) headers.set('Authorization', `Bearer ${auth.token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const res = await fetch(path, { ...init, headers });

  if (res.status === 401) {
    clearAuth();
    if (!window.location.pathname.startsWith('/auth')) {
      window.location.assign('/auth');
    }
    throw new Error('Session expirée ou invalide. Reconnectez-vous.');
  }
  if (res.status === 403) {
    const body = await res.json().catch(() => ({}) as any);
    throw new Error(body?.error || 'Privilèges insuffisants pour cette opération.');
  }
  return res;
}

async function getJson(path: string) {
  const res = await request(path);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}) as any);
    throw new Error(body?.error || `Erreur serveur (HTTP ${res.status})`);
  }
  return res.json();
}

async function postJson(path: string, body?: unknown, method: 'POST' | 'PATCH' | 'PUT' = 'POST') {
  const res = await request(path, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}) as any);
  if (!res.ok) {
    const detail = Array.isArray(data?.details) && data.details.length
      ? ` — ${data.details.map((d: any) => `${d.path}: ${d.message}`).join('; ')}`
      : '';
    throw new Error(`${data?.error || `Erreur serveur (HTTP ${res.status})`}${detail}`);
  }
  return data;
}

export const api = {
  auth: {
    me: async () => getJson('/api/auth/me'),
  },

  audit: {
    getLogs: async (limit = 200) => getJson(`/api/audit?limit=${limit}`),
  },

  health: {
    check: async () => getJson('/api/health'),
  },

  dossiers: {
    getAll: async (params?: { status?: string; search?: string; management_level?: string; portfolio?: string }) => {
      const query = new URLSearchParams((params || {}) as any).toString();
      return getJson(`/api/dossiers?${query}`);
    },
    getStats: async () => getJson('/api/dossiers/stats/summary'),
    getById: async (id: string) => getJson(`/api/dossiers/${id}`),
    create: async (data: any) => postJson('/api/dossiers', data),
    update: async (id: string, data: any) => postJson(`/api/dossiers/${id}`, data, 'PATCH'),
    remove: async (id: string) => {
      const res = await request(`/api/dossiers/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression refusée (réservé aux rôles directeur/admin).');
      return res.json();
    },
    delete: async (id: string) => {
      const res = await request(`/api/dossiers/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression refusée (réservé aux rôles directeur/admin).');
      return res.json();
    },
    aiExtract: async (payload: { documents: Array<{ name: string; type?: string; size?: number; text?: string; base64?: string; mimeType?: string }>; instruction?: string }) =>
      postJson('/api/dossiers/ai-extract', payload),
    recordAction: async (id: string, action: any) => postJson(`/api/dossiers/${id}/actions`, action)
  },

  leasing: {
    getAll: async (params?: { status?: string; search?: string }) => {
      const query = new URLSearchParams((params || {}) as any).toString();
      return getJson(`/api/portefeuilles/leasing?${query}`);
    },
    getStats: async () => getJson('/api/portefeuilles/leasing/stats'),
    getById: async (id: string) => getJson(`/api/portefeuilles/leasing/${id}`),
    create: async (data: any) => postJson('/api/portefeuilles/leasing', data),
    simulateEarlyTermination: async (id: string, formula: string) =>
      postJson(`/api/portefeuilles/leasing/${id}/early-termination`, { formula })
  },

  factoring: {
    getDebtors: async () => getJson('/api/portefeuilles/factoring/debtors'),
    getInvoices: async (params?: { status?: string; debtorId?: string }) => {
      const query = new URLSearchParams((params || {}) as any).toString();
      return getJson(`/api/portefeuilles/factoring/invoices?${query}`);
    },
    createInvoice: async (data: any) => postJson('/api/portefeuilles/factoring/invoices', data)
  },

  contentieux: {
    getWorkspace: async () => getJson('/api/contentieux/workspace'),
    getAll: async (params?: { stage?: string; workflowStage?: string; search?: string }) => {
      const query = new URLSearchParams((params || {}) as any).toString();
      return getJson(`/api/contentieux/dossiers?${query}`);
    },
    getStats: async () => getJson('/api/contentieux/stats'),
    getById: async (id: string) => getJson(`/api/contentieux/dossiers/${id}`),
    create: async (data: any) => {
      const r = await postJson('/api/contentieux/dossiers', data);
      notifyRecouvrementUpdated();
      return r;
    },
    updateCase: async (id: string, payload: any) => postJson(`/api/contentieux/dossiers/${id}`, payload, 'PATCH'),
    updateStage: async (id: string, stage: string) => postJson(`/api/contentieux/dossiers/${id}`, { stage }, 'PATCH'),
    updateWorkflowStage: async (id: string, workflowStage: string) =>
      postJson(`/api/contentieux/dossiers/${id}`, { workflowStage }, 'PATCH'),
    generateAiSummary: async (id: string) => postJson(`/api/contentieux/dossiers/${id}/ai-summary`, {}),
    addHearing: async (id: string, hearing: any) => postJson(`/api/contentieux/dossiers/${id}/hearings`, hearing),
    addPayment: async (id: string, payment: any) => {
      const r = await postJson(`/api/contentieux/dossiers/${id}/payments`, payment);
      notifyRecouvrementUpdated();
      return r;
    },
    getLawyers: async () => getJson('/api/contentieux/lawyers'),
    getBailiffs: async () => getJson('/api/contentieux/bailiffs'),

    // 1. Nouveaux dossiers (SAS d'admission)
    createIntake: async (payload: any) => postJson('/api/contentieux/intake', payload),
    runIntakeAiCheck: async (id: string) => postJson(`/api/contentieux/intake/${id}/ai-check`, {}),
    toggleIntakeChecklist: async (id: string, payload: { key: string; present?: boolean; verified?: boolean; note?: string }) =>
      postJson(`/api/contentieux/intake/${id}/checklist`, payload, 'PATCH'),
    decideIntake: async (id: string, payload: any) => {
      const r = await postJson(`/api/contentieux/intake/${id}/decide`, payload);
      notifyRecouvrementUpdated();
      return r;
    },
    approveWriteOff: async (id: string, reason?: string) =>
      postJson(`/api/contentieux/intake/${id}/approve-writeoff`, { reason }),

    // 3. Pré-contentieux
    draftPreLitNotice: async (id: string, payload: { noticeType: 'mise_en_demeure' | 'decheance_terme'; noticeChannel: 'lrar' | 'huissier' | 'email_certifie'; legalDelayDays: number }) =>
      postJson(`/api/contentieux/pre-litigation/${id}/draft-notice`, payload),
    validateSendNotice: async (id: string, payload: { editedSubject?: string; editedBody?: string; noticeChannel?: string }) =>
      postJson(`/api/contentieux/pre-litigation/${id}/validate-send`, payload),
    simulateProtocol: async (id: string, payload: { downPayment: number; installmentCount: number; interestWaiverPct: number; activate: boolean }) =>
      postJson(`/api/contentieux/pre-litigation/${id}/protocol`, payload),
    recordProtocolEvent: async (id: string, event: 'honorer' | 'rupture') =>
      postJson(`/api/contentieux/pre-litigation/${id}/protocol-event`, { event }, 'PATCH'),

    // 4. Actions juridiques
    createAction: async (payload: any) => postJson('/api/contentieux/actions', payload),
    updateAction: async (id: string, payload: any) => postJson(`/api/contentieux/actions/${id}`, payload, 'PATCH'),
    relanceAuxiliary: async (id: string) => postJson(`/api/contentieux/actions/${id}/relance-auxiliary`, {}),
    recommendNextActionAi: async (litigationCaseId: string) =>
      postJson('/api/contentieux/actions/ai-recommend', { litigationCaseId }),

    // 5. Documents juridiques
    createDocument: async (payload: any) => postJson('/api/contentieux/documents', payload),
    runDocumentOcr: async (id: string) => postJson(`/api/contentieux/documents/${id}/ocr-analyze`, {}),
    generateLegalTemplate: async (payload: { litigationCaseId: string; templateType: 'injonction_payer' | 'bordereau_pieces' | 'protocole_transactionnel' | 'mainlevee_attestation' }) =>
      postJson('/api/contentieux/documents/generate-template', payload),
    getPleadingDossier: async (caseId: string) => getJson(`/api/contentieux/documents/plaidoyer/${caseId}`),

    // 6. Garanties & cautions
    createGuarantee: async (payload: any) => postJson('/api/contentieux/guarantees', payload),
    callGuarantor: async (id: string) => postJson(`/api/contentieux/guarantees/${id}/call`, {}),
    seizeGuarantee: async (id: string, note?: string) => postJson(`/api/contentieux/guarantees/${id}/seize`, { note }),
    realizeGuarantee: async (id: string, payload: { proceedsAmountTnd: number; reference?: string; channel?: string }) => {
      const r = await postJson(`/api/contentieux/guarantees/${id}/realize`, payload);
      notifyRecouvrementUpdated();
      return r;
    },
    releaseGuarantee: async (id: string) => postJson(`/api/contentieux/guarantees/${id}/release`, {}),

    // 7. Frais contentieux
    createFee: async (payload: any) => postJson('/api/contentieux/fees', payload),
    validateFee: async (id: string, action: 'approve' | 'pay' | 'reject') =>
      postJson(`/api/contentieux/fees/${id}/validate`, { action }),
    runFeeAiAudit: async (id: string) => postJson(`/api/contentieux/fees/${id}/ai-audit`, {}),
  },

  relances: {
    getAll: async () => getJson('/api/relances'),
    send: async (data: { dossierId: string; channel?: string; templateId?: string; customMessage?: string }) =>
      postJson('/api/relances/send', data),
    getTemplates: async () => getJson('/api/relances/templates'),
    previewTemplate: async (content: string, values?: any) => postJson('/api/relances/templates/preview', { content, values }),
    getEscaladeRules: async () => getJson('/api/relances/escalade'),
    runEscalationEngine: async () => postJson('/api/relances/escalade/run-engine')
  },

  creditIfrs9: {
    calculateEcl: async (params: any) => postJson('/api/credit-ifrs9/calculate-ecl', params),
    analyzeAi: async (params: any) => postJson('/api/credit-ifrs9/ai-analysis', params)
  },

  clients: {
    search: async (q: string) => getJson(`/api/clients/search?q=${encodeURIComponent(q)}`),
    getProfile: async (nameOrId: string) => getJson(`/api/clients/${encodeURIComponent(nameOrId)}/profile`)
  },

  institutions: {
    getAll: async (params?: { category?: string; search?: string }) => {
      const query = new URLSearchParams((params || {}) as any).toString();
      return getJson(`/api/institutions?${query}`);
    },
    getStats: async () => getJson('/api/institutions/stats'),
    create: async (data: any) => postJson('/api/institutions', data)
  },

  pilotage: {
    getDashboardSummary: async (params?: Record<string, string>) => {
      const query = new URLSearchParams(params || {}).toString();
      return getJson(`/api/pilotage/tableau-de-bord-global/summary${query ? `?${query}` : ''}`);
    },
    getDashboardCharts: async (params?: Record<string, string>) => {
      const query = new URLSearchParams(params || {}).toString();
      return getJson(`/api/pilotage/tableau-de-bord-global/charts${query ? `?${query}` : ''}`);
    },
    getCriticalItems: async (params?: Record<string, string>) => {
      const query = new URLSearchParams(params || {}).toString();
      return getJson(`/api/pilotage/tableau-de-bord-global/critical-items${query ? `?${query}` : ''}`);
    },
    runAiAnalysis: async (payload: { summary: any; filters: any }) =>
      postJson('/api/pilotage/tableau-de-bord-global/ai-analysis', payload),
    exportDashboardExcel: async (params?: Record<string, string>) => {
      const query = new URLSearchParams({ ...(params || {}), format: 'excel' }).toString();
      const res = await request(`/api/pilotage/rapports/export?${query}`);
      if (!res.ok) throw new Error('Échec de l’export Excel consolidé');
      return res.text();
    },
  },

  recouvrement: {
    getSummary: async () => getJson('/api/recouvrement/summary'),
    getTasks: async () => getJson('/api/recouvrement/tasks'),
    actOnTask: async (dossierId: string, payload: { action: 'complete' | 'snooze' | 'reopen'; channel?: string; note?: string; snoozeUntil?: string; outcome?: string }) => {
      const r = await postJson(`/api/recouvrement/tasks/${dossierId}/action`, payload);
      notifyRecouvrementUpdated();
      return r;
    },
    getPromises: async () => getJson('/api/recouvrement/promises'),
    createPromise: async (payload: any) => {
      const r = await postJson('/api/recouvrement/promises', payload);
      notifyRecouvrementUpdated();
      return r;
    },
    updatePromiseStatus: async (id: string, status: 'pending' | 'due_today' | 'kept' | 'broken' | 'installment_plan', note?: string) => {
      const r = await postJson(`/api/recouvrement/promises/${id}/status`, { status, note }, 'PATCH');
      notifyRecouvrementUpdated();
      return r;
    },
    sendPreventiveReminder: async (id: string) => {
      const r = await postJson(`/api/recouvrement/promises/${id}/preventive-reminder`);
      notifyRecouvrementUpdated();
      return r;
    },
    suggestPtpPlan: async (payload: { dossierId: string; installmentCount?: number; downPaymentPct?: number; frequencyDays?: number }) =>
      postJson('/api/recouvrement/ai/ptp-plan', payload),
    getVisits: async () => getJson('/api/recouvrement/visits'),
    submitVisitReport: async (id: string, payload: any) => {
      const r = await postJson(`/api/recouvrement/visits/${id}/report`, payload);
      notifyRecouvrementUpdated();
      return r;
    },
    parseVoiceReport: async (payload: { transcript: string; debtorName?: string }) =>
      postJson('/api/recouvrement/ai/voice-report', payload),
    getPayments: async () => getJson('/api/recouvrement/payments'),
    createPayment: async (payload: any) => {
      const r = await postJson('/api/recouvrement/payments', payload);
      notifyRecouvrementUpdated();
      return r;
    },
    reconcilePayment: async (id: string, action: 'validate' | 'reject', rejectionReason?: string) => {
      const r = await postJson(`/api/recouvrement/payments/${id}/reconcile`, { action, rejectionReason }, 'PATCH');
      notifyRecouvrementUpdated();
      return r;
    },
    exportPaymentsCsv: async () => {
      const res = await request('/api/recouvrement/payments/export');
      if (!res.ok) throw new Error('Export CSV impossible');
      return res.text();
    },
    getRelanceQueue: async () => getJson('/api/recouvrement/relances/queue'),
    approveQueuedRelance: async (id: string, editedMessage?: string) => {
      const r = await postJson(`/api/recouvrement/relances/queue/${id}/approve`, { editedMessage });
      notifyRecouvrementUpdated();
      return r;
    },
    rejectQueuedRelance: async (id: string) => {
      const r = await postJson(`/api/recouvrement/relances/queue/${id}/reject`);
      notifyRecouvrementUpdated();
      return r;
    },
    draftRelanceAi: async (payload: { dossierId: string; channel?: string; segment?: string; behavioralProfile?: string }) =>
      postJson('/api/recouvrement/ai/draft-relance', payload),
  },

  incentives: {
    getDashboard: async (params?: Record<string, string>) => {
      const query = new URLSearchParams(params || {}).toString();
      return getJson(`/api/incentives/dashboard${query ? `?${query}` : ''}`);
    },
    getRules: async () => getJson('/api/incentives/rules'),
    updateRules: async (roleType: string, rule: any) => postJson('/api/incentives/rules', { roleType, rule }, 'PUT'),
    simulate: async (payload: any) => postJson('/api/incentives/simulate', payload),
    approveStatement: async (stakeholderId: string, period: string, comment?: string) =>
      postJson(`/api/incentives/statements/${encodeURIComponent(stakeholderId)}/approve`, { period, comment }),
    exportCsv: async (params?: Record<string, string>) => {
      const query = new URLSearchParams(params || {}).toString();
      const res = await request(`/api/incentives/export${query ? `?${query}` : ''}`);
      if (!res.ok) throw new Error('Export CSV des relevés impossible');
      return res.text();
    },
    runAiCoach: async (stakeholderId: string, period: string) =>
      postJson('/api/incentives/ai-coach', { stakeholderId, period }),
  }
};

export function notifyRecouvrementUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('recovai:recouvrement-updated'));
  }
}

