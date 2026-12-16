/**
 * Sổ văn bản files through the private gateway (scripts/serve-production.mjs):
 * - /api/register/extract   read the fields on the server (văn thư); nothing stored
 * - /api/files/upload       staged private upload, purpose "register"
 * - /api/files/uploads/:t   settle the stage after the Convex mutation (POST keep / DELETE discard)
 * - /api/register/files/:id, /api/records/files/:id  authorized download (no storage URL reaches the browser)
 */
async function bearer(fetchAccessToken) {
  const token = await fetchAccessToken({ forceRefreshToken: false });
  if (!token) throw new Error('AUTH_REQUIRED');
  return token;
}

export const REGISTER_FILE_ACCEPT = '.pdf,.docx,.jpg,.jpeg,.png';
export const REGISTER_FILE_MAX = 20 * 1024 * 1024;

export async function extractRegisterFields(fetchAccessToken, file) {
  const response = await fetch('/api/register/extract', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await bearer(fetchAccessToken)}`,
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.fields) throw new Error(result?.error || `EXTRACT_FAILED:${response.status}`);
  return result;
}

export async function uploadRegisterFile(fetchAccessToken, file, purpose = 'register') {
  const response = await fetch('/api/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await bearer(fetchAccessToken)}`,
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
      'X-LVT-Upload-Purpose': purpose,
    },
    body: file,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.driveFileId || !result?.cleanupToken) throw new Error(result?.error || `UPLOAD_FAILED:${response.status}`);
  return result;
}

/** After the mutation: keep (committed) or discard the staged object. Failures here are logged only. */
export async function settleRegisterUpload(fetchAccessToken, cleanupToken, committed) {
  if (!cleanupToken) return;
  try {
    const response = await fetch(`/api/files/uploads/${encodeURIComponent(cleanupToken)}`, {
      method: committed ? 'POST' : 'DELETE',
      headers: { Authorization: `Bearer ${await bearer(fetchAccessToken)}` },
    });
    if (!response.ok && response.status !== 404) console.error('Register upload settlement failed', response.status);
  } catch (error) {
    console.error('Register upload settlement failed', error);
  }
}

export async function openRegisterFile(fetchAccessToken, entryId, fileName) {
  await openPrivateFile(fetchAccessToken, `/api/register/files/${encodeURIComponent(entryId)}`, fileName);
}

/** Hồ sơ công khai: minh chứng of a record. */
export async function openRecordFile(fetchAccessToken, recordId, fileName) {
  await openPrivateFile(fetchAccessToken, `/api/records/files/${encodeURIComponent(recordId)}`, fileName);
}

async function openPrivateFile(fetchAccessToken, path, fileName) {
  const response = await fetch(path, {
    headers: { Authorization: `Bearer ${await bearer(fetchAccessToken)}` },
  });
  if (!response.ok) throw new Error(`DOWNLOAD_FAILED:${response.status}`);
  const objectUrl = URL.createObjectURL(await response.blob());
  const anchor = window.document.createElement('a');
  anchor.href = objectUrl;
  anchor.target = '_blank';
  anchor.rel = 'noreferrer';
  anchor.download = fileName || '';
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}
