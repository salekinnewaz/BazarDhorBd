import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { FaqEntry } from '../utils/faq';

interface FaqAccordionProps {
  entries: FaqEntry[];
  /** The heading above the accordion. */
  title: string;
  /** A subtitle under the heading. */
  subtitle?: string;
  /** Accent colour for the chevron and the question text. */
  className?: string;
}

/**
 * The FAQ accordion.
 *
 * It is a real `<details>`-style disclosure on the client, but the server
 * side is handled by the static pre-renderer, which writes the same
 * questions and answers into the page as plain text. Google reads that
 * text; a shopper on a slow connection sees the accordion open.
 */
export function FaqAccordion({
  entries,
  title,
  subtitle,
  className = '',
}: FaqAccordionProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  if (entries.length === 0) return null;

  return (
    <section
      className={`bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden ${className}`}
      aria-label={title}
    >
      <div className="px-4 sm:px-5 py-4 border-b border-slate-100 dark:border-slate-800">
        <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
          {title}
        </h2>
        {subtitle && (
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {subtitle}
          </p>
        )}
      </div>

      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {entries.map((entry, index) => {
          const open = openIndex === index;
          return (
            <div key={entry.question}>
              <button
                type="button"
                onClick={() => setOpenIndex(open ? null : index)}
                aria-expanded={open}
                className="w-full px-4 sm:px-5 py-3.5 flex items-start justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {entry.question}
                  </span>
                  <span className="block text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                    {entry.questionBanglish}
                  </span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400 transition-transform ${
                    open ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {open && (
                <div className="px-4 sm:px-5 pb-4 -mt-1">
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {entry.answer}
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-2 italic">
                    {entry.answerBanglish}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
