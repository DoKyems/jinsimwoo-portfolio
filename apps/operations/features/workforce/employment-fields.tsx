'use client';
import {
  EMPLOYMENT_CONSENT_VERSION,
  EMPLOYMENT_CONSENTS,
  RESIDENT_NOTICE,
  DOCUMENT_KINDS,
  DOCUMENT_LABELS,
} from '@/domain/accounts/employment.mjs';
export default function EmploymentFields({
  record,
  disabled = false,
}: {
  record?: any;
  disabled?: boolean;
}) {
  return (
    <fieldset className="employment-fields" disabled={disabled}>
      <legend>직원 정보</legend>
      <label className="field">
        주민등록번호
        <input
          name="residentNumber"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={14}
          required={!record?.residentMasked && !record?.registered?.residentNumber}
          placeholder={
            record?.residentMasked
              ? `${record.residentMasked} · 변경할 때만 입력`
              : record?.registered?.residentNumber ? '변경할 때만 입력' : '13자리'
          }
        />
      </label>
      <label className="field">
        주소
        <input
          name="address"
          autoComplete="street-address"
          defaultValue={record?.address || ''}
          placeholder={record?.registered?.address ? '변경할 때만 입력' : undefined}
          required={!record?.registered?.address}
          minLength={5}
          maxLength={300}
        />
      </label>
      <div className="employment-bank">
        <label className="field">
          은행
          <input
            name="bank"
            list="employment-banks"
            autoComplete="off"
            defaultValue={record?.bank || ''}
            placeholder={record?.registered?.bank ? '변경할 때만 입력' : undefined}
            required={!record?.registered?.bank}
            minLength={2}
            maxLength={40}
          />
          <datalist id="employment-banks">
            {[
              '국민은행',
              '신한은행',
              '우리은행',
              '하나은행',
              '농협은행',
              '기업은행',
              '카카오뱅크',
              '토스뱅크',
              '케이뱅크',
              '새마을금고',
              '신협',
              '우체국',
              '부산은행',
              '경남은행',
              'iM뱅크',
              'SC제일은행',
            ].map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <label className="field">
          계좌번호
          <input
            name="accountNumber"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={record?.accountNumber || ''}
            placeholder={record?.registered?.accountNumber ? '변경할 때만 입력' : undefined}
            required={!record?.registered?.accountNumber}
            minLength={6}
            maxLength={40}
          />
        </label>
      </div>
      <div className="employment-files">
        {DOCUMENT_KINDS.map((kind) => (
          <label key={kind} className="field">
            {DOCUMENT_LABELS[kind]}
            <input
              type="file"
              name={kind}
              accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif"
              required={!record?.documents?.[kind]}
            />
            <span className="muted-caption">
              {record?.documents?.[kind]
                ? '등록됨 · 파일을 선택하면 교체'
                : '사진 또는 PDF · 최대 10MB'}
            </span>
          </label>
        ))}
      </div>
      <input
        type="hidden"
        name="consentVersion"
        value={EMPLOYMENT_CONSENT_VERSION}
      />
      <div className="employment-consents">
        <p className="employment-purpose">{RESIDENT_NOTICE}</p>
        {Object.entries(EMPLOYMENT_CONSENTS).map(([kind, value]) => (
          <div key={kind}>
            <label className="employment-check">
              <input type="checkbox" name={`${kind}Consent`} required />
              {value.title} (필수)
            </label>
            <details>
              <summary>동의 내용</summary>
              <p>{value.text}</p>
            </details>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
