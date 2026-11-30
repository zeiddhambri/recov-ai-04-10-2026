import React from 'react';
import ReactPDF, { Document, Page, Text, View, StyleSheet, Font } from '@react-pdf/renderer';
import fs from 'fs';
import path from 'path';

// Define styles for a corporate, high-standard Business Analyst specification document
const styles = StyleSheet.create({
  page: {
    paddingTop: 36,
    paddingBottom: 48,
    paddingHorizontal: 40,
    fontSize: 9.5,
    fontFamily: 'Helvetica',
    color: '#1a1f2c',
    lineHeight: 1.45,
  },
  coverPage: {
    paddingTop: 80,
    paddingBottom: 60,
    paddingHorizontal: 50,
    fontFamily: 'Helvetica',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    height: '100%',
  },
  coverBadge: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#c51f33',
    textTransform: 'uppercase',
    letterSpacing: 1.5,
    marginBottom: 12,
  },
  coverTitle: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#0f172a',
    lineHeight: 1.2,
    marginBottom: 8,
  },
  coverSubtitle: {
    fontSize: 14,
    color: '#475569',
    marginBottom: 24,
    lineHeight: 1.4,
  },
  metaBlock: {
    borderTopWidth: 1.5,
    borderTopColor: '#c51f33',
    paddingTop: 16,
    marginTop: 30,
  },
  metaRow: {
    flexDirection: 'row',
    marginBottom: 6,
    fontSize: 9.5,
  },
  metaLabel: {
    width: 140,
    fontWeight: 'bold',
    color: '#334155',
  },
  metaValue: {
    flex: 1,
    color: '#0f172a',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingBottom: 8,
    marginBottom: 16,
    fontSize: 8,
    color: '#64748b',
    textTransform: 'uppercase',
  },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 40,
    right: 40,
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 0.8,
    borderTopColor: '#e2e8f0',
    paddingTop: 8,
    fontSize: 8,
    color: '#94a3b8',
  },
  h1: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#0f172a',
    marginTop: 18,
    marginBottom: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: '#c51f33',
    paddingBottom: 4,
  },
  h2: {
    fontSize: 11.5,
    fontWeight: 'bold',
    color: '#1e293b',
    marginTop: 12,
    marginBottom: 5,
  },
  h3: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#334155',
    marginTop: 8,
    marginBottom: 4,
  },
  p: {
    marginBottom: 6,
    textAlign: 'justify',
  },
  hypothesisBox: {
    backgroundColor: '#fffbeb',
    borderLeftWidth: 3,
    borderLeftColor: '#f59e0b',
    padding: 8,
    marginVertical: 6,
    fontSize: 8.5,
  },
  requirementBox: {
    backgroundColor: '#f8fafc',
    borderLeftWidth: 3,
    borderLeftColor: '#c51f33',
    padding: 8,
    marginVertical: 4,
  },
  reqTitle: {
    fontWeight: 'bold',
    color: '#0f172a',
    marginBottom: 2,
    fontSize: 9.5,
  },
  bullet: {
    flexDirection: 'row',
    marginBottom: 3,
    paddingLeft: 8,
  },
  bulletDot: {
    width: 10,
    fontWeight: 'bold',
    color: '#c51f33',
  },
  bulletText: {
    flex: 1,
  },
  table: {
    width: '100%',
    marginVertical: 8,
    borderWidth: 0.8,
    borderColor: '#cbd5e1',
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.8,
    borderBottomColor: '#e2e8f0',
    minHeight: 22,
    alignItems: 'center',
  },
  tableHeader: {
    backgroundColor: '#f1f5f9',
    fontWeight: 'bold',
  },
  tableCell: {
    padding: 4,
    fontSize: 8,
  },
});

export const FunctionalSpecPdfDocument: React.FC = () => (
  <Document
    title="Spécifications Fonctionnelles Détaillées — RecovAI"
    author="Lead Business Analyst Senior"
    subject="SFD Solution RecovAI — Gestion du Recouvrement, Contentieux et Ingestion IA"
  >
    {/* Page 1: Cover Page */}
    <Page size="A4" style={styles.coverPage}>
      <View>
        <Text style={styles.coverBadge}>Document de Spécifications Fonctionnelles Détaillées (SFD)</Text>
        <Text style={styles.coverTitle}>Plateforme RecovAI</Text>
        <Text style={styles.coverSubtitle}>
          Système Intégré de Recouvrement Bancaire, Arbitrage Contentieux et Ingestion Intelligente de Dossiers par IA
        </Text>

        <View style={styles.metaBlock}>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Version du document :</Text>
            <Text style={styles.metaValue}>1.0 — Finale Prête pour Développement</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Date de publication :</Text>
            <Text style={styles.metaValue}>Novembre 2026</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Rôle rédacteur :</Text>
            <Text style={styles.metaValue}>Lead Business Analyst Senior (FinTech & RegTech)</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Destinataires :</Text>
            <Text style={styles.metaValue}>Product Owner, Architectes Logiciels, Équipes Dev Frontend/Backend, QA & Compliance</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Statut des spécifications :</Text>
            <Text style={styles.metaValue}>Approuvé / En cours de validation des hypothèses signalées</Text>
          </View>
        </View>

        <View style={[styles.hypothesisBox, { marginTop: 30 }]}>
          <Text style={{ fontWeight: 'bold', color: '#b45309', marginBottom: 2 }}>
            NOTE MÉTHODOLOGIQUE SUR LES HYPOTHÈSES :
          </Text>
          <Text style={{ color: '#78350f' }}>
            Les éléments contextuels non expressément quantifiés par le commanditaire ont fait l'objet d'hypothèses métier
            explicitement balisées par l'étiquette [HYPOTHÈSE À CONFIRMER]. Elles s'appuient sur les pratiques de place bancaires tunisiennes
            et régionales (Amen Bank, Tunisie Leasing, Enda Tamweel, STB).
          </Text>
        </View>
      </View>

      <View style={{ borderTopWidth: 0.8, borderTopColor: '#cbd5e1', paddingTop: 10 }}>
        <Text style={{ fontSize: 8, color: '#64748b', textAlign: 'center' }}>
          Document confidentiel — Reproduction et diffusion soumises à habilitation préalable — RecovAI 2026
        </Text>
      </View>
    </Page>

    {/* Page 2: Contexte, Objectifs & Périmètre */}
    <Page size="A4" style={styles.page}>
      <View style={styles.header}>
        <Text>RecovAI — Spécifications Fonctionnelles v1.0</Text>
        <Text>Section 1 & 2 : Contexte & Périmètre</Text>
      </View>

      <Text style={styles.h1}>1. Contexte & Objectifs de la Solution</Text>
      
      <Text style={styles.h2}>1.1 Contexte Métier</Text>
      <Text style={styles.p}>
        Le recouvrement de créances en milieu financier (banques commerciales, établissements de crédit-bail, sociétés de factoring et institutions de microfinance) est confronté à une déperdition majeure de temps lors de la constitution initiale des dossiers. Les équipes opérationnelles reçoivent quotidiennement des flux hétérogènes de pièces justificatives (contrats de crédit en PDF scanné, décomptes comptables sous Excel, sommations et mises en demeure d'huissiers sous Word). La saisie manuelle de ces pièces génère des erreurs, des doublons et des retards critiques dans la mise en demeure et l'adjudication légale.
      </Text>

      <Text style={styles.h2}>1.2 Objectif Stratégique</Text>
      <Text style={styles.p}>
        La solution RecovAI vise à industrialiser et sécuriser l'ensemble de la chaîne de valeur du recouvrement amiable et contentieux. Elle intègre un moteur d'IA de dernière génération (Gemini 3.8 Flash) pour extraire instantanément les données contractuelles, financières et juridiques à partir de pièces multiples, tout en maintenant un contrôle humain obligatoire avant toute persistance définitive.
      </Text>

      <Text style={styles.h1}>2. Périmètre du Projet (Inclusions & Exclusions)</Text>
      
      <Text style={styles.h2}>2.1 Périmètre Inclus (In-Scope)</Text>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}>
          <Text style={{ fontWeight: 'bold' }}>Gestion du Portefeuille des Dossiers :</Text> Vue tabulaire filtrable, recherche textuelle instantanée, segmentation par statut, scoring dynamique du risque, tri multi-critères.
        </Text>
      </View>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}>
          <Text style={{ fontWeight: 'bold' }}>Module d'Ingestion Multi-Documents par IA :</Text> Glisser-déposer de pièces hétérogènes (PDF, Word, Excel, Images/scans), analyse OCR/cognitive, détection d'entités financières et juridiques tunisiennes.
        </Text>
      </View>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}>
          <Text style={{ fontWeight: 'bold' }}>Workflow de Contrôle Humain Obligatoire :</Text> Écran de vérification préalable, signalement des champs manquants, indicateurs de confiance (%) et conservation des documents sources liés au dossier.
        </Text>
      </View>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}>
          <Text style={{ fontWeight: 'bold' }}>Multi-Tenant & Cloisonnement Institutionnel :</Text> Ségrégation stricte des données entre institutions (ex. Amen Bank, TLF, Enda Tamweel) selon le profil utilisateur.
        </Text>
      </View>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}>
          <Text style={{ fontWeight: 'bold' }}>Audit Trail Immuable :</Text> Journalisation détaillée de chaque action utilisateur et extraction IA (qui, quand, quoi, empreinte des données).
        </Text>
      </View>

      <Text style={styles.h2}>2.2 Périmètre Exclu (Out-of-Scope — Version Initiale)</Text>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}>Débit direct ou prélèvement bancaire automatisé sur le compte du débiteur sans validation tierce.</Text>
      </View>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}>Télétransmission directe électronique certifiée avec le greffe des tribunaux tunisiens (gérée manuellement par l'avocat).</Text>
      </View>

      <View style={styles.footer}>
        <Text>RecovAI — Document de Spécifications Fonctionnelles</Text>
        <Text>Page 2</Text>
      </View>
    </Page>

    {/* Page 3: Acteurs, Rôles & Processus Métier */}
    <Page size="A4" style={styles.page}>
      <View style={styles.header}>
        <Text>RecovAI — Spécifications Fonctionnelles v1.0</Text>
        <Text>Section 3 & 4 : Acteurs & Processus</Text>
      </View>

      <Text style={styles.h1}>3. Acteurs du Système et Matrice des Rôles</Text>
      
      <View style={styles.table}>
        <View style={[styles.tableRow, styles.tableHeader]}>
          <Text style={[styles.tableCell, { width: '22%' }]}>Rôle Système</Text>
          <Text style={[styles.tableCell, { width: '38%' }]}>Description Métier</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Droits & Périmètre d'Action</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '22%', fontWeight: 'bold' }]}>Agent Recouvreur</Text>
          <Text style={[styles.tableCell, { width: '38%' }]}>Gestionnaire terrain / back-office chargé de relancer les débiteurs.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Création de dossiers, upload de pièces, relances téléphoniques/SMS, promesses de paiement.</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '22%', fontWeight: 'bold' }]}>Superviseur / Chef d'équipe</Text>
          <Text style={[styles.tableCell, { width: '38%' }]}>Responsable d'une équipe de recouvreurs ou d'un portefeuille spécifique.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Réassignation de dossiers, validation des échéanciers, validation des escalades contentieuses.</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '22%', fontWeight: 'bold' }]}>Directeur Recouvrement</Text>
          <Text style={[styles.tableCell, { width: '38%' }]}>Directeur du département Risque / Recouvrement de l'institution financière.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Accès consolidé, clôture contentieuse, abandon partiel de créance, suppression de dossiers.</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '22%', fontWeight: 'bold' }]}>Juriste / Contentieux</Text>
          <Text style={[styles.tableCell, { width: '38%' }]}>Membre du pôle contentieux en liaison avec les avocats et huissiers de justice.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Suivi des requêtes d'injonctions, commandements de saisie, réalisation des garanties réelles.</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '22%', fontWeight: 'bold' }]}>Administrateur Plateforme</Text>
          <Text style={[styles.tableCell, { width: '38%' }]}>Administrateur transverse système et sécurité.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Gestion des tenants, configuration API IA, politique de sécurité, audit logs globaux.</Text>
        </View>
      </View>

      <Text style={styles.h1}>4. Processus Métier Principal : Ingestion & Traitement IA</Text>
      
      <Text style={styles.p}>
        Le processus d'ingestion documentaire suit un protocole strict garantissant l'intégrité de la donnée financière :
      </Text>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>Étape 1 : Réception & Upload Multi-Fichiers</Text>
        <Text style={styles.p}>
          L'utilisateur clique sur le CTA principal « Nouveaux dossiers » et sélectionne « Ajouter dossier via IA ». Il téléverse simultanément un ou plusieurs documents (PDF de contrat, tableau d'amortissement Excel, mise en demeure Word ou image/scan).
        </Text>
      </View>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>Étape 2 : Extraction Cognitive & Corrélation IA</Text>
        <Text style={styles.p}>
          Le serveur extrait les couches textuelles et données brutes. Le modèle multimodal (Gemini 3.8 Flash) analyse les documents croisés, extrait les métadonnées (nom du débiteur, matricule fiscal, créance totale, garanties, dates) et calcule un score de confiance par champ.
        </Text>
      </View>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>Étape 3 : Contrôle Humain Obligatoire (Gatekeeper)</Text>
        <Text style={styles.p}>
          Le formulaire prérempli s'affiche avec la mention claire « Données extraites par l'IA – Vérification requise ». L'opérateur peut corriger, supprimer ou compléter les données. Les champs critiques manquants sont mis en surbrillance.
        </Text>
      </View>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>Étape 4 : Validation & Persistance Immédiate</Text>
        <Text style={styles.p}>
          Après validation humaine, le dossier est enregistré avec son numéro de référence unique (ex: RCV-2026-XXXX). Il est instantanément intégré en tête de liste dans « Gestion des dossiers – Recouvrement ».
        </Text>
      </View>

      <View style={styles.footer}>
        <Text>RecovAI — Document de Spécifications Fonctionnelles</Text>
        <Text>Page 3</Text>
      </View>
    </Page>

    {/* Page 4: Exigences Fonctionnelles Détaillées (RF-001 à RF-008) */}
    <Page size="A4" style={styles.page}>
      <View style={styles.header}>
        <Text>RecovAI — Spécifications Fonctionnelles v1.0</Text>
        <Text>Section 5 : Exigences Fonctionnelles Détaillées (1/2)</Text>
      </View>

      <Text style={styles.h1}>5. Besoins Fonctionnels Détaillés & Numérotés</Text>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>RF-001 : Visibilité et Ergonomie du Bouton « Nouveaux dossiers »</Text>
        <Text style={styles.p}>
          Le système DOIT afficher sur l'écran « Gestion des dossiers – Recouvrement » un bouton d'action principale clairement identifiable en toutes résolutions.
        </Text>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>•</Text>
          <Text style={styles.bulletText}>Style visuel conforme à la charte institutionnelle : fond rouge cardinal (#c51f33), texte blanc haute visibilité, icône d'ajout distincte, contour et ombre portée.</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>•</Text>
          <Text style={styles.bulletText}>Interactions : Survol explicite (#a8192b), état focus accessible clavier, menu déroulant de sélection directe (« Ajouter dossier via IA » ou « Saisie manuelle »).</Text>
        </View>
      </View>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>RF-002 : Téléversement Multi-Documents et Formats Mixtes</Text>
        <Text style={styles.p}>
          Le module d'ingestion DOIT permettre l'import simultané d'au moins 10 fichiers pour un même dossier :
        </Text>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>•</Text>
          <Text style={styles.bulletText}>Formats obligatoires : PDF (.pdf), Microsoft Excel (.xlsx, .xls), Microsoft Word (.docx, .doc), CSV (.csv), Images/scans (.png, .jpg, .jpeg, .webp).</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>•</Text>
          <Text style={styles.bulletText}>Packs de démonstration : Le système doit inclure des packs préconfigurés pour tester instantanément sans fichier local.</Text>
        </View>
      </View>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>RF-003 : Extraction Intelligente des Entités Contractuelles & Financières</Text>
        <Text style={styles.p}>
          Le moteur d'IA DOIT identifier et extraire sans extrapolation :
        </Text>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>•</Text>
          <Text style={styles.bulletText}>Débiteur : Nom ou Raison sociale, Matricule fiscal (MF), RC ou CIN, Typologie (GE, PME, Pro, Particulier), Coordonnées (email, téléphone, adresse, ville).</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>•</Text>
          <Text style={styles.bulletText}>Créance : Montant principal dû, Intérêts conventionnels/pénalités BCT, Montant total en TND, Date d'échéance, Date du premier impayé, Jours de retard.</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>•</Text>
          <Text style={styles.bulletText}>Financement : Type de portefeuille (Factoring, Leasing, Microfinance, Commercial, Amiable), Référence du contrat, Institution et Agence.</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>•</Text>
          <Text style={styles.bulletText}>Sûretés & Garanties : Hypothèques, titres fonciers, gages, nantissements, Cautions personnelles et solidaires identifiées.</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>•</Text>
          <Text style={styles.bulletText}>Contentieux : Stade de la procédure, Avocat mandaté / Huissier de justice, Tribunal compétent, Numéro d'affaire judiciaire.</Text>
        </View>
      </View>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>RF-004 : Règle d'Or d'Intégrité — Aucune Invention de Données (Zero Hallucination)</Text>
        <Text style={styles.p}>
          Si une information n'est pas stipulée de manière univoque dans les documents fournis, l'IA NE DOIT EN AUCUN CAS extrapoler ni inventer de valeur. Le champ correspondant doit rester vide avec la mention explicite « Non identifié » et être listé dans les points d'attention humaine.
        </Text>
      </View>

      <View style={styles.footer}>
        <Text>RecovAI — Document de Spécifications Fonctionnelles</Text>
        <Text>Page 4</Text>
      </View>
    </Page>

    {/* Page 5: Exigences Fonctionnelles (suite), Règles de Gestion & Non-Fonctionnel */}
    <Page size="A4" style={styles.page}>
      <View style={styles.header}>
        <Text>RecovAI — Spécifications Fonctionnelles v1.0</Text>
        <Text>Section 5 (suite) & Section 6 : Règles de Gestion</Text>
      </View>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>RF-005 : Écran de Contrôle Humain Obligatoire</Text>
        <Text style={styles.p}>
          Le système NE DOIT JAMAIS persister un dossier extrait par l'IA sans une action de validation explicite de l'utilisateur. L'écran de révision doit afficher le bandeau d'avertissement réglementaire, permettre la modification unitaire de chaque champ et l'effacement immédiat d'une valeur erronée.
        </Text>
      </View>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>RF-006 : Traçabilité et Association des Documents Sources</Text>
        <Text style={styles.p}>
          Chaque donnée extraite doit indiquer le fichier source d'origine et son niveau de confiance (%). L'ensemble des documents téléversés reste attaché au dossier dans l'espace de stockage et demeure consultable tout au long de la vie de la créance.
        </Text>
      </View>

      <View style={styles.requirementBox}>
        <Text style={styles.reqTitle}>RF-007 : Génération du Code Dossier et Enregistrement</Text>
        <Text style={styles.p}>
          À la validation, le système génère un identifiant unique (ex: RCV-AAAA-XXXX), enregistre l'auteur de la création (dérivé du token JWT sécurisé), horodate l'opération et rafraîchit la table des dossiers sans rechargement complet de page.
        </Text>
      </View>

      <Text style={styles.h1}>6. Règles de Gestion Métier (RG)</Text>

      <View style={styles.table}>
        <View style={[styles.tableRow, styles.tableHeader]}>
          <Text style={[styles.tableCell, { width: '18%' }]}>Réf. Règle</Text>
          <Text style={[styles.tableCell, { width: '42%' }]}>Énoncé de la Règle</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Comportement Système</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '18%', fontWeight: 'bold' }]}>RG-REC-001</Text>
          <Text style={[styles.tableCell, { width: '42%' }]}>Montant de créance strictement positif.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Refus de validation si montant total &lt;= 0 TND. Message d'erreur bloquant.</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '18%', fontWeight: 'bold' }]}>RG-REC-002</Text>
          <Text style={[styles.tableCell, { width: '42%' }]}>Cloisonnement étanche des portefeuilles.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Un utilisateur rattaché à « Amen Bank » ne peut créer ni visualiser de dossiers « TLF » ou « STB ».</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '18%', fontWeight: 'bold' }]}>RG-REC-003</Text>
          <Text style={[styles.tableCell, { width: '42%' }]}>Classification du risque automatique.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Si créance &gt; 100 000 TND : risque 'Critique'. Si &gt; 30 000 TND : 'Élevé'. Sinon : 'Moyen'.</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '18%', fontWeight: 'bold' }]}>RG-REC-004</Text>
          <Text style={[styles.tableCell, { width: '42%' }]}>Passage automatique au statut contentieux.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Si présence d'avocat/huissier ou tribunal détectée : statut initial 'contentieux', sinon 'a_relancer'.</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '18%', fontWeight: 'bold' }]}>RG-REC-005</Text>
          <Text style={[styles.tableCell, { width: '42%' }]}>Verrouillage optimiste de concurrence.</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Incrémentation d'un champ version à chaque mise à jour pour parer aux écrasements concurrents.</Text>
        </View>
      </View>

      <View style={styles.footer}>
        <Text>RecovAI — Document de Spécifications Fonctionnelles</Text>
        <Text>Page 5</Text>
      </View>
    </Page>

    {/* Page 6: Exigences Non Fonctionnelles & Interfaces */}
    <Page size="A4" style={styles.page}>
      <View style={styles.header}>
        <Text>RecovAI — Spécifications Fonctionnelles v1.0</Text>
        <Text>Section 7 & 8 : Exigences Non Fonctionnelles & Intégrations</Text>
      </View>

      <Text style={styles.h1}>7. Exigences Non Fonctionnelles (ENF)</Text>

      <Text style={styles.h2}>7.1 Performance & Temps de Réponse</Text>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}><Text style={{ fontWeight: 'bold' }}>ENF-PERF-01 [HYPOTHÈSE] :</Text> Le temps d'analyse et d'extraction IA pour un lot de 3 documents (jusqu'à 15 pages au total) ne doit pas excéder 6 secondes en conditions nominales.</Text>
      </View>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}><Text style={{ fontWeight: 'bold' }}>ENF-PERF-02 :</Text> L'affichage de la table paginée de 100 dossiers doit s'exécuter en moins de 300 millisecondes.</Text>
      </View>

      <Text style={styles.h2}>7.2 Sécurité & Confidentialité des Données Bancaires</Text>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}><Text style={{ fontWeight: 'bold' }}>ENF-SEC-01 :</Text> Aucune clé d'API (GEMINI_API_KEY) ne doit être exposée côté navigateur. Tous les appels vers les modèles d'IA sont opérés exclusivement par le serveur Express.</Text>
      </View>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}><Text style={{ fontWeight: 'bold' }}>ENF-SEC-02 :</Text> Authentification obligatoire via jetons JWT (Bearer). Purge immédiate de la session en cas de jeton invalide ou expiré.</Text>
      </View>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}><Text style={{ fontWeight: 'bold' }}>ENF-SEC-03 [HYPOTHÈSE CONFORMITÉ] :</Text> Masquage et troncature des CIN et coordonnées bancaires sensibles dans les journaux d'audit conformément à la loi tunisienne sur la protection des données personnelles (INPDP).</Text>
      </View>

      <Text style={styles.h2}>7.3 Disponibilité & Résilience</Text>
      <View style={styles.bullet}>
        <Text style={styles.bulletDot}>•</Text>
        <Text style={styles.bulletText}><Text style={{ fontWeight: 'bold' }}>ENF-DISP-01 :</Text> En cas d'indisponibilité temporaire du modèle d'IA externe ou de quota dépassé, le système bascule automatiquement sur un moteur d'extraction heuristique local (Regex et dictionnaires métier) afin d'assurer la continuité de service.</Text>
      </View>

      <Text style={styles.h1}>8. Interfaces et Intégrations Attendues</Text>

      <View style={styles.table}>
        <View style={[styles.tableRow, styles.tableHeader]}>
          <Text style={[styles.tableCell, { width: '25%' }]}>Système / Interface</Text>
          <Text style={[styles.tableCell, { width: '35%' }]}>Protocole / Format</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Rôle & Fréquence</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '25%', fontWeight: 'bold' }]}>Core Banking (CBS)</Text>
          <Text style={[styles.tableCell, { width: '35%' }]}>Batch SFTP CSV / API REST JSON</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Synchronisation quotidienne des soldes débiteurs et imputations de paiement.</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '25%', fontWeight: 'bold' }]}>Moteur d'IA (Gemini)</Text>
          <Text style={[styles.tableCell, { width: '35%' }]}>HTTPS REST via @google/genai SDK</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Analyse cognitive et extraction JSON structurée à la demande.</Text>
        </View>
        <View style={styles.tableRow}>
          <Text style={[styles.tableCell, { width: '25%', fontWeight: 'bold' }]}>Passerelle SMS / Relances</Text>
          <Text style={[styles.tableCell, { width: '35%' }]}>API HTTP REST (JSON)</Text>
          <Text style={[styles.tableCell, { width: '40%' }]}>Envoi de relances directes et avis d'échéance aux débiteurs tunisiens (+216).</Text>
        </View>
      </View>

      <View style={styles.footer}>
        <Text>RecovAI — Document de Spécifications Fonctionnelles</Text>
        <Text>Page 6</Text>
      </View>
    </Page>

    {/* Page 7: Cas d'Usage & Critères d'Acceptation */}
    <Page size="A4" style={styles.page}>
      <View style={styles.header}>
        <Text>RecovAI — Spécifications Fonctionnelles v1.0</Text>
        <Text>Section 9 : Cas d'Usage & Critères d'Acceptation</Text>
      </View>

      <Text style={styles.h1}>9. Cas d'Usage Détaillés & Critères d'Acceptation (Gherkin)</Text>

      <Text style={styles.h2}>9.1 Cas d'Usage CU-01 : Création de Dossier assistée par IA</Text>
      <View style={styles.requirementBox}>
        <Text style={styles.p}><Text style={{ fontWeight: 'bold' }}>Acteur principal :</Text> Agent de Recouvrement / Juriste</Text>
        <Text style={styles.p}><Text style={{ fontWeight: 'bold' }}>Pré-conditions :</Text> L'utilisateur est authentifié avec un profil habilité et se trouve sur l'écran « Gestion des dossiers – Recouvrement ».</Text>
        <Text style={styles.p}><Text style={{ fontWeight: 'bold' }}>Scénario Nominal :</Text></Text>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>1.</Text>
          <Text style={styles.bulletText}>L'utilisateur clique sur le bouton rouge visible « Nouveaux dossiers ».</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>2.</Text>
          <Text style={styles.bulletText}>La modale s'ouvre par défaut sur l'onglet « Ajouter dossier via IA ».</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>3.</Text>
          <Text style={styles.bulletText}>L'utilisateur dépose un PDF de contrat et un tableur Excel d'impayés.</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>4.</Text>
          <Text style={styles.bulletText}>L'utilisateur clique sur « Lancer l'analyse IA ».</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>5.</Text>
          <Text style={styles.bulletText}>L'écran passe en révision avec la bannière « Données extraites par l'IA – Vérification requise ».</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>6.</Text>
          <Text style={styles.bulletText}>L'utilisateur vérifie les montants, complète un numéro de téléphone manquant et clique sur « Valider et créer le dossier ».</Text>
        </View>
        <View style={styles.bullet}>
          <Text style={styles.bulletDot}>7.</Text>
          <Text style={styles.bulletText}>Le dossier est persisté et apparaît immédiatement en première ligne de la liste.</Text>
        </View>
      </View>

      <Text style={styles.h2}>9.2 Critères d'Acceptation (Test Cases)</Text>
      
      <View style={[styles.requirementBox, { borderLeftColor: '#10b981' }]}>
        <Text style={styles.reqTitle}>CA-01 : Visibilité du CTA</Text>
        <Text style={styles.p}>
          <Text style={{ fontWeight: 'bold' }}>Étant donné</Text> un utilisateur sur la page /dossiers,{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Quand</Text> la page se charge sur écran desktop (1920x1080) ou tablette (768px),{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Alors</Text> le bouton « Nouveaux dossiers » présente un fond #c51f33 et un texte blanc contrasté, sans aucun élément blanc sur fond blanc.
        </Text>
      </View>

      <View style={[styles.requirementBox, { borderLeftColor: '#10b981' }]}>
        <Text style={styles.reqTitle}>CA-02 : Non-persistance sans validation</Text>
        <Text style={styles.p}>
          <Text style={{ fontWeight: 'bold' }}>Étant donné</Text> une analyse IA terminée avec succès,{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Quand</Text> l'utilisateur ferme la modale sans cliquer sur « Valider et créer le dossier »,{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Alors</Text> aucun enregistrement n'est inséré en base de données et la liste des dossiers demeure inchangée.
        </Text>
      </View>

      <View style={[styles.requirementBox, { borderLeftColor: '#10b981' }]}>
        <Text style={styles.reqTitle}>CA-03 : Association documentaire pérenne</Text>
        <Text style={styles.p}>
          <Text style={{ fontWeight: 'bold' }}>Étant donné</Text> un dossier créé avec 2 documents joints,{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Quand</Text> le dossier est rechargé via l'API GET /api/dossiers/:id,{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Alors</Text> le tableau documents contient la liste exacte des noms et tailles des fichiers sources associés.
        </Text>
      </View>

      <View style={styles.footer}>
        <Text>RecovAI — Document de Spécifications Fonctionnelles</Text>
        <Text>Page 7</Text>
      </View>
    </Page>

    {/* Page 8: Points Ouverts & Hypothèses */}
    <Page size="A4" style={styles.page}>
      <View style={styles.header}>
        <Text>RecovAI — Spécifications Fonctionnelles v1.0</Text>
        <Text>Section 10 : Points Ouverts & Validation Client</Text>
      </View>

      <Text style={styles.h1}>10. Points Ouverts & Hypothèses à Confirmer</Text>

      <Text style={styles.p}>
        En tant que Business Analyst, les points suivants sont explicitement soumis à votre arbitrage afin de calibrer les développements futurs :
      </Text>

      <View style={styles.hypothesisBox}>
        <Text style={{ fontWeight: 'bold', color: '#b45309' }}>H-01 : Volume maximum de documents par dossier</Text>
        <Text style={{ color: '#78350f', marginTop: 2 }}>
          <Text style={{ fontWeight: 'bold' }}>Hypothèse retenue :</Text> Limite fixée à 10 fichiers simultanés ou 25 Mo cumulés par téléversement pour préserver la latence réseau et les temps de réponse du modèle IA.{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Arbitrage attendu :</Text> Confirmer si des dossiers d'équipement lourd nécessitent l'extension à 50 Mo (ex: plans cadastraux, PV de constat d'huissier volumineux).
        </Text>
      </View>

      <View style={styles.hypothesisBox}>
        <Text style={{ fontWeight: 'bold', color: '#b45309' }}>H-02 : OCR sur documents manuscrits arabes / français</Text>
        <Text style={{ color: '#78350f', marginTop: 2 }}>
          <Text style={{ fontWeight: 'bold' }}>Hypothèse retenue :</Text> Le modèle Gemini 3.8 Flash prend en charge nativement le bilinguisme français/arabe pour les mentions tapuscrites et manuscrites semi-lisibles.{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Arbitrage attendu :</Text> Valider si des pièces rédigées exclusivement en arabe dialectal ou manuscrits anciens nécessitent un pré-traitement de rehaussement d'image.
        </Text>
      </View>

      <View style={styles.hypothesisBox}>
        <Text style={{ fontWeight: 'bold', color: '#b45309' }}>H-03 : Politique de conservation des pièces originales</Text>
        <Text style={{ color: '#78350f', marginTop: 2 }}>
          <Text style={{ fontWeight: 'bold' }}>Hypothèse retenue :</Text> Stockage sécurisé chiffré des pièces originales pendant toute la durée légale de prescription de la créance (15 ans en matière commerciale en Tunisie).{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Arbitrage attendu :</Text> Confirmer l'emplacement d'hébergement cible (cloud souverain certifié ou serveurs sur site / on-premise de l'institution).
        </Text>
      </View>

      <View style={styles.hypothesisBox}>
        <Text style={{ fontWeight: 'bold', color: '#b45309' }}>H-04 : Détection automatique des doublons de débiteur</Text>
        <Text style={{ color: '#78350f', marginTop: 2 }}>
          <Text style={{ fontWeight: 'bold' }}>Hypothèse retenue :</Text> Alerte non bloquante si le Matricule Fiscal ou CIN existe déjà sur un autre dossier du même portefeuille.{'\n'}
          <Text style={{ fontWeight: 'bold' }}>Arbitrage attendu :</Text> Confirmer si l'opérateur doit pouvoir fusionner les créances d'un même débiteur sous un compte maître unique (Vue Client 360).
        </Text>
      </View>

      <View style={{ marginTop: 24, padding: 12, backgroundColor: '#f1f5f9', borderRadius: 6 }}>
        <Text style={{ fontWeight: 'bold', fontSize: 10, color: '#0f172a', marginBottom: 4 }}>
          CONCLUSION DU BUSINESS ANALYST :
        </Text>
        <Text style={{ fontSize: 8.5, color: '#334155', textAlign: 'justify' }}>
          Ce document de spécifications fonctionnelles fournit une base contractuelle, non ambiguë et directement testable pour les équipes de développement frontend (React/Vite/Tailwind) et backend (Express/Gemini/PostgreSQL). Les critères d'acceptation formalisés permettent une qualification QA immédiate.
        </Text>
      </View>

      <View style={styles.footer}>
        <Text>RecovAI — Document de Spécifications Fonctionnelles</Text>
        <Text>Page 8</Text>
      </View>
    </Page>
  </Document>
);

// CLI execution to generate PDF to /public/specifications-fonctionnelles-recovai.pdf
async function main() {
  const outputDir = path.resolve(process.cwd(), 'public');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  const outputPath = path.join(outputDir, 'specifications-fonctionnelles-recovai.pdf');
  console.log('Rendering Functional Specification PDF to:', outputPath);
  await ReactPDF.renderToFile(<FunctionalSpecPdfDocument />, outputPath);
  console.log('PDF Successfully Generated at:', outputPath);
}

main().catch(err => {
  console.error('Error generating PDF:', err);
  process.exit(1);
});
