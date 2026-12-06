import assert from 'node:assert/strict';
import test from 'node:test';

import { GeometryError, assertWgs84, multiPolygonGeoJSON, readGeometry } from '../geometry.mjs';

function polygon(ring = [[44.1, 33.1], [44.2, 33.1], [44.2, 33.2], [44.1, 33.2], [44.1, 33.1]]) {
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

test('هندسة Polygon تتحول إلى MultiPolygon دون تغيير الإحداثيات', () => {
  const feature = polygon();
  const geometry = readGeometry(feature, 'test');
  assert.equal(geometry.type, 'MultiPolygon');
  assert.deepEqual(geometry.coordinates, [feature.geometry.coordinates]);
  assert.equal(multiPolygonGeoJSON(geometry.coordinates).includes('"MultiPolygon"'), true);
});

test('هندسة MultiPolygon تبقى كما هي، والمضلعان يبقى كلاهما', () => {
  const feature = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [[[44.1, 33.1], [44.2, 33.1], [44.2, 33.2], [44.1, 33.1]]],
        [[[45.1, 30.1], [45.2, 30.1], [45.2, 30.2], [45.1, 30.1]]],
      ],
    },
  };
  const geometry = readGeometry(feature, 'test');
  assert.equal(geometry.coordinates.length, 2);
});

test('هندسة غير صالحة تُرفض ولا تُبسَّط ولا تُستبدل', () => {
  const cases = [
    ['الحلقة غير مغلقة', polygon([[44.1, 33.1], [44.2, 33.1], [44.2, 33.2], [44.1, 33.2]])],
    ['أقل من 4 مواقع', polygon([[44.1, 33.1], [44.2, 33.1], [44.1, 33.1]])],
    ['إحداثي خارج النطاق', polygon([[44.1, 133.1], [44.2, 33.1], [44.2, 33.2], [44.1, 133.1]])],
    ['إحداثي غير رقمي', polygon([[44.1, 'x'], [44.2, 33.1], [44.2, 33.2], [44.1, 'x']])],
    ['مساحة صفر', polygon([[44.1, 33.1], [44.1, 33.1], [44.1, 33.1], [44.1, 33.1]])],
    ['بلا هندسة', { type: 'Feature', properties: {} }],
    ['نوع غير مدعوم', { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [44.1, 33.1] } }],
    ['هندسة فارغة', { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [] } }],
  ];
  for (const [label, feature] of cases) {
    assert.throws(() => readGeometry(feature, 'test'), GeometryError, label);
  }
});

test('CRS: WGS84 فقط، والغياب يُقبل', () => {
  assert.doesNotThrow(() => assertWgs84({ type: 'FeatureCollection', features: [] }, 'test'));
  assert.doesNotThrow(() =>
    assertWgs84({ crs: { type: 'name', properties: { name: 'EPSG:4326' } } }, 'test'));
  assert.throws(() => assertWgs84({ crs: { type: 'name', properties: { name: 'EPSG:3857' } } }, GeometryError));
  assert.throws(() => assertWgs84({ crs: 'urn:ogc:def:crs:EPSG::3857' }, GeometryError));
});
