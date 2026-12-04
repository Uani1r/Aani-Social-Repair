/**
 * حالة شريك المحادثة: قرار واحد بين صندوق الكتابة وبين لافتة «هذا الحساب معطّل».
 *
 * يُستخدم في MessagesPage بعد سؤال الخادم
 * (`aani_conversation_partner_suspended`: Boolean مقيد بمحادثة قائمة)،
 * فلا يُخفى شيء من العميل وحده: الإرسال محجوب خادمياً أصلاً (42501).
 *
 * القواعد:
 *   1. الحالة الثابتة من الخادم: true ⇒ معطّل، false ⇒ نشط، أي شيء آخر
 *      (غياب الدالة/Fشل شبكة) ⇒ unknown.
 *   2. unknown لا يُخفي الواجهة: صندوق الكتابة يبقى، والخادم يرفض الإرسال
 *      برسالة واضحة بدل شاشة مقفلة بلا سبب.
 *   3. لا قرار من الدور ولا من الحالة المحلية: الخادم وحده.
 */

export const SUSPENDED_PARTNER_NOTICE = 'هذا الحساب معطّل';

export type PartnerSuspensionState = 'unknown' | 'active' | 'suspended';

export type ComposerAvailability = 'enabled' | 'partner_suspended';

/** الحالة من ردّ الخادم: Boolean وحده يعطي حكماً، وغير ذلك unknown. */
export function normalizePartnerSuspension(value: unknown): PartnerSuspensionState {
  if (value === true) return 'suspended';
  if (value === false) return 'active';
  return 'unknown';
}

/** الحالة ⇒ صندوق الكتابة: المخفي هو المعطّل المؤكد وحده. */
export function resolveComposerAvailability(state: PartnerSuspensionState): ComposerAvailability {
  return state === 'suspended' ? 'partner_suspended' : 'enabled';
}

/** نص اللافتة كما يُعرض في المحادثة (بلا اسم حساب ولا سبب تعطيل). */
export function partnerSuspensionNotice(state: PartnerSuspensionState): string | null {
  return state === 'suspended' ? SUSPENDED_PARTNER_NOTICE : null;
}

/** هل تُخفى أزرار الإرسال والحقول؟ false عند unknown (fail-open في الواجهة). */
export function hidesComposer(state: PartnerSuspensionState): boolean {
  return resolveComposerAvailability(state) === 'partner_suspended';
}
