/**
 * هندسة إطار القص في شاشة إنشاء المنشور: الحساب نقي هنا بلا DOM، فتستدعيه
 * الشاشة كما هو ويُختبر في CI بنفس القيم التي تعمل بها.
 *
 * قاعدتان تحكمان التطابق بين المعاينة والملف المنشور:
 *   1. المعاينة «تغطية» (cover): الصورة تملأ الإطار دائماً، والإزاحة محدودة
 *      بما يزيد عن الإطار فلا يظهر فراغ عند الحافة.
 *   2. الملف المنشور يُقص من نفس المنطقة التي تُرى في الإطار تماماً، فما يراه
 *      المستخدم هو ما يُنشر — لا انحراف بينهما بسبب حساب منفصل.
 *
 * بلا قالب قص تُعرض الصورة بكامل أبعادها ولا تُقص ولا تُزاح، والقيم هنا لا
 * تُستعمل إلا بعد اختيار قالب صريح (4:5 / 3:4 / 9:16).
 */

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const isPositive = value => Number.isFinite(value) && value > 0;

// أصغر تكبير يجعل الصورة تملأ إطار المعاينة (cover): العرض أو الارتفاع يغطي
export function coverScale(imageWidth, imageHeight, frameWidth, frameHeight) {
  if (!isPositive(imageWidth) || !isPositive(imageHeight) || !isPositive(frameWidth) || !isPositive(frameHeight)) {
    return 0;
  }
  return Math.max(frameWidth / imageWidth, frameHeight / imageHeight);
}

/**
 * أقصى إزاحة أفقية ورأسية مسموحة للصورة داخل الإطار عند تكبير معيّن.
 * الصورة المغطية للإطار لا تتحرك في الاتجاه الذي يساوي فيه بُعدها بُعد الإطار
 * (فالهامش صفر)، وتتحرك في الاتجاه الآخر بمقدار النصف الزائد.
 */
export function cropViewBounds(imageWidth, imageHeight, frameWidth, frameHeight, zoom) {
  const base = coverScale(imageWidth, imageHeight, frameWidth, frameHeight);
  if (base === 0) return { maxX: 0, maxY: 0 };
  const scale = base * (isPositive(zoom) ? zoom : 1);
  return {
    maxX: Math.max(0, (imageWidth * scale - frameWidth) / 2),
    maxY: Math.max(0, (imageHeight * scale - frameHeight) / 2),
  };
}

/**
 * المنطقة المقصوصة من الملف الأصلي كما تُرى داخل إطار المعاينة:
 * { x, y, width, height } ببكسلات الصورة الأصلية، وهي ما يُرسم في ملف القص.
 * تُقصَّر على حدود الصورة، فالسحب إلى أقصى حد لا يخرج عنها.
 */
export function cropSourceRect(imageWidth, imageHeight, frameWidth, frameHeight, view) {
  const base = coverScale(imageWidth, imageHeight, frameWidth, frameHeight);
  if (base === 0) return { x: 0, y: 0, width: imageWidth, height: imageHeight };
  const renderedScale = base * (isPositive(view?.scale) ? view.scale : 1);
  const width = Math.min(imageWidth, frameWidth / renderedScale);
  const height = Math.min(imageHeight, frameHeight / renderedScale);
  const offsetX = Number.isFinite(view?.x) ? view.x : 0;
  const offsetY = Number.isFinite(view?.y) ? view.y : 0;
  return {
    x: clamp((imageWidth - width) / 2 - offsetX / renderedScale, 0, imageWidth - width),
    y: clamp((imageHeight - height) / 2 - offsetY / renderedScale, 0, imageHeight - height),
    width,
    height,
  };
}
