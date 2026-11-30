import { useState, useMemo } from 'react';
import {
  FileText, Sparkles, Upload, ShieldCheck, AlertTriangle, Printer,
  Loader2, Plus, X, FolderArchive
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { LitigationTabProps, DOC_CATEGORIES, fmtDate, fmtTnd } from './types';

export default function DocumentsJuridiquesTab({ workspace, onRefresh }: LitigationTabProps) {
  const { documents, cases } = workspace;

  const [caseFilter, setCaseFilter] = useState<string>(cases[0]?.id || 'all');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [templateType, setTemplateType] = useState<'injonction_payer' | 'bordereau_pieces' | 'protocole_transactionnel' | 'mainlevee_attestation'>('injonction_payer');
  const [pleadingPreview, setPleadingPreview] = useState<any | null>(null);

  // Add document modal
  const [showAdd, setShowAdd] = useState<boolean>(false);
  const [docCaseId, setDocCaseId] = useState<string>(cases[0]?.id || '');
  const [docCat, setDocCat] = useState<string>('preuves_decompte');
  const [docName, setDocName] = useState<string>('');
  const [docVersion, setDocVersion] = useState<string>('v1.0');
  const [docPreview, setDocPreview] = useState<string>('');

  const filteredDocs = useMemo(() => {
    return documents.filter((d) => {
      if (caseFilter !== 'all' && d.litigationCaseId !== caseFilter) return false;
      if (catFilter !== 'all' && d.category !== catFilter) return false;
      return true;
    });
  }, [documents, caseFilter, catFilter]);

  const targetCaseId = caseFilter !== 'all' ? caseFilter : cases[0]?.id;

  const handleOcr = async (docId: string) => {
    setBusyId(docId);
    try {
      const res = await api.contentieux.runDocumentOcr(docId);
      const incoh = res.document?.ocrAnalysis?.inconsistencies?.length || 0;
      toast({
        title: `Analyse OCR IA terminée (${res.source})`,
        description: incoh > 0
          ? `${incoh} incohérence(s) détectée(s) entre la pièce et le grand-livre !`
          : 'Dates, montants et juridiction extraits sans incohérence.',
        variant: incoh > 0 ? 'destructive' : 'default',
      });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur OCR IA', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleGenerateTemplate = async () => {
    if (!targetCaseId) return;
    setBusyId('template');
    try {
      const doc = await api.contentieux.generateLegalTemplate({
        litigationCaseId: targetCaseId,
        templateType,
      });
      toast({
        title: 'Acte généré avec chiffres certifiés',
        description: `${doc.name} horodaté au coffre-fort probant.`,
      });
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Génération impossible', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleExportPleading = async () => {
    if (!targetCaseId) return;
    setBusyId('plaidoyer');
    try {
      const bundle = await api.contentieux.getPleadingDossier(targetCaseId);
      setPleadingPreview(bundle);
      toast({ title: 'Dossier de plaidoirie indexé prêt', description: `${bundle.indexedDocuments.length} pièce(s) numérotées et certifiées.` });
    } catch (e: any) {
      toast({ title: 'Export impossible', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const handleAddDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docCaseId || !docName.trim()) return;
    setBusyId('upload');
    try {
      await api.contentieux.createDocument({
        litigationCaseId: docCaseId,
        category: docCat,
        name: docName.trim(),
        version: docVersion,
        rawTextPreview: docPreview.trim() || undefined,
      });
      toast({ title: 'Pièce archivée avec empreinte SHA-256' });
      setShowAdd(false);
      setDocName('');
      setDocPreview('');
      await onRefresh();
    } catch (e: any) {
      toast({ title: 'Erreur archivage', description: e?.message, variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Controls & Dynamic Template Generator */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={caseFilter}
              onChange={(e) => setCaseFilter(e.target.value)}
              className="px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
            >
              <option value="all">Tous les dossiers ({documents.length} pièces)</option>
              {cases.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.debtor?.name}</option>)}
            </select>

            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground"
            >
              <option value="all">Toutes les catégories (7)</option>
              {Object.entries(DOC_CATEGORIES).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowAdd(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-secondary border border-border text-foreground hover:bg-secondary/70 cursor-pointer"
            >
              <Upload size={13} /> Verser pièce probante
            </button>
            <button
              onClick={handleExportPleading}
              disabled={!targetCaseId || busyId === 'plaidoyer'}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90 cursor-pointer disabled:opacity-40"
            >
              <FolderArchive size={14} /> Dossier de plaidoirie (1 clic)
            </button>
          </div>
        </div>

        {/* Locked Template Generator */}
        <div className="bg-secondary/35 border border-border rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            <span className="font-semibold text-foreground">Générateur d’actes pré-remplis (chiffres système verrouillés)</span>
            <span className="text-muted-foreground ml-2">Cible : {targetCaseId || '—'}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={templateType}
              onChange={(e) => setTemplateType(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs text-foreground"
            >
              <option value="injonction_payer">Requête Injonction de payer (Art. 59 CPCC)</option>
              <option value="bordereau_pieces">Bordereau de communication de pièces</option>
              <option value="protocole_transactionnel">Protocole d’accord transactionnel</option>
              <option value="mainlevee_attestation">Attestation de mainlevée (si solde = 0)</option>
            </select>
            <button
              onClick={handleGenerateTemplate}
              disabled={!targetCaseId || busyId === 'template'}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-500/20 border border-indigo-500/35 text-indigo-200 hover:bg-indigo-500/30 cursor-pointer"
            >
              {busyId === 'template' ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              Générer & horodater
            </button>
          </div>
        </div>
      </div>

      {/* Vault List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredDocs.length === 0 && (
          <div className="md:col-span-2 bg-card border border-border rounded-xl p-8 text-center text-xs text-muted-foreground">
            Aucune pièce juridique dans cette sélection.
          </div>
        )}
        {filteredDocs.map((d) => {
          const incoh = d.ocrAnalysis?.inconsistencies || [];
          return (
            <div key={d.id} className="bg-card border border-border rounded-xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono text-muted-foreground">
                    {d.litigationCaseId} · {DOC_CATEGORIES[d.category] || d.category} · {d.version}
                  </div>
                  <div className="text-sm font-semibold text-foreground truncate mt-0.5 flex items-center gap-1.5">
                    <FileText size={14} className="text-primary shrink-0" />
                    <span className="truncate">{d.name}</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Déposé par {d.uploadedBy} le {fmtDate(d.uploadedAt)}
                  </div>
                </div>
                <button
                  onClick={() => handleOcr(d.id)}
                  disabled={busyId === d.id}
                  className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-indigo-500/15 border border-indigo-500/30 text-indigo-200 hover:bg-indigo-500/25 cursor-pointer"
                >
                  {busyId === d.id ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                  OCR & Audit IA
                </button>
              </div>

              <div className="text-[10px] font-mono text-muted-foreground bg-secondary/40 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2">
                <span className="truncate">Empreinte probante : {d.timestampHash}</span>
                <span className={d.verified ? 'text-emerald-400 shrink-0' : 'text-amber-400 shrink-0'}>
                  {d.verified ? 'Conforme' : 'À vérifier'}
                </span>
              </div>

              {d.rawTextPreview && (
                <p className="text-xs text-muted-foreground line-clamp-2">{d.rawTextPreview}</p>
              )}

              {d.ocrAnalysis && (
                <div className="bg-indigo-500/10 border border-indigo-500/25 rounded-lg p-3 space-y-1.5 text-[11px]">
                  <div className="font-semibold text-indigo-300">Extraction OCR IA</div>
                  <div className="text-indigo-100/90">
                    Juridiction : {d.ocrAnalysis.jurisdiction}
                    {d.ocrAnalysis.appealDeadline ? ` · Limite appel : ${fmtDate(d.ocrAnalysis.appealDeadline)}` : ''}
                  </div>
                  {d.ocrAnalysis.extractedAmounts?.length > 0 && (
                    <div className="text-indigo-200/80 tabular-nums">
                      Montants détectés : {d.ocrAnalysis.extractedAmounts.join(' | ')}
                    </div>
                  )}
                  {incoh.length > 0 && (
                    <div className="mt-1.5 p-2 rounded bg-rose-500/15 border border-rose-500/30 text-rose-200 flex items-start gap-1.5">
                      <AlertTriangle size={13} className="text-rose-400 shrink-0 mt-0.5" />
                      <div>{incoh.join(' ')}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Pleading Bundle Preview Modal (Printable / PDF) */}
      {pleadingPreview && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPleadingPreview(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-xl w-full max-w-3xl max-h-[85vh] overflow-y-auto p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div>
                <div className="text-xs font-mono text-muted-foreground">BORDEREAU D’AUDIENCE INDEXÉ</div>
                <h3 className="text-base font-semibold text-foreground">
                  Dossier de plaidoirie — {pleadingPreview.litigationCase.id} ({pleadingPreview.litigationCase.debtor?.name})
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-primary-foreground cursor-pointer"
                >
                  <Printer size={13} /> Imprimer / Export PDF
                </button>
                <button onClick={() => setPleadingPreview(null)} className="p-1.5 text-muted-foreground hover:text-foreground cursor-pointer">
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 bg-secondary/35 border border-border rounded-xl p-3 text-xs tabular-nums">
              <div><span className="text-muted-foreground block">Total réclamé</span><span className="font-semibold">{fmtTnd(pleadingPreview.financials.totalClaim)}</span></div>
              <div><span className="text-muted-foreground block">Encaissé</span><span className="font-semibold text-emerald-400">{fmtTnd(pleadingPreview.financials.totalPaid)}</span></div>
              <div><span className="text-muted-foreground block">Solde net exigible</span><span className="font-bold">{fmtTnd(pleadingPreview.financials.netBalance)}</span></div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-foreground">Pièces indexées ({pleadingPreview.indexedDocuments.length})</div>
              <div className="divide-y divide-border border border-border rounded-xl">
                {pleadingPreview.indexedDocuments.map((doc: any) => (
                  <div key={doc.id} className="px-3 py-2 flex items-center justify-between text-xs">
                    <span>
                      <span className="font-mono font-semibold mr-2">Pièce n°{doc.index}</span>
                      {doc.name} ({doc.version})
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">{doc.timestampHash.slice(0, 22)}...</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upload Document Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowAdd(false)}>
          <form onSubmit={handleAddDoc} onClick={(e) => e.stopPropagation()} className="bg-card border border-border rounded-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Verser une pièce au coffre-fort probant</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-muted-foreground cursor-pointer"><X size={16} /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="text-muted-foreground block mb-1">Dossier contentieux</label>
                <select value={docCaseId} onChange={(e) => setDocCaseId(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground">
                  {cases.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.debtor?.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Catégorie juridique</label>
                <select value={docCat} onChange={(e) => setDocCat(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground">
                  {Object.entries(DOC_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="text-muted-foreground block mb-1">Nom du fichier / pièce</label>
                  <input required value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="Ex : Jugement_TPI_Tunis.pdf" className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
                </div>
                <div>
                  <label className="text-muted-foreground block mb-1">Version</label>
                  <input value={docVersion} onChange={(e) => setDocVersion(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
                </div>
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Extrait textuel / contenu OCR</label>
                <textarea rows={3} value={docPreview} onChange={(e) => setDocPreview(e.target.value)} placeholder="Collez un extrait pour analyse OCR & cohérence montants..." className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-foreground" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-2 text-xs text-muted-foreground cursor-pointer">Annuler</button>
              <button type="submit" disabled={busyId === 'upload'} className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground cursor-pointer">Horodater & archiver</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
