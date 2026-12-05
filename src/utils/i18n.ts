import { Language } from '../types';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatNumber(num: number, lang: Language): string {
  const formatted = Math.round(num).toLocaleString('en-IN');
  return lang === 'bn' ? toBnDigits(formatted) : formatted;
}

export function formatDecimal(num: number, lang: Language, digits = 1): string {
  const fixed = Math.abs(num).toFixed(digits);
  return lang === 'bn' ? toBnDigits(fixed) : fixed;
}

export function formatTaka(amount: number, lang: Language): string {
  return `৳${formatNumber(amount, lang)}`;
}

export function formatRelativeTime(isoDate: string, lang: Language): string {
  const diffMs = Math.max(0, Date.now() - new Date(isoDate).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) {
    return lang === 'bn' ? 'এইমাত্র আপডেট হয়েছে' : 'Just now';
  }
  if (mins < 60) {
    return lang === 'bn'
      ? `${toBnDigits(mins)} মিনিট আগে আপডেট হয়েছে`
      : `Updated ${mins} mins ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return lang === 'bn'
      ? `${toBnDigits(hours)} ঘণ্টা আগে আপডেট হয়েছে`
      : `Updated ${hours} hr${hours > 1 ? 's' : ''} ago`;
  }
  const days = Math.floor(hours / 24);
  return lang === 'bn'
    ? `${toBnDigits(days)} দিন আগে আপডেট হয়েছে`
    : `Updated ${days} day${days > 1 ? 's' : ''} ago`;
}

export function getTodayLabel(lang: Language): string {
  const now = new Date();
  if (lang === 'bn') {
    const monthsBn = [
      'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
      'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
    ];
    return `${toBnDigits(now.getDate())} ${monthsBn[now.getMonth()]} ${toBnDigits(now.getFullYear())}`;
  }
  return now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
