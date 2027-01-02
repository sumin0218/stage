// The object particle after a word: 을 after a final consonant, 를 after a vowel. A word that does not end
// in a Hangul syllable, such as a name in Latin letters, takes 을(를).
export function objectParticle(word: string): string {
  const last = Array.from(word.trim()).at(-1)?.codePointAt(0);
  if (last === undefined || last < 0xac00 || last > 0xd7a3) return "을(를)";
  return (last - 0xac00) % 28 === 0 ? "를" : "을";
}
