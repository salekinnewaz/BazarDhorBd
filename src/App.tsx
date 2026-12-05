import { CheckCircle2, Plus, SearchX, ShoppingBasket } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BargainCheckerDrawer } from './components/BargainCheckerDrawer';
import { BazarListDrawer } from './components/BazarListDrawer';
import { Header } from './components/Header';
import { MarketPulseTicker } from './components/MarketPulseTicker';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { PriceCardModal } from './components/PriceCardModal';
import { ReportPriceModal } from './components/ReportPriceModal';
import { SearchAndFilters, SortMode } from './components/SearchAndFilters';
import { SeoLandingView } from './components/SeoLandingView';
import { SmartBazarList } from './components/SmartBazarList';
import { TcbDashboard } from './components/TcbDashboard';
import { DHAKA_AREAS } from './data/markets';
import { DEFAULT_STARTER_CART, INITIAL_CROWD_REPORTS, INITIAL_PRODUCTS } from './data/products';
import {
  navigateTo,
  useDocumentMeta,
  useJsonLd,
  useSeoRoute,
} from './hooks/useSeoRoute';
import {
  loadMarketData,
  ProductSyncMeta,
  submitPassiveCapture,
  submitReport,
  syncAllPrices,
} from './services/marketService';
import {
  CartItem,
  CategoryId,
  CrowdPriceReport,
  DhakaAreaId,
  Language,
  MainTab,
  PlatformId,
  PresetPackId,
  Product,
  ShoppingSession,
  ThemeMode,
} from './types';
import { formatNumber, formatTaka } from './utils/i18n';
import { calculateBasketInflation } from './utils/insights';
import {
  getHighestOnlineOffer,
  getLowestOnlineOffer,
  matchesProductQuery,
  optimizeBazarCart,
} from './utils/optimizer';
import { getPresetPack, scalePresetPack } from './utils/presets';
import {
  areaMeta,
  areaSlug,
  canonicalUrl,
  compareMeta,
  homeMeta,
  productMeta,
  productSlug,
  ramadanMeta,
  SITE_ORIGIN,
} from './utils/seo';
import {
  buildAreaFaq,
  buildProductFaq,
} from './utils/faq';
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildItemListJsonLd,
  buildProductJsonLd,
  buildWebSiteJsonLd,
} from './utils/structuredData';
import {
  createShoppingSession,
  syncSessionWithCart,
} from './utils/shoppingMode';

const STORAGE_KEYS = {
  lang: 'bazardor_lang_v1',
  theme: 'bazardor_theme_v1',
  area: 'bazardor_area_v1',
  cart: 'bazardor_cart_v1',
  reports: 'bazardor_reports_v1',
  livePrices: 'bazardor_live_prices_v1',
} as const;

type LivePriceOverrideMap = Record<
  string,
  Partial<Record<PlatformId, { price: number; productUrl?: string; updatedAt: string }>>
>;

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [lang, setLang] = useState<Language>(() =>
    readStorage<Language>(STORAGE_KEYS.lang, 'bn'),
  );
  const [theme, setTheme] = useState<ThemeMode>(() =>
    readStorage<ThemeMode>(STORAGE_KEYS.theme, 'light'),
  );
  const [areaId, setAreaId] = useState<DhakaAreaId>(() =>
    readStorage<DhakaAreaId>(STORAGE_KEYS.area, 'mirpur'),
  );
  const [cart, setCart] = useState<CartItem[]>(() =>
    readStorage<CartItem[]>(STORAGE_KEYS.cart, DEFAULT_STARTER_CART),
  );
  const [crowdReports, setCrowdReports] = useState<CrowdPriceReport[]>(() =>
    readStorage<CrowdPriceReport[]>(STORAGE_KEYS.reports, INITIAL_CROWD_REPORTS),
  );
  const [liveOverrides, setLiveOverrides] = useState<LivePriceOverrideMap>(() =>
    readStorage<LivePriceOverrideMap>(STORAGE_KEYS.livePrices, {}),
  );

  // Live catalog from the local backend (falls back to the static snapshot,
  // then to the bundled seed data — see services/marketService.ts).
  const [catalog, setCatalog] = useState<Product[]>(INITIAL_PRODUCTS);
  const [syncMeta, setSyncMeta] = useState<Record<string, ProductSyncMeta>>({});
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncInProgress, setSyncInProgress] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<MainTab>('compare');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryId>('all');
  const [sortMode, setSortMode] = useState<SortMode>('best-price');

  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [isCartDrawerOpen, setIsCartDrawerOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [reportProductId, setReportProductId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Shopping Mode — the shopper records what they actually paid in the bazar.
  const [shoppingModeActive, setShoppingModeActive] = useState(false);
  const [shoppingSession, setShoppingSession] = useState<ShoppingSession>(
    createShoppingSession,
  );

  // The fair-price checker, wired to the mobile "দরদাম" tab.
  const [isBargainCheckerOpen, setIsBargainCheckerOpen] = useState(false);
  const [bargainProductId, setBargainProductId] = useState<string | null>(null);

  // The shareable price card, opened from the product comparison modal.
  const [isPriceCardOpen, setIsPriceCardOpen] = useState(false);
  const [priceCardProductId, setPriceCardProductId] = useState<string | null>(null);

  // Load prices from the local backend on mount.
  useEffect(() => {
    let cancelled = false;
    loadMarketData()
      .then((result) => {
        if (cancelled) return;
        setCatalog(result.products);
        setSyncMeta(result.syncMeta);
        setLastSyncAt(result.lastSyncAt);
        // Merge any locally-stored reports that the backend does not know
        // about. This runs even when the snapshot carries no reports at all
        // — otherwise the shopper's own submissions would vanish on reload
        // until the next sync picked them up.
        setCrowdReports((prev) => {
          const known = new Set(result.reports.map((r) => r.id));
          const localOnly = prev.filter((r) => !known.has(r.id));
          return [...result.reports, ...localOnly];
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const products = useMemo<Product[]>(() => {
    return catalog.map((p) => {
      const overrides = liveOverrides[p.id];
      if (!overrides) return p;
      return {
        ...p,
        platformPrices: p.platformPrices.map((offer) => {
          const ov = overrides[offer.platformId];
          if (!ov) return offer;
          return {
            ...offer,
            price: ov.price,
            productUrl: ov.productUrl || offer.productUrl,
            lastUpdatedMinsAgo: 0,
            stock: 'in_stock',
          };
        }),
      };
    });
  }, [catalog, liveOverrides]);

  const selectedProduct = useMemo(
    () => (selectedProductId ? products.find((p) => p.id === selectedProductId) ?? null : null),
    [selectedProductId, products],
  );

  // The product the shareable price card is being drawn for.
  const priceCardProduct = useMemo(
    () =>
      priceCardProductId
        ? products.find((p) => p.id === priceCardProductId) ?? null
        : null,
    [priceCardProductId, products],
  );

  /* ---------------- SEO routes ---------------- */

  const route = useSeoRoute();

  /**
   * The area the route selects.
   *
   * A `/bazar/mirpur` URL chooses Mirpur for the whole session — the route
   * wins over the stored preference, because the shopper arrived at that URL
   * on purpose.
   */
  const routeAreaId = useMemo<DhakaAreaId>(() => {
    if (route.kind !== 'area') return areaId;
    const match = DHAKA_AREAS.find((a) => areaSlug(a.id) === route.slug);
    return match?.id ?? areaId;
  }, [route, areaId]);

  /** The product a `/price/:slug` URL selects. */
  const routeProduct = useMemo(() => {
    if (route.kind !== 'product') return null;
    return (
      products.find((p) => productSlug(p.id) === route.slug) ??
      products.find((p) => productSlug(p.nameEn) === route.slug) ??
      null
    );
  }, [route, products]);

  /** The products an area page lists. */
  const routeAreaProducts = useMemo(
    () => products.filter((p) => p.localPricesByArea.some((l) => l.areaId === routeAreaId)),
    [products, routeAreaId],
  );

  /** The metadata for the current route. */
  const seoMeta = useMemo(() => {
    switch (route.kind) {
      case 'product': {
        if (!routeProduct) return homeMeta();
        const prices = routeProduct.platformPrices.map((o) => o.price);
        return productMeta(
          routeProduct,
          productSlug(routeProduct.id),
          Math.min(...prices),
          Math.max(...prices),
        );
      }
      case 'area': {
        const area =
          DHAKA_AREAS.find((a) => areaSlug(a.id) === route.slug) ?? DHAKA_AREAS[0];
        return areaMeta(area, areaSlug(area.id));
      }
      case 'compare':
        return compareMeta('chaldal', 'shwapno');
      case 'ramadan':
        return ramadanMeta();
      case 'home':
      case 'not-found':
        return homeMeta();
    }
  }, [route, routeProduct]);

  useDocumentMeta(seoMeta);

  /** The JSON-LD for the current route. */
  const seoSchemas = useMemo(() => {
    const schemas: Record<string, unknown>[] = [];

    switch (route.kind) {
      case 'product': {
        if (!routeProduct) break;
        const slug = productSlug(routeProduct.id);
        schemas.push(buildProductJsonLd(routeProduct, SITE_ORIGIN, slug));
        schemas.push(
          buildFaqJsonLd(buildProductFaq(routeProduct)),
        );
        schemas.push(
          buildBreadcrumbJsonLd(SITE_ORIGIN, [
            { name: 'হোম', path: '/' },
            { name: 'দাম', path: '/price' },
            { name: routeProduct.nameBn, path: `/price/${slug}` },
          ]),
        );
        break;
      }
      case 'area': {
        const area =
          DHAKA_AREAS.find((a) => areaSlug(a.id) === route.slug) ?? DHAKA_AREAS[0];
        schemas.push(buildItemListJsonLd(routeAreaProducts, SITE_ORIGIN));
        schemas.push(
          buildFaqJsonLd(
            buildAreaFaq(area.nameBn, area.nameEn, routeAreaProducts),
          ),
        );
        schemas.push(
          buildBreadcrumbJsonLd(SITE_ORIGIN, [
            { name: 'হোম', path: '/' },
            { name: area.nameBn, path: `/bazar/${areaSlug(area.id)}` },
          ]),
        );
        break;
      }
      case 'compare': {
        schemas.push(
          buildBreadcrumbJsonLd(SITE_ORIGIN, [
            { name: 'হোম', path: '/' },
            { name: 'চালডাল vs স্বপ্ন', path: '/compare/chaldal-vs-shwapno' },
          ]),
        );
        break;
      }
      case 'ramadan': {
        schemas.push(
          buildBreadcrumbJsonLd(SITE_ORIGIN, [
            { name: 'হোম', path: '/' },
            { name: 'রমজান বাজারদর', path: '/ramadan-bazar-dor' },
          ]),
        );
        break;
      }
      case 'home':
        schemas.push(buildWebSiteJsonLd(SITE_ORIGIN));
        break;
      case 'not-found':
        break;
    }

    return schemas;
  }, [route, routeProduct, routeAreaProducts]);

  useJsonLd(seoSchemas);

  // Persist user preferences & data
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.lang, JSON.stringify(lang));
      document.documentElement.lang = lang;
    } catch {
      // ignore storage errors
    }
  }, [lang]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, JSON.stringify(theme));
    } catch {
      // ignore
    }
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.area, JSON.stringify(areaId));
    } catch {
      // ignore
    }
  }, [areaId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.reports, JSON.stringify(crowdReports));
    } catch {
      // ignore
    }
  }, [crowdReports]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.livePrices, JSON.stringify(liveOverrides));
    } catch {
      // ignore
    }
  }, [liveOverrides]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
  };

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const filteredProducts = useMemo(() => {
    const matched = products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      return matchesProductQuery(p, query);
    });

    return [...matched].sort((a, b) => {
      if (sortMode === 'best-price') {
        const spreadA = getHighestOnlineOffer(a).price - getLowestOnlineOffer(a).price;
        const spreadB = getHighestOnlineOffer(b).price - getLowestOnlineOffer(b).price;
        return spreadB - spreadA;
      }
      if (sortMode === 'biggest-drop') {
        return a.weeklyChangePercent - b.weeklyChangePercent;
      }
      if (sortMode === 'biggest-hike') {
        return b.weeklyChangePercent - a.weeklyChangePercent;
      }
      return lang === 'bn'
        ? a.nameBn.localeCompare(b.nameBn, 'bn')
        : a.nameEn.localeCompare(b.nameEn, 'en');
    });
  }, [products, category, query, sortMode, lang]);

  const optimization = useMemo(
    () => optimizeBazarCart(cart, products, areaId, crowdReports),
    [cart, products, areaId, crowdReports],
  );

  /** What the household's basket costs today against a month ago. */
  const inflation = useMemo(
    () => calculateBasketInflation(cart, products),
    [cart, products],
  );

  /**
   * The shopping session's lines follow the cart: quantities change in the
   * list, the prices recorded in the bazar stay attached to their line.
   */
  const activeShoppingSession = useMemo(
    () => syncSessionWithCart(shoppingSession, cart, products, areaId),
    [shoppingSession, cart, products, areaId],
  );

  const totalCartUnits = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart],
  );

  const getCartQuantity = (productId: string) =>
    cart.find((c) => c.productId === productId)?.quantity ?? 0;

  const handleAddToCart = (productId: string) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === productId);
      if (existing) {
        return prev.map((i) =>
          i.productId === productId ? { ...i, quantity: i.quantity + 1 } : i,
        );
      }
      return [...prev, { productId, quantity: 1 }];
    });
    const prod = products.find((p) => p.id === productId);
    if (prod) {
      showToast(
        lang === 'bn'
          ? `${prod.nameBn} বাজার লিস্টে যোগ হয়েছে`
          : `${prod.nameEn} added to Bazar List`,
      );
    }
  };

  const handleUpdateQuantity = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) =>
          i.productId === productId ? { ...i, quantity: i.quantity + delta } : i,
        )
        .filter((i) => i.quantity > 0),
    );
  };

  const handleRemoveItem = (productId: string) => {
    setCart((prev) => prev.filter((i) => i.productId !== productId));
  };

  const handleClearCart = () => {
    setCart([]);
    showToast(lang === 'bn' ? 'বাজার লিস্ট খালি করা হয়েছে' : 'Bazar List cleared');
  };

  const handleApplyPreset = (preset: PresetPackId, members: number) => {
    const pack = getPresetPack(preset);
    const scaled = scalePresetPack(pack, members);
    setCart(scaled);
    // A new basket invalidates the prices recorded against the old one.
    setShoppingSession((prev) => ({
      ...createShoppingSession(),
      shareWithCommunity: prev.shareWithCommunity,
    }));
    showToast(
      lang === 'bn'
        ? `${pack.nameBn} লোড হয়েছে (${formatNumber(members, 'bn')} জন)`
        : `${pack.nameEn} loaded for ${members} member(s)`,
    );
  };

  /* ---------------- Shopping Mode ---------------- */

  const handleToggleShoppingMode = (active: boolean) => {
    setShoppingModeActive(active);
    showToast(
      lang === 'bn'
        ? active
          ? 'বাজার মোড চালু — পণ্য টিক দিন ও আসল দাম লিখুন'
          : 'বাজার মোড বন্ধ হয়েছে'
        : active
          ? 'Shopping Mode on — tick items off and record what you paid'
          : 'Shopping Mode off',
    );
  };

  const handleToggleChecked = (productId: string) => {
    setShoppingSession((prev) => {
      const checked = prev.checkedProductIds.includes(productId)
        ? prev.checkedProductIds.filter((id) => id !== productId)
        : [...prev.checkedProductIds, productId];
      return { ...prev, checkedProductIds: checked };
    });
  };

  const handleRecordPrice = (
    productId: string,
    paidPrice: number,
    quantity: number,
  ) => {
    setShoppingSession((prev) => ({
      ...prev,
      recordedPrices: {
        ...prev.recordedPrices,
        [productId]: {
          paidPrice,
          recordedAt: new Date().toISOString(),
          quantity,
        },
      },
    }));
  };

  const handleToggleShare = (share: boolean) => {
    setShoppingSession((prev) => ({ ...prev, shareWithCommunity: share }));
  };

  /**
   * Share the prices the shopper recorded in the bazar with the community.
   *
   * This is the passive half of crowd data: the shopper already knows the
   * price because they paid it, so the report costs them nothing to make.
   */
  const handleShareCaptured = async () => {
    const session = activeShoppingSession;
    if (!session.shareWithCommunity) return;

    const areaIdForReports =
      areaId === 'all-dhaka' ? 'mirpur' : areaId;
    const areaObj = DHAKA_AREAS.find((a) => a.id === areaIdForReports);

    const priced = session.lines.filter(
      (line) =>
        line.entry &&
        session.checkedProductIds.includes(line.productId),
    );

    if (priced.length === 0) {
      showToast(
        lang === 'bn'
          ? 'এখনো কোনো দাম রেকর্ড করা হয়নি।'
          : 'No prices have been recorded yet.',
      );
      return;
    }

    let shared = 0;
    for (const line of priced) {
      const product = products.find((p) => p.id === line.productId);
      if (!product || !line.entry) continue;

      const result = await submitPassiveCapture({
        productId: product.id,
        areaId: areaIdForReports,
        bazarNameBn: areaObj?.bazars[0]?.nameBn ?? 'কাঁচাবাজার',
        bazarNameEn: areaObj?.bazars[0]?.nameEn ?? 'Kacha Bazar',
        price: line.entry.paidPrice,
        unitLabelBn: product.packLabelBn,
        unitLabelEn: product.packLabelEn,
        note: 'Shopping Mode',
        reporterName: lang === 'bn' ? 'বাজার মোড' : 'Shopping Mode',
      });

      if (result.submitted) {
        shared += 1;
        // A flagged report was held back by moderation. The shopper's own
        // session keeps the price either way; the community feed only takes
        // reports that cleared the filter.
      }
    }

    showToast(
      shared > 0
        ? lang === 'bn'
          ? `${formatNumber(shared, 'bn')}টি দাম সংঘে শেয়ার হয়েছে — ধন্যবাদ!`
          : `Shared ${shared} price(s) with the community — thank you!`
        : lang === 'bn'
          ? 'দাম শেয়ার করা যায়নি, তবে আপনার হিসাব সংরক্ষিত আছে।'
          : 'Could not share the prices, but your records are saved.',
    );
  };

  const handleSubmitCrowdReport = async (
    payload: Omit<CrowdPriceReport, 'id' | 'createdAt' | 'verified'>,
  ) => {
    try {
      const result = await submitReport({
        productId: payload.productId,
        areaId: payload.areaId,
        bazarNameEn: payload.bazarNameEn,
        bazarNameBn: payload.bazarNameBn,
        price: payload.price,
        unitLabelBn: payload.unitLabelBn,
        unitLabelEn: payload.unitLabelEn,
        note: payload.note,
        reporterName: payload.reporterName,
      });

      setCrowdReports((prev) => [result.report, ...prev]);

      if (result.storedLocally) {
        showToast(
          lang === 'bn'
            ? 'রিপোর্ট সংরক্ষিত হয়েছে (লোকাল ব্যাকএন্ড বন্ধ আছে)।'
            : 'Report saved on this device (local backend is offline).',
        );
      } else if (result.flagged) {
        showToast(
          lang === 'bn'
            ? 'রিপোর্ট যুক্ত হয়েছে, তবে দামটি রেফারেন্সের চেয়ে অনেক বেশি/কম — যাচাই করা হয়নি।'
            : 'Report added, but the price deviates from the reference range and is unverified.',
        );
      } else {
        showToast(
          lang === 'bn'
            ? 'ধন্যবাদ! আপনার রিপোর্ট যুক্ত হয়েছে'
            : 'Thank you! Your local bazar price report has been added.',
        );
      }
    } catch (err) {
      showToast(
        lang === 'bn'
          ? `রিপোর্ট জমা দেওয়া যায়নি: ${(err as Error).message}`
          : `Could not submit report: ${(err as Error).message}`,
      );
    }
  };

  /** Refresh the catalog from the local backend after a per-product sync. */
  const handleProductSynced = useCallback((updated: Product) => {
    setCatalog((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }, []);

  /** Trigger a full Playwright sync across every mapped product. */
  const handleSyncAll = useCallback(async () => {
    setSyncInProgress(true);
    setSyncStatus(null);
    try {
      const summary = await syncAllPrices();
      const result = await loadMarketData();
      setCatalog(result.products);
      setSyncMeta(result.syncMeta);
      setLastSyncAt(result.lastSyncAt);
      setSyncStatus(
        lang === 'bn'
          ? `${summary.productsUpdated}টি পণ্য আপডেট হয়েছে · ${summary.storesScraped}টি স্টোর স্ক্র্যাপ হয়েছে`
          : `${summary.productsUpdated} products updated · ${summary.storesScraped} store prices scraped`,
      );
      showToast(
        lang === 'bn'
          ? 'সব দাম আপডেট সম্পন্ন হয়েছে'
          : 'All prices synced successfully.',
      );
    } catch (err) {
      setSyncStatus(
        lang === 'bn' ? 'সিঙ্ক ব্যর্থ হয়েছে' : 'Sync failed',
      );
      showToast(
        lang === 'bn'
          ? `সিঙ্ক ব্যর্থ: ${(err as Error).message}`
          : `Sync failed: ${(err as Error).message}`,
      );
    } finally {
      setSyncInProgress(false);
    }
  }, [lang, showToast]);

  const handleApplyLivePrice = (
    productId: string,
    platformId: PlatformId,
    price: number,
    productUrl?: string,
  ) => {
    setLiveOverrides((prev) => ({
      ...prev,
      [productId]: {
        ...(prev[productId] ?? {}),
        [platformId]: {
          price,
          productUrl,
          updatedAt: new Date().toISOString(),
        },
      },
    }));
    showToast(
      lang === 'bn'
        ? `লাইভ দাম ${formatTaka(price, 'bn')} টেবিলে আপডেট হয়েছে!`
        : `Live price ${formatTaka(price, 'en')} updated in comparison table!`,
    );
  };

  const openReportModalFor = (productId: string | null = null) => {
    setSelectedProductId(null);
    setReportProductId(productId);
    setIsReportModalOpen(true);
  };

  return (
    <div
      className={`min-h-screen flex flex-col bg-[#F6F8F7] dark:bg-[#0B1110] text-slate-900 dark:text-slate-100 ${
        lang === 'bn' ? 'lang-bn' : ''
      }`}
    >
      <OfflineIndicator />

      <Header
        lang={lang}
        onToggleLang={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        areaId={areaId}
        onChangeArea={setAreaId}
        activeTab={activeTab}
        onChangeTab={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        cartItemCount={cart.length}
        cartUnitCount={totalCartUnits}
        onOpenCartDrawer={() => setIsCartDrawerOpen(true)}
        onOpenReportModal={() => openReportModalFor(null)}
        onOpenBargainChecker={() => {
          setBargainProductId(null);
          setIsBargainCheckerOpen(true);
        }}
      />

      {/* Main Content Container — the extra bottom padding keeps the sticky
          mobile tab bar from ever covering the last card. */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 pt-5 pb-[calc(60px+1.5rem+env(safe-area-inset-bottom))] md:pb-12 space-y-6">
        {/* A clean URL owns the whole page. The app's own tabs are hidden
            while one of these views is showing, so the shopper is not
            looking at the compare grid behind a price page. */}
        {route.kind === 'product' && routeProduct && (
          <SeoLandingView
            kind="product"
            products={[routeProduct]}
            areaId={routeAreaId}
            crowdReports={crowdReports}
            onOpenProduct={(p) => setSelectedProductId(p.id)}
            onChangeArea={setAreaId}
          />
        )}

        {route.kind === 'area' && (
          <SeoLandingView
            kind="area"
            products={routeAreaProducts}
            areaId={routeAreaId}
            crowdReports={crowdReports}
            onOpenProduct={(p) => setSelectedProductId(p.id)}
            onChangeArea={(id) => {
              setAreaId(id);
              navigateTo(`/bazar/${areaSlug(id)}`);
            }}
          />
        )}

        {route.kind === 'compare' && (
          <SeoLandingView
            kind="compare"
            products={products}
            areaId={routeAreaId}
            crowdReports={crowdReports}
            onOpenProduct={(p) => setSelectedProductId(p.id)}
            onChangeArea={setAreaId}
          />
        )}

        {route.kind === 'ramadan' && (
          <SeoLandingView
            kind="ramadan"
            products={products}
            areaId={routeAreaId}
            crowdReports={crowdReports}
            onOpenProduct={(p) => setSelectedProductId(p.id)}
            onChangeArea={setAreaId}
          />
        )}

        {/* The app's own tabs only show on the home page. */}
        {(route.kind === 'home' || route.kind === 'not-found') && (
          <>
        {activeTab === 'compare' && (
          <>
            <SearchAndFilters
              lang={lang}
              areaId={areaId}
              query={query}
              onChangeQuery={setQuery}
              category={category}
              onChangeCategory={setCategory}
              sortMode={sortMode}
              onChangeSort={setSortMode}
              totalMatching={filteredProducts.length}
              products={products}
              onOpenProduct={(p) => setSelectedProductId(p.id)}
              onOpenReportModal={() => openReportModalFor(null)}
            />

            {/* Inline Smart Cart Optimization Strip when cart has items */}
            {optimization.bestSinglePlatform && (
              <div className="bg-white dark:bg-[#131C1A] border border-emerald-700/25 dark:border-emerald-500/30 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs sm:text-sm">
                  <ShoppingBasket className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <div className="text-slate-700 dark:text-slate-200">
                    {lang === 'bn' ? (
                      <>
                        আপনার লিস্টের{' '}
                        <strong>
                          {formatNumber(cart.length, 'bn')}টি পণ্য • {formatNumber(totalCartUnits, 'bn')} পিস
                        </strong>{' '}
                        সবচেয়ে কম খরচ{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {optimization.bestSinglePlatform.platform.nameBn}-এ{' '}
                          {formatTaka(optimization.bestSinglePlatform.total, 'bn')}
                        </strong>
                        {optimization.savingsVsMostExpensive > 0 && (
                          <>
                            {' '}
                            (সাশ্রয় {formatTaka(optimization.savingsVsMostExpensive, 'bn')})
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        Cheapest store for your{' '}
                        <strong>
                          {cart.length} items • {totalCartUnits} pcs
                        </strong>
                        :{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {optimization.bestSinglePlatform.platform.nameEn} at{' '}
                          {formatTaka(optimization.bestSinglePlatform.total, 'en')}
                        </strong>
                        {optimization.savingsVsMostExpensive > 0 && (
                          <> (Save {formatTaka(optimization.savingsVsMostExpensive, 'en')})</>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsCartDrawerOpen(true)}
                  className="h-9 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
                >
                  {lang === 'bn' ? 'অপ্টিমাইজার দেখুন' : 'View Optimizer'}
                </button>
              </div>
            )}

            {/* Product Comparison Grid */}
            {filteredProducts.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {filteredProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    lang={lang}
                    areaId={areaId}
                    crowdReports={crowdReports}
                    syncMeta={syncMeta[product.id] ?? null}
                    cartQuantity={getCartQuantity(product.id)}
                    onAddToCart={handleAddToCart}
                    onUpdateQuantity={handleUpdateQuantity}
                    onOpenDetail={(p) => setSelectedProductId(p.id)}
                  />
                ))}
              </div>
            ) : (
              <div className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
                <SearchX className="w-8 h-8 text-slate-400 mx-auto" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {lang === 'bn' ? 'কোনো পণ্য খুঁজে পাওয়া যায়নি' : 'No matching groceries found'}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {lang === 'bn'
                    ? 'অন্য শব্দ দিয়ে খুঁজুন — যেমন: miniket, dim, peyaj, alu, সয়াবিন তেল।'
                    : 'Try searching with another Bangla, English, or Banglish keyword like miniket, dim, peyaj, or oil.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setCategory('all');
                  }}
                  className="h-10 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                >
                  {lang === 'bn' ? 'সব পণ্য দেখুন' : 'Show All Products'}
                </button>
              </div>
            )}
          </>
        )}

        {activeTab === 'list' && (
          <section className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'bn'
                    ? 'ডেলিভারি ফি ও কাঁচাবাজার স্প্লিট সহ স্বয়ংক্রিয় হিসাব'
                    : 'Automatic delivery fee & local kacha bazar split calculation'}
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {lang === 'bn'
                    ? 'আমার স্মার্ট বাজার লিস্ট ও খরচ অপ্টিমাইজার'
                    : 'My Smart Bazar List & Cost Optimizer'}
                </h1>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('compare')}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C1A] text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{lang === 'bn' ? 'আরও পণ্য যোগ করুন' : 'Add More Items'}</span>
              </button>
            </div>

            <SmartBazarList
              cart={cart}
              products={products}
              optimization={optimization}
              areaId={areaId}
              lang={lang}
              inflation={inflation}
              shoppingSession={activeShoppingSession}
              shoppingModeActive={shoppingModeActive}
              crowdReports={crowdReports}
              onUpdateQuantity={handleUpdateQuantity}
              onRemoveItem={handleRemoveItem}
              onClearCart={handleClearCart}
              onApplyPreset={handleApplyPreset}
              onOpenProduct={(p) => setSelectedProductId(p.id)}
              onNotify={showToast}
              onToggleShoppingMode={handleToggleShoppingMode}
              onToggleChecked={handleToggleChecked}
              onRecordPrice={handleRecordPrice}
              onToggleShare={handleToggleShare}
              onShareCaptured={handleShareCaptured}
            />
          </section>
        )}

        {activeTab === 'tcb' && (
          <TcbDashboard
            products={products}
            crowdReports={crowdReports}
            optimization={optimization}
            areaId={areaId}
            lang={lang}
            lastSyncAt={lastSyncAt}
            syncInProgress={syncInProgress}
            syncStatus={syncStatus}
            onSyncAll={handleSyncAll}
            onOpenProduct={(p) => setSelectedProductId(p.id)}
            onOpenReportModal={() => openReportModalFor(null)}
          />
        )}
          </>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="hidden md:block border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1715]">
        <div className="max-w-7xl mx-auto px-6 py-5 flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div>
            <strong className="text-slate-700 dark:text-slate-200">
              {lang === 'bn' ? 'বাজারদর বিডি' : 'BazarDor BD'}
            </strong>{' '}
            ·{' '}
            {lang === 'bn'
              ? 'ঢাকার অনলাইন গ্রোসারি, কাঁচাবাজার ও টিসিবি দৈনিক বাজারদর তুলনা'
              : 'Dhaka Online Grocery, Local Kacha Bazar & TCB Daily Price Comparator'}
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => openReportModalFor(null)}
              className="hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
            >
              {lang === 'bn' ? 'দর রিপোর্ট করুন' : 'Report Price'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tcb')}
              className="hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
            >
              {lang === 'bn' ? 'টিসিবি তালিকা' : 'TCB Table'}
            </button>
          </div>
        </div>
      </footer>

      {/* Modals & Drawers */}
      <ProductDetailModal
        product={selectedProduct}
        lang={lang}
        theme={theme}
        areaId={areaId}
        crowdReports={crowdReports}
        cartQuantity={selectedProduct ? getCartQuantity(selectedProduct.id) : 0}
        syncMeta={selectedProduct ? (syncMeta[selectedProduct.id] ?? null) : null}
        onClose={() => setSelectedProductId(null)}
        onAddToCart={handleAddToCart}
        onUpdateQuantity={handleUpdateQuantity}
        onReportForProduct={(pid) => openReportModalFor(pid)}
        onOpenBargainChecker={(pid) => {
          setSelectedProductId(null);
          setBargainProductId(pid);
          setIsBargainCheckerOpen(true);
        }}
        onOpenPriceCard={(pid) => {
          setPriceCardProductId(pid);
          setIsPriceCardOpen(true);
        }}
        onApplyLivePrice={handleApplyLivePrice}
        onProductSynced={handleProductSynced}
      />

      <PriceCardModal
        product={isPriceCardOpen ? priceCardProduct : null}
        lang={lang}
        areaId={areaId}
        areaName={
          (DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0])[
            lang === 'bn' ? 'nameBn' : 'nameEn'
          ]
        }
        crowdReports={crowdReports}
        onClose={() => {
          setIsPriceCardOpen(false);
          setPriceCardProductId(null);
        }}
        onNotify={showToast}
      />

      <BazarListDrawer
        isOpen={isCartDrawerOpen}
        cart={cart}
        products={products}
        optimization={optimization}
        areaId={areaId}
        lang={lang}
        inflation={inflation}
        shoppingSession={activeShoppingSession}
        shoppingModeActive={shoppingModeActive}
        crowdReports={crowdReports}
        onClose={() => setIsCartDrawerOpen(false)}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveItem}
        onClearCart={handleClearCart}
        onApplyPreset={handleApplyPreset}
        onOpenProduct={(p) => setSelectedProductId(p.id)}
        onOpenFullTab={() => setActiveTab('list')}
        onNotify={showToast}
        onToggleShoppingMode={handleToggleShoppingMode}
        onToggleChecked={handleToggleChecked}
        onRecordPrice={handleRecordPrice}
        onToggleShare={handleToggleShare}
        onShareCaptured={handleShareCaptured}
      />

      <BargainCheckerDrawer
        isOpen={isBargainCheckerOpen}
        initialProductId={bargainProductId}
        areaId={areaId}
        products={products}
        crowdReports={crowdReports}
        lang={lang}
        onClose={() => setIsBargainCheckerOpen(false)}
        onReportPrice={(productId) => openReportModalFor(productId)}
      />

      <ReportPriceModal
        isOpen={isReportModalOpen}
        initialProductId={reportProductId}
        defaultAreaId={areaId}
        products={products}
        lang={lang}
        onClose={() => setIsReportModalOpen(false)}
        onSubmitReport={handleSubmitCrowdReport}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(60px+1rem+env(safe-area-inset-bottom))] md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs sm:text-sm font-medium shadow-xl flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-white shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
