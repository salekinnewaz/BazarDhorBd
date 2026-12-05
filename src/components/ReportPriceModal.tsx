import { Check, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DHAKA_AREAS } from '../data/markets';
import { CrowdPriceReport, DhakaAreaId, Language, Product } from '../types';
import { formatTaka } from '../utils/i18n';
import { getLowestOnlineOffer, matchesProductQuery } from '../utils/optimizer';

interface ReportPriceModalProps {
  isOpen: boolean;
  initialProductId?: string | null;
  defaultAreaId: DhakaAreaId;
  products: Product[];
  lang: Language;
  onClose: () => void;
  onSubmitReport: (report: Omit<CrowdPriceReport, 'id' | 'createdAt' | 'verified'>) => void;
}

export function ReportPriceModal({
  isOpen,
  initialProductId,
  defaultAreaId,
  products,
  lang,
  onClose,
  onSubmitReport,
}: ReportPriceModalProps) {
  const selectableAreas = DHAKA_AREAS.filter(
    (a): a is (typeof DHAKA_AREAS)[number] & { id: Exclude<DhakaAreaId, 'all-dhaka'> } =>
      a.id !== 'all-dhaka',
  );

  const resolvedDefaultArea =
    defaultAreaId === 'all-dhaka' ? 'mirpur' : defaultAreaId;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>(
    initialProductId ?? products[0]?.id ?? '',
  );
  const [areaId, setAreaId] = useState<Exclude<DhakaAreaId, 'all-dhaka'>>(resolvedDefaultArea);
  const [bazarIdx, setBazarIdx] = useState<number>(0);
  const [customBazar, setCustomBazar] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [note, setNote] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (initialProductId) {
      setSelectedProductId(initialProductId);
      setStep(2);
    } else {
      setStep(1);
    }
    setAreaId(defaultAreaId === 'all-dhaka' ? 'mirpur' : defaultAreaId);
    setBazarIdx(0);
    setCustomBazar('');
    setPriceInput('');
    setNote('');
    setErrorMsg('');
    setProductSearch('');
  }, [isOpen, initialProductId, defaultAreaId]);

  if (!isOpen) return null;

  const selectedProduct = products.find((p) => p.id === selectedProductId) ?? products[0];
  const selectedArea =
    selectableAreas.find((a) => a.id === areaId) ?? selectableAreas[0];
  const filteredProducts = products.filter((p) => matchesProductQuery(p, productSearch));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(priceInput);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0 || numericPrice > 50000) {
      setErrorMsg(
        lang === 'bn'
          ? 'অনুগ্রহ করে সঠিক দাম (টাকায়) লিখুন।'
          : 'Please enter a valid price in Taka.',
      );
      return;
    }

    const chosenBazar = selectedArea.bazars[bazarIdx] ?? selectedArea.bazars[0];
    const finalBazarBn = customBazar.trim() || chosenBazar.nameBn;
    const finalBazarEn = customBazar.trim() || chosenBazar.nameEn;

    onSubmitReport({
      productId: selectedProduct.id,
      areaId,
      bazarNameBn: finalBazarBn,
      bazarNameEn: finalBazarEn,
      price: Math.round(numericPrice),
      unitLabelBn: selectedProduct.packLabelBn,
      unitLabelEn: selectedProduct.packLabelEn,
      note: note.trim() || undefined,
      reporterName:
        reporterName.trim() || (lang === 'bn' ? 'স্থানীয় ক্রেতা' : 'Local Shopper'),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] bg-white dark:bg-[#111917] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5 shrink-0" />

        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
              {lang === 'bn'
                ? `ধাপ ${step === 1 ? '১' : step === 2 ? '২' : '৩'} / ৩ · কাঁচাবাজার রিপোর্ট`
                : `Step ${step} of 3 · Crowd Price Report`}
            </p>
            <h2
              id="report-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              {lang === 'bn' ? 'আজকের কাঁচাবাজারের দর দিন' : 'Report Local Kacha Bazar Price'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Progress Bar */}
        <div className="grid grid-cols-3 gap-1 px-5 pt-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className={`h-1.5 rounded-full transition-colors ${
                step >= n
                  ? 'bg-emerald-700 dark:bg-emerald-500'
                  : 'bg-slate-200 dark:bg-slate-800'
              }`}
            />
          ))}
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">
          {step === 1 && (
            <div className="space-y-3">
              <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                {lang === 'bn' ? '১. কোন পণ্যের দর জানাতে চান?' : '1. Select the product you bought'}
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'খুঁজুন (যেমন: পেঁয়াজ, ডিম, alu, murgi)...'
                      : 'Search item (e.g., onion, eggs, miniket)...'
                  }
                  className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                {filteredProducts.map((p) => {
                  const selected = p.id === selectedProductId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedProductId(p.id);
                        setStep(2);
                      }}
                      className={`w-full px-3.5 py-3 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-emerald-50 dark:bg-emerald-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {lang === 'bn' ? p.nameBn : p.nameEn}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {lang === 'bn' ? p.packLabelBn : p.packLabelEn} ·{' '}
                          {lang === 'bn' ? 'অনলাইন সর্বনিম্ন' : 'Online low'}{' '}
                          {formatTaka(getLowestOnlineOffer(p).price, lang)}
                        </div>
                      </div>
                      {selected && (
                        <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'bn' ? 'নির্বাচিত পণ্য:' : 'Selected item:'}{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {lang === 'bn' ? selectedProduct.nameBn : selectedProduct.nameEn}
                </strong>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100 mb-2">
                  {lang === 'bn' ? '২. ঢাকার এলাকা নির্বাচন করুন' : '2. Select Dhaka Area'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {selectableAreas.map((a) => {
                    const active = a.id === areaId;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          setAreaId(a.id);
                          setBazarIdx(0);
                        }}
                        className={`h-10 px-3 rounded-xl text-xs sm:text-sm font-medium border text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-semibold'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        {lang === 'bn' ? a.nameBn : a.nameEn}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100 mb-2">
                  {lang === 'bn' ? 'নির্দিষ্ট কাঁচাবাজার' : 'Specific Kacha Bazar'}
                </label>
                <select
                  value={bazarIdx}
                  onChange={(e) => setBazarIdx(Number(e.target.value))}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  {selectedArea.bazars.map((b, i) => (
                    <option key={b.nameEn} value={i}>
                      {lang === 'bn' ? b.nameBn : b.nameEn}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={customBazar}
                  onChange={(e) => setCustomBazar(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'অথবা অন্য বাজারের নাম লিখুন (ঐচ্ছিক)'
                      : 'Or type another local bazar name (optional)'
                  }
                  className="w-full h-10 px-3 mt-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                  {lang === 'bn' ? selectedProduct.nameBn : selectedProduct.nameEn}
                </div>
                <div>
                  {customBazar.trim() ||
                    (lang === 'bn'
                      ? selectedArea.bazars[bazarIdx]?.nameBn
                      : selectedArea.bazars[bazarIdx]?.nameEn)}{' '}
                  · {lang === 'bn' ? selectedArea.nameBn : selectedArea.nameEn}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                  {lang === 'bn'
                    ? `৩. কত টাকায় কিনেছেন? (${selectedProduct.packLabelBn})`
                    : `3. Price Paid in Taka (${selectedProduct.packLabelEn})`}
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono font-bold text-lg text-emerald-700 dark:text-emerald-400">
                    ৳
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={50000}
                    required
                    value={priceInput}
                    onChange={(e) => {
                      setPriceInput(e.target.value);
                      setErrorMsg('');
                    }}
                    placeholder={String(selectedProduct.tcbRange.min)}
                    className="w-full h-12 pl-9 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-lg font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {lang === 'bn'
                    ? `টিসিবি রেফারেন্স: ${formatTaka(selectedProduct.tcbRange.min, 'bn')}–${formatTaka(selectedProduct.tcbRange.max, 'bn')}`
                    : `TCB reference: ${formatTaka(selectedProduct.tcbRange.min, 'en')}–${formatTaka(selectedProduct.tcbRange.max, 'en')}`}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'bn' ? 'মান বা দোকানের নোট (ঐচ্ছিক)' : 'Quality / Shop Note (Optional)'}
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'যেমন: সকালের বাজার, একদম টাটকা ও ভালো মানের'
                      : 'e.g., Fresh morning batch, good quality'
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'bn' ? 'আপনার নাম (ঐচ্ছিক)' : 'Your Name (Optional)'}
                </label>
                <input
                  type="text"
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  placeholder={lang === 'bn' ? 'যেমন: আরিফুল ইসলাম' : 'e.g., Ariful Islam'}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {errorMsg && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {errorMsg}
                </p>
              )}
            </div>
          )}

          {/* Footer Navigation Buttons */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{lang === 'bn' ? 'পেছনে' : 'Back'}</span>
              </button>
            ) : (
              <div />
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="h-11 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-1 cursor-pointer"
              >
                <span>{lang === 'bn' ? 'পরবর্তী ধাপ' : 'Next Step'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                className="h-11 px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{lang === 'bn' ? 'দর জমা দিন' : 'Submit Report'}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
