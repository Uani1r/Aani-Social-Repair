/**
 * قراءة هندسة GeoJSON من ملف OCHA/HDX والتحقق منها دون تغيير حدودها.
 *
 * القواعد: WGS84 (SRID 4326)، ونوع MultiPolygon في قاعدة البيانات، ولا
 * إصلاح تقريبي: أي هندسة غير صالحة تُرفض بخطأ صريح ولا تُبسَّط ولا تُستبدل
 * بمركز المحافظة أو القضاء.
 */

export class GeometryError extends Error {}

const WGS84_ALIASES = new Set(['EPSG:4326', 'urn:ogc:def:crs:OGC:1.3:CRS84', 'CRS84']);

/** يقرأ geometry.coordinates ويعيد MultiPolygon مع فحص كل حلقة. */
export function readGeometry(feature, label) {
  const geometry = feature?.geometry;
  if (!geometry || typeof geometry !== 'object') {
    throw new GeometryError(`${label}: geometry مفقودة`);
  }
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') {
    throw new GeometryError(`${label}: النوع ${geometry.type} غير مدعوم (Polygon أو MultiPolygon فقط)`);
  }
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  if (!Array.isArray(polygons) || polygons.length === 0) {
    throw new GeometryError(`${label}: هندسة فارغة`);
  }
  polygons.forEach((polygon, index) => validatePolygon(polygon, `${label} [${index}]`));
  return { type: 'MultiPolygon', coordinates: polygons.map((polygon) => polygon.map((ring) => ring.map(([lon, lat]) => [lon, lat]))) };
}

function validatePolygon(polygon, label) {
  if (!Array.isArray(polygon) || polygon.length === 0) {
    throw new GeometryError(`${label}: مضلع بلا حلقات`);
  }
  polygon.forEach((ring, index) => validateRing(ring, `${label} ring ${index}`));
  if (Math.abs(ringArea(polygon[0])) === 0) {
    throw new GeometryError(`${label}: مساحة الحلقة الخارجية صفر`);
  }
}

function validateRing(ring, label) {
  if (!Array.isArray(ring) || ring.length < 4) {
    throw new GeometryError(`${label}: حلقة بأقل من 4 مواقع`);
  }
  for (const position of ring) {
    if (!Array.isArray(position) || position.length < 2) {
      throw new GeometryError(`${label}: موقع غير صالح`);
    }
    const [lon, lat] = position;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      throw new GeometryError(`${label}: إحداثي غير رقمي`);
    }
    if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
      throw new GeometryError(`${label}: إحداثي خارج النطاق (${lon}, ${lat})`);
    }
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    throw new GeometryError(`${label}: الحلقة غير مغلقة`);
  }
  if (Math.abs(ringArea(ring)) === 0) {
    throw new GeometryError(`${label}: مساحة الحلقة صفر`);
  }
}

/** مساحة تقريبية بمستوي الإحداثيات (درجات²): لرفض الحلقات المنكمشة فقط. */
function ringArea(ring) {
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[index + 1];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** هل إسناد CRS في الملف WGS84؟ الغياب مقبول (GeoJSON 4326 افتراضاً). */
export function assertWgs84(root, label) {
  const crs = root?.crs;
  if (!crs) return;
  const name = typeof crs === 'string' ? crs : crs?.properties?.name;
  if (typeof name !== 'string' || !WGS84_ALIASES.has(name)) {
    throw new GeometryError(`${label}: نظام إحداثيات غير مدعوم (${String(name)}) — WGS84/EPSG:4326 فقط`);
  }
}

/** نص GeoJSON لهندسة MultiPolygon (WGS84) لتضمينه في ملف الاستيراد. */
export function multiPolygonGeoJSON(coordinates) {
  return JSON.stringify({ type: 'MultiPolygon', coordinates });
}

/** مفتاح مقارنة للهندسة للتأكد من عدم تغييرها بعد إعادة التطبيق. */
export function geometrySignature(coordinates) {
  return multiPolygonGeoJSON(coordinates);
}
