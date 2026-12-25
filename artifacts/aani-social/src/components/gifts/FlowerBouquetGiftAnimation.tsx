import { useEffect, useRef } from 'react';

/**
 * هدية «باقة ورد» — رسم Canvas تفاعلي محوَّل من مصدر الباقة المعتمد.
 *
 * العناصر المحفوظة من المصدر:
 *  - الزهور الاثنتا عشرة وتفاصيل بتلاتها (ثلاث طبقات + فيبوناتشي على القرص).
 *  - السيقان والأوراق الواقعية ثلاثية الأبعاد.
 *  - فيونكة الساتان الخوخية-الذهبية.
 *  - البتلات المتطايرة وغبار الذهب والنجوم.
 *  - حركة النسيم والتمايل والتوهج.
 *  - الظهور التدريجي وإعادة التشغيل (بالشرارات).
 *
 * التعديلات التقنية للدمج فقط:
 *  - لا صفحة HTML كاملة ولا عناصر تحكم/عناوين/نسخ/حفظ PNG.
 *  - خلفية شفافة تماماً (alpha: true + clearRect) بدل الخلفية السوداء.
 *  - القياس من مساحة المكوّن نفسه (ResizeObserver) لا من نافذة المتصفح،
 *    فتبقى الباقة داخل حدود الخانة وتحافظ على نسبها على كل المقاسات.
 *  - يتوقف الرسم تماماً عند إخفاء الصفحة أو خروج المكوّن من الشاشة أو إيقافه،
 *    ويحرّر requestAnimationFrame وكل المستمعات والمراقبات عند الإزالة.
 *  - يحترم prefers-reduced-motion: يرسم لقطة ثابتة مكتملة بلا حركة مستمرة.
 */

export type FlowerBouquetGiftAnimationProps = {
  className?: string;
  /**
   * تغيير القيمة يعيد تشغيل الظهور والشرارات (مثلاً عند اختيار الهدية).
   * القيمة الابتدائية لا تعيد التشغيل لأن التركيب يبدأ التشغيل أصلاً.
   */
  replayKey?: number | string;
  /** إيقاف الرسم عندما لا يكون العرض نشطاً (نافذة مغلقة). */
  active?: boolean;
};

type FlowerConfig = {
  x: number;
  y: number;
  z: number;
  ax: number;
  ay: number;
  az: number;
  r: number;
  light: number;
};

type ExtraStemConfig = { hx: number; hy: number; fx: number };

type LeafConfig = {
  bx: number;
  by: number;
  tx: number;
  ty: number;
  w: number;
  bend: number;
  z: number;
};

type DriftingPetal = {
  x: number;
  y: number;
  vy: number;
  len: number;
  rot: number;
  spin: number;
  flipSpeed: number;
  flipPhase: number;
  front: boolean;
};

type DustMote = {
  x: number;
  y: number;
  vy: number;
  r: number;
  alpha: number;
  speed: number;
  phase: number;
};

type Sparkle = {
  x: number;
  y: number;
  size: number;
  speed: number;
  phase: number;
};

type Burst = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  size: number;
  isStar: boolean;
};

type SceneState = {
  w: number;
  h: number;
  dpr: number;
  scale: number;
  ox: number;
  oy: number;
  time: number;
  breeze: number;
  glow: number;
  reveal: number;
  revealTarget: number;
  revealDuration: number;
  pointerX: number;
  pointerY: number;
  targetX: number;
  targetY: number;
  bursts: Burst[];
};

const CAMERA_CENTER = { x: 374, y: 838 };
const KNOT = { x: 363, y: 968 };
/** المرجع المكاني الأصلي الذي تُقاس عليه نسب الباقة. */
const VIEW_WIDTH = 620;
const VIEW_HEIGHT = 1020;

const FLOWERS: FlowerConfig[] = [
  { x: 352, y: 548, z: -42, ax: 0.10, ay: -0.60, az: 0.70, r: 82, light: 0.62 },
  { x: 392, y: 648, z: -30, ax: -0.10, ay: -0.50, az: 0.80, r: 84, light: 0.66 },
  { x: 200, y: 606, z: -14, ax: -0.62, ay: -0.42, az: 0.62, r: 82, light: 0.80 },
  { x: 532, y: 616, z: -12, ax: 0.50, ay: -0.30, az: 0.78, r: 88, light: 0.80 },
  { x: 468, y: 450, z: 4, ax: 0.34, ay: -0.66, az: 0.62, r: 102, light: 0.90 },
  { x: 547, y: 734, z: 16, ax: 0.74, ay: -0.06, az: 0.62, r: 96, light: 0.92 },
  { x: 276, y: 492, z: 24, ax: -0.20, ay: -0.80, az: 0.56, r: 102, light: 1.00 },
  { x: 440, y: 536, z: 32, ax: 0.26, ay: -0.70, az: 0.62, r: 104, light: 0.92 },
  { x: 222, y: 812, z: 30, ax: -0.62, ay: 0.34, az: 0.66, r: 84, light: 0.95 },
  { x: 291, y: 622, z: 44, ax: -0.10, ay: -0.68, az: 0.68, r: 102, light: 1.00 },
  { x: 280, y: 732, z: 56, ax: -0.34, ay: -0.50, az: 0.76, r: 82, light: 0.98 },
  { x: 418, y: 732, z: 76, ax: 0.03, ay: -0.10, az: 0.99, r: 112, light: 1.00 },
];

const FEET = [352, 404, 428, 336, 322, 344, 398, 372, 440, 414, 386, 360];

const EXTRA_STEMS: ExtraStemConfig[] = [
  { hx: 316, hy: 850, fx: 330 },
  { hx: 452, hy: 856, fx: 310 },
  { hx: 372, hy: 846, fx: 378 },
  { hx: 440, hy: 862, fx: 420 },
];

const LEAVES: LeafConfig[] = [
  { bx: 334, by: 905, tx: 254, ty: 806, w: 20, bend: 18, z: 6 },
  { bx: 340, by: 890, tx: 290, ty: 780, w: 18, bend: -12, z: 2 },
  { bx: 396, by: 900, tx: 484, ty: 816, w: 21, bend: -16, z: 4 },
  { bx: 386, by: 905, tx: 432, ty: 864, w: 14, bend: 10, z: 10 },
  { bx: 350, by: 915, tx: 312, ty: 840, w: 14, bend: -9, z: 16 },
  { bx: 404, by: 915, tx: 508, ty: 860, w: 17, bend: 14, z: 0 },
  { bx: 352, by: 1172, tx: 308, ty: 1162, w: 12, bend: 7, z: 12 },
  { bx: 394, by: 1186, tx: 436, ty: 1222, w: 13, bend: -7, z: 12 },
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp01(t), 3);
}

function easeInOutCubic(t: number): number {
  const v = clamp01(t);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
}

function createRNG(seed: number): () => number {
  let s = seed >>> 0;
  return function next() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* =========================================================================
 * 1. رسم كل زهرة أقحوان مسبقاً على Canvas مخفي (Offscreen Sprite)
 * ========================================================================= */
function createDaisySprite(doc: Document, f: FlowerConfig, idx: number): HTMLCanvasElement {
  const rng = createRNG(1337 + idx * 149);
  const radius = f.r;
  const dim = Math.ceil(radius * 2.65);
  const off = doc.createElement('canvas');
  off.width = dim;
  off.height = dim;
  const c = off.getContext('2d');
  if (!c) return off;
  c.translate(dim / 2, dim / 2);

  const discR = radius * 0.35;

  // ظل ناعم خلف رأس الزهرة
  const bgShadow = c.createRadialGradient(0, 4, discR * 0.4, 0, 4, radius * 1.15);
  bgShadow.addColorStop(0, 'rgba(0,0,0,0.50)');
  bgShadow.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = bgShadow;
  c.beginPath();
  c.arc(0, 4, radius * 1.15, 0, Math.PI * 2);
  c.fill();

  // ثلاث طبقات متداخلة من البتلات الكريمية البيضاء (مع قاعدة دافئة)
  const rows = [
    { count: 21, lenScale: 1.01, wScale: 0.145, shade: 0.80, tilt: 0.0 },
    { count: 19, lenScale: 0.93, wScale: 0.135, shade: 0.94, tilt: 0.17 },
    { count: 13, lenScale: 0.77, wScale: 0.125, shade: 1.03, tilt: 0.33 },
  ];

  rows.forEach((row) => {
    for (let i = 0; i < row.count; i++) {
      const angle = (i / row.count) * Math.PI * 2 + row.tilt + (rng() - 0.5) * 0.14;
      const pLen = radius * row.lenScale * (0.9 + rng() * 0.16);
      const pWid = radius * row.wScale * (0.86 + rng() * 0.24);
      const curve = (rng() - 0.5) * pWid * 0.42;
      const lum = f.light * row.shade * (0.93 + rng() * 0.1);

      c.save();
      c.rotate(angle);

      const grad = c.createLinearGradient(discR * 0.65, 0, pLen, 0);
      const rB = Math.min(255, Math.round(224 * lum));
      const gB = Math.min(255, Math.round(214 * lum));
      const bB = Math.min(255, Math.round(130 * lum));
      const rM = Math.min(255, Math.round(250 * lum));
      const gM = Math.min(255, Math.round(247 * lum));
      const bM = Math.min(255, Math.round(240 * lum));
      const rT = Math.min(255, Math.round(255 * lum));
      const gT = Math.min(255, Math.round(253 * lum));
      const bT = Math.min(255, Math.round(248 * lum));

      grad.addColorStop(0.0, `rgb(${rB},${gB},${bB})`);
      grad.addColorStop(0.24, `rgb(${rM},${gM},${bM})`);
      grad.addColorStop(0.86, `rgb(${rT},${gT},${bT})`);
      grad.addColorStop(
        1.0,
        `rgb(${Math.round(rM * 0.96)},${Math.round(gM * 0.95)},${Math.round(bM * 0.92)})`,
      );

      c.beginPath();
      c.moveTo(discR * 0.62, -pWid * 0.28);
      c.bezierCurveTo(
        discR + (pLen - discR) * 0.35,
        -pWid + curve,
        discR + (pLen - discR) * 0.78,
        -pWid * 0.85 + curve,
        pLen,
        -pWid * 0.13 + curve * 0.6,
      );
      c.lineTo(pLen * 0.96, curve * 0.6);
      c.lineTo(pLen, pWid * 0.13 + curve * 0.6);
      c.bezierCurveTo(
        discR + (pLen - discR) * 0.78,
        pWid * 0.85 + curve,
        discR + (pLen - discR) * 0.35,
        pWid + curve,
        discR * 0.62,
        pWid * 0.28,
      );
      c.closePath();

      c.fillStyle = grad;
      c.fill();

      // عروق طولية ناعمة
      c.strokeStyle = `rgba(170, 160, 140, ${0.22 * lum})`;
      c.lineWidth = 0.75;
      c.beginPath();
      c.moveTo(discR * 0.84, 0);
      c.quadraticCurveTo(pLen * 0.55, curve * 0.45, pLen * 0.92, curve * 0.52);
      c.moveTo(discR * 0.9, -pWid * 0.24);
      c.quadraticCurveTo(
        pLen * 0.55,
        -pWid * 0.38 + curve * 0.4,
        pLen * 0.88,
        -pWid * 0.18 + curve * 0.5,
      );
      c.moveTo(discR * 0.9, pWid * 0.24);
      c.quadraticCurveTo(
        pLen * 0.55,
        pWid * 0.38 + curve * 0.4,
        pLen * 0.88,
        pWid * 0.18 + curve * 0.5,
      );
      c.stroke();

      c.restore();
    }
  });

  // قاعدة القرص الذهبي البرتقالي
  const dGrad = c.createRadialGradient(
    -discR * 0.16,
    -discR * 0.18,
    discR * 0.08,
    0,
    0,
    discR * 1.04,
  );
  dGrad.addColorStop(0.0, '#783e0a');
  dGrad.addColorStop(0.54, '#f4840c');
  dGrad.addColorStop(0.88, '#ffb318');
  dGrad.addColorStop(1.0, '#ffc418');
  c.fillStyle = dGrad;
  c.beginPath();
  c.arc(0, 0, discR * 1.02, 0, Math.PI * 2);
  c.fill();

  // توزيع فيبوناتشي الحلزوني (Fibonacci Phyllotaxis)
  const florets = 210;
  const goldenAngle = 2.399963229728653;
  for (let i = 0; i < florets; i++) {
    const share = Math.sqrt((i + 0.5) / florets);
    const angle = i * goldenAngle;
    const fx = Math.cos(angle) * share * discR * 0.94;
    const fy = Math.sin(angle) * share * discR * 0.94;
    const beadR = discR * 0.08 * (0.84 + 0.26 * share);

    let r: number;
    let g: number;
    let b: number;
    if (share < 0.36) {
      const t = share / 0.36;
      r = 120 + t * 124;
      g = 62 + t * 70;
      b = 10 + t * 2;
    } else if (share < 0.78) {
      const t = (share - 0.36) / 0.42;
      r = 244 + t * 11;
      g = 132 + t * 64;
      b = 12 + t * 12;
    } else {
      r = 255;
      g = 196;
      b = 24;
    }

    const toneMul = (0.72 + rng() * 0.4) * f.light;
    c.fillStyle = `rgb(${Math.min(255, Math.round(r * toneMul))},${Math.min(
      255,
      Math.round(g * toneMul),
    )},${Math.min(255, Math.round(b * toneMul))})`;
    c.beginPath();
    c.arc(fx, fy, beadR, 0, Math.PI * 2);
    c.fill();

    if (share > 0.26) {
      c.fillStyle = `rgba(255, 240, 180, ${0.3 * f.light})`;
      c.beginPath();
      c.arc(fx - beadR * 0.26, fy - beadR * 0.26, beadR * 0.36, 0, Math.PI * 2);
      c.fill();
    }
  }

  return off;
}

/* =========================================================================
 * 2. دوال الرسم: السيقان، الأوراق الواقعية 3D، فيونكة الساتان، النجوم
 * ========================================================================= */
function drawStems(
  ctx: CanvasRenderingContext2D,
  t: number,
  alpha: number,
  breeze: number,
): void {
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const drawSingle = (hx: number, hy: number, fx: number, lightMul: number) => {
    const sway = Math.sin(t * 0.9 + hx * 0.015) * 5.0 * breeze;
    const by = 1272;
    const kx = KNOT.x + Math.max(-11, Math.min(11, (hx - KNOT.x) * 0.12));
    const ky = KNOT.y;

    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx + sway + 2, hy + 2);
    ctx.quadraticCurveTo(kx + 2, ky + 2, fx + 2, by + 1);
    ctx.stroke();

    const g = ctx.createLinearGradient(hx, hy, fx, by);
    g.addColorStop(
      0.0,
      `rgb(${Math.round(48 * lightMul)}, ${Math.round(92 * lightMul)}, ${Math.round(24 * lightMul)})`,
    );
    g.addColorStop(
      0.46,
      `rgb(${Math.round(74 * lightMul)}, ${Math.round(132 * lightMul)}, ${Math.round(38 * lightMul)})`,
    );
    g.addColorStop(
      0.58,
      `rgb(${Math.round(54 * lightMul)}, ${Math.round(100 * lightMul)}, ${Math.round(28 * lightMul)})`,
    );
    g.addColorStop(
      0.92,
      `rgb(${Math.round(100 * lightMul)}, ${Math.round(142 * lightMul)}, ${Math.round(48 * lightMul)})`,
    );
    g.addColorStop(1.0, '#ecaa3e');

    ctx.strokeStyle = g;
    ctx.lineWidth = 8.4;
    ctx.beginPath();
    ctx.moveTo(hx + sway, hy);
    ctx.quadraticCurveTo(kx, ky, fx, by);
    ctx.stroke();

    ctx.strokeStyle = `rgba(190, 230, 118, ${0.28 * lightMul})`;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(hx + sway - 1.8, hy);
    ctx.quadraticCurveTo(kx - 1.8, ky, fx - 1.4, by - 5);
    ctx.stroke();
  };

  FLOWERS.forEach((f, i) => drawSingle(f.x, f.y + 18, FEET[i], f.light * 0.94));
  EXTRA_STEMS.forEach((s) => drawSingle(s.hx, s.hy, s.fx, 0.86));

  ctx.restore();
}

function drawLeaves(
  ctx: CanvasRenderingContext2D,
  t: number,
  alpha: number,
  breeze: number,
): void {
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  LEAVES.forEach((lf, idx) => {
    const sway = Math.sin(t * 0.85 + lf.bx * 0.03 + idx * 0.4) * 4.0 * breeze;
    const x0 = lf.bx;
    const y0 = lf.by;
    const x1 = lf.tx + sway;
    const y1 = lf.ty;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    const spine = (s: number) => {
      const arch = Math.sin(Math.PI * s) * lf.bend;
      return { x: x0 + dx * s + nx * arch, y: y0 + dy * s + ny * arch };
    };

    const steps = 18;
    const leftPts: { x: number; y: number }[] = [];
    const rightPts: { x: number; y: number }[] = [];
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const sp = spine(s);
      const profile = Math.pow(Math.sin(Math.PI * Math.pow(s, 0.82)), 0.78);
      const waveEdge =
        i > 2 && i < steps - 1 ? 1 + 0.08 * Math.sin(s * Math.PI * 10 + idx * 1.3) : 1;
      const hw = lf.w * 1.2 * profile * waveEdge;
      leftPts.push({ x: sp.x + nx * hw, y: sp.y + ny * hw });
      rightPts.push({ x: sp.x - nx * hw, y: sp.y - ny * hw });
    }

    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      for (let i = 1; i < leftPts.length; i++) ctx.lineTo(leftPts[i].x, leftPts[i].y);
      for (let i = rightPts.length - 1; i >= 0; i--) ctx.lineTo(rightPts[i].x, rightPts[i].y);
      ctx.closePath();
    };

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 6;
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0.0, '#1c3b11');
    g.addColorStop(0.32, '#2d5819');
    g.addColorStop(0.68, '#3e7521');
    g.addColorStop(1.0, '#639e38');
    trace();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();

    ctx.save();
    trace();
    ctx.clip();

    const mid = spine(0.5);
    const shade = ctx.createLinearGradient(
      mid.x + nx * lf.w,
      mid.y + ny * lf.w,
      mid.x - nx * lf.w,
      mid.y - ny * lf.w,
    );
    shade.addColorStop(0.0, 'rgba(200, 240, 130, 0.16)');
    shade.addColorStop(0.48, 'rgba(200, 240, 130, 0.04)');
    shade.addColorStop(0.52, 'rgba(10, 26, 6, 0.25)');
    shade.addColorStop(1.0, 'rgba(10, 26, 6, 0.34)');
    ctx.fillStyle = shade;
    ctx.fillRect(
      Math.min(x0, x1) - 60,
      Math.min(y0, y1) - 60,
      Math.abs(dx) + 120,
      Math.abs(dy) + 120,
    );

    // عروق جانبية منحنية
    ctx.strokeStyle = 'rgba(182, 228, 122, 0.26)';
    ctx.lineWidth = 1.0;
    for (let k = 1; k <= 6; k++) {
      const s = 0.14 + k * 0.125;
      const p0 = spine(s);
      const p1 = spine(Math.min(0.98, s + 0.14));
      const ws = lf.w * Math.sin(Math.PI * s) * 0.96;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(
        (p0.x + p1.x) * 0.5 + nx * ws * 0.65,
        (p0.y + p1.y) * 0.5 + ny * ws * 0.65,
        p1.x + nx * ws,
        p1.y + ny * ws,
      );
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(
        (p0.x + p1.x) * 0.5 - nx * ws * 0.65,
        (p0.y + p1.y) * 0.5 - ny * ws * 0.65,
        p1.x - nx * ws,
        p1.y - ny * ws,
      );
      ctx.stroke();
    }

    // العرق الأوسط البارز
    ctx.strokeStyle = 'rgba(18, 42, 10, 0.38)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x0 + nx, y0 + ny);
    for (let i = 1; i <= 12; i++) {
      const p = spine(i / 12);
      ctx.lineTo(p.x + nx, p.y + ny);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(190, 232, 130, 0.52)';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    for (let i = 1; i <= 12; i++) {
      const p = spine(i / 12);
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();

    ctx.restore();
  });

  ctx.restore();
}

function drawSatinBow(
  ctx: CanvasRenderingContext2D,
  t: number,
  alpha: number,
  breeze: number,
): void {
  if (alpha <= 0.004) return;
  const wave = Math.sin(t * 1.1) * 3.0 * breeze;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(KNOT.x, KNOT.y);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;

  // الذيل الأيسر
  const traceLT = () => {
    ctx.beginPath();
    ctx.moveTo(-8, 10);
    ctx.bezierCurveTo(-56, 70, -90, 144, -124 + wave, 224);
    ctx.lineTo(-80 + wave * 0.72, 202);
    ctx.lineTo(-48 + wave * 0.52, 254);
    ctx.bezierCurveTo(-34, 166, -18, 86, 4, 14);
    ctx.closePath();
  };
  const ltG = ctx.createLinearGradient(-8, 12, -118, 232);
  ltG.addColorStop(0.0, '#7c4828');
  ltG.addColorStop(0.24, '#c88652');
  ltG.addColorStop(0.44, '#e2a674');
  ltG.addColorStop(0.56, '#ffe4b8');
  ltG.addColorStop(0.78, '#cc8952');
  ltG.addColorStop(1.0, '#7a4626');
  traceLT();
  ctx.fillStyle = ltG;
  ctx.fill();

  // الذيل الأيمن
  const traceRT = () => {
    ctx.beginPath();
    ctx.moveTo(8, 10);
    ctx.bezierCurveTo(50, 66, 80, 140, 112 - wave * 0.85, 218);
    ctx.lineTo(68 - wave * 0.62, 196);
    ctx.lineTo(42 - wave * 0.42, 242);
    ctx.bezierCurveTo(26, 158, 16, 82, -4, 14);
    ctx.closePath();
  };
  const rtG = ctx.createLinearGradient(8, 12, 110, 226);
  rtG.addColorStop(0.0, '#744224');
  rtG.addColorStop(0.26, '#c4814e');
  rtG.addColorStop(0.48, '#e2a674');
  rtG.addColorStop(0.62, '#ffe4b8');
  rtG.addColorStop(0.84, '#bc7a48');
  rtG.addColorStop(1.0, '#6e3d20');
  traceRT();
  ctx.fillStyle = rtG;
  ctx.fill();

  ctx.shadowColor = 'transparent';
  // تجويف داخلي ثلاثي الأبعاد للحلقات الخلفية
  ctx.fillStyle = '#5a2e16';
  ctx.beginPath();
  ctx.ellipse(-64, -4 + wave * 0.15, 48, 21, -0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(66, -3 - wave * 0.15, 48, 21, 0.18, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowColor = 'rgba(0, 0, 0, 0.56)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 8;

  // الحلقة اليسرى
  const traceLL = () => {
    ctx.beginPath();
    ctx.moveTo(-8, -6);
    ctx.bezierCurveTo(-56, -78, -148, -64, -142, -6 + wave * 0.3);
    ctx.bezierCurveTo(-136, 40, -64, 34, -10, 12);
    ctx.closePath();
  };
  const llG = ctx.createLinearGradient(-12, -58, -140, 26);
  llG.addColorStop(0.0, '#7c4727');
  llG.addColorStop(0.22, '#e2a674');
  llG.addColorStop(0.48, '#ffe4b8');
  llG.addColorStop(0.64, '#fff4df');
  llG.addColorStop(0.82, '#c6824c');
  llG.addColorStop(1.0, '#6e3d20');
  traceLL();
  ctx.fillStyle = llG;
  ctx.fill();

  // الحلقة اليمنى
  const traceRL = () => {
    ctx.beginPath();
    ctx.moveTo(8, -6);
    ctx.bezierCurveTo(58, -76, 152, -60, 144, -4 - wave * 0.3);
    ctx.bezierCurveTo(138, 42, 64, 36, 10, 12);
    ctx.closePath();
  };
  const rlG = ctx.createLinearGradient(12, -56, 142, 28);
  rlG.addColorStop(0.0, '#784425');
  rlG.addColorStop(0.24, '#e2a674');
  rlG.addColorStop(0.48, '#ffe4b8');
  rlG.addColorStop(0.64, '#fff5e2');
  rlG.addColorStop(0.82, '#c4804a');
  rlG.addColorStop(1.0, '#6c3b1e');
  traceRL();
  ctx.fillStyle = rlG;
  ctx.fill();

  ctx.shadowColor = 'transparent';
  // طيات وكشكشة الساتان
  (
    [
      [traceLL, -1],
      [traceRL, 1],
    ] as const
  ).forEach(([tr, dir]) => {
    ctx.save();
    tr();
    ctx.clip();
    ctx.strokeStyle = 'rgba(102, 54, 26, 0.32)';
    ctx.lineWidth = 1.8;
    [-18, -5, 7].forEach((oy) => {
      ctx.beginPath();
      ctx.moveTo(dir * 12, oy * 0.4);
      ctx.quadraticCurveTo(dir * 60, oy - 9, dir * 126, oy + wave * 0.2 * -dir);
      ctx.stroke();
    });
    ctx.strokeStyle = 'rgba(255, 246, 230, 0.48)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(dir * 16, -2);
    ctx.quadraticCurveTo(dir * 78, -28, dir * 128, -4 - wave * 0.25 * dir);
    ctx.stroke();
    ctx.restore();
  });

  // حواف مخيطة دقيقة
  ctx.strokeStyle = 'rgba(116, 62, 28, 0.46)';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([3.5, 3.5]);
  ctx.beginPath();
  ctx.moveTo(-18, 20);
  ctx.bezierCurveTo(-56, 80, -86, 146, -114 + wave, 214);
  ctx.moveTo(18, 20);
  ctx.bezierCurveTo(52, 76, 78, 142, 102 - wave * 0.8, 206);
  ctx.stroke();
  ctx.setLineDash([]);

  // ظل العقدة المركزية
  ctx.fillStyle = 'rgba(42, 20, 8, 0.50)';
  ctx.beginPath();
  ctx.ellipse(0, 8, 26, 21, 0, 0, Math.PI * 2);
  ctx.fill();

  // العقدة الوسطى المجسمة
  const kG = ctx.createRadialGradient(-7, -7, 2, 0, 2, 26);
  kG.addColorStop(0.0, '#fff4df');
  kG.addColorStop(0.42, '#e2a674');
  kG.addColorStop(0.8, '#b5713e');
  kG.addColorStop(1.0, '#6a3a1e');
  ctx.fillStyle = kG;
  ctx.beginPath();
  ctx.ellipse(0, 2, 22, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 244, 224, 0.46)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(-5, -1, 9, -1.2, 0.4);
  ctx.stroke();

  ctx.restore();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  alpha: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = `rgba(255, 244, 218, ${alpha})`;
  ctx.shadowColor = 'rgba(255, 216, 148, 0.92)';
  ctx.shadowBlur = size * 0.75;
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.quadraticCurveTo(size * 0.1, -size * 0.1, size, 0);
  ctx.quadraticCurveTo(size * 0.1, size * 0.1, 0, size);
  ctx.quadraticCurveTo(-size * 0.1, size * 0.1, -size, 0);
  ctx.quadraticCurveTo(-size * 0.1, -size * 0.1, 0, -size);
  ctx.fill();
  ctx.restore();
}

function drawPetal(
  ctx: CanvasRenderingContext2D,
  p: DriftingPetal,
  t: number,
  isFront: boolean,
  breeze: number,
): void {
  if (p.front !== isFront) return;
  const relY = ((p.y - CAMERA_CENTER.y + t * p.vy + 460) % 920) - 460;
  const py = CAMERA_CENTER.y + relY;
  const px = p.x + Math.sin(t * 0.7 + p.flipPhase) * 26 * breeze;
  const flip = Math.cos(t * p.flipSpeed + p.flipPhase);
  const alpha = p.front ? 0.9 : 0.45;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(p.rot + t * p.spin);
  ctx.scale(1, Math.max(0.22, Math.abs(flip)));
  ctx.beginPath();
  ctx.moveTo(-p.len * 0.5, 0);
  ctx.bezierCurveTo(-p.len * 0.15, -p.len * 0.24, p.len * 0.35, -p.len * 0.2, p.len * 0.5, 0);
  ctx.bezierCurveTo(p.len * 0.35, p.len * 0.2, -p.len * 0.15, p.len * 0.24, -p.len * 0.5, 0);
  ctx.closePath();
  ctx.fillStyle = p.front ? `rgba(250, 247, 240, ${alpha})` : `rgba(218, 208, 190, ${alpha})`;
  ctx.fill();
  ctx.restore();
}

/* =========================================================================
 * 3. المكوّن: حلقة رسم محكومة بالظهور والتركيز وتفضيل تقليل الحركة
 * ========================================================================= */
export default function FlowerBouquetGiftAnimation({
  className,
  replayKey = 0,
  active = true,
}: FlowerBouquetGiftAnimationProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const replayRequestRef = useRef<(() => void) | null>(null);
  const initialReplayKeyRef = useRef(replayKey);

  useEffect(() => {
    if (initialReplayKeyRef.current === replayKey) return;
    initialReplayKeyRef.current = replayKey;
    replayRequestRef.current?.();
  }, [replayKey]);

  useEffect(() => {
    if (!active) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    // خلفية شفافة تماماً حتى تظهر فوق واجهة التطبيق بلا صندوق أسود.
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return undefined;
    const doc = canvas.ownerDocument;
    const win = doc.defaultView ?? window;

    const flowerSprites = FLOWERS.map((f, idx) => createDaisySprite(doc, f, idx));

    // توليد البتلات المتطايرة وغبار الذهب والنجوم
    const pRng = createRNG(2026);
    const driftingPetals: DriftingPetal[] = Array.from({ length: 24 }, (_, i) => ({
      x: CAMERA_CENTER.x + (pRng() - 0.5) * 520,
      y: CAMERA_CENTER.y + (pRng() - 0.5) * 900,
      vy: 22 + pRng() * 28,
      len: 18 + pRng() * 14,
      rot: pRng() * Math.PI * 2,
      spin: (pRng() - 0.5) * 1.1,
      flipSpeed: 1.4 + pRng() * 1.8,
      flipPhase: pRng() * Math.PI * 2,
      front: i < 11,
    }));

    const dustMotes: DustMote[] = Array.from({ length: 95 }, () => ({
      x: CAMERA_CENTER.x + (pRng() - 0.5) * 560,
      y: CAMERA_CENTER.y + (pRng() - 0.5) * 920,
      vy: 10 + pRng() * 20,
      r: 1.0 + pRng() * 1.9,
      alpha: 0.26 + pRng() * 0.54,
      speed: 1.2 + pRng() * 2.4,
      phase: pRng() * Math.PI * 2,
    }));

    const sparkles: Sparkle[] = Array.from({ length: 32 }, (_, i) => {
      if (i % 4 === 3) {
        return {
          x: KNOT.x + (pRng() - 0.5) * 240,
          y: KNOT.y + (pRng() - 0.25) * 180,
          size: 11 + pRng() * 14,
          speed: 1.8 + pRng() * 2.2,
          phase: pRng() * Math.PI * 2,
        };
      }
      const f = FLOWERS[i % FLOWERS.length];
      const ang = pRng() * Math.PI * 2;
      const dist = f.r * (0.78 + pRng() * 0.44);
      return {
        x: f.x + Math.cos(ang) * dist,
        y: f.y + Math.sin(ang) * dist * 0.85,
        size: 10 + pRng() * 15,
        speed: 1.5 + pRng() * 2.6,
        phase: pRng() * Math.PI * 2,
      };
    });

    const state: SceneState = {
      w: 1,
      h: 1,
      dpr: 1,
      scale: 1,
      ox: 0,
      oy: 0,
      time: 0,
      breeze: 1.0,
      glow: 1.0,
      reveal: 0.0,
      revealTarget: 1.0,
      revealDuration: 2.4,
      pointerX: 0,
      pointerY: 0,
      targetX: 0,
      targetY: 0,
      bursts: [],
    };

    let disposed = false;
    let rafId = 0;
    let inViewport = true;
    let pageVisible = doc.visibilityState !== 'hidden';
    const motionQuery =
      typeof win.matchMedia === 'function'
        ? win.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reducedMotion = motionQuery?.matches === true;
    let lastNow = win.performance.now();

    const triggerBursts = () => {
      state.bursts = [];
      for (let i = 0; i < 36; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 55 + Math.random() * 170;
        state.bursts.push({
          x: CAMERA_CENTER.x,
          y: CAMERA_CENTER.y - 40,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 35,
          life: 1.0,
          size: 2.5 + Math.random() * 4.5,
          isStar: i % 3 === 0,
        });
      }
    };

    const drawFrame = (dt: number) => {
      if (!reducedMotion) {
        state.time += dt;
        // تحديث الظهور الموحّد للباقة كاملةً.
        if (state.reveal !== state.revealTarget) {
          const step = dt / state.revealDuration;
          if (state.reveal < state.revealTarget) {
            state.reveal = Math.min(state.revealTarget, state.reveal + step);
          } else {
            state.reveal = Math.max(state.revealTarget, state.reveal - step);
          }
        }
        state.pointerX += (state.targetX - state.pointerX) * 0.08;
        state.pointerY += (state.targetY - state.pointerY) * 0.08;
      }

      const t = state.time;
      const unifiedEase = easeInOutCubic(state.reveal);
      const unifiedAlpha = unifiedEase;
      const unifiedScale = 0.94 + 0.06 * easeOutCubic(state.reveal);
      const unifiedLift = (1 - easeOutCubic(state.reveal)) * 14;

      // مسح كامل إلى الشفافية (لا خلفية سوداء فوق واجهة التطبيق).
      ctx.clearRect(0, 0, state.w, state.h);

      const cx = state.ox + state.pointerX * 16;
      const cy = state.oy + state.pointerY * 12;

      // توهج دافئ خلفي شفاف الحواف يتلاشى مع الباقة ككتلة واحدة.
      const glowR = Math.max(state.w, state.h) * 0.45 * state.glow;
      const amb = ctx.createRadialGradient(
        cx,
        cy - 20 * state.scale,
        10,
        cx,
        cy - 20 * state.scale,
        glowR,
      );
      amb.addColorStop(0.0, `rgba(255, 206, 138, ${0.14 * state.glow * unifiedAlpha})`);
      amb.addColorStop(0.45, `rgba(180, 120, 62, ${0.05 * state.glow * unifiedAlpha})`);
      amb.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = amb;
      ctx.fillRect(0, 0, state.w, state.h);

      ctx.save();
      ctx.translate(cx, cy + unifiedLift * state.scale);
      ctx.scale(state.scale * unifiedScale, state.scale * unifiedScale);
      ctx.translate(-CAMERA_CENTER.x, -CAMERA_CENTER.y);

      if (unifiedAlpha > 0.004) {
        // بتلات خلفية
        ctx.save();
        ctx.globalAlpha = unifiedAlpha;
        driftingPetals.forEach((p) => drawPetal(ctx, p, t, false, state.breeze));
        ctx.restore();

        // السيقان والأوراق بنفس شفافية الباقة الموحّدة
        drawStems(ctx, t, unifiedAlpha, state.breeze);
        drawLeaves(ctx, t, unifiedAlpha, state.breeze);

        // الزهور الاثنتا عشرة تظهر وتختفي معاً بنفس اللحظة والشفافية
        FLOWERS.forEach((f, idx) => {
          const swayX =
            Math.sin(t * 0.85 + idx * 0.7) * 5.0 * state.breeze +
            state.pointerX * (f.z * 0.16);
          const swayY =
            Math.cos(t * 0.72 + idx * 0.5) * 2.8 * state.breeze +
            state.pointerY * (f.z * 0.12);
          const rot =
            Math.atan2(f.ax, f.az) * 0.42 + Math.sin(t * 0.65 + idx) * 0.03 * state.breeze;
          const tiltY = 0.76 + 0.22 * f.az;

          ctx.save();
          ctx.globalAlpha = unifiedAlpha;
          ctx.translate(f.x + swayX, f.y + swayY);
          ctx.rotate(rot);
          ctx.scale(1, tiltY);
          const spr = flowerSprites[idx];
          ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
          ctx.restore();
        });

        // فيونكة الساتان الخوخية-الذهبية
        drawSatinBow(ctx, t, unifiedAlpha, state.breeze);

        // تأثيرات أمامية (بتلات + غبار ذهبي + نجوم)
        ctx.save();
        ctx.globalAlpha = unifiedAlpha;
        driftingPetals.forEach((p) => drawPetal(ctx, p, t, true, state.breeze));

        dustMotes.forEach((m) => {
          const relY = ((m.y - CAMERA_CENTER.y - t * m.vy + 460) % 920) - 460;
          const my = CAMERA_CENTER.y + relY;
          const mx = m.x + Math.sin(t * 0.6 + m.phase) * 16;
          const pulse = 0.45 + 0.55 * Math.sin(t * m.speed + m.phase);
          ctx.fillStyle = `rgba(255, 198, 108, ${m.alpha * pulse * state.glow})`;
          ctx.beginPath();
          ctx.arc(mx, my, m.r, 0, Math.PI * 2);
          ctx.fill();
        });

        sparkles.forEach((sp) => {
          const pulse = Math.pow(0.5 + 0.5 * Math.sin(t * sp.speed + sp.phase), 4);
          if (pulse < 0.08) return;
          drawStar(ctx, sp.x, sp.y, sp.size * (0.45 + 0.55 * pulse), pulse * 0.95 * state.glow);
        });
        ctx.restore();
      }

      // شرارات إعادة تشغيل الهدية
      for (let i = state.bursts.length - 1; i >= 0; i--) {
        const b = state.bursts[i];
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.vy += 70 * dt;
        b.life -= dt * 0.92;
        if (b.life <= 0) {
          state.bursts.splice(i, 1);
          continue;
        }
        if (b.isStar) {
          drawStar(ctx, b.x, b.y, b.size * 2.2 * b.life, b.life * 0.95);
        } else {
          ctx.fillStyle = `rgba(255, 224, 152, ${b.life})`;
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.size * b.life, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    };

    const drawStaticFrame = () => {
      state.time = 0;
      state.reveal = 1;
      state.revealTarget = 1;
      state.bursts = [];
      drawFrame(0);
    };

    const shouldAnimate = () =>
      !disposed && !reducedMotion && inViewport && pageVisible;

    const stopLoop = () => {
      if (rafId) {
        win.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const loop = (now: number) => {
      rafId = 0;
      if (!shouldAnimate()) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      try {
        drawFrame(dt);
      } catch (err) {
        console.error('Render error:', err);
      }
      if (shouldAnimate() && !rafId) {
        rafId = win.requestAnimationFrame(loop);
      }
    };

    const startLoop = () => {
      if (!shouldAnimate() || rafId) return;
      lastNow = win.performance.now();
      rafId = win.requestAnimationFrame(loop);
    };

    const resize = () => {
      if (disposed) return;
      const parent = canvas.parentElement;
      const cssW = canvas.clientWidth || parent?.clientWidth || 1;
      const cssH = canvas.clientHeight || parent?.clientHeight || 1;
      state.w = Math.max(1, cssW);
      state.h = Math.max(1, cssH);
      state.dpr = Math.min(win.devicePixelRatio || 1, 2);
      const pixelW = Math.max(1, Math.round(state.w * state.dpr));
      const pixelH = Math.max(1, Math.round(state.h * state.dpr));
      if (canvas.width !== pixelW) canvas.width = pixelW;
      if (canvas.height !== pixelH) canvas.height = pixelH;
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      // الباقة كلها تدخل داخل مساحة المكوّن مع الحفاظ على نسبها وهامش أمان:
      // المشهد يمتد في الإحداثيات من أعلى الزهور (~340) إلى أسفل السيقان (~1280)
      // ومن يسار الزهور (~113) إلى يمينها (~649)؛ المرجع 620×1020 مع توسيط
      // رأسي حقيقي (0.5) ومعامل 0.92 يترك هامشاً ظاهراً من كل الجهات فلا تُقص
      // البتلات أو السيقان عند أي حجم للخانة.
      state.scale = Math.min(state.w / VIEW_WIDTH, state.h / VIEW_HEIGHT) * 0.92;
      state.ox = state.w * 0.5;
      state.oy = state.h * 0.5;
      if (reducedMotion) {
        drawStaticFrame();
      } else if (!rafId) {
        drawFrame(0);
      }
    };

    const triggerReplay = () => {
      state.reveal = 0.0;
      state.revealTarget = 1.0;
      if (reducedMotion) {
        drawStaticFrame();
        return;
      }
      triggerBursts();
      startLoop();
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      state.targetX = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      state.targetY = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    const onPointerLeave = () => {
      state.targetX = 0;
      state.targetY = 0;
    };

    const onVisibilityChange = () => {
      pageVisible = doc.visibilityState !== 'hidden';
      if (pageVisible) {
        if (reducedMotion) drawStaticFrame();
        else startLoop();
      } else {
        stopLoop();
      }
    };

    const onMotionPreferenceChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      if (reducedMotion) {
        stopLoop();
        drawStaticFrame();
      } else {
        triggerReplay();
      }
    };

    const resizeObserver =
      typeof win.ResizeObserver !== 'undefined' ? new win.ResizeObserver(() => resize()) : null;
    resizeObserver?.observe(canvas);

    const intersectionObserver =
      typeof win.IntersectionObserver !== 'undefined'
        ? new win.IntersectionObserver(
            (entries) => {
              const entry = entries[entries.length - 1];
              inViewport = entry ? entry.isIntersecting : true;
              if (inViewport) {
                if (reducedMotion) drawStaticFrame();
                else startLoop();
              } else {
                stopLoop();
              }
            },
            { threshold: 0 },
          )
        : null;
    intersectionObserver?.observe(canvas);

    win.addEventListener('resize', resize);
    doc.addEventListener('visibilitychange', onVisibilityChange);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    if (motionQuery) {
      if (typeof motionQuery.addEventListener === 'function') {
        motionQuery.addEventListener('change', onMotionPreferenceChange);
      } else if (typeof motionQuery.addListener === 'function') {
        motionQuery.addListener(onMotionPreferenceChange);
      }
    }

    replayRequestRef.current = triggerReplay;

    resize();
    if (reducedMotion) {
      drawStaticFrame();
    } else {
      triggerReplay();
    }

    return () => {
      disposed = true;
      stopLoop();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      win.removeEventListener('resize', resize);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      if (motionQuery) {
        if (typeof motionQuery.removeEventListener === 'function') {
          motionQuery.removeEventListener('change', onMotionPreferenceChange);
        } else if (typeof motionQuery.removeListener === 'function') {
          motionQuery.removeListener(onMotionPreferenceChange);
        }
      }
      if (replayRequestRef.current === triggerReplay) replayRequestRef.current = null;
    };
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      className={className ? `block h-full w-full ${className}` : 'block h-full w-full'}
      aria-hidden="true"
      data-flower-bouquet-gift-animation="true"
      style={{ background: 'transparent' }}
    />
  );
}
