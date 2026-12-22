import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMultimodalInteractionInput,
  classifyAttachmentFile,
  formatAttachmentSize,
  stripBase64DataPrefix,
} from './attachmentHelpers.ts';

test('classifyAttachmentFile accepts images, PDFs, and code/text files and rejects executables', () => {
  assert.deepEqual(classifyAttachmentFile('shot.png', 'image/png'), {
    kind: 'image',
    normalizedMime: 'image/png',
  });
  assert.deepEqual(classifyAttachmentFile('spec.pdf', 'application/pdf'), {
    kind: 'pdf',
    normalizedMime: 'application/pdf',
  });
  assert.deepEqual(classifyAttachmentFile('server.ts', ''), {
    kind: 'text',
    normalizedMime: 'text/plain',
  });
  assert.equal(classifyAttachmentFile('malware.exe', 'application/x-msdownload'), null);
});

test('stripBase64DataPrefix strips data URI prefix cleanly', () => {
  assert.equal(stripBase64DataPrefix('data:image/png;base64,iVBORw0KGgo='), 'iVBORw0KGgo=');
  assert.equal(stripBase64DataPrefix('  YWJj  '), 'YWJj');
});

test('buildMultimodalInteractionInput composes image, PDF, and code parts accurately', () => {
  const result = buildMultimodalInteractionInput('Bu ekranı ve kodu incele', [
    {
      id: '1',
      name: 'ui.png',
      mimeType: 'image/png',
      kind: 'image',
      sizeBytes: 1200,
      dataBase64: 'data:image/png;base64,AAAA',
    },
    {
      id: '2',
      name: 'plan.pdf',
      mimeType: 'application/pdf',
      kind: 'pdf',
      sizeBytes: 2400,
      dataBase64: 'BBBB',
    },
    {
      id: '3',
      name: 'app.ts',
      mimeType: 'text/plain',
      kind: 'text',
      sizeBytes: 300,
      textContent: 'export const x = 42;',
    },
  ]);

  assert.equal(result.imageCount, 1);
  assert.equal(result.pdfCount, 1);
  assert.equal(result.textAttachmentCount, 1);
  assert.ok(Array.isArray(result.input));
  assert.equal(result.input.length, 3);
  assert.equal(result.input[0].type, 'image');
  assert.equal(result.input[1].type, 'document');
  assert.equal(result.input[2].type, 'text');
  assert.ok(
    result.input[2].type === 'text' && result.input[2].text.includes('export const x = 42;')
  );
});

test('formatAttachmentSize formats bytes, KB, and MB cleanly', () => {
  assert.equal(formatAttachmentSize(512), '512 B');
  assert.equal(formatAttachmentSize(2048), '2.0 KB');
  assert.equal(formatAttachmentSize(2 * 1024 * 1024), '2.0 MB');
});
