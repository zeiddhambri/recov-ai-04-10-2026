import { useState, useEffect, useMemo, useCallback } from 'react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { mockScenarios, RelanceScenario } from '@/lib/relance';
import {
  Zap, Send, ShieldCheck, Sparkles, Clock, CheckCircle2, XCircle,
  MessageSquare, Mail, Phone, FileWarning, Search, Loader2, Lock,
  Sliders, Check, AlertTriangle, BarChart3, Pause, Play
} from 'lucide-react';
import { Link } from 'react-router-dom';

type RelanceTab = 'queue' | 'copilot' | 'sequences' | 'performance';

const canalLabels: Record<string, { label: string; icon: any; color: string }> = {
  sms: { label: 'SMS', icon: MessageSquare, color: 'text-sky-600 dark:text-sky-300 bg-sky-500/15 border-sky-500/30' },
  email: { label: 'Email', icon: Mail, color: 'text-violet-600 dark:text-violet-300 bg-violet-500/15 border-violet-500/30' },
  whatsapp: { label: 'WhatsApp', icon: Send, color: 'text-emerald-600 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/30' },
  appel: { label: 'Appel', icon: Phone, color: 'text-blue-600 dark:text-blue-300 bg-blue-500/15 border-blue-500/30' },
  lettre: { label: 'Mise en demeure', icon: FileWarning, color: 'text-rose-600 dark:text-rose-300 bg-rose-500/15 border-rose-500/30' },
};

export default function Relances() {
  const [activeTab, setActiveTab] = useState<RelanceTab>('queue');
  const [queue, setQueue] = useState<any[]>([]);
  const [dossiers, setDossiers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [scenarios, setScenarios] = useState<RelanceScenario[]>(mockScenarios);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Human Queue Edit State
  const [editedBodies, setEditedBodies] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Copilot Composer State
  const [selectedDossierId, setSelectedDossierId] = useState('');
  const [channel, setChannel] = useState<'sms' | 'email' | 'whatsapp' | 'appel' | 'lettre'>('email');
  const [segment, setSegment] = useState<'amiable_leger' | 'ferme' | 'precontentieux'>('amiable_leger');
  const [behavioralProfile, setBehavioralProfile] = useState('reactif_negociation');
  const [factualTokens, setFactualTokens] = useState<any>(null);
  const [aiDraftBody, setAiDraftBody] = useState('');
  const [aiEngine, setAiEngine] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [enforceLegalHours, setEnforceLegalHours] = useState(false);
  const [sending, setSending] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, dRes, lRes] = await Promise.all([
        api.recouvrement.getRelanceQueue(),
        api.dossiers.getAll(),
        api.relances.getAll(),
      ]);
      const qData = qRes.data || [];
      setQueue(qData);
      const bodies: Record<string, string> = {};
      for (const item of qData) bodies[item.id] = item.aiDraft || '';
      setEditedBodies(bodies);

      const dList = dRes.data || [];
      setDossiers(dList);
      setSelectedDossierId((prev) => {
        if (prev && dList.some((d: any) => String(d.id) === prev)) return prev;
        const firstEligible = dList.find((d: any) => d.status !== 'paye') || dList[0];
        return firstEligible ? String(firstEligible.id) : '';
      });
      setLogs(lRes.data || []);
    } catch (e: any) {
      toast({ title: 'Erreur chargement relances', description: e?.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const pendingQueue = useMemo(() => queue.filter((q) => q.status === 'pending_human_validation'), [queue]);

  const handleGenerateCopilot = async () => {
    if (!selectedDossierId) return;
    setGeneratingAi(true);
    try {
      const res = await api.recouvrement.draftRelanceAi({
        dossierId: selectedDossierId,
        channel,
        segment,
        behavioralProfile,
      });
      setFactualTokens(res.factualTokens);
      setAiDraftBody(res.aiBody);
      setAiEngine(res.engine);
    } catch (e: any) {
      toast({ title: 'Erreur Copilote IA', description: e?.message, variant: 'destructive' });
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleSendCopilot = async () => {
    if (!selectedDossierId || !aiDraftBody.trim()) return;
    setSending(true);
    try {
      const prefix = factualTokens
        ? `Réf. ${factualTokens.contractRef} · ${factualTokens.debtorName} · Solde : ${factualTokens.amountDue} · Échéance : ${factualTokens.dueDate}\n\n`
        : '';
      await api.relances.send({
        dossierId: selectedDossierId,
        channel,
        customMessage: `${prefix}${aiDraftBody}`,
        ...(enforceLegalHours ? { enforceLegalHours: true } : {}),
      } as any);
      toast({ title: 'Relance validée & envoyée', description: 'Message transmis avec preuve horodatée et contrôle anti-harcèlement.' });
      await loadAll();
    } catch (e: any) {
      toast({ title: 'Blocage conformité / workflow', description: e?.message, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  const handleApproveQueue = async (id: string) => {
    setProcessingId(id);
    try {
      await api.recouvrement.approveQueuedRelance(id, editedBodies[id]);
      toast({ title: 'Relance approuvée et envoyée', description: 'Validation humaine journalisée.' });
      await loadAll();
    } catch (e: any) {
      toast({ title: 'Envoi bloqué', description: e?.message, variant: 'destructive' });
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectQueue = async (id: string) => {
    setProcessingId(id);
    try {
      await api.recouvrement.rejectQueuedRelance(id);
      toast({ title: 'Envoi annulé', description: 'La relance a été retirée de la file.' });
      await loadAll();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setProcessingId(null);
    }
  };

  const toggleScenario = (id: string) => {
    setScenarios((prev) => prev.map((s) => (s.id === id ? { ...s, actif: !s.actif } : s)));
  };

  const channelPerformance = [
    { channel: 'SMS', deliverability: '98.4%', openRate: '94.0%', replyRate: '31.2%', conversion: '18.5%', color: 'text-sky-500' },
    { channel: 'WhatsApp', deliverability: '97.1%', openRate: '89.5%', replyRate: '42.8%', conversion: '24.1%', color: 'text-emerald-500' },
    { channel: 'Email', deliverability: '95.8%', openRate: '61.2%', replyRate: '22.4%', conversion: '14.9%', color: 'text-violet-500' },
    { channel: 'Appel / Voix', deliverability: '76.0%', openRate: '76.0%', replyRate: '64.5%', conversion: '36.2%', color: 'text-blue-500' },
    { channel: 'Mise en demeure', deliverability: '99.2%', openRate: '99.2%', replyRate: '48.0%', conversion: '29.4%', color: 'text-rose-500' },
  ];

  const selectedDossierObj = dossiers.find((d) => String(d.id) === selectedDossierId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Zap className="text-blue-500 shrink-0" size={24} />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Relances multicanales & Copilote IA
            </h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Orchestration par segment de risque, rédaction assistée avec séparation Faits / IA et garde-fous anti-harcèlement.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/relances/decision-credit"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            Décision Crédit IA
          </Link>
          <button
            onClick={() => setActiveTab('copilot')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-violet-600 text-white hover:bg-violet-500 transition-colors cursor-pointer"
          >
            <Sparkles size={14} /> Rédiger avec Copilote IA
          </button>
        </div>
      </div>

      {/* Compliance & Anti-Harassment Guardrail Banner */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-950/20 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <ShieldCheck className="text-emerald-500 shrink-0 mt-0.5" size={18} />
          <div className="text-xs space-y-0.5">
            <p className="font-bold text-slate-900 dark:text-slate-100">
              Garde-fous anti-harcèlement & conformité actifs
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              Plage légale Tunis <strong className="font-mono">08:00–19:00</strong> · Plafond <strong className="font-mono">3 relances / 7 jours</strong> · Arrêt immédiat sur paiement, rapprochement en cours, litige ou promesse valide.
            </p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={enforceLegalHours}
            onChange={(e) => setEnforceLegalHours(e.target.checked)}
            className="rounded border-slate-400"
          />
          Bloquer strictement hors 08h–19h (Tunis)
        </label>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
        {([
          { id: 'queue', label: `Validation humaine (${pendingQueue.length})`, icon: ShieldCheck },
          { id: 'copilot', label: 'Copilote IA & Envoi', icon: Sparkles },
          { id: 'sequences', label: 'Séquences par risque', icon: Sliders },
          { id: 'performance', label: 'Performance & Logs', icon: BarChart3 },
        ] as const).map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={cn(
              'inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              activeTab === t.id
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            )}
          >
            <t.icon size={14} /> {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: HUMAN VALIDATION QUEUE */}
      {activeTab === 'queue' && (
        <div className="space-y-4">
          {loading ? (
            <div className="h-32 rounded-xl bg-slate-200/50 dark:bg-slate-900 animate-pulse" />
          ) : pendingQueue.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
              <CheckCircle2 className="mx-auto text-emerald-500" size={28} />
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">File de validation humaine à jour</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aucun dossier sensible ou gros montant en attente d’approbation. Utilisez le Copilote IA pour préparer une nouvelle relance.
              </p>
            </div>
          ) : (
            pendingQueue.map((item) => {
              const ch = canalLabels[item.channel] || canalLabels.email;
              const Icon = ch.icon;
              return (
                <div key={item.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">{item.clientCode}</span>
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{item.debtorName}</h3>
                        <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border', ch.color)}>
                          <Icon size={11} /> {ch.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          {item.reasonFlag}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        disabled={processingId === item.id}
                        onClick={() => handleRejectQueue(item.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <XCircle size={14} /> Rejeter
                      </button>
                      <button
                        disabled={processingId === item.id}
                        onClick={() => handleApproveQueue(item.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                      >
                        <Check size={14} /> Approuver & Envoyer
                      </button>
                    </div>
                  </div>

                  {/* Facts vs AI Text Split */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-4 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2 text-xs">
                      <p className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Lock size={12} className="text-emerald-500" /> Données factuelles vérifiées
                      </p>
                      <div className="space-y-1 font-mono text-[11px]">
                        <div className="flex justify-between"><span className="text-slate-500">Montant dû :</span><span className="font-bold text-slate-900 dark:text-white">{item.factualTokens.amountDue}</span></div>
                        <div className="flex justify-between"><span className="text-slate-500">Réf. contrat :</span><span className="text-slate-900 dark:text-slate-100">{item.factualTokens.contractRef}</span></div>
                        <div className="flex justify-between"><span className="text-slate-500">Échéance :</span><span className="text-slate-900 dark:text-slate-100">{item.factualTokens.dueDate}</span></div>
                      </div>
                    </div>

                    <div className="lg:col-span-8 space-y-1.5">
                      <label className="text-xs font-semibold text-violet-600 dark:text-violet-300 flex items-center gap-1.5">
                        <Sparkles size={12} /> Brouillon généré par l’IA (modifiable avant validation)
                      </label>
                      <textarea
                        rows={3}
                        value={editedBodies[item.id] ?? item.aiDraft}
                        onChange={(e) => setEditedBodies((prev) => ({ ...prev, [item.id]: e.target.value }))}
                        className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-violet-500/30 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: AI COPILOT COMPOSER */}
      {activeTab === 'copilot' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Paramètres de relance IA</h3>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Dossier cible</label>
              <select
                value={selectedDossierId}
                onChange={(e) => {
                  setSelectedDossierId(e.target.value);
                  setFactualTokens(null);
                  setAiDraftBody('');
                  setAiEngine('');
                }}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              >
                {dossiers.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.client_code} — {d.debtor_name} ({Number(d.amount).toLocaleString('fr-TN')} TND · {d.status})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Canal d’envoi</label>
              <div className="grid grid-cols-3 gap-2">
                {(['sms', 'email', 'whatsapp', 'appel', 'lettre'] as const).map((c) => (
                  <button
                    key={c}
                    onClick={() => setChannel(c)}
                    className={cn(
                      'px-2.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer',
                      channel === c
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    )}
                  >
                    {canalLabels[c].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Segment & Ton réglementaire</label>
              <select
                value={segment}
                onChange={(e) => setSegment(e.target.value as any)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="amiable_leger">Amiable léger (courtois & préventif)</option>
                <option value="ferme">Ferme (rappel structuré)</option>
                <option value="precontentieux">Précontentieux (sommation formelle 48h)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Profil comportemental détecté</label>
              <select
                value={behavioralProfile}
                onChange={(e) => setBehavioralProfile(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="reactif_negociation">Réactif en négociation (privilégier l’accord)</option>
                <option value="retardataire_chronique">Retardataire chronique (rappel ferme daté)</option>
                <option value="injoignable">Injoignable (incitation au rappel direct)</option>
              </select>
            </div>

            <button
              disabled={generatingAi || !selectedDossierId}
              onClick={handleGenerateCopilot}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-violet-600 text-white hover:bg-violet-500 cursor-pointer"
            >
              {generatingAi ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              Générer le brouillon IA
            </button>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Prévisualisation & Validation humaine</h3>
              {aiEngine && (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-violet-500/15 text-violet-600 dark:text-violet-300">
                  Moteur : {aiEngine}
                </span>
              )}
            </div>

            {selectedDossierObj && (selectedDossierObj.status === 'paye' || selectedDossierObj.dispute || selectedDossierObj.status === 'promesse_paiement') && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <AlertTriangle size={15} />
                Attention : ce dossier a le statut « {selectedDossierObj.status} »{selectedDossierObj.dispute ? ' (litige actif)' : ''}. L’envoi sera bloqué par le garde-fou métier.
              </div>
            )}

            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-1.5">
              <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <Lock size={12} /> Faits système injectés (Source de vérité dossier)
              </p>
              {factualTokens ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  <div><span className="text-slate-500 block text-[10px]">Débiteur</span>{factualTokens.debtorName}</div>
                  <div><span className="text-slate-500 block text-[10px]">Solde dû</span>{factualTokens.amountDue}</div>
                  <div><span className="text-slate-500 block text-[10px]">Référence</span>{factualTokens.contractRef}</div>
                  <div><span className="text-slate-500 block text-[10px]">Échéance</span>{factualTokens.dueDate}</div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Cliquez sur « Générer le brouillon IA » pour injecter les montants et dates certifiés du dossier.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-violet-600 dark:text-violet-300 flex items-center gap-1.5">
                <Sparkles size={12} /> Corps rédactionnel proposé par l’IA (modifiable)
              </label>
              <textarea
                rows={6}
                value={aiDraftBody}
                onChange={(e) => setAiDraftBody(e.target.value)}
                placeholder="Le texte généré par l’IA apparaîtra ici..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-violet-500/30 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                disabled={sending || !aiDraftBody.trim()}
                onClick={handleSendCopilot}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
              >
                {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                Valider et envoyer la relance
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: AUTOMATED SEQUENCES */}
      {activeTab === 'sequences' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {scenarios.map((sc) => (
            <div key={sc.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{sc.nom}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{sc.description}</p>
                </div>
                <button
                  onClick={() => toggleScenario(sc.id)}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer shrink-0',
                    sc.actif
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                  )}
                >
                  {sc.actif ? <><Pause size={11} /> Actif</> : <><Play size={11} /> Inactif</>}
                </button>
              </div>

              {sc.arretSiPaiement && (
                <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 size={12} /> Arrêt automatique dès paiement ou promesse valide
                </div>
              )}

              <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                {sc.etapes.map((et) => (
                  <div key={et.id} className="flex items-center justify-between text-xs py-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-700 dark:text-slate-200 w-10">
                        {et.jour < 0 ? `J${et.jour}` : `J+${et.jour}`}
                      </span>
                      <span className="text-slate-800 dark:text-slate-200">{et.titre}</span>
                    </div>
                    <span className="uppercase text-[10px] font-semibold text-slate-500 dark:text-slate-400">{et.canal}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: CHANNEL PERFORMANCE & AUDIT LOGS */}
      {activeTab === 'performance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {channelPerformance.map((cp) => (
              <div key={cp.channel} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <p className={cn('text-sm font-bold', cp.color)}>{cp.channel}</p>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between"><span className="text-slate-500">Délivrabilité</span><span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">{cp.deliverability}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Ouverture</span><span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">{cp.openRate}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Réponse</span><span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">{cp.replyRate}</span></div>
                  <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-1.5">
                    <span className="text-slate-500">Conversion paiement</span>
                    <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{cp.conversion}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Journal horodaté des relances ({logs.length})</h3>
              <div className="relative w-full sm:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filtrer par débiteur / code..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                  <tr>
                    <th className="p-3.5">Date</th>
                    <th className="p-3.5">Dossier</th>
                    <th className="p-3.5">Canal</th>
                    <th className="p-3.5">Modèle / Action</th>
                    <th className="p-3.5">Statut</th>
                    <th className="p-3.5">Initié par</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {logs
                    .filter((l) => !searchQuery || (l.debtorName || '').toLowerCase().includes(searchQuery.toLowerCase()) || (l.clientCode || '').toLowerCase().includes(searchQuery.toLowerCase()))
                    .slice(0, 30)
                    .map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3.5 font-mono text-slate-500 dark:text-slate-400">{(l.timestamp || '').slice(0, 16).replace('T', ' ')}</td>
                        <td className="p-3.5">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 block">{l.debtorName || '—'}</span>
                          <span className="font-mono text-[11px] text-slate-500">{l.clientCode}</span>
                        </td>
                        <td className="p-3.5 uppercase font-semibold text-slate-700 dark:text-slate-300">{l.channel || l.type}</td>
                        <td className="p-3.5 text-slate-600 dark:text-slate-300 max-w-xs truncate">{l.templateUsed || l.note || 'Action'}</td>
                        <td className="p-3.5">
                          <span className={cn(
                            'px-2 py-0.5 rounded text-[11px] font-semibold',
                            l.status === 'failed' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          )}>
                            {l.status || 'enregistré'}
                          </span>
                        </td>
                        <td className="p-3.5 text-slate-500 dark:text-slate-400">{l.initiatedBy || l.performedBy || '—'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
