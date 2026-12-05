import {
  Check,
  Download,
  Loader2,
  Share2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CrowdPriceReport, DhakaAreaId, Language, Product } from '../types';
import { formatNumber } from '../utils/i18n';
import {
  buildPriceCardData,
  canvasToBlob,
  priceCardFileName,
  renderPriceCard,
} from '../utils/priceCard';
import { SITE_ORIGIN } from '../utils/seo';

interface PriceCardModalProps {
  product: Product | null;
  lang: Language;
  areaId: DhakaAreaId;
  areaName: string;
  crowdReports: CrowdPriceReport[];
  onClose: () => void;
  onNotify: (message: string) => void;
}

/**
 * The price card preview.
 *
 * The card is drawn on a canvas rather than assembled from DOM, because the
 * output has to be a single PNG file the shopper can post — a DOM snapshot
 * would need html-to-canvas and would render Bengali through a different
 * shaping path than the one the app uses.
 */
export function PriceCardModal({
  product,
  lang,
  areaId,
  areaName,
  crowdReports,
  onClose,
  onNotify,
}: PriceCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<'idle' | 'drawing' | 'ready'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [shared, setShared] = useState(false);

  useEffect(() => {
    if (!product) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  useEffect(() => {
    if (!product) {
      setStatus('idle');
      setError(null);
      setShared(false);
      return;
    }

    let cancelled = false;
    setStatus('drawing');
    setError(null);
    setShared(false);

    const draw = async () => {
      try {
        // The Bengali is only shaped correctly once the font has loaded —
        // drawing before that captures a fallback face.
        await document.fonts.ready;
        await document.fonts.load("700 46px 'Hind Siliguri'");
        await document.fonts.load("600 22px 'Hind Siliguri'");
        await document.fonts.load("700 38px 'IBM Plex Mono'");
        await document.fonts.ready;

        if (cancelled) return;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const data = buildPriceCardData(
          product,
          lang,
          areaId,
          crowdReports,
          new Date().toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          }),
        );

        renderPriceCard(
          canvas,
          data,
          lang,
          areaName,
          ONLINE_STORE_NAMES[data.onlineStoreLabel] ?? data.onlineStoreLabel,
        );

        if (!cancelled) setStatus('ready');
      } catch (err) {
        if (!cancelled) {
          setError((err as Error).message);
          setStatus('idle');
        }
      }
    };

    void draw();
    return () => {
      cancelled = true;
    };
  }, [product, lang, areaId, areaName, crowdReports]);

  if (!product) return null;

  const dateLabel = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const fileName = priceCardFileName(product, dateLabel);

  const handleDownload = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await canvasToBlob(canvas);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // The object URL is revoked on the next tick — revoking it immediately
      // can cancel the download in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify(
        lang === 'bn'
          ? 'দর কার্ড ডাউনলোড হয়েছে!'
          : 'Price card downloaded!',
      );
    } catch (err) {
      onNotify(
        lang === 'bn'
          ? `ডাউনলোড করা যায়নি: ${(err as Error).message}`
          : `Could not download: ${(err as Error).message}`,
      );
    }
  };

  /**
   * The Web Share API.
   *
   * Only supported on mobile browsers over HTTPS, and only when the platform
   * has somewhere to share to — so the button is hidden where it cannot work
   * rather than shown and failing.
   */
  const canShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  const handleShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await canvasToBlob(canvas);
      const file = new File([blob], fileName, { type: 'image/png' });

      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: lang === 'bn' ? 'আজকের দর কার্ড' : "Today's Price Card",
          text:
            lang === 'bn'
              ? `${product.nameBn} — আজকের দাম যাচাই করুন`
              : `${product.nameEn} — check today's price`,
          url: SITE_ORIGIN,
        });
        setShared(true);
        return;
      }

      // Sharing files is not supported here, but sharing the link still is.
      await navigator.share({
        title: lang === 'bn' ? 'আজকের দর কার্ড' : "Today's Price Card",
        text:
          lang === 'bn'
            ? `${product.nameBn} (${product.packLabelBn}) — আজকের দাম যাচাই করুন: ${SITE_ORIGIN}`
            : `${product.nameEn} (${product.packLabelEn}) — check today's price: ${SITE_ORIGIN}`,
        url: SITE_ORIGIN,
      });
      setShared(true);
    } catch (err) {
      // The user dismissing the share sheet is not an error worth reporting.
      if ((err as Error).name === 'AbortError') return;
      onNotify(
        lang === 'bn'
          ? `শেয়ার করা যায়নি: ${(err as Error).message}`
          : `Could not share: ${(err as Error).message}`,
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'bn' ? 'আজকের দর কার্ড' : "Today's Price Card"}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] bg-white dark:bg-[#111917] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5 shrink-0" />

        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {lang === 'bn' ? 'আজকের দর কার্ড' : "Today's Price Card"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'bn'
                ? 'ডাউনলোড করে পরিবার ও বন্ধুদের সাথে শেয়ার করুন।'
                : 'Download it and share with family and friends.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
          {/* The card itself. The canvas is scaled down to fit, but rendered at
              full 1200x630 so the downloaded PNG stays crisp. */}
          <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
            <canvas
              ref={canvasRef}
              className="w-full h-auto block"
              style={{ aspectRatio: '1200 / 630' }}
            />
          </div>

          {status === 'drawing' && (
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              {lang === 'bn' ? 'কার্ড তৈরি হচ্ছে…' : 'Drawing the card…'}
            </p>
          )}

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400">
              {lang === 'bn'
                ? `কার্ড তৈরি করা যায়নি: ${error}`
                : `Could not draw the card: ${error}`}
            </p>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? `${formatNumber(1200, 'bn')} × ${formatNumber(630, 'bn')} পিক্সেল PNG — হাই-কনট্রাস্ট, পড়তে সহজ।`
              : '1200 × 630 pixel PNG — high contrast, easy to read.'}
          </p>
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownload}
            disabled={status !== 'ready'}
            className="flex-1 h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{lang === 'bn' ? 'ডাউনলোড PNG' : 'Download PNG'}</span>
          </button>

          {canShare && (
            <button
              type="button"
              onClick={handleShare}
              disabled={status !== 'ready'}
              className="flex-1 h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {shared ? (
                <Check className="w-4 h-4 shrink-0 text-emerald-600" />
              ) : (
                <Share2 className="w-4 h-4 shrink-0" />
              )}
              <span>
                {shared
                  ? lang === 'bn'
                    ? 'শেয়ার হয়েছে'
                    : 'Shared'
                  : lang === 'bn'
                    ? 'শেয়ার করুন'
                    : 'Share'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The display name for each platform id. */
const ONLINE_STORE_NAMES: Record<string, string> = {
  chaldal: 'Chaldal',
  shwapno: 'Shwapno',
  meenaclick: 'MeenaClick',
  daraz: 'Daraz Mart',
  pandamart: 'Pandamart',
};
