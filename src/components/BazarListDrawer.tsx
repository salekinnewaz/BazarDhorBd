import { X } from 'lucide-react';
import { useEffect } from 'react';
import {
  CartItem,
  CartOptimizationResult,
  CrowdPriceReport,
  DhakaAreaId,
  InflationSummary,
  Language,
  PresetPackId,
  Product,
  ShoppingSession,
} from '../types';
import { SmartBazarList } from './SmartBazarList';

interface BazarListDrawerProps {
  isOpen: boolean;
  cart: CartItem[];
  products: Product[];
  optimization: CartOptimizationResult;
  areaId: DhakaAreaId;
  lang: Language;
  inflation: InflationSummary;
  shoppingSession: ShoppingSession;
  shoppingModeActive: boolean;
  crowdReports: CrowdPriceReport[];
  onClose: () => void;
  onUpdateQuantity: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onApplyPreset: (preset: PresetPackId, members: number) => void;
  onOpenProduct: (product: Product) => void;
  onOpenFullTab: () => void;
  onNotify: (message: string) => void;
  onToggleShoppingMode: (active: boolean) => void;
  onToggleChecked: (productId: string) => void;
  onRecordPrice: (productId: string, paidPrice: number, quantity: number) => void;
  onToggleShare: (share: boolean) => void;
  onShareCaptured: () => void;
}

export function BazarListDrawer({
  isOpen,
  cart,
  products,
  optimization,
  areaId,
  lang,
  inflation,
  shoppingSession,
  shoppingModeActive,
  crowdReports,
  onClose,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onApplyPreset,
  onOpenProduct,
  onOpenFullTab,
  onNotify,
  onToggleShoppingMode,
  onToggleChecked,
  onRecordPrice,
  onToggleShare,
  onShareCaptured,
}: BazarListDrawerProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'bn' ? 'আমার বাজার লিস্ট' : 'My Bazar List'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl h-full bg-[#F6F8F7] dark:bg-[#0B1110] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-white dark:bg-[#111917] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {lang === 'bn' ? 'স্মার্ট বাজার লিস্ট অপ্টিমাইজার' : 'Smart Bazar List Optimizer'}
            </h2>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullTab();
              }}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              {lang === 'bn' ? 'পূর্ণ পেজে খুলুন' : 'Open full-page view'}
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <SmartBazarList
            cart={cart}
            products={products}
            optimization={optimization}
            areaId={areaId}
            lang={lang}
            inflation={inflation}
            shoppingSession={shoppingSession}
            shoppingModeActive={shoppingModeActive}
            crowdReports={crowdReports}
            compact
            onUpdateQuantity={onUpdateQuantity}
            onRemoveItem={onRemoveItem}
            onClearCart={onClearCart}
            onApplyPreset={onApplyPreset}
            onOpenProduct={(p) => {
              onClose();
              onOpenProduct(p);
            }}
            onNotify={onNotify}
            onToggleShoppingMode={onToggleShoppingMode}
            onToggleChecked={onToggleChecked}
            onRecordPrice={onRecordPrice}
            onToggleShare={onToggleShare}
            onShareCaptured={onShareCaptured}
          />
        </div>
      </div>
    </div>
  );
}
