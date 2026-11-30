import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import {
  Home,
  LayoutDashboard, BarChart3, PieChart, FileText,
  Briefcase, Building, Coins, Package,
  CheckSquare, RefreshCw, Calendar, MapPin, CheckCircle2,
  ShieldAlert, Gavel, Scale, Shield, Receipt, FolderPlus,
  Zap, Sliders, Smartphone, Workflow,
  Users, Settings, Cable, Database, KeyRound,
  ShieldCheck, LogOut, ChevronDown,
  Brain, Moon, Sun, Monitor, Award
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth, DemoPersona } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { toast } from '@/hooks/use-toast';
import { api } from '@/services/api';

interface SidebarSubItem {
  name: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  path: string;
  tab?: string;
}

interface SidebarGroup {
  id: string;
  title: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  items: SidebarSubItem[];
}

const sidebarGroups: SidebarGroup[] = [
  {
    id: 'pilotage',
    title: 'Pilotage',
    icon: LayoutDashboard,
    items: [
      { name: 'Tableau de bord global', icon: LayoutDashboard, path: '/pilotage/tableau-de-bord-global' },
      { name: 'Indicateurs recouvrement', icon: BarChart3, path: '/pilotage/indicateurs-recouvrement' },
      { name: 'Indicateurs contentieux', icon: PieChart, path: '/pilotage/indicateurs-contentieux' },
      { name: 'KPIs & Incentives', icon: Award, path: '/pilotage/kpis-incentives' },
      { name: 'Rapports', icon: FileText, path: '/pilotage/rapports' }
    ]
  },
  {
    id: 'portefeuilles',
    title: 'Portefeuilles',
    icon: Briefcase,
    items: [
      { name: 'Tous les portefeuilles', icon: Briefcase, path: '/portefeuilles/tous' },
      { name: 'Microfinance', icon: Building, path: '/portefeuilles/microfinance' },
      { name: 'Affacturage / Factoring', icon: Coins, path: '/portefeuilles/factoring' },
      { name: 'Leasing', icon: Package, path: '/portefeuilles/leasing' }
    ]
  },
  {
    id: 'recouvrement',
    title: 'Recouvrement',
    icon: FileText,
    items: [
      { name: 'Fiche Débiteur 360°', icon: Users, path: '/client-360' },
      { name: 'Dossiers de recouvrement', icon: FileText, path: '/dossiers' },
      { name: 'Tâches du jour', icon: CheckSquare, path: '/recouvrement/taches' },
      { name: 'Relances', icon: RefreshCw, path: '/relances' },
      { name: 'Promesses de paiement', icon: Calendar, path: '/recouvrement/promesses' },
      { name: 'Visites terrain', icon: MapPin, path: '/recouvrement/visites' },
      { name: 'Paiements récupérés', icon: CheckCircle2, path: '/recouvrement/paiements' }
    ]
  },
  {
    id: 'contentieux',
    title: 'Contentieux',
    icon: Scale,
    items: [
      { name: 'Nouveaux dossiers', icon: FolderPlus, path: '/litigation', tab: 'nouveaux-dossiers' },
      { name: 'Dossiers contentieux', icon: Gavel, path: '/litigation' },
      { name: 'Pré-contentieux', icon: ShieldAlert, path: '/litigation', tab: 'pre-contentieux' },
      { name: 'Actions juridiques', icon: Scale, path: '/litigation', tab: 'actions' },
      { name: 'Documents juridiques', icon: FileText, path: '/litigation', tab: 'documents' },
      { name: 'Garanties & cautions', icon: Shield, path: '/litigation', tab: 'garanties' },
      { name: 'Frais contentieux', icon: Receipt, path: '/litigation', tab: 'frais' }
    ]
  },
  {
    id: 'credit_ifrs9',
    title: 'Octroi & IFRS 9',
    icon: Brain,
    items: [
      { name: 'Nouveau Dossier', icon: CheckCircle2, path: '/credit-ifrs9/nouveau' },
      { name: 'Mes Analyses', icon: FileText, path: '/credit-ifrs9/analyses' },
      { name: 'Historique', icon: Database, path: '/credit-ifrs9/historique' },
      { name: 'Modèles Sectoriels', icon: Shield, path: '/credit-ifrs9/modeles' },
      { name: 'Paramètres Moteur', icon: Sliders, path: '/credit-ifrs9/parametres' }
    ]
  },
  {
    id: 'automatisation',
    title: 'Automatisation',
    icon: Zap,
    items: [
      { name: 'Moteur de relance', icon: Zap, path: '/automatisation/moteur-relance' },
      { name: 'Règles d’escalade', icon: Sliders, path: '/automatisation/regles-escalade' },
      { name: 'Modèles SMS / Email / WhatsApp', icon: Smartphone, path: '/automatisation/modeles-messages' },
      { name: 'Workflows', icon: Workflow, path: '/automatisation/workflows' }
    ]
  },
  {
    id: 'administration',
    title: 'Administration & Core Banking',
    icon: Settings,
    items: [
      { name: 'Connecteurs Bancaires & BCT', icon: Cable, path: '/integrations-bancaires' },
      { name: 'Utilisateurs & rôles', icon: Users, path: '/settings', tab: 'utilisateurs' },
      { name: 'Institutions / agences', icon: Building, path: '/settings', tab: 'institutions' },
      { name: 'Paramètres métier', icon: Settings, path: '/settings' },
      { name: 'Audit logs', icon: Database, path: '/settings', tab: 'audit' },
      { name: 'Sécurité & SGBD Bancaire', icon: KeyRound, path: '/enterprise-security' }
    ]
  }
];

const PERSONA_LABELS: Record<DemoPersona, string> = {
  directeur: 'Directeur des Risques',
  superviseur: 'Superviseur Recouvrement',
  agent: 'Chargé / Juriste',
};

export default function AppSidebar() {
  const { user, role, activePersona, switchDemoRole, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [switchingRole, setSwitchingRole] = useState(false);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    pilotage: true,
    portefeuilles: true,
    recouvrement: false,
    contentieux: false,
    credit_ifrs9: false,
    automatisation: false,
    administration: false,
  });

  useEffect(() => {
    sidebarGroups.forEach((group) => {
      const hasActiveItem = group.items.some((item) => {
        const isPathMatch = location.pathname === item.path;
        if (!isPathMatch) return false;
        if (item.tab) {
          return (
            location.search.toLowerCase().includes(item.tab.toLowerCase()) ||
            location.hash.toLowerCase().includes(item.tab.toLowerCase())
          );
        }
        return true;
      });

      if (hasActiveItem) {
        setExpandedGroups((prev) => ({ ...prev, [group.id]: true }));
      }
    });
  }, [location.pathname, location.search, location.hash]);

  const handleSignOut = async () => {
    await signOut();
    toast({ title: 'Déconnexion', description: 'Session clôturée.' });
    navigate('/', { replace: true });
  };

  const handlePersonaChange = async (persona: DemoPersona) => {
    if (persona === activePersona || switchingRole) return;
    setSwitchingRole(true);
    try {
      const updated = await switchDemoRole(persona);
      toast({
        title: 'Profil actif mis à jour',
        description: `Vue active : ${updated.title || PERSONA_LABELS[persona]}`,
      });
    } catch (err: any) {
      toast({
        title: 'Changement de profil indisponible',
        description: err?.message || 'Réservé aux sessions de démonstration.',
        variant: 'destructive',
      });
    } finally {
      setSwitchingRole(false);
    }
  };

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const isSubItemActive = (item: SidebarSubItem) => {
    const isPathMatch = location.pathname === item.path;
    if (!isPathMatch) return false;
    if (item.tab) {
      return (
        location.search.toLowerCase().includes(item.tab.toLowerCase()) ||
        location.hash.toLowerCase().includes(item.tab.toLowerCase())
      );
    }
    const otherTabsOnSamePage = sidebarGroups
      .flatMap((g) => g.items)
      .filter((i) => i.path === item.path && i.tab);

    const hasAnyTabActive = otherTabsOnSamePage.some((i) =>
      location.search.toLowerCase().includes(i.tab?.toLowerCase() || '') ||
      location.hash.toLowerCase().includes(i.tab?.toLowerCase() || '')
    );

    return !hasAnyTabActive;
  };

  const isGroupActive = (group: SidebarGroup) => {
    return group.items.some((item) => isSubItemActive(item));
  };

  const { theme, resolvedTheme, setTheme, toggleTheme } = useTheme();
  const displayName =
    (user as any)?.title ||
    (user?.user_metadata as { full_name?: string } | undefined)?.full_name ||
    (user as any)?.name ||
    user?.email ||
    'Directeur des Risques';
  const emailLabel = user?.email || 'directeur@recovai.tn';
  const initial = (displayName[0] || 'R').toUpperCase();

  const [paymentAlertCount, setPaymentAlertCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    const fetchSummary = async () => {
      if (!user) return;
      try {
        const data = await api.recouvrement.getSummary();
        if (active && typeof data?.pendingPaymentsAlertCount === 'number') {
          setPaymentAlertCount(data.pendingPaymentsAlertCount);
        }
      } catch {
        // silent
      }
    };
    fetchSummary();
    const handler = () => fetchSummary();
    window.addEventListener('recovai:recouvrement-updated', handler);
    return () => {
      active = false;
      window.removeEventListener('recovai:recouvrement-updated', handler);
    };
  }, [user, location.pathname]);

  const roleBadgeLabel =
    role === 'admin' ? 'Admin · Risques' : role === 'manager' ? 'Superviseur' : 'Opérationnel';

  return (
    <aside className="w-72 h-screen bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 flex flex-col border-r border-slate-200 dark:border-slate-800 fixed left-0 top-0 z-50 transition-colors duration-200 no-print">
      {/* Header Marque & Portail */}
      <div className="px-5 pt-5 pb-4 shrink-0 border-b border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center gap-2 hover:opacity-85 transition-opacity">
            <span className="text-crimson text-xl leading-none">✦</span>
            <span className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              RecovAI
            </span>
          </Link>
          <button
            onClick={toggleTheme}
            title={`Basculer le thème (Actuel: ${resolvedTheme === 'dark' ? 'Sombre' : 'Clair'})`}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            {resolvedTheme === 'dark' ? <Moon size={14} className="text-amber-400" /> : <Sun size={14} className="text-amber-500" />}
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <ShieldCheck size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Portail Institutionnel</span>
          </span>
          <span className="font-mono text-[10px] font-semibold text-slate-600 dark:text-slate-300">
            {roleBadgeLabel}
          </span>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-slate-700 scrollbar-track-transparent">
        <div>
          <Link
            to="/"
            className={cn(
              'flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors',
              location.pathname === '/'
                ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/70'
            )}
          >
            <Home size={15} className="shrink-0" />
            <span>Accueil</span>
          </Link>
        </div>

        {sidebarGroups.map((group) => {
          const GroupIcon = group.icon;
          const isExpanded = expandedGroups[group.id];
          const isActive = isGroupActive(group);

          return (
            <div key={group.id} className="space-y-1">
              <button
                onClick={() => toggleGroup(group.id)}
                className={cn(
                  'w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors text-left',
                  isActive
                    ? 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/10'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/70'
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <GroupIcon size={15} className={cn('shrink-0', isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-400')} />
                  <span className="leading-snug">{group.title}</span>
                </div>
                <ChevronDown
                  size={14}
                  className={cn(
                    'shrink-0 transition-transform text-slate-400',
                    isExpanded ? 'rotate-180' : 'rotate-0'
                  )}
                />
              </button>

              {isExpanded && (
                <div className="pl-3 ml-2.5 border-l border-slate-200 dark:border-slate-800 space-y-0.5 mt-1">
                  {group.items.map((item, itemIdx) => {
                    const ItemIcon = item.icon;
                    const active = isSubItemActive(item);
                    const isPaymentsAlertItem = item.path === '/recouvrement/paiements';

                    return (
                      <Link
                        key={itemIdx}
                        to={item.tab ? `${item.path}?tab=${item.tab}` : item.path}
                        className={cn(
                          'flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11.5px] font-medium transition-colors',
                          active
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        )}
                      >
                        <ItemIcon
                          size={14}
                          className={cn(
                            'shrink-0',
                            active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                          )}
                        />
                        <span className="leading-tight break-words">{item.name}</span>
                        {isPaymentsAlertItem && paymentAlertCount > 0 && (
                          <span
                            title={`${paymentAlertCount} paiement(s) en attente de validation ou rejeté(s)`}
                            className="ml-auto min-w-[18px] h-[18px] px-1.5 rounded-md bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0"
                          >
                            {paymentAlertCount}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer Thème + Profil Utilisateur lisible sans troncature */}
      <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2.5 bg-slate-50/70 dark:bg-slate-900/50">
        {/* Sélecteur Clair / Sombre / Auto */}
        <div className="bg-slate-200/70 dark:bg-slate-800 p-1 rounded-lg flex items-center justify-between text-[11px]">
          <button
            onClick={() => setTheme('light')}
            className={cn(
              'flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md font-medium transition-colors',
              theme === 'light'
                ? 'bg-white text-slate-900 shadow-sm font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            )}
            title="Thème Clair"
          >
            <Sun size={12} className={theme === 'light' ? 'text-amber-500' : ''} />
            <span>Clair</span>
          </button>
          <button
            onClick={() => setTheme('dark')}
            className={cn(
              'flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md font-medium transition-colors',
              theme === 'dark'
                ? 'bg-slate-950 text-white shadow-sm font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            )}
            title="Thème Sombre"
          >
            <Moon size={12} className={theme === 'dark' ? 'text-amber-400' : ''} />
            <span>Sombre</span>
          </button>
          <button
            onClick={() => setTheme('system')}
            className={cn(
              'flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md font-medium transition-colors',
              theme === 'system'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            )}
            title="Thème Système (Auto)"
          >
            <Monitor size={12} />
            <span>Auto</span>
          </button>
        </div>

        {/* Carte Profil Utilisateur & Bascule rapide Comité */}
        <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 space-y-2">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 flex items-center justify-center font-bold text-xs shrink-0">
              {initial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words">
                {displayName}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight break-all mt-0.5">
                {emailLabel}
              </div>
            </div>
          </div>

          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-700/70">
            <label htmlFor="sidebar-role-switcher" className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Profil de démonstration
            </label>
            <select
              id="sidebar-role-switcher"
              value={activePersona}
              disabled={switchingRole}
              onChange={(e) => handlePersonaChange(e.target.value as DemoPersona)}
              className="w-full text-[11px] font-medium rounded-md px-2 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="directeur">Directeur des Risques / Admin</option>
              <option value="superviseur">Superviseur Recouvrement & Contentieux</option>
              <option value="agent">Chargé de Recouvrement / Juriste</option>
            </select>
          </div>
        </div>

        <button
          onClick={handleSignOut}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer"
        >
          <LogOut size={15} />
          <span>Déconnexion</span>
        </button>
      </div>
    </aside>
  );
}
