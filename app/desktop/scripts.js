// What the shell has to know about a script from pages/index.js before running it.
// Selectors and search text taken from web pages travel inside these scripts, so a name found anywhere in
// the source proves nothing. Match the line that calls the function: JSON never contains a real newline.
const runs = (names) => new RegExp(`\\nreturn \\((?:async )?function (?:${names})\\(`);
const KEYS = runs('zapPage|readerPage');   // they listen for Escape: the page needs the keyboard first
// Chromium only grants picture in picture to a user gesture. No other script gets one, because a gesture also
// lets the page autoplay, download without asking and go full screen.
const GESTURE = runs('pipPage');

export const wantsKeys = (source) => KEYS.test(source);
export const needsGesture = (source) => GESTURE.test(source);
