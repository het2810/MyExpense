import { authorizedRequest } from './apiClient';
import { RECEIPT_PATHS } from './config';

/**
 * Receipt upload — docs/decisions/0020-receipt-upload-cloudinary-signed-direct.md
 * §1 and §10.
 *
 * Two steps, and only the first one talks to our API:
 *
 * 1. `POST /receipts/upload-signature` (bearer, empty body) returns
 *    `{ uploadUrl, publicId, params }`. The server picks the asset slot.
 * 2. The image goes **directly from the device to Cloudinary**: every entry
 *    of `params` posted verbatim as a form field, plus `file`, nothing else.
 *
 * **Our JWT must never travel to Cloudinary (ADR 0020 §10.2).** Step 2 uses
 * plain `fetch`, never `authorizedRequest`/`sendRequest`, and sets no
 * `Authorization` header. That mistake cannot be undone by a later fix.
 *
 * Only `public_id` is kept from Cloudinary's answer (§10.3). Nothing from
 * either response is logged: `params` holds a signature (§7).
 *
 * Layer rule (ADR 0016 §1): may import `apiClient` and `config`. Never React,
 * never a store.
 */

/** Cloudinary's host. The server's `uploadUrl` must point here. */
const CLOUDINARY_UPLOAD_PREFIX = 'https://api.cloudinary.com/';

/** A direct upload of a resized receipt; generous for a slow mobile network. */
const UPLOAD_TIMEOUT_MS = 60000;

/**
 * Thrown when Cloudinary refuses or never answers the upload. A signature
 * request failure is the normal `ApiError` from `authorizedRequest` instead.
 */
export class ReceiptUploadError extends Error {
  /** @param {'network' | 'rejected' | 'invalid'} reason What the UI may say. */
  constructor(message, reason = 'invalid') {
    super(message);
    this.name = 'ReceiptUploadError';
    this.reason = reason;
  }
}

/**
 * Uploads one picked image and returns the `receiptPublicId` to send on
 * `POST`/`PATCH /transactions`.
 *
 * @param {{ uri: string, type?: string, fileName?: string }} asset
 *   A `react-native-image-picker` asset.
 * @returns {Promise<string>} The server-issued `public_id`.
 * @throws {import('./apiError').ApiError | ReceiptUploadError}
 */
export async function uploadReceipt(asset) {
  const signature = await authorizedRequest(RECEIPT_PATHS.uploadSignature, { method: 'POST' });
  if (
    !signature ||
    typeof signature.uploadUrl !== 'string' ||
    !signature.uploadUrl.startsWith(CLOUDINARY_UPLOAD_PREFIX) ||
    typeof signature.publicId !== 'string' ||
    !signature.params ||
    typeof signature.params !== 'object'
  ) {
    throw new ReceiptUploadError('The upload-signature response did not match the contract.');
  }

  const form = new FormData();
  Object.entries(signature.params).forEach(([key, value]) => {
    form.append(key, String(value));
  });
  form.append('file', {
    uri: asset.uri,
    type: asset.type || 'image/jpeg',
    name: asset.fileName || 'receipt.jpg',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  let response;
  try {
    // No headers at all: fetch sets the multipart boundary itself, and no
    // Authorization header may ever be sent to Cloudinary.
    response = await fetch(signature.uploadUrl, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
  } catch (error) {
    throw new ReceiptUploadError(
      error?.name === 'AbortError' ? 'Receipt upload timed out.' : 'Receipt upload failed.',
      'network',
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    if (__DEV__) {
      // Status only — never the body (it can echo signed params).
      console.log(`[receipts] Cloudinary upload -> ${response.status}`);
    }
    throw new ReceiptUploadError('Cloudinary rejected the receipt upload.', 'rejected');
  }

  let uploaded;
  try {
    uploaded = await response.json();
  } catch {
    throw new ReceiptUploadError('Cloudinary returned an unreadable response.');
  }
  // The stored id must be the slot the server signed, or the claim check
  // rejects it anyway.
  if (uploaded?.public_id !== signature.publicId) {
    throw new ReceiptUploadError('Cloudinary stored the receipt under an unexpected id.');
  }
  return signature.publicId;
}
