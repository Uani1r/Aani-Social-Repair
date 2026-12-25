import { useId } from 'react';

/**
 * هدية «الأسد الذهبي» — نقل حرفي لرسم SVG المعتمد (رأس أسد هندسي ذهبي
 * بروفيل جانبي) مع الحفاظ على كل الألوان والتدرجات ومسارات path والإحداثيات
 * وعناصر animate ومددها وقيمها.
 *
 * التعديل التقني الوحيد: بادئة فريدة لكل نسخة (useId) لمعرفات SVG
 * (lion-svg, goldGradient, lion-group, crest-tuft, mane-wing) حتى لا تتعارض
 * عند عرض المكوّن أكثر من مرة (قائمة الهدايا + السجل). الرسم والحركة أصليان،
 * والخلفية شفافة بلا إطار أو صندوق.
 */
export type GoldenLionGiftAnimationProps = {
  className?: string;
};

export default function GoldenLionGiftAnimation({ className }: GoldenLionGiftAnimationProps) {
  const rawId = useId();
  const prefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ids = {
    svg: `lion-svg-${prefix}`,
    gradient: `goldGradient-${prefix}`,
    group: `lion-group-${prefix}`,
    crestTuft: `crest-tuft-${prefix}`,
    maneWing: `mane-wing-${prefix}`,
  };

  return (
    <svg
      id={ids.svg}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 500 500"
      width="100%"
      height="100%"
      style={{ maxWidth: '440px', maxHeight: '440px', display: 'block' }}
      className={className ? `block h-full w-full ${className}` : 'block h-full w-full'}
      role="img"
      aria-label="رسم متجه متحرك لرأس أسد هندسي ذهبي بروفيل جانبي"
      data-golden-lion-gift-animation="true"
    >
      <defs>
        {/* تدرج معدني ذهبي دافئ مع لمعان قطري بطيء ومتواصل */}
        <linearGradient id={ids.gradient} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#e8d084">
            <animate
              attributeName="stop-color"
              values="#e8d084;#f5e3a3;#c9ad5c;#e8d084"
              dur="6.5s"
              repeatCount="indefinite"
            />
          </stop>
          <stop offset="50%" stopColor="#c9ad5c">
            <animate
              attributeName="stop-color"
              values="#c9ad5c;#ebd58e;#8f722d;#c9ad5c"
              dur="6.5s"
              repeatCount="indefinite"
            />
          </stop>
          <stop offset="100%" stopColor="#8f722d">
            <animate
              attributeName="stop-color"
              values="#8f722d;#c9ad5c;#e8d084;#8f722d"
              dur="6.5s"
              repeatCount="indefinite"
            />
          </stop>
        </linearGradient>
      </defs>
      {/* مجموعة رأس الأسد الهندسي الجانبي (يتجه لليسار) متمركز بدقة داخل 500x500 */}
      <g id={ids.group} fill={`url(#${ids.gradient})`}>
        {/* 1. خصلة الجبهة العلوية الصغيرة الحادة (منحنية قليلاً لليمين) */}
        <path
          id={ids.crestTuft}
          d="M 164 166 C 174 146 184 126 196 108 C 206 94 226 84 252 80 C 232 94 214 114 202 138 C 192 152 178 160 164 166 Z"
        />
        {/* 2. خصلة اللبدة العلوية الطويلة المنسدلة أفقياً لليمين بطرف مدبب */}
        <path d="M 206 146 C 210 118 232 96 266 94 C 296 92 322 104 344 124 C 362 140 384 152 414 156 C 384 162 356 154 334 140 C 306 122 276 116 248 124 C 232 128 218 136 206 146 Z" />
        {/* 3. جناح اللبدة الخلفي/الأيمن بثلاثة أطراف حادة واضحة (داخلي أسفل اليسار، أوسط يمين، خارجي طويل للأسفل) */}
        <path
          id={ids.maneWing}
          d="M 234 146 C 266 136 306 140 342 154 C 378 168 408 192 428 218 C 414 214 398 208 386 208 C 410 240 422 288 418 342 C 406 302 384 258 346 226 C 344 252 340 278 328 298 C 328 262 316 222 288 196 C 278 186 262 178 248 170 C 242 162 238 154 234 146 Z"
        />
        {/* 4. شق العين اللوزي الحاد المائل أسفل خط الحاجب */}
        <path d="M 184 176 L 210 182 L 204 190 L 178 188 Z" />
        {/* 5. الأنف البارز المتصل مباشرة بخط الشفة العلوية المائل لليمين عبر الفم */}
        <path d="M 108 196 C 118 192 128 190 136 192 L 134 212 C 134 226 146 234 166 236 L 184 240 C 174 246 158 246 142 242 L 122 238 L 116 244 L 114 220 C 114 210 112 202 108 196 Z" />
        {/* 6 & 7. الفك السفلي القوي المفصول بفتحة فم واضحة، متصل بالخد واللحية المتدلية لطرف مدبب أسفل اليسار */}
        <path d="M 114 268 L 128 282 L 146 280 L 166 268 L 198 256 L 216 256 C 232 242 242 224 238 206 C 236 198 230 192 222 188 C 246 178 274 184 292 202 C 304 214 310 228 314 242 C 304 234 292 226 282 222 C 296 242 296 270 284 292 C 270 318 240 330 218 346 C 194 364 178 386 176 418 C 154 398 148 368 158 340 C 166 318 184 304 196 288 C 190 280 180 278 168 282 L 148 292 L 144 302 L 122 296 L 112 282 Z" />
        {/* 8. موجة الرقبة/الصدر السفلية الكثيفة الموازية للحية وتنتهي بأخفض نقطة منحنية لليسار */}
        <path d="M 314 282 C 324 314 312 346 288 368 C 266 388 236 398 218 424 C 206 442 200 458 190 468 C 180 464 186 446 184 428 C 182 406 192 384 212 368 C 234 350 264 344 286 324 C 302 310 310 296 314 282 Z" />
      </g>
    </svg>
  );
}
