// What the fortune teller makes of a question. She works out what sort of question it is, and
// answers that sort: yes, no or not yet; one of the things you're choosing between; a time; a
// drink off the Tiki Bar; or, for anything else (and for a question only thought),
// something more general. Every answer is an honest roll of the dice: the wording of the
// question never leans on it. Nothing's sent anywhere and nothing's kept.

export type Kind = "yesno" | "choice" | "when" | "drink" | "general" | "care";
export type Reading = {
  kind: Kind;
  title: string; // what comes up in the ball: a word or two
  line: string; // and what she says of it, under it
  sure?: number; // 1 to 5, for a yes, a no or a not yet: how brightly the ball burns
};

// What's on the Tiki Bar (one bar, for everybody: src/pages/TikiBar/bar.ts), or null if she couldn't see
export type Bar = { name: string; rating: number }[] | null;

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

// How she puts it, by how sure she is (1 to 5)
const SURE: Record<"yes" | "no" | "notyet", [string[], string[], string[]]> = {
  yes: [
    ["Just about.", "By a whisker.", "I had to squint.", "The mist was thick."],
    ["The mist cleared.", "It leans your way.", "More light than dark.", "I looked twice."],
    ["No mist at all.", "Clear to the bottom.", "I have seldom seen it plainer.", "The candle stood up straight."],
  ],
  no: [
    ["But only just.", "A small no.", "I had to squint.", "The mist was thick."],
    ["The mist closed over.", "It leans away from you.", "More dark than light.", "I looked twice."],
    ["Not a glimmer.", "Clear to the bottom, and empty.", "The ball went cold.", "The candle ducked."],
  ],
  notyet: [
    ["It may still turn.", "Something is moving in there.", "I had to squint.", "The mist was thick."],
    ["It is on its way.", "Something comes first.", "Half of it is there.", "I looked twice."],
    ["It is coming. It is not here.", "The door is shut, not locked.", "Too early, plainly.", "I saw it, a long way off."],
  ],
};
const AFTER: Record<"yes" | "no" | "notyet", string[]> = {
  yes: ["Go on, then.", "Don't dawdle.", "Mind how you go.", "Wear good shoes.", "Say thank you.", "You knew that."],
  no: ["Leave it be.", "Keep your coat on.", "There are other doors.", "Don't sulk.", "You knew that.", "Sleep on it."],
  notyet: ["Wait.", "Ask me again.", "Finish what's on your plate.", "Keep your hands busy.", "Let it come to you.", "Sit down a while."],
};

const CHOICE_LINES = ["The other was only smoke.", "It came up first, and stayed.", "The candle leaned that way.", "I would not argue with it.", "You were hoping I'd say that.", "You were hoping I wouldn't say that.", "It was close."];
const CHOICE_MANY = ["The rest were only smoke.", "It came up first, and stayed.", "The candle leaned that way.", "I would not argue with it.", "The others sank.", "It was close."];

const GENERAL_THOUGHT = [
  // (a question only thought is mostly a yes or a no)
  ["Yes", "It came up smiling."],
  ["Oh, yes", "You needn't have whispered."],
  ["It looks well", "Leave it to cook."],
  ["Very likely", "Don't tell anyone yet."],
  ["No", "I'm sorry. I did look."],
  ["I doubt it", "The ball does too."],
  ["Better not", "Think of something else."],
  ["Not this time", "There will be another."],
  ["Cloudy", "Think it louder."],
  ["Ask again", "Something got in the way."],
  ["It's up to you", "I only see what you'd do anyway."],
  ["Soon", "Keep your shoes by the door."],
] as const;
const GENERAL_ASKED = [
  ["The first one", "The one you thought of before you asked."],
  ["Look closer", "It is nearer than you left it."],
  ["Somebody knows", "They are waiting to be asked."],
  ["The long way", "It is long for a reason."],
  ["Less than you fear", "And a little more than you'd like."],
  ["Start small", "The rest follows, like ducks."],
  ["You already know", "You wanted to hear it in the dark."],
  ["Something old", "Look in a drawer."],
  ["Let it go", "It will find its own way home."],
  ["Follow the noise", "Quietly."],
  ["Ask a friend", "The one who laughs."],
  ["The odd one", "It usually is."],
] as const;

// (for somebody in trouble: no answer that could be taken for one, and somebody to turn to)
const NOT_FOR_THE_BALL = [
  ["The mist won't say", "Stay a while. Tell someone who loves you."],
  ["All I see is you", "Don't sit with this one alone. Call somebody."],
  ["It's too dark to read", "Stay here by the candle, and talk to someone."],
] as const;

// A time, in the shape it was asked for
function whenever(q: string, dice: Dice, now: Date): [string, string] {
  const n = (from: number, to: number) => from + Math.floor(dice() * (to - from + 1));
  const many = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;
  const day = (ahead: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead);
  const weekday = (ahead: number) => day(ahead).toLocaleDateString("en-US", { weekday: "long" });
  const month = (ahead: number) => new Date(now.getFullYear(), now.getMonth() + ahead, 1).toLocaleDateString("en-US", { month: "long" });
  const line = pick(["Give or take.", "I'd set a clock by it.", "Be ready a little before.", "Not a minute sooner.", "It was written very small.", "Keep that day clear.", "You'll know it when it comes."], dice);
  const small = pick(["Give or take.", "I'd set a clock by it.", "Be ready a little before.", "It was written very small.", "You'll know it when it comes."], dice);
  const hour = () => `${n(1, 12)}:${pick(["00", "10", "15", "20", "30", "40", "45"], dice)}`;
  if (/\bhow long\b/i.test(q)) return [cap(pick([many(n(2, 9), "day"), many(n(1, 11), "week"), many(n(2, 11), "month"), many(n(1, 7), "year"), many(n(10, 50), "minute"), many(n(2, 9), "hour")], dice)), pick(["Give or take.", "It will feel like longer.", "It will feel like less.", "Bring something to read."], dice)];
  if (/^when(?:'d| did| was| were| had)\b/i.test(q)) return [pick([`${many(n(2, 11), "month")} ago`, `${many(n(2, 9), "year")} ago`, `Last ${month(-n(1, 11))}`, "Before you noticed", "On a wet day"], dice), pick(["Give or take.", "It was written very small.", "Nobody wrote it down."], dice)];
  if (/\b(?:what|which) year\b/i.test(q)) return [String(now.getFullYear() + n(1, 9)), line];
  if (/\b(?:what|which) month\b/i.test(q)) return [month(n(1, 12)), line];
  if (/\b(?:what|which) (?:day|date|night)\b/i.test(q)) return [weekday(n(1, 7)), line];
  if (/\bweekend\b/i.test(q) && !/^when\b/i.test(q)) return [pick(["This weekend", "The weekend after", "In three weekends"], dice), line];
  if (/\bwhat time\b/i.test(q) || /\b(?:tonight|today|this (?:morning|afternoon|evening))\b/i.test(q)) return [/\bwhat time\b/i.test(q) && dice() < 0.75 ? `At ${hour()}` : pick([`At ${hour()}`, "Within the hour", "Before you've finished yawning", "Later than you'd like", `In ${many(n(2, 5), "hour")}`], dice), small];
  return pick(
    [
      () => [`On ${weekday(n(2, 7))}`, line],
      () => [`${weekday(n(2, 7))}, after dark`, line],
      () => [`In ${many(n(2, 9), "week")}`, line],
      () => [`In ${many(n(2, 11), "month")}`, line],
      () => [`In ${many(n(2, 6), "day")}`, line],
      () => [`Before ${month(n(2, 6))}`, line],
      () => [`In ${month(n(2, 11))}`, line],
      () => [`Not until ${now.getFullYear() + n(1, 3)}`, "Find something to do meanwhile."],
      () => ["Tomorrow", "Go to bed early."],
      () => ["Sooner than you'd like", "Tidy up."],
      () => ["When you stop looking", "It's shy."],
    ] as (() => [string, string])[],
    dice
  )();
}

// What the Tiki Bar starts with, until anything's been changed there
const CLASSICS = ["Mai Tai", "Zombie", "Painkiller", "Jungle Bird", "Navy Grog", "Daiquiri"];

export function read(asked: string, bar: Bar, dice: Dice = Math.random, now = new Date()): Reading {
  const q = tidy(asked);
  const kind = kindOf(asked);
  if (kind === "care") {
    const [title, line] = pick(NOT_FOR_THE_BALL, dice);
    return { kind, title, line };
  }
  if (kind === "choice") {
    const from = options(q)!;
    const chosen = cap(pick(from, dice));
    return { kind, title: chosen, line: pick(from.length > 2 ? CHOICE_MANY : CHOICE_LINES, dice) };
  }
  if (kind === "drink") {
    // (an empty list is the bar as it opens, with its starters on it)
    const { name, rating } = pick(bar?.length ? bar : CLASSICS.map((name) => ({ name, rating: 0 })), dice);
    const line = !bar ? "I couldn't see the bar just now, but nobody minds one of these." : rating >= 4 ? pick(["It's well marked, that one.", "It has the stars for it."], dice) : rating > 0 && rating < 3 ? "It's marked low. Give it another chance." : pick(["It's on the bar next door.", "Next door, off the shelf.", "It's written down for a reason."], dice);
    return { kind, title: name, line };
  }
  if (kind === "when") {
    const [title, line] = whenever(q, dice, now);
    return { kind, title, line };
  }
  if (kind === "yesno") {
    // (whether a thing is so, or was, can't be "not yet")
    const already = /^(?:is|are|was|were|am|did|does|do|has|have|had|isn't|aren't|wasn't|weren't|didn't|doesn't|don't|hasn't|haven't)\b/i.test(q) && !/\bgoing to\b|\bever\b|\bever going\b/i.test(q);
    const roll = dice();
    const said = already ? (roll < 0.5 ? "yes" : "no") : roll < 0.4 ? "yes" : roll < 0.8 ? "no" : "notyet";
    const sure = 1 + Math.floor(dice() * 5);
    const title = { yes: "Yes", no: "No", notyet: "Not yet" }[said];
    return { kind, title, sure, line: `${pick(SURE[said][sure < 3 ? 0 : sure < 5 ? 1 : 2], dice)} ${pick(AFTER[said], dice)}` };
  }
  const [title, line] = pick<readonly [string, string]>(q ? GENERAL_ASKED : GENERAL_THOUGHT, dice);
  return { kind, title, line };
}
