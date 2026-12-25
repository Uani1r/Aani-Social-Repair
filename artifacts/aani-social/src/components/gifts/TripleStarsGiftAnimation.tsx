import { useId } from 'react';

export type TripleStarsGiftAnimationProps = {
  className?: string;
};

export default function TripleStarsGiftAnimation({ className }: TripleStarsGiftAnimationProps) {
  const rawId = useId();
  const prefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ids = {
    svg: `starsSvg-${prefix}`,
    light: `starLightCore-${prefix}`,
    glow: `softStarGlow-${prefix}`,
  };

  return (
    <svg
      id={ids.svg}
      className={className ? `block w-full h-full ${className}` : 'block w-full h-full'}
      viewBox="0 0 300 300"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="نجوم ثلاثية متلألئة"
      data-triple-stars-gift-animation="true"
    >
      <defs>
        <radialGradient id={ids.light} cx="50%" cy="50%" r="50%" fx="50%" fy="50%">
          <stop offset="0%" stopColor="#FFFFFF"></stop>
          <stop offset="38%" stopColor="#FFF8E7"></stop>
          <stop offset="72%" stopColor="#F3E9D2"></stop>
          <stop offset="100%" stopColor="#E8DEC8"></stop>
        </radialGradient>
        <filter id={ids.glow} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.2" result="blur"></feGaussianBlur>
          <feMerge>
            <feMergeNode in="blur"></feMergeNode>
            <feMergeNode in="SourceGraphic"></feMergeNode>
          </feMerge>
        </filter>
      </defs>
      <style>{`
        @keyframes gentleTwinkle-${prefix} {
            0%, 100% {
                opacity: 0.78;
                transform: scale(0.96);
            }
            50% {
                opacity: 1;
                transform: scale(1.04);
            }
        }
        .star-twinkle-${prefix} {
            transform-box: fill-box;
            transform-origin: center;
            animation: gentleTwinkle-${prefix} 3.8s ease-in-out infinite;
        }
        .star-main-${prefix} {
            animation-duration: 4.2s;
            animation-delay: 0s;
        }
        .star-top-left-${prefix} {
            animation-duration: 3.4s;
            animation-delay: 1.1s;
        }
        .star-bottom-left-${prefix} {
            animation-duration: 3.9s;
            animation-delay: 2.3s;
        }
      `}</style>
      <g filter={`url(#${ids.glow})`}>
        <path
          className={`star-twinkle-${prefix} star-main-${prefix}`}
          d="M180 72 C184 128, 194 146, 238 150 C194 154, 184 172, 180 228 C176 172, 166 154, 122 150 C166 146, 176 128, 180 72 Z"
          fill={`url(#${ids.light})`}
        ></path>
        <path
          className={`star-twinkle-${prefix} star-top-left-${prefix}`}
          d="M92 66 C94.8 94, 101 103.2, 126 106 C101 108.8, 94.8 118, 92 146 C89.2 118, 83 108.8, 58 106 C83 103.2, 89.2 94, 92 66 Z"
          fill={`url(#${ids.light})`}
        ></path>
        <path
          className={`star-twinkle-${prefix} star-bottom-left-${prefix}`}
          d="M116 168 C118.2 190.5, 123 197.8, 143 200 C123 202.2, 118.2 209.5, 116 232 C113.8 209.5, 109 202.2, 89 200 C109 197.8, 113.8 190.5, 116 168 Z"
          fill={`url(#${ids.light})`}
        ></path>
      </g>
    </svg>
  );
}
