/**
 * The text about a control, for a screen reader and for Tip.svelte, which draws it: `{@attach tip('Draw walls')}`. Never
 * a `title`, which no page can close (ADR 0139). Svelte does not know the attribute on a button, so this sets it.
 */
export const tip = (text: string) => (control: Element) => {
  control.setAttribute('aria-description', text);
};
