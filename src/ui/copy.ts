export const COPIED = 'Copied';

/** Copies a text, and says how it went. */
export async function copyText(text: string): Promise<string> {
  try {
    await navigator.clipboard.writeText(text);
    return COPIED;
  } catch {
    return 'The browser did not allow it';
  }
}
