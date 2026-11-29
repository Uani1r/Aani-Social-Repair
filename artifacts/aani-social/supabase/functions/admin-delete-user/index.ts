// حذف مستخدم آخر من لوحة الإدارة: هوية المسؤول وصلاحيته تُتحققان خادمياً،
// والإخفاء/التعطيل عبر RPC، وحذف سجل الدخول عبر Admin API بمفتاح الخدمة الذي
// يبقى في بيئة الدالة. لا نجاح قبل تأكيد اختفاء صف Auth.
// المنطق في _shared/adminUserDeletion.ts ليُختبر بلا شبكة.

import { createAdminDeleteUserHandler } from "../_shared/adminUserDeletion.ts";

Deno.serve(createAdminDeleteUserHandler({
  fetchImpl: fetch,
  env: (name: string) => Deno.env.get(name),
}));
