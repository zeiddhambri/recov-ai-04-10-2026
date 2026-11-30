import { useState, useMemo } from 'react';
import {
  ShieldAlert, Sparkles, Send, CheckCircle2, Clock, Calculator,
  AlertTriangle, Lock, Loader2
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { LitigationTabProps, fmtTnd, fmtDate } from './types';

export default function PreContentieuxTab({ workspace, onRefresh }: LitigationTabProps) {
  const { preLitigationCases } = workspace;
  const [selectedId, setSelectedId] = useState<string>(preLitigationCases[0]?.id || '');

  // Notice controls
  const [noticeType, setNoticeType] = useState<'mise_en_demeure' | 'decheance_terme'>('mise_en_demeure');
  const [noticeChannel, setNoticeChannel] = useState<'lrar' | 'huissier' | 'email_certifie'>('lrar');
  const [legalDelayDays, setLegalDelayDays] = useState<number>(15);
  const [editedSubject, setEditedSubject] = useState<string>('');
  const [editedBody, setEditedBody] = useState<string>('');
  const [humanConfirmed, setHumanConfirmed] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Protocol simulator state
  const [downPayment, setDownPayment] = useState<string>('8000');
  const [installmentCount, setInstallmentCount] = useState<number>(4);
  const [waiverPct, setWaiverPct] = useState<number>(25);

  const selected = useMemo(
    () => preLitigationCases.find((p) => p.id === selectedId) || preLitigationCases[0] || null,
    [preLitigationCases, selectedId]
  );

  const handleSelect = (p: any) => {
    setSelectedId(p.id);
    setNoticeType(p.noticeType || 'mise_en_demeure');
    setNoticeChannel(p.noticeChannel || 'lrar');
    setLegalDelayDays(p.legalDelayDays || 15);
    setEditedSubject(p.draftSubject || '');
    setEditedBody(p.draftBody || '');
    setHumanConfirmed(false);
    setDownPayment(String(p.protocolProposal?.downPayment ?? Math.round((p.principalDue || 0) * 0.2)));
    setInstallmentCount(p.protocolProposal?.installmentCount ?? 4);
    setWaiverPct(p.protocolProposal?.interestWaiverPct ?? 25);
  };

  const handleDraftAi = async () => {
    if (!selected) return;
    setBusyAction('draft');
    try {
      const res = await api.contentieux.draftPreLitNotice(selected.id, {
        noticeType,
        noticeChannel,
        legalDelayDays,
      });
      setEditedSubject(res.preLitigationCase.draftSubject);
      setEditedBody(res.preLitigationCase.draftBody);
      setHumanConfirmed(false);
      toast({
        title: 'Projet rédigé par IA (en attente de validation)',
        description: `Montants et références verrouillés depuis le grand-livre (${res.model}).`,
      });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur rédaction IA', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleValidateSend = async () => {
    if (!selected || !humanConfirmed) return;
    setBusyAction('send');
    try {
      await api.contentieux.validateSendNotice(selected.id, {
        editedSubject: editedSubject || selected.draftSubject,
        editedBody: editedBody || selected.draftBody,
        noticeChannel,
      });
      toast({
        title: 'Notification validée et expédiée',
        description: `Décompte légal de ${legalDelayDays} jours démarré via ${noticeChannel.toUpperCase()}.`,
      });
      setHumanConfirmed(false);
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Envoi impossible', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleProtocol = async (activate: boolean) => {
    if (!selected) return;
    setBusyAction(activate ? 'activate_proto' : 'sim_proto');
    try {
      await api.contentieux.simulateProtocol(selected.id, {
        downPayment: Number(downPayment) || 0,
        installmentCount,
        interestWaiverPct: waiverPct,
        activate,
      });
      toast({
        title: activate ? 'Protocole d’accord activé' : 'Simulation échéancier mise à jour',
        description: activate
          ? `Échéancier de ${installmentCount} mensualités activé avec suivi de rupture automatique.`
          : 'Impact de la remise d’intérêts calculé.',
      });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur protocole', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleProtocolEvent = async (event: 'honorer' | 'rupture') => {
    if (!selected) return;
    setBusyAction(event);
    try {
      await api.contentieux.recordProtocolEvent(selected.id, event);
      toast({
        title: event === 'rupture' ? 'Rupture de protocole déclenchée' : 'Échéance honorée',
        description:
          event === 'rupture'
            ? 'Alerte rupture activée : dossier basculé en statut Prêt pour contentieux.'
            : 'Mensualité marquée payée dans le protocole.',
        variant: event === 'rupture' ? 'destructive' : 'default',
      });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left List with Legal Countdown */}
      <div className="lg:col-span-4 space-y-2.5">
        {preLitigationCases.length === 0 && (
          <div className="bg-card border border-border rounded-xl p-8 text-center text-xs text-muted-foreground">
            Aucun dossier en phase pré-contentieuse.
          </div>
        )}
        {preLitigationCases.map((p) => {
          const active = selected?.id === p.id;
          const daysLeft = p.daysRemaining;
          return (
            <button
              key={p.id}
              onClick={() => handleSelect(p)}
              className={cn(
                'w-full text-left p-4 rounded-xl border transition cursor-pointer',
                active ? 'bg-secondary/70 border-primary/60' : 'bg-card border-border hover:bg-secondary/35'
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-muted-foreground">
                    {p.id} · {p.contractRef}
                  </div>
                  <div className="text-sm font-semibold text-foreground truncate mt-0.5">{p.clientName}</div>
                  <div className="text-xs text-muted-foreground">{p.institution} · {p.daysOverdue}j retard</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-semibold text-foreground tabular-nums">{fmtTnd(p.totalClaimTnd)}</div>
                  <div className={cn(
                    'text-[11px] font-mono mt-0.5 tabular-nums',
                    daysLeft !== null && daysLeft <= 0 ? 'text-rose-400 font-semibold' : 'text-amber-400'
                  )}>
                    {daysLeft === null ? 'Délai à démarrer' : daysLeft <= 0 ? `Expiré (J+${Math.abs(daysLeft)})` : `Délai légal J-${daysLeft}`}
                  </div>
                </div>
              </div>
              {p.protocolProposal?.brokenAlert && (
                <div className="mt-2 pt-2 border-t border-rose-500/30 text-[11px] text-rose-400 flex items-center gap-1">
                  <AlertTriangle size={12} /> Rupture d’échéancier — prêt pour contentieux
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Right Workspace */}
      <div className="lg:col-span-8 space-y-5">
        {!selected ? (
          <div className="bg-card border border-border rounded-xl p-10 text-center text-xs text-muted-foreground">
            Sélectionnez un dossier pré-contentieux.
          </div>
        ) : (
          <>
            {/* Factual Locked Tokens */}
            <div className="bg-card border border-border rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
                <div>
                  <div className="text-xs font-mono text-muted-foreground">
                    {selected.id} · Débiteur : {selected.clientName} · Contrat {selected.contractRef}
                  </div>
                  <h3 className="text-base font-semibold text-foreground mt-0.5">
                    Mise en demeure & Notification de déchéance du terme
                  </h3>
                </div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  Échéance légale : <span className="font-semibold text-foreground">{fmtDate(selected.legalDeadlineDate)}</span>
                </div>
              </div>

              <div className="bg-secondary/35 border border-border rounded-xl p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 mb-2">
                  <Lock size={12} className="text-emerald-400" /> Jetons factuels verrouillés (non modifiables par l’IA)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                  <div>
                    <span className="text-muted-foreground block">Principal</span>
                    <span className="font-semibold text-foreground">{selected.factualTokens?.principalFormatted || fmtTnd(selected.principalDue)}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Intérêts</span>
                    <span className="font-semibold text-foreground">{selected.factualTokens?.interestFormatted || fmtTnd(selected.interestDue)}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Pénalités</span>
                    <span className="font-semibold text-foreground">{selected.factualTokens?.penaltiesFormatted || fmtTnd(selected.penaltiesDue)}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Total arrêté</span>
                    <span className="font-bold text-foreground">{selected.factualTokens?.totalFormatted || fmtTnd(selected.totalClaimTnd)}</span>
                  </div>
                </div>
              </div>

              {/* Generator Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">Acte réglementaire</label>
                  <select
                    value={noticeType}
                    onChange={(e) => setNoticeType(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                  >
                    <option value="mise_en_demeure">Mise en demeure (art. 268 COC)</option>
                    <option value="decheance_terme">Déchéance du terme</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">Canal d’envoi</label>
                  <select
                    value={noticeChannel}
                    onChange={(e) => setNoticeChannel(e.target.value as any)}
                    className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
                  >
                    <option value="lrar">LRAR (Lettre Recommandée AR)</option>
                    <option value="huissier">Exploit d’huissier de justice</option>
                    <option value="email_certifie">Email certifié horodaté</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">Délai légal (jours)</label>
                  <input
                    type="number"
                    min={5}
                    max={45}
                    value={legalDelayDays}
                    onChange={(e) => setLegalDelayDays(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    onClick={handleDraftAi}
                    disabled={busyAction === 'draft'}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-500/20 border border-indigo-500/35 text-indigo-200 hover:bg-indigo-500/30 cursor-pointer disabled:opacity-50"
                  >
                    {busyAction === 'draft' ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    Générer projet IA
                  </button>
                </div>
              </div>

              {/* AI Draft Review & Mandatory Human Approval */}
              <div className="bg-indigo-500/10 border border-indigo-500/30 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-indigo-200">
                    Brouillon de notification — Contrôle & validation humaine obligatoires avant envoi
                  </span>
                  {selected.legalNoticeStatus === 'sent' && (
                    <span className="text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 size={13} /> Envoyée le {fmtDate(selected.noticeSentAt)}
                    </span>
                  )}
                </div>
                <input
                  value={editedSubject || selected.draftSubject || ''}
                  onChange={(e) => setEditedSubject(e.target.value)}
                  placeholder="Objet de la notification..."
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs font-medium text-foreground"
                />
                <textarea
                  rows={5}
                  value={editedBody || selected.draftBody || ''}
                  onChange={(e) => setEditedBody(e.target.value)}
                  placeholder="Générez un projet IA ou rédigez le corps de la mise en demeure..."
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground leading-relaxed"
                />
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs text-indigo-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={humanConfirmed}
                      onChange={(e) => setHumanConfirmed(e.target.checked)}
                    />
                    Je certifie avoir vérifié les montants verrouillés et la conformité juridique avant expédition.
                  </label>
                  <button
                    onClick={handleValidateSend}
                    disabled={!humanConfirmed || busyAction === 'send' || !(editedBody || selected.draftBody)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                  >
                    <Send size={13} /> Valider & envoyer ({noticeChannel.toUpperCase()})
                  </button>
                </div>
              </div>
            </div>

            {/* Settlement Protocol Simulator */}
            <div className="bg-card border border-border rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Calculator size={15} className="text-primary" /> Simulateur de protocole d’accord amiable avant poursuite
                </h3>
                {selected.protocolProposal?.active && (
                  <span className="text-xs font-medium text-emerald-400">Protocole actif</span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">Acompte initial (TND)</label>
                  <input
                    type="number"
                    step="0.001"
                    value={downPayment}
                    onChange={(e) => setDownPayment(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">Nombre de mensualités</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={installmentCount}
                    onChange={(e) => setInstallmentCount(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">Remise partielle intérêts (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={waiverPct}
                    onChange={(e) => setWaiverPct(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 bg-secondary/35 border border-border rounded-xl p-3.5 text-xs tabular-nums">
                <div>
                  <span className="text-muted-foreground">Remise d’intérêts simulée : </span>
                  <span className="font-semibold text-amber-300">{fmtTnd(selected.protocolProposal?.waivedInterestTnd)}</span>
                  <span className="text-muted-foreground mx-2">·</span>
                  <span className="text-muted-foreground">Total protocole : </span>
                  <span className="font-semibold text-foreground">{fmtTnd(selected.protocolProposal?.simulatedTotalTnd)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleProtocol(false)}
                    disabled={busyAction === 'sim_proto'}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-secondary border border-border text-foreground hover:bg-secondary/70 cursor-pointer"
                  >
                    Simuler
                  </button>
                  <button
                    onClick={() => handleProtocol(true)}
                    disabled={busyAction === 'activate_proto'}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90 cursor-pointer"
                  >
                    Activer le protocole
                  </button>
                </div>
              </div>

              {(selected.protocolProposal?.schedule || []).length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground font-medium">Échéancier du protocole</span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleProtocolEvent('honorer')}
                        className="px-2.5 py-1 rounded text-[11px] bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 cursor-pointer"
                      >
                        Marquer échéance honorée
                      </button>
                      <button
                        onClick={() => handleProtocolEvent('rupture')}
                        className="px-2.5 py-1 rounded text-[11px] bg-rose-500/15 border border-rose-500/30 text-rose-300 cursor-pointer"
                      >
                        Signaler rupture
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {selected.protocolProposal.schedule.map((s: any) => (
                      <div key={s.index} className="p-2.5 rounded-lg bg-secondary/25 border border-border text-[11px] flex items-center justify-between">
                        <div>
                          <div className="font-medium text-foreground">{s.label}</div>
                          <div className="text-muted-foreground">{fmtDate(s.dueDate)}</div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-semibold text-foreground">{fmtTnd(s.amount)}</div>
                          <div className={s.status === 'paid' ? 'text-emerald-400' : s.status === 'missed' ? 'text-rose-400' : 'text-muted-foreground'}>
                            {s.status === 'paid' ? 'Payée' : s.status === 'missed' ? 'Impayée' : 'À venir'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
