import {
  Check,
  Copy,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Split,
  Trash2,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { DHAKA_AREAS } from '../data/markets';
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
import { formatNumber, formatTaka } from '../utils/i18n';
import { formatWhatsAppShareList, buildWhatsAppShareUrl } from '../utils/optimizer';
import { formatInflationHeadline } from '../utils/insights';
import {
  estimatePackCost,
  formatUnitSwapTip,
  findUnitSwapTip,
  getPresetPack,
  MAX_MEMBERS,
  MIN_MEMBERS,
  PRESET_PACKS,
  scalePresetPack,
} from '../utils/presets';
import { ShoppingModePanel } from './ShoppingModePanel';

interface SmartBazarListProps {
  cart: CartItem[];
  products: Product[];
  optimization: CartOptimizationResult;
  areaId: DhakaAreaId;
  lang: Language;
  inflation: InflationSummary;
  shoppingSession: ShoppingSession;
  /** Live crowd reports — used to price the local-bazar estimates. */
  crowdReports: CrowdPriceReport[];
  compact?: boolean;
  onUpdateQuantity: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onApplyPreset: (preset: PresetPackId, members: number) => void;
  onOpenProduct: (product: Product) => void;
  onNotify: (message: string) => void;
  /** Shopping Mode callbacks. */
  onToggleShoppingMode: (active: boolean) => void;
  onToggleChecked: (productId: string) => void;
  onRecordPrice: (productId: string, paidPrice: number, quantity: number) => void;
  onToggleShare: (share: boolean) => void;
  onShareCaptured: () => void;
  /** True while Shopping Mode is on. */
  shoppingModeActive: boolean;
}

export function SmartBazarList({
  cart,
  products,
  optimization,
  areaId,
  lang,
  inflation,
  shoppingSession,
  crowdReports,
  compact = false,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onApplyPreset,
  onOpenProduct,
  onNotify,
  onToggleShoppingMode,
  onToggleChecked,
  onRecordPrice,
  onToggleShare,
  onShareCaptured,
  shoppingModeActive,
}: SmartBazarListProps) {
  const [copied, setCopied] = useState(false);
  const [showSharePreview, setShowSharePreview] = useState(false);
  const [members, setMembers] = useState(4);
  const [activePreset, setActivePreset] = useState<PresetPackId>('family');

  const area = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];
  const best = optimization.bestSinglePlatform;
  const maxTotal = optimization.mostExpensivePlatform?.total ?? 1;

  const shareText = formatWhatsAppShareList(
    cart,
    products,
    optimization,
    areaId,
    lang,
  );

  const whatsAppUrl = buildWhatsAppShareUrl(shareText);

  /**
   * The WhatsApp button opens `wa.me` in a new tab. The text is copied first
   * so that the shopper has a copy in the clipboard even when WhatsApp
   * Web fails to load the pre-filled message.
   */
  const handleWhatsAppShare = () => {
    navigator.clipboard
      ?.writeText(shareText)
      .catch(() => {
        /* The link still carries the text — the clipboard copy is a bonus. */
      });
    onNotify(
      lang === 'bn'
        ? 'হোয়াটসঅ্যাপে খুলছে…'
        : 'Opening WhatsApp…',
    );
  };

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      onNotify(
        lang === 'bn'
          ? 'হোয়াটসঅ্যাপে শেয়ারের জন্য বাজার লিস্ট কপি হয়েছে!'
          : 'WhatsApp-ready Bazar List copied to clipboard!',
      );
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setShowSharePreview(true);
      onNotify(
        lang === 'bn'
          ? 'নিচের বক্স থেকে টেক্সট কপি করুন।'
          : 'Select and copy the formatted list below.',
      );
    }
  };

  /** The pack as it would be loaded for the current member count. */
  const previewItems = scalePresetPack(getPresetPack(activePreset), members);
  const previewCost = estimatePackCost(previewItems, products, areaId);

  if (cart.length === 0) {
    return (
      <div className="space-y-4">
        {/* Preset packs & member scaler — available even with an empty list. */}
        <PresetPacksStrip
          activePreset={activePreset}
          members={members}
          previewCost={previewCost}
          previewCount={previewItems.reduce((sum, i) => sum + i.quantity, 0)}
          lang={lang}
          onSelectPreset={(id) => {
            setActivePreset(id);
            // Each pack is authored for its own household size, so picking a
            // pack resets the slider to that size.
            const pack = getPresetPack(id);
            setMembers(pack.baseMembers);
            onApplyPreset(id, pack.baseMembers);
            onNotify(
              lang === 'bn'
                ? `${pack.nameBn} লোড হয়েছে (${formatNumber(pack.baseMembers, 'bn')} জন)`
                : `${pack.nameEn} loaded for ${pack.baseMembers} member(s)`,
            );
          }}
          onChangeMembers={(m) => {
            setMembers(m);
            onApplyPreset(activePreset, m);
          }}
        />

        <div className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 mx-auto flex items-center justify-center">
            <ShoppingBag className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {lang === 'bn' ? 'আপনার বাজার লিস্ট এখনো খালি' : 'Your Bazar List is empty'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {lang === 'bn'
                ? 'পণ্য যোগ করুন, আমরা ৫টি অনলাইন স্টোর ও ডেলিভারি ফি হিসাব করে সবচেয়ে সাশ্রয়ী বাজারের উপায় বের করে দেব।'
                : 'Add items and we will compute the exact cheapest online store (including delivery fees) plus Local Bazar split savings.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        compact
          ? 'space-y-5'
          : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
      }
    >
      {/* Left Column: Cart Items */}
      <div className={compact ? 'space-y-3' : 'lg:col-span-5 space-y-3'}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {lang === 'bn'
              ? `নির্বাচিত পণ্য (${formatNumber(cart.length, 'bn')}টি পণ্য • ${formatNumber(
                  cart.reduce((sum, item) => sum + item.quantity, 0),
                  'bn',
                )} পিস)`
              : `Your Items (${cart.length} products • ${cart.reduce(
                  (sum, item) => sum + item.quantity,
                  0,
                )} pcs)`}
          </h2>
          <button
            type="button"
            onClick={onClearCart}
            className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
          >
            {lang === 'bn' ? 'সব মুছুন' : 'Clear all'}
          </button>
        </div>

        {/* Personal inflation tracker */}
        <InflationCard inflation={inflation} lang={lang} />

        {/* Preset packs & member scaler */}
        <PresetPacksStrip
          activePreset={activePreset}
          members={members}
          previewCost={previewCost}
          previewCount={previewItems.reduce((sum, i) => sum + i.quantity, 0)}
          lang={lang}
          onSelectPreset={(id) => {
            setActivePreset(id);
            // Each pack is authored for its own household size, so picking a
            // pack resets the slider to that size. Otherwise a one-person
            // pack loaded at four people would silently quadruple.
            const pack = getPresetPack(id);
            setMembers(pack.baseMembers);
            onApplyPreset(id, pack.baseMembers);
          }}
          onChangeMembers={(m) => {
            setMembers(m);
            onApplyPreset(activePreset, m);
          }}
        />

        {/* Shopping Mode toggle */}
        <button
          type="button"
          onClick={() => onToggleShoppingMode(!shoppingModeActive)}
          aria-pressed={shoppingModeActive}
          className={`w-full rounded-2xl border p-3.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
            shoppingModeActive
              ? 'bg-emerald-700 border-emerald-700 text-white'
              : 'bg-white dark:bg-[#131C1A] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/60'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <ShoppingCart
              className={`w-5 h-5 shrink-0 ${
                shoppingModeActive ? 'text-white' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            />
            <span className="min-w-0 text-left">
              <span className="block text-sm font-bold">
                {lang === 'bn' ? 'বাজার মোড (Shopping Mode)' : 'Shopping Mode'}
              </span>
              <span
                className={`block text-[11px] ${
                  shoppingModeActive
                    ? 'text-emerald-50'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {lang === 'bn'
                  ? 'বাজারে গিয়ে টিক দিন ও আসল দাম লিখুন'
                  : 'Tick items off in the bazar and record what you paid'}
              </span>
            </span>
          </span>

          {/* Toggle track */}
          <span
            className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${
              shoppingModeActive ? 'bg-white/30' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
                shoppingModeActive ? 'left-[22px]' : 'left-0.5'
              }`}
            />
          </span>
        </button>

        {/* Shopping Mode panel */}
        {shoppingModeActive && (
          <ShoppingModePanel
            session={shoppingSession}
            products={products}
            crowdReports={crowdReports}
            areaId={areaId}
            lang={lang}
            onToggleChecked={onToggleChecked}
            onRecordPrice={onRecordPrice}
            onToggleShare={onToggleShare}
            onShareCaptured={onShareCaptured}
          />
        )}

        {/* The item list — hidden in Shopping Mode, where the panel replaces it. */}
        {!shoppingModeActive && (
          <div className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            {cart.map((item) => {
              const product = products.find((p) => p.id === item.productId);
              if (!product) return null;
              const bestOffer = best
                ? product.platformPrices.find((p) => p.platformId === best.platform.id)
                : product.platformPrices[0];
              const unitPrice = bestOffer?.price ?? 0;

              const swapTip = findUnitSwapTip(product, products);

              return (
                <div
                  key={item.productId}
                  className="p-3.5 sm:p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onOpenProduct(product)}
                      className="text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 truncate block w-full cursor-pointer"
                    >
                      {lang === 'bn' ? product.nameBn : product.nameEn}
                    </button>
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                      <span>
                        {product.isFreshProduce
                          ? lang === 'bn'
                            ? 'কাঁচাপণ্য'
                            : 'Fresh produce'
                          : lang === 'bn'
                            ? 'প্যাকেটজাত'
                            : 'Packaged'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatTaka(unitPrice, lang)} × {formatNumber(item.quantity, lang)} ={' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {formatTaka(unitPrice * item.quantity, lang)}
                        </strong>
                      </span>
                    </div>

                    {/* Smart unit swap tip */}
                    {swapTip && (
                      <p className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatUnitSwapTip(swapTip, products, lang)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(item.productId, -1)}
                        aria-label="Decrease"
                        className="w-8 h-8 flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-l-lg cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-7 text-center font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-white">
                        {formatNumber(item.quantity, lang)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(item.productId, 1)}
                        aria-label="Increase"
                        className="w-8 h-8 flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-r-lg cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.productId)}
                      aria-label={lang === 'bn' ? 'মুছে ফেলুন' : 'Remove item'}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* WhatsApp Share Action */}
        <div className="space-y-2">
          <div className="flex gap-2">
            <a
              href={whatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleWhatsAppShare}
              className="flex-1 h-11 px-4 rounded-xl bg-[#25D366] hover:bg-[#1eb356] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'হোয়াটসঅ্যাপে শেয়ার'
                  : 'Share on WhatsApp'}
              </span>
            </a>

            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="flex-1 h-11 px-4 rounded-xl bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>
                {copied
                  ? lang === 'bn'
                    ? 'কপি হয়েছে!'
                    : 'Copied!'
                  : lang === 'bn'
                    ? 'কপি করুন'
                    : 'Copy'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowSharePreview((v) => !v)}
              aria-expanded={showSharePreview}
              className="h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C1A] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {lang === 'bn' ? 'প্রিভিউ' : 'Preview'}
            </button>
          </div>

          {showSharePreview && (
            <textarea
              readOnly
              value={shareText}
              rows={10}
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
            />
          )}
        </div>
      </div>

      {/* Right Column: Automatic Platform Cost Optimizer & Split-Cart Breakdown */}
      {best && (
        <div className={compact ? 'space-y-4' : 'lg:col-span-7 space-y-5'}>
          {/* #1 Cheapest Single Platform Winner */}
          <div className="bg-emerald-700 text-white rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-emerald-100">
                  {lang === 'bn'
                    ? 'সেরা এক স্টোর (ডেলিভারি সহ)'
                    : 'Best Single Online Store (incl. delivery)'}
                </p>
                <h3 className="text-2xl font-bold mt-0.5">
                  {lang === 'bn' ? best.platform.nameBn : best.platform.nameEn}
                </h3>
              </div>

              <div className="text-right">
                <span className="text-xs text-emerald-100 block">
                  {lang === 'bn' ? 'মোট খরচ' : 'Total Basket Cost'}
                </span>
                <span className="text-3xl font-bold font-mono tabular-nums tracking-tight">
                  {formatTaka(best.total, lang)}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <div className="flex flex-wrap items-center gap-3 text-emerald-50">
                <span className="font-mono tabular-nums">
                  {lang === 'bn' ? 'পণ্য:' : 'Items:'} {formatTaka(best.subtotal, lang)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Truck className="w-3.5 h-3.5" />
                  {best.deliveryFee === 0
                    ? lang === 'bn'
                      ? 'ফ্রি ডেলিভারি আনলক!'
                      : 'Free delivery unlocked!'
                    : `${lang === 'bn' ? 'ডেলিভারি' : 'Delivery'} ${formatTaka(best.deliveryFee, lang)}`}
                </span>
              </div>

              {optimization.savingsVsMostExpensive > 0 && (
                <div className="font-semibold bg-white/15 px-3 py-1 rounded-lg tabular-nums">
                  {lang === 'bn'
                    ? `আপনার সাশ্রয়: ${formatTaka(optimization.savingsVsMostExpensive, 'bn')}`
                    : `You Save: ${formatTaka(optimization.savingsVsMostExpensive, 'en')}`}
                </div>
              )}
            </div>

            {!best.freeDeliveryUnlocked && best.amountToFreeDelivery > 0 && (
              <p className="text-xs text-emerald-100/90">
                {lang === 'bn'
                  ? `আরও ${formatTaka(best.amountToFreeDelivery, 'bn')} টাকার পণ্য যোগ করলে ফ্রি ডেলিভারি (৳১,৫০০+) পাবেন।`
                  : `Add ${formatTaka(best.amountToFreeDelivery, 'en')} more to unlock free delivery (orders over ৳1,500).`}
              </p>
            )}
          </div>

          {/* Split-Cart Max Savings Breakdown */}
          {optimization.splitCart && (
            <div className="bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200/90 dark:border-amber-900/60 rounded-2xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Split className="w-5 h-5 text-amber-800 dark:text-amber-300 mt-0.5 shrink-0" />
                  <div>
                    <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      {lang === 'bn'
                        ? 'হাইব্রিড স্মার্ট প্ল্যান (সর্বোচ্চ সাশ্রয়)'
                        : 'Hybrid Smart Plan (Max Savings)'}
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      {lang === 'bn'
                        ? `কাঁচাপণ্য (${formatNumber(optimization.splitCart.freshItemsCount, 'bn')}টি) ${area.nameBn} কাঁচাবাজার থেকে এবং প্যাকেটজাত পণ্য (${formatNumber(optimization.splitCart.packagedItemsCount, 'bn')}টি) ${optimization.splitCart.onlinePackagedPlatform.nameBn} থেকে কিনুন।`
                        : `Buy ${optimization.splitCart.freshItemsCount} fresh item(s) at ${area.nameEn} Local Bazar + ${optimization.splitCart.packagedItemsCount} packaged item(s) on ${optimization.splitCart.onlinePackagedPlatform.nameEn}.`}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    {lang === 'bn' ? 'মোট খরচ' : 'Combined'}
                  </span>
                  <span className="text-xl font-bold font-mono tabular-nums text-amber-900 dark:text-amber-200">
                    {formatTaka(optimization.splitCart.combinedTotal, lang)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-amber-200/80 dark:border-amber-900/50 text-xs">
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">
                    {lang === 'bn'
                      ? `কাঁচাবাজার (${formatNumber(optimization.splitCart.freshItemsCount, 'bn')}টি কাঁচাপণ্য)`
                      : `Local Bazar (${optimization.splitCart.freshItemsCount} fresh items)`}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 text-sm">
                    {formatTaka(optimization.splitCart.localBazarSubtotal, lang)}
                  </span>
                </div>
                {optimization.splitCart.packagedItemsCount > 0 && (
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block">
                      {lang === 'bn'
                        ? `${optimization.splitCart.onlinePackagedPlatform.nameBn} (${formatNumber(optimization.splitCart.packagedItemsCount, 'bn')}টি প্যাকেটজাত + ডেলিভারি)`
                        : `${optimization.splitCart.onlinePackagedPlatform.nameEn} (${optimization.splitCart.packagedItemsCount} packaged + fee)`}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {formatTaka(
                        optimization.splitCart.onlinePackagedSubtotal +
                          optimization.splitCart.onlinePackagedDeliveryFee,
                        lang,
                      )}
                    </span>
                  </div>
                )}
              </div>

              {optimization.splitCart.extraSavingsVsBestSingleOnline > 0 && (
                <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 pt-1">
                  {lang === 'bn'
                    ? `সেরা এক স্টোরের চেয়েও আরও ${formatTaka(optimization.splitCart.extraSavingsVsBestSingleOnline, 'bn')} বেশি সাশ্রয় (সর্বোচ্চ স্টোরের চেয়ে মোট ${formatTaka(optimization.splitCart.savingsVsMostExpensiveOnline, 'bn')} কম)।`
                    : `Saves an extra ${formatTaka(optimization.splitCart.extraSavingsVsBestSingleOnline, 'en')} beyond the best single store (${formatTaka(optimization.splitCart.savingsVsMostExpensiveOnline, 'en')} less than the priciest store).`}
                </div>
              )}
            </div>
          )}

          {/* All 5 Online Platforms Ranked Table */}
          <div className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'bn'
                ? 'সব ৫টি প্ল্যাটফর্মে মোট খরচের তুলনা'
                : 'Total Cost Across All 5 Platforms'}
            </h4>

            <div className="space-y-3">
              {optimization.platformsSorted.map((entry, idx) => {
                const isWinner = idx === 0;
                const diffFromBest = entry.total - best.total;
                const barWidth = Math.max(25, Math.round((entry.total / maxTotal) * 100));

                return (
                  <div key={entry.platform.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs text-slate-400 w-4">
                          {formatNumber(idx + 1, lang)}.
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {lang === 'bn' ? entry.platform.nameBn : entry.platform.nameEn}
                        </span>
                        {isWinner && (
                          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            ({lang === 'bn' ? 'সর্বনিম্ন' : 'Cheapest'})
                          </span>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {formatTaka(entry.total, lang)}
                        </span>
                        {diffFromBest > 0 && (
                          <span className="ml-2 text-xs font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            +{formatTaka(diffFromBest, lang)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isWinner
                            ? 'bg-emerald-600 dark:bg-emerald-500'
                            : 'bg-slate-400/70 dark:bg-slate-600'
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="tabular-nums">
                        {lang === 'bn' ? 'সাবটোটাল' : 'Subtotal'}{' '}
                        {formatTaka(entry.subtotal, lang)} +{' '}
                        {entry.deliveryFee === 0
                          ? lang === 'bn'
                            ? 'ফ্রি ডেলিভারি'
                            : 'Free delivery'
                          : `${lang === 'bn' ? 'ডেলিভারি' : 'Delivery'} ${formatTaka(entry.deliveryFee, lang)}`}
                      </span>
                      <span>
                        {lang === 'bn'
                          ? entry.platform.estimatedDeliveryBn
                          : entry.platform.estimatedDeliveryEn}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The household's inflation summary — what the basket costs today against a
 * month ago.
 */
function InflationCard({
  inflation,
  lang,
}: {
  inflation: InflationSummary;
  lang: Language;
}) {
  if (inflation.comparedItems === 0) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-500 dark:text-slate-400">
        {lang === 'bn'
          ? 'আপনার বাজারের ৩০ দিনের তুলনা এখনো তৈরি হয়নি।'
          : 'Your 30-day basket comparison is not ready yet.'}
      </div>
    );
  }

  const cheaper = inflation.isCheaper;

  return (
    <div
      className={`rounded-2xl border p-3.5 space-y-2 ${
        cheaper
          ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200/90 dark:border-emerald-900/60'
          : 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200/90 dark:border-rose-900/60'
      }`}
    >
      <div className="flex items-center gap-2">
        {cheaper ? (
          <TrendingDown className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
        ) : (
          <TrendingUp className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />
        )}
        <span
          className={`text-[11px] font-semibold ${
            cheaper
              ? 'text-emerald-800 dark:text-emerald-300'
              : 'text-rose-800 dark:text-rose-300'
          }`}
        >
          {lang === 'bn'
            ? 'আমার পরিবারের বাজার মুদ্রাস্ফীতি'
            : 'My Family’s Inflation'}
        </span>
      </div>

      <p
        className={`text-sm font-bold leading-snug ${
          cheaper
            ? 'text-emerald-900 dark:text-emerald-200'
            : 'text-rose-900 dark:text-rose-200'
        }`}
      >
        {formatInflationHeadline(inflation, lang)}
      </p>

      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="font-mono tabular-nums">
          {lang === 'bn' ? 'আজ' : 'Today'}{' '}
          {formatTaka(inflation.currentTotal, lang)}
          <span aria-hidden="true"> · </span>
          {lang === 'bn' ? 'গত মাসে' : 'last month'}{' '}
          {formatTaka(inflation.previousTotal, lang)}
        </span>
        <span>
          {lang === 'bn'
            ? `${formatNumber(inflation.comparedItems, 'bn')}টি পণ্য তুলনা`
            : `${inflation.comparedItems} items compared`}
        </span>
      </div>
    </div>
  );
}

/**
 * One-tap preset packs paired with the member slider that scales them.
 */
function PresetPacksStrip({
  activePreset,
  members,
  previewCost,
  previewCount,
  lang,
  onSelectPreset,
  onChangeMembers,
}: {
  activePreset: PresetPackId;
  members: number;
  previewCost: number;
  previewCount: number;
  lang: Language;
  onSelectPreset: (id: PresetPackId) => void;
  onChangeMembers: (members: number) => void;
}) {
  return (
    <div className="rounded-2xl bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-slate-900 dark:text-white">
          {lang === 'bn' ? '১-ক্লিক প্রিসেট প্যাক' : '1-Click Preset Packs'}
        </h3>
        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {formatTaka(previewCost, lang)}
        </span>
      </div>

      {/* The packs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {PRESET_PACKS.map((pack) => {
          const active = pack.id === activePreset;
          return (
            <button
              key={pack.id}
              type="button"
              onClick={() => onSelectPreset(pack.id)}
              aria-pressed={active}
              className={`px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                active
                  ? 'border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <span
                className={`block text-[11px] font-bold leading-tight ${
                  active
                    ? 'text-emerald-800 dark:text-emerald-300'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {lang === 'bn' ? pack.nameBn : pack.nameEn}
              </span>
              <span className="block text-[10px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                {lang === 'bn' ? pack.descriptionBn : pack.descriptionEn}
              </span>
            </button>
          );
        })}
      </div>

      {/* The member slider */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <Users className="w-3.5 h-3.5 shrink-0" />
            {lang === 'bn' ? 'সদস্য সংখ্যা' : 'Household size'}
          </span>
          <span className="text-xs font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {lang === 'bn'
              ? `${formatNumber(members, 'bn')} জন`
              : `${members} member${members === 1 ? '' : 's'}`}
          </span>
        </div>

        <input
          type="range"
          min={MIN_MEMBERS}
          max={MAX_MEMBERS}
          step={1}
          value={members}
          onChange={(e) => onChangeMembers(Number(e.target.value))}
          aria-label={lang === 'bn' ? 'সদস্য সংখ্যা' : 'Household size'}
          className="w-full accent-emerald-700 cursor-pointer"
        />

        <div className="flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500">
          <span>{formatNumber(MIN_MEMBERS, lang)}</span>
          <span>
            {lang === 'bn'
              ? `${formatNumber(previewCount, 'bn')} পিস`
              : `${previewCount} pcs`}
          </span>
          <span>{formatNumber(MAX_MEMBERS, lang)}</span>
        </div>
      </div>
    </div>
  );
}
