// What the fortune teller makes of a question. She works out what sort of question it is, and
// answers that sort: yes, no or not yet; one of the things you're choosing between; a time; a
// drink off the Tiki Bar; or, for anything else (and for a question only thought),
// something more general. Every answer is an honest roll of the dice: the wording of the
// question never leans on it. Nothing's sent anywhere and nothing's kept.

export type Kind = "yesno" | "choice" | "when" | "drink" | "general" | "care";
export type Reading = {
  kind: Kind;
  title: string; // what comes up in the ball: one phrase, and nothing under it
  sure?: number; // 1 to 5, for a yes, a no or a not yet: how brightly the ball burns
};

// The names of what's on the Tiki Bar (one bar, for everybody: src/pages/TikiBar/bar.ts), or null if she couldn't see
export type Bar = string[] | null;

export type Dice = () => number; // 0 up to 1, as Math.random

const pick = <T,>(from: readonly T[], dice: Dice): T => from[Math.min(from.length - 1, Math.floor(dice() * from.length))];

const AUX =
  "should|shall|will|would|can|could|do|does|did|am|is|are|was|were|have|has|had|may|might|must|shouldn't|won't|wouldn't|can't|couldn't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|haven't|hasn't|ain't";
const WHO = "i|we|you|he|she|it|they|this|that|there|my|our|your|his|her|their|the|a|an|any|anyone|anybody|someone|everyone";
const WH = "what|whats|what's|which|who|who's|whom|whose|where|where's|why|how|how's|when|when's";

// Straightens the question out: one line, plain apostrophes, no greeting in front
function tidy(question: string) {
  return question
    .replace(/[\u2018\u2019\u02bc`]/g, "'")
    .replace(/[\u201c\u201d"]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:(?:hey|hi|hello|ok|okay|so|um+|uh+|hm+|well|please|oh|tell me|madam|madame|fortune teller)\b[\s,.!]*)+/i, "")
    .trim();
}

// Somebody asking about ending or hurting themselves. Only when they plainly say so: most talk of
// dying is only talk, and gets a fortune like anything else
const IN_TROUBLE = new RegExp(
  [
    /\b(?:kill|killing|end|ending|hurt|hurting|harm|harming|cut|cutting|hang|hanging|shoot|shooting|drown|drowning|starve|starving) my ?self\b(?! (?:off|some|a |an |short|from laughing|laughing|up a|down a))/,
    /\b(?:suicide|suicidal|self[- ]?harm(?:ing)?)\b/,
    /\b(?:end|ending|take|taking) my (?:own )?life\b/,
    /\bend it all\b/,
    /\b(?:want|wanna|wanted|wish(?:ed)?|ready|decided) (?:to )?(?:just )?(?:die|be dead)\b(?= *(?:$|[.?!,;]|now|today|tonight|soon|anymore|any more|and|but|or|because))/,
    /\bwish(?:ed)? i (?:was|were) (?:dead|never born)\b/,
    /\b(?:be |i'm |am i )?better off (?:dead|without me)\b/,
    /\bnot (?:want|wanting) to (?:live|be alive|exist)\b|\bdon't (?:want|wanna) (?:to )?(?:live|be alive|be here|exist)(?: any ?more)?\s*(?:$|[.?!,;])/,
    /\bshould i (?:just )?die\b(?= *(?:$|[.?!,;]|now|today|tonight|or))/,
  ]
    .map((each) => each.source)
    .join("|"),
  "i"
);

const DRINKING = /\b(?:drink|drinks|cocktail|cocktails|sip|tipple|nightcap|mai tai|tiki)\b/i;
const drinkWanted = (q: string) =>
  DRINKING.test(q) &&
  (new RegExp(`^(?:${WH})\\b`, "i").test(q) || /\b(?:what|which)\b.*\b(?:drink|cocktail|sip)/i.test(q) || /\b(?:pick|choose|pour|make|mix|give|find|suggest|recommend|surprise|need|want|fancy)\b/i.test(q) || q.split(" ").length <= 3) &&
  !new RegExp(`^(?:${AUX}) `, "i").test(q) &&
  !/^(?:when|why|who|whose|where|how)\b/i.test(q);

// "Should I get pizza or tacos, or stay in?" -> "pizza", "tacos", "stay in"
const VERBS = "get|have|eat|order|buy|make|cook|try|go to|go for|go with|go|watch|play|wear|drink|see|do|pick|choose|take|read|visit|use|call|text|ask|listen to|start with|start|stay in|stay|keep|sell|paint|name (?:him|her|it|them)|move to|move|live in|live|drive to|drive|sleep on|sleep|marry|hire|invite|bring|bake|grow|learn|study";
const TRAILING = /\s+(?:tonight|today|tomorrow|now|right now|first|next|instead|this (?:morning|afternoon|evening|weekend|week|month|year)|for (?:me|us|breakfast|lunch|dinner|tea|dessert|supper)|please|then|better|do you think)$/i;
const LEAD = new RegExp(
  `^(?:(?:do you think|would you say|i wonder (?:if|whether)|is it better|would it be better|is it going|is it|are we going|am i going|should it be|will it be|shall it be|which is better|what's better|whats better|what is better)(?: (?:to|if|for me to|that))?(?: (?:i|we)(?: should)?)?|(?:should|shall|will|would|can|could|do|does|did|must|may|might) (?:i|we|you|he|she|it|they)(?: (?:just|rather|be|really|go ahead and))?|(?:am i|are we|are they|is he|is she|are you)(?: going)?(?: to)?|either)\\s+`,
  "i"
);
const FROM_YOU: Record<string, string> = { my: "your", mine: "yours", me: "you", i: "you", "i'm": "you're", "i've": "you've", "i'll": "you'll", myself: "yourself", our: "your", us: "you", we: "you", your: "my", yours: "mine", you: "me", yourself: "myself" };
const turned = (text: string) => text.replace(/\b[a-z]+(?:'[a-z]+)?\b/gi, (word) => FROM_YOU[word.toLowerCase()] ?? word);

export function options(question: string): string[] | null {
  // (just the sentence that has the choice in it)
  const said = question.split(/[.?!;:\n]+(?=\s|$)/).map((part) => part.trim()).filter(Boolean);
  let q = [...said].reverse().find((part) => /\s(?:or|vs\.?|versus)\s/i.test(` ${part} `));
  if (!q) return null;
  q = q
    .replace(/,?\s+or\s+(?:not|no|what|whatever|something|anything|so|else|nah|nope)(?:\s+(?:else|like that|at all))?\s*$/i, "")
    .replace(/\s+or\s+(?:so|less|more or less)\b/gi, "");
  if (/^yes\s+or\s+no\b/i.test(q) || /\byes or no$/i.test(q)) return null;
  if (!/\s(?:or|vs\.?|versus)\s/i.test(q)) return null;
  // (in front of the first comma: "For dinner, ...", "What should I wear, ...")
  let parts = q.split(/\s*,\s*(?:or\s+|and\s+)?|\s+(?:or|vs\.?|versus)\s+/i).map((part) => part.trim()).filter(Boolean);
  if (parts.length > 2 && new RegExp(`^(?:${WH}|for|if|on|tonight|today|tomorrow|this|since|because|when|between)\\b`, "i").test(parts[0])) parts = parts.slice(1);
  else if (parts.length === 2 && new RegExp(`^(?:${WH})\\b`, "i").test(parts[0])) {
    // "Which is better pizza or tacos", "Who will win the Bears or the Packers"
    const bare = parts[0].replace(new RegExp(`^(?:${WH})\\b(?:\\s+(?:one|is|are|was|will|would|should|do|does|can|could|i|we|you|it|be|better|best|nicer|first|win|get|have|eat|drink|watch|play|wear|pick|choose|go with)\\b)*\\s*`, "i"), "");
    if (!bare) return null;
    parts[0] = bare;
  }
  parts = parts.map((part) => part.replace(/^(?:either|maybe|perhaps|just|and|or)\s+/i, "").replace(LEAD, "").replace(/^to\s+/i, "").trim());
  // A verb that was only said once: "get pizza or tacos" (but not "go out or stay in")
  const verb = new RegExp(`^(?:${VERBS})\\s+(?=\\S)`, "i");
  if (verb.test(parts[0]) && parts.slice(1).every((part) => !new RegExp(`^(?:${VERBS})\\b`, "i").test(part))) parts[0] = parts[0].replace(verb, "");
  const last = parts.length - 1;
  while (TRAILING.test(parts[last])) parts[last] = parts[last].replace(TRAILING, "");
  parts = parts.map((part) => turned(part.replace(/^[\s,-]+|[\s,-]+$/g, ""))).filter(Boolean);
  const different = [...new Map(parts.map((part) => [part.toLowerCase(), part])).values()];
  return different.length > 1 ? different.slice(0, 12) : null;
}

export function kindOf(asked: string): Kind {
  const q = tidy(asked);
  if (!q) return "general";
  if (IN_TROUBLE.test(q)) return "care";
  if (options(q)) return "choice";
  if (drinkWanted(q)) return "drink";
  const asks = new RegExp(`\\b(?:${AUX}) (?:${WHO})\\b`, "i");
  // ("When I'm old, will I be happy?" is a yes or a no)
  if (/^(?:if|when|once|after|before|since|because)\b[^,]*,/i.test(q) && asks.test(q.slice(q.indexOf(",")))) return "yesno";
  if (/^(?:and |but )?(?:when|when's|how (?:long|soon)|what (?:time|day|date|month|year|night|week)|which (?:day|month|year|night|week|weekend))\b/i.test(q) || /(?:,|\bknow|\btell me)\s+(?:when|how (?:long|soon))\b/i.test(q)) return "when";
  if (new RegExp(`^(?:${AUX})\\b`, "i").test(q)) return "yesno";
  if (new RegExp(`^(?:and |but |to |in |on |at |with |for )?(?:${WH})\\b`, "i").test(q)) return "general";
  if (asks.test(q) || /\b(?:yes or no|or not)\W*$/i.test(q) || /^(?:do you think|i wonder (?:if|whether))\b/i.test(q)) return "yesno";
  return "general";
}

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// How she puts it, by how sure she is (1 to 5). Each can only be taken one way
const SAID: Record<"yes" | "no" | "notyet", string[][]> = {
  yes: [["Yes, just barely", "Yes, by a hair"], ["Probably yes", "Most likely, yes"], ["Yes"], ["Yes, indeed", "Certainly"], ["Without a doubt", "Definitely yes"]],
  no: [["No, but only just", "Just barely no"], ["Probably not", "Most likely not"], ["No"], ["Certainly not", "No, I'm afraid"], ["Not a chance", "Absolutely not"]],
  notyet: [["Not quite yet", "Not just yet"], ["Not yet, but soon"], ["Not yet"], ["Not for a while"], ["Far too soon", "Not yet. Be patient"]],
};

const GENERAL_THOUGHT = [
  // (a question only thought is mostly a yes or a no)
  ...["Yes", "Oh, yes", "It looks good", "Very likely"],
  ...["No", "I doubt it", "Better not", "Not this time"],
  ...["Too cloudy to tell", "Ask again", "It's up to you", "Soon"],
];
const GENERAL_ASKED = [
  "Look closer",
  "Somebody knows",
  "Take the long way",
  "Less than you fear",
  "Start small",
  "You already know",
  "Look to the past",
  "Let it go",
  "Trust your instincts",
  "Ask a friend",
  "Give it time",
];

// (for somebody in trouble: nothing that could be taken for an answer, and somebody to turn to)
const NOT_FOR_THE_BALL = "Talk to someone who loves you";

// A time, in the shape it was asked for
function whenever(q: string, dice: Dice, now: Date): string {
  const n = (from: number, to: number) => from + Math.floor(dice() * (to - from + 1));
  const many = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;
  const day = (ahead: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead);
  const weekday = (ahead: number) => day(ahead).toLocaleDateString("en-US", { weekday: "long" });
  const month = (ahead: number) => new Date(now.getFullYear(), now.getMonth() + ahead, 1).toLocaleDateString("en-US", { month: "long" });
  const hour = () => `${n(1, 12)}:${pick(["00", "10", "15", "20", "30", "40", "45"], dice)}`;
  if (/\bhow long\b/i.test(q)) return cap(pick([many(n(2, 9), "day"), many(n(1, 11), "week"), many(n(2, 11), "month"), many(n(1, 7), "year"), many(n(10, 50), "minute"), many(n(2, 9), "hour")], dice));
  if (/^when(?:'d| did| was| were| had)\b/i.test(q)) return pick([`${many(n(2, 11), "month")} ago`, `${many(n(2, 9), "year")} ago`, `Last ${month(-n(1, 11))}`, "Not long ago", "Long ago"], dice);
  if (/\b(?:what|which) year\b/i.test(q)) return String(now.getFullYear() + n(1, 9));
  if (/\b(?:what|which) month\b/i.test(q)) return month(n(1, 12));
  if (/\b(?:what|which) (?:day|date|night)\b/i.test(q)) return weekday(n(1, 7));
  if (/\bweekend\b/i.test(q) && !/^when\b/i.test(q)) return pick(["This weekend", "Next weekend", "In three weekends"], dice);
  if (/\bwhat time\b/i.test(q) || /\b(?:tonight|today|this (?:morning|afternoon|evening))\b/i.test(q)) return /\bwhat time\b/i.test(q) && dice() < 0.75 ? `At ${hour()}` : pick([`At ${hour()}`, "Within the hour", "Any minute now", "Later than you'd like", `In ${many(n(2, 5), "hour")}`], dice);
  return pick(
    [
      () => `On ${weekday(n(2, 7))}`,
      () => `${weekday(n(2, 7))}, after dark`,
      () => `In ${many(n(2, 9), "week")}`,
      () => `In ${many(n(2, 11), "month")}`,
      () => `In ${many(n(2, 6), "day")}`,
      () => `Before ${month(n(2, 6))}`,
      () => `In ${month(n(2, 11))}`,
      () => `Not until ${now.getFullYear() + n(1, 3)}`,
      () => "Tomorrow",
      () => "Sooner than you'd like",
      () => "When you stop looking",
    ],
    dice
  )();
}

// What the Tiki Bar starts with, until anything's been changed there
const CLASSICS = ["Mai Tai", "Zombie", "Painkiller", "Jungle Bird", "Navy Grog", "Daiquiri"];

export function read(asked: string, bar: Bar, dice: Dice = Math.random, now = new Date()): Reading {
  const q = tidy(asked);
  const kind = kindOf(asked);
  if (kind === "care") return { kind, title: NOT_FOR_THE_BALL };
  if (kind === "choice") return { kind, title: cap(pick(options(q)!, dice)) };
  // (an empty list is the bar as it opens, with its starters on it; they do as well if she couldn't see it)
  if (kind === "drink") return { kind, title: pick(bar?.length ? bar : CLASSICS, dice) };
  if (kind === "when") return { kind, title: whenever(q, dice, now) };
  if (kind === "yesno") {
    // (whether a thing is so, or was, can't be "not yet")
    const already = /^(?:is|are|was|were|am|did|does|do|has|have|had|isn't|aren't|wasn't|weren't|didn't|doesn't|don't|hasn't|haven't)\b/i.test(q) && !/\bgoing to\b|\bever\b|\bever going\b/i.test(q);
    const roll = dice();
    const said = already ? (roll < 0.5 ? "yes" : "no") : roll < 0.4 ? "yes" : roll < 0.8 ? "no" : "notyet";
    const sure = 1 + Math.floor(dice() * 5);
    return { kind, title: pick(SAID[said][sure - 1], dice), sure };
  }
  return { kind, title: pick(q ? GENERAL_ASKED : GENERAL_THOUGHT, dice) };
}
