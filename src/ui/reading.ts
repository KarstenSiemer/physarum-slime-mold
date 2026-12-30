/** The time to read a text on the screen, in ms: about 3.3 words per second, and `least` at least. */
export const readingMs = (text: string, least: number) => Math.max(least, text.split(' ').length * 300);
