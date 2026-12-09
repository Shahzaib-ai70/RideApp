import assert from 'node:assert/strict';
import { test } from 'node:test';

const { createNativeFilePart } = await import('./driver-upload.ts');

test('native upload file parts retain their byte reader through FormData cloning', async () => {
  const bytes = new Uint8Array([37, 80, 68, 70, 45]);
  const part = createNativeFilePart(
    'file:///cache/cnic.pdf',
    async () => bytes,
    'cnic.pdf',
    'application/pdf',
  );

  const reactNativeFormDataPart = { ...part, headers: {}, fieldName: 'cnic' };
  assert.equal(reactNativeFormDataPart.name, 'cnic.pdf');
  assert.equal(reactNativeFormDataPart.type, 'application/pdf');
  assert.equal(Object.hasOwn(reactNativeFormDataPart, 'bytes'), true);
  assert.deepEqual(await reactNativeFormDataPart.bytes(), bytes);
});
