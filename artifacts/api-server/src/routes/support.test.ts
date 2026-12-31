import assert from 'node:assert/strict';
import test from 'node:test';

import {
  generateGuestToken,
  hashGuestToken,
  validateSupportAttachment,
} from '../lib/supportDb';

const bytesOf = (...values: number[]) => Buffer.from(values);

test('رمز الزائر عشوائي قوي (256 bit) ويُخزَّن بصمته فقط', () => {
  const first = generateGuestToken();
  const second = generateGuestToken();
  assert.notEqual(first, second);
  assert.ok(first.length >= 43, `token too short: ${first.length}`);
  const hash = hashGuestToken(first);
  assert.equal(hash.length, 64);
  assert.equal(hash.includes(first), false);
  assert.notEqual(hash, hashGuestToken(second));
});

test('قبول صور ومستندات صحيحة وفق الترويسة السحرية', () => {
  const jpeg = Buffer.concat([bytesOf(0xff, 0xd8, 0xff, 0xd9), Buffer.alloc(4)]);
  assert.equal(validateSupportAttachment({ fileName: 'a.jpg', mimeType: 'image/jpeg', size: jpeg.length, bytes: jpeg }).ok, true);
  const png = Buffer.concat([bytesOf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), Buffer.alloc(4)]);
  assert.equal(validateSupportAttachment({ fileName: 'a.png', mimeType: 'image/png', size: png.length, bytes: png }).ok, true);
  const pdf = Buffer.from('%PDF-1.4 test');
  assert.equal(validateSupportAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf', size: pdf.length, bytes: pdf }).ok, true);
  const txt = Buffer.from('hello support');
  assert.equal(validateSupportAttachment({ fileName: 'a.txt', mimeType: 'text/plain', size: txt.length, bytes: txt }).ok, true);
  const csv = Buffer.from('a,b\n1,2\n');
  assert.equal(validateSupportAttachment({ fileName: 'a.csv', mimeType: 'text/csv', size: csv.length, bytes: csv }).ok, true);
  const docx = Buffer.concat([bytesOf(0x50, 0x4b, 0x03, 0x04), Buffer.from('word/document.xml')]);
  assert.equal(validateSupportAttachment({
    fileName: 'a.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    size: docx.length,
    bytes: docx,
  }).ok, true);
});

test('رفض ZIP وHTML والتنفيذية والحجم الأكبر من 5MB وعدم تطابق المحتوى', () => {
  const zipBytes = Buffer.concat([bytesOf(0x50, 0x4b, 0x03, 0x04), Buffer.from('archive')]);
  assert.equal(validateSupportAttachment({ fileName: 'a.zip', mimeType: 'application/zip', size: zipBytes.length, bytes: zipBytes }).ok, false);
  const html = Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>');
  const htmlAsTxt = validateSupportAttachment({ fileName: 'a.txt', mimeType: 'text/plain', size: html.length, bytes: html });
  assert.equal(htmlAsTxt.ok, false);
  const htmlAsDoc = validateSupportAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf', size: html.length, bytes: html });
  assert.equal(htmlAsDoc.ok, false);
  const fakePng = Buffer.from('not a png');
  assert.equal(validateSupportAttachment({ fileName: 'a.png', mimeType: 'image/png', size: fakePng.length, bytes: fakePng }).ok, false);
  const pdf = Buffer.from('%PDF-1.4');
  const big = validateSupportAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf', size: 6 * 1024 * 1024, bytes: pdf });
  assert.equal(big.ok, false);
  const mismatch = validateSupportAttachment({ fileName: 'a.png', mimeType: 'application/pdf', size: pdf.length, bytes: pdf });
  assert.equal(mismatch.ok, false);
  const exe = Buffer.from('MZ');
  assert.equal(validateSupportAttachment({ fileName: 'a.exe', mimeType: 'application/octet-stream', size: exe.length, bytes: exe }).ok, false);
});
