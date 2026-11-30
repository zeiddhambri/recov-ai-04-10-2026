import { Router, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { db } from '../db/dataStore';
import { requireRole } from '../auth';
import { validate, createDossierSchema, updateDossierSchema, aiExtractSchema, dossierActionSchema } from '../validation';
import { getRepository, type ActorRef } from '../db/repo';

const router = Router();

const roundMillimes = (n: number) => Math.round(n * 1000) / 1000;

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;

function actorOf(req: Request): ActorRef {
  const auth = req.auth!;
  return { sub: auth.sub, email: auth.email, role: auth.role, institution: auth.institution ?? null };
}

function paging(req: Request) {
  const limit = Math.min(Math.max(Number(req.query.limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  return { limit, offset };
}

// GET all dossiers — paginé, filtré et cloisonné par institution (P1.1/P1.2)
router.get('/', async (req: Request, res: Response) => {
  try {
    const { status, search, management_level, portfolio } = req.query;
    const tenant = req.auth?.institution || null;
    const page = await getRepository().listDossiers({
      status: status ? String(status) : undefined,
      management_level: management_level ? String(management_level) : undefined,
      portfolio: portfolio ? String(portfolio) : undefined,
      search: search ? String(search) : undefined,
      institution: tenant,
      ...paging(req),
    });
    res.json({
      count: page.total,
      limit: page.limit,
      offset: page.offset,
      hasMore: page.offset + page.items.length < page.total,
      scope: tenant ? { institution: tenant } : { institution: null },
      data: page.items,
    });
  } catch (e: any) {
    console.error('[dossiers.list]', e?.message);
    res.status(500).json({ error: 'Erreur interne lors de la lecture du portefeuille.' });
  }
});

// GET dossier summary statistics
router.get('/stats/summary', async (req: Request, res: Response) => {
  try {
    const tenant = req.auth?.institution || null;
    const page = await getRepository().listDossiers({ institution: tenant, limit: 100000, offset: 0 });
    const dossiers = page.items;
    const totalAmount = dossiers.reduce((acc, d) => acc + (Number(d.amount) || 0), 0);
    const totalRecovered = dossiers.reduce((acc, d) => acc + (Number(d.recovered_amount) || 0), 0);

    const byStatus: Record<string, number> = {};
    dossiers.forEach(d => {
      byStatus[d.status] = (byStatus[d.status] || 0) + 1;
    });

    const recoveryRate = totalAmount > 0 ? ((totalRecovered / totalAmount) * 100).toFixed(1) : '0.0';

    res.json({
      totalDossiers: dossiers.length,
      totalAmount,
      totalRecovered,
      remainingAmount: totalAmount - totalRecovered,
      recoveryRate: `${recoveryRate}%`,
      byStatus
    });
  } catch (e: any) {
    console.error('[dossiers.stats]', e?.message);
    res.status(500).json({ error: 'Erreur interne lors du calcul des statistiques.' });
  }
});

// GET single dossier by ID
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const repo = getRepository();
    const dossier = await repo.getDossierForInstitution(String(req.params.id), req.auth?.institution || null);

    if (!dossier) {
      return res.status(404).json({ error: 'Dossier introuvable dans votre périmètre' });
    }

    const history = (await repo.listAudit(1000)).filter(
      l => String(l.entityId) === String(dossier.id) || (l.details || '').includes(dossier.client_code)
    );

    res.json({ ...dossier, history });
  } catch (e: any) {
    console.error('[dossiers.get]', e?.message);
    res.status(500).json({ error: 'Erreur interne.' });
  }
});

// POST create new dossier
router.post('/', validate(createDossierSchema), async (req: Request, res: Response) => {
  try {
    const {
      debtor_name, amount, debtor_email, debtor_phone, due_date, overdue_date, assigned_to,
      management_level, status, notes, portfolio, institution, branch,
      tax_id, client_type, address, city, principal_amount, interest_amount,
      delay_days, contract_ref, dossier_number, guarantees, guarantors,
      payment_history, judicial_status, lawyer_bailiff, court, case_number, dispute,
      documents, extracted_metadata
    } = req.body;
    const year = new Date().getFullYear();
    const randomSuffix = Math.floor(Math.random() * 9000 + 1000);
    const actor = actorOf(req);

    const amountNum = roundMillimes(Number(amount) || 0);
    const row = {
      client_code: req.body.client_code || `RCV-${year}-${randomSuffix}`,
      debtor_name: String(debtor_name).trim(),
      debtor_email: debtor_email || null,
      debtor_phone: debtor_phone || null,
      amount: amountNum,
      recovered_amount: 0,
      due_date: due_date || null,
      overdue_date: overdue_date || null,
      assigned_to: assigned_to || 'Non assigné',
      management_level: management_level || 'recouvreur',
      status: status || 'a_relancer',
      notes: notes || '',
      portfolio: portfolio || 'Amiable',
      // Un compte rattaché à une institution ne peut alimenter que son portefeuille.
      institution: actor.institution || institution || null,
      branch: branch || null,
      risk_level: amountNum > 100000 ? 'Critique' : amountNum > 30000 ? 'Élevé' : 'Moyen',
      delay_days: typeof delay_days === 'number' && Number.isFinite(delay_days) ? delay_days : 0,
      tax_id: tax_id || null,
      client_type: client_type || null,
      address: address || null,
      city: city || null,
      principal_amount: principal_amount !== undefined && principal_amount !== null ? roundMillimes(Number(principal_amount)) : null,
      interest_amount: interest_amount !== undefined && interest_amount !== null ? roundMillimes(Number(interest_amount)) : null,
      contract_ref: contract_ref || null,
      dossier_number: dossier_number || null,
      guarantees: guarantees || null,
      guarantors: guarantors || null,
      payment_history: payment_history || null,
      judicial_status: judicial_status || null,
      lawyer_bailiff: lawyer_bailiff || null,
      court: court || null,
      case_number: case_number || null,
      dispute: Boolean(dispute),
      documents: documents || [],
      extracted_metadata: extracted_metadata || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { record } = await getRepository().insertDossier(row, actor);

    await getRepository().appendAudit({
      action: 'CREATE_DOSSIER',
      details: `Création du dossier ${record.client_code} (${record.debtor_name}) pour ${Number(record.amount).toLocaleString('fr-TN')} TND`,
      actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
      entityType: 'dossier', entityId: String(record.id), after: record,
    });
    res.status(201).json(record);
  } catch (e: any) {
    console.error('[dossiers.create]', e?.message);
    res.status(500).json({ error: 'Création impossible.' });
  }
});

// PATCH / PUT update dossier — verrou optimiste via version (P1.1)
async function applyDossierPatch(req: Request, res: Response) {
  try {
    const changes = { ...req.body };
    delete changes.user_id;
    delete changes.id;
    delete changes.version;

    const actor = actorOf(req);
    const ifMatch = req.get('if-match');
    const expectedVersion = typeof req.body?.version === 'number' ? req.body.version : ifMatch ? Number(ifMatch.replace(/"/g, '')) : null;

    const result = await getRepository().patchDossier(String(req.params.id), changes, actor, expectedVersion);

    if (result.notFound) return res.status(404).json({ error: 'Dossier introuvable' });
    if (result.conflict) {
      return res.status(409).json({
        error: 'Conflit de version : le dossier a été modifié par un autre utilisateur. Rechargez la dernière version.',
        code: 'VERSION_CONFLICT',
        currentVersion: result.before?.version ?? null,
      });
    }

    const changedFields = Object.keys(changes).filter(
      k => JSON.stringify(result.before?.[k]) !== JSON.stringify((result.after as any)?.[k])
    );

    await getRepository().appendAudit({
      action: 'UPDATE_DOSSIER',
      details: `Modification du dossier ${result.after?.client_code} — champs: ${changedFields.join(', ') || 'aucun'}`,
      actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
      entityType: 'dossier', entityId: String(result.after?.id),
      before: result.before, after: result.after,
    });

    res.json(result.after);
  } catch (e: any) {
    console.error('[dossiers.patch]', e?.message);
    res.status(500).json({ error: 'Mise à jour impossible.' });
  }
}

router.patch('/:id', validate(updateDossierSchema), applyDossierPatch);
router.put('/:id', validate(updateDossierSchema), applyDossierPatch);

// DELETE — suppression LOGIQUE (traçabilité + droit à l'effacement différé, P1.1),
// réservée manager/admin.
router.delete('/:id', requireRole('admin', 'manager'), async (req: Request, res: Response) => {
  try {
    const actor = actorOf(req);
    const result = await getRepository().softDeleteDossier(String(req.params.id), actor);
    if (result.notFound) return res.status(404).json({ error: 'Dossier introuvable' });

    await getRepository().appendAudit({
      action: 'DELETE_DOSSIER',
      details: `Suppression logique du dossier ${String(req.params.id)} par ${actor.email}`,
      actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
      entityType: 'dossier', entityId: String(req.params.id),
    });

    res.json({ message: 'Dossier supprimé (conservation légale applicable). Ligne tracée dans le journal.', deletedId: req.params.id, softDelete: true });
  } catch (e: any) {
    console.error('[dossiers.delete]', e?.message);
    res.status(500).json({ error: 'Suppression impossible.' });
  }
});

// POST action on dossier (Promise to pay, payment, visit, phone call, dispute)
router.post('/:id/actions', validate(dossierActionSchema), async (req: Request, res: Response) => {
  try {
    const actor = actorOf(req);
    const repo = getRepository();
    const dossier = await repo.getDossierForInstitution(String(req.params.id), req.auth?.institution || null);

    if (!dossier) {
      return res.status(404).json({ error: 'Dossier introuvable dans votre périmètre' });
    }

    const { type, amount, note, outcome, nextActionDate, expectedVersion } = req.body;

    if (type === 'payment') {
      const payAmount = Number(amount);
      if (!Number.isFinite(payAmount) || payAmount <= 0) {
        return res.status(400).json({ error: 'Le montant du paiement doit être strictement supérieur à 0 TND.', code: 'INVALID_PAYMENT_AMOUNT' });
      }
      if (dossier.status === 'paye') {
        return res.status(409).json({ error: 'Ce dossier est déjà intégralement soldé (statut : Payé).', code: 'ALREADY_PAID' });
      }
      const currentRecovered = Number(dossier.recovered_amount) || 0;
      const totalDue = Number(dossier.amount) || 0;
      const nextRecovered = roundMillimes(currentRecovered + payAmount);
      if (totalDue > 0 && nextRecovered > roundMillimes(totalDue + 0.001)) {
        const remaining = roundMillimes(Math.max(0, totalDue - currentRecovered));
        return res.status(400).json({
          error: `Montant encaissé supérieur au solde restant dû (${remaining.toLocaleString('fr-TN')} TND).`,
          code: 'OVERPAYMENT_EXCEEDS_BALANCE',
          remainingBalance: remaining
        });
      }
    }

    const newAction = {
      id: `act-${Date.now()}`,
      dossierId: dossier.id,
      clientCode: dossier.client_code,
      debtorName: dossier.debtor_name,
      type: type || 'call',
      amount: amount ? roundMillimes(Number(amount)) : null,
      outcome: outcome || 'callback',
      note: note || '',
      nextActionDate: nextActionDate || null,
      performedBy: actor.email,
      timestamp: new Date().toISOString()
    };

    let updated = dossier;
    if (type === 'payment' && amount && Number(amount) > 0) {
      const recovered = roundMillimes((Number(dossier.recovered_amount) || 0) + Number(amount));
      const patch = { recovered_amount: recovered, status: recovered >= Number(dossier.amount) ? 'paye' : 'partiellement_paye' };
      const r = await repo.patchDossier(String(dossier.id), patch, actor, expectedVersion ?? null);
      if (r.conflict) {
        return res.status(409).json({ error: 'Conflit de version lors de l\'encaissement.', code: 'VERSION_CONFLICT' });
      }
      if (r.ok) updated = r.after;
    } else if (type === 'promise') {
      const r = await repo.patchDossier(String(dossier.id), { status: 'promesse_paiement' }, actor, expectedVersion ?? null);
      if (r.conflict) return res.status(409).json({ error: 'Conflit de version.', code: 'VERSION_CONFLICT' });
      if (r.ok) updated = r.after;
    } else if (type === 'dispute') {
      const r = await repo.patchDossier(String(dossier.id), { dispute: true }, actor, expectedVersion ?? null);
      if (r.conflict) return res.status(409).json({ error: 'Conflit de version.', code: 'VERSION_CONFLICT' });
      if (r.ok) updated = r.after;
    }

    // Journal des actions (horodaté, auteur authentifié) + empreinte probatoire.
    db.getRelanceLogs().unshift(newAction);
    db.save();
    await repo.appendAudit({
      action: `DOSSIER_ACTION_${String(newAction.type).toUpperCase()}`,
      details: `Action « ${newAction.type} » sur ${dossier.client_code}${newAction.amount ? ` pour ${Number(newAction.amount).toLocaleString('fr-TN')} TND` : ''}`,
      actorEmail: actor.email, actorRole: actor.role, actorId: actor.sub,
      entityType: 'dossier', entityId: String(dossier.id), after: newAction,
    });

    res.status(201).json({
      message: 'Action enregistrée',
      action: newAction,
      dossier: updated
    });
  } catch (e: any) {
    console.error('[dossiers.action]', e?.message);
    res.status(500).json({ error: 'Enregistrement de l\'action impossible.' });
  }
});

// POST /api/dossiers/reset-demo — Réservé admin/manager pour éviter la purge par un agent
router.post('/reset-demo', requireRole('admin', 'manager'), async (req: Request, res: Response) => {
  try {
    const actor = actorOf(req);
    const mode = req.body?.mode === 'empty' ? 'empty' : 'realistic';
    db.resetToInitial(mode);
    await getRepository().appendAudit({
      action: mode === 'empty' ? 'DEMO_DATA_CLEAR_ALL' : 'DEMO_DATA_RESET_REALISTIC',
      details: mode === 'empty'
        ? 'Remise à zéro complète du portefeuille (0 dossier) pour nouvelle démo client'
        : 'Chargement du portefeuille démo réaliste 2026 (zéro recouvrement initial) pour nouvelle démo client',
      actorEmail: actor.email,
      actorRole: actor.role,
      actorId: actor.sub,
      entityType: 'system',
      entityId: 'dataStore'
    });
    res.json({
      success: true,
      mode,
      message: mode === 'empty'
        ? 'Portefeuille de dossiers entièrement vidé (0 dossier).'
        : 'Portefeuille réinitialisé avec des données réalistes 2026 (montants recouvrés à 0 TND pour démo).',
      count: db.getDossiers().length,
      timestamp: new Date().toISOString()
    });
  } catch (e: any) {
    console.error('[dossiers.reset-demo]', e?.message);
    res.status(500).json({ error: 'Échec de la réinitialisation des données de démo' });
  }
});

function normalizeIsoDate(raw: unknown): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const fr = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (fr) return `${fr[3]}-${fr[2]}-${fr[1]}`;
  return null;
}

function cleanPlaceholder(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || /^(null|undefined|n\/a|non identifi[eé]|inconnu|aucun)$/i.test(s)) return null;
  return s;
}

// Heuristic fallback for extraction if Gemini API is unavailable or offline
// Règle d'or : n'inventer aucune donnée absente des pièces.
function heuristicExtraction(documents: Array<{ name: string; text?: string; type?: string }>) {
  const provenance: Record<string, { sourceDoc: string; confidence: number }> = {};

  const matchInDocs = (regex: RegExp): { match: RegExpMatchArray; docName: string } | null => {
    for (const doc of documents) {
      const text = doc.text || '';
      const m = text.match(regex);
      if (m) return { match: m, docName: doc.name };
    }
    return null;
  };

  let totalAmount = 0;
  const totalRes = matchInDocs(/(?:total créance brute réclamée|total exigible|total créance|créance brute|montant du prêt consenti|montant consenti|somme principale de|solde restant dû|total)[^\d\n]*([\d\s]+(?:[.,]\d{1,3})?)\s*(?:TND|DT|Dinars)/i);
  if (totalRes) {
    const raw = totalRes.match[1].replace(/\s/g, '').replace(',', '.');
    totalAmount = roundMillimes(parseFloat(raw) || 0);
    if (totalAmount > 0) provenance.amount = { sourceDoc: totalRes.docName, confidence: 90 };
  }

  let principalAmount: number | null = null;
  const principalRes = matchInDocs(/(?:principal échu impayé|principal échu|montant principal|principal impayé|loyers impayés échus)[^\d\n]*([\d\s]+(?:[.,]\d{1,3})?)\s*(?:TND|DT|Dinars)/i);
  if (principalRes) {
    const raw = principalRes.match[1].replace(/\s/g, '').replace(',', '.');
    principalAmount = roundMillimes(parseFloat(raw) || 0) || null;
    if (principalAmount) provenance.principal_amount = { sourceDoc: principalRes.docName, confidence: 88 };
  }

  let interestAmount: number | null = null;
  const interestRes = matchInDocs(/(?:intérêts contractuels échus|intérêts de retard|pénalités moratoires|pénalités BCT|intérêts contractuels)[^\d\n]*([\d\s]+(?:[.,]\d{1,3})?)\s*(?:TND|DT|Dinars)/i);
  if (interestRes) {
    const raw = interestRes.match[1].replace(/\s/g, '').replace(',', '.');
    interestAmount = roundMillimes(parseFloat(raw) || 0) || null;
    if (interestAmount) provenance.interest_penalties = { sourceDoc: interestRes.docName, confidence: 85 };
  }

  let debtorName: string | null = null;
  const debtorRes = matchInDocs(/(?:Preneur|Contrepartie|A l'attention de|Débiteur|Et la)\s*[:\s]+((?:la\s+)?Société\s+[A-ZÀ-ÿ0-9\s'.&-]{3,50}(?:S\.?A\.?R\.?L\.?|S\.?A\.?|SUARL)?|[A-ZÀ-ÿ0-9\s'.&-]{3,50})/i)
    || matchInDocs(/(Société\s+[A-ZÀ-ÿ\s&-]{4,40}\s+(?:S\.?A\.?R\.?L\.?|S\.?A\.?|SUARL))/i);
  if (debtorRes) {
    debtorName = debtorRes.match[1].replace(/^(?:la\s+)/i, '').split(/,|\n|\sRC\s|\sMF\s/i)[0].trim();
    if (debtorName) provenance.debtor_name = { sourceDoc: debtorRes.docName, confidence: 88 };
  }

  let taxId: string | null = null;
  const taxRes = matchInDocs(/(?:Matricule Fiscal|MF|RC(?:\s+[A-ZÀ-ÿ]+)?|CIN)\s*(?:n°)?\s*[:\s]*([0-9A-Z/\-_]{6,25})/i);
  if (taxRes) {
    taxId = taxRes.match[1].trim();
    provenance.tax_id = { sourceDoc: taxRes.docName, confidence: 86 };
  }

  let phone: string | null = null;
  const phoneRes =
    matchInDocs(/(?:(?:\+|00)\s*216[\s.-]*|(?:T[ée]l(?:[ée]phone)?|GSM|Mobile|Portable|Phone)\s*[:.]?\s*(?:(?:\+|00)\s*216[\s.-]*)?)(?<![0-9])([234579][0-9](?:[\s.-]?[0-9]{3}){2}|[234579][0-9](?:[\s.-]?[0-9]{2}){3})(?![0-9/])/i)
    || matchInDocs(/(?<![0-9A-Za-z/.-])([24579][0-9][\s.-][0-9]{3}[\s.-][0-9]{3})(?![0-9/.-])/);
  if (phoneRes) {
    const digits = phoneRes.match[1].replace(/\D/g, '');
    if (digits.length === 8) {
      phone = `+216 ${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 8)}`;
      provenance.debtor_phone = { sourceDoc: phoneRes.docName, confidence: 88 };
    }
  }

  let email: string | null = null;
  const emailRes = matchInDocs(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  if (emailRes) {
    email = emailRes.match[1].toLowerCase();
    provenance.debtor_email = { sourceDoc: emailRes.docName, confidence: 92 };
  }

  let address: string | null = null;
  const addrRes = matchInDocs(/(?:Siège(?:\s+social)?|Adresse|Localisation matérielle)\s*[:\s]+([^\n.]{5,120})/i);
  if (addrRes) {
    address = addrRes.match[1].trim();
    provenance.address = { sourceDoc: addrRes.docName, confidence: 80 };
  }

  let institution: string | null = null;
  const instRes = matchInDocs(/(Amen Bank|Tunisie Leasing(?:\s*&\s*Factoring)?|TLF|Enda Tamweel|Société Tunisienne de Banque|STB(?:\s+Bank)?|Attijari\s*Bank|BH\s*Bank|BIAT)/i);
  if (instRes) {
    const raw = instRes.match[1];
    if (/STB|Société Tunisienne de Banque/i.test(raw)) institution = 'STB Bank';
    else if (/TLF|Tunisie Leasing/i.test(raw)) institution = 'Tunisie Leasing & Factoring';
    else institution = raw;
    provenance.institution = { sourceDoc: instRes.docName, confidence: 92 };
  }

  let branch: string | null = null;
  const branchRes = matchInDocs(/Agence\s+([A-ZÀ-ÿ0-9\s-]{3,40})/i);
  if (branchRes) {
    branch = branchRes.match[1].split(/[.,\n]/)[0].trim();
    provenance.branch = { sourceDoc: branchRes.docName, confidence: 80 };
  }

  let portfolio: string = 'Amiable';
  if (matchInDocs(/crédit-bail|leasing/i)) portfolio = 'Leasing';
  else if (matchInDocs(/factoring|affacturage/i)) portfolio = 'Factoring';
  else if (matchInDocs(/microfinance|enda/i)) portfolio = 'Microfinance';
  else if (matchInDocs(/injonction|tribunal|huissier|mise en demeure|saisie/i)) portfolio = 'Contentieux';

  let dueDate: string | null = null;
  const dueRes = matchInDocs(/(?:Date d['’]échéance[^:\n]*|Date échéance finale)\s*[:\s]*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/i);
  if (dueRes) {
    dueDate = normalizeIsoDate(dueRes.match[1]);
    if (dueDate) provenance.due_date = { sourceDoc: dueRes.docName, confidence: 85 };
  }

  let overdueDate: string | null = null;
  const overdueRes = matchInDocs(/(?:Date premi(?:er|ère) (?:échéance impayée|impayé|défaut de paiement))\s*[:\s]*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/i);
  if (overdueRes) {
    overdueDate = normalizeIsoDate(overdueRes.match[1]);
    if (overdueDate) provenance.overdue_date = { sourceDoc: overdueRes.docName, confidence: 88 };
  }
  if (!dueDate && overdueDate) dueDate = overdueDate;

  let delayDays: number | null = null;
  const delayRes = matchInDocs(/(\d{1,4})\s*jours de retard/i);
  if (delayRes) {
    delayDays = parseInt(delayRes.match[1], 10);
  } else if (overdueDate || dueDate) {
    const refMs = Date.parse(overdueDate || dueDate!);
    if (Number.isFinite(refMs)) {
      const diff = Math.floor((Date.now() - refMs) / 86_400_000);
      delayDays = diff > 0 ? diff : 0;
    }
  }

  let guarantees: string | null = null;
  const guaranteeRes = matchInDocs(/(?:Garanties(?:\s+réelles)?|Sûretés|Hypothèque|Gage sans dépossession)\s*[:\s]*([^\n]+(?:\n[^\n]*Titre Foncier[^\n]*)?)/i);
  if (guaranteeRes) {
    guarantees = guaranteeRes.match[0].trim();
    provenance.guarantees = { sourceDoc: guaranteeRes.docName, confidence: 84 };
  }

  let guarantors: string | null = null;
  const guarantorRes = matchInDocs(/Caution[^\n.]*(?:solidaire|personnelle)[^\n.]*/i);
  if (guarantorRes) {
    guarantors = guarantorRes.match[0].trim();
    provenance.guarantors = { sourceDoc: guarantorRes.docName, confidence: 84 };
  }

  let judicialStatus: string | null = null;
  const judRes = matchInDocs(/(?:assignation en restitution[^\n.]*|requête en ordonnance d['’]injonction de payer[^\n.]*|commandement aux fins de saisie[^\n.]*|sommation de payer valant mise en demeure[^\n.]*|mise en demeure[^\n.]*)/i);
  if (judRes) {
    judicialStatus = judRes.match[0].trim();
    provenance.judicial_status = { sourceDoc: judRes.docName, confidence: 85 };
  }

  let lawyerBailiff: string | null = null;
  const lawyerRes = matchInDocs(/(?:Cabinet d['’]avocat\s+|Maître\s+|Me\s+)([A-ZÀ-ÿ][A-Za-zÀ-ÿ\s-]{3,35})/i);
  if (lawyerRes) {
    lawyerBailiff = `Me ${lawyerRes.match[1].split(/[\n,.]/)[0].trim()}`;
    provenance.lawyer_bailiff = { sourceDoc: lawyerRes.docName, confidence: 85 };
  }

  let court: string | null = null;
  const courtRes = matchInDocs(/(Tribunal de Première Instance de\s+[A-ZÀ-ÿ-]+|TPI\s+[A-ZÀ-ÿ-]+)/i);
  if (courtRes) {
    court = courtRes.match[0].trim();
    provenance.court = { sourceDoc: courtRes.docName, confidence: 90 };
  }

  let contractRef: string | null = null;
  const contractRes = matchInDocs(/(?:R[ée]f(?:[ée]rence)?\.?|Contrat|Dossier)\s*(?:n[°o]|[:#])\s*[:#]?\s*([A-Z0-9\-_/]*\d[A-Z0-9\-_/]{2,24})/i);
  if (contractRes) {
    contractRef = contractRes.match[1].trim();
    provenance.contract_ref = { sourceDoc: contractRes.docName, confidence: 80 };
  }

  const allText = documents.map(d => d.text || '').join('\n');
  const city = /Tunis/i.test(allText) ? 'Tunis' : /Sfax/i.test(allText) ? 'Sfax' : /Sousse/i.test(allText) ? 'Sousse' : null;

  const missing: string[] = [];
  if (!debtorName) missing.push('Identité / Raison sociale du débiteur');
  if (!totalAmount) missing.push('Montant total de la créance');
  if (!taxId) missing.push('Matricule fiscal / CIN / RC');
  if (!dueDate) missing.push('Date d\'échéance');
  if (!phone && !email) missing.push('Coordonnées de contact (téléphone ou email)');

  return {
    debtor_name: debtorName,
    tax_id: taxId,
    client_type: debtorName ? (/SARL|S\.A|SUARL/i.test(debtorName) ? 'pme' : null) : null,
    debtor_email: email,
    debtor_phone: phone,
    address,
    city,
    amount: totalAmount,
    principal_amount: principalAmount,
    interest_penalties: interestAmount,
    due_date: dueDate,
    overdue_date: overdueDate,
    delay_days: delayDays,
    portfolio,
    institution,
    branch,
    contract_ref: contractRef,
    dossier_number: null,
    guarantees,
    guarantors,
    payment_history: null,
    judicial_status: judicialStatus,
    lawyer_bailiff: lawyerBailiff,
    court,
    case_number: null,
    notes: `Analyse documentaire réalisée sur ${documents.length} pièce(s). Vérification humaine obligatoire avant création.`,
    provenance,
    missing_critical_fields: missing
  };
}

function sanitizeExtractedPayload(raw: any, documents: Array<{ name: string }>) {
  const cleaned: Record<string, any> = {
    debtor_name: cleanPlaceholder(raw?.debtor_name),
    tax_id: cleanPlaceholder(raw?.tax_id),
    client_type: cleanPlaceholder(raw?.client_type),
    debtor_email: cleanPlaceholder(raw?.debtor_email),
    debtor_phone: cleanPlaceholder(raw?.debtor_phone),
    address: cleanPlaceholder(raw?.address),
    city: cleanPlaceholder(raw?.city),
    amount: Number.isFinite(Number(raw?.amount)) && Number(raw?.amount) >= 0 ? roundMillimes(Number(raw.amount)) : 0,
    principal_amount: Number.isFinite(Number(raw?.principal_amount)) && Number(raw?.principal_amount) > 0 ? roundMillimes(Number(raw.principal_amount)) : null,
    interest_penalties: Number.isFinite(Number(raw?.interest_penalties)) && Number(raw?.interest_penalties) >= 0 && raw?.interest_penalties !== null ? roundMillimes(Number(raw.interest_penalties)) : null,
    due_date: normalizeIsoDate(raw?.due_date),
    overdue_date: normalizeIsoDate(raw?.overdue_date),
    delay_days: Number.isFinite(Number(raw?.delay_days)) && raw?.delay_days !== null ? Math.max(0, Math.round(Number(raw.delay_days))) : null,
    portfolio: cleanPlaceholder(raw?.portfolio) || 'Amiable',
    institution: cleanPlaceholder(raw?.institution),
    branch: cleanPlaceholder(raw?.branch),
    contract_ref: cleanPlaceholder(raw?.contract_ref),
    dossier_number: cleanPlaceholder(raw?.dossier_number),
    guarantees: cleanPlaceholder(raw?.guarantees),
    guarantors: cleanPlaceholder(raw?.guarantors),
    payment_history: cleanPlaceholder(raw?.payment_history),
    judicial_status: cleanPlaceholder(raw?.judicial_status),
    lawyer_bailiff: cleanPlaceholder(raw?.lawyer_bailiff),
    court: cleanPlaceholder(raw?.court),
    case_number: cleanPlaceholder(raw?.case_number),
    notes: cleanPlaceholder(raw?.notes) || `Extraction effectuée sur ${documents.length} document(s).`,
    provenance: (raw?.provenance && typeof raw.provenance === 'object') ? raw.provenance : {},
    missing_critical_fields: Array.isArray(raw?.missing_critical_fields) ? [...raw.missing_critical_fields] : [],
  };

  const ensureMissing = (label: string, cond: boolean) => {
    if (cond && !cleaned.missing_critical_fields.includes(label)) {
      cleaned.missing_critical_fields.push(label);
    }
  };
  ensureMissing('Identité / Raison sociale du débiteur', !cleaned.debtor_name);
  ensureMissing('Montant total de la créance', !cleaned.amount || cleaned.amount <= 0);
  ensureMissing('Matricule fiscal / CIN / RC', !cleaned.tax_id);
  ensureMissing('Date d\'échéance', !cleaned.due_date);

  return cleaned;
}

// POST /api/dossiers/ai-extract — Extraction intelligente de données via IA (Gemini 3.8 Flash)
router.post('/ai-extract', validate(aiExtractSchema), async (req: Request, res: Response) => {
  try {
    const actor = actorOf(req);
    const { documents = [], instruction } = req.body;

    const apiKey = process.env.GEMINI_API_KEY;

    let parsedJson: any = null;
    let engineUsed = 'heuristic-fallback';

    if (apiKey) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            }
          }
        });

        const textContentParts: string[] = [];
        const inlineDataParts: any[] = [];

        textContentParts.push(`Tu es un Expert Juridique et Financier Senior Spécialisé en Recouvrement Bancaire en Tunisie (Amen Bank, Tunisie Leasing, Enda Tamweel, STB, BIAT, etc.).
Tu analyses rigoureusement les pièces justificatives d'un dossier de recouvrement (contrats de crédit/leasing/factoring, factures impayées, tableaux d'amortissement, relevés bancaires, mises en demeure, exploits d'huissier, assignations judiciaires, pièces d'identité, garanties, etc.).

OBJECTIF : Extraire toutes les informations pertinentes permettant de constituer un dossier de recouvrement complet, prêt pour contrôle et validation humaine obligatoire.

RÈGLE D'OR : N'INVENTE STRICTEMENT RIEN.
- Si une information n'apparaît pas ou ne peut être déduite avec certitude des pièces fournies, laisse la valeur à null.
- N'invente pas de numéro de téléphone, d'adresse email, de matricule fiscal, de date ni de montant s'ils ne sont pas présents dans les documents.
- Pour chaque champ extrait non null, indique dans "provenance" le document source exact ("sourceDoc") et un score de confiance ("confidence" entre 0 et 100).
- Identifie tous les champs critiques manquants dans "missing_critical_fields" pour signaler la vérification humaine requise.

Voici les documents fournis par l'utilisateur (${documents.length} document(s)) :`);

        for (const doc of documents) {
          textContentParts.push(`\n=== FICHIER SOURCE : "${doc.name}" (Type: ${doc.type || 'Non spécifié'}) ===`);
          if (doc.text && typeof doc.text === 'string' && doc.text.trim()) {
            textContentParts.push(`Contenu textuel extrait :\n${doc.text.slice(0, 35000)}`);
          }
          if (doc.base64 && typeof doc.base64 === 'string' && doc.mimeType) {
            inlineDataParts.push({
              inlineData: {
                mimeType: doc.mimeType,
                data: doc.base64
              }
            });
          }
        }

        textContentParts.push(`\nConsignes complémentaires : ${instruction || 'Extraction complète et rigoureuse'}.

Réponds STRICTEMENT par un objet JSON respectant cette structure exacte :
{
  "debtor_name": "Raison sociale ou nom complet du débiteur (ou null si non trouvé)",
  "tax_id": "Matricule fiscal (MF) ou CIN ou RC (ou null si non trouvé)",
  "client_type": "grande_entreprise" | "pme" | "professionnel" | "particulier" | null,
  "debtor_email": "Email de contact du débiteur ou null",
  "debtor_phone": "Numéro de téléphone formaté (+216 ...) ou null",
  "address": "Adresse complète ou siège social ou null",
  "city": "Ville (Tunis, Sousse, Sfax, etc.) ou null",
  "amount": <montant total de la créance en TND en nombre, ou 0>,
  "principal_amount": <montant principal dû en TND en nombre, ou null>,
  "interest_penalties": <intérêts moratoires / pénalités en TND en nombre, ou null>,
  "due_date": "Date d'échéance principale AAAA-MM-JJ ou null",
  "overdue_date": "Date du premier impayé / déchéance AAAA-MM-JJ ou null",
  "delay_days": <jours de retard en nombre, ou null>,
  "portfolio": "Factoring" | "Leasing" | "Microfinance" | "Commercial" | "Contentieux" | "Amiable",
  "institution": "Nom de la banque ou créancier (ex: Amen Bank, Tunisie Leasing, Enda Tamweel) ou null",
  "branch": "Agence bancaire ou succursale ou null",
  "contract_ref": "Référence contrat de prêt / leasing / factoring ou facture ou null",
  "dossier_number": "Numéro de compte ou référence dossier interne ou null",
  "guarantees": "Garanties réelles ou financières (hypothèque, gage, nantissement, etc.) ou null",
  "guarantors": "Cautions personnelles et solidaires identifiées (nom, engagement) ou null",
  "payment_history": "Historique des règlements ou derniers acomptes ou null",
  "judicial_status": "Stade de la procédure (amiable, mise en demeure envoyée, injonction déposée, etc.) ou null",
  "lawyer_bailiff": "Avocat mandaté ou huissier instrumentaire ou null",
  "court": "Tribunal ou juridiction compétente ou null",
  "case_number": "Numéro d'affaire judiciaire ou null",
  "notes": "Synthèse contextuelle des motifs de l'impayé et des faits clés constatés dans les pièces",
  "provenance": {
    "debtor_name": { "sourceDoc": "nom_du_fichier", "confidence": 95 },
    "amount": { "sourceDoc": "nom_du_fichier", "confidence": 98 }
  },
  "missing_critical_fields": [
    "Nom du champ important non identifié nécessitant vérification humaine"
  ]
}`);

        const parts: any[] = [{ text: textContentParts.join('\n') }, ...inlineDataParts];

        const response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents: parts,
          config: {
            responseMimeType: 'application/json'
          }
        });

        let rawText = response.text || '{}';
        rawText = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '').trim();
        parsedJson = JSON.parse(rawText);
        engineUsed = 'gemini-3.8-flash';
      } catch (geminiErr: any) {
        console.warn('[dossiers.ai-extract] Gemini API error, falling back to heuristic extraction:', geminiErr?.message);
        parsedJson = heuristicExtraction(documents);
      }
    } else {
      parsedJson = heuristicExtraction(documents);
    }

    if (!parsedJson || typeof parsedJson !== 'object') {
      parsedJson = heuristicExtraction(documents);
      engineUsed = 'heuristic-fallback';
    }

    const sanitized = sanitizeExtractedPayload(parsedJson, documents);

    await getRepository().appendAudit({
      action: 'AI_DOSSIER_EXTRACTION',
      details: `Extraction (${engineUsed}) réussie pour ${documents.length} document(s) (Débiteur détecté : ${sanitized.debtor_name || 'Non identifié'})`,
      actorEmail: actor.email,
      actorRole: actor.role,
      actorId: actor.sub,
      entityType: 'dossier',
      meta: { docNames: documents.map((d: any) => d.name), engine: engineUsed }
    });

    res.json({
      success: true,
      engine: engineUsed,
      extracted: sanitized,
      documentsAnalyzed: documents.map((d: any) => ({ name: d.name, type: d.type, size: d.size })),
      timestamp: new Date().toISOString()
    });
  } catch (e: any) {
    console.error('[dossiers.ai-extract]', e?.message);
    res.status(500).json({
      error: 'Erreur lors de l\'analyse IA des documents.',
      details: e?.message
    });
  }
});

export default router;
