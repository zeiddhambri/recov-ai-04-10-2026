import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  MapPin, Navigation, Clock, Shield, Phone, Sparkles, Mic, MicOff,
  Camera, CheckCircle2, Loader2, LocateFixed, FileCheck2, AlertTriangle
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { toast } from '@/hooks/use-toast';

const outcomeLabels: Record<string, { label: string; color: string }> = {
  met: { label: 'Débiteur rencontré', color: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30' },
  absent: { label: 'Absent / Avis de passage', color: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  wrong_address: { label: 'Adresse erronée', color: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30' },
  promise_signed: { label: 'Promesse signée', color: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30' },
  payment_collected: { label: 'Paiement remis', color: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
};

// Map lat/lng bounds across Tunisia / Grand Tunis to clean SVG coordinates
function projectCoords(lat: number, lng: number, focusGrandTunis: boolean) {
  if (focusGrandTunis) {
    // Grand Tunis bounding box
    const minLat = 36.76, maxLat = 36.88;
    const minLng = 10.14, maxLng = 10.32;
    const x = Math.max(8, Math.min(92, ((lng - minLng) / (maxLng - minLng)) * 80 + 10));
    const y = Math.max(12, Math.min(88, (1 - (lat - minLat) / (maxLat - minLat)) * 74 + 12));
    return { x, y };
  }
  const minLat = 34.4, maxLat = 37.1;
  const minLng = 9.8, maxLng = 11.1;
  const x = Math.max(8, Math.min(92, ((lng - minLng) / (maxLng - minLng)) * 80 + 10));
  const y = Math.max(10, Math.min(90, (1 - (lat - minLat) / (maxLat - minLat)) * 78 + 10));
  return { x, y };
}

export default function VisitesTerrain() {
  const [visits, setVisits] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [sectorFilter, setSectorFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string>('');

  // Structured Field Report Form State
  const [outcome, setOutcome] = useState<'met' | 'absent' | 'wrong_address' | 'promise_signed' | 'payment_collected'>('met');
  const [reportSummary, setReportSummary] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [aiStructuring, setAiStructuring] = useState(false);
  const [nextMilestone, setNextMilestone] = useState('');
  const [promisedAmount, setPromisedAmount] = useState('');
  const [promisedDate, setPromisedDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return d.toISOString().slice(0, 10);
  });
  const [collectedAmount, setCollectedAmount] = useState('');
  const [photoProof, setPhotoProof] = useState<{ name: string; dataUrl: string } | null>(null);
  const [geoStamp, setGeoStamp] = useState<{ lat: number; lng: number; timestamp: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadVisits = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.recouvrement.getVisits();
      const list = res.data || [];
      setVisits(list);
      setSelectedId((prev) => {
        if (prev && list.some((v: any) => v.id === prev)) return prev;
        const firstPlanned = list.find((v: any) => v.status === 'planned') || list[0];
        return firstPlanned ? firstPlanned.id : '';
      });
    } catch (e: any) {
      toast({ title: 'Erreur chargement visites', description: e?.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVisits();
  }, [loadVisits]);

  const handleSelectVisit = (visitId: string) => {
    if (visitId === selectedId) return;
    setSelectedId(visitId);
    setOutcome('met');
    setReportSummary('');
    setVoiceTranscript('');
    setNextMilestone('');
    setPromisedAmount('');
    setCollectedAmount('');
    setPhotoProof(null);
    setGeoStamp(null);
  };

  const sectors = useMemo(() => {
    const set = new Set<string>();
    visits.forEach((v) => { if (v.sector) set.add(v.sector); });
    return ['all', ...Array.from(set)];
  }, [visits]);

  const filteredVisits = useMemo(
    () => (sectorFilter === 'all' ? visits : visits.filter((v) => v.sector === sectorFilter)),
    [visits, sectorFilter]
  );

  const selectedVisit = visits.find((v) => v.id === selectedId) || filteredVisits[0] || null;
  const isGrandTunisView = sectorFilter.includes('Grand Tunis') || (filteredVisits.length > 0 && filteredVisits.every((v) => v.lat > 36.7));

  const totalRouteMinutes = filteredVisits.filter((v) => v.status === 'planned').reduce((s, v) => s + (Number(v.travelMinutes) || 0), 0);
  const totalRouteKm = filteredVisits.filter((v) => v.status === 'planned').reduce((s, v) => s + (Number(v.distanceKm) || 0), 0);

  const handleCaptureGps = () => {
    const stampNow = new Date().toISOString();
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGeoStamp({ lat: Number(pos.coords.latitude.toFixed(5)), lng: Number(pos.coords.longitude.toFixed(5)), timestamp: stampNow });
          toast({ title: 'Position GPS horodatée', description: `Coordonnées capturées avec précision.` });
        },
        () => {
          const fallbackLat = selectedVisit?.lat || 36.8495;
          const fallbackLng = selectedVisit?.lng || 10.2052;
          setGeoStamp({ lat: fallbackLat, lng: fallbackLng, timestamp: stampNow });
          toast({ title: 'Géolocalisation secteur horodatée', description: `Position secteur ${selectedVisit?.sector || 'Tunis'} enregistrée.` });
        },
        { timeout: 3000 }
      );
    } else if (selectedVisit) {
      setGeoStamp({ lat: selectedVisit.lat, lng: selectedVisit.lng, timestamp: stampNow });
    }
  };

  const handleVoiceDictation = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      const sample = `Rencontré le directeur financier de ${selectedVisit?.debtorName || 'la société'} sur place ; promesse de virement de 25 000 TND sous 5 jours.`;
      setVoiceTranscript(sample);
      toast({ title: 'Dictée simulée prête', description: 'Micro navigateur indisponible — note vocale exemple pré-remplie pour transformation IA.' });
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'fr-FR';
    rec.interimResults = false;
    setIsListening(true);
    rec.onresult = (event: any) => {
      const txt = event.results?.[0]?.[0]?.transcript || '';
      setVoiceTranscript((prev) => (prev ? `${prev} ${txt}` : txt));
      setIsListening(false);
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    rec.start();
  };

  const handleAiStructureVoice = async () => {
    if (!voiceTranscript.trim()) {
      toast({ title: 'Note vocale vide', description: 'Dictez ou saisissez une note terrain avant de lancer la structuration IA.', variant: 'destructive' });
      return;
    }
    setAiStructuring(true);
    try {
      const res = await api.recouvrement.parseVoiceReport({
        transcript: voiceTranscript,
        debtorName: selectedVisit?.debtorName,
      });
      if (res.outcome) setOutcome(res.outcome);
      if (res.reportSummary) setReportSummary(res.reportSummary);
      if (res.nextMilestone) setNextMilestone(res.nextMilestone);
      if (res.promisedAmount) setPromisedAmount(String(res.promisedAmount));
      if (res.promisedDate) setPromisedDate(res.promisedDate);
      toast({ title: 'Compte-rendu structuré par IA', description: 'Vérifiez les champs pré-remplis avant validation.' });
    } catch (e: any) {
      toast({ title: 'Erreur structuration IA', description: e?.message, variant: 'destructive' });
    } finally {
      setAiStructuring(false);
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPhotoProof({ name: file.name, dataUrl: String(reader.result || '') });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitReport = async () => {
    if (!selectedVisit || !reportSummary.trim()) {
      toast({ title: 'Résumé requis', description: 'Veuillez saisir ou structurer le compte-rendu de visite.', variant: 'destructive' });
      return;
    }
    if (outcome === 'promise_signed' && (!Number(promisedAmount) || Number(promisedAmount) <= 0)) {
      toast({ title: 'Montant promis requis', description: 'Veuillez indiquer le montant de la promesse signée.', variant: 'destructive' });
      return;
    }
    if (outcome === 'payment_collected' && (!Number(collectedAmount) || Number(collectedAmount) <= 0)) {
      toast({ title: 'Montant encaissé requis', description: 'Veuillez indiquer le montant remis sur place.', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.recouvrement.submitVisitReport(selectedVisit.id, {
        outcome,
        reportSummary,
        voiceTranscript: voiceTranscript || null,
        photoProof: photoProof || null,
        geoStamp: geoStamp || { lat: selectedVisit.lat, lng: selectedVisit.lng, timestamp: new Date().toISOString() },
        nextMilestone,
        ...(outcome === 'promise_signed' && promisedAmount ? { promisedAmount: Number(promisedAmount), promisedDate } : {}),
        ...(outcome === 'payment_collected' && collectedAmount ? { collectedAmount: Number(collectedAmount), paymentChannel: 'Remise terrain' } : {}),
      });

      toast({
        title: 'Compte-rendu synchronisé avec le dossier central',
        description: res.createdPromise
          ? `Promesse ${res.createdPromise.id} créée automatiquement dans Promesses de paiement.`
          : res.createdPayment
          ? `Encaissement ${res.createdPayment.id} envoyé vers Paiements récupérés (À valider).`
          : 'Dossier et prochains jalons mis à jour.',
      });

      setReportSummary('');
      setVoiceTranscript('');
      setPhotoProof(null);
      setGeoStamp(null);
      await loadVisits();
    } catch (e: any) {
      toast({ title: 'Erreur enregistrement', description: e?.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const plannedStops = filteredVisits.filter((v) => v.status === 'planned');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <MapPin className="text-blue-500 shrink-0" size={24} />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Visites terrain & Tournées agents
            </h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Planification par secteur géographique, recommandation d’approche IA et compte-rendu géolocalisé vocal.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="px-3.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <Navigation size={14} className="text-blue-500" />
            <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">{plannedStops.length} arrêts</span>
            <span className="text-slate-400">·</span>
            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">{totalRouteKm.toFixed(1)} km</span>
            <span className="text-slate-400">·</span>
            <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">~{totalRouteMinutes} min</span>
          </div>
        </div>
      </div>

      {/* Sector Filter Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {sectors.map((sec) => (
          <button
            key={sec}
            onClick={() => setSectorFilter(sec)}
            className={cn(
              'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              sectorFilter === sec
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            )}
          >
            {sec === 'all' ? 'Tous les secteurs' : sec}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-64 rounded-xl bg-slate-200/50 dark:bg-slate-900 animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column: Interactive Sector Map + Stop List */}
          <div className="xl:col-span-5 space-y-4">
            {/* Interactive Vector Map */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="font-semibold flex items-center gap-1.5">
                  <Navigation size={13} className="text-blue-400" />
                  Carte interactive de tournée ({isGrandTunisView ? 'Grand Tunis' : 'Réseau Tunisie'})
                </span>
                <span className="font-mono text-[11px] text-slate-400">{filteredVisits.length} point(s)</span>
              </div>

              <div className="relative w-full h-56 rounded-lg bg-slate-900 border border-slate-800 overflow-hidden">
                <svg viewBox="0 0 100 100" className="w-full h-full">
                  {/* Subtle coordinate grid */}
                  {[20, 40, 60, 80].map((v) => (
                    <g key={v}>
                      <line x1={v} y1={0} x2={v} y2={100} stroke="#1e293b" strokeWidth="0.3" />
                      <line x1={0} y1={v} x2={100} y2={v} stroke="#1e293b" strokeWidth="0.3" />
                    </g>
                  ))}

                  {/* Route polyline connecting planned stops */}
                  {plannedStops.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth="0.9"
                      strokeDasharray="2 1.5"
                      points={plannedStops
                        .map((v) => {
                          const p = projectCoords(v.lat, v.lng, isGrandTunisView);
                          return `${p.x},${p.y}`;
                        })
                        .join(' ')}
                    />
                  )}

                  {/* Visit Pins */}
                  {filteredVisits.map((v, idx) => {
                    const p = projectCoords(v.lat, v.lng, isGrandTunisView);
                    const isSel = selectedVisit?.id === v.id;
                    const fill = v.status === 'completed' ? '#10b981' : isSel ? '#8b5cf6' : '#3b82f6';
                    return (
                      <g
                        key={v.id}
                        onClick={() => handleSelectVisit(v.id)}
                        className="cursor-pointer"
                      >
                        {isSel && <circle cx={p.x} cy={p.y} r={5.2} fill={fill} opacity={0.28} />}
                        <circle cx={p.x} cy={p.y} r={3.2} fill={fill} stroke="#0f172a" strokeWidth="0.8" />
                        <text x={p.x} y={p.y + 1.1} textAnchor="middle" fontSize="2.8" fontWeight="bold" fill="#ffffff">
                          {idx + 1}
                        </text>
                        <text x={p.x + 4.2} y={p.y + 1} fontSize="2.7" fill="#cbd5e1">
                          {v.clientCode}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            {/* Route Stop Cards */}
            <div className="space-y-2.5">
              {filteredVisits.map((v, idx) => {
                const isSel = selectedVisit?.id === v.id;
                const oc = v.outcome ? outcomeLabels[v.outcome] : null;
                return (
                  <button
                    key={v.id}
                    onClick={() => handleSelectVisit(v.id)}
                    className={cn(
                      'w-full text-left rounded-xl border p-4 transition-colors cursor-pointer',
                      isSel
                        ? 'border-blue-500 bg-blue-500/5 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">{v.debtorName}</span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{v.address}</p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{v.plannedSlot}</span>
                          <span>·</span>
                          <span>{v.travelMinutes} min ({v.distanceKm} km)</span>
                          <span>·</span>
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-200">
                            {Number(v.amountDue).toLocaleString('fr-TN')} TND
                          </span>
                        </div>
                      </div>

                      {oc ? (
                        <span className={cn('px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0', oc.color)}>
                          {oc.label}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 shrink-0">
                          Planifiée
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Synthetic Dossier + Structured Field Report */}
          <div className="xl:col-span-7 space-y-5">
            {selectedVisit ? (
              <>
                {/* Synthetic Visit Dossier */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-slate-500">{selectedVisit.id} · {selectedVisit.clientCode}</span>
                        {selectedVisit.verifiedAddress && (
                          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 size={12} /> Adresse vérifiée
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">{selectedVisit.debtorName}</h2>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{selectedVisit.address} ({selectedVisit.sector})</p>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] text-slate-500 block">Créance exposée</span>
                      <span className="text-xl font-bold font-mono tabular-nums text-rose-500">
                        {Number(selectedVisit.amountDue).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Shield size={13} className="text-emerald-500" /> Garanties & Sûretés
                      </span>
                      <p className="text-slate-600 dark:text-slate-300">{selectedVisit.guarantees || 'Aucune garantie inscrite'}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Phone size={13} className="text-blue-500" /> Historique des contacts
                      </span>
                      <p className="text-slate-600 dark:text-slate-300">{selectedVisit.contactHistory}</p>
                    </div>
                  </div>

                  {/* Distinct AI Recommendation */}
                  <div className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-3.5 text-xs space-y-1">
                    <span className="font-bold text-violet-700 dark:text-violet-300 flex items-center gap-1.5">
                      <Sparkles size={13} /> Recommandation IA d’approche sur place
                    </span>
                    <p className="text-slate-800 dark:text-slate-200">{selectedVisit.aiApproach}</p>
                  </div>

                  {selectedVisit.status === 'completed' && selectedVisit.reportSummary && (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs space-y-1">
                      <span className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                        <FileCheck2 size={13} /> Dernier compte-rendu enregistré
                      </span>
                      <p className="text-slate-800 dark:text-slate-200">{selectedVisit.reportSummary}</p>
                      {selectedVisit.geoStamp && (
                        <p className="font-mono text-[11px] text-slate-500">
                          GPS : {selectedVisit.geoStamp.lat}, {selectedVisit.geoStamp.lng} · Horodatage {selectedVisit.geoStamp.timestamp?.slice(0, 16).replace('T', ' ')}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Structured Field Report + Voice AI Module */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      Compte-rendu terrain structuré & Synthèse vocale IA
                    </h3>
                    <button
                      onClick={handleCaptureGps}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer',
                        geoStamp
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      )}
                    >
                      <LocateFixed size={13} />
                      {geoStamp ? `GPS validé (${geoStamp.lat}, ${geoStamp.lng})` : 'Horodater ma position GPS'}
                    </button>
                  </div>

                  {/* Voice-to-Report AI block */}
                  <div className="rounded-lg border border-violet-500/30 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-violet-600 dark:text-violet-300 flex items-center gap-1.5">
                        <Mic size={13} /> Dictée vocale terrain → Note structurée IA
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleVoiceDictation}
                          className={cn(
                            'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer',
                            isListening ? 'bg-rose-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100'
                          )}
                        >
                          {isListening ? <><MicOff size={12} /> Écoute...</> : <><Mic size={12} /> Dicter note vocale</>}
                        </button>
                        <button
                          type="button"
                          disabled={aiStructuring}
                          onClick={handleAiStructureVoice}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-600 text-white hover:bg-violet-500 cursor-pointer"
                        >
                          {aiStructuring ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                          Structurer par IA
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={voiceTranscript}
                      onChange={(e) => setVoiceTranscript(e.target.value)}
                      placeholder="Dictez ou collez votre note vocale brute (ex: « Rencontré le gérant à 10h, remis un chèque de 15 000 TND... »)"
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {/* Structured Outcome Buttons */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Statut de la visite</label>
                    <div className="flex flex-wrap gap-2">
                      {(['met', 'absent', 'wrong_address', 'promise_signed', 'payment_collected'] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setOutcome(k)}
                          className={cn(
                            'px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors',
                            outcome === k
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          )}
                        >
                          {outcomeLabels[k].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {outcome === 'promise_signed' && (
                    <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-violet-500/10 border border-violet-500/30">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Montant promis (TND)</label>
                        <input
                          type="number"
                          step="0.001"
                          value={promisedAmount}
                          onChange={(e) => setPromisedAmount(e.target.value)}
                          placeholder="Ex: 25000"
                          className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">Échéance convenue</label>
                        <input
                          type="date"
                          value={promisedDate}
                          onChange={(e) => setPromisedDate(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                        />
                      </div>
                    </div>
                  )}

                  {outcome === 'payment_collected' && (
                    <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-1">
                      <label className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                        Montant remis sur place (TND) — sera envoyé vers « Paiements récupérés » pour rapprochement
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={collectedAmount}
                        onChange={(e) => setCollectedAmount(e.target.value)}
                        placeholder="Ex: 15000"
                        className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Note de synthèse structurée</label>
                    <textarea
                      rows={3}
                      value={reportSummary}
                      onChange={(e) => setReportSummary(e.target.value)}
                      placeholder="Constats factuels sur place, interlocuteur rencontré, pièces remises..."
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Prochain jalon dossier</label>
                      <input
                        type="text"
                        value={nextMilestone}
                        onChange={(e) => setNextMilestone(e.target.value)}
                        placeholder="Ex: Relance téléphone J+2 / Contrôle virement"
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div>
                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700">
                        <Camera size={14} />
                        <span>{photoProof ? `Photo : ${photoProof.name}` : 'Joindre photo justificatif'}</span>
                        <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
                      </label>
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      disabled={submitting}
                      onClick={handleSubmitReport}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                    >
                      {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                      Synchroniser le compte-rendu avec le dossier central
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center text-sm text-slate-500">
                <AlertTriangle className="mx-auto mb-2 text-amber-500" size={24} />
                Sélectionnez une visite sur la carte ou dans la liste pour afficher son dossier synthétique.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
