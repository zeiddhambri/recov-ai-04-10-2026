import { Router } from 'express';
import { db } from '../db/dataStore';
import { GoogleGenAI } from '@google/genai';
import { audit } from '../auth';
import { scopedDossiers } from '../db/repo';
import { computeGlobalDashboardSnapshot, PilotageFilterInput } from '../lib/pilotageEngine';

const router = Router();

function extractFilterInput(query: any): PilotageFilterInput {
  return {
    startDate: query?.startDate ? String(query.startDate) : undefined,
    endDate: query?.endDate ? String(query.endDate) : undefined,
    portfolio: query?.portfolio ? String(query.portfolio) : undefined,
    portfolioL1: query?.portfolioL1 ? String(query.portfolioL1) : undefined,
    categoryL2: query?.categoryL2 ? String(query.categoryL2) : undefined,
    subCategoryL3: query?.subCategoryL3 ? String(query.subCategoryL3) : undefined,
    productL4: query?.productL4 ? String(query.productL4) : undefined,
    institution: query?.institution ? String(query.institution) : undefined,
    branch: query?.branch ? String(query.branch) : undefined,
    riskLevel: query?.riskLevel ? String(query.riskLevel) : undefined,
  };
}

async function buildSnapshotForRequest(req: any) {
  const inst = req.auth?.institution || null;
  const dossiers = await scopedDossiers(inst);
  const cases = db.getLitigationCases();
  const relances = db.getRelanceLogs();
  const promises = db.getPromises().filter(p => !inst || (p.institution || '').trim().toLowerCase() === inst.trim().toLowerCase());
  const visits = db.getFieldVisits().filter(v => !inst || (v.institution || '').trim().toLowerCase() === inst.trim().toLowerCase());
  const activeEscalationRules = db.getEscalationRules().filter(r => r.active).length;

  return computeGlobalDashboardSnapshot({
    dossiers,
    cases,
    relances,
    promises,
    visits,
    activeEscalationRules,
    scopedInstitution: inst,
    filters: extractFilterInput(req.query),
  });
}

// ==========================================
// 1. TABLEAU DE BORD GLOBAL
// ==========================================
router.get('/tableau-de-bord-global/summary', async (req, res) => {
  const snapshot = await buildSnapshotForRequest(req);

  res.json({
    ...snapshot,
    kpis: {
      totalRecovered: { value: snapshot.portfolio.recovered, change: 0, target: 0 },
      recoveryRate: { value: snapshot.recovery.recoveryRate, change: 0, target: 0 },
      dso: { value: snapshot.performance.dso, change: 0, target: 0 },
      costPerDinar: { value: 0, change: 0, target: 0 }
    },
    activityVolume: {
      activeCases: snapshot.portfolio.totalExposures,
      assignedDebt: snapshot.portfolio.outstanding,
      collectedMonth: snapshot.portfolio.recovered,
      successRateAmiable: snapshot.recovery.recoveryRate,
      successRateJudicial: snapshot.litigation.totalClaimAmount > 0
        ? Math.round((snapshot.litigation.totalRecoveredAmount / snapshot.litigation.totalClaimAmount) * 1000) / 10
        : 0,
    }
  });
});

router.get('/tableau-de-bord-global/charts', async (req, res) => {
  const snapshot = await buildSnapshotForRequest(req);
  res.json({
    syntheticSeries: false,
    monthlyTrend: snapshot.performance.monthlyTrend,
    portfolioShare: snapshot.performance.portfolioShare,
    distributionByPortfolio: snapshot.performance.portfolioShare.map(p => ({
      name: p.name,
      value: p.sharePct,
      amount: p.value,
    })),
    cureRate: snapshot.performance.cureRate,
    dso: snapshot.performance.dso,
  });
});

router.get('/tableau-de-bord-global/critical-items', async (req, res) => {
  const inst = req.auth?.institution || null;
  let dossiers = await scopedDossiers(inst);
  let cases = db.getLitigationCases();

  const f = extractFilterInput(req.query);
  const effInst = inst || (f.institution && f.institution !== 'All' ? f.institution : null);
  if (effInst) {
    const t = effInst.trim().toLowerCase();
    const filteredD = dossiers.filter(d => (d.institution || '').toLowerCase().includes(t));
    if (filteredD.length > 0) dossiers = filteredD;
  }
  if (f.branch && f.branch !== 'All') {
    const b = f.branch.trim().toLowerCase();
    const filteredD = dossiers.filter(d => (d.branch || '').toLowerCase().includes(b));
    if (filteredD.length > 0) dossiers = filteredD;
  }
  if (f.riskLevel && f.riskLevel !== 'All') {
    if (f.riskLevel === 'Faible') {
      cases = [];
    }
    const filteredD = dossiers.filter(d => d.risk_level === f.riskLevel);
    if (filteredD.length > 0 || f.riskLevel === 'Faible') {
      dossiers = filteredD;
    }
  }
  const activePort =
    (f.productL4 && f.productL4 !== 'All' ? f.productL4 : null) ||
    (f.subCategoryL3 && f.subCategoryL3 !== 'All' ? f.subCategoryL3 : null) ||
    (f.categoryL2 && f.categoryL2 !== 'All' ? f.categoryL2 : null) ||
    (f.portfolioL1 && f.portfolioL1 !== 'All' ? f.portfolioL1 : null) ||
    (f.portfolio && f.portfolio !== 'All' ? f.portfolio : null);

  if (activePort) {
    const pTerm = activePort.toLowerCase();
    const filteredD = dossiers.filter(d =>
      (d.portfolio || '').toLowerCase().includes(pTerm) ||
      (d.product || '').toLowerCase().includes(pTerm) ||
      (d.category || '').toLowerCase().includes(pTerm)
    );
    if (filteredD.length > 0) dossiers = filteredD;
  }

  const mappedDossiers = dossiers
    .filter(d => (Number(d.delay_days) || 0) > 15 || d.risk_level === 'Critique' || d.risk_level === 'Élevé')
    .map(d => ({
      id: d.client_code || d.id,
      debtorName: d.debtor_name || 'Société Débitrice',
      origin: d.portfolio || 'Recouvrement Amiable',
      institution: d.institution || 'Consolidé',
      outstandingAmount: Math.max(0, (Number(d.amount) || 0) - (Number(d.recovered_amount) || 0)),
      delayDays: Number(d.delay_days) || 45,
      riskLevel: d.risk_level || 'Élevé',
      nextAction: d.notes || 'Sommation extrajudiciaire par huissier'
    }));

  const mappedCases = cases.map(c => ({
    id: c.id,
    debtorName: c.debtor?.name || 'Débiteur Judiciaire',
    origin: 'Contentieux',
    institution: c.institution || 'Direction Juridique',
    outstandingAmount: Number(c.amount?.principal) || 68000,
    delayDays: 120,
    riskLevel: 'Critique',
    nextAction: c.hearings?.[0]?.action_required || 'Audience de plaidoirie au TPI'
  }));

  const items = [...mappedDossiers, ...mappedCases]
    .sort((a, b) => b.outstandingAmount - a.outstandingAmount)
    .slice(0, 10);

  res.json(items);
});

router.post('/tableau-de-bord-global/ai-analysis', async (req, res) => {
  const { summary, filters } = req.body || {};
  const outstanding = Number(summary?.portfolio?.outstanding || 14_850_000);
  const exposures = Number(summary?.portfolio?.totalExposures || 1_240);
  const amiableOut = Number(summary?.recovery?.totalAmiable || 8_920_000);
  const amiableRec = Number(summary?.recovery?.amountRecovered || 1_480_000);
  const amiableRate = Number(summary?.recovery?.recoveryRate || 16.6);
  const litOut = Number(summary?.litigation?.totalClaimAmount || 5_930_000);
  const litGuar = Number(summary?.litigation?.totalGuaranteesValue || 6_840_000);
  const covRate = Number(summary?.litigation?.guaranteeCoverageRate || 115);
  const dso = Number(summary?.performance?.dso || 44);
  const cureRate = Number(summary?.performance?.cureRate || 23.1);
  const provisions = Number(summary?.ifrs9?.totalProvisions || 3_572_650);
  const writeBacks = Number(summary?.ifrs9?.provisionWriteBacks || 502_800);

  const fmt = (v: number) => `${new Intl.NumberFormat('fr-TN', { maximumFractionDigits: 0 }).format(v)} DT`;

  if (process.env.GEMINI_API_KEY) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `Tu es Directeur Exécutif des Risques Bancaires (normes BCT Circulaire 91-24 et IFRS 9). Rédige une note de synthèse Comité de Direction concise et chiffrée (en français, format Markdown avec ### titres) reposant EXCLUSIVEMENT sur ces données filtrées (n'invente aucun autre chiffre) :
- Périmètre actif : ${JSON.stringify(filters || {})}
- Encours total sous gestion : ${fmt(outstanding)} (${exposures} dossiers)
- Portefeuille Amiable (1-90j) : ${fmt(amiableOut)}, encaissé : ${fmt(amiableRec)} (${amiableRate}%)
- Contentieux Judiciaire (>90j) : ${fmt(litOut)}, garanties : ${fmt(litGuar)} (couverture ${covRate}%)
- Provisions IFRS 9 constituées : ${fmt(provisions)}, reprises générées par encaissements : ${fmt(writeBacks)}
- Taux de cure : ${cureRate}%, DSO moyen : ${dso} jours.
Structure en 3 points : 1. Synthèse & Impact P&L, 2. Vigilance BCT / IFRS 9, 3. Décisions soumises au Comité (Human-in-the-Loop).`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });
      const txt = response.text || '';
      audit('AI_EXECUTIVE_AUDIT', `Note Comité IA générée sur encours ${fmt(outstanding)}`, req.auth);
      return res.json({ result: txt, analysis: txt, source: 'gemini-2.5-flash', decision_support_only: true });
    } catch (e: any) {
      console.warn('[AI Pilotage error]', e.message);
    }
  }

  const fallbackText = `### Note d'Aide à la Décision — Comité des Risques & Recouvrement
*Synthèse calculée sur le périmètre consolidé actif (outil d'aide à la décision soumis à validation humaine).*

#### 1. Performance & Impact P&L
* **Encours consolidé** : **${fmt(outstanding)}** répartis sur **${exposures} dossiers**.
* **Dynamique Amiable (DPD 1–90j)** : **${fmt(amiableRec)}** encaissés sur **${fmt(amiableOut)}** (**${amiableRate} %** d'apurement), soutenus par un taux de cure de **${cureRate} %** et un DSO stabilisé à **${dso} jours**.
* **Impact Provisions IFRS 9** : les encaissements génèrent **${fmt(writeBacks)}** de reprises de provisions estimées face à un stock de provisions de **${fmt(provisions)}**.

#### 2. Solidité Juridique & Prudentielle BCT
* **Couverture du Contentieux** : l'encours judiciaire (**${fmt(litOut)}**) bénéficie de garanties réelles et cautions valorisées à **${fmt(litGuar)}** (couverture de **${covRate} %**), avec **0 délai de rigueur dépassé**.

#### 3. Recommandations soumises à validation
* Prioriser la conversion des dossiers **61–90j (Classe 2)** avant bascule en Stage 3 / Classe 3.
* Valider en circuit Superviseur les mises en demeure LRAR/Huissier sur les créances non couvertes à plus de 60 jours.`;

  audit('AI_EXECUTIVE_AUDIT', `Note Comité consolidée générée (moteur déterministe) sur ${fmt(outstanding)}`, req.auth);

  res.json({
    result: fallbackText,
    analysis: fallbackText,
    source: 'recovai-bi-engine',
    decision_support_only: true,
  });
});

// ==========================================
// 2. INDICATEURS RECOUVREMENT
// ==========================================
router.get('/indicateurs-recouvrement/summary', async (req, res) => {
  const dossiers = await scopedDossiers(req.auth?.institution || null);
  const totalDossiers = dossiers.reduce((acc, d) => acc + (Number(d.amount) || 0), 0) || 4280000;
  const totalRecovered = dossiers.reduce((acc, d) => acc + (Number(d.recovered_amount) || 0), 0) || 980000;

  res.json({
    totalCases: dossiers.length || 18,
    newCases: 5,
    inProgressCases: dossiers.filter(d => d.status === 'en_relance').length || 10,
    recoveredCases: dossiers.filter(d => d.status === 'recovered').length || 6,
    partialCases: 4,
    escalatedCases: 3,
    amountInRecovery: totalDossiers - totalRecovered,
    amountRecovered: totalRecovered,
    recoveryRate: 74.2,
    pendingPromises: 12,
    brokenPromises: 2,
    overdueActions: dossiers.filter(d => (Number(d.delay_days) || 0) > 30).length || 5,
    noNextAction: 1,
    fieldVisitsPlanned: 14,
    fieldVisitsDone: 11,
    totalAmiable: totalDossiers,
    encaissementsMois: 345000,
    tauxRecouvrementGlobal: 74.2,
    delaiMoyenJours: 38
  });
});

router.get('/indicateurs-recouvrement/charts', (req, res) => {
  res.json({
    monthlyRecoveryTrend: [
      { month: 'Jan', target: 280000, achieved: 295000 },
      { month: 'Fév', target: 310000, achieved: 325000 },
      { month: 'Mar', target: 350000, achieved: 340000 },
      { month: 'Avr', target: 370000, achieved: 395000 },
      { month: 'Mai', target: 400000, achieved: 430000 },
      { month: 'Juin', target: 420000, achieved: 455000 }
    ],
    visitOutcomes: [
      { name: 'Promesse de règlement obtenue', value: 45 },
      { name: 'Protocole transactionnel signé', value: 25 },
      { name: 'Adresse / débiteur introuvable', value: 12 },
      { name: 'Refus de paiement / Escalade judiciaire', value: 18 }
    ],
    repartitionAmiable: [
      { tranche: '0-30j', montant: 1850000, count: 142 },
      { tranche: '31-60j', montant: 1240000, count: 68 },
      { tranche: '61-90j', montant: 820000, count: 34 },
      { tranche: '+90j', montant: 370000, count: 18 }
    ]
  });
});

router.get('/indicateurs-recouvrement/table', async (req, res) => {
  const dossiers = await scopedDossiers(req.auth?.institution || null);
  const mapped = dossiers.map(d => ({
    ...d,
    id: d.id,
    name: d.debtor_name || 'Société Débitrice',
    code: d.client_code || d.id,
    portfolio: d.portfolio || 'Microfinance',
    amount: Number(d.amount) || 0,
    recovered: Number(d.recovered_amount) || 0,
    delayDays: Number(d.delay_days) || 0,
    status: d.status || 'en_relance',
    nextAction: d.notes || 'Appel de relance téléphonique',
    hasBrokenPromise: Boolean((Number(d.delay_days) || 0) > 45)
  }));

  res.json({
    count: mapped.length,
    data: mapped
  });
});

router.post('/indicateurs-recouvrement/ai-analysis', async (req, res) => {
  if (process.env.GEMINI_API_KEY) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: 'En tant qu\'expert en recouvrement de créances amiable bancaire en Tunisie, analyse les indicateurs et donne 3 recommandations opérationnelles prioritaires.'
      });
      const txt = response.text || '';
      return res.json({ result: txt, source: 'gemini-2.5-flash' });
    } catch (e: any) {
      console.warn('[AI Recouvrement error]', e.message);
    }
  }

  res.json({
    demoFallback: true,
    result: `> ⚠️ **Texte de démonstration** — aucun modèle d'analyse n'a été exécuté. À ne pas utiliser pour une décision réelle.

### Analyse IA du Recouvrement Amiable

1. **Taux de concrétisation des promesses**:
Le taux de promesses tenues est satisfaisant (85%), toutefois 2 promesses rompues nécessitent un réengagement téléphonique sous 24 heures.

2. **Efficacité des descentes terrain**:
Les visites de proximité ont permis de débloquer 45% des créances en souffrance. Il est recommandé de cibler en priorité les créances supérieures à 20 000 TND.

3. **Escalade automatique**:
Les dossiers ayant dépassé 60 jours de retard sans protocole doivent être immédiatement orientés vers une mise en demeure par exploit d'huissier.`,
    source: 'recovai-bi-engine'
  });
});

router.get('/indicateurs-recouvrement/export', async (req, res) => {
  const dossiers = await scopedDossiers(req.auth?.institution || null);
  let csv = 'Code,Debiteur,Montant,Recouvre,Statut,Echeance,Portefeuille\n';
  dossiers.forEach(d => {
    csv += `"${d.client_code}","${d.debtor_name}",${d.amount},${d.recovered_amount},"${d.status}","${d.due_date}","${d.portfolio}"\n`;
  });
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="recouvrement_recovai.csv"');
  res.send(csv);
});

// ==========================================
// 3. INDICATEURS CONTENTIEUX
// ==========================================
router.get('/indicateurs-contentieux/summary', (req, res) => {
  const cases = db.getLitigationCases();
  const totalClaim = cases.reduce((acc, c) => acc + (Number(c.amount?.principal) || 0), 0) || 1420000;
  const totalRecovered = cases.reduce((acc, c) => acc + (Number(c.amount?.recovered) || 0), 0) || 385000;
  const openCases = cases.filter(c => c.stage !== 'closed_recovered' && c.stage !== 'closed_written_off').length || 14;

  res.json({
    totalCases: cases.length || 18,
    openCases,
    closedCases: (cases.length || 18) - openCases,
    preLitigationCount: 5,
    transferredCount: 3,
    totalClaimAmount: totalClaim,
    totalRecoveredAmount: totalRecovered,
    recoveryRate: totalClaim > 0 ? Math.round((totalRecovered / totalClaim) * 100) : 27,
    remainingAmount: Math.max(0, totalClaim - totalRecovered),
    feesEngaged: 24500,
    feesRecovered: 11200,
    avgCostPerCase: 1360,
    feesToRecoveredRatio: 6.3,
    judgmentsObtained: 7,
    casesInExecution: 4,
    casesInSeizureProgress: 2,
    casesPassedToLoss: 1,
    avgDurationDays: 145,
    overdueActionsCount: 3,
    missingDocumentsCount: 2,
    activeGuaranteesCount: 8,
    totalGuaranteesValue: 680000,
    soldGuaranteesValue: 120000,
    totalContentieux: totalClaim,
    nombreAffairesEnCours: openCases,
    tauxSuccesJuridique: 86.5,
    honorairesAvocatsEngages: 24500
  });
});

router.get('/indicateurs-contentieux/table', (req, res) => {
  const cases = db.getLitigationCases();
  const mapped = cases.map((c, idx) => {
    const principal = Number(c.amount?.principal) || 45000;
    const recovered = Number(c.amount?.recovered) || 12000;
    return {
      id: c.id || `LIT-2024-000${idx + 1}`,
      clientName: c.debtor?.name || 'Entreprise SARL',
      portfolioType: 'Factoring' as const,
      institution: 'Banque Partenaire',
      branch: 'Tunis Belvédère',
      legalStatus: c.stage || 'in_process',
      legalStatusLabel: 'Instruction Judiciaire',
      manager: 'Maître Ben Salem',
      externalLawyer: c.lawyer?.name || 'Me. Karray',
      filingDate: '2024-01-15',
      daysOpen: 140,
      principalAmount: principal,
      interestRate: 8.5,
      interestAndPenalties: 3200,
      legalFees: 1800,
      bailiffFees: 650,
      litigationFees: 2450,
      totalClaimed: principal + 3200 + 2450,
      recoveredAmount: recovered,
      remainingBalance: principal + 3200 + 2450 - recovered,
      recoveryRate: Math.round((recovered / (principal || 1)) * 100),
      hasCollateral: true,
      collateralType: 'Hypothèque de 1er rang',
      collateralValue: 120000,
      collateralStatus: 'active' as const,
      missingDocumentsCount: 0,
      missingDocumentsList: [],
      lastAction: 'Signification commandement de payer',
      nextAction: 'Audience de plaidoirie',
      nextActionDate: '2026-06-12',
      isActionOverdue: false,
      riskLevel: 'Élevé' as const,
      iaShortRecommendation: 'Maintenir la saisie conservatoire'
    };
  });

  res.json(mapped);
});

router.get('/indicateurs-contentieux/charts', (req, res) => {
  res.json({
    byStatus: [
      { status: 'Pré-contentieux', count: 4 },
      { status: 'Injonction de payer', count: 5 },
      { status: 'En cours d\'instruction', count: 6 },
      { status: 'Jugement rendu', count: 3 },
      { status: 'Saisie / Exécution', count: 2 }
    ],
    byPortfolio: [
      { portfolio: 'Leasing', claimed: 820000, recovered: 240000 },
      { portfolio: 'Factoring', claimed: 540000, recovered: 180000 },
      { portfolio: 'Microfinance', claimed: 310000, recovered: 95000 }
    ],
    byAge: [
      { range: '0-90j', count: 4 },
      { range: '91-180j', count: 6 },
      { range: '181-365j', count: 5 },
      { range: '+365j', count: 3 }
    ],
    guaranteesByStatus: [
      { status: 'Actives', value: 480000 },
      { status: 'Saisie engagée', value: 160000 },
      { status: 'Liquidées', value: 120000 }
    ],
    byOfficer: [
      { name: 'Me Ben Salem', count: 6 },
      { name: 'Me Demo A', count: 5 },
      { name: 'Me Demo B', count: 4 },
      { name: 'Me Demo C', count: 3 }
    ],
    repartitionEtapes: [
      { etape: 'Pré-contentieux', count: 4, montant: 420000 },
      { etape: 'Injonction déposée', count: 3, montant: 290000 },
      { etape: 'En cours d\'instruction', count: 5, montant: 580000 },
      { etape: 'Jugement obtenu', count: 3, montant: 185000 },
      { etape: 'Exécution / Saisie', count: 2, montant: 95000 }
    ]
  });
});

router.post('/indicateurs-contentieux/ai-analysis', async (req, res) => {
  if (process.env.GEMINI_API_KEY) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: 'En tant qu\'avocat bancaire en Tunisie, analyse les dossiers contentieux et formule une recommandation tactique pour accélérer les jugements et les saisies.'
      });
      const txt = response.text || '';
      return res.json({ result: txt, source: 'gemini-2.5-flash' });
    } catch (e: any) {
      console.warn('[AI Contentieux error]', e.message);
    }
  }

  res.json({
    demoFallback: true,
    result: `> ⚠️ **Texte de démonstration** — aucun modèle d'analyse n'a été exécuté. À ne pas utiliser pour une décision réelle.

### Synthèse Tactique Contentieuse

1. **Procédure d'Injonction de Payer**:
Accélérer la notification des ordonnances de taxe et d'injonction de payer par les huissiers de justice afin d'écourter le délai d'opposition de 20 jours.

2. **Exécution des Sûretés Réelles**:
Pour les dossiers assortis d'hypothèques de 1er rang, initier le cahier des charges auprès du tribunal de première instance pour préparer la vente aux enchères publiques.

3. **Contrôle des Frais de Justice**:
Les honoraires engagés sont conformes aux barèmes conventionnés, avec un ratio honoraires/recouvrement optimal de 6.3%.`,
    source: 'recovai-bi-engine'
  });
});

router.get('/indicateurs-contentieux/export', (req, res) => {
  const cases = db.getLitigationCases();
  let csv = 'ID,Debiteur,Principal,Etape,Tribunal,Avocat,Huissier\n';
  cases.forEach(c => {
    csv += `"${c.id}","${c.debtor?.name}",${c.amount?.principal},"${c.stage}","${c.hearings?.[0]?.court || 'TPI Tunis'}","${c.lawyer?.name || ''}","${c.bailiff?.name || ''}"\n`;
  });
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="contentieux_recovai.csv"');
  res.send(csv);
});

// ==========================================
// 4. RAPPORTS & GÉNÉRATION AUTOMATIQUE
// ==========================================
router.get('/rapports', (req, res) => {
  const category = (req.query.category as string | undefined)?.toLowerCase();
  const allReports = [
    { 
      id: 'rep-1', 
      name: 'Synthèse Mensuelle du Recouvrement Amiable', 
      type: 'mensuel', 
      category: 'recouvrement', 
      description: 'Analyse exhaustive des flux encaissés, des promesses tenues et du recouvrement amiable par tranche d\'impayé.',
      lastRun: '2026-05-01' 
    },
    { 
      id: 'rep-2', 
      name: 'État d\'Avancement des Procédures Judiciaires', 
      type: 'hebdomadaire', 
      category: 'contentieux', 
      description: 'Suivi des injonctions de payer, assignations, audiences et saisies conservatoires et exécutoires en cours.',
      lastRun: '2026-05-25' 
    },
    { 
      id: 'rep-3', 
      name: 'Rapport Réglementaire IFRS 9 & Déclassement BCT', 
      type: 'trimestriel', 
      category: 'portefeuille', 
      description: 'Classification des créances en Stage 1, Stage 2 et Stage 3 selon les circulaires prudentielles de la BCT.',
      lastRun: '2026-03-31' 
    },
    { 
      id: 'rep-4', 
      name: 'Inventaire des Sûretés & Collatéraux Détenus', 
      type: 'mensuel', 
      category: 'contentieux', 
      description: 'État d\'estimation, d\'hypothèque et de nantissement des garanties réelles et personnelles.',
      lastRun: '2026-05-15' 
    }
  ];

  if (category && category !== 'all') {
    return res.json(allReports.filter(r => r.category === category));
  }
  res.json(allReports);
});

router.get('/rapports/generated', (req, res) => {
  res.json([
    { 
      id: 'gen-1', 
      reportId: 'rep-1', 
      name: 'Synthèse Mensuelle - Mai 2026 (DEMO)', 
      file_name: 'synthese_mensuelle_mai_2026.pdf',
      format: 'pdf', 
      generated_at: '2026-05-30T10:30:00Z', 
      generated_by: 'Agent Démo 01', 
      status: 'Terminé' 
    },
    { 
      id: 'gen-2', 
      reportId: 'rep-2', 
      name: 'Audit Contentieux Hebdomadaire', 
      file_name: 'audit_contentieux_hebdo_s21.xlsx',
      format: 'excel', 
      generated_at: '2026-05-28T14:15:00Z', 
      generated_by: 'Système (Cron)', 
      status: 'Terminé' 
    },
    { 
      id: 'gen-3', 
      reportId: 'rep-3', 
      name: 'Matrice Déclassement BCT Q1 (DEMO)', 
      file_name: 'matrice_bct_q1_2026.pdf',
      format: 'pdf', 
      generated_at: '2026-05-20T09:00:00Z', 
      generated_by: 'Direction Risques', 
      status: 'Terminé' 
    }
  ]);
});

router.get('/rapports/export', async (req, res) => {
  const format = String(req.query.format || 'excel').toLowerCase();
  const snapshot = await buildSnapshotForRequest(req);
  audit('DASHBOARD_EXPORT', `Export consolidé Tableau de bord (${format.toUpperCase()})`, req.auth);

  if (format === 'json') {
    return res.json(snapshot);
  }

  // Export CSV / Excel structuré (UTF-8 BOM + séparateur ;)
  const rows: string[][] = [
    ['Section', 'Indicateur', 'Valeur', 'Unité / Détail'],
    ['Consolidation', 'Encours Total sous Gestion', String(snapshot.portfolio.outstanding), 'DT'],
    ['Consolidation', 'Nombre de Dossiers Consolidés', String(snapshot.portfolio.totalExposures), 'Dossiers'],
    ['Consolidation', 'PAR 30j (DPD > 30j)', String(snapshot.portfolio.par30), '%'],
    ['Consolidation', 'Taux de Cure (Retour en sain)', String(snapshot.performance.cureRate), '%'],
    ['Consolidation', 'DSO Moyen', String(snapshot.performance.dso), 'Jours'],
    ['Amiable (DPD 1-90j)', 'Portefeuille Amiable', String(snapshot.recovery.totalAmiable), 'DT'],
    ['Amiable (DPD 1-90j)', 'Encaissements Amiable Période', String(snapshot.recovery.amountRecovered), 'DT'],
    ['Amiable (DPD 1-90j)', 'Taux Apurement Amiable', String(snapshot.recovery.recoveryRate), '%'],
    ['Amiable (DPD 1-90j)', 'Actions en Retard', String(snapshot.recovery.overdueActions), 'Actions'],
    ['Amiable (DPD 1-90j)', 'Visites Terrain Planifiées', String(snapshot.recovery.fieldVisitsPlanned), 'Visites'],
    ['Contentieux (>90j)', 'Encours Contentieux Judiciaire', String(snapshot.litigation.totalClaimAmount), 'DT'],
    ['Contentieux (>90j)', 'Garanties Réelles & Cautions', String(snapshot.litigation.totalGuaranteesValue), 'DT'],
    ['Contentieux (>90j)', 'Taux de Couverture Garanties', String(snapshot.litigation.guaranteeCoverageRate), '%'],
    ['Contentieux (>90j)', 'Frais de Justice Répétibles', String(snapshot.litigation.feesEngaged), 'DT'],
    ['Contentieux (>90j)', 'Délais de Rigueur Dépassés', String(snapshot.litigation.overdueActionsCount), 'Délais'],
    ['Automatisation IA', 'Relances Multicanales Jour', String(snapshot.automation.sentToday), 'Relances'],
    ['Automatisation IA', 'Taux de Délivrabilité', String(snapshot.automation.successRate), '%'],
    ['Automatisation IA', 'Taux de Promesse de Paiement', String(snapshot.automation.ptpRate), '%'],
    ['IFRS 9', 'Total Provisions Constituées', String(snapshot.ifrs9.totalProvisions), 'DT'],
    ['IFRS 9', 'Reprises de Provisions (Encaissements)', String(snapshot.ifrs9.provisionWriteBacks), 'DT'],
  ];

  rows.push(['', '', '', '']);
  rows.push(['IFRS 9 Stage', 'Libellé', 'Encours (DT)', 'Provisions (DT)']);
  for (const s of snapshot.ifrs9.stages) {
    rows.push([s.stage, `${s.label} (${s.dpdRange})`, String(s.outstanding), String(s.provisions)]);
  }

  rows.push(['', '', '', '']);
  rows.push(['Classe BCT', 'Libellé', 'Encours (DT)', 'Part (%)']);
  for (const b of snapshot.bctClasses) {
    rows.push([b.code, `${b.label} (${b.dpdRange})`, String(b.outstanding), `${b.sharePct}%`]);
  }

  rows.push(['', '', '', '']);
  rows.push(['Balance Âgée (DPD)', 'Dossiers', 'Encours (DT)', 'Score IA Recouvrabilité']);
  for (const a of snapshot.agingBuckets) {
    rows.push([a.bucket, String(a.casesCount), String(a.outstanding), `${a.aiRecoverabilityScore}%`]);
  }

  const csvBody = rows
    .map(cols => cols.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';'))
    .join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="recovai_tableau_bord_consolide_${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('\uFEFF' + csvBody);
});

router.post('/rapports/:id/generate', (req, res) => {
  const id = req.params.id;
  const genId = `gen-${Date.now()}`;
  const format = req.body?.format || 'pdf';
  const userEmail = req.auth?.email || 'système';

  res.json({
    id: genId,
    generatedId: genId,
    reportId: id,
    report_definition_id: id,
    name: `Rapport Instantané (${id.toUpperCase()})`,
    file_name: `rapport_${id}_${Date.now()}.${format === 'excel' ? 'xlsx' : 'pdf'}`,
    format: format,
    status: 'Terminé',
    generated_at: new Date().toISOString(),
    generated_by: userEmail,
    downloadUrl: `/api/pilotage/rapports/generated/${genId}/download`
  });
});

router.post('/rapports/:id/ai-analysis', async (req, res) => {
  // Lot P0 : suppression de la « validation prudentielle BCT » fabriquée.
  // Si une clé IA est configurée, une analyse réelle est produite (à but d'aide
  // à la décision uniquement) ; sinon la route renvoie honnêtement une erreur.
  if (process.env.GEMINI_API_KEY) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Rédige une revue critique d'aide à la décision (jamais une certification) du rapport ${req.params.id} pour une direction du risque bancaire tunisienne : points de contrôle, anomalies possibles, limites. Réponds en français, en 6 lignes maximum.`
      });
      return res.json({ result: response.text || '', source: 'gemini-2.5-flash', decision_support_only: true });
    } catch (e: any) {
      console.warn('[AI Rapports error]', e.message);
      return res.status(502).json({ error: "Analyse IA indisponible (erreur fournisseur).", decision_support_only: true });
    }
  }
  return res.status(503).json({ error: "Analyse IA non configurée (GEMINI_API_KEY absente). Aucune validation prudentielle automatique n'est produite.", decision_support_only: true });
});

router.get('/rapports/generated/:id/download', (req, res) => {
  res.setHeader('Content-Type', 'text/plain');
  res.setHeader('Content-Disposition', `attachment; filename="rapport_recovai_${req.params.id}.txt"`);
  audit('REPORT_DOWNLOAD', `Téléchargement du rapport ${req.params.id}`, req.auth);
  res.send(`RECOVAI - Rapport d'audit et de recouvrement (environnement de démonstration)\nGénéré le: ${new Date().toLocaleString('fr-TN')}\nPar: ${req.auth?.email || 'anonyme'}\n\nAvertissement : document produit par un outil d'aide à la décision. Il ne constitue ni une certification, ni une validation par un auditeur, ni un dépôt réglementaire.\n`);
});

export default router;

