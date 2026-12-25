import { useId } from 'react';
export type BlueGemGiftAnimationProps = {
  className?: string;
};
export default function BlueGemGiftAnimation({ className }: BlueGemGiftAnimationProps) {
  const rawId = useId();
  const prefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ids = {
    svg: `gemSvg-${prefix}`,
    light: `gemLight-${prefix}`,
    mid: `gemMid-${prefix}`,
    deep: `gemDeep-${prefix}`,
  };
  return (
    <svg
      id={ids.svg}
      className={className ? `block h-full w-full ${className}` : 'block h-full w-full'}
      viewBox="60 70 280 240"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="جوهرة زرقاء بأشعة متحركة"
      data-blue-gem-gift-animation="true"
    >
      <defs>
        <linearGradient id={ids.light} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#A8ECFF"></stop>
          <stop offset="100%" stopColor="#38BDF8"></stop>
        </linearGradient>
        <linearGradient id={ids.mid} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#38BDF8"></stop>
          <stop offset="100%" stopColor="#0284C7"></stop>
        </linearGradient>
        <linearGradient id={ids.deep} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0284C7"></stop>
          <stop offset="100%" stopColor="#0369A1"></stop>
        </linearGradient>
      </defs>
      <style>{`
        @keyframes rayBreath-${prefix} {
          0%, 100% {
            opacity: 0.42;
            transform: translate(0px, 0px) scale(0.95);
          }
          50% {
            opacity: 0.96;
            transform: translate(var(--tx, 0px), var(--ty, -3px)) scale(1.04);
          }
        }
        .gem-ray-${prefix} {
          transform-box: fill-box;
          transform-origin: bottom center;
          animation: rayBreath-${prefix} 3.6s ease-in-out infinite;
        }
        .ray-c-${prefix} {
          --tx: 0px;
          --ty: -3.5px;
          animation-delay: 0s;
        }
        .ray-l1-${prefix}, .ray-r1-${prefix} {
          --ty: -3.2px;
          animation-delay: 0.25s;
        }
        .ray-l1-${prefix} { --tx: -0.9px; }
        .ray-r1-${prefix} { --tx: 0.9px; }
        .ray-l2-${prefix}, .ray-r2-${prefix} {
          --ty: -2.8px;
          animation-delay: 0.5s;
        }
        .ray-l2-${prefix} { --tx: -1.7px; }
        .ray-r2-${prefix} { --tx: 1.7px; }
        .ray-l3-${prefix}, .ray-r3-${prefix} {
          --ty: -2.3px;
          animation-delay: 0.75s;
        }
        .ray-l3-${prefix} { --tx: -2.4px; }
        .ray-r3-${prefix} { --tx: 2.4px; }
        .ray-l4-${prefix}, .ray-r4-${prefix} {
          --ty: -1.8px;
          animation-delay: 1s;
        }
        .ray-l4-${prefix} { --tx: -2.9px; }
        .ray-r4-${prefix} { --tx: 2.9px; }
        .ray-l5-${prefix}, .ray-r5-${prefix} {
          --ty: -1.2px;
          animation-delay: 1.25s;
        }
        .ray-l5-${prefix} { --tx: -3.2px; }
        .ray-r5-${prefix} { --tx: 3.2px; }
      `}</style>
      {/* الأشعة الـ 11 الأصلية */}
      <g fill="#A8ECFF">
        <polygon className={`gem-ray-${prefix} ray-c-${prefix}`} points="198.4,126 200,82 201.6,126"></polygon>
        <polygon className={`gem-ray-${prefix} ray-l1-${prefix}`} points="180,127 172,84 183,126.5"></polygon>
        <polygon className={`gem-ray-${prefix} ray-r1-${prefix}`} points="220,127 228,84 217,126.5"></polygon>
        <polygon className={`gem-ray-${prefix} ray-l2-${prefix}`} points="161,128.5 144,89 164,127.5"></polygon>
        <polygon className={`gem-ray-${prefix} ray-r2-${prefix}`} points="239,128.5 256,89 236,127.5"></polygon>
        <polygon className={`gem-ray-${prefix} ray-l3-${prefix}`} points="142,130.5 117,96 145,129"></polygon>
        <polygon className={`gem-ray-${prefix} ray-r3-${prefix}`} points="258,130.5 283,96 255,129"></polygon>
        <polygon className={`gem-ray-${prefix} ray-l4-${prefix}`} points="124,137 94,109 126.5,134.8"></polygon>
        <polygon className={`gem-ray-${prefix} ray-r4-${prefix}`} points="276,137 306,109 273.5,134.8"></polygon>
        <polygon className={`gem-ray-${prefix} ray-l5-${prefix}`} points="109,151 74,129 111,148.5"></polygon>
        <polygon className={`gem-ray-${prefix} ray-r5-${prefix}`} points="291,151 326,129 289,148.5"></polygon>
      </g>
      {/* جسم الجوهرة — الأوجه الأصلية والإحداثيات الأصلية */}
      <g
        stroke="#E0F2FE"
        strokeWidth="1.35"
        strokeOpacity="0.72"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <polygon points="138,144 169,144 160,164" fill={`url(#${ids.light})`}></polygon>
        <polygon points="169,144 231,144 200,166" fill="#A8ECFF"></polygon>
        <polygon points="231,144 262,144 240,164" fill={`url(#${ids.mid})`}></polygon>
        <polygon points="138,144 160,164 114,182" fill={`url(#${ids.mid})`}></polygon>
        <polygon points="169,144 200,166 160,164" fill="#7DD3FC"></polygon>
        <polygon points="231,144 240,164 200,166" fill="#38BDF8"></polygon>
        <polygon points="262,144 286,182 240,164" fill={`url(#${ids.deep})`}></polygon>
        <polygon points="114,182 160,164 150,182" fill="#38BDF8"></polygon>
        <polygon points="160,164 200,166 150,182" fill={`url(#${ids.light})`}></polygon>
        <polygon points="200,166 240,164 250,182" fill={`url(#${ids.mid})`}></polygon>
        <polygon points="240,164 286,182 250,182" fill="#0284C7"></polygon>
        <polygon points="150,182 200,166 200,182" fill="#7DD3FC"></polygon>
        <polygon points="200,166 250,182 200,182" fill="#0EA5E9"></polygon>
        <polygon points="114,182 150,182 200,294" fill={`url(#${ids.deep})`}></polygon>
        <polygon points="150,182 178,182 200,294" fill={`url(#${ids.mid})`}></polygon>
        <polygon points="178,182 200,182 200,294" fill={`url(#${ids.light})`}></polygon>
        <polygon points="200,182 222,182 200,294" fill="#38BDF8"></polygon>
        <polygon points="222,182 250,182 200,294" fill="#0284C7"></polygon>
        <polygon points="250,182 286,182 200,294" fill="#0369A1"></polygon>
      </g>
    </svg>
  );
}
