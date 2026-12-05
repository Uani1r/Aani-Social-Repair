// دالة Edge لواجهة الجرد المالي: التحقق الخادمي (جلسة + دور + صلاحية) ثم قراءة
// الحاوية الخاصة بمفتاح الخدمة الذي يبقى في بيئة الدالة.
// محتوى التقرير ليس في المستودع ولا في حزمة العميل: يُحفظ في مصدر خاص وحده.
// المنطق في _shared/financialInventory.ts ليُختبر بلا شبكة ولا أسرار.

import { createFinancialInventoryHandler } from "../_shared/financialInventory.ts";

Deno.serve(createFinancialInventoryHandler({
  fetchImpl: fetch,
  env: (name: string) => Deno.env.get(name),
}));
