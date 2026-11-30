import React, { useState, useMemo } from 'react';
import {
  FolderTree, ChevronRight, ChevronDown, Layers,
  Search, ArrowUpRight, CalendarCheck
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';
import {
  PORTFOLIO_TAXONOMY, getAllProducts
} from '@/data/portfolioTaxonomy';
import { ProductL4 } from '@/types/portfolio-taxonomy';

interface HierarchicalPortfolioExplorerProps {
  selectedPortfolioL1?: string;
  selectedCategoryL2?: string;
  selectedSubCategoryL3?: string;
  selectedProductL4?: string;
  consolidatedOutstanding?: number;
  consolidatedOverdue?: number;
  consolidatedCount?: number;
  onSelectLevel?: (levels: {
    portfolioL1?: string;
    categoryL2?: string;
    subCategoryL3?: string;
    productL4?: string;
  }) => void;
}

export function HierarchicalPortfolioExplorer({
  consolidatedOutstanding = 14_850_000,
  consolidatedOverdue = 11_290_000,
  consolidatedCount = 1_240,
  onSelectLevel,
}: HierarchicalPortfolioExplorerProps) {
  const [activeL1Id, setActiveL1Id] = useState<string>(PORTFOLIO_TAXONOMY[0].id);
  const [activeL2Id, setActiveL2Id] = useState<string>('All');
  const [activeL3Id, setActiveL3Id] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'cards' | 'tree' | 'chart'>('cards');
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({
    'p1-corporate': true,
  });

  // Facteur de mise à l'échelle comptable : aligne strictement la taxonomie sur l'encours consolidé actif (14 850 000 DT par défaut)
  const scaleFactors = useMemo(() => {
    const rawOut = PORTFOLIO_TAXONOMY.reduce((s, p) => s + p.metrics.outstanding, 0) || 1;
    const rawOver = PORTFOLIO_TAXONOMY.reduce((s, p) => s + p.metrics.overdue, 0) || 1;
    const rawCount = PORTFOLIO_TAXONOMY.reduce((s, p) => s + p.metrics.count, 0) || 1;
    return {
      out: consolidatedOutstanding / rawOut,
      over: consolidatedOverdue / rawOver,
      cnt: consolidatedCount / rawCount,
    };
  }, [consolidatedOutstanding, consolidatedOverdue, consolidatedCount]);

  const scaleOut = (val: number) => Math.round(val * scaleFactors.out);
  const scaleOver = (val: number, outVal?: number) => {
    const scaled = Math.round(val * scaleFactors.over);
    if (outVal !== undefined) return Math.min(scaleOut(outVal), scaled);
    return scaled;
  };
  const scaleCount = (val: number) => Math.max(1, Math.round(val * scaleFactors.cnt));

  const formatDT = (val: number) => {
    return `${new Intl.NumberFormat('fr-TN', { maximumFractionDigits: 0 }).format(val)} DT`;
  };

  const toggleNode = (nodeId: string) => {
    setExpandedNodes(prev => ({
      ...prev,
      [nodeId]: !prev[nodeId],
    }));
  };

  const expandAll = () => {
    const allIds: Record<string, boolean> = {};
    PORTFOLIO_TAXONOMY.forEach(p => {
      allIds[p.id] = true;
      p.categories.forEach(c => {
        allIds[c.id] = true;
        c.subCategories.forEach(s => {
          allIds[s.id] = true;
        });
      });
    });
    setExpandedNodes(allIds);
  };

  const collapseAll = () => {
    setExpandedNodes({});
  };

  const currentPortfolio = useMemo(() => {
    return PORTFOLIO_TAXONOMY.find(p => p.id === activeL1Id) || PORTFOLIO_TAXONOMY[0];
  }, [activeL1Id]);

  const availableCategories = useMemo(() => currentPortfolio.categories, [currentPortfolio]);

  const availableSubCategories = useMemo(() => {
    if (activeL2Id === 'All') {
      return currentPortfolio.categories.flatMap(c => c.subCategories);
    }
    const cat = currentPortfolio.categories.find(c => c.id === activeL2Id);
    return cat ? cat.subCategories : [];
  }, [currentPortfolio, activeL2Id]);

  const filteredProducts = useMemo(() => {
    let prods = getAllProducts();

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return prods.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.categoryL2.toLowerCase().includes(q) ||
        p.subCategoryL3.toLowerCase().includes(q) ||
        p.portfolioL1.toLowerCase().includes(q) ||
        p.typicalRepaymentMode.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q)
      );
    }

    prods = prods.filter(p => p.portfolioL1 === currentPortfolio.name);

    if (activeL2Id !== 'All') {
      const cat = currentPortfolio.categories.find(c => c.id === activeL2Id);
      if (cat) {
        prods = prods.filter(p => p.categoryL2 === cat.name);
      }
    }

    if (activeL3Id !== 'All') {
      const sub = availableSubCategories.find(s => s.id === activeL3Id);
      if (sub) {
        prods = prods.filter(p => p.subCategoryL3 === sub.name);
      }
    }

    return prods;
  }, [currentPortfolio, activeL2Id, activeL3Id, searchQuery, availableSubCategories]);

  const aggregatedStats = useMemo(() => {
    const totalOut = filteredProducts.reduce((sum, p) => sum + scaleOut(p.metrics.outstanding), 0);
    const totalOver = filteredProducts.reduce((sum, p) => sum + scaleOver(p.metrics.overdue, p.metrics.outstanding), 0);
    const totalCount = filteredProducts.reduce((sum, p) => sum + scaleCount(p.metrics.count), 0);
    const avgRecov = filteredProducts.length
      ? Number((filteredProducts.reduce((sum, p) => sum + p.metrics.recoveryRate, 0) / filteredProducts.length).toFixed(1))
      : 0;
    const avgDefault = totalOut > 0 ? Math.round((totalOver / totalOut) * 1000) / 10 : 0;
    return { totalOut, totalOver, totalCount, avgRecov, avgDefault };
  }, [filteredProducts, scaleFactors]);

  const chartData = useMemo(() => {
    return filteredProducts.map(p => ({
      name: p.name.length > 18 ? p.name.substring(0, 16) + '…' : p.name,
      fullName: p.name,
      encours: Math.round(scaleOut(p.metrics.outstanding) / 1000),
      arrieres: Math.round(scaleOver(p.metrics.overdue, p.metrics.outstanding) / 1000),
      recouvrement: p.metrics.recoveryRate,
    }));
  }, [filteredProducts, scaleFactors]);

  const handleApplyFilter = (p: ProductL4) => {
    if (onSelectLevel) {
      onSelectLevel({
        portfolioL1: p.portfolioL1,
        categoryL2: p.categoryL2,
        subCategoryL3: p.subCategoryL3,
        productL4: p.name,
      });
    }
  };

  const getRiskLabel = (profile: string) => {
    switch (profile) {
      case 'Faible':
        return <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Risque Faible</span>;
      case 'Modéré':
        return <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">Risque Modéré</span>;
      case 'Élevé':
        return <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">Risque Élevé</span>;
      case 'Critique':
        return <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">Risque Critique</span>;
      default:
        return null;
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden transition-colors" id="hierarchical-portfolio-explorer">
      {/* En-tête */}
      <div className="p-5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-500/20 flex items-center justify-center shrink-0">
              <FolderTree size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Architecture Hiérarchique du Portefeuille Crédit
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                4 Niveaux BCT &amp; IFRS 9 · Portefeuille / Famille / Segment / Produit ou Concours
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[230px]">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Rechercher un produit, concours..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-800 dark:text-slate-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  ✕
                </button>
              )}
            </div>

            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'cards' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Fiches Produits
              </button>
              <button
                type="button"
                onClick={() => setViewMode('tree')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'tree' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Arborescence Complète
              </button>
              <button
                type="button"
                onClick={() => setViewMode('chart')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'chart' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Analytique
              </button>
            </div>
          </div>
        </div>

        {/* Résumé comptable synchronisé de la sélection */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Concours actifs</p>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-0.5">
              {aggregatedStats.totalCount} dossiers
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Encours sélection</p>
            <p className="text-sm font-bold text-blue-700 dark:text-blue-400 font-mono tabular-nums mt-0.5">
              {formatDT(aggregatedStats.totalOut)}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Arriérés / Impayés</p>
            <p className="text-sm font-bold text-rose-600 dark:text-rose-400 font-mono tabular-nums mt-0.5">
              {formatDT(aggregatedStats.totalOver)}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Part en retard</p>
            <p className="text-sm font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums mt-0.5">
              {aggregatedStats.avgDefault}%
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Taux apurement moyen</p>
            <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
              {aggregatedStats.avgRecov}%
            </p>
          </div>
        </div>
      </div>

      {/* Niveau 1 : Barre des portefeuilles macro */}
      {!searchQuery && (
        <div className="px-5 pt-4 pb-4 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Niveau 1 : Portefeuille Macro
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {PORTFOLIO_TAXONOMY.length} macro-portefeuilles · Total {formatDT(consolidatedOutstanding)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {PORTFOLIO_TAXONOMY.map((p) => {
              const isSelected = p.id === activeL1Id;
              const pOut = scaleOut(p.metrics.outstanding);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setActiveL1Id(p.id);
                    setActiveL2Id('All');
                    setActiveL3Id('All');
                  }}
                  className={`flex flex-col p-3 rounded-lg text-left transition-colors border ${
                    isSelected
                      ? 'bg-white dark:bg-slate-900 border-blue-600 dark:border-blue-500 ring-1 ring-blue-600/30'
                      : 'bg-white/80 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-900 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                      {p.code}
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {p.metrics.recoveryRate}%
                    </span>
                  </div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 mt-1.5 line-clamp-1">
                    {p.name}
                  </h4>
                  <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                    {formatDT(pOut)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Niveaux 2 & 3 */}
      {!searchQuery && viewMode !== 'tree' && (
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between mb-2">
                <span className="flex items-center gap-1.5">
                  <Layers size={13} className="text-blue-600 dark:text-blue-400" />
                  Niveau 2 : Famille de Crédit
                </span>
                {activeL2Id !== 'All' && (
                  <button
                    type="button"
                    onClick={() => { setActiveL2Id('All'); setActiveL3Id('All'); }}
                    className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    Voir toutes
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => { setActiveL2Id('All'); setActiveL3Id('All'); }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeL2Id === 'All'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Toutes ({availableCategories.length})
                </button>
                {availableCategories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => { setActiveL2Id(c.id); setActiveL3Id('All'); }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                      activeL2Id === c.id
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span>{c.name}</span>
                    <span className="font-mono text-[10px] opacity-80">
                      ({c.subCategories.flatMap(s => s.products).length})
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between mb-2">
                <span className="flex items-center gap-1.5">
                  <FolderTree size={13} className="text-emerald-600 dark:text-emerald-400" />
                  Niveau 3 : Segment
                </span>
                {activeL3Id !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setActiveL3Id('All')}
                    className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
                  >
                    Voir tous
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveL3Id('All')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeL3Id === 'All'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Tous ({availableSubCategories.length})
                </button>
                {availableSubCategories.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveL3Id(s.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                      activeL3Id === s.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span className="line-clamp-1">{s.name}</span>
                    <span className="font-mono text-[10px] opacity-80">({s.products.length})</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Vue 1 : Fiches Produits */}
      {viewMode === 'cards' && (
        <div className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              Niveau 4 : Produits &amp; Concours ({filteredProducts.length} concours répertoriés)
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Cliquez sur « Filtrer » pour consolider le tableau de bord sur ce concours
            </span>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 dark:bg-slate-950/50 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Aucun concours correspondant aux critères sélectionnés.</p>
              <button
                type="button"
                onClick={() => { setActiveL2Id('All'); setActiveL3Id('All'); setSearchQuery(''); }}
                className="mt-2 text-xs text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                Réinitialiser la sélection
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredProducts.map((prod) => {
                const pOut = scaleOut(prod.metrics.outstanding);
                const pOver = scaleOver(prod.metrics.overdue, prod.metrics.outstanding);
                return (
                  <div
                    key={prod.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 bg-white dark:bg-slate-900/80 transition-colors flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2 text-[11px]">
                        <span className="font-mono font-semibold text-slate-500 dark:text-slate-400">
                          {prod.code}
                        </span>
                        {getRiskLabel(prod.riskProfile)}
                      </div>

                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {prod.name}
                      </h4>

                      <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                        <p className="truncate">Famille : <span className="font-medium text-slate-700 dark:text-slate-300">{prod.categoryL2}</span></p>
                        <p className="truncate">Segment : <span className="font-medium text-slate-700 dark:text-slate-300">{prod.subCategoryL3}</span></p>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                        {prod.description}
                      </p>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Encours sous gestion</p>
                          <p className="font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-0.5">{formatDT(pOut)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Arriérés cumulés</p>
                          <p className="font-bold text-rose-600 dark:text-rose-400 font-mono tabular-nums mt-0.5">{formatDT(pOver)}</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                        <div className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                          <CalendarCheck size={12} />
                          <span className="truncate max-w-[160px]">{prod.typicalRepaymentMode}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyFilter(prod)}
                          className="flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                        >
                          <span>Filtrer</span>
                          <ArrowUpRight size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Vue 2 : Arborescence */}
      {viewMode === 'tree' && (
        <div className="p-5">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Arborescence Structurelle des 4 Niveaux de Portefeuille
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Déployez chaque embranchement jusqu&apos;aux produits et types de concours.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={expandAll}
                className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded font-medium transition-colors"
              >
                Tout Déployer
              </button>
              <button
                type="button"
                onClick={collapseAll}
                className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded font-medium transition-colors"
              >
                Tout Replier
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {PORTFOLIO_TAXONOMY.map((p1) => {
              const isP1Open = !!expandedNodes[p1.id];
              return (
                <div key={p1.id} className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div
                    onClick={() => toggleNode(p1.id)}
                    className="p-3.5 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100 dark:hover:bg-slate-800/70 cursor-pointer flex items-center justify-between transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      {isP1Open ? <ChevronDown size={15} className="text-blue-600 dark:text-blue-400" /> : <ChevronRight size={15} className="text-slate-400" />}
                      <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400">N1</span>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{p1.name}</h4>
                    </div>
                    <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                      <span className="text-slate-700 dark:text-slate-300 font-semibold">{formatDT(scaleOut(p1.metrics.outstanding))}</span>
                      <span className="text-rose-600 dark:text-rose-400">Impayés : {formatDT(scaleOver(p1.metrics.overdue, p1.metrics.outstanding))}</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{p1.metrics.recoveryRate}%</span>
                    </div>
                  </div>

                  {isP1Open && (
                    <div className="p-3 bg-white dark:bg-slate-900 space-y-2.5 pl-6 border-t border-slate-100 dark:border-slate-800">
                      {p1.categories.map((c2) => {
                        const isC2Open = !!expandedNodes[c2.id];
                        return (
                          <div key={c2.id} className="border border-slate-200/80 dark:border-slate-800 rounded-lg overflow-hidden">
                            <div
                              onClick={() => toggleNode(c2.id)}
                              className="p-2.5 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between transition-colors"
                            >
                              <div className="flex items-center gap-2">
                                {isC2Open ? <ChevronDown size={14} className="text-blue-600 dark:text-blue-400" /> : <ChevronRight size={14} className="text-slate-400" />}
                                <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">N2</span>
                                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{c2.name}</span>
                              </div>
                              <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                                <span className="text-slate-700 dark:text-slate-300">{formatDT(scaleOut(c2.metrics.outstanding))}</span>
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{c2.metrics.recoveryRate}%</span>
                              </div>
                            </div>

                            {isC2Open && (
                              <div className="p-2.5 bg-white dark:bg-slate-900 space-y-2 pl-6 border-t border-slate-100 dark:border-slate-800">
                                {c2.subCategories.map((s3) => {
                                  const isS3Open = !!expandedNodes[s3.id];
                                  return (
                                    <div key={s3.id} className="border border-slate-100 dark:border-slate-800 rounded-lg">
                                      <div
                                        onClick={() => toggleNode(s3.id)}
                                        className="p-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer flex items-center justify-between transition-colors"
                                      >
                                        <div className="flex items-center gap-2">
                                          {isS3Open ? <ChevronDown size={13} className="text-emerald-600 dark:text-emerald-400" /> : <ChevronRight size={13} className="text-slate-400" />}
                                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">N3</span>
                                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{s3.name}</span>
                                        </div>
                                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                          {s3.products.length} concours · {formatDT(scaleOut(s3.metrics.outstanding))}
                                        </span>
                                      </div>

                                      {isS3Open && (
                                        <div className="p-2 pl-7 space-y-1 bg-slate-50/50 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800">
                                          {s3.products.map((p4) => (
                                            <div
                                              key={p4.id}
                                              className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-md hover:bg-white dark:hover:bg-slate-900 text-xs transition-colors"
                                            >
                                              <div className="flex items-center gap-2">
                                                <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                                                  {p4.code}
                                                </span>
                                                <span className="font-semibold text-slate-900 dark:text-slate-100">{p4.name}</span>
                                              </div>
                                              <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                                                <span className="text-slate-700 dark:text-slate-300">{formatDT(scaleOut(p4.metrics.outstanding))}</span>
                                                <span className="text-rose-600 dark:text-rose-400">{formatDT(scaleOver(p4.metrics.overdue, p4.metrics.outstanding))}</span>
                                                {getRiskLabel(p4.riskProfile)}
                                                <button
                                                  type="button"
                                                  onClick={() => handleApplyFilter(p4)}
                                                  className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-500/25 font-semibold"
                                                >
                                                  Filtrer
                                                </button>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Vue 3 : Analytique */}
      {viewMode === 'chart' && (
        <div className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              Répartition des Encours et Arriérés par Type de Concours (en milliers DT)
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Consolidation BCT / RecovAI</span>
          </div>

          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 40 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  angle={-28}
                  textAnchor="end"
                  interval={0}
                />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                <Tooltip
                  formatter={(value: any, name: any) => [
                    `${new Intl.NumberFormat('fr-TN').format(Number(value) * 1000)} DT`,
                    name === 'encours' ? 'Encours sous gestion' : 'Arriérés / Impayés',
                  ]}
                  labelFormatter={(label) => `Concours : ${label}`}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="encours" name="Encours (k DT)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="arrieres" name="Arriérés (k DT)" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
