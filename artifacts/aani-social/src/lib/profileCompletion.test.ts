import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { act, createElement, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  ProfileFormFields,
  buildBirthDate,
  parseBirthDateParts,
  type ProfileFormFieldsProps,
} from '../components/auth/ProfileFormFields';
import { ONBOARDING_TERMS_VERSION } from './onboarding';
import {
  PROFILE_COMPLETION_MESSAGES,
  completeOnboarding,
  readBirthDate,
  validateProfileDraft,
  type ProfileDraft,
} from './profileCompletion';
import { USERNAME_HINT, USERNAME_MESSAGES } from './usernameRules';

/**
 * نموذج إكمال التسجيل: نفس التحقق للتسجيل بالبريد ولمستخدم Google.
 * لا حفظ بلا موافقة، ولا اختيار افتراضي للجنس، واسم المستخدم بقواعد 1–32.
 * والحفظ لا يكتب على profiles مباشرة: دالة ذرية واحدة تعيد قرار السجل.
 */

const TODAY = new Date(Date.UTC(2026, 10, 28));

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost' });
globalThis.window = dom.window as unknown as Window & typeof globalThis;
globalThis.document = dom.window.document as unknown as Document;
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  writable: true,
  configurable: true,
});
globalThis.HTMLElement = dom.window.HTMLElement as unknown as typeof HTMLElement;
globalThis.Event = dom.window.Event as unknown as typeof Event;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
after(() => { dom.window.close(); });

const VALID: ProfileDraft = {
  fullName: 'مستخدم آني',
  username: 'a',
  birthDate: '1995-04-12',
  gender: 'male',
  termsAccepted: true,
};

type Call = { fn: string; args?: Record<string, unknown> };

function makeClient(options: {
  data?: unknown;
  error?: { code?: string | null; message?: string | null } | null;
  throws?: boolean;
  calls?: Call[];
} = {}) {
  const calls = options.calls ?? [];
  return {
    calls,
    async rpc(fn: string, args?: Record<string, unknown>) {
      calls.push({ fn, args });
      if (options.throws) throw new Error('network down');
      return { data: options.data ?? null, error: options.error ?? null };
    },
  };
}

test('تاريخ الميلاد: صيغة حقيقية بين 1900 واليوم', () => {
  assert.equal(readBirthDate('1995-04-12', TODAY), '1995-04-12');
  assert.equal(readBirthDate('1900-01-01', TODAY), '1900-01-01');
  assert.equal(readBirthDate('2026-11-28', TODAY), '2026-11-28');
  for (const value of [
    '2026-11-29', // غداً
    '1899-12-31',
    '1995-13-01',
    '1995-02-30',
    '1995-4-12',
    '12/04/1995',
    '',
    '   ',
    null,
    19950412,
  ]) {
    assert.equal(readBirthDate(value, TODAY), null, String(value));
  }
});

test('نموذج صالح: حرف واحد كاسم مستخدم، جنس صريح، وموافقة', () => {
  const result = validateProfileDraft(VALID, TODAY);
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok && result.value, {
    fullName: 'مستخدم آني',
    username: 'a',
    birthDate: '1995-04-12',
    gender: 'male',
    termsVersion: ONBOARDING_TERMS_VERSION,
  });
  assert.notEqual(ONBOARDING_TERMS_VERSION.trim(), '', 'the consent version must be recorded');
});

test('نموذج صالح: أسماء قصيرة جداً وطويلة وأرقام فقط', () => {
  for (const username of ['7', 'ab', '12', '123', '12345678901234567890', 'abcdefghijklmnopqrst', 'a1', 'A'.repeat(3)]) {
    const result = validateProfileDraft({ ...VALID, username }, TODAY);
    assert.equal(result.ok, true, username);
    assert.equal(result.ok && result.value.username, username.toLowerCase());
  }
});

test('لا حفظ بلا موافقة، ولا جنس مفترض، ولا بريد أو كلمة مرور', () => {
  const noConsent = validateProfileDraft({ ...VALID, termsAccepted: false }, TODAY);
  assert.equal(noConsent.ok, false);
  assert.equal(noConsent.ok === false && noConsent.field, 'terms');
  assert.equal(noConsent.ok === false && noConsent.message, PROFILE_COMPLETION_MESSAGES.termsRequired);

  const noGender = validateProfileDraft({ ...VALID, gender: null }, TODAY);
  assert.equal(noGender.ok, false);
  assert.equal(noGender.ok === false && noGender.field, 'gender');
  assert.equal(noGender.ok === false && noGender.message, PROFILE_COMPLETION_MESSAGES.genderRequired);
});

test('الاسم الكامل وتاريخ الميلاد واسم المستخدم: رسالة الحقل نفسه', () => {
  const cases: Array<{ patch: Partial<ProfileDraft>; field: string }> = [
    { patch: { fullName: '   ' }, field: 'fullName' },
    { patch: { fullName: 'ن'.repeat(121) }, field: 'fullName' },
    { patch: { username: '' }, field: 'username' },
    { patch: { username: 'a b' }, field: 'username' },
    { patch: { username: 'user-name' }, field: 'username' },
    { patch: { username: 'x'.repeat(33) }, field: 'username' },
    { patch: { birthDate: '' }, field: 'birthDate' },
    { patch: { birthDate: '1995-02-30' }, field: 'birthDate' },
    { patch: { birthDate: '2099-01-01' }, field: 'birthDate' },
  ];

  for (const item of cases) {
    const result = validateProfileDraft({ ...VALID, ...item.patch }, TODAY);
    assert.equal(result.ok, false, JSON.stringify(item.patch));
    assert.equal(result.ok === false && result.field, item.field, JSON.stringify(item.patch));
    assert.notEqual(result.ok === false && result.message, '');
  }
});

test('الحفظ يمر بدالة ذرية واحدة بالحقول والموافقة وإصدارها', async () => {
  const client = makeClient({ data: 'a' });
  const result = await completeOnboarding({ ...VALID, username: '@A' }, client, TODAY);

  assert.equal(result.ok, true);
  assert.equal(result.ok && result.username, 'a');
  assert.deepEqual(client.calls, [{
    fn: 'aani_complete_onboarding',
    args: {
      p_username: 'a',
      p_full_name: 'مستخدم آني',
      p_birth_date: '1995-04-12',
      p_gender: 'male',
      p_terms_version: ONBOARDING_TERMS_VERSION,
    },
  }]);
});

test('نموذج غير صالح لا يُرسل أي طلب', async () => {
  const client = makeClient({ data: 'a' });
  const result = await completeOnboarding({ ...VALID, termsAccepted: false }, client, TODAY);

  assert.equal(result.ok, false);
  assert.deepEqual(client.calls, []);
});

test('أخطاء الخادم تُترجم: مأخوذ، محجوز، ممنوع، موافقة، ودالة غير مثبتة', async () => {
  const cases: Array<{
    error: { code?: string | null; message?: string | null } | null;
    field: string;
    message: string;
  }> = [
    { error: { code: '23505', message: 'duplicate key value violates unique constraint' }, field: 'username', message: USERNAME_MESSAGES.taken },
    { error: { code: '42501', message: 'username reserved' }, field: 'username', message: USERNAME_MESSAGES.reserved },
    { error: { code: '42501', message: 'username blocked' }, field: 'username', message: USERNAME_MESSAGES.blocked },
    { error: { code: '22023', message: 'invalid_username' }, field: 'username', message: USERNAME_MESSAGES.invalidCharacters },
    { error: { code: '22023', message: 'terms_required' }, field: 'terms', message: PROFILE_COMPLETION_MESSAGES.termsRequired },
    { error: { code: '42883', message: 'could not find the function public.aani_complete_onboarding' }, field: 'save', message: PROFILE_COMPLETION_MESSAGES.notInstalled },
    { error: { code: 'PGRST202', message: 'not found' }, field: 'save', message: PROFILE_COMPLETION_MESSAGES.notInstalled },
    { error: { code: '500', message: 'boom' }, field: 'save', message: PROFILE_COMPLETION_MESSAGES.saveFailed },
  ];

  for (const item of cases) {
    const result = await completeOnboarding(VALID, makeClient({ error: item.error }), TODAY);
    assert.equal(result.ok, false, JSON.stringify(item.error));
    assert.equal(result.ok === false && result.field, item.field, JSON.stringify(item.error));
    assert.equal(result.ok === false && result.message, item.message, JSON.stringify(item.error));
  }

  const throwing = await completeOnboarding(VALID, makeClient({ throws: true }), TODAY);
  assert.equal(throwing.ok, false);
  assert.equal(throwing.ok === false && throwing.message, PROFILE_COMPLETION_MESSAGES.saveFailed);
});

/**
 * حقول تاريخ الميلاد والجنس في المكوّن المشترك: ثلاث قوائم منسدلة (يوم،
 * شهر رقمي، سنة) وقائمة جنس واحدة بلا اختيار افتراضي. الصيغة المرسلة تبقى
 * YYYY-MM-DD والتحقق التقويمي يبقى في validateProfileDraft.
 */

function renderFields(
  draft: Partial<ProfileDraft> = {},
  props: Partial<ProfileFormFieldsProps> = {},
): string {
  return renderToStaticMarkup(createElement(ProfileFormFields, {
    draft: {
      fullName: '',
      username: '',
      birthDate: '',
      gender: null,
      termsAccepted: true,
      ...draft,
    },
    onChange: () => {},
    ...props,
  }));
}

function optionsOf(markup: string, id: string): Array<{ value: string; label: string }> {
  const select = new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)</select>`).exec(markup);
  assert.notEqual(select, null, `select #${id} must render`);
  const options = [...(select?.[1] ?? '').matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)<\/option>/g)];
  return options.map(match => ({ value: match[1], label: match[2] }));
}

/**
 * يثبّت المكوّن في DOM حقيقي (jsdom) بحالة نموذج حية، حتى تُختبر التغييرات
 * الفعلية على القوائم المنسدلة لا التصيير الساكن وحده.
 */
function mountFields(
  initialDraft: Partial<ProfileDraft> = {},
  options: { disabled?: boolean } = {},
) {
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const calls: Array<Partial<ProfileDraft>> = [];
  const api: {
    setDraft: (patch: Partial<ProfileDraft>) => void;
    draft: ProfileDraft;
  } = {
    setDraft: () => {},
    draft: {
      fullName: '',
      username: '',
      birthDate: '',
      gender: null,
      termsAccepted: true,
      ...initialDraft,
    },
  };

  function Harness() {
    const [draft, setDraft] = useState<ProfileDraft>(api.draft);
    useEffect(() => {
      api.setDraft = (patch: Partial<ProfileDraft>) =>
        setDraft(previous => ({ ...previous, ...patch }));
      api.draft = draft;
    });
    return createElement(ProfileFormFields, {
      draft,
      disabled: options.disabled,
      onChange: (patch: Partial<ProfileDraft>) => {
        calls.push(patch);
        setDraft(previous => ({ ...previous, ...patch }));
      },
    });
  }

  const root = createRoot(container);
  act(() => {
    root.render(createElement(Harness));
  });

  const select = (id: string) =>
    container.querySelector<HTMLSelectElement>(`select#${id}`)!;
  const setSelectValue = Object.getOwnPropertyDescriptor(
    dom.window.HTMLSelectElement.prototype,
    'value',
  )?.set;
  const choose = (id: string, value: string) => {
    const element = select(id);
    // تمرير القيمة عبر setter الأصلي حتى يرى React تغيّر القيمة الحقيقي.
    if (setSelectValue) {
      setSelectValue.call(element, value);
    } else {
      element.value = value;
    }
    act(() => {
      element.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
  };

  return {
    container,
    calls,
    api,
    select,
    choose,
    setDraft: (patch: Partial<ProfileDraft>) => {
      act(() => api.setDraft(patch));
    },
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

test('حقل تاريخ الميلاد: أيام 1–31، أشهر 1–12 بالأرقام، وسنوات من الحالية إلى 1900', () => {
  const markup = renderFields();
  assert.equal(/<input[^>]*type="date"/.test(markup), false, 'the native date input is replaced');

  const days = optionsOf(markup, 'auth-birth-day').filter(option => option.value !== '');
  assert.deepEqual(days.map(option => option.value), Array.from({ length: 31 }, (_, index) => String(index + 1)));
  assert.deepEqual(days.map(option => option.label), days.map(option => option.value));

  const months = optionsOf(markup, 'auth-birth-month').filter(option => option.value !== '');
  assert.deepEqual(months.map(option => option.value), Array.from({ length: 12 }, (_, index) => String(index + 1)));
  assert.deepEqual(months.map(option => option.label), months.map(option => option.value));

  const currentYear = new Date().getFullYear();
  const years = optionsOf(markup, 'auth-birth-year').filter(option => option.value !== '');
  assert.equal(years[0]?.value, String(currentYear));
  assert.equal(years[years.length - 1]?.value, '1900');
  assert.equal(years.length, currentYear - 1899);

  // ترتيب RTL: اليوم ثم الشهر ثم السنة، وفاصل بين الأول والثاني فقط.
  assert.ok(markup.indexOf('id="auth-birth-day"') < markup.indexOf('id="auth-birth-month"'));
  assert.ok(markup.indexOf('id="auth-birth-month"') < markup.indexOf('id="auth-birth-year"'));
  const segments = markup.match(/<div style="[^"]*"><label[^>]*for="auth-birth-(day|month|year)"/g) ?? [];
  assert.equal(segments.length, 3, 'the three segments render their floating label');
  assert.ok(segments[0].includes('border-left:1px solid #d8dfdb'), 'day keeps a separator on its left');
  assert.ok(segments[1].includes('border-left:1px solid #d8dfdb'), 'month keeps a separator on its left');
  assert.ok(segments[2].includes('border-left:none'), 'no separator after the year');

  // التسمية مرتبطة بمجموعة القوائم عبر aria-labelledby، ولا label يشير إلى عنصر غير موجود.
  assert.equal(/for="auth-birth-date"/.test(markup), false, 'no label points at a missing element');
  assert.match(markup, /<label[^>]*id="auth-birth-date-label"[^>]*>تاريخ الميلاد<\/label>/);
  assert.match(markup, /role="group"[^>]*aria-labelledby="auth-birth-date-label"/);
});

test('تحويل الاختيارات إلى YYYY-MM-DD وعدم إرسال تاريخ ناقص', () => {
  assert.equal(buildBirthDate({ day: '9', month: '3', year: '2005' }), '2005-03-09');
  assert.equal(buildBirthDate({ day: '31', month: '12', year: '1900' }), '1900-12-31');
  assert.equal(buildBirthDate({ day: '9', month: '3', year: '' }), '');
  assert.equal(buildBirthDate({ day: '', month: '3', year: '2005' }), '');
  assert.equal(buildBirthDate({ day: '9', month: '', year: '2005' }), '');
  assert.equal(buildBirthDate({ day: '', month: '', year: '' }), '');

  assert.deepEqual(parseBirthDateParts('2005-03-09'), { year: '2005', month: '3', day: '9' });
  assert.deepEqual(parseBirthDateParts(''), { year: '', month: '', day: '' });
  assert.deepEqual(parseBirthDateParts('9-3-2005'), { year: '', month: '', day: '' });

  // تاريخ ناقص لا يُقبل في النموذج.
  for (const birthDate of ['', '2005-03', '2005-3-9']) {
    const result = validateProfileDraft({ ...VALID, birthDate }, TODAY);
    assert.equal(result.ok, false, birthDate);
    assert.equal(result.ok === false && result.field, 'birthDate', birthDate);
  }
});

test('التحقق التقويمي يبقى في validateProfileDraft: 31 فبراير وتاريخ مستقبلي مرفوضان', () => {
  for (const birthDate of ['1995-02-31', '2000-02-30', '2026-11-29', '2027-01-01']) {
    const result = validateProfileDraft({ ...VALID, birthDate }, TODAY);
    assert.equal(result.ok, false, birthDate);
    assert.equal(result.ok === false && result.field, 'birthDate', birthDate);
  }
  const leap = validateProfileDraft({ ...VALID, birthDate: '2000-02-29' }, TODAY);
  assert.equal(leap.ok, true);
  assert.equal(leap.ok && leap.value.birthDate, '2000-02-29');
});

test('حقل الجنس: قائمة واحدة بلا اختيار افتراضي، والقيم male وfemale فقط', () => {
  const markup = renderFields();
  const genderOptions = optionsOf(markup, 'auth-gender');
  assert.deepEqual(genderOptions, [
    { value: '', label: 'اختر الجنس...' },
    { value: 'male', label: 'ذكر' },
    { value: 'female', label: 'أنثى' },
  ]);
  assert.equal(/aria-pressed/.test(markup), false, 'the old gender cards are gone');

  const empty = validateProfileDraft({ ...VALID, gender: null }, TODAY);
  assert.equal(empty.ok, false);
  assert.equal(empty.ok === false && empty.field, 'gender');

  for (const gender of ['male', 'female'] as const) {
    const result = validateProfileDraft({ ...VALID, gender }, TODAY);
    assert.equal(result.ok, true, gender);
    assert.equal(result.ok && result.value.gender, gender);
  }

  const other = validateProfileDraft({ ...VALID, gender: 'ذكر' as unknown as 'male' }, TODAY);
  assert.equal(other.ok, false);
  assert.equal(other.ok === false && other.field, 'gender');
});

test('نفس المكوّن المشترك مستخدم في التسجيل بالبريد وإكمال تسجيل Google', () => {
  const srcDir = join(fileURLToPath(new URL('.', import.meta.url)), '..');
  const authPage = readFileSync(join(srcDir, 'pages', 'AuthPage.tsx'), 'utf8');
  const onboardingPage = readFileSync(join(srcDir, 'pages', 'OnboardingPage.tsx'), 'utf8');

  for (const [name, source] of [['AuthPage', authPage], ['OnboardingPage', onboardingPage]]) {
    assert.equal(
      /import\s*\{\s*ProfileFormFields\s*\}\s*from\s*'@\/components\/auth\/ProfileFormFields'/.test(source),
      true,
      `${name} must import the shared fields component`,
    );
    assert.equal(/<ProfileFormFields\b/.test(source), true, `${name} must render the shared fields component`);
  }
});

test('سلوك تاريخ الميلاد: اليوم وحده أو اليوم والشهر لا يرسلان تاريخاً مكتملاً', () => {
  const view = mountFields();
  try {
    view.choose('auth-birth-day', '15');
    assert.equal(view.select('auth-birth-day').value, '15');
    assert.deepEqual(view.calls, [{ birthDate: '' }]);

    view.choose('auth-birth-month', '4');
    assert.equal(view.select('auth-birth-day').value, '15', 'partial selections stay in place');
    assert.equal(view.select('auth-birth-month').value, '4');
    assert.deepEqual(view.calls, [{ birthDate: '' }, { birthDate: '' }]);
    assert.equal(view.api.draft.birthDate, '');
  } finally {
    view.unmount();
  }
});

test('سلوك تاريخ الميلاد: اكتمال الاختيارات ينتج YYYY-MM-DD وتغيير جزء بعد الاكتمال يحدّثه', () => {
  const view = mountFields();
  try {
    view.choose('auth-birth-day', '9');
    view.choose('auth-birth-month', '3');
    view.choose('auth-birth-year', '2005');
    assert.equal(view.api.draft.birthDate, '2005-03-09');

    view.choose('auth-birth-day', '21');
    assert.equal(view.api.draft.birthDate, '2005-03-21');
    assert.equal(view.select('auth-birth-day').value, '21');
    assert.equal(view.select('auth-birth-month').value, '3');
    assert.equal(view.select('auth-birth-year').value, '2005');

    view.choose('auth-birth-year', '1998');
    assert.equal(view.api.draft.birthDate, '1998-03-21');
  } finally {
    view.unmount();
  }
});

test('سلوك تاريخ الميلاد: إعادة ضبط النموذج من تاريخ مكتمل إلى فارغ تعيد القوائم الثلاث إلى فارغة', () => {
  const view = mountFields({ birthDate: '2005-03-09' });
  try {
    assert.equal(view.select('auth-birth-day').value, '9');
    assert.equal(view.select('auth-birth-month').value, '3');
    assert.equal(view.select('auth-birth-year').value, '2005');

    view.setDraft({ birthDate: '' });
    assert.equal(view.select('auth-birth-day').value, '');
    assert.equal(view.select('auth-birth-month').value, '');
    assert.equal(view.select('auth-birth-year').value, '');

    // تاريخ جديد كامل بعد الضبط يعيد القوائم إلى قيمه.
    view.setDraft({ birthDate: '1991-12-31' });
    assert.equal(view.select('auth-birth-day').value, '31');
    assert.equal(view.select('auth-birth-month').value, '12');
    assert.equal(view.select('auth-birth-year').value, '1991');
  } finally {
    view.unmount();
  }
});

test('سلوك تاريخ الميلاد: الاختيارات الجزئية لا تختفي أثناء التحديثات المتتالية الفارغة', () => {
  const view = mountFields({ birthDate: '', fullName: 'مستخدم' });
  try {
    view.choose('auth-birth-day', '7');
    view.choose('auth-birth-month', '11');
    // تحديث النموذج بحقل آخر مع بقاء التاريخ فارغاً لا يمسح الاختيار الجزئي.
    view.setDraft({ fullName: 'اسم آخر' });
    assert.equal(view.select('auth-birth-day').value, '7');
    assert.equal(view.select('auth-birth-month').value, '11');
    assert.equal(view.select('auth-birth-year').value, '');

    view.choose('auth-birth-year', '1977');
    assert.equal(view.api.draft.birthDate, '1977-11-07');
  } finally {
    view.unmount();
  }
});

test('سلوك الجنس: male ثم female يحدّثان القيمة، وplaceholder يعيدها إلى null', () => {
  const view = mountFields();
  try {
    view.choose('auth-gender', 'male');
    assert.equal(view.api.draft.gender, 'male');
    assert.equal(view.select('auth-gender').value, 'male');

    view.choose('auth-gender', 'female');
    assert.equal(view.api.draft.gender, 'female');
    assert.equal(view.select('auth-gender').value, 'female');

    view.choose('auth-gender', '');
    assert.equal(view.api.draft.gender, null);
    assert.equal(view.select('auth-gender').value, '');
    assert.equal(
      view.select('auth-gender').value,
      view.api.draft.gender ?? '',
      'the select always mirrors draft.gender',
    );

    const other = validateProfileDraft({ ...VALID, gender: view.api.draft.gender }, TODAY);
    assert.equal(other.ok, false);
    assert.equal(other.ok === false && other.field, 'gender');
  } finally {
    view.unmount();
  }
});

test('سلوك معطّل: disabled يمنع تغيير التاريخ والجنس', () => {
  const view = mountFields({ birthDate: '', gender: 'male' }, { disabled: true });
  try {
    view.choose('auth-birth-day', '5');
    view.choose('auth-birth-month', '6');
    view.choose('auth-gender', 'female');
    assert.deepEqual(view.calls, [], 'no onChange fires while disabled');
    assert.equal(view.api.draft.gender, 'male');
    assert.equal(view.api.draft.birthDate, '');

    // إعادة التصيير تعيد القوائم إلى قيم النموذج غير المتغيرة.
    view.setDraft({ fullName: 'إعادة تصيير' });
    assert.equal(view.select('auth-gender').value, 'male');
    assert.equal(view.select('auth-birth-day').value, '');
    assert.equal(view.select('auth-birth-month').value, '');
  } finally {
    view.unmount();
  }
});

test('السلوك الافتراضي لحقل اسم المستخدم يحتفظ بعلامة @ والشرح (تسجيل البريد)', () => {
  const markup = renderFields();
  assert.match(markup, /<span[^>]*aria-hidden="true"[^>]*>@<\/span>/);
  assert.match(markup, new RegExp(`id="auth-username-hint"[^>]*>${USERNAME_HINT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<`));
  assert.match(markup, /id="auth-username"[^>]*aria-describedby="auth-username-hint"/);
});

test('إخفاء @ والشرح عبر الخصائص الاختيارية يُبقي الحقل ورسالة الحالة', () => {
  const markup = renderFields(
    { username: 'a' },
    { showUsernamePrefix: false, showUsernameHint: false, usernameNotice: 'اسم المستخدم متاح.', usernameNoticeTone: 'ok' },
  );
  assert.equal(markup.includes('>@</span>'), false, 'the @ prefix is hidden');
  assert.equal(markup.includes('id="auth-username-hint"'), false, 'the static hint is hidden');
  assert.equal(markup.includes(USERNAME_HINT), false, 'the hint text is not rendered');
  assert.equal(markup.includes('aria-describedby="auth-username-hint"'), false, 'no dangling aria-describedby');
  assert.match(markup, /id="auth-username"/, 'the username input remains');
  assert.match(markup, /value="a"/, 'the username value is unchanged');
  assert.match(markup, /role="status"[^>]*>اسم المستخدم متاح\.</, 'the dynamic notice remains');
});

test('afterUsername يُدرج المحتوى مباشرة بعد اسم المستخدم وقبل تاريخ الميلاد دون كسر بقية الحقول', () => {
  const markup = renderFields({}, {
    afterUsername: createElement('div', { id: 'after-username' }, 'محتوى بعد اسم المستخدم'),
  });
  const usernameIndex = markup.indexOf('id="auth-username"');
  const afterIndex = markup.indexOf('id="after-username"');
  const birthDateIndex = markup.indexOf('id="auth-birth-day"');
  const genderIndex = markup.indexOf('id="auth-gender"');
  const termsIndex = markup.indexOf('id="auth-terms"');
  assert.ok(usernameIndex >= 0 && afterIndex > usernameIndex, 'inserted after the username input');
  assert.ok(birthDateIndex > afterIndex, 'inserted before the birth date fields');
  assert.ok(genderIndex > birthDateIndex, 'gender still follows birth date');
  assert.ok(termsIndex > genderIndex, 'the consent checkbox still renders last');
  assert.equal(markup.includes('id="after-username"'), true);
});

test('شاشة إكمال Google تستخدم خصائص الإخفاء والمنفذ بعد اسم المستخدم', () => {
  const srcDir = join(fileURLToPath(new URL('.', import.meta.url)), '..');
  const onboardingPage = readFileSync(join(srcDir, 'pages', 'OnboardingPage.tsx'), 'utf8');
  assert.match(onboardingPage, /showUsernamePrefix=\{false\}/);
  assert.match(onboardingPage, /showUsernameHint=\{false\}/);
  assert.match(onboardingPage, /afterUsername=\{/);
  const authPage = readFileSync(join(srcDir, 'pages', 'AuthPage.tsx'), 'utf8');
  assert.equal(/showUsernamePrefix|showUsernameHint|afterUsername/.test(authPage), false);
});
