// Solar Sandbox 2D — import / export of .solarbox files in the browser.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { FILE_EXTENSION } from './format.js';

/** Offer a file to the user: share sheet on phones when available, else a download. */
export async function exportFile(text, fileName, { preferShare = false } = {}) {
  const blob = new Blob([text], { type: 'application/json' });
  if (preferShare && typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const file = new File([blob], fileName, { type: 'application/json' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName });
        return 'shared';
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

/** Ask the user to pick a file; resolves with its text (or null if cancelled). */
export function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `${FILE_EXTENSION},.json,application/json,text/plain`;
    input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return resolve(null);
      if (file.size > 5 * 1024 * 1024) return resolve({ error: 'File is too large.' });
      try {
        resolve({ name: file.name, text: await file.text() });
      } catch {
        resolve({ error: 'Could not read the file.' });
      }
    });
    document.body.append(input);
    input.click();
  });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
