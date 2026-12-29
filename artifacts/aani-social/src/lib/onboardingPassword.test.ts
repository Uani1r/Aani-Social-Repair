import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { MIN_PASSWORD_LENGTH } from './accountAuth';
import {
  ONBOARDING_PASSWORD_MESSAGES,
  completeOnboardingWithPassword,
  isOnboardingPasswordLongEnough,
  type OnboardingPasswordFlowDeps,
} from './onboardingPassword';
import {
  PROFILE_COMPLETION_MESSAGES,
  type CompleteOnboardingResult,
  type ProfileDraft,
} from './profileCompletion';

const USER_ID = 'google-user-1';
const PASSWORD = 'Aani-pass-1234';

const DRAFT: ProfileDraft = {
  fullName: 'مستخدم آني',
  username: 'aani_user',
  birthDate: '1995-04-12',
  gender: 'male',
  termsAccepted: true,
};

type Calls = string[];

function createDeps(options: {
  calls?: Calls;
  user?: { id?: string | null } | null;
  getUserError?: unknown;
  getUserThrows?: boolean;
  updateError?: unknown;
  updateThrows?: boolean;
  completeResult?: CompleteOnboardingResult;
  completeThrows?: boolean;
  verifyResult?: { ok: boolean; message?: string };
  verifyThrows?: boolean;
} = {}) {
  const calls = options.calls ?? [];
  const receivedPasswords: string[] = [];
  const receivedDrafts: ProfileDraft[] = [];
  const deps: OnboardingPasswordFlowDeps = {
    getUser: async () => {
      calls.push('getUser');
      if (options.getUserThrows) throw new Error('network');
      return {
        data: { user: options.user === undefined ? { id: USER_ID } : options.user },
        error: options.getUserError ?? null,
      };
    },
    updateUser: async password => {
      calls.push('updateUser');
      receivedPasswords.push(password);
      if (options.updateThrows) throw new Error('network');
      return { error: options.updateError ?? null };
    },
    completeOnboarding: async draft => {
      calls.push('completeOnboarding');
      receivedDrafts.push(draft);
      if (options.completeThrows) throw new Error('network');
      return options.completeResult ?? { ok: true, username: draft.username };
    },
    verify: async () => {
      calls.push('verify');
      if (options.verifyThrows) throw new Error('network');
      return options.verifyResult ?? { ok: true };
    },
  };
  return { deps, calls, receivedPasswords, receivedDrafts };
}

test('كلمة المرور الأقصر من MIN_PASSWORD_LENGTH لا تحدّث كلمة المرور ولا تكمل الملف', async () => {
  assert.equal(isOnboardingPasswordLongEnough(PASSWORD), true);
  assert.equal(isOnboardingPasswordLongEnough(PASSWORD.slice(0, MIN_PASSWORD_LENGTH - 1)), false);
  assert.equal(isOnboardingPasswordLongEnough(''), false);

  const { deps, calls, receivedDrafts } = createDeps();
  const result = await completeOnboardingWithPassword(
    { draft: DRAFT, password: 'short', userId: USER_ID },
    deps,
  );
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.stage, 'password');
  assert.equal(result.ok === false && result.message, ONBOARDING_PASSWORD_MESSAGES.tooShort);
  assert.equal(result.ok === false && result.passwordUpdated, false);
  // الجلسة تُتحقق أولاً في كل محاولة، ثم يُرفض الطول قبل أي تحديث أو حفظ.
  assert.deepEqual(calls, ['getUser']);
  assert.deepEqual(receivedDrafts, []);
});

test('جلسة غير صالحة أو هوية مختلفة: لا updateUser ولا إكمال للملف', async () => {
  for (const options of [
    { user: null },
    { user: {} },
    { user: { id: 'another-user' } },
    { getUserError: { message: 'session missing' } },
    { getUserThrows: true },
  ]) {
    const { deps, calls, receivedDrafts } = createDeps(options);
    const result = await completeOnboardingWithPassword(
      { draft: DRAFT, password: PASSWORD, userId: USER_ID },
      deps,
    );
    assert.equal(result.ok, false, JSON.stringify(options));
    assert.equal(result.ok === false && result.stage, 'password', JSON.stringify(options));
    assert.equal(result.ok === false && result.message, ONBOARDING_PASSWORD_MESSAGES.sessionInvalid);
    assert.equal(result.ok === false && result.passwordUpdated, false);
    assert.deepEqual(calls, ['getUser'], JSON.stringify(options));
    assert.deepEqual(receivedDrafts, [], 'completeOnboarding must not run');
    assert.equal(calls.includes('verify'), false);
  }
});

test('فشل تحديث كلمة المرور يمنع إكمال الملف والتحقق', async () => {
  for (const options of [
    { updateError: { message: 'Password should be at least 8 characters', code: 'weak_password' } },
    { updateThrows: true },
  ]) {
    const { deps, calls, receivedDrafts } = createDeps(options);
    const result = await completeOnboardingWithPassword(
      { draft: DRAFT, password: PASSWORD, userId: USER_ID },
      deps,
    );
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.stage, 'password');
    assert.equal(result.ok === false && result.passwordUpdated, false);
    assert.deepEqual(calls, ['getUser', 'updateUser']);
    assert.deepEqual(receivedDrafts, []);
    assert.equal(calls.includes('verify'), false);
  }

  const weak = createDeps({ updateError: new Error('weak password') });
  const weakResult = await completeOnboardingWithPassword(
    { draft: DRAFT, password: PASSWORD, userId: USER_ID },
    weak.deps,
  );
  assert.equal(
    weakResult.ok === false && weakResult.message,
    `كلمة المرور ضعيفة. استخدم ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`,
  );
});

test('الترتيب: التحقق من الهوية ثم تعيين كلمة المرور ثم إكمال الملف ثم التحقق', async () => {
  const { deps, calls, receivedPasswords, receivedDrafts } = createDeps();
  const result = await completeOnboardingWithPassword(
    { draft: DRAFT, password: PASSWORD, userId: USER_ID },
    deps,
  );
  assert.deepEqual(result, { ok: true, passwordUpdated: true });
  assert.deepEqual(calls, ['getUser', 'updateUser', 'completeOnboarding', 'verify']);
  assert.deepEqual(receivedPasswords, [PASSWORD], 'the exact password goes to the current account');
  assert.deepEqual(receivedDrafts, [DRAFT], 'the profile draft is unchanged and has no password');
  assert.deepEqual(Object.keys(receivedDrafts[0]).sort(), [
    'birthDate',
    'fullName',
    'gender',
    'termsAccepted',
    'username',
  ]);
});

test('نجاح تعيين كلمة المرور ثم فشل حفظ الملف: لا signOut وإعادة المحاولة تكمل الملف فقط', async () => {
  const calls: Calls = [];
  const first = createDeps({
    calls,
    completeResult: {
      ok: false,
      field: 'save',
      code: 'failed',
      message: PROFILE_COMPLETION_MESSAGES.saveFailed,
    },
  });
  const result = await completeOnboardingWithPassword(
    { draft: DRAFT, password: PASSWORD, userId: USER_ID },
    first.deps,
  );
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.stage, 'profile');
  assert.equal(result.ok === false && result.passwordUpdated, true);
  assert.equal(result.ok === false && result.message, PROFILE_COMPLETION_MESSAGES.saveFailed);
  assert.deepEqual(calls, ['getUser', 'updateUser', 'completeOnboarding']);
  assert.equal(calls.includes('verify'), false);
  assert.equal(calls.includes('signOut'), false);

  const callsRetry: Calls = [];
  const retry = createDeps({ calls: callsRetry });
  const retryResult = await completeOnboardingWithPassword(
    { draft: DRAFT, password: '', userId: USER_ID, skipPassword: true },
    retry.deps,
  );
  assert.deepEqual(retryResult, { ok: true, passwordUpdated: false });
  assert.deepEqual(retry.receivedPasswords, [], 'the retry never updates the password again');
  assert.equal(callsRetry.includes('signOut'), false);
  // إعادة المحاولة تتحقق من الجلسة والهوية أولاً، ثم تكمل الملف وتتحقق منه.
  assert.deepEqual(callsRetry, ['getUser', 'completeOnboarding', 'verify']);
});

test('إعادة المحاولة بـ skipPassword: التحقق من الجلسة أولاً ثم الحفظ ثم التحقق', async () => {
  const { deps, calls, receivedPasswords, receivedDrafts } = createDeps();
  const result = await completeOnboardingWithPassword(
    { draft: DRAFT, password: '', userId: USER_ID, skipPassword: true },
    deps,
  );
  assert.deepEqual(result, { ok: true, passwordUpdated: false });
  assert.deepEqual(calls, ['getUser', 'completeOnboarding', 'verify']);
  assert.equal(calls.filter(call => call === 'getUser').length, 1, 'getUser is called once');
  assert.equal(calls.includes('updateUser'), false);
  assert.deepEqual(receivedPasswords, []);
  assert.deepEqual(receivedDrafts, [DRAFT]);
  assert.equal(calls.includes('signOut'), false);
});

test('إعادة المحاولة مع جلسة مفقودة: تتوقف بلا حفظ ولا تحقق', async () => {
  for (const options of [
    { user: null },
    { user: {} },
    { user: { id: '' } },
    { user: { id: null } },
  ]) {
    const { deps, calls, receivedDrafts } = createDeps(options);
    const result = await completeOnboardingWithPassword(
      { draft: DRAFT, password: '', userId: USER_ID, skipPassword: true },
      deps,
    );
    assert.equal(result.ok, false, JSON.stringify(options));
    assert.equal(result.ok === false && result.stage, 'password', JSON.stringify(options));
    assert.equal(result.ok === false && result.message, ONBOARDING_PASSWORD_MESSAGES.sessionInvalid);
    assert.equal(result.ok === false && result.passwordUpdated, false);
    assert.deepEqual(calls, ['getUser'], JSON.stringify(options));
    assert.deepEqual(receivedDrafts, [], JSON.stringify(options));
    assert.equal(calls.includes('verify'), false);
    assert.equal(calls.includes('signOut'), false);
  }
});

test('إعادة المحاولة مع اختلاف هوية الجلسة: تتوقف برسالة الجلسة غير الصالحة', async () => {
  const { deps, calls, receivedDrafts } = createDeps({ user: { id: 'another-user' } });
  const result = await completeOnboardingWithPassword(
    { draft: DRAFT, password: '', userId: USER_ID, skipPassword: true },
    deps,
  );
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.stage, 'password');
  assert.equal(result.ok === false && result.message, ONBOARDING_PASSWORD_MESSAGES.sessionInvalid);
  assert.deepEqual(calls, ['getUser']);
  assert.deepEqual(receivedDrafts, []);
  assert.equal(calls.includes('updateUser'), false);
  assert.equal(calls.includes('verify'), false);
  assert.equal(calls.includes('signOut'), false);
});

test('إعادة المحاولة مع خطأ من getUser أو استثناء: لا حفظ ولا تحقق ولا تسريب', async () => {
  for (const options of [
    { getUserError: { message: 'session missing' } },
    { getUserThrows: true },
  ]) {
    const { deps, calls, receivedDrafts } = createDeps(options);
    const result = await completeOnboardingWithPassword(
      { draft: DRAFT, password: '', userId: USER_ID, skipPassword: true },
      deps,
    );
    assert.equal(result.ok, false, JSON.stringify(options));
    assert.equal(result.ok === false && result.stage, 'password');
    assert.equal(result.ok === false && result.message, ONBOARDING_PASSWORD_MESSAGES.sessionInvalid);
    assert.equal(result.ok === false && result.passwordUpdated, false);
    assert.deepEqual(calls, ['getUser']);
    assert.deepEqual(receivedDrafts, []);
    assert.equal(calls.includes('updateUser'), false);
    assert.equal(calls.includes('verify'), false);
    assert.equal(calls.includes('signOut'), false);
  }
});

test('skipPassword يتخطى تحديث كلمة المرور فقط ولا يتجاوز التحقق من الجلسة', async () => {
  const src = readFileSync(
    join(fileURLToPath(new URL('.', import.meta.url)), 'onboardingPassword.ts'),
    'utf8',
  );
  const skipBlock = src.indexOf('if (!skipPassword)');
  const getUserIndex = src.indexOf('deps.getUser()');
  const updateIndex = src.indexOf('deps.updateUser(');
  assert.ok(skipBlock >= 0, 'skipPassword guards a block');
  assert.ok(getUserIndex >= 0 && updateIndex >= 0);
  assert.ok(getUserIndex < skipBlock, 'getUser runs outside the skipPassword block');
  assert.ok(updateIndex > skipBlock, 'updateUser stays inside the skipPassword block');
  assert.equal(
    /signOut\s*\(|signUp\s*\(|resetPasswordForEmail\s*\(/.test(src),
    false,
    'no signOut, signUp or password reset email is issued',
  );
});

test('فشل التحقق بعد الحفظ يُبلغ عنه ولا يمسح ما حُفظ', async () => {
  const { deps, calls } = createDeps({ verifyResult: { ok: false, message: 'تعذر تحميل الملف.' } });
  const result = await completeOnboardingWithPassword(
    { draft: DRAFT, password: PASSWORD, userId: USER_ID },
    deps,
  );
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.stage, 'verify');
  assert.equal(result.ok === false && result.message, 'تعذر تحميل الملف.');
  assert.equal(result.ok === false && result.passwordUpdated, true);
  assert.deepEqual(calls, ['getUser', 'updateUser', 'completeOnboarding', 'verify']);
});

test('كلمة المرور لا تُطبع في السجلات ولا تظهر في رسالة الخطأ', async () => {
  const logged: string[] = [];
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error,
  };
  console.log = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  console.warn = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  try {
    const failure = createDeps({ updateError: new Error('unexpected failure') });
    const failed = await completeOnboardingWithPassword(
      { draft: DRAFT, password: PASSWORD, userId: USER_ID },
      failure.deps,
    );
    const success = createDeps();
    const ok = await completeOnboardingWithPassword(
      { draft: DRAFT, password: PASSWORD, userId: USER_ID },
      success.deps,
    );

    assert.equal(ok.ok, true);
    assert.equal(failed.ok, false);
    for (const text of logged) {
      assert.equal(text.includes(PASSWORD), false, `password leaked in log: ${text}`);
    }
    if (failed.ok === false) {
      assert.equal(failed.message.includes(PASSWORD), false, 'password leaked in error message');
    }
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
  }
});
