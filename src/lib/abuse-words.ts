/**
 * Abusive words that show a gentle "chats are monitored" notice in chat. Sending is never
 * blocked. English plus common Hindi and Hinglish terms, matched as whole words, any case.
 */
export const ABUSE_WORDS: readonly string[] = [
  // English
  "fuck", "fucking", "fucker", "shit", "bullshit", "bitch", "bastard", "asshole", "idiot", "stupid",
  "moron", "retard", "dick", "slut", "whore",
  // Hindi and Hinglish
  "chutiya", "chutiye", "madarchod", "behenchod", "bhenchod", "gandu", "gaandu", "harami",
  "kamina", "kamine", "kutta", "kutte", "kutti", "saala", "saale", "sala", "bakwas", "bewakoof",
  "ullu", "randi", "lavde", "lodu", "bhosdike", "jhatu", "tatti",
];

const PATTERN = new RegExp(`(^|[^\\p{L}\\p{N}])(${ABUSE_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu");

/** True when the text has one of the listed words as a whole word. */
export function hasAbusiveWord(text: string): boolean {
  return PATTERN.test(text);
}
