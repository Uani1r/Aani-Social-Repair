import assert from 'node:assert/strict';
import test from 'node:test';

import { supabase } from '../supabase';
import { insertCommentAndVerify } from './commentInsert';

type FilterCall = [operation: string, column: string, value: unknown];

interface FakeSupabaseOptions {
  insertError?: unknown;
  verifyError?: unknown;
  savedRow?: Record<string, unknown> | null;
}

interface FakeCalls {
  inserts: unknown[];
  selects: string[];
  filters: FilterCall[];
  orders: Array<[string, unknown]>;
  limits: number[];
  maybeSingles: number;
}

function installFakeSupabase(options: FakeSupabaseOptions = {}) {
  const calls: FakeCalls = {
    inserts: [],
    selects: [],
    filters: [],
    orders: [],
    limits: [],
    maybeSingles: 0,
  };
  const originalFrom = supabase.from;

  (supabase as unknown as { from: typeof supabase.from }).from = ((table: string) => {
    if (table !== 'comments') {
      throw new Error(`unexpected table ${table}`);
    }

    return {
      insert: async (payload: unknown) => {
        calls.inserts.push(payload);
        return { data: null, error: options.insertError ?? null };
      },
      select: (columns: string) => {
        calls.selects.push(columns);
        const chain = {
          eq: (column: string, value: unknown) => {
            calls.filters.push(['eq', column, value]);
            return chain;
          },
          is: (column: string, value: unknown) => {
            calls.filters.push(['is', column, value]);
            return chain;
          },
          order: (column: string, ascending: unknown) => {
            calls.orders.push([column, ascending]);
            return chain;
          },
          limit: (count: number) => {
            calls.limits.push(count);
            return chain;
          },
          maybeSingle: async () => {
            calls.maybeSingles += 1;
            return {
              data: options.savedRow ?? null,
              error: options.verifyError ?? null,
            };
          },
        };
        return chain;
      },
    };
  }) as typeof supabase.from;

  return {
    calls,
    restore: () => {
      (supabase as unknown as { from: typeof supabase.from }).from = originalFrom;
    },
  };
}

test('insertCommentAndVerify يفصل INSERT عن التحقق ويعيد الصف المحفوظ', async () => {
  const savedRow = {
    id: 'comment-1',
    post_id: 'post-1',
    user_id: 'user-1',
    parent_id: null,
    content: 'تعليق جديد',
    image_url: null,
    created_at: '2026-01-01T00:00:00.000Z',
  };
  const fake = installFakeSupabase({ savedRow });

  try {
    const row = await insertCommentAndVerify({
      post_id: 'post-1',
      user_id: 'user-1',
      content: 'تعليق جديد',
      parent_id: null,
      image_url: null,
    });

    assert.deepEqual(row, savedRow);
    assert.equal(fake.calls.inserts.length, 1);
    assert.deepEqual(fake.calls.inserts[0], {
      post_id: 'post-1',
      user_id: 'user-1',
      content: 'تعليق جديد',
      parent_id: null,
      image_url: null,
    });
    assert.equal(fake.calls.selects.length, 1);
    assert.equal(fake.calls.maybeSingles, 1);
    assert.deepEqual(fake.calls.filters, [
      ['eq', 'post_id', 'post-1'],
      ['eq', 'user_id', 'user-1'],
      ['eq', 'content', 'تعليق جديد'],
      ['is', 'parent_id', null],
      ['is', 'image_url', null],
    ]);
    assert.deepEqual(fake.calls.orders, [['created_at', { ascending: false }]]);
    assert.deepEqual(fake.calls.limits, [1]);
  } finally {
    fake.restore();
  }
});

test('insertCommentAndVerify يتحقق من الرد والصورة بشروط مطابقة', async () => {
  const savedRow = {
    id: 'reply-1',
    post_id: 'post-1',
    user_id: 'user-1',
    parent_id: 'comment-1',
    content: '',
    image_url: 'https://example.test/photo.jpg',
    created_at: '2026-01-01T00:00:00.000Z',
  };
  const fake = installFakeSupabase({ savedRow });

  try {
    const row = await insertCommentAndVerify({
      post_id: 'post-1',
      user_id: 'user-1',
      content: '',
      parent_id: 'comment-1',
      image_url: 'https://example.test/photo.jpg',
    });

    assert.equal(row.id, 'reply-1');
    assert.deepEqual(fake.calls.filters, [
      ['eq', 'post_id', 'post-1'],
      ['eq', 'user_id', 'user-1'],
      ['eq', 'content', ''],
      ['eq', 'parent_id', 'comment-1'],
      ['eq', 'image_url', 'https://example.test/photo.jpg'],
    ]);
  } finally {
    fake.restore();
  }
});

test('insertCommentAndVerify لا يعتبر النجاح محققاً إذا رفض INSERT', async () => {
  const fake = installFakeSupabase({
    insertError: new Error('insert denied'),
    savedRow: null,
  });

  try {
    await assert.rejects(
      insertCommentAndVerify({
        post_id: 'post-1',
        user_id: 'user-1',
        content: 'تعليق',
      }),
      /insert denied/,
    );
    assert.equal(fake.calls.inserts.length, 1);
    assert.equal(fake.calls.selects.length, 0);
    assert.equal(fake.calls.maybeSingles, 0);
  } finally {
    fake.restore();
  }
});

test('insertCommentAndVerify لا يعلن النجاح إذا لم يجد صف التعليق بعد الحفظ', async () => {
  const fake = installFakeSupabase({ savedRow: null });

  try {
    await assert.rejects(
      insertCommentAndVerify({
        post_id: 'post-1',
        user_id: 'user-1',
        content: 'تعليق',
      }),
      /لم يُعَد صف التعليق بعد الحفظ/,
    );
    assert.equal(fake.calls.inserts.length, 1);
    assert.equal(fake.calls.selects.length, 1);
    assert.equal(fake.calls.maybeSingles, 1);
  } finally {
    fake.restore();
  }
});

test('insertCommentAndVerify يمرر خطأ التحقق ولا يعلن النجاح', async () => {
  const fake = installFakeSupabase({
    verifyError: new Error('verify failed'),
    savedRow: {
      id: 'comment-1',
      post_id: 'post-1',
      user_id: 'user-1',
      content: 'تعليق',
      created_at: '2026-01-01T00:00:00.000Z',
    },
  });

  try {
    await assert.rejects(
      insertCommentAndVerify({
        post_id: 'post-1',
        user_id: 'user-1',
        content: 'تعليق',
      }),
      /verify failed/,
    );
  } finally {
    fake.restore();
  }
});
