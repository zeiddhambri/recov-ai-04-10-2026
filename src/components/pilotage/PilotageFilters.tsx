import React, { useState, useEffect } from 'react';
import { Calendar, Filter, Archive, Building, MapPin, AlertTriangle, RefreshCw, FolderTree, ChevronDown, ChevronUp } from 'lucide-react';
import { TUNISIAN_INSTITUTIONS } from '@/data/institutions';
import { PORTFOLIO_TAXONOMY, getAllProducts, getAllCategories, getAllSubCategories } from '@/data/portfolioTaxonomy';

export interface FilterState {
  startDate: string;
  endDate: string;
  portfolio: string;
  institution: string;
  branch: string;
  riskLevel: string;
  portfolioL1?: string;
  categoryL2?: string;
  subCategoryL3?: string;
  productL4?: string;
}

export const DEFAULT_FILTER_START_DATE = '2026-11-01';
export const DEFAULT_FILTER_END_DATE = '2026-11-30';

interface PilotageFiltersProps {
  onFilter: (filters: FilterState) => void;
  initialFilters?: Partial<FilterState>;
}

export const PilotageFilters: React.FC<PilotageFiltersProps> = ({ onFilter, initialFilters }) => {
  const [showAdvancedLevels, setShowAdvancedLevels] = useState(false);
  const [filters, setFilters] = useState<FilterState>({
    startDate: initialFilters?.startDate || DEFAULT_FILTER_START_DATE,
    endDate: initialFilters?.endDate || DEFAULT_FILTER_END_DATE,
    portfolio: initialFilters?.portfolio || 'All',
    institution: initialFilters?.institution || 'All',
    branch: initialFilters?.branch || 'All',
    riskLevel: initialFilters?.riskLevel || 'All',
    portfolioL1: initialFilters?.portfolioL1 || 'All',
    categoryL2: initialFilters?.categoryL2 || 'All',
    subCategoryL3: initialFilters?.subCategoryL3 || 'All',
    productL4: initialFilters?.productL4 || 'All',
  });

  useEffect(() => {
    if (!initialFilters) return;
    setFilters((prev) => ({
      ...prev,
      startDate: initialFilters.startDate || prev.startDate,
      endDate: initialFilters.endDate || prev.endDate,
      portfolio: initialFilters.portfolio ?? prev.portfolio,
      institution: initialFilters.institution ?? prev.institution,
      branch: initialFilters.branch ?? prev.branch,
      riskLevel: initialFilters.riskLevel ?? prev.riskLevel,
      portfolioL1: initialFilters.portfolioL1 ?? prev.portfolioL1,
      categoryL2: initialFilters.categoryL2 ?? prev.categoryL2,
      subCategoryL3: initialFilters.subCategoryL3 ?? prev.subCategoryL3,
      productL4: initialFilters.productL4 ?? prev.productL4,
    }));
  }, [
    initialFilters?.institution,
    initialFilters?.portfolio,
    initialFilters?.portfolioL1,
    initialFilters?.categoryL2,
    initialFilters?.subCategoryL3,
    initialFilters?.productL4,
    initialFilters?.riskLevel,
    initialFilters?.branch,
    initialFilters?.startDate,
    initialFilters?.endDate,
  ]);

  const handleChange = (field: keyof FilterState, value: string) => {
    let updated = { ...filters, [field]: value };

    if (field === 'portfolioL1') {
      updated = {
        ...updated,
        categoryL2: 'All',
        subCategoryL3: 'All',
        productL4: 'All',
        portfolio: value !== 'All' ? value : 'All',
      };
    } else if (field === 'categoryL2') {
      updated = {
        ...updated,
        subCategoryL3: 'All',
        productL4: 'All',
        portfolio: value !== 'All' ? value : updated.portfolioL1 || 'All',
      };
    } else if (field === 'subCategoryL3') {
      updated = {
        ...updated,
        productL4: 'All',
        portfolio: value !== 'All' ? value : updated.categoryL2 || 'All',
      };
    } else if (field === 'productL4') {
      if (value !== 'All') {
        updated.portfolio = value;
      }
    }

    setFilters(updated);
    onFilter(updated);
  };

  const handleReset = () => {
    const cleared: FilterState = {
      startDate: DEFAULT_FILTER_START_DATE,
      endDate: DEFAULT_FILTER_END_DATE,
      portfolio: 'All',
      institution: 'All',
      branch: 'All',
      riskLevel: 'All',
      portfolioL1: 'All',
      categoryL2: 'All',
      subCategoryL3: 'All',
      productL4: 'All',
    };
    setFilters(cleared);
    onFilter(cleared);
  };

  const selectedP1 = PORTFOLIO_TAXONOMY.find(p => p.name === filters.portfolioL1 || p.id === filters.portfolioL1);
  const availableCategories = selectedP1 ? selectedP1.categories : getAllCategories();

  const selectedC2 = availableCategories.find(c => c.name === filters.categoryL2 || c.id === filters.categoryL2);
  const availableSubCategories = selectedC2
    ? selectedC2.subCategories
    : (selectedP1 ? selectedP1.categories.flatMap(c => c.subCategories) : getAllSubCategories());

  const selectedS3 = availableSubCategories.find(s => s.name === filters.subCategoryL3 || s.id === filters.subCategoryL3);
  const availableProducts = selectedS3
    ? selectedS3.products
    : (selectedC2
        ? selectedC2.subCategories.flatMap(s => s.products)
        : (selectedP1
            ? selectedP1.categories.flatMap(c => c.subCategories.flatMap(s => s.products))
            : getAllProducts()));

  const hasActiveTaxonomy = filters.portfolioL1 !== 'All' || filters.categoryL2 !== 'All' || filters.productL4 !== 'All';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 mb-6 transition-colors no-print">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 rounded-lg border border-emerald-200/70 dark:border-emerald-500/20">
            <Filter size={16} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <span>Filtres de consolidation</span>
              {hasActiveTaxonomy && (
                <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                  · Filtre portefeuille actif
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Consolidation multidimensionnelle BCT / IFRS 9 · Recalcul dynamique intégral
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAdvancedLevels(!showAdvancedLevels)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors border whitespace-nowrap shrink-0 ${
              showAdvancedLevels
                ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700'
            }`}
          >
            <FolderTree size={13} className="text-blue-600 dark:text-blue-400" />
            <span>Niveaux 1 à 4 Portefeuille</span>
            {showAdvancedLevels ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
            id="btn-filters-reset"
          >
            <RefreshCw size={12} />
            <span>Réinitialiser</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3.5">
        <div className="space-y-1.5">
          <label htmlFor="filter-start-date" className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
            <Calendar size={11} /> Date Début
          </label>
          <input
            type="date"
            value={filters.startDate}
            onChange={(e) => handleChange('startDate', e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-slate-950/70 focus:bg-white dark:focus:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none font-mono tabular-nums transition-colors text-slate-800 dark:text-slate-100"
            id="filter-start-date"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="filter-end-date" className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
            <Calendar size={11} /> Date Fin
          </label>
          <input
            type="date"
            value={filters.endDate}
            onChange={(e) => handleChange('endDate', e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-slate-950/70 focus:bg-white dark:focus:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none font-mono tabular-nums transition-colors text-slate-800 dark:text-slate-100"
            id="filter-end-date"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="filter-portfolio" className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
            <Archive size={11} /> Portefeuille Global
          </label>
          <select
            value={filters.portfolio}
            onChange={(e) => handleChange('portfolio', e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-slate-950/70 focus:bg-white dark:focus:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none transition-colors text-slate-800 dark:text-slate-100 font-medium"
            id="filter-portfolio"
          >
            <option value="All">Tous les portefeuilles</option>
            <optgroup label="Niveau 1 : Portefeuilles Macro">
              {PORTFOLIO_TAXONOMY.map(p => (
                <option key={p.id} value={p.name}>{p.name}</option>
              ))}
            </optgroup>
            <optgroup label="Niveau 2 : Familles de Crédits">
              <option value="Crédits de trésorerie">Crédits de trésorerie</option>
              <option value="Crédits d'investissement">Crédits d'investissement</option>
              <option value="Crédits aux particuliers">Crédits aux particuliers</option>
              <option value="Commerce extérieur">Commerce extérieur</option>
              <option value="Leasing">Leasing (Crédit-bail)</option>
              <option value="Factoring">Affacturage / Factoring</option>
              <option value="Microfinance">Microfinance</option>
            </optgroup>
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="filter-institution" className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
            <Building size={11} /> Institution
          </label>
          <select
            value={filters.institution}
            onChange={(e) => handleChange('institution', e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-slate-950/70 focus:bg-white dark:focus:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none transition-colors text-slate-800 dark:text-slate-100 font-medium"
            id="filter-institution"
          >
            <option value="All">Toutes institutions</option>
            <optgroup label="Banques Résidentes (BCT)">
              {TUNISIAN_INSTITUTIONS.filter(i => i.category === 'banque_residente').map(inst => (
                <option key={inst.id} value={inst.code}>
                  {inst.code} — {inst.fullName || inst.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Banques Non-Résidentes / Offshore">
              {TUNISIAN_INSTITUTIONS.filter(i => i.category === 'banque_offshore').map(inst => (
                <option key={inst.id} value={inst.code}>
                  {inst.code} — {inst.fullName || inst.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Microfinance (IMF Agréées ACM)">
              {TUNISIAN_INSTITUTIONS.filter(i => i.category === 'microfinance').map(inst => (
                <option key={inst.id} value={inst.code}>
                  {inst.code}
                </option>
              ))}
            </optgroup>
            <optgroup label="Leasing & Factoring">
              {TUNISIAN_INSTITUTIONS.filter(i => i.category === 'leasing_factoring').map(inst => (
                <option key={inst.id} value={inst.code}>
                  {inst.code}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="filter-branch" className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
            <MapPin size={11} /> Branche / Agence
          </label>
          <select
            value={filters.branch}
            onChange={(e) => handleChange('branch', e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-slate-950/70 focus:bg-white dark:focus:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none transition-colors text-slate-800 dark:text-slate-100 font-medium"
            id="filter-branch"
          >
            <option value="All">Toutes les agences</option>
            <option value="Tunis Centre">Tunis Centre</option>
            <option value="Tunis Belvédère">Tunis Belvédère</option>
            <option value="Lac Tunis">Lac Tunis</option>
            <option value="Sousse Corniche">Sousse Corniche</option>
            <option value="Sfax El Jadida">Sfax El Jadida</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="filter-risk" className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
            <AlertTriangle size={11} /> Niveau Risque
          </label>
          <select
            value={filters.riskLevel}
            onChange={(e) => handleChange('riskLevel', e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-slate-950/70 focus:bg-white dark:focus:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none transition-colors text-slate-800 dark:text-slate-100 font-medium"
            id="filter-risk"
          >
            <option value="All">Tous les risques</option>
            <option value="Faible">Faible</option>
            <option value="Moyen">Moyen</option>
            <option value="Élevé">Élevé</option>
            <option value="Critique">Critique</option>
          </select>
        </div>
      </div>

      {showAdvancedLevels && (
        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 -mx-5 -mb-5 p-5 rounded-b-xl">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <FolderTree size={14} className="text-blue-600 dark:text-blue-400" />
              Segmentation 4 Niveaux (Portefeuille &gt; Famille &gt; Sous-Catégorie &gt; Produit)
            </span>
            {(filters.portfolioL1 !== 'All' || filters.categoryL2 !== 'All' || filters.subCategoryL3 !== 'All' || filters.productL4 !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  const resetLevels = {
                    ...filters,
                    portfolioL1: 'All',
                    categoryL2: 'All',
                    subCategoryL3: 'All',
                    productL4: 'All',
                    portfolio: 'All',
                  };
                  setFilters(resetLevels);
                  onFilter(resetLevels);
                }}
                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                Réinitialiser les 4 niveaux
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label htmlFor="filter-level1-portfolio" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Niveau 1 : Portefeuille
              </label>
              <select
                value={filters.portfolioL1}
                onChange={(e) => handleChange('portfolioL1', e.target.value)}
                className="w-full text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 outline-none font-medium text-slate-800 dark:text-slate-100"
                id="filter-level1-portfolio"
              >
                <option value="All">Tous les portefeuilles macro</option>
                {PORTFOLIO_TAXONOMY.map(p => (
                  <option key={p.id} value={p.name}>{p.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="filter-level2-category" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Niveau 2 : Famille de Crédit
              </label>
              <select
                value={filters.categoryL2}
                onChange={(e) => handleChange('categoryL2', e.target.value)}
                className="w-full text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 outline-none font-medium text-slate-800 dark:text-slate-100"
                id="filter-level2-category"
              >
                <option value="All">Toutes les familles ({availableCategories.length})</option>
                {availableCategories.map(c => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="filter-level3-subcategory" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Niveau 3 : Segment
              </label>
              <select
                value={filters.subCategoryL3}
                onChange={(e) => handleChange('subCategoryL3', e.target.value)}
                className="w-full text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 outline-none font-medium text-slate-800 dark:text-slate-100"
                id="filter-level3-subcategory"
              >
                <option value="All">Tous les segments ({availableSubCategories.length})</option>
                {availableSubCategories.map(s => (
                  <option key={s.id} value={s.name}>{s.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="filter-level4-product" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Niveau 4 : Produit / Concours
              </label>
              <select
                value={filters.productL4}
                onChange={(e) => handleChange('productL4', e.target.value)}
                className="w-full text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 outline-none font-medium text-slate-800 dark:text-slate-100"
                id="filter-level4-product"
              >
                <option value="All">Tous les types de concours ({availableProducts.length})</option>
                {availableProducts.map(p => (
                  <option key={p.id} value={p.name}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
