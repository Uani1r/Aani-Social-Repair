// صيانة نظام الدعم: تنظيف المحادثات المنتهية وحذف مرفقات Storage الفعلية
// عبر outbox بحجز ذرّي (claim token + lease) وإعادة محاولة آمنة.
//
// يُستدعى من:
//   - دورة الصيانة الدورية في الخادم (index.ts، كل 6 ساعات)
//   - نقطة /api/media/purge-expired الحالية
//   - نقطة /api/support/purge-expired (بنفس السر الداخلي الحالي)

import { logger } from "./logger";
import type { SupabaseAdminConfig } from "./supabaseAdmin";
import { deleteSupportObject, supportRpc, updateRowsReturning } from "./supportDb";

export type SupportOutboxClaimedRow = {
  id?: string;
  storagePath?: string;
  storage_path?: string;
  attempts?: number;
  claimToken?: string;
  claim_token?: string;
};

export type SupportOutboxStats = {
  claimed: number;
  processed: number;
  failed: number;
  errors: number;
  failedPaths: string[];
};

export type SupportCleanupCycleResult = {
  success: boolean;
  cleanup: Record<string, unknown>;
  outbox: SupportOutboxStats;
};

export type SupportCleanupOptions = {
  cleanupLimit?: number;
  batch?: number;
  leaseMinutes?: number;
};

const DEFAULT_OUTBOX_BATCH = 25;
const DEFAULT_LEASE_MINUTES = 30;

/**
 * يعالج دفعة واحدة من طابور حذف مرفقات الدعم:
 * - الحجز عبر RPC aani_support_claim_deletion_outbox (FOR UPDATE SKIP LOCKED)
 *   يمنع عاملين من معالجة الصف نفسه.
 * - 404 من Storage نجاح idempotent.
 * - لا تسجيل processed_at إلا بعد تأكيد نجاح التحديث.
 * - الفشل: attempts+1 وسبب آمن وتحرير الحجز لإعادة المحاولة.
 */
export async function processSupportDeletionOutbox(
  config: SupabaseAdminConfig,
  options: { batch?: number; leaseMinutes?: number } = {},
): Promise<SupportOutboxStats> {
  const batch = Math.max(1, Math.min(Math.trunc(options.batch ?? DEFAULT_OUTBOX_BATCH), 200));
  const leaseMinutes = Math.max(1, Math.min(Math.trunc(options.leaseMinutes ?? DEFAULT_LEASE_MINUTES), 1440));

  const claimed = await supportRpc<SupportOutboxClaimedRow[]>(
    config,
    "aani_support_claim_deletion_outbox",
    { p_batch: batch, p_lease_minutes: leaseMinutes },
  );
  const rows = Array.isArray(claimed) ? claimed : [];
  const stats: SupportOutboxStats = {
    claimed: rows.length,
    processed: 0,
    failed: 0,
    errors: 0,
    failedPaths: [],
  };
  const seen = new Set<string>();

  for (const row of rows) {
    const id = typeof row.id === "string" ? row.id : "";
    const path = typeof row.storagePath === "string"
      ? row.storagePath
      : typeof row.storage_path === "string" ? row.storage_path : "";
    const claimToken = typeof row.claimToken === "string"
      ? row.claimToken
      : typeof row.claim_token === "string" ? row.claim_token : "";
    const attempts = typeof row.attempts === "number" && Number.isFinite(row.attempts) ? row.attempts : 0;
    const invalidReason = !id
      ? "missing-id"
      : !path
        ? "missing-storage-path"
        : !claimToken
          ? "missing-claim-token"
          : seen.has(id)
            ? "duplicate-id"
            : "";
    if (invalidReason) {
      // لا يُتجاوز صف بصمت: يُحسب فاشلاً وخطأً ويُسجَّل تشخيص آمن بلا رمز الحجز.
      stats.failed += 1;
      stats.errors += 1;
      if (path) stats.failedPaths.push(path);
      logger.warn({ outboxId: id || null, reason: invalidReason }, "Support outbox row rejected as invalid");
      continue;
    }
    seen.add(id);
    const rowFilter = { id: `eq.${id}`, claim_token: `eq.${claimToken}` };
    const ensureSingleRow = (updated: Record<string, unknown>[], action: string): void => {
      const matched = updated.length === 1 && updated[0]?.id === id;
      if (!matched) {
        throw new Error(`Support outbox ${action} matched no row for ${id}`);
      }
    };

    const deleted = await deleteSupportObject(config, path);
    if (deleted.ok) {
      try {
        const updated = await updateRowsReturning(config, "support_attachment_deletion_outbox", rowFilter, {
          processed_at: new Date().toISOString(),
          last_error: null,
          claim_token: null,
          claimed_at: null,
        });
        ensureSingleRow(updated, "processed_at update");
        stats.processed += 1;
      } catch (error) {
        // الملف حُذف لكن تأكيد Outbox فشل (أو فقد العامل حجزه): لا يُعلن نجاح؛
        // المحاولة القادمة بعد انتهاء الإيجار تتعامل مع 404 كنجاح ثم تؤكد المعالجة.
        stats.failed += 1;
        stats.errors += 1;
        stats.failedPaths.push(path);
        logger.warn({ err: error, outboxId: id }, "Support outbox processed_at update failed");
      }
      continue;
    }

    stats.failed += 1;
    stats.failedPaths.push(path);
    try {
      const released = await updateRowsReturning(config, "support_attachment_deletion_outbox", rowFilter, {
        attempts: attempts + 1,
        last_error: (deleted.error || `storage-delete-http-${deleted.status}`).slice(0, 200),
        claim_token: null,
        claimed_at: null,
      });
      ensureSingleRow(released, "release update");
    } catch (error) {
      stats.errors += 1;
      logger.warn({ err: error, outboxId: id }, "Support outbox release update failed");
    }
  }

  return stats;
}

/** دورة كاملة: تنظيف الصفوف المنتهية ثم معالجة Outbox حذف الملفات. */
export async function runSupportCleanupCycle(
  config: SupabaseAdminConfig,
  options: SupportCleanupOptions = {},
): Promise<SupportCleanupCycleResult> {
  const cleanup = await supportRpc<Record<string, unknown>>(config, "aani_support_cleanup_expired", {
    p_limit: options.cleanupLimit ?? 200,
  });
  const outbox = await processSupportDeletionOutbox(config, options);
  return {
    success: outbox.failed === 0
      && outbox.errors === 0
      && outbox.claimed === outbox.processed + outbox.failed,
    cleanup: cleanup && typeof cleanup === "object" ? cleanup : {},
    outbox,
  };
}
