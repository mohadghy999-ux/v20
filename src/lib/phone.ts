export const FATHER_PHONE_LABEL = 'رقم هاتف ولي الأمر (الأب) - أساسي';
export const MOTHER_PHONE_LABEL = 'رقم هاتف ولي الأمر الثاني (الأم) - اختياري';

export const PARENT_PHONE_PLACEHOLDER = 'مثال: 01012345678';

export const PARENT_PHONE_WHATSAPP_NOTICE =
  'تنبيه: يُرجى إدخال رقم عليه واتساب فعال لاستلام تقارير الحضور والتقييم تلقائياً.';

export const PARENT_PHONE_ERROR_MESSAGE =
  'رقم غير صحيح، يجب إدخال رقم موبايل مصري مكون من 11 رقماً ويبدأ بـ 01';

/**
 * Converts Arabic-Indic (٠-٩) and Extended Arabic-Indic/Persian (۰-۹) digits
 * into standard English ASCII digits (0-9).
 */
export function convertArabicDigitsToEnglish(input: string): string {
  return String(input || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Auto-converts Arabic numerals to English digits while typing/pasting,
 * strips formatting symbols (spaces/dashes/plus/parens), and normalizes
 * Egyptian country code prefixes (+20 / 0020) when pasted.
 */
export function formatParentPhoneInput(raw: string): string {
  let digits = convertArabicDigitsToEnglish(raw).replace(/\D/g, '');
  if (digits.startsWith('0020') && digits.length >= 14) {
    digits = digits.slice(3);
  } else if (digits.startsWith('2001') && digits.length >= 13) {
    digits = digits.slice(2);
  } else if (digits.startsWith('201') && digits.length === 12) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 15);
}

/**
 * Strict validation for an 11-digit Egyptian mobile number starting with 010, 011, 012, or 015.
 */
export function isValidEgyptianMobile(raw: string): boolean {
  const normalized = formatParentPhoneInput(raw);
  return /^01[0125]\d{8}$/.test(normalized);
}
