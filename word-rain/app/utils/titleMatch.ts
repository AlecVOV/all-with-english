/**
 * Whether what the user typed in the delete dialog names this lesson.
 * Lenient on what does not change meaning: surrounding/repeated spaces,
 * letter case, and Unicode composition (Vietnamese IMEs may send "ệ" either
 * precomposed or as e + combining marks). An empty title never matches.
 */
export function normalizeTitle(s: string): string {
  return s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
}

export function titleMatches(typed: string, title: string): boolean {
  const want = normalizeTitle(title);
  return want !== '' && normalizeTitle(typed) === want;
}
