import {
  BarChart3,
  MapPin,
  Moon,
  Scale,
  ShoppingBasket,
  Sun,
  Tag,
} from 'lucide-react';
import { DHAKA_AREAS } from '../data/markets';
import { DhakaAreaId, Language, MainTab, ThemeMode } from '../types';
import { formatNumber } from '../utils/i18n';

interface HeaderProps {
  lang: Language;
  onToggleLang: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  areaId: DhakaAreaId;
  onChangeArea: (area: DhakaAreaId) => void;
  activeTab: MainTab;
  onChangeTab: (tab: MainTab) => void;
  /** Distinct products on the list. */
  cartItemCount: number;
  /** Total pieces across every line — a different number from the item count. */
  cartUnitCount: number;
  onOpenCartDrawer: () => void;
  onOpenReportModal: () => void;
  /** Opens the fair-price checker — "দোকানদার কত চাইছে?". */
  onOpenBargainChecker: () => void;
}

export function Header({
  lang,
  onToggleLang,
  theme,
  onToggleTheme,
  areaId,
  onChangeArea,
  activeTab,
  onChangeTab,
  cartItemCount,
  cartUnitCount,
  onOpenCartDrawer,
  onOpenReportModal,
  onOpenBargainChecker,
}: HeaderProps) {
  const navItems: { id: MainTab; labelBn: string; labelEn: string }[] = [
    { id: 'compare', labelBn: 'দাম তুলনা', labelEn: 'Compare' },
    { id: 'list', labelBn: 'আমার বাজার লিস্ট', labelEn: 'Bazar List' },
    { id: 'tcb', labelBn: 'টিসিবি ও আপডেট', labelEn: 'TCB & Trends' },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 h-14 border-b border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-[#0F1715]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => onChangeTab('compare')}
            className="flex items-center gap-2 shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-lg py-1"
          >
            <span className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0 font-bold text-base">
              ৳
            </span>
            <span className="hidden sm:inline text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap">
              {lang === 'bn' ? 'বাজারদর বিডি' : 'BazarDor BD'}
            </span>
          </button>

          {/* Zone 2: Desktop Navigation */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeTab(item.id)}
                  className={`relative py-4 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {lang === 'bn' ? item.labelBn : item.labelEn}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-700 dark:bg-emerald-400 rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Area, Language, Theme & Primary Cart Trigger */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Dhaka Area Selector */}
            <div className="relative flex items-center">
              <MapPin
                className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 absolute left-2.5 pointer-events-none"
                aria-hidden="true"
              />
              <select
                aria-label={lang === 'bn' ? 'এলাকা নির্বাচন করুন' : 'Select Dhaka area'}
                value={areaId}
                onChange={(e) => onChangeArea(e.target.value as DhakaAreaId)}
                className="h-9 pl-6 pr-5 text-xs sm:text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600 w-[104px] sm:w-auto sm:max-w-[165px] truncate cursor-pointer"
              >
                {DHAKA_AREAS.map((area) => (
                  <option key={area.id} value={area.id}>
                    {lang === 'bn' ? area.nameBn : area.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Bilingual Toggle */}
            <button
              type="button"
              onClick={onToggleLang}
              title={lang === 'bn' ? 'Switch to English' : 'বাংলায় দেখুন'}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'bn' ? 'EN' : 'বাংলা'}
            </button>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Primary Cart Drawer CTA */}
            <button
              type="button"
              onClick={onOpenCartDrawer}
              className="h-9 px-2 sm:px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBasket className="w-4 h-4 shrink-0" />
              <span className="hidden lg:inline">
                {lang === 'bn' ? 'বাজার লিস্ট' : 'Bazar List'}
              </span>
              {/* Both numbers, labelled: products and pieces are different.
                  On the narrowest screens only the total fits, so the split
                  breakdown appears once there is room for it. */}
              <span className="tabular-nums font-mono text-[11px] sm:text-xs bg-white/20 px-1.5 py-0.5 rounded whitespace-nowrap">
                <span className="hidden sm:inline">
                  {lang === 'bn'
                    ? `${formatNumber(cartItemCount, 'bn')}টি • ${formatNumber(cartUnitCount, 'bn')} পিস`
                    : `${cartItemCount} items • ${cartUnitCount} pcs`}
                </span>
                <span className="sm:hidden">
                  {formatNumber(cartUnitCount, lang)}
                </span>
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar (Thumb Zone) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F1715]/95 backdrop-blur-md"
      >
        <div className="h-[58px] grid grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => onChangeTab('compare')}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[11px] font-medium transition-colors ${
              activeTab === 'compare'
                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Scale className="w-5 h-5" />
            <span>{lang === 'bn' ? 'দাম' : 'Prices'}</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('list')}
            className={`relative flex flex-col items-center justify-center h-full gap-1 text-[11px] font-medium transition-colors ${
              activeTab === 'list'
                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <div className="relative">
              <ShoppingBasket className="w-5 h-5" />
              {cartItemCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-700 text-white text-[10px] font-mono tabular-nums flex items-center justify-center">
                  {formatNumber(cartItemCount, lang)}
                </span>
              )}
            </div>
            <span>{lang === 'bn' ? 'লিস্ট' : 'List'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenBargainChecker}
            className="flex flex-col items-center justify-center h-full gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400"
          >
            <Tag className="w-5 h-5" />
            <span>{lang === 'bn' ? 'দরদাম' : 'Bargain'}</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('tcb')}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[11px] font-medium transition-colors ${
              activeTab === 'tcb'
                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <BarChart3 className="w-5 h-5" />
            <span>{lang === 'bn' ? 'টিসিবি' : 'TCB'}</span>
          </button>
        </div>
        {/* Home-indicator inset, below the tap targets. */}
        <div className="h-[env(safe-area-inset-bottom)]" aria-hidden="true" />
      </nav>
    </>
  );
}
