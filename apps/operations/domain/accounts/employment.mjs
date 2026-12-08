import { canViewEmployeePersonalInfo } from './access.mjs';

export const EMPLOYMENT_CONSENT_VERSION = '2026-12-03';
export const DOCUMENT_KINDS = ['health', 'contract'];
/** @type {Record<string, string>} */
export const DOCUMENT_LABELS = { health: '보건증', contract: '근로계약서' };
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const EMPLOYMENT_CONSENTS = {
  personal: {
    title: '개인정보 수집·이용 동의',
    text: '진심우는 근로계약 이행, 직원 연락, 급여 지급 및 세무·보험 업무를 위해 이름, 전화번호, 주소, 은행·계좌번호, 근로계약서를 수집·이용합니다. 근로계약 관련 자료는 근로관계 종료 후 3년간, 세무 증빙은 법정 보존기간 동안 보관한 뒤 파기합니다. 동의를 거부할 수 있으며, 거부 시 앱에서 직원 정보 등록을 완료할 수 없습니다. 매장 담당자에게 별도 제출 방법을 문의할 수 있습니다.',
  },
  health: {
    title: '건강정보 수집·이용 별도 동의',
    text: '진심우는 식품위생 관련 근무 적합 여부와 건강진단 유효기간 확인을 위해 보건증(건강진단결과서)의 건강정보를 수집·이용합니다. 재직 중 유효한 서류를 보관하며 새 서류로 교체하거나 퇴직하면 파기합니다. 동의를 거부할 수 있으며, 거부 시 앱으로 보건증을 제출할 수 없습니다. 매장 담당자에게 별도 확인 방법을 문의할 수 있습니다.',
  },
};
export const RESIDENT_NOTICE =
  '주민등록번호는 급여 소득세 원천징수·지급명세서 및 4대 보험 신고에 필요한 법정 업무에만 사용합니다. 일반 개인정보 동의로 이용 범위를 넓히지 않습니다.';

const cleanText = (value, label, min, max) => {
  const text = String(value ?? '')
    .normalize('NFKC')
    .trim();
  if (
    text.length < min ||
    text.length > max ||
    /[\u0000-\u001f\u007f]/.test(text)
  )
    throw Error(`${label}을(를) 확인하세요.`);
  return text;
};
export function normalizeResident(value) {
  const input = String(value ?? '').trim();
  if (!/^\d{6}-?\d{7}$/.test(input))
    throw Error('주민등록번호 13자리를 입력하세요.');
  const digits = input.replace('-', '');
  const marker = Number(digits[6]);
  const century = [3, 4, 7, 8].includes(marker)
    ? 2000
    : [0, 9].includes(marker)
      ? 1800
      : 1900;
  const year = century + Number(digits.slice(0, 2)),
    month = Number(digits.slice(2, 4)),
    day = Number(digits.slice(4, 6));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    throw Error('주민등록번호의 생년월일을 확인하세요.');
  return digits;
}
function normalizeAccount(value) {
  const accountRaw = String(value ?? '').trim();
  if (!/^[\d -]{6,40}$/.test(accountRaw)) throw Error('계좌번호를 확인하세요.');
  const accountNumber = accountRaw.replace(/[ -]/g, '');
  if (!/^\d{6,30}$/.test(accountNumber)) throw Error('계좌번호를 확인하세요.');
  return accountNumber;
}

export function missingPayroll(profile) {
  return {
    resident: !profile?.residentNumber,
    bank: !profile?.bank,
    account: !profile?.accountNumber,
  };
}

// A returning employee supplies only missing fields. Full enrollment and file
// replacement still use validateEmployment and their separate health consent.
export function completePayroll(previous, input, now = Date.now()) {
  const missing = missingPayroll(previous);
  if (!Object.values(missing).some(Boolean))
    throw Error('이미 등록되어 있습니다.');
  if (
    input.personalConsent !== true ||
    input.consentVersion !== EMPLOYMENT_CONSENT_VERSION
  )
    throw Error('급여 정보 수집·이용에 동의해 주세요.');
  return {
    documents: {},
    ...previous,
    residentNumber: missing.resident
      ? normalizeResident(input.residentNumber)
      : previous.residentNumber,
    bank: missing.bank ? cleanText(input.bank, '은행', 2, 40) : previous.bank,
    accountNumber: missing.account
      ? normalizeAccount(input.accountNumber)
      : previous.accountNumber,
    payrollConsent: {
      version: EMPLOYMENT_CONSENT_VERSION,
      at: now,
      purpose: 'payroll-tax-insurance',
    },
    updatedAt: now,
  };
}
export function validateEmployment(input, previous = null, now = Date.now()) {
  if (
    input.consentVersion !== EMPLOYMENT_CONSENT_VERSION ||
    input.personalConsent !== true ||
    input.healthConsent !== true
  )
    throw Error('개인정보와 건강정보 수집·이용에 각각 동의해 주세요.');
  const residentNumber = input.residentNumber
    ? normalizeResident(input.residentNumber)
    : previous?.residentNumber;
  if (!residentNumber) throw Error('주민등록번호 13자리를 입력하세요.');
  const accountNumber = normalizeAccount(input.accountNumber || previous?.accountNumber);
  return {
    residentNumber,
    address: cleanText(input.address || previous?.address, '주소', 5, 300),
    bank: cleanText(input.bank || previous?.bank, '은행', 2, 40),
    accountNumber,
    consent: {
      version: EMPLOYMENT_CONSENT_VERSION,
      personal: true,
      health: true,
      at: now,
      residentPurpose: 'payroll-tax-insurance',
    },
    ...(previous?.payrollConsent
      ? { payrollConsent: previous.payrollConsent }
      : {}),
    previousConsents: [
      ...(previous?.previousConsents || []),
      ...(previous?.consent ? [previous.consent] : []),
    ].slice(-20),
    documents: previous?.documents || {},
    updatedAt: now,
  };
}
export const maskedResident = (number) =>
  number ? `${number.slice(0, 6)}-${number[6]}******` : '';
export function employmentRecord(profile) {
  if (!profile) return { submitted: false, documents: {} };
  return {
    submitted: true,
    residentMasked: maskedResident(profile.residentNumber),
    address: profile.address,
    bank: profile.bank,
    accountNumber: profile.accountNumber,
    updatedAt: profile.updatedAt,
    consent: profile.consent,
    documents: Object.fromEntries(
      DOCUMENT_KINDS.filter((kind) => profile.documents?.[kind]).map((kind) => [
        kind,
        {
          name: profile.documents[kind].name,
          size: profile.documents[kind].size,
          at: profile.documents[kind].at,
        },
      ]),
    ),
  };
}
// An employee can replace their submission without receiving its stored values.
export function employmentSubmissionStatus(profile) {
  return {
    registered: {
      residentNumber: !!profile?.residentNumber,
      address: !!profile?.address,
      bank: !!profile?.bank,
      accountNumber: !!profile?.accountNumber,
    },
    documents: Object.fromEntries(DOCUMENT_KINDS.map(kind => [kind, !!profile?.documents?.[kind]])),
  };
}
export function requireEmploymentAccess(actor, targetId, privateRead = false) {
  if (
    !actor ||
    actor.disabled ||
    actor.role === 'tablet' ||
    (!canViewEmployeePersonalInfo(actor) && (privateRead || actor.id !== targetId))
  )
    throw Error('직원 정보에 접근할 권한이 없습니다.');
}
export function documentType(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 24));
  if (head.startsWith('%PDF-'))
    return { type: 'application/pdf', extension: 'pdf' };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return { type: 'image/jpeg', extension: 'jpg' };
  if (
    [137, 80, 78, 71, 13, 10, 26, 10].every(
      (value, index) => bytes[index] === value,
    )
  )
    return { type: 'image/png', extension: 'png' };
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP')
    return { type: 'image/webp', extension: 'webp' };
  if (
    head.slice(4, 8) === 'ftyp' &&
    /^(heic|heix|hevc|hevx|mif1|msf1)$/.test(head.slice(8, 12))
  )
    return { type: 'image/heic', extension: 'heic' };
  throw Error('서류는 PDF 또는 사진(JPG·PNG·WEBP·HEIC)으로 첨부하세요.');
}
