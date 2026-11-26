// Text fragments (#:~:text=…): a link that opens a web page scrolled to the quoted words, highlighted.
// Chrome, Edge, Safari 16.1+ and Firefox 131+ follow them; older browsers just open the page.
// Short quotes are matched whole. Longer ones by their first six and last four words (textStart,textEnd),
// so the link stays short and still highlights the whole quote. tools/make-ato-check.mjs checks each one
// against the live page: the browser matches the words exactly (apostrophe style included).
export const START_WORDS = 6;
export const END_WORDS = 4;

// '-', ',' and '&' have a meaning inside a text directive, so they're escaped as well.
const enc = (s) => encodeURIComponent(s).replace(/-/g, '%2D');

export function fragmentParts(quote) {
  const words = quote.trim().split(/\s+/);
  if (words.length <= START_WORDS + END_WORDS) return { start: words.join(' '), end: null };
  return { start: words.slice(0, START_WORDS).join(' '), end: words.slice(-END_WORDS).join(' ') };
}

export function textFragment(quote) {
  const { start, end } = fragmentParts(quote);
  return enc(start) + (end ? ',' + enc(end) : '');
}
