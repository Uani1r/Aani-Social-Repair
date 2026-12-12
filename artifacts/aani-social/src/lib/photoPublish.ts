/**
 * عنصر النشر لصورة منشور بين شاشة المعاينة وShell.
 *
 * شاشة المعاينة تُعيد عناصر `{ file, dataUrl }` (انظر ImagePreviewModal.d.ts)،
 * ويقرأ Shell من العنصر `image.file` ليبني معاينات الملفات وروابط الرفع.
 * تمرير `File` عارياً بدل العنصر يجعل `image.file` قيمته undefined، فيُنادى
 * `URL.createObjectURL(undefined)` أثناء الرسم ويسقط التطبيق في Error Boundary
 * عند النشر. لذلك يُبنى العنصر هنا بدالة واحدة مختبَرة، لا بتركيب يدوي في
 * كل فرع من فروع شاشة المعاينة.
 */

/** عنصر المعاينة نفسه الذي يعرّفه ImagePreviewModal.d.ts */
export type PhotoPublishItem = {
  file: File;
  dataUrl: string;
};

/**
 * صورة بلا قص: تُنشر كما اختارها المستخدم — نفس الملف بلا قص وبلا إعادة
 * ترميز على Canvas، ونفس معاينتها. العنصر يعود كاملاً، فلا يُمرَّر File عارٍ
 * يُفقد الملف عند قراءة `image.file`.
 */
export function unchangedPhotoItem(item: PhotoPublishItem): PhotoPublishItem {
  return { file: item.file, dataUrl: item.dataUrl };
}
