// Spots departments and categories in what a shopper types ("perfume for
// my mum", "black soap", "relaxer under 5000"), using the owner's live list
// (services/categories.js), so a category she adds is searchable at once.
//
// Each department and category is matched by phrases from its name ("Body
// wash & shower gel" → "body wash", "shower gel"), plural or singular, plus
// the everyday words below for the starter slugs. Slugs never change when
// the owner renames, so these stay attached.

const SYNONYMS = {
  // departments
  skincare: ["skin care", "skincare", "face", "facial"],
  bodycare: ["body care", "body", "bath", "shower"],
  haircare: ["hair care", "haircare", "hair", "scalp"],
  fragrance: ["fragrance", "perfume", "scent", "cologne", "smell nice"],
  wig: ["wig", "lace front", "frontal", "closure"],
  bridal: ["bridal", "bride", "wedding", "traditional marriage"],
  // starter categories
  "face-wash-cleansers": ["face wash", "facial wash", "cleanser", "facial cleanser"],
  toners: ["toner"],
  serums: ["serum"],
  "face-creams-moisturisers": ["face cream", "moisturiser", "moisturizer", "day cream", "night cream"],
  sunscreen: ["sunscreen", "sun screen", "sunblock", "sun block", "spf"],
  "face-masks": ["face mask", "facial mask", "clay mask", "sheet mask"],
  "spot-dark-mark-treatments": ["dark spot", "dark mark", "spot treatment", "hyperpigmentation", "blemish"],
  "body-wash-shower-gel": ["body wash", "shower gel", "bath gel"],
  "bar-soaps": ["soap", "bar soap", "black soap", "medicated soap"],
  "body-lotions-creams": ["body lotion", "body cream", "lotion"],
  "tube-creams": ["tube cream", "tube"],
  "body-oils": ["body oil"],
  "body-butters": ["body butter", "shea butter"],
  "body-scrubs": ["body scrub", "scrub", "exfoliator", "exfoliating"],
  shampoos: ["shampoo"],
  conditioners: ["conditioner", "leave in", "leave-in"],
  "hair-creams": ["hair cream", "hair food", "hair butter"],
  "hair-relaxers": ["relaxer", "perm", "texturizer"],
  "hair-oils": ["hair oil", "growth oil", "scalp oil"],
  "hair-treatments-masks": ["hair mask", "hair treatment", "deep conditioner", "protein treatment"],
  "styling-gels-edge-control": ["edge control", "hair gel", "styling gel", "gel", "mousse"],
  perfumes: ["perfume", "eau de parfum", "eau de toilette", "cologne", "fragrance oil"],
  "body-mists": ["body mist", "body spray", "body splash"],
  "deodorants-roll-ons": ["deodorant", "roll on", "roll-on", "antiperspirant"],
  "human-hair-wigs": ["human hair wig", "human hair"],
  "synthetic-wigs": ["synthetic wig", "synthetic"],
  "wig-care": ["wig care", "wig cap", "wig glue", "wig spray"],
};

// Single words too vague to mean one category on their own ("creams" in
// "Body lotions & creams" would catch every face cream).
const VAGUE = new Set(["cream", "creams", "oil", "oils", "lotion", "lotions", "care", "gel", "gels", "mask", "masks", "treatment", "treatments", "styling", "spot", "set", "sets", "kit", "kits"]);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "creams" → "cream", "accessories" → "accessory": the last word only.
function singular(phrase) {
  return phrase.replace(/(\w+)$/, (w) => {
    if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + "y";
    if (/(ss|sh|ch|x)es$/.test(w)) return w.slice(0, -2);
    if (/s$/.test(w) && !/ss$/.test(w) && w.length > 3) return w.slice(0, -1);
    return w;
  });
}

// Phrases a name stands for: "Styling (gels, edge control)" → "styling gels
// edge control" pieces, vague single words left out.
export function phrasesFromName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/\(|\)/g, ",")
    .split(/,|&|\/|\band\b/)
    .map((p) => p.replace(/[^a-z0-9' -]/g, " ").replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= 3 && !(VAGUE.has(p) || (!p.includes(" ") && VAGUE.has(singular(p)))));
}

// A regex for a phrase, plural or singular, on word boundaries.
const phraseRegex = (phrase) => {
  const base = singular(phrase.toLowerCase().trim());
  return new RegExp(`(^|[^a-z0-9])${escape(base)}(s|es)?(?=$|[^a-z0-9])`);
};

// tree: [{ slug, name, children: [{ slug, name }] }] (visible ones)
export function buildCategoryMatcher(tree = []) {
  const entries = [];
  const parentOf = {};
  const names = {};
  for (const dept of tree) {
    names[dept.slug] = dept.name;
    const deptPhrases = new Set([...phrasesFromName(dept.name), ...(SYNONYMS[dept.slug] || [])]);
    entries.push({ slug: dept.slug, kind: "department", regexes: [...deptPhrases].map(phraseRegex) });
    for (const c of dept.children || []) {
      parentOf[c.slug] = dept.slug;
      names[c.slug] = c.name;
      const phrases = new Set([...phrasesFromName(c.name), ...(SYNONYMS[c.slug] || [])]);
      entries.push({ slug: c.slug, kind: "category", regexes: [...phrases].map(phraseRegex) });
    }
  }

  // { departments: [...], subcategories: [...] } mentioned in `text`. A
  // category also brings its department.
  const match = (text) => {
    const q = ` ${String(text || "").toLowerCase()} `;
    const departments = new Set();
    const subcategories = new Set();
    for (const e of entries) {
      if (!e.regexes.some((rx) => rx.test(q))) continue;
      if (e.kind === "department") departments.add(e.slug);
      else {
        subcategories.add(e.slug);
        departments.add(parentOf[e.slug]);
      }
    }
    return { departments: [...departments], subcategories: [...subcategories] };
  };

  const label = (slug) => names[slug] || slug;
  return { match, parentOf, label, slugs: new Set(Object.keys(names)) };
}

// The list as the AI sees it: "bodycare (Body care): bar-soaps (Bar soaps), ..."
export function describeCategoriesForAI(tree = []) {
  return tree
    .map((d) => `${d.slug} (${d.name})${d.children?.length ? `: ${d.children.map((c) => `${c.slug} (${c.name})`).join(", ")}` : ""}`)
    .join("\n");
}
