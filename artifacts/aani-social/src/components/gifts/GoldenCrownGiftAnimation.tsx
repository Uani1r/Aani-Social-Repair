import { useId } from 'react';

/**
 * هدية «التاج الذهبي» (المخزَّنة باسم «تاج ذهبي») — نقل حرفي لرسم SVG المعتمد
 * بكل ألوانه وتدرجاته وهندسته وحركة اللمعان المستمرة.
 *
 * التعديل التقني الوحيد: بادئة فريدة لكل نسخة (useId) لمعرفات SVG
 * (crownSvg, crownGold, sphereGold, shimmerGrad, crownExactGeometry, shimmerOverlay)
 * حتى لا تتعارض عند تكرار ظهور التاج في الكتالوج والسجل. الرسم والحركة أصليان،
 * والخلفية شفافة بلا إطار أو صندوق.
 */
export type GoldenCrownGiftAnimationProps = {
  className?: string;
};

export default function GoldenCrownGiftAnimation({ className }: GoldenCrownGiftAnimationProps) {
  const rawId = useId();
  const prefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ids = {
    svg: `crownSvg-${prefix}`,
    crownGold: `crownGold-${prefix}`,
    sphereGold: `sphereGold-${prefix}`,
    shimmerGrad: `shimmerGrad-${prefix}`,
    crownExactGeometry: `crownExactGeometry-${prefix}`,
    shimmerOverlay: `shimmerOverlay-${prefix}`,
  };

  return (
    <svg
      id={ids.svg}
      className={
        className ? `block h-full w-full overflow-visible ${className}` : 'block h-full w-full overflow-visible'
      }
      viewBox="0 0 500 340"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="تاج ذهبي مبسط"
      data-golden-crown-gift-animation="true"
    >
      <defs>
        {/* تدرج ذهبي دافئ وراقٍ قريب من لون الصورة الأصلية */}
        <linearGradient id={ids.crownGold} x1="60" y1="75" x2="440" y2="290" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E6BC5A"></stop>
          <stop offset="35%" stopColor="#D9A944"></stop>
          <stop offset="70%" stopColor="#C89635"></stop>
          <stop offset="100%" stopColor="#B58328"></stop>
        </linearGradient>

        {/* تدرج كروي هادئ للرؤوس الخمسة */}
        <radialGradient id={ids.sphereGold} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#E6BC5A"></stop>
          <stop offset="52%" stopColor="#D9A944"></stop>
          <stop offset="88%" stopColor="#C89635"></stop>
          <stop offset="100%" stopColor="#B58328"></stop>
        </radialGradient>

        {/* لمعة معدنية هادئة تعبر فوق خطوط التاج كل بضع ثوانٍ */}
        <linearGradient id={ids.shimmerGrad} x1="-150%" y1="0%" x2="-50%" y2="0%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0"></stop>
          <stop offset="44%" stopColor="#E6BC5A" stopOpacity="0.06"></stop>
          <stop offset="50%" stopColor="#FFF2CC" stopOpacity="0.72"></stop>
          <stop offset="56%" stopColor="#E6BC5A" stopOpacity="0.06"></stop>
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0"></stop>
          <animate attributeName="x1" values="-120%;160%" dur="4.8s" repeatCount="indefinite"></animate>
          <animate attributeName="x2" values="-20%;260%" dur="4.8s" repeatCount="indefinite"></animate>
        </linearGradient>

        {/* توحيد هندسة التاج في مجموعة قابلة لإعادة الاستخدام للّمعان */}
        <g id={ids.crownExactGeometry}>
          <circle cx="250" cy="88" r="15"></circle>
          <circle cx="152" cy="116" r="15"></circle>
          <circle cx="348" cy="116" r="15"></circle>
          <circle cx="74" cy="136" r="15"></circle>
          <circle cx="426" cy="136" r="15"></circle>

          {/* الذراع الأمامي الأيسر والجانب الخارجي المستدق */}
          <path d="M 250 96
                     C 235 162, 198 206, 152 204
                     C 120 202, 92 178, 70 144
                     L 81 142
                     C 103 176, 128 192, 154 193
                     C 194 194, 229 156, 245 96
                     Z"></path>
          <path d="M 74 146
                     C 96 184, 118 220, 141 258
                     C 122 224, 108 198, 92 174
                     L 78 148
                     Z"></path>

          {/* الذراع الأمامي الأيمن والجانب الخارجي المستدق */}
          <path d="M 250 96
                     C 265 162, 302 206, 348 204
                     C 380 202, 408 178, 430 144
                     L 419 142
                     C 397 176, 372 192, 346 193
                     C 306 194, 271 156, 255 96
                     Z"></path>
          <path d="M 426 146
                     C 404 184, 382 220, 359 258
                     C 378 224, 392 198, 408 174
                     L 422 148
                     Z"></path>

          {/* الشوكة اليسرى */}
          <path d="M 152 126
                     C 150 154, 144 178, 134 198
                     L 148 200
                     C 156 178, 159 154, 159 126
                     Z"></path>
          <path d="M 154 126
                     C 172 148, 188 164, 206 174
                     L 199 183
                     C 181 171, 166 155, 151 134
                     Z"></path>

          {/* الشوكة اليمنى */}
          <path d="M 348 126
                     C 350 154, 356 178, 366 198
                     L 352 200
                     C 344 178, 341 154, 341 126
                     Z"></path>
          <path d="M 346 126
                     C 328 148, 312 164, 294 174
                     L 301 183
                     C 319 171, 334 155, 349 134
                     Z"></path>

          {/* القوس السفلي */}
          <path d="M 142 268
                     C 178 282, 214 285, 250 285
                     C 286 285, 322 282, 358 268
                     C 324 287, 288 292, 250 292
                     C 212 292, 176 287, 142 268
                     Z"></path>
        </g>
      </defs>

      {/* طبقة التاج الذهبي الأساسية */}
      <use href={`#${ids.crownExactGeometry}`} fill={`url(#${ids.crownGold})`}></use>

      {/* لمسات تظليل خفيفة للرؤوس الكروية */}
      <circle cx="250" cy="88" r="15" fill={`url(#${ids.sphereGold})`}></circle>
      <circle cx="152" cy="116" r="15" fill={`url(#${ids.sphereGold})`}></circle>
      <circle cx="348" cy="116" r="15" fill={`url(#${ids.sphereGold})`}></circle>
      <circle cx="74" cy="136" r="15" fill={`url(#${ids.sphereGold})`}></circle>
      <circle cx="426" cy="136" r="15" fill={`url(#${ids.sphereGold})`}></circle>

      {/* طبقة الوميض واللمعة المعدنية */}
      <use
        id={ids.shimmerOverlay}
        href={`#${ids.crownExactGeometry}`}
        fill={`url(#${ids.shimmerGrad})`}
        style={{ mixBlendMode: 'screen', pointerEvents: 'none' }}
      ></use>
    </svg>
  );
}
