import { redirect } from 'next/navigation';

/**
 * Back to the list in the same round trip as the save (change 6, 1 Dec 2026).
 *
 * An Edit form that leaves its page after a successful save used to do it in
 * two trips: the action answered with its state — and, because it had called
 * revalidatePath, with a fresh render of the very form page being left — and
 * only then did the browser ask for the list page. Every Update Slab therefore
 * rendered two pages on the server and waited for two answers, one of them
 * thrown away at once.
 *
 * Now such a form sends `returnTo` (a hidden field) and the action, once
 * everything is saved, redirects there: Next renders the list page and sends
 * it back as the action's own answer. One trip, one render. Nothing is saved
 * differently — the redirect is the last line of a successful save, after
 * every check, write and revalidatePath; a refused or partly saved form gets
 * its state back exactly as before and stays on the page.
 *
 * A caller that sends no `returnTo` (the workflow check, any script) gets the
 * old answer, `savedAt` and all. Only a path inside Chromia is followed, so the
 * field cannot send anyone off the site.
 */
export const RETURN_TO_FIELD = 'returnTo';

export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const path = value.trim();
  if (!/^\/chromia(?:[/?#]|$)/.test(path)) return null;
  if (path.startsWith('//') || path.includes('\\') || /[\s\u0000-\u001f]/.test(path)) return null;
  return path;
}

/** Redirect to the form's `returnTo`, when it sent a valid one. Call only after a fully successful save. */
export function returnAfterSave(formData: FormData): void {
  const target = safeReturnPath(formData.get(RETURN_TO_FIELD));
  if (target) redirect(target);
}
