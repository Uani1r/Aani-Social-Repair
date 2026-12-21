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

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function installFakeSupabase(options: FakeSupabaseOptions = {}) {
  const calls: FakeCalls = {
    inserts: [],
    selects: [],
    filters: [],
    orders: [],
    limits: [],
    maybeSingles: 0,
  };
  const insertedRows = new Map<string, Record<string, unknown>>();
  const originalFrom = supabase.from;

  (supabase as unknown as { from: typeof supabase.from }).from = ((table: string) => {
    if (table !== 'comments') {
      throw new Error(`unexpected table ${table}`);
    }

    return {
      insert: async (payload: unknown) => {
        calls.inserts.push(payload);
        if (!options.insertError && payload && typeof payload === 'object') {
          const record = payload as Record<string, unknown>;
          const id = typeof record.id === 'string' ? record.id : '';
          if (id) {
            insertedRows.set(id, {
              id,
              post_id: record.post_id ?? null,
              user_id: record.user_id ?? null,
              parent_id: record.parent_id ?? null,
              content: record.content ?? '',
              image_url: record.image_url ?? null,
              created_at: '2026-01-01T00:00:00.000Z',
            });
          }
        }
        return { data: null, error: options.insertError ?? null };
      },
      select: (columns: string) => {
        calls.selects.push(columns);
        const chainFilters: FilterCall[] = [];
        const chain = {
          eq: (column: string, value: unknown) => {
            const call: FilterCall = ['eq', column, value];
            calls.filters.push(call);
            chainFilters.push(call);
            return chain;
          },
          is: (column: string, value: unknown) => {
            const call: FilterCall = ['is', column, value];
            calls.filters.push(call);
            chainFilters.push(call);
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
            if (options.verifyError) {
              return { data: null, error: options.verifyError };
            }
            if ('savedRow' in options) {
              return { data: options.savedRow ?? null, error: null };
            }
            const idFilter = chainFilters.find(
              ([op, column]) => op === 'eq' && column === 'id',
            );
            const id = idFilter ? String(idFilter[2]) : '';
            return { data: insertedRows.get(id) ?? null, error: null };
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

test('insertCommentAndVerify يولّد UUID ويحفظ ويتحقق من الصف نفسه', async () => {
  const fake = installFakeSupabase();

  try {
    const row = await insertCommentAndVerify({
      post_id: 'post-1',
      user_id: 'user-1',
      content: 'تعليق جديد',
      parent_id: null,
      image_url: null,
    });

    assert.equal(fake.calls.inserts.length, 1);
    const inserted = fake.calls.inserts[0] as Record<string, unknown>;
    const commentId = String(inserted.id ?? '');
    assert.match(commentId, UUID_PATTERN);
    assert.deepEqual(inserted, {
      post_id: 'post-1',
      user_id: 'user-1',
      content: 'تعليق جديد',
      parent_id: null,
      image_url: null,
      id: commentId,
    });

    assert.equal(row.id, commentId);
    assert.equal(row.post_id, 'post-1');
    assert.equal(row.user_id, 'user-1');
    assert.equal(row.content, 'تعليق جديد');

    assert.equal(fake.calls.selects.length, 1);
    assert.equal(fake.calls.maybeSingles, 1);
    assert.deepEqual(fake.calls.filters, [
      ['eq', 'id', commentId],
      ['eq', 'post_id', 'post-1'],
      ['eq', 'user_id', 'user-1'],
    ]);
    assert.equal(fake.calls.orders.length, 0);
    assert.equal(fake.calls.limits.length, 0);
  } finally {
    fake.restore();
  }
});

test('insertCommentAndVerify يتحقق من الرد والصورة بمعرّف الصف نفسه', async () => {
  const fake = installFakeSupabase();

  try {
    const row = await insertCommentAndVerify({
      post_id: 'post-1',
      user_id: 'user-1',
      content: '',
      parent_id: 'comment-1',
      image_url: 'https://example.test/photo.jpg',
    });

    const inserted = fake.calls.inserts[0] as Record<string, unknown>;
    const commentId = String(inserted.id ?? '');
    assert.match(commentId, UUID_PATTERN);
    assert.equal(inserted.parent_id, 'comment-1');
    assert.equal(inserted.image_url, 'https://example.test/photo.jpg');
    assert.equal(row.id, commentId);
    assert.equal(row.parent_id, 'comment-1');
    assert.equal(row.image_url, 'https://example.test/photo.jpg');
    assert.deepEqual(fake.calls.filters, [
      ['eq', 'id', commentId],
      ['eq', 'post_id', 'post-1'],
      ['eq', 'user_id', 'user-1'],
    ]);
    assert.equal(
      fake.calls.filters.some(
        ([, column]) => column === 'content' || column === 'parent_id' || column === 'image_url',
      ),
      false,
    );
  } finally {
    fake.restore();
  }
});

test('insertCommentAndVerify يميز التعليقات المتطابقة المتزامنة بمعرّف كل صف', async () => {
  const fake = installFakeSupabase();

  try {
    const payload = {
      post_id: 'post-1',
      user_id: 'user-1',
      content: 'نفس النص تماماً',
      parent_id: null,
      image_url: null,
    };
    const [first, second] = await Promise.all([
      insertCommentAndVerify(payload),
      insertCommentAndVerify(payload),
    ]);

    assert.equal(fake.calls.inserts.length, 2);
    const insertedIds = fake.calls.inserts.map((entry) =>
      String((entry as Record<string, unknown>).id ?? ''),
    );
    assert.equal(new Set(insertedIds).size, 2, 'كل إرسال له UUID مستقل');
    for (const id of insertedIds) {
      assert.match(id, UUID_PATTERN);
    }

    // كل نتيجة هي صف الإرسال نفسه لا أحدث تعليق ولا صف الإرسال الآخر.
    assert.equal(first.id, insertedIds[0]);
    assert.equal(second.id, insertedIds[1]);
    assert.notEqual(first.id, second.id);
    assert.equal(first.content, 'نفس النص تماماً');
    assert.equal(second.content, 'نفس النص تماماً');

    const idFilters = fake.calls.filters
      .filter(([op, column]) => op === 'eq' && column === 'id')
      .map(([, , value]) => String(value));
    assert.deepEqual(idFilters, insertedIds);
    assert.equal(
      fake.calls.filters.filter(([, column]) => column === 'content').length,
      0,
      'التحقق لا يبحث بالنص',
    );
    assert.equal(fake.calls.filters.filter(([, column]) => column === 'post_id').length, 2);
    assert.equal(fake.calls.filters.filter(([, column]) => column === 'user_id').length, 2);
    assert.equal(fake.calls.orders.length, 0);
    assert.equal(fake.calls.limits.length, 0);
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
    const inserted = fake.calls.inserts[0] as Record<string, unknown>;
    assert.match(String(inserted.id ?? ''), UUID_PATTERN);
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
    assert.equal(fake.calls.filters[0]?.[0], 'eq');
    assert.equal(fake.calls.filters[0]?.[1], 'id');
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
