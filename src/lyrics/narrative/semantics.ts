/**
 * Lightweight, local lyric understanding for the narrative engine.
 * It is deliberately deterministic and lexicon based: no network call and no
 * generated imagery. Each line gets a mood (valence), a small set of motifs and
 * an optional speaker, so the overlay can pick coherent shapes and colours.
 */

export type LyricMotif =
  | "love"
  | "storm"
  | "haunted"
  | "battle"
  | "rain"
  | "night"
  | "fire"
  | "ocean"
  | "city"
  | "flight"
  | "celebration"
  | "none";

export type LyricMood = "uplifting" | "dark" | "neutral";

export interface LyricScenePlan {
  index: number;
  rawText: string;
  /** Text to display for the line (an explicit "Name:" label is removed). */
  displayText: string;
  mood: LyricMood;
  /** -1 (negative) .. +1 (positive). */
  valence: number;
  motif: LyricMotif;
  /** 0..1, how strongly the motif is grounded in this line. */
  motifStrength: number;
  /** True when the motif is carried over with reduced strength from a prior line. */
  inheritedMotif: boolean;
  speaker: string | null;
  /** 0 = left figure, 1 = right figure, -1 = no figure. */
  speakerIndex: -1 | 0 | 1;
  dialogue: boolean;
  explicitLabel: boolean;
}

const POSITIVE: Record<string, number> = {
  love: 2.4, loved: 2.4, loving: 2.2, adore: 2.6, beloved: 2.4, joy: 2.6, joyful: 2.6, happy: 2.2, happiness: 2.4,
  smile: 1.8, smiles: 1.8, smiling: 1.8, laugh: 2.0, laughing: 2.0, bright: 1.6, brighter: 1.8, shine: 1.8,
  shining: 1.8, sun: 1.2, sunshine: 2.2, golden: 1.6, gold: 1.2, sweet: 1.6, sweeter: 1.8, hope: 2.0,
  hopeful: 2.2, dream: 1.0, dreams: 1.2, dreaming: 1.2, free: 1.6, freedom: 2.0, fly: 1.2, flying: 1.4, alive: 1.8,
  celebrate: 2.4, celebration: 2.4, dancing: 1.8, dance: 1.4, party: 2.0, champagne: 1.8, confetti: 2.0, cheer: 2.2,
  wonderful: 2.2, beautiful: 2.2, best: 1.6, better: 1.4, good: 1.2, great: 1.8, warm: 1.4, warmer: 1.6, peace: 2.0,
  peaceful: 2.0, calm: 1.2, home: 0.6, heaven: 2.0, paradise: 2.4, win: 1.8, winning: 2.0, strong: 1.2, stronger: 1.6,
  brave: 1.6, thank: 1.4, thanks: 1.4, forever: 0.8, together: 1.4, melody: 1.2, sing: 1.0, singing: 1.2,
};

const NEGATIVE: Record<string, number> = {
  hate: 2.8, hated: 2.8, hatred: 2.8, angry: 2.4, anger: 2.4, rage: 2.8, furious: 2.6, fury: 2.4, mad: 1.8,
  sad: 2.2, sadness: 2.4, cry: 2.0, crying: 2.2, cried: 2.0, tears: 2.0, tear: 1.6, pain: 2.2, painful: 2.4,
  hurt: 2.0, hurting: 2.2, broken: 2.2, break: 1.2, breaking: 1.8, heartbreak: 2.8, lonely: 2.4, alone: 1.4,
  lost: 1.8, losing: 1.8, lose: 1.6, fear: 2.2, afraid: 2.0, scared: 2.2, scare: 1.6, dark: 1.2, darker: 1.6,
  darkness: 1.8, dead: 2.2, death: 2.2, die: 2.0, dying: 2.2, gone: 1.6, goodbye: 1.8, farewell: 1.6, never: 0.6,
  storm: 1.8, thunder: 1.8, lightning: 1.4, haunted: 1.8, ghost: 1.8, ghostly: 2.0, eerie: 1.8, spooky: 2.0,
  shadow: 1.2, shadows: 1.4, war: 2.2, battle: 1.6, fight: 1.4, fighting: 1.8, clash: 1.6, enemy: 2.2, enemies: 2.2,
  danger: 2.0, dangerous: 2.0, lie: 1.4, lies: 1.8, liar: 2.2, cheat: 2.0, cheating: 2.2, betrayal: 2.6, betray: 2.4,
  sorry: 1.0, blame: 1.6, shame: 1.8, guilty: 1.8, empty: 1.6, emptiness: 2.0, cold: 1.0, colder: 1.4, sick: 1.6,
  tired: 1.4, weak: 1.2, fail: 1.8, failed: 2.0, failure: 2.2, drown: 1.8, drowning: 2.0, burn: 0.8, burning: 1.0,
  scream: 1.6, screaming: 1.8, curse: 1.8, cursed: 2.0, hell: 1.8, miseries: 2.0, misery: 2.4, trouble: 1.4,
};

const NEGATORS = new Set(["not", "no", "never", "dont", "don't", "cant", "can't", "wont", "won't", "isnt", "isn't", "arent", "aren't", "aint", "ain't", "without", "hardly"]);

const MOTIF_WORDS: Array<{ motif: LyricMotif; words: string[] }> = [
  { motif: "love", words: ["love", "loved", "loving", "lover", "heart", "hearts", "kiss", "kisses", "darling", "sweetheart", "romance", "romantic", "valentine", "adore", "beloved", "embrace", "hug", "hugs", "baby"] },
  { motif: "storm", words: ["storm", "storms", "stormy", "thunder", "lightning", "tempest", "fury", "furious", "rage", "angry", "anger", "clouds", "hurricane", "cyclone"] },
  { motif: "haunted", words: ["haunted", "haunt", "ghost", "ghosts", "ghostly", "phantom", "spooky", "eerie", "creak", "creaking", "séance", "seance", "halloween", "poltergeist", "cellar", "attic"] },
  { motif: "battle", words: ["battle", "battles", "fight", "fighting", "fought", "war", "warrior", "warriors", "sword", "swords", "clash", "clashing", "army", "soldier", "soldiers", "shield", "spear", "combat"] },
  { motif: "rain", words: ["rain", "raining", "rainy", "pouring", "drizzle", "umbrella", "tears", "crying", "cry", "weeping", "weep"] },
  { motif: "night", words: ["night", "midnight", "tonight", "star", "stars", "starry", "moon", "moonlight", "dream", "dreams", "dreaming", "constellation", "twilight", "silhouette"] },
  { motif: "fire", words: ["fire", "fires", "burn", "burning", "burned", "burnt", "flame", "flames", "ablaze", "ember", "embers", "inferno", "spark", "sparks"] },
  { motif: "ocean", words: ["ocean", "oceans", "sea", "seas", "wave", "waves", "tide", "tides", "shore", "sail", "sailing", "river", "rivers", "drift", "drowning", "drown", "mermaid", "harbor", "island"] },
  { motif: "city", words: ["city", "cities", "street", "streets", "neon", "traffic", "skyline", "downtown", "subway", "boulevard", "avenue", "rooftop", "skyscraper", "skyscrapers"] },
  { motif: "flight", words: ["fly", "flying", "flew", "flight", "wing", "wings", "bird", "birds", "soar", "soaring", "sky", "skies", "above", "feather", "feathers"] },
  { motif: "celebration", words: ["party", "parties", "dance", "dancing", "danced", "celebrate", "celebration", "champagne", "confetti", "cheer", "cheers", "festival", "carnival", "fireworks", "toast"] },
];

const MOTIF_STRENGTH: Record<LyricMotif, number> = {
  love: 0.86, storm: 0.9, haunted: 0.94, battle: 0.94, rain: 0.82, night: 0.84, fire: 0.88,
  ocean: 0.86, city: 0.84, flight: 0.86, celebration: 0.9, none: 0,
};

interface LabelParts {
  speaker: string;
  body: string;
  explicit: boolean;
}

function parseLabel(text: string): LabelParts | null {
  // "Name: words", "[Name] words" or "(Name) words". Labels cannot contain digits,
  // so times and numbered section tags are not treated as speakers.
  const m = text.match(/^\s*(?:\[([A-Za-z][A-Za-z ._'&-]{0,19})\]|\(([A-Za-z][A-Za-z ._'&-]{0,19})\)|([A-Za-z][A-Za-z ._'&-]{0,19})\s*:)\s*(.+)$/);
  if (!m) return null;
  const speaker = (m[1] ?? m[2] ?? m[3] ?? "").trim();
  const body = (m[4] ?? "").trim();
  if (!speaker || !body) return null;
  return { speaker, body, explicit: true };
}

function isWrappedQuote(text: string): boolean {
  const t = text.trim();
  return (t.startsWith('"') && t.endsWith('"') && t.length > 2) || (t.startsWith("“") && t.endsWith("”") && t.length > 2) || (t.startsWith("«") && t.endsWith("»") && t.length > 2);
}

function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[’]/g, "'").match(/[a-zà-ÿ']+/g) ?? [];
}

function sentimentOf(text: string): { valence: number; mood: LyricMood } {
  const tokens = tokenize(text);
  let sum = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const pos = POSITIVE[token];
    const neg = NEGATIVE[token];
    if (pos === undefined && neg === undefined) continue;
    const prev1 = i > 0 ? tokens[i - 1] : "";
    const prev2 = i > 1 ? tokens[i - 2] : "";
    const negated = NEGATORS.has(prev1) || NEGATORS.has(prev2);
    const value = (pos ?? 0) - (neg ?? 0);
    sum += negated ? -value * 0.85 : value;
  }
  const valence = Math.max(-1, Math.min(1, sum / 3.2));
  const mood: LyricMood = valence >= 0.16 ? "uplifting" : valence <= -0.16 ? "dark" : "neutral";
  return { valence, mood };
}

function primaryMotif(text: string): LyricMotif {
  const tokens = tokenize(text);
  let best: LyricMotif = "none";
  let bestScore = 0;
  for (const group of MOTIF_WORDS) {
    let score = 0;
    for (const token of tokens) {
      if (group.words.includes(token)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = group.motif;
    }
  }
  return best;
}

/**
 * Analyse all lyric lines together. The whole-song pass is needed to know
 * whether speaker labels or quoted lines form a conversation, and to carry a
 * motif softly into an adjoining line when that line has no motif of its own.
 */
export function analyzeLyrics(rawLines: string[]): LyricScenePlan[] {
  const parsed = rawLines.map((raw) => {
    const label = parseLabel(raw);
    const text = raw.trim();
    return {
      rawText: raw,
      displayText: label ? label.body : text,
      explicitSpeaker: label?.speaker ?? null,
      explicitLabel: !!label,
      quoted: !label && isWrappedQuote(text),
    };
  });

  const explicitNames: string[] = [];
  let quotedCount = 0;
  for (const p of parsed) {
    if (p.explicitSpeaker && !explicitNames.includes(p.explicitSpeaker)) explicitNames.push(p.explicitSpeaker);
    if (p.quoted) quotedCount += 1;
  }
  const hasDialogue = explicitNames.length >= 2 || quotedCount >= 2;

  let quotedOrdinal = 0;
  const plans: LyricScenePlan[] = [];
  for (let index = 0; index < parsed.length; index++) {
    const p = parsed[index];
    const sentiment = sentimentOf(p.displayText);
    const directMotif = primaryMotif(p.displayText);
    let motif = directMotif;
    let motifStrength = directMotif === "none" ? 0 : MOTIF_STRENGTH[directMotif];
    let inheritedMotif = false;
    if (directMotif === "none" && plans.length > 0) {
      const prev = plans[plans.length - 1];
      if (prev.motif !== "none" && !prev.inheritedMotif && prev.motifStrength > 0.35) {
        motif = prev.motif;
        motifStrength = Math.max(0.3, prev.motifStrength * 0.45);
        inheritedMotif = true;
      }
    }

    let speaker: string | null = null;
    let speakerIndex: -1 | 0 | 1 = -1;
    if (p.explicitSpeaker) {
      speaker = p.explicitSpeaker;
      speakerIndex = (explicitNames.indexOf(p.explicitSpeaker) % 2) as 0 | 1;
    } else if (quotedCount >= 2 && p.quoted) {
      const side = (quotedOrdinal % 2) as 0 | 1;
      speaker = side === 0 ? "Voice A" : "Voice B";
      speakerIndex = side;
      quotedOrdinal += 1;
    }

    plans.push({
      index,
      rawText: p.rawText,
      displayText: p.displayText,
      mood: sentiment.mood,
      valence: sentiment.valence,
      motif,
      motifStrength,
      inheritedMotif,
      speaker,
      speakerIndex,
      dialogue: hasDialogue,
      explicitLabel: p.explicitLabel,
    });
  }
  return plans;
}

export function analyzeLine(rawText: string, index = 0, allRawLines?: string[]): LyricScenePlan {
  const lines = allRawLines ?? [rawText];
  const plans = analyzeLyrics(lines);
  return plans[Math.min(Math.max(0, index), plans.length - 1)];
}
