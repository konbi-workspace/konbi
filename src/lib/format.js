/** "10/12 14:05" in the reader's own order. */
export function when(seconds, locale) {
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(seconds * 1000));
}
