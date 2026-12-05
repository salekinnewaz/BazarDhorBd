import { CategoryId, DhakaAreaId, PlatformConfig, PlatformId } from '../types';

export const PLATFORMS: Record<PlatformId, PlatformConfig> = {
  chaldal: {
    id: 'chaldal',
    nameEn: 'Chaldal',
    nameBn: 'চালডাল',
    shortName: 'Chaldal',
    deliveryFee: 49,
    freeDeliveryThreshold: 1500,
    estimatedDeliveryEn: '1–2 hrs',
    estimatedDeliveryBn: '১–২ ঘণ্টা',
    accentHex: '#D97706',
    baseUrl: 'https://chaldal.com/search/',
  },
  shwapno: {
    id: 'shwapno',
    nameEn: 'Shwapno',
    nameBn: 'স্বপ্ন',
    shortName: 'Shwapno',
    deliveryFee: 59,
    freeDeliveryThreshold: 1500,
    estimatedDeliveryEn: '2–3 hrs',
    estimatedDeliveryBn: '২–৩ ঘণ্টা',
    accentHex: '#DC2626',
    baseUrl: 'https://www.shwapno.com/search?q=',
  },
  meenaclick: {
    id: 'meenaclick',
    nameEn: 'MeenaClick',
    nameBn: 'মীনা ক্লিক',
    shortName: 'MeenaClick',
    deliveryFee: 50,
    freeDeliveryThreshold: 1500,
    estimatedDeliveryEn: '2–4 hrs',
    estimatedDeliveryBn: '২–৪ ঘণ্টা',
    accentHex: '#059669',
    baseUrl: 'https://meenabazaronline.com/',
  },
  daraz: {
    id: 'daraz',
    nameEn: 'Daraz Mart',
    nameBn: 'দারাজ মার্ট',
    shortName: 'Daraz Mart',
    deliveryFee: 60,
    freeDeliveryThreshold: 1500,
    estimatedDeliveryEn: 'Next day',
    estimatedDeliveryBn: 'আগামীকাল',
    accentHex: '#EA580C',
    baseUrl: 'https://www.daraz.com.bd/catalog/?q=',
  },
  pandamart: {
    id: 'pandamart',
    nameEn: 'Pandamart',
    nameBn: 'পান্ডামার্ট',
    shortName: 'Pandamart',
    deliveryFee: 45,
    freeDeliveryThreshold: 1500,
    estimatedDeliveryEn: '30–45 min',
    estimatedDeliveryBn: '৩০–৪৫ মিনিট',
    accentHex: '#DB2777',
    baseUrl: 'https://www.foodpanda.com.bd/darkstore',
  },
};

export const PLATFORM_LIST: PlatformConfig[] = [
  PLATFORMS.chaldal,
  PLATFORMS.shwapno,
  PLATFORMS.meenaclick,
  PLATFORMS.daraz,
  PLATFORMS.pandamart,
];

export interface AreaOption {
  id: DhakaAreaId;
  nameBn: string;
  nameEn: string;
  bazars: { nameBn: string; nameEn: string }[];
}

export const DHAKA_AREAS: AreaOption[] = [
  {
    id: 'all-dhaka',
    nameBn: 'সারা ঢাকা',
    nameEn: 'All Dhaka',
    bazars: [
      { nameBn: 'কারওয়ান বাজার', nameEn: 'Karwan Bazar' },
      { nameBn: 'মিরপুর ১০ কাঁচাবাজার', nameEn: 'Mirpur 10 Kacha Bazar' },
    ],
  },
  {
    id: 'mirpur',
    nameBn: 'মিরপুর',
    nameEn: 'Mirpur',
    bazars: [
      { nameBn: 'মিরপুর ১০ কাঁচাবাজার', nameEn: 'Mirpur 10 Kacha Bazar' },
      { nameBn: 'মিরপুর ১ কাঁচাবাজার', nameEn: 'Mirpur 1 Kacha Bazar' },
      { nameBn: 'মিরপুর ১১ পলাশনগর বাজার', nameEn: 'Mirpur 11 Polashnagar Bazar' },
      { nameBn: 'শেওড়াপাড়া বাজার', nameEn: 'Shewrapara Bazar' },
    ],
  },
  {
    id: 'dhanmondi',
    nameBn: 'ধানমন্ডি',
    nameEn: 'Dhanmondi',
    bazars: [
      { nameBn: 'হাতিরপুল কাঁচাবাজার', nameEn: 'Hatirpool Kacha Bazar' },
      { nameBn: 'নিউ মার্কেট কাঁচাবাজার', nameEn: 'New Market Kacha Bazar' },
      { nameBn: 'জিগাতলা কাঁচাবাজার', nameEn: 'Jigatola Kacha Bazar' },
      { nameBn: 'রায়েরবাজার কাঁচাবাজার', nameEn: 'Rayerbazar Kacha Bazar' },
    ],
  },
  {
    id: 'uttara',
    nameBn: 'উত্তরা',
    nameEn: 'Uttara',
    bazars: [
      { nameBn: 'উত্তরা সেক্টর ৭ কাঁচাবাজার', nameEn: 'Uttara Sector 7 Bazar' },
      { nameBn: 'আজমপুর কাঁচাবাজার', nameEn: 'Azampur Kacha Bazar' },
      { nameBn: 'উত্তরা সেক্টর ১১ বাজার', nameEn: 'Uttara Sector 11 Bazar' },
      { nameBn: 'দিয়াবাড়ি কাঁচাবাজার', nameEn: 'Diabari Kacha Bazar' },
    ],
  },
  {
    id: 'mohakhali',
    nameBn: 'মহাখালী',
    nameEn: 'Mohakhali',
    bazars: [
      { nameBn: 'মহাখালী কাঁচাবাজার', nameEn: 'Mohakhali Kacha Bazar' },
      { nameBn: 'ওয়ারলেস গেট বাজার', nameEn: 'Wireless Gate Bazar' },
      { nameBn: 'সাতরাস্তা বাজার', nameEn: 'Satrasta Bazar' },
    ],
  },
  {
    id: 'gulshan-banani',
    nameBn: 'গুলশান/বনানী',
    nameEn: 'Gulshan/Banani',
    bazars: [
      { nameBn: 'বনানী কাঁচাবাজার', nameEn: 'Banani Kacha Bazar' },
      { nameBn: 'গুলশান ডিসিসি মার্কেট', nameEn: 'Gulshan DCC Market' },
      { nameBn: 'নতুন বাজার কাঁচাবাজার', nameEn: 'Notun Bazar Kacha Bazar' },
    ],
  },
  {
    id: 'mohammadpur',
    nameBn: 'মোহাম্মদপুর',
    nameEn: 'Mohammadpur',
    bazars: [
      { nameBn: 'টাউন হল কাঁচাবাজার', nameEn: 'Town Hall Kacha Bazar' },
      { nameBn: 'কৃষি মার্কেট কাঁচাবাজার', nameEn: 'Krishi Market Kacha Bazar' },
      { nameBn: 'বসিলা কাঁচাবাজার', nameEn: 'Bosila Kacha Bazar' },
    ],
  },
  {
    id: 'karwan-bazar',
    nameBn: 'কারওয়ান বাজার',
    nameEn: 'Karwan Bazar',
    bazars: [
      { nameBn: 'কারওয়ান বাজার খুচরা শেড', nameEn: 'Karwan Bazar Retail Shed' },
      { nameBn: 'কারওয়ান বাজার কিচেন মার্কেট', nameEn: 'Karwan Bazar Kitchen Market' },
    ],
  },
  {
    id: 'rampura-badda',
    nameBn: 'রামপুরা/বাড্ডা',
    nameEn: 'Rampura/Badda',
    bazars: [
      { nameBn: 'রামপুরা কাঁচাবাজার', nameEn: 'Rampura Kacha Bazar' },
      { nameBn: 'মধ্য বাড্ডা কাঁচাবাজার', nameEn: 'Middle Badda Bazar' },
      { nameBn: 'মালিবাগ কাঁচাবাজার', nameEn: 'Malibagh Kacha Bazar' },
    ],
  },
];

export interface CategoryOption {
  id: CategoryId;
  nameBn: string;
  nameEn: string;
}

export const CATEGORIES: CategoryOption[] = [
  { id: 'all', nameBn: 'সব পণ্য', nameEn: 'All Items' },
  { id: 'rice-lentils', nameBn: 'চাল ও ডাল', nameEn: 'Rice & Lentils' },
  { id: 'oil', nameBn: 'ভোজ্যতেল', nameEn: 'Cooking Oil' },
  { id: 'veggies-spices', nameBn: 'সবজি ও মসলা', nameEn: 'Veggies & Spices' },
  { id: 'protein', nameBn: 'মাছ, মাংস ও ডিম', nameEn: 'Meat, Fish & Eggs' },
  { id: 'dairy-essentials', nameBn: 'দুধ ও নাস্তা', nameEn: 'Dairy & Essentials' },
  { id: 'household', nameBn: 'নিত্যপ্রয়োজনীয়', nameEn: 'Household' },
];

export const TRENDING_SEARCHES = [
  { labelBn: 'সয়াবিন তেল ৫ লিটার', labelEn: 'Soybean Oil 5L', query: 'সয়াবিন তেল' },
  { labelBn: 'মিনিকেট চাল', labelEn: 'Miniket Rice', query: 'miniket' },
  { labelBn: 'ব্রয়লার মুরগি', labelEn: 'Broiler Chicken', query: 'murgi' },
  { labelBn: 'ডিম ১ ডজন', labelEn: 'Eggs 12 pcs', query: 'dim' },
  { labelBn: 'দেশি পেঁয়াজ', labelEn: 'Deshi Onion', query: 'peyaj' },
  { labelBn: 'রুই মাছ', labelEn: 'Rui Fish', query: 'rui' },
  { labelBn: 'সরিষার তেল', labelEn: 'Mustard Oil', query: 'sorisha' },
  { labelBn: 'চিনিগুড়া চাল', labelEn: 'Chinigura Rice', query: 'chinigura' },
];
