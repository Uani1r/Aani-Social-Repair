// استقبال إشعار AdMob SSV — نقطة Deno وحدها (بلا JWT مستخدم).
//
// سبب جذري كان يعلّق الطلب حتى مهلة Supabase (نحو 150 ثانية، ثم 546
// `WallClockTime`/`WORKER_RESOURCE_LIMIT`): هذا الملف لم يكن يسجّل `Deno.serve`
// إطلاقاً، فلم يوجد مستمع HTTP في العامل، وبقيت كل المهل التي أُضيفت سابقاً
// بلا تنفيذ لأنها لم تُستدعَ أصلاً. المنطق كله في `_shared/adRewards.ts` (مثل بقية الدوال في المستودع) ليُختبر بلا شبكة، وهذا الملف يسجّل المستمع فقط.
//
// المهل: كل مرحلة انتظار محدودة بمهلة صريحة وتُلغى حيث يدعم الإلغاء (fetch)،
// وفوقها سقف صارم للطلب كله (`AD_REWARD_REQUEST_DEADLINE_MS`) → استجابة 500
// سريعة عند أي تعليق. والتسجيل آمن: اسم المرحلة والنتيجة والمدة فقط، بلا
// تواقيع أو `custom_data` أو `user_id` أو مفاتيح أو أسرار أو URL كامل.

import { createAdRewardSsvHandler } from "../_shared/adRewards.ts";

Deno.serve(createAdRewardSsvHandler({
  fetchImpl: fetch,
  env: (name: string) => Deno.env.get(name),
  log: (line: string) => console.log(line),
}));
