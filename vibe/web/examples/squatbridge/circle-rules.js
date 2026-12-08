const CIRCLE_KEYWORD_RULES = [
  {
    circle: "hackers",
    terms: [
      "hacker",
      "hackerspace",
      "hacklab",
      "hack the planet",
      "python",
      "rust",
      "linux",
      "software",
      "hardware",
      "meshcore",
      "machine learning",
      "computer",
      "programming",
      "cryptosprechstunde",
    ],
  },
  {
    circle: "cypherpunks",
    terms: ["crypto", "cryptography", "encryption", "privacy", "surveillance", "digital security"],
  },
  {
    circle: "musicians",
    terms: [
      "music/concert",
      "concert",
      "music",
      "choir",
      "open mic",
      "jam session",
      "jamsession",
      "orchestra",
      "song",
      "strijdliederenkoor",
    ],
  },
  { circle: "punks", terms: ["punk", "hardcore", "crust", "dbeat", "ska", "metal"] },
  { circle: "ravers", terms: ["rave", "techno", "tehno", "electro", "elektro", "dj", "party"] },
  { circle: "dancers", terms: ["dance", "dancing", "tango", "salsa", "contact improvisation"] },
  { circle: "veg", terms: ["vegan", "vegetarian", "vegetarisch", "voku", "vokü", "kufa", "küfa"] },
  { circle: "cooking", terms: ["food", "kitchen", "cooking", "dinner", "lunch", "meal", "eetcafe", "eetcafé"] },
  { circle: "foodsharing", terms: ["foodsharing", "food sharing", "free food", "volxküche", "volxkuche"] },
  {
    circle: "books",
    terms: ["book", "library", "infoshop", "info shop", "bookfair", "reading group", "lesekreis", "zine"],
  },
  {
    circle: "artists",
    terms: [
      "exhibition",
      "artist",
      "drawing",
      "painting",
      "gallery",
      "performance art",
      "artivism",
      "diy workshop",
    ],
  },
  { circle: "filmmakers", terms: ["film", "cinema", "movie", "screening", "documentary"] },
  { circle: "lgbtq", terms: ["queer", "qtbipoc", "lgbt", "transgender", "dyke", "drag"] },
  { circle: "feminists", terms: ["feminist", "feminism", "flinta", "flti", "women", "dyke march"] },
  { circle: "yoga", terms: ["yoga", "somatics", "acupuncture", "cupping"] },
  { circle: "spirituals", terms: ["meditation", "mindfulness", "ritual", "healing", "wellness"] },
  {
    circle: "activists",
    terms: [
      "action/protest/camp",
      "protest",
      "demo",
      "solidarity",
      "solidarisch",
      "antifa",
      "anti-fascist",
      "antifascist",
      "palestine",
      "gentrification",
      "mieten",
      "rent strike",
      "climate",
      "refugee",
      "mutual aid",
      "court case",
      "prisoner",
      "political prisoner",
    ],
  },
  { circle: "anarchists", terms: ["anarchist", "anarchism", "anarcha", "anarcho", "anti-authoritarian"] },
  { circle: "families", terms: ["children", "children's activity", "kids", "family", "kinder"] },
  { circle: "cyclists", terms: ["bike", "bicycle", "cycling", "fiets"] },
  { circle: "runners", terms: ["running", "runner"] },
  { circle: "skateboarders", terms: ["skate", "skateboard"] },
  { circle: "gardeners", terms: ["garden", "gardening", "permaculture"] },
  { circle: "ecoliving", terms: ["ecology", "ecological", "climate", "sustainability", "degrowth"] },
  {
    circle: "zerowasters",
    terms: ["zero waste", "repair cafe", "repair café", "swap", "tausch", "free shop", "free market"],
  },
  { circle: "dumpsterdivers", terms: ["dumpster", "freegan"] },
  { circle: "circus", terms: ["circus", "acrobatics"] },
  { circle: "jugglers", terms: ["juggling", "juggler"] },
  { circle: "acroyoga", terms: ["acroyoga", "acro yoga"] },
  { circle: "slackline", terms: ["slackline"] },
  { circle: "climbers", terms: ["climbing", "climber"] },
  { circle: "hikers", terms: ["hiking", "hike", "walk"] },
  { circle: "sailors", terms: ["sailing", "sailboat"] },
  { circle: "photographers", terms: ["photo", "photography"] },
  { circle: "volunteers", terms: ["volunteer", "volunteering"] },
];

function normalizeMatchText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function eventTextMatchesTerm(text, term) {
  const normalizedTerm = normalizeMatchText(term).trim();
  if (!normalizedTerm) return false;
  if (/^[a-z0-9]+$/.test(normalizedTerm)) {
    return new RegExp("(^|[^a-z0-9])" + escapeRegExp(normalizedTerm) + "([^a-z0-9]|$)").test(text);
  }
  return text.includes(normalizedTerm);
}

export function circleEvidence(fields, venues) {
  const text = normalizeMatchText(fields.join(" "));
  const matches = [];
  for (const { circle, terms } of CIRCLE_KEYWORD_RULES) {
    const term = terms.find((term) => eventTextMatchesTerm(text, term));
    if (term) matches.push({ circle, term });
  }
  if (venues.some((venue) => venue.squat === "squat")) {
    matches.push({ circle: "squatters", term: "venue.squat=squat" });
  }
  return matches;
}

export { normalizeMatchText };
