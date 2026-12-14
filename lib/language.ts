/**
 * Detector de idioma heurístico (sem dependências), calibrado para o
 * pipeline de tradução: o objetivo é pegar parágrafos que voltaram do
 * modelo ainda em inglês (ou outra língua) antes de publicar.
 * Não é um classificador geral — é uma trava de qualidade pt-BR.
 */

export type DetectedLanguage = "pt" | "en" | "es" | "fr" | "de" | "it" | "unknown";

export interface LanguageResult {
  lang: DetectedLanguage;
  /** 0..1 — proporção dos acertos de stopwords do idioma vencedor. */
  confidence: number;
  scores: Record<string, number>;
}

const STOPWORDS: Record<Exclude<DetectedLanguage, "unknown">, string[]> = {
  pt: [
    "de", "a", "o", "que", "e", "do", "da", "em", "um", "para", "é", "com",
    "não", "uma", "os", "no", "se", "na", "por", "mais", "as", "dos", "como",
    "mas", "foi", "ao", "ele", "das", "tem", "à", "seu", "sua", "ou", "ser",
    "quando", "muito", "há", "nos", "já", "está", "eu", "também", "só",
    "pelo", "pela", "até", "isso", "ela", "entre", "era", "depois", "sem",
    "mesmo", "aos", "ter", "seus", "quem", "nas", "me", "esse", "eles",
    "estão", "você", "tinha", "foram", "essa", "num", "nem", "suas", "meu",
    "às", "minha", "têm", "numa", "pelos", "elas", "havia", "seja", "qual",
    "será", "nós", "tenho", "lhe", "deles", "essas", "esses", "pelas",
    "este", "fosse", "dele", "tu", "te", "vocês", "vos", "lhes", "meus",
    "minhas", "teu", "tua", "teus", "tuas", "nosso", "nossa", "nossos",
    "nossas", "dela", "delas", "esta", "estes", "estas", "aquele", "aquela",
    "aqueles", "aquelas", "isto", "aquilo", "estou", "está", "estamos",
    "estão", "estive", "esteve", "estivemos", "estiveram", "estava",
    "estávamos", "estavam", "estivera", "esteja", "estejamos", "estejam",
    "olhos", "disse", "olhou", "coração", "então", "ainda", "sobre",
  ],
  en: [
    "the", "of", "and", "a", "to", "in", "is", "you", "that", "it", "he",
    "was", "for", "on", "are", "as", "with", "his", "they", "i", "at", "be",
    "this", "have", "from", "or", "one", "had", "by", "word", "but", "what",
    "some", "we", "can", "out", "other", "were", "all", "there", "when",
    "up", "use", "your", "how", "said", "an", "each", "she", "which",
    "their", "will", "how", "if", "will", "way", "many", "then", "them",
    "would", "write", "like", "so", "these", "her", "long", "make", "thing",
    "see", "him", "two", "more", "day", "could", "go", "come", "did",
    "number", "sound", "no", "most", "people", "my", "over", "know",
    "water", "than", "call", "first", "who", "may", "down", "side", "been",
    "now", "find", "any", "new", "work", "part", "take", "get", "place",
    "made", "live", "where", "after", "back", "little", "only", "round",
    "man", "year", "came", "show", "every", "good", "me", "give", "our",
    "under", "name", "very", "through", "just", "form", "sentence", "great",
    "think", "say", "help", "low", "line", "differ", "turn", "cause",
    "much", "mean", "before", "move", "right", "boy", "old", "too", "same",
    "tell", "does", "set", "three", "want", "air", "well", "also", "play",
    "small", "end", "put", "home", "read", "hand", "port", "large", "spell",
    "add", "even", "land", "here", "must", "big", "high", "such", "follow",
    "act", "why", "ask", "men", "change", "went", "light", "kind", "off",
    "need", "house", "picture", "try", "us", "again", "animal", "point",
    "mother", "world", "near", "build", "self", "earth", "father", "head",
    "stand", "own", "page", "should", "country", "found", "answer",
    "school", "grow", "study", "still", "learn", "plant", "cover", "food",
    "sun", "four", "between", "state", "keep", "eye", "never", "last",
    "let", "thought", "city", "tree", "cross", "farm", "hard", "start",
    "might", "story", "saw", "far", "sea", "draw", "left", "late", "run",
    "don't", "while", "press", "close", "night", "real", "life", "few",
    "north", "open", "seem", "together", "next", "white", "children",
    "begin", "got", "walk", "example", "ease", "paper", "group", "always",
    "music", "those", "both", "mark", "often", "letter", "until", "mile",
    "river", "car", "feet", "care", "second", "book", "carry", "took",
    "science", "eat", "room", "friend", "began", "idea", "fish", "mountain",
    "stop", "once", "base", "hear", "horse", "cut", "sure", "watch",
    "color", "face", "wood", "main", "enough", "plain", "girl", "usual",
    "young", "ready", "above", "ever", "red", "list", "though", "feel",
    "talk", "bird", "soon", "body", "dog", "family", "direct", "pose",
    "leave", "song", "measure", "door", "product", "black", "short",
    "numeral", "class", "wind", "question", "happen", "complete", "ship",
    "area", "half", "rock", "order", "fire", "south", "problem", "piece",
    "told", "knew", "pass", "since", "top", "whole", "king", "space",
    "heard", "best", "hour", "better", "true", "during", "hundred", "five",
    "remember", "step", "early", "hold", "west", "ground", "interest",
    "reach", "fast", "verb", "sing", "listen", "six", "table", "travel",
    "less", "morning", "ten", "simple", "several", "vowel", "toward", "war",
    "lay", "against", "pattern", "slow", "center", "love", "person",
    "money", "serve", "appear", "road", "map", "rain", "rule", "govern",
    "pull", "cold", "notice", "voice", "unit", "power", "town", "fine",
    "certain", "fly", "fall", "lead", "cry", "dark", "machine", "note",
    "wait", "plan", "figure", "star", "box", "noun", "field", "rest",
    "correct", "able", "pound", "done", "beauty", "drive", "stood",
    "contain", "front", "teach", "week", "final", "gave", "green", "oh",
    "quick", "develop", "ocean", "warm", "free", "minute", "strong",
    "special", "mind", "behind", "clear", "tail", "produce", "fact",
    "street", "inch", "multiply", "nothing", "course", "stay", "wheel",
    "full", "force", "blue", "object", "decide", "surface", "deep",
    "moon", "island", "foot", "system", "busy", "test", "record", "boat",
    "common", "gold", "possible", "plane", "stead", "dry", "wonder",
    "laugh", "thousand", "ago", "ran", "check", "game", "shape", "equate",
    "hot", "miss", "brought", "heat", "snow", "tire", "bring", "yes",
    "distant", "fill", "east", "paint", "language", "among", "grand",
    "ball", "yet", "wave", "drop", "heart", "am", "present", "heavy",
    "dance", "engine", "position", "arm", "wide", "sail", "material",
    "size", "vary", "settle", "speak", "weight", "general", "ice",
    "matter", "circle", "pair", "include", "divide", "syllable", "felt",
    "perhaps", "pick", "sudden", "count", "square", "reason", "length",
    "represent", "art", "subject", "region", "energy", "hunt", "probable",
    "bed", "brother", "egg", "ride", "cell", "believe", "fraction",
    "forest", "sit", "race", "window", "store", "summer", "train",
    "sleep", "prove", "lone", "leg", "exercise", "wall", "catch", "mount",
    "wish", "sky", "board", "joy", "winter", "sat", "written", "wild",
    "instrument", "kept", "glass", "grass", "cow", "job", "edge", "sign",
    "visit", "past", "soft", "fun", "bright", "gas", "weather", "month",
    "million", "bear", "finish", "happy", "hope", "flower", "clothe",
    "strange", "gone", "jump", "baby", "eight", "village", "meet", "root",
    "buy", "raise", "solve", "metal", "whether", "push", "seven",
    "paragraph", "third", "shall", "held", "hair", "describe", "cook",
    "floor", "either", "result", "burn", "hill", "safe", "cat", "century",
    "consider", "type", "law", "bit", "coast", "copy", "phrase", "silent",
    "tall", "sand", "soil", "roll", "temperature", "finger", "industry",
    "value", "fight", "lie", "beat", "excite", "natural", "view", "sense",
    "ear", "else", "quite", "broke", "case", "middle", "kill", "son",
    "lake", "moment", "scale", "loud", "spring", "observe", "child",
    "straight", "consonant", "nation", "dictionary", "milk", "speed",
    "method", "organ", "pay", "age", "section", "dress", "cloud",
    "surprise", "quiet", "stone", "tiny", "climb", "cool", "design",
    "poor", "lot", "experiment", "bottom", "key", "iron", "single",
    "stick", "flat", "twenty", "skin", "smile", "crease", "hole", "trade",
    "melody", "trip", "office", "receive", "row", "mouth", "exact",
    "symbol", "die", "least", "trouble", "shout", "except", "wrote",
    "seed", "tone", "join", "suggest", "clean", "break", "lady", "yard",
    "rise", "bad", "blow", "oil", "blood", "touch", "grew", "cent", "mix",
    "team", "wire", "cost", "lost", "brown", "wear", "garden", "equal",
    "sent", "choose", "fell", "fit", "flow", "fair", "bank", "collect",
    "save", "control", "decimal", "ear", "else", "quite", "broke", "case",
    "eyes", "looked", "smiled", "nodded", "whispered", "asked", "replied",
    "thought", "felt", "knew", "saw", "heard", "stood", "sat", "walked",
    "turned", "opened", "closed", "took", "gave", "put", "held", "kept",
  ],
  es: [
    "de", "la", "que", "el", "en", "y", "a", "los", "del", "se", "las",
    "por", "un", "para", "con", "no", "una", "su", "al", "es", "lo", "como",
    "más", "pero", "sus", "le", "ya", "o", "este", "sí", "porque", "esta",
    "entre", "cuando", "muy", "sin", "sobre", "también", "me", "hasta",
    "hay", "donde", "quien", "desde", "todo", "nos", "durante", "todos",
    "uno", "les", "ni", "contra", "otros", "ese", "eso", "ante", "ellos",
    "e", "esto", "mí", "antes", "algunos", "qué", "unos", "yo", "otro",
    "otras", "otra", "él", "tanto", "esa", "estos", "mucho", "quienes",
    "nada", "muchos", "cual", "poco", "ella", "estar", "estas", "algunas",
    "algo", "nosotros", "mi", "mis", "tú", "te", "ti", "tu", "tus",
    "ellas", "nosotras", "vosotros", "vosotras", "os", "mío", "mía",
    "míos", "mías", "tuyo", "tuya", "tuyos", "tuyas", "suyo", "suya",
    "suyos", "suyas", "nuestro", "nuestra", "nuestros", "nuestras",
    "vuestro", "vuestra", "vuestros", "vuestras", "esos", "esas",
    "estoy", "estás", "está", "estamos", "estáis", "están", "esté",
    "estés", "estemos", "estéis", "estén", "estaré", "estarás", "estará",
    "estaremos", "estaréis", "estarán", "ojos", "dijo", "miró", "corazón",
  ],
  fr: [
    "le", "la", "de", "des", "à", "et", "un", "une", "du", "est", "dans",
    "que", "qui", "pour", "pas", "plus", "par", "au", "sur", "il", "ne",
    "se", "ce", "en", "aux", "avec", "je", "tu", "nous", "vous", "ils",
    "elle", "elles", "être", "avoir", "faire", "dit", "yeux", "alors",
  ],
  de: [
    "der", "die", "und", "in", "den", "von", "zu", "mit", "sich", "des",
    "auf", "für", "ist", "im", "dem", "nicht", "ein", "eine", "als", "auch",
    "es", "an", "werden", "aus", "er", "hat", "dass", "sie", "nach", "wird",
    "bei", "einer", "um", "am", "sind", "noch", "wie", "einem", "über",
    "einen", "so", "zum", "haben", "nur", "oder", "aber", "vor", "seiner",
    "bis", "mehr", "durch", "man", "sein", "war", "ich", "augen", "sagte",
  ],
  it: [
    "di", "che", "e", "la", "per", "un", "in", "con", "del", "sono", "le",
    "si", "dei", "a", "da", "lo", "come", "ma", "ne", "il", "gli", "anche",
    "se", "della", "ci", "nel", "non", "più", "era", "lui", "lei", "occhi",
    "disse", "cuore", "allora", "ancora",
  ],
};

const SETS = Object.fromEntries(
  Object.entries(STOPWORDS).map(([lang, words]) => [lang, new Set(words)]),
) as Record<Exclude<DetectedLanguage, "unknown">, Set<string>>;

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .match(/[a-zà-ÿ']+/gi)
    ?.map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean) ?? [];
}

export function detectLanguage(text: string): LanguageResult {
  const words = tokenize(text);
  const scores: Record<string, number> = {};
  let totalHits = 0;
  for (const [lang, set] of Object.entries(SETS)) {
    let hits = 0;
    for (const w of words) if (set.has(w)) hits++;
    // Acentos típicos do português reforçam o placar.
    if (lang === "pt") {
      const accents = (text.match(/[ãõçáéíóúâêôà]/gi) ?? []).length;
      hits += Math.min(accents, 10) * 0.5;
    }
    scores[lang] = hits;
    totalHits += hits;
  }
  let best: DetectedLanguage = "unknown";
  let bestScore = 0;
  for (const [lang, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestScore = score;
      best = lang as DetectedLanguage;
    }
  }
  if (bestScore === 0 || words.length === 0) {
    return { lang: "unknown", confidence: 0, scores };
  }
  return {
    lang: best,
    confidence: totalHits > 0 ? bestScore / totalHits : 0,
    scores,
  };
}

/**
 * Um parágrafo está "em português" para fins de publicação?
 * Textos muito curtos (nomes, "— Sim.", números) passam, para não
 * gerar retradução infinita de diálogos curtos legítimos.
 */
export function isPortugueseParagraph(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 25) return true;
  const words = tokenize(clean);
  if (words.length < 5) return true;
  const result = detectLanguage(clean);
  if (result.lang === "pt") return true;
  if (result.lang === "unknown") return true;
  // Só reprova com evidência razoável de outra língua.
  return result.confidence < 0.45;
}

export interface ParagraphCheck {
  index: number;
  text: string;
  ok: boolean;
  detected: DetectedLanguage;
}

export function checkParagraphs(text: string): ParagraphCheck[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p, index) => ({
      index,
      text: p,
      ok: isPortugueseParagraph(p),
      detected: detectLanguage(p).lang,
    }));
}

export function findNonPortugueseParagraphs(text: string): ParagraphCheck[] {
  return checkParagraphs(text).filter((p) => !p.ok);
}
