import { useState, useCallback, useEffect } from 'react';
import { useDropzone } from 'react-dropzone';
import {
  Upload, X, Loader2, Sparkles, FileText, Trash2, Plus,
  CheckCircle2, AlertTriangle, Building2, User,
  Shield, FileSpreadsheet, FileQuestion, ArrowLeft,
  FileCheck, Eye, Eraser, Check
} from 'lucide-react';
import { api } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { fileToText, ExtractedDossier } from '@/lib/file-extract';
import { cn } from '@/lib/utils';

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  initialTab?: 'ai' | 'manual';
};

const STATUSES = [
  { v: 'a_relancer', l: 'À relancer' },
  { v: 'en_relance', l: 'En relance' },
  { v: 'promesse_paiement', l: 'Promesse de paiement' },
  { v: 'partiellement_paye', l: 'Partiellement payé' },
  { v: 'paye', l: 'Payé' },
  { v: 'contentieux', l: 'Contentieux' },
];

const PORTFOLIOS = [
  'Amiable',
  'Contentieux',
  'Factoring',
  'Leasing',
  'Microfinance',
  'Commercial'
];

const CLIENT_TYPES = [
  { v: '', l: 'Non identifié' },
  { v: 'grande_entreprise', l: 'Grande Entreprise' },
  { v: 'pme', l: 'PME' },
  { v: 'professionnel', l: 'Professionnel / Indépendant' },
  { v: 'particulier', l: 'Particulier' }
];

const LEVELS = ['recouvreur', 'superviseur', 'directeur', 'comite', 'contentieux'];
const ASSIGNEES = ['Non assigné', 'Ahmed B.', 'Sami K.', 'Leila M.', 'Kamel Riahi', 'Sonia Ben Amor'];

const PRESET_PACKS = [
  {
    id: 'pack-stb-corporate',
    title: 'STB Bank — Prêt Équipement Corporate (PDF + Excel + Word)',
    subtitle: 'Contrat de prêt, tableau des impayés et mise en demeure d\'avocat',
    documents: [
      {
        name: 'STB_Contrat_Pret_Equipement_2023_889.pdf',
        type: 'application/pdf',
        size: 2450000,
        text: `CONTRAT D'OUVERTURE DE CRÉDIT ET DE PRÊT D'ÉQUIPEMENT INDUSTRIEL
Entre les soussignés : La Société Tunisienne de Banque (STB S.A.), Capital 775 365 930 TND, Agence Tunis-Belvédère.
Et la Société Maghrébine de Plasturgie S.A.R.L., RC Tunis B0112982020, Matricule Fiscal 1129820/P/A/M/000, représentée par M. Karim Mansour, gérant.
Siège social : Zone Industrielle Charguia II, 2035 Tunis. Tél : +216 71 840 220. Email : contact@plasturgie-maghreb.tn.
Montant du prêt consenti : 220 000 TND (Deux cent vingt mille dinars tunisiens).
Taux d'intérêt conventionnel : TMM + 3.25% l'an.
Garanties réelles : Hypothèque de 1er rang inscrite sur le Titre Foncier n° 45892 Tunis (valeur vénale estimée à 340 000 TND).
Caution personnelle et solidaire : M. Karim Mansour, titulaire de la CIN n° 04589211, cautionne personnellement et solidairement l'ensemble des engagements.
Clause de déchéance du terme : Tout retard de paiement supérieur à 30 jours rend immédiatement exigible la totalité du solde restant dû.
Attribution de compétence juridictionnelle : Tribunal de Première Instance de Tunis.`
      },
      {
        name: 'STB_Decompte_Impayes_Analytique.xlsx',
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: 380000,
        text: `FEUILLE COMPTABLE : SITUATION ANALYTIQUE DES CRÉANCES
Contrepartie : Ste Maghrébine de Plasturgie SARL
Principal échu impayé : 185 000.000 TND
Intérêts contractuels échus : 21 450.000 TND
Intérêts de retard et pénalités BCT : 6 250.000 TND
Frais de notification engagés : 2 100.000 TND
Total créance brute réclamée : 214 800.000 TND
Date premier impayé : 2024-03-15
Date échéance finale : 2024-09-30
Nombre de mensualités en souffrance : 6 mois (180 jours de retard)`
      },
      {
        name: 'Mise_En_Demeure_Cabinet_Zouari.docx',
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        size: 195000,
        text: `CABINET D'AVOCAT ME SAMI ZOUARI
Avocat à la Cour de Cassation, Barreau de Tunis
SOMMATION DE PAYER VALANT MISE EN DEMEURE FORMELLE (Art. 268 COC)
A l'attention de la Société Maghrébine de Plasturgie SARL et de sa caution solidaire M. Karim Mansour (CIN 04589211).
Par la présente, vous êtes mis en demeure de régler à notre cliente, la STB Bank, sous délai impératif de 15 jours, la somme principale de 214 800 TND.
À défaut, il sera déposé sans autre avis une requête en ordonnance d'injonction de payer auprès de Monsieur le Président du Tribunal de Première Instance de Tunis ainsi qu'un commandement aux fins de saisie immobilière.`
      }
    ]
  },
  {
    id: 'pack-tlf-leasing',
    title: 'Tunisie Leasing & Factoring — Crédit-Bail Matériel (PDF + Excel)',
    subtitle: 'Contrat leasing véhicules industriels & décompte des loyers',
    documents: [
      {
        name: 'TLF_Contrat_Credit_Bail_LSG_2024_108.pdf',
        type: 'application/pdf',
        size: 1920000,
        text: `CONTRAT DE CRÉDIT-BAIL MOBILIER - TUNISIE LEASING & FACTORING (TLF S.A.)
Preneur : Société Transport & Logistique Moderne S.A.R.L., RC Sfax B082341998, MF 0823419/K/A/M/000.
Siège : Route de Gabès Km 3, Sfax. Tél : +216 74 450 120. Email : direction@translog-moderne.tn.
Matériel objet du crédit-bail : 3 Tracteurs routiers Mercedes-Benz Actros 2042.
Valeur d'acquisition : 360 000 TND.
Durée du financement : 48 mois. Loyers mensuels : 8 950 TND.
Garantie : Gage sans dépossession inscrit sur le registre du commerce de Sfax.
Caution solidaire : M. Hichem Trabelsi (CIN 03982144).
Compétence : Tribunal de Première Instance de Sfax.`
      },
      {
        name: 'TLF_Decompte_Loyers_Impayes.xlsx',
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: 290000,
        text: `DÉCOMPTE FINANCIER TLF - DOSSIER LSG-2024-108
Débiteur : Ste Transport & Logistique Moderne SARL
Loyers impayés échus (8 mensualités) : 71 600.000 TND
Indemnité de résiliation conventionnelle anticipée : 95 000.000 TND
Pénalités moratoires de retard : 7 850.000 TND
Total exigible : 174 450.000 TND
Date premier défaut de paiement : 2024-02-10
Procédure : Résiliation de plein droit constatée, assignation en restitution en référé.`
      }
    ]
  }
];

interface UploadedFileItem {
  id: string;
  name: string;
  size: number;
  type: string;
  text?: string;
  base64?: string;
  mimeType?: string;
  status: 'ready' | 'reading' | 'error';
}

function normalizeDateInput(val?: string | null): string | null {
  if (!val || !val.trim()) return null;
  const s = val.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const fr = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (fr) return `${fr[3]}-${fr[2]}-${fr[1]}`;
  return null;
}

export default function NouveauDossierModal({ open, onClose, onCreated, initialTab = 'ai' }: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [tab, setTab] = useState<'ai' | 'manual'>(initialTab);
  const [aiStep, setAiStep] = useState<'upload' | 'verif'>('upload');
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFileItem[]>([]);
  const [isReadingFiles, setIsReadingFiles] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [humanEditedFields, setHumanEditedFields] = useState<Record<string, boolean>>({});
  const [previewDoc, setPreviewDoc] = useState<{ doc: UploadedFileItem; highlightTerm?: string } | null>(null);

  const [extractedForm, setExtractedForm] = useState<ExtractedDossier>({
    debtor_name: '',
    amount: 0,
    debtor_email: '',
    debtor_phone: '',
    due_date: '',
    overdue_date: '',
    delay_days: undefined,
    portfolio: 'Amiable',
    institution: '',
    branch: '',
    tax_id: '',
    client_type: '',
    address: '',
    city: '',
    principal_amount: undefined,
    interest_penalties: undefined,
    contract_ref: '',
    dossier_number: '',
    guarantees: '',
    guarantors: '',
    payment_history: '',
    judicial_status: '',
    lawyer_bailiff: '',
    court: '',
    case_number: '',
    notes: '',
    provenance: {},
    missing_critical_fields: [],
  });

  const [manualForm, setManualForm] = useState({
    debtor_name: '',
    tax_id: '',
    client_type: 'pme',
    debtor_email: '',
    debtor_phone: '+216 ',
    amount: 0,
    principal_amount: 0,
    interest_amount: 0,
    due_date: '',
    portfolio: 'Amiable',
    institution: user?.institution || '',
    branch: '',
    assigned_to: 'Non assigné',
    management_level: 'recouvreur',
    status: 'a_relancer',
    notes: '',
    guarantees: '',
    guarantors: '',
    judicial_status: '',
    court: '',
    lawyer_bailiff: ''
  });

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setAiStep('upload');
      setUploadedFiles([]);
      setPreviewDoc(null);
      setHumanEditedFields({});
      setEngineLabel(null);
    }
  }, [open, initialTab]);

  const updateExtractedField = <K extends keyof ExtractedDossier>(key: K, value: ExtractedDossier[K]) => {
    setExtractedForm(prev => ({ ...prev, [key]: value }));
    setHumanEditedFields(prev => ({ ...prev, [String(key)]: true }));
  };

  const clearExtractedField = (key: keyof ExtractedDossier, emptyVal: any = '') => {
    setExtractedForm(prev => {
      const nextProv = { ...(prev.provenance || {}) };
      delete nextProv[String(key)];
      return { ...prev, [key]: emptyVal, provenance: nextProv };
    });
    setHumanEditedFields(prev => ({ ...prev, [String(key)]: true }));
  };

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (!acceptedFiles || acceptedFiles.length === 0) return;
    setIsReadingFiles(true);

    const newFiles: UploadedFileItem[] = [];
    for (const file of acceptedFiles) {
      const item: UploadedFileItem = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        status: 'reading'
      };

      try {
        const result = await fileToText(file);
        item.text = result.text;
        item.base64 = result.base64;
        item.mimeType = result.mimeType || file.type;
        item.status = 'ready';
      } catch (err: any) {
        console.warn(`[fileToText] error reading ${file.name}:`, err?.message);
        item.text = `[Impossible d'extraire le texte localement : ${err?.message || 'format binaire'}]`;
        item.status = 'error';
      }

      newFiles.push(item);
    }

    setUploadedFiles(prev => [...prev, ...newFiles]);
    setIsReadingFiles(false);
    toast({
      title: `${newFiles.length} fichier(s) ajouté(s)`,
      description: 'Prêt pour l\'analyse intelligente par l\'IA.',
    });
  }, [toast]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    multiple: true,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      'application/vnd.ms-excel': ['.xls'],
      'text/csv': ['.csv'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'application/msword': ['.doc'],
      'image/png': ['.png'],
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/webp': ['.webp']
    }
  });

  const handleLoadPresetPack = (pack: typeof PRESET_PACKS[0]) => {
    const loadedDocs: UploadedFileItem[] = pack.documents.map((d, idx) => ({
      id: `preset-${pack.id}-${idx}`,
      name: d.name,
      size: d.size,
      type: d.type,
      text: d.text,
      status: 'ready'
    }));
    setUploadedFiles(loadedDocs);
    toast({
      title: `Pack chargé : ${pack.title}`,
      description: `${loadedDocs.length} pièces justificatives prêtes pour extraction IA.`
    });
  };

  const handleLaunchAiAnalysis = async () => {
    if (uploadedFiles.length === 0) {
      toast({
        title: 'Aucun document sélectionné',
        description: 'Veuillez importer au moins un document ou choisir un pack de démo.',
        variant: 'destructive'
      });
      return;
    }

    setAnalyzing(true);
    try {
      const payloadDocs = uploadedFiles.map(f => ({
        name: f.name,
        type: f.type,
        size: f.size,
        text: f.text || '',
        base64: f.base64,
        mimeType: f.mimeType
      }));

      const res: any = await api.dossiers.aiExtract({
        documents: payloadDocs,
        instruction: 'Extraction complète et rigoureuse sans aucune invention. Laisser null si absent.'
      });

      const extracted = res?.extracted || {};
      setEngineLabel(res?.engine || 'ia');
      setHumanEditedFields({});

      // Règle d'or : ne jamais inventer de valeurs par défaut absentes des pièces
      setExtractedForm({
        debtor_name: extracted.debtor_name || '',
        tax_id: extracted.tax_id || '',
        client_type: extracted.client_type || '',
        debtor_email: extracted.debtor_email || '',
        debtor_phone: extracted.debtor_phone || '',
        address: extracted.address || '',
        city: extracted.city || '',
        amount: typeof extracted.amount === 'number' && Number.isFinite(extracted.amount) ? extracted.amount : 0,
        principal_amount: typeof extracted.principal_amount === 'number' && Number.isFinite(extracted.principal_amount) ? extracted.principal_amount : undefined,
        interest_penalties: typeof extracted.interest_penalties === 'number' && Number.isFinite(extracted.interest_penalties) ? extracted.interest_penalties : undefined,
        due_date: extracted.due_date || '',
        overdue_date: extracted.overdue_date || '',
        delay_days: typeof extracted.delay_days === 'number' && Number.isFinite(extracted.delay_days) ? extracted.delay_days : undefined,
        portfolio: extracted.portfolio || 'Amiable',
        institution: extracted.institution || user?.institution || '',
        branch: extracted.branch || '',
        contract_ref: extracted.contract_ref || '',
        dossier_number: extracted.dossier_number || '',
        guarantees: extracted.guarantees || '',
        guarantors: extracted.guarantors || '',
        payment_history: extracted.payment_history || '',
        judicial_status: extracted.judicial_status || '',
        lawyer_bailiff: extracted.lawyer_bailiff || '',
        court: extracted.court || '',
        case_number: extracted.case_number || '',
        notes: extracted.notes || '',
        provenance: extracted.provenance || {},
        missing_critical_fields: extracted.missing_critical_fields || [],
        source_documents: uploadedFiles.map(f => ({ name: f.name, size: f.size, type: f.type }))
      });

      setAiStep('verif');
      toast({
        title: 'Analyse IA terminée',
        description: 'Données extraites — vérification humaine obligatoire avant création.'
      });
    } catch (err: any) {
      console.error('[AI Extract Error]', err);
      toast({
        title: 'Erreur lors de l\'analyse IA',
        description: err?.message || 'Impossible d\'analyser les documents.',
        variant: 'destructive'
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleOpenSourcePreview = (docName: string, highlightTerm?: string) => {
    const found = uploadedFiles.find(f => f.name === docName)
      || uploadedFiles.find(f => docName && f.name.toLowerCase().includes(docName.toLowerCase()))
      || uploadedFiles[0];
    if (found) {
      setPreviewDoc({ doc: found, highlightTerm });
    } else {
      toast({ title: 'Document source introuvable', description: `Fichier ${docName} non disponible en mémoire.`, variant: 'destructive' });
    }
  };

  const handleValidateAndCreate = async () => {
    if (!extractedForm.debtor_name || !extractedForm.debtor_name.trim()) {
      toast({
        title: 'Nom du débiteur requis',
        description: 'Veuillez saisir ou confirmer l\'identité du débiteur.',
        variant: 'destructive'
      });
      return;
    }

    if (Number(extractedForm.amount) <= 0) {
      toast({
        title: 'Montant de créance requis',
        description: 'Veuillez renseigner un montant de créance supérieur à 0 TND.',
        variant: 'destructive'
      });
      return;
    }

    const emailCandidate = (extractedForm.debtor_email || '').trim();
    if (emailCandidate && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCandidate)) {
      toast({
        title: 'Format email invalide',
        description: 'Corrigez ou effacez l\'adresse email avant de valider.',
        variant: 'destructive'
      });
      return;
    }

    setSaving(true);
    try {
      const year = new Date().getFullYear();
      const code = `RCV-${year}-${Math.floor(1000 + Math.random() * 9000)}`;

      const payload = {
        client_code: code,
        debtor_name: extractedForm.debtor_name.trim(),
        tax_id: extractedForm.tax_id?.trim() || null,
        client_type: extractedForm.client_type || null,
        debtor_email: emailCandidate || null,
        debtor_phone: extractedForm.debtor_phone?.trim() || null,
        address: extractedForm.address?.trim() || null,
        city: extractedForm.city?.trim() || null,
        amount: Number(extractedForm.amount),
        principal_amount: extractedForm.principal_amount !== undefined && extractedForm.principal_amount > 0 ? Number(extractedForm.principal_amount) : null,
        interest_amount: extractedForm.interest_penalties !== undefined && extractedForm.interest_penalties >= 0 ? Number(extractedForm.interest_penalties) : null,
        due_date: normalizeDateInput(extractedForm.due_date),
        overdue_date: normalizeDateInput(extractedForm.overdue_date),
        delay_days: typeof extractedForm.delay_days === 'number' && Number.isFinite(extractedForm.delay_days) ? extractedForm.delay_days : 0,
        portfolio: extractedForm.portfolio || 'Amiable',
        institution: extractedForm.institution?.trim() || null,
        branch: extractedForm.branch?.trim() || null,
        contract_ref: extractedForm.contract_ref?.trim() || null,
        dossier_number: extractedForm.dossier_number?.trim() || null,
        guarantees: extractedForm.guarantees?.trim() || null,
        guarantors: extractedForm.guarantors?.trim() || null,
        payment_history: extractedForm.payment_history?.trim() || null,
        judicial_status: extractedForm.judicial_status?.trim() || null,
        lawyer_bailiff: extractedForm.lawyer_bailiff?.trim() || null,
        court: extractedForm.court?.trim() || null,
        case_number: extractedForm.case_number?.trim() || null,
        notes: extractedForm.notes?.trim() || '',
        assigned_to: 'Non assigné',
        management_level: 'recouvreur',
        status: extractedForm.judicial_status?.trim() ? 'contentieux' : 'a_relancer',
        documents: uploadedFiles.map(f => ({
          name: f.name,
          size: f.size,
          type: f.type,
          previewSnippet: (f.text || '').slice(0, 1500)
        })),
        extracted_metadata: {
          engine: engineLabel,
          provenance: extractedForm.provenance,
          humanEditedFields,
          extracted_at: new Date().toISOString(),
          validated_by: user?.email || 'user'
        }
      };

      await api.dossiers.create(payload);

      toast({
        title: 'Dossier créé avec succès !',
        description: `Dossier ${code} (${payload.debtor_name}) enregistré dans le portefeuille.`,
      });

      onCreated();
      onClose();
    } catch (err: any) {
      console.error('[Create Dossier Error]', err);
      toast({
        title: 'Erreur d\'enregistrement',
        description: err?.message || 'Impossible de sauvegarder le dossier.',
        variant: 'destructive'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleManualSave = async () => {
    if (!manualForm.debtor_name || !manualForm.debtor_name.trim()) {
      toast({ title: 'Nom du débiteur requis', variant: 'destructive' });
      return;
    }
    if (Number(manualForm.amount) <= 0) {
      toast({ title: 'Montant supérieur à 0 requis', variant: 'destructive' });
      return;
    }

    setSaving(true);
    try {
      const year = new Date().getFullYear();
      const code = `RCV-${year}-${Math.floor(1000 + Math.random() * 9000)}`;

      await api.dossiers.create({
        client_code: code,
        debtor_name: manualForm.debtor_name.trim(),
        tax_id: manualForm.tax_id || null,
        client_type: manualForm.client_type,
        debtor_email: manualForm.debtor_email || null,
        debtor_phone: manualForm.debtor_phone || null,
        amount: Number(manualForm.amount),
        principal_amount: manualForm.principal_amount ? Number(manualForm.principal_amount) : null,
        interest_amount: manualForm.interest_amount ? Number(manualForm.interest_amount) : null,
        due_date: normalizeDateInput(manualForm.due_date),
        portfolio: manualForm.portfolio,
        institution: manualForm.institution || null,
        branch: manualForm.branch || null,
        assigned_to: manualForm.assigned_to,
        management_level: manualForm.management_level,
        status: manualForm.status,
        notes: manualForm.notes,
        guarantees: manualForm.guarantees || null,
        guarantors: manualForm.guarantors || null,
        judicial_status: manualForm.judicial_status || null,
        court: manualForm.court || null,
        lawyer_bailiff: manualForm.lawyer_bailiff || null,
        documents: []
      });

      toast({
        title: 'Dossier créé',
        description: `Dossier ${code} créé avec succès.`
      });

      onCreated();
      onClose();
    } catch (err: any) {
      toast({
        title: 'Erreur',
        description: err?.message || 'Création impossible',
        variant: 'destructive'
      });
    } finally {
      setSaving(false);
    }
  };

  // Interactive provenance + clear badge separating AI proposition vs Human verified vs Missing
  const renderFieldStatus = (fieldKey: keyof ExtractedDossier, currentValue: unknown) => {
    const prov = extractedForm.provenance?.[String(fieldKey)];
    const edited = humanEditedFields[String(fieldKey)];
    const isEmpty = currentValue === null || currentValue === undefined || currentValue === '' || currentValue === 0;

    return (
      <div className="flex items-center gap-1.5 flex-wrap">
        {prov && !edited && (
          <button
            type="button"
            onClick={() => handleOpenSourcePreview(prov.sourceDoc, String(currentValue || ''))}
            title={`Consulter le document source : ${prov.sourceDoc}`}
            className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-violet-500/10 text-violet-700 dark:text-violet-300 font-mono font-medium border border-violet-500/25 hover:bg-violet-500/20 transition cursor-pointer"
          >
            <Sparkles size={10} />
            <span className="max-w-[140px] truncate">{prov.sourceDoc}</span>
            <span>({prov.confidence}%)</span>
            <Eye size={10} className="ml-0.5" />
          </button>
        )}
        {edited && (
          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold border border-emerald-500/25">
            <Check size={10} /> Vérifié
          </span>
        )}
        {!prov && !edited && isEmpty && (
          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold border border-amber-500/25">
            Non identifié
          </span>
        )}
        {!isEmpty && (
          <button
            type="button"
            onClick={() => clearExtractedField(fieldKey, typeof currentValue === 'number' ? 0 : '')}
            title="Effacer cette valeur"
            className="p-0.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition cursor-pointer"
          >
            <Eraser size={11} />
          </button>
        )}
      </div>
    );
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 sm:p-6" onClick={onClose}>
      <div
        className="bg-card border border-border rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-foreground animate-in fade-in-0 zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-card/60 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[hsl(var(--crimson))]/10 border border-[hsl(var(--crimson))]/20 flex items-center justify-center text-[hsl(var(--crimson))]">
              <Sparkles size={20} />
            </div>
            <div>
              <h2 className="text-xl font-bold font-serif-display text-foreground tracking-tight">
                Nouveau dossier de recouvrement
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Constituez un dossier complet via analyse automatisée de documents ou saisie manuelle.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 hover:bg-muted rounded-xl text-muted-foreground hover:text-foreground transition cursor-pointer"
          >
            <X size={19} />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex border-b border-border px-6 bg-muted/30">
          <button
            onClick={() => { setTab('ai'); setAiStep('upload'); setPreviewDoc(null); }}
            className={cn(
              "flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition cursor-pointer",
              tab === 'ai'
                ? "border-[hsl(var(--crimson))] text-[hsl(var(--crimson))]"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <Sparkles size={14} className={tab === 'ai' ? "text-[hsl(var(--crimson))]" : ""} />
            Ajouter dossier via IA
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[hsl(var(--crimson))]/10 text-[hsl(var(--crimson))] border border-[hsl(var(--crimson))]/20">
              Recommandé
            </span>
          </button>

          <button
            onClick={() => { setTab('manual'); setPreviewDoc(null); }}
            className={cn(
              "flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition cursor-pointer",
              tab === 'manual'
                ? "border-[hsl(var(--crimson))] text-[hsl(var(--crimson))]"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <Building2 size={14} />
            Saisie manuelle
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {tab === 'ai' && aiStep === 'upload' && (
            <div className="space-y-6">
              {/* Dropzone */}
              <div
                {...getRootProps()}
                className={cn(
                  "border-2 border-dashed rounded-2xl p-8 sm:p-10 text-center cursor-pointer transition-all duration-200",
                  isDragActive
                    ? "border-[hsl(var(--crimson))] bg-[hsl(var(--crimson))]/5 scale-[0.99]"
                    : "border-border hover:border-[hsl(var(--crimson))]/50 bg-muted/20 hover:bg-muted/40"
                )}
              >
                <input {...getInputProps()} />
                <div className="flex flex-col items-center gap-3">
                  <div className="w-16 h-16 rounded-2xl bg-[hsl(var(--crimson))]/10 border border-[hsl(var(--crimson))]/20 flex items-center justify-center text-[hsl(var(--crimson))] shadow-sm">
                    {isReadingFiles ? <Loader2 size={28} className="animate-spin" /> : <Upload size={28} />}
                  </div>
                  <div>
                    <p className="text-base font-bold text-foreground">
                      Glissez vos pièces justificatives ici ou <span className="text-[hsl(var(--crimson))] underline underline-offset-4">parcourez vos fichiers</span>
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Formats supportés : <strong>PDF, Word (.docx), Excel (.xlsx, .csv), Scans et Images (JPG, PNG)</strong>
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 text-xs font-medium border border-emerald-500/20 mt-1">
                    <CheckCircle2 size={13} />
                    Import multiple : chargez l'ensemble des pièces d'un dossier en une seule fois
                  </div>
                </div>
              </div>

              {/* Uploaded Files List */}
              {uploadedFiles.length > 0 && (
                <div className="space-y-3 bg-muted/30 border border-border rounded-xl p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground flex items-center gap-2">
                      <FileText size={15} className="text-[hsl(var(--crimson))]" />
                      {uploadedFiles.length} document(s) prêt(s) pour analyse
                    </span>
                    <button
                      onClick={() => setUploadedFiles([])}
                      className="text-[11px] text-destructive hover:underline cursor-pointer"
                    >
                      Tout effacer
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                    {uploadedFiles.map(file => (
                      <div key={file.id} className="flex items-center justify-between p-2.5 bg-card rounded-lg border border-border text-xs">
                        <div className="flex items-center gap-2 overflow-hidden">
                          {file.name.endsWith('.pdf') ? (
                            <FileText size={16} className="text-red-500 flex-shrink-0" />
                          ) : file.name.endsWith('.xlsx') || file.name.endsWith('.csv') ? (
                            <FileSpreadsheet size={16} className="text-emerald-500 flex-shrink-0" />
                          ) : (
                            <FileCheck size={16} className="text-blue-500 flex-shrink-0" />
                          )}
                          <div className="truncate">
                            <p className="font-semibold truncate text-foreground">{file.name}</p>
                            <p className="text-[10px] text-muted-foreground font-mono">{(file.size / 1024).toFixed(1)} Ko</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc({ doc: file })}
                            title="Aperçu du document"
                            className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setUploadedFiles(uploadedFiles.filter(f => f.id !== file.id))}
                            title="Retirer ce fichier"
                            className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-destructive cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Preset Sample Packs */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <Sparkles size={14} className="text-amber-500" />
                  Ou essayez immédiatement avec un pack de test préconfiguré :
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {PRESET_PACKS.map(pack => (
                    <div
                      key={pack.id}
                      onClick={() => handleLoadPresetPack(pack)}
                      className="p-3.5 rounded-xl border border-border bg-card hover:border-[hsl(var(--crimson))]/40 hover:bg-muted/30 transition cursor-pointer flex flex-col justify-between"
                    >
                      <div>
                        <p className="text-xs font-bold text-foreground">{pack.title}</p>
                        <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{pack.subtitle}</p>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-[11px] text-[hsl(var(--crimson))] font-bold">
                        <span>{pack.documents.length} pièces incluses</span>
                        <span className="underline underline-offset-2">Charger ce pack →</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Action Button */}
              <div className="flex justify-end gap-3 pt-4 border-t border-border">
                <button
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-muted text-muted-foreground transition cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  onClick={handleLaunchAiAnalysis}
                  disabled={analyzing || isReadingFiles || uploadedFiles.length === 0}
                  className="px-6 py-2.5 rounded-xl text-xs font-bold bg-[#c51f33] hover:bg-[#a8192b] text-white shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {analyzing ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      Analyse des pièces par l'IA en cours...
                    </>
                  ) : (
                    <>
                      <Sparkles size={15} />
                      Lancer l'analyse IA ({uploadedFiles.length} doc{uploadedFiles.length > 1 ? 's' : ''})
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {tab === 'ai' && aiStep === 'verif' && (
            <div className="space-y-6">
              {/* Mandatory Human Verification Banner */}
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <AlertTriangle size={20} className="text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-wider">
                        Données extraites par l'IA – Vérification requise
                      </h4>
                      <p className="text-xs mt-1 text-muted-foreground">
                        Contrôlez impérativement chaque proposition IA (badges violets) avant la création définitive. Cliquez sur un badge source pour consulter le document justificatif correspondant, ou sur la gomme pour supprimer une donnée erronée.
                      </p>
                    </div>
                  </div>
                  {engineLabel && (
                    <span className="text-[10px] font-mono px-2 py-1 rounded-md bg-card border border-border text-muted-foreground whitespace-nowrap">
                      Moteur : {engineLabel}
                    </span>
                  )}
                </div>
              </div>

              {/* Missing critical fields alert */}
              {extractedForm.missing_critical_fields && extractedForm.missing_critical_fields.length > 0 && (
                <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-xs">
                  <span className="font-bold text-destructive flex items-center gap-1.5 mb-1.5">
                    <FileQuestion size={14} />
                    Champs importants non identifiés dans les pièces (vérification humaine requise) :
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {extractedForm.missing_critical_fields.map((field, idx) => (
                      <span key={idx} className="px-2 py-0.5 rounded-md bg-destructive/15 text-destructive font-mono text-[11px]">
                        • {field}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Source Document Viewer Panel when active */}
              {previewDoc && (
                <div className="rounded-xl border-2 border-violet-500/40 bg-card shadow-lg overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-2.5 bg-violet-500/10 border-b border-violet-500/20">
                    <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                      <Eye size={15} className="text-violet-600" />
                      Consultation du document source : <span className="font-mono text-violet-700 dark:text-violet-300">{previewDoc.doc.name}</span>
                      {previewDoc.highlightTerm && previewDoc.highlightTerm.trim().length > 1 && (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-800 dark:text-amber-200 font-mono">
                          Valeur extraite : {previewDoc.highlightTerm}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(null)}
                      className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div className="p-4 max-h-60 overflow-y-auto bg-muted/20">
                    {previewDoc.doc.base64 && previewDoc.doc.mimeType?.startsWith('image/') ? (
                      <img
                        src={`data:${previewDoc.doc.mimeType};base64,${previewDoc.doc.base64}`}
                        alt={previewDoc.doc.name}
                        className="max-h-52 mx-auto rounded-lg border border-border object-contain"
                      />
                    ) : (
                      <pre className="text-xs font-mono whitespace-pre-wrap text-foreground leading-relaxed">
                        {previewDoc.doc.text || 'Aucun aperçu textuel disponible pour ce document.'}
                      </pre>
                    )}
                  </div>
                </div>
              )}

              {/* Section 1: Débiteur & Coordonnées */}
              <div className="space-y-4 bg-muted/20 border border-border rounded-xl p-4">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-2">
                    <User size={15} className="text-[hsl(var(--crimson))]" />
                    1. Identité & Coordonnées du Débiteur
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1 gap-2">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Nom / Raison Sociale *
                      </label>
                      {renderFieldStatus('debtor_name', extractedForm.debtor_name)}
                    </div>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[hsl(var(--crimson))]/30 focus:border-[hsl(var(--crimson))]"
                      placeholder="Non identifié — saisir la raison sociale"
                      value={extractedForm.debtor_name}
                      onChange={(e) => updateExtractedField('debtor_name', e.target.value)}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1 gap-2">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Matricule Fiscal / CIN / RC
                      </label>
                      {renderFieldStatus('tax_id', extractedForm.tax_id)}
                    </div>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[hsl(var(--crimson))]/30"
                      placeholder="Non identifié"
                      value={extractedForm.tax_id || ''}
                      onChange={(e) => updateExtractedField('tax_id', e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Type de Client
                    </label>
                    <select
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[hsl(var(--crimson))]/30"
                      value={extractedForm.client_type || ''}
                      onChange={(e) => updateExtractedField('client_type', e.target.value)}
                    >
                      {CLIENT_TYPES.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Téléphone Débiteur
                      </label>
                      {renderFieldStatus('debtor_phone', extractedForm.debtor_phone)}
                    </div>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-mono"
                      placeholder="Non identifié"
                      value={extractedForm.debtor_phone || ''}
                      onChange={(e) => updateExtractedField('debtor_phone', e.target.value)}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Email Contact
                      </label>
                      {renderFieldStatus('debtor_email', extractedForm.debtor_email)}
                    </div>
                    <input
                      type="email"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                      placeholder="Non identifié"
                      value={extractedForm.debtor_email || ''}
                      onChange={(e) => updateExtractedField('debtor_email', e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2">
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Adresse / Siège Social
                      </label>
                      {renderFieldStatus('address', extractedForm.address)}
                    </div>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                      placeholder="Non identifié"
                      value={extractedForm.address || ''}
                      onChange={(e) => updateExtractedField('address', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Ville
                    </label>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                      placeholder="Non identifié"
                      value={extractedForm.city || ''}
                      onChange={(e) => updateExtractedField('city', e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Créance & Éléments Financiers */}
              <div className="space-y-4 bg-muted/20 border border-border rounded-xl p-4">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-2">
                    <Building2 size={15} className="text-emerald-600" />
                    2. Créance & Éléments Financiers
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Montant Total Créance (TND) *
                      </label>
                      {renderFieldStatus('amount', extractedForm.amount)}
                    </div>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-sm font-mono font-bold text-emerald-600 focus:outline-none focus:ring-2 focus:ring-[hsl(var(--crimson))]/30"
                      value={extractedForm.amount}
                      onChange={(e) => updateExtractedField('amount', Number(e.target.value))}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Principal Dû (TND)
                      </label>
                      {renderFieldStatus('principal_amount', extractedForm.principal_amount)}
                    </div>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-mono"
                      placeholder="Non identifié"
                      value={extractedForm.principal_amount ?? ''}
                      onChange={(e) => updateExtractedField('principal_amount', e.target.value === '' ? undefined : Number(e.target.value))}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Intérêts / Pénalités (TND)
                      </label>
                      {renderFieldStatus('interest_penalties', extractedForm.interest_penalties)}
                    </div>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-mono"
                      placeholder="Non identifié"
                      value={extractedForm.interest_penalties ?? ''}
                      onChange={(e) => updateExtractedField('interest_penalties', e.target.value === '' ? undefined : Number(e.target.value))}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Date d'échéance principale
                      </label>
                      {renderFieldStatus('due_date', extractedForm.due_date)}
                    </div>
                    <input
                      type="date"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-mono"
                      value={extractedForm.due_date || ''}
                      onChange={(e) => updateExtractedField('due_date', e.target.value)}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Date du 1er impayé
                      </label>
                      {renderFieldStatus('overdue_date', extractedForm.overdue_date)}
                    </div>
                    <input
                      type="date"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-mono"
                      value={extractedForm.overdue_date || ''}
                      onChange={(e) => updateExtractedField('overdue_date', e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Référence Contrat / Dossier
                    </label>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-mono"
                      placeholder="Non identifié"
                      value={extractedForm.contract_ref || ''}
                      onChange={(e) => updateExtractedField('contract_ref', e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Portefeuille / Type de crédit
                    </label>
                    <select
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-medium"
                      value={extractedForm.portfolio || 'Amiable'}
                      onChange={(e) => updateExtractedField('portfolio', e.target.value)}
                    >
                      {PORTFOLIOS.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Institution Bancaire
                      </label>
                      {renderFieldStatus('institution', extractedForm.institution)}
                    </div>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-semibold"
                      placeholder="Non identifié"
                      value={extractedForm.institution || ''}
                      onChange={(e) => updateExtractedField('institution', e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Agence / Succursale
                    </label>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                      placeholder="Non identifié"
                      value={extractedForm.branch || ''}
                      onChange={(e) => updateExtractedField('branch', e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Garanties, Cautions & Procédures Judiciaires */}
              <div className="space-y-4 bg-muted/20 border border-border rounded-xl p-4">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-2">
                    <Shield size={15} className="text-blue-600" />
                    3. Garanties, Cautions & Statut Judiciaire
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Garanties Réelles (Hypothèques, Gages, Titre Foncier)
                      </label>
                      {renderFieldStatus('guarantees', extractedForm.guarantees)}
                    </div>
                    <textarea
                      rows={2}
                      className="w-full px-3.5 py-2 rounded-xl bg-card border border-border text-xs resize-none"
                      placeholder="Non identifié"
                      value={extractedForm.guarantees || ''}
                      onChange={(e) => updateExtractedField('guarantees', e.target.value)}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        Cautions Personnelles & Solidaires (Garants, CIN)
                      </label>
                      {renderFieldStatus('guarantors', extractedForm.guarantors)}
                    </div>
                    <textarea
                      rows={2}
                      className="w-full px-3.5 py-2 rounded-xl bg-card border border-border text-xs resize-none"
                      placeholder="Non identifié"
                      value={extractedForm.guarantors || ''}
                      onChange={(e) => updateExtractedField('guarantors', e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      État de la Procédure
                    </label>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                      placeholder="Non identifié"
                      value={extractedForm.judicial_status || ''}
                      onChange={(e) => updateExtractedField('judicial_status', e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Avocat / Huissier
                    </label>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                      placeholder="Non identifié"
                      value={extractedForm.lawyer_bailiff || ''}
                      onChange={(e) => updateExtractedField('lawyer_bailiff', e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Tribunal Compétent
                    </label>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                      placeholder="Non identifié"
                      value={extractedForm.court || ''}
                      onChange={(e) => updateExtractedField('court', e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Numéro d'affaire
                    </label>
                    <input
                      type="text"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-mono"
                      placeholder="Non identifié"
                      value={extractedForm.case_number || ''}
                      onChange={(e) => updateExtractedField('case_number', e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Synthèse & Notes du dossier
                  </label>
                  <textarea
                    rows={2}
                    className="w-full px-3.5 py-2 rounded-xl bg-card border border-border text-xs resize-none"
                    placeholder="Synthèse des faits constatés dans les pièces..."
                    value={extractedForm.notes || ''}
                    onChange={(e) => updateExtractedField('notes', e.target.value)}
                  />
                </div>
              </div>

              {/* Associated Source Documents (clickable to inspect) */}
              <div className="bg-muted/30 border border-border rounded-xl p-3.5 text-xs">
                <span className="font-bold text-foreground flex items-center gap-1.5 mb-2">
                  <FileText size={14} className="text-[hsl(var(--crimson))]" />
                  Documents sources associés (cliquez pour consulter le contenu) :
                </span>
                <div className="flex flex-wrap gap-2">
                  {uploadedFiles.map((doc) => (
                    <button
                      type="button"
                      key={doc.id}
                      onClick={() => setPreviewDoc({ doc })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-card border border-border hover:border-violet-500/50 text-[11px] font-mono transition cursor-pointer"
                    >
                      <CheckCircle2 size={12} className="text-emerald-500" />
                      <span>{doc.name}</span>
                      <Eye size={12} className="text-violet-500 ml-1" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Verification Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={() => { setAiStep('upload'); setPreviewDoc(null); }}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-muted text-muted-foreground transition flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft size={14} />
                  Recommencer / Modifier les pièces
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-muted text-muted-foreground transition cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleValidateAndCreate}
                    disabled={saving}
                    className="px-6 py-2.5 rounded-xl text-xs font-bold bg-[#c51f33] hover:bg-[#a8192b] text-white shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {saving ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        Création du dossier en cours...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={15} />
                        Valider et créer le dossier
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'manual' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Nom du Débiteur *
                  </label>
                  <input
                    type="text"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[hsl(var(--crimson))]/30"
                    placeholder="Ex: Société Alpha SARL"
                    value={manualForm.debtor_name}
                    onChange={(e) => setManualForm({ ...manualForm, debtor_name: e.target.value })}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Matricule Fiscal / CIN
                  </label>
                  <input
                    type="text"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-sm font-mono"
                    placeholder="1234567/A/M/000"
                    value={manualForm.tax_id}
                    onChange={(e) => setManualForm({ ...manualForm, tax_id: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Montant de la créance (TND) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-sm font-mono font-bold text-emerald-600"
                    value={manualForm.amount}
                    onChange={(e) => setManualForm({ ...manualForm, amount: Number(e.target.value) })}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Téléphone
                  </label>
                  <input
                    type="text"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-mono"
                    value={manualForm.debtor_phone}
                    onChange={(e) => setManualForm({ ...manualForm, debtor_phone: e.target.value })}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                    placeholder="contact@exemple.tn"
                    value={manualForm.debtor_email}
                    onChange={(e) => setManualForm({ ...manualForm, debtor_email: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Date d'échéance
                  </label>
                  <input
                    type="date"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-mono"
                    value={manualForm.due_date}
                    onChange={(e) => setManualForm({ ...manualForm, due_date: e.target.value })}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Portefeuille
                  </label>
                  <select
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs font-medium"
                    value={manualForm.portfolio}
                    onChange={(e) => setManualForm({ ...manualForm, portfolio: e.target.value })}
                  >
                    {PORTFOLIOS.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Institution Créancière
                  </label>
                  <input
                    type="text"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                    value={manualForm.institution}
                    onChange={(e) => setManualForm({ ...manualForm, institution: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Assigné à
                  </label>
                  <select
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                    value={manualForm.assigned_to}
                    onChange={(e) => setManualForm({ ...manualForm, assigned_to: e.target.value })}
                  >
                    {ASSIGNEES.map(a => <option key={a} value={a}>{a}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Niveau de gestion
                  </label>
                  <select
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                    value={manualForm.management_level}
                    onChange={(e) => setManualForm({ ...manualForm, management_level: e.target.value })}
                  >
                    {LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Statut initial
                  </label>
                  <select
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-xs"
                    value={manualForm.status}
                    onChange={(e) => setManualForm({ ...manualForm, status: e.target.value })}
                  >
                    {STATUSES.map(s => <option key={s.v} value={s.v}>{s.l}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                  Notes & Observations
                </label>
                <textarea
                  rows={2}
                  className="w-full px-3.5 py-2 rounded-xl bg-card border border-border text-xs resize-none"
                  placeholder="Informations complémentaires sur le dossier..."
                  value={manualForm.notes}
                  onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-border">
                <button
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-muted text-muted-foreground transition cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  onClick={handleManualSave}
                  disabled={saving}
                  className="px-6 py-2.5 rounded-xl text-xs font-bold bg-[#c51f33] hover:bg-[#a8192b] text-white shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {saving && <Loader2 size={15} className="animate-spin" />}
                  Créer le dossier
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
