import { useId } from 'react';
export type DoubleHeartsGiftAnimationProps = {
  className?: string;
};
export default function DoubleHeartsGiftAnimation({
  className,
}: DoubleHeartsGiftAnimationProps) {
  const rawId = useId();
  const prefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ids = {
    svg: `doubleHeartsSvg-${prefix}`,
    backHeartShape: `backHeartShape-${prefix}`,
    frontHeartShape: `frontHeartShape-${prefix}`,
    clipBack: `clipBack-${prefix}`,
    clipFront: `clipFront-${prefix}`,
    gouacheBaseGrad: `gouacheBaseGrad-${prefix}`,
    lobeWarmLight: `lobeWarmLight-${prefix}`,
    centerDeepShade: `centerDeepShade-${prefix}`,
    paintBlend: `paintBlend-${prefix}`,
    softEdgeTexture: `softEdgeTexture-${prefix}`,
  };
  return (
    <svg
      id={ids.svg}
      className={className ?? 'block h-[70px] w-[78px] shrink-0 object-contain'}
      viewBox="0 0 360 320"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="قلبان أحمران متداخلان بتلوين غواش زيتي متجانس"
      data-double-hearts-gift-animation="true"
    >
      <defs>
        <path
          id={ids.backHeartShape}
          d="M 0 -46 C -10 -78, -56 -88, -76 -52 C -94 -18, -72 28, -32 62 C -14 78, -4 90, 2 98 C 8 88, 18 76, 36 58 C 72 24, 92 -20, 74 -54 C 54 -88, 12 -76, 0 -46 Z"
        />
        <path
          id={ids.frontHeartShape}
          d="M 0 -44 C -10 -76, -54 -86, -74 -50 C -92 -16, -68 28, -30 62 C -12 78, -3 90, 0 98 C 5 88, 14 76, 32 60 C 68 26, 90 -18, 72 -52 C 52 -86, 12 -76, 0 -44 Z"
        />
        <clipPath id={ids.clipBack}>
          <use href={`#${ids.backHeartShape}`} />
        </clipPath>
        <clipPath id={ids.clipFront}>
          <use href={`#${ids.frontHeartShape}`} />
        </clipPath>
        <linearGradient
          id={ids.gouacheBaseGrad}
          x1="-70"
          y1="-70"
          x2="70"
          y2="95"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#A9191B" />
          <stop offset="32%" stopColor="#8F1215" />
          <stop offset="68%" stopColor="#740D10" />
          <stop offset="100%" stopColor="#590709" />
        </linearGradient>
        <radialGradient id={ids.lobeWarmLight} cx="35%" cy="28%" r="58%">
          <stop offset="0%" stopColor="#D03531" stopOpacity="0.72" />
          <stop offset="45%" stopColor="#BE2523" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#8F1215" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={ids.centerDeepShade} cx="55%" cy="68%" r="55%">
          <stop offset="0%" stopColor="#590709" stopOpacity="0.78" />
          <stop offset="55%" stopColor="#740D10" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#8F1215" stopOpacity="0" />
        </radialGradient>
        <filter
          id={ids.paintBlend}
          x="-15%"
          y="-15%"
          width="130%"
          height="130%"
        >
          <feGaussianBlur stdDeviation="11" result="blurred" />
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.032 0.045"
            numOctaves="3"
            seed="14"
            result="softNoise"
          />
          <feDisplacementMap
            in="blurred"
            in2="softNoise"
            scale="7"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <filter
          id={ids.softEdgeTexture}
          x="-6%"
          y="-6%"
          width="112%"
          height="112%"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.055 0.08"
            numOctaves="2"
            seed="9"
            result="edgeNoise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="edgeNoise"
            scale="1.4"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
      {/* القلب الخلفي الأكبر */}
      <g
        transform="translate(132, 134) rotate(-12) scale(1.03)"
        filter={`url(#${ids.softEdgeTexture})`}
      >
        <use
          href={`#${ids.backHeartShape}`}
          fill={`url(#${ids.gouacheBaseGrad})`}
        />
        <g
          clipPath={`url(#${ids.clipBack})`}
          filter={`url(#${ids.paintBlend})`}
        >
          <ellipse cx="4" cy="58" rx="48" ry="52" fill="#590709" opacity="0.9" />
          <ellipse cx="-38" cy="14" rx="40" ry="48" fill="#740D10" opacity="0.85" />
          <ellipse cx="42" cy="8" rx="38" ry="46" fill="#740D10" opacity="0.82" />
          <ellipse cx="0" cy="-12" rx="34" ry="42" fill="#590709" opacity="0.58" />
          <ellipse cx="-36" cy="-34" rx="46" ry="38" fill="#A9191B" opacity="0.92" />
          <ellipse cx="36" cy="-36" rx="44" ry="38" fill="#8F1215" opacity="0.9" />
          <ellipse cx="-14" cy="6" rx="42" ry="36" fill="#A9191B" opacity="0.78" />
          <ellipse cx="22" cy="-2" rx="38" ry="34" fill="#8F1215" opacity="0.8" />
          <ellipse cx="-42" cy="-42" rx="32" ry="26" fill="#BE2523" opacity="0.85" />
          <ellipse cx="-36" cy="-48" rx="22" ry="18" fill="#D03531" opacity="0.78" />
          <ellipse cx="34" cy="-44" rx="30" ry="24" fill="#BE2523" opacity="0.82" />
          <ellipse cx="40" cy="-46" rx="18" ry="15" fill="#D03531" opacity="0.68" />
          <ellipse cx="-18" cy="-16" rx="24" ry="20" fill="#BE2523" opacity="0.55" />
        </g>
        <use
          href={`#${ids.backHeartShape}`}
          fill={`url(#${ids.lobeWarmLight})`}
        />
        <use
          href={`#${ids.backHeartShape}`}
          fill={`url(#${ids.centerDeepShade})`}
        />
        <use
          href={`#${ids.backHeartShape}`}
          stroke="#590709"
          strokeWidth="1.6"
          strokeLinejoin="round"
          opacity="0.75"
        />
      </g>
      {/* القلب الأمامي */}
      <g
        transform="translate(216, 194) rotate(9) scale(0.86)"
        filter={`url(#${ids.softEdgeTexture})`}
      >
        <path
          d="M 0 -44 C -10 -76, -54 -86, -74 -50 C -92 -16, -68 28, -30 62 C -12 78, -3 90, 0 98"
          stroke="#C87575"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.48"
        />
        <use
          href={`#${ids.frontHeartShape}`}
          fill={`url(#${ids.gouacheBaseGrad})`}
        />
        <g
          clipPath={`url(#${ids.clipFront})`}
          filter={`url(#${ids.paintBlend})`}
        >
          <ellipse cx="2" cy="56" rx="46" ry="50" fill="#590709" opacity="0.88" />
          <ellipse cx="-36" cy="12" rx="38" ry="46" fill="#740D10" opacity="0.84" />
          <ellipse cx="40" cy="8" rx="36" ry="44" fill="#740D10" opacity="0.8" />
          <ellipse cx="2" cy="-10" rx="30" ry="38" fill="#590709" opacity="0.52" />
          <ellipse cx="-34" cy="-34" rx="44" ry="36" fill="#A9191B" opacity="0.92" />
          <ellipse cx="34" cy="-34" rx="42" ry="36" fill="#8F1215" opacity="0.9" />
          <ellipse cx="-10" cy="8" rx="40" ry="34" fill="#A9191B" opacity="0.8" />
          <ellipse cx="20" cy="-2" rx="36" ry="32" fill="#8F1215" opacity="0.78" />
          <ellipse cx="-40" cy="-42" rx="30" ry="24" fill="#BE2523" opacity="0.86" />
          <ellipse cx="-34" cy="-46" rx="20" ry="17" fill="#D03531" opacity="0.8" />
          <ellipse cx="32" cy="-42" rx="28" ry="23" fill="#BE2523" opacity="0.82" />
          <ellipse cx="38" cy="-44" rx="17" ry="14" fill="#D03531" opacity="0.7" />
          <ellipse cx="-14" cy="-14" rx="22" ry="18" fill="#BE2523" opacity="0.58" />
        </g>
        <use
          href={`#${ids.frontHeartShape}`}
          fill={`url(#${ids.lobeWarmLight})`}
        />
        <use
          href={`#${ids.frontHeartShape}`}
          fill={`url(#${ids.centerDeepShade})`}
        />
        <path
          d="M -2 -44 C -12 -75, -54 -85, -74 -50 C -90 -18, -68 26, -32 60"
          stroke="#D88A8A"
          strokeWidth="1.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.52"
        />
        <use
          href={`#${ids.frontHeartShape}`}
          stroke="#590709"
          strokeWidth="1.4"
          strokeLinejoin="round"
          opacity="0.65"
        />
      </g>
    </svg>
  );
}