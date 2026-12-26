export interface PasswordStrengthResult {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  notCommon: boolean;
  noPersonalInfo: boolean;
  score: number;
  strong: boolean;
}

const COMMON_WEAK_PASSWORDS = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  '01234567',
  '012345678',
  '0123456789',
  '11111111',
  '00000000',
  '87654321',
  'password',
  'password1',
  'password123',
  'pass1234',
  'qwerty123',
  'qwertyui',
  'abcd1234',
  'abc12345',
  'admin123',
  'welcome1',
  'iloveyou',
  'letmein1',
  'bangladesh',
]);

export function evaluatePasswordStrength(
  password: string,
  opts?: { email?: string; phone?: string; channelName?: string }
): PasswordStrengthResult {
  const pw = String(password || '');
  const lower = pw.toLowerCase();

  const minLength = pw.length >= 8;
  const hasUpper = /[A-Z]/.test(pw);
  const hasLower = /[a-z]/.test(pw);
  const hasNumber = /\d/.test(pw);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(pw);

  const isRepeated = /^(.)\1{5,}$/.test(pw);
  const isSequential = /(012345|123456|234567|345678|456789|abcdef|qwerty)/i.test(pw);
  const notCommon = pw.length > 0 && !COMMON_WEAK_PASSWORDS.has(lower) && !isRepeated && !isSequential;

  let noPersonalInfo = true;
  if (pw.length >= 4) {
    const emailPrefix = String(opts?.email || '').split('@')[0]?.trim().toLowerCase();
    if (emailPrefix && emailPrefix.length >= 4 && lower.includes(emailPrefix)) {
      noPersonalInfo = false;
    }
    const phoneDigits = String(opts?.phone || '').replace(/\D/g, '');
    if (phoneDigits.length >= 6 && lower.includes(phoneDigits.slice(-6))) {
      noPersonalInfo = false;
    }
  }

  const checks = [minLength, hasUpper, hasLower, hasNumber, hasSymbol, notCommon, noPersonalInfo];
  const score = checks.filter(Boolean).length;
  const strong = minLength && hasUpper && hasLower && hasNumber && hasSymbol && notCommon && noPersonalInfo;

  return {
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSymbol,
    notCommon,
    noPersonalInfo,
    score,
    strong,
  };
}
