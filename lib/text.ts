// Used by the server and the browser.

/** Lower-case words separated by single spaces. Marks (\p{M}) are kept because Hindi vowels need them. */
export const normalize = (text: string) =>
  text.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).join(" ");

/** Whole words only: "tool" doesn't match "toolset". Both arguments must be normalized. */
export const hasPhrase = (text: string, phrase: string) => phrase !== "" && ` ${text} `.includes(` ${phrase} `);

export const bytes = (text: string) => new TextEncoder().encode(text).length;

/** Meta's limits, plus a few of our own to keep things sensible. */
export const LIMITS = {
  name: 80,
  keywords: 20,
  keyword: 50,
  buttonText: 640, // characters in a message that has a button
  label: 19, // Meta says under 20
  card: 80, // characters in each of a picture card's two lines
  textBytes: 1000, // a message without a button
  firstBytes: 960, // leaves room for "Reply YES" if Instagram refuses the button
  replies: 5,
  reply: 300,
  url: 2000,
  links: 3, // buttons in one message
  firstLinks: 2, // the first DM's third button is the one that sends the content
};
