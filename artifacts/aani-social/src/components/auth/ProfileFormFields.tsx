import * as React from 'react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { PRIVACY_PATH, TERMS_PATH } from '@/lib/onboarding';
import { USERNAME_HINT, USERNAME_MAX_LENGTH } from '@/lib/usernameRules';
import type { ProfileDraft, ProfileGender } from '@/lib/profileCompletion';
import { languageDirection, useTranslation } from '@/i18n';

/**
 * حقول الملف الشخصي في التسجيل وإكمال التسجيل — مكوّن واحد يُعاد استخدامه.
 *
 * نفس الحقول في التسجيل بالبريد وفي إكمال تسجيل Google: الاسم الكامل، اسم
 * المستخدم، تاريخ الميلاد (birth_date)، الجنس باختيار صريح، والموافقة على
 * الشروط وسياسة الخصوصية (محددة افتراضياً وقابلة للإلغاء).
 *
 * لا بريد ولا كلمة مرور هنا: مستخدم Google لا يُطلب منه ما ليس عليه.
 */

export type ProfileFormFieldsProps = {
  draft: ProfileDraft;
  onChange: (patch: Partial<ProfileDraft>) => void;
  disabled?: boolean;
  /** رسالة تحت حقل اسم المستخدم: صيغة أو تحقق توفر. */
  usernameNotice?: string;
  usernameNoticeTone?: 'neutral' | 'ok' | 'error';
  /** هل يُعرض الحقل تحت عنوان فرعي (شاشة الإكمال)؟ */
  heading?: string;
  /** علامة @ قبل حقل اسم المستخدم — تُخفى في شاشة إكمال Google. */
  showUsernamePrefix?: boolean;
  /** الشرح الثابت تحت حقل اسم المستخدم — يُخفى في شاشة إكمال Google. */
  showUsernameHint?: boolean;
  /** محتوى يُدرج مباشرة بعد مجموعة اسم المستخدم وقبل تاريخ الميلاد. */
  afterUsername?: React.ReactNode;
};

type BirthDateParts = {
  day: string;
  month: string;
  year: string;
};
const EMPTY_BIRTH_DATE_PARTS: BirthDateParts = {
  day: '',
  month: '',
  year: '',
};
export function parseBirthDateParts(value: string): BirthDateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return EMPTY_BIRTH_DATE_PARTS;
  return {
    year: match[1],
    month: String(Number(match[2])),
    day: String(Number(match[3])),
  };
}
export function buildBirthDate(parts: BirthDateParts): string {
  const { day, month, year } = parts;
  if (!day || !month || !year) return '';
  return [
    year,
    month.padStart(2, '0'),
    day.padStart(2, '0'),
  ].join('-');
}

export function ProfileFormFields({
  draft,
  onChange,
  disabled = false,
  usernameNotice,
  usernameNoticeTone = 'neutral',
  heading,
  showUsernamePrefix = true,
  showUsernameHint = true,
  afterUsername,
}: ProfileFormFieldsProps) {
  const { t, language } = useTranslation();
  const [birthDateParts, setBirthDateParts] = useState<BirthDateParts>(
    () => parseBirthDateParts(draft.birthDate),
  );
  const previousBirthDate = useRef(draft.birthDate);
  useEffect(() => {
    if (draft.birthDate) {
      setBirthDateParts(parseBirthDateParts(draft.birthDate));
    } else if (previousBirthDate.current) {
      // تغيير النموذج من تاريخ مكتمل إلى فارغ يعيد القوائم الثلاث إلى الفراغ،
      // بينما تبقى الاختيارات الجزئية ما دام النموذج فارغاً منذ البداية.
      setBirthDateParts(EMPTY_BIRTH_DATE_PARTS);
    }
    previousBirthDate.current = draft.birthDate;
  }, [draft.birthDate]);
  const currentYear = new Date().getFullYear();
  const birthYears = Array.from(
    { length: currentYear - 1899 },
    (_, index) => String(currentYear - index),
  );
  const updateBirthDatePart = (
    key: keyof BirthDateParts,
    value: string,
  ) => {
    if (disabled) return;
    const nextParts: BirthDateParts = {
      ...birthDateParts,
      [key]: value,
    };
    setBirthDateParts(nextParts);
    onChange({ birthDate: buildBirthDate(nextParts) });
  };

  const noticeColor = usernameNoticeTone === 'ok'
    ? '#28553a'
    : usernameNoticeTone === 'error'
      ? '#74442e'
      : '#65716c';

  const selectGender = (gender: ProfileGender | null) => {
    if (disabled) return;
    onChange({ gender });
  };

  return (
    <>
      {heading && <p style={styles.heading}>{heading}</p>}

      <div style={styles.formGroup}>
        <label style={styles.label} htmlFor="auth-full-name">{t('onboarding.fullName')}</label>
        <input
          id="auth-full-name"
          type="text"
          required
          maxLength={120}
          autoComplete="name"
          value={draft.fullName}
          onChange={event => onChange({ fullName: event.target.value })}
          style={styles.input}
          disabled={disabled}
        />
      </div>

      <div style={styles.formGroup}>
        <label style={styles.label} htmlFor="auth-username">{t('onboarding.username')}</label>
        <div
          style={{
            ...styles.usernameRow,
            ...(showUsernamePrefix ? {} : { paddingInlineStart: '0' }),
          }}
        >
          {showUsernamePrefix && (
            <span style={styles.usernamePrefix} aria-hidden="true">@</span>
          )}
          <input
            id="auth-username"
            type="text"
            required
            minLength={1}
            maxLength={USERNAME_MAX_LENGTH}
            pattern="[A-Za-z0-9_.]+"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="username"
            dir="ltr"
            placeholder="username"
            value={draft.username}
            onChange={event => onChange({ username: event.target.value })}
            style={showUsernamePrefix ? styles.usernameInput : styles.usernameInputBare}
            disabled={disabled}
            aria-describedby={showUsernameHint ? 'auth-username-hint' : undefined}
          />
        </div>
        {showUsernameHint && (
          <span id="auth-username-hint" style={styles.hint}>{USERNAME_HINT}</span>
        )}
        {usernameNotice && (
          <span style={{ ...styles.hint, color: noticeColor, fontWeight: 700 }} role="status">
            {usernameNotice}
          </span>
        )}
      </div>

      {afterUsername}

      <div style={styles.formGroup}>
        <label id="auth-birth-date-label" style={styles.label}>
          {t('auth.birthDateLabel')}
        </label>
        <div
          dir={languageDirection(language)}
          style={styles.birthDateGroup}
          role="group"
          aria-labelledby="auth-birth-date-label"
        >
          <div style={styles.birthDateSegment}>
            <label
              htmlFor="auth-birth-day"
              style={styles.birthDateFloatingLabel}
            >
              {t('auth.birthDay')}
            </label>
            <select
              id="auth-birth-day"
              name="dob_day"
              required
              value={birthDateParts.day}
              onChange={event =>
                updateBirthDatePart('day', event.target.value)
              }
              style={styles.birthDateSelect}
              disabled={disabled}
              aria-label={t('auth.birthDayAriaLabel')}
            >
              <option value="" disabled>—</option>
              {Array.from({ length: 31 }, (_, index) => {
                const value = String(index + 1);
                return (
                  <option key={value} value={value}>
                    {value}
                  </option>
                );
              })}
            </select>
          </div>
          <div style={styles.birthDateSegment}>
            <label
              htmlFor="auth-birth-month"
              style={styles.birthDateFloatingLabel}
            >
              {t('auth.birthMonth')}
            </label>
            <select
              id="auth-birth-month"
              name="dob_month"
              required
              value={birthDateParts.month}
              onChange={event =>
                updateBirthDatePart('month', event.target.value)
              }
              style={styles.birthDateSelect}
              disabled={disabled}
              aria-label={t('auth.birthMonthAriaLabel')}
            >
              <option value="" disabled>—</option>
              {Array.from({ length: 12 }, (_, index) => {
                const value = String(index + 1);
                return (
                  <option key={value} value={value}>
                    {value}
                  </option>
                );
              })}
            </select>
          </div>
          <div style={{ ...styles.birthDateSegment, borderLeft: 'none' }}>
            <label
              htmlFor="auth-birth-year"
              style={styles.birthDateFloatingLabel}
            >
              {t('auth.birthYear')}
            </label>
            <select
              id="auth-birth-year"
              name="dob_year"
              required
              value={birthDateParts.year}
              onChange={event =>
                updateBirthDatePart('year', event.target.value)
              }
              style={styles.birthDateSelect}
              disabled={disabled}
              aria-label={t('auth.birthYearAriaLabel')}
            >
              <option value="" disabled>—</option>
              {birthYears.map(year => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div style={styles.formGroup}>
        <label
          style={styles.label}
          htmlFor="auth-gender"
        >
          {t('auth.genderLabel')}
        </label>
        <div style={styles.genderSelectWrap}>
          <select
            id="auth-gender"
            name="gender"
            required
            value={draft.gender ?? ''}
            onChange={event => {
              const value = event.target.value;
              if (value === 'male' || value === 'female') {
                selectGender(value);
              } else if (value === '') {
                selectGender(null);
              }
            }}
            style={styles.genderSelect}
            disabled={disabled}
            aria-label={t('auth.genderAriaLabel')}
          >
            <option value="">{t('auth.genderPlaceholder')}</option>
            <option value="male">{t('auth.genderMale')}</option>
            <option value="female">{t('auth.genderFemale')}</option>
          </select>
        </div>
      </div>

      <div style={styles.formGroup}>
        <label style={styles.consentRow} htmlFor="auth-terms">
          <input
            id="auth-terms"
            type="checkbox"
            checked={draft.termsAccepted}
            onChange={event => onChange({ termsAccepted: event.target.checked })}
            style={styles.consentCheckbox}
            disabled={disabled}
          />
          <span style={styles.consentText}>
            {t('auth.termsAgreePrefix')}{' '}
            <a href={TERMS_PATH} target="_blank" rel="noreferrer" style={styles.consentLink}>{t('auth.termsLink')}</a>
            {' '}{t('auth.termsAgreeAnd')}{' '}
            <a href={PRIVACY_PATH} target="_blank" rel="noreferrer" style={styles.consentLink}>{t('auth.privacyLink')}</a>.
          </span>
        </label>
      </div>
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  heading: {
    margin: '0 0 12px',
    fontSize: '14px',
    fontWeight: 700,
    color: '#243b35',
  },
  formGroup: { marginBottom: '18px' },
  label: {
    display: 'block',
    fontSize: '14px',
    fontWeight: 700,
    color: '#243b35',
    marginBottom: '8px',
  },
  input: {
    width: '100%',
    padding: '16px',
    border: '1px solid #d8dfdb',
    borderRadius: '12px',
    backgroundColor: '#ffffff',
    fontSize: '14px',
    color: '#243b35',
    outline: 'none',
    boxSizing: 'border-box',
    fontFamily: "'Tajawal', sans-serif",
  },
  usernameRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    border: '1px solid #d8dfdb',
    borderRadius: '12px',
    backgroundColor: '#ffffff',
    paddingInlineStart: '12px',
  },
  usernamePrefix: {
    fontSize: '14px',
    fontWeight: 700,
    color: '#65716c',
  },
  usernameInput: {
    flex: 1,
    minWidth: 0,
    padding: '16px 16px 16px 0',
    border: 'none',
    outline: 'none',
    backgroundColor: 'transparent',
    fontSize: '14px',
    color: '#243b35',
    fontFamily: "'Tajawal', sans-serif",
  },
  usernameInputBare: {
    flex: 1,
    minWidth: 0,
    padding: '16px',
    border: 'none',
    outline: 'none',
    backgroundColor: 'transparent',
    fontSize: '14px',
    color: '#243b35',
    fontFamily: "'Tajawal', sans-serif",
  },
  hint: {
    display: 'block',
    marginTop: '6px',
    fontSize: '12px',
    lineHeight: 1.6,
    color: '#65716c',
  },
  birthDateGroup: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    width: '100%',
    overflow: 'hidden',
    border: '1px solid #d8dfdb',
    borderRadius: '12px',
    backgroundColor: '#ffffff',
    boxSizing: 'border-box',
    transition: 'border-color .18s ease, box-shadow .18s ease',
  },
  birthDateSegment: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    justifyContent: 'center',
    padding: '7px 10px 5px',
    boxSizing: 'border-box',
    borderLeft: '1px solid #d8dfdb',
  },
  birthDateFloatingLabel: {
    display: 'block',
    paddingInline: '2px',
    marginBottom: '1px',
    color: '#56806c',
    fontSize: '11px',
    lineHeight: 1.5,
    fontWeight: 700,
  },
  birthDateSelect: {
    display: 'block',
    width: '100%',
    minWidth: 0,
    minHeight: '27px',
    padding: '0 2px',
    border: 'none',
    outline: 'none',
    backgroundColor: 'transparent',
    color: '#243b35',
    fontSize: '14px',
    fontWeight: 700,
    fontFamily: "'Tajawal', sans-serif",
    cursor: 'pointer',
    boxSizing: 'border-box',
  },
  genderSelectWrap: {
    position: 'relative',
    width: '100%',
  },
  genderSelect: {
    display: 'block',
    width: '100%',
    minHeight: '48px',
    padding: '12px 14px',
    border: '1px solid #d8dfdb',
    borderRadius: '12px',
    outline: 'none',
    backgroundColor: '#ffffff',
    color: '#243b35',
    fontSize: '14px',
    fontWeight: 700,
    fontFamily: "'Tajawal', sans-serif",
    boxSizing: 'border-box',
    cursor: 'pointer',
    transition: 'border-color .18s ease, box-shadow .18s ease',
  },
  consentRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    cursor: 'pointer',
  },
  consentCheckbox: {
    marginTop: '3px',
    width: '18px',
    height: '18px',
    flexShrink: 0,
    accentColor: '#243b35',
  },
  consentText: {
    fontSize: '13px',
    lineHeight: 1.8,
    color: '#243b35',
  },
  consentLink: {
    color: '#6266C7',
    fontWeight: 700,
    textDecoration: 'underline',
  },
};

export default ProfileFormFields;
