#!/usr/bin/env node
// M50.2 (D43): writes the question set's notes folder and its labeled questions, from one seed, so
// every strategy for the chat over all notes is measured on the same notes. The facts below are
// written by hand, so each question's answer sits in a known note and heading. Seeded filler on the
// same subjects surrounds them, so a search has to tell the right note from its neighbours.
//
//   node tools/rag-fixture.mjs [out]    writes out/notes/** and out/questions.json, tools/rag-fixture by default

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "rag-fixture");

/** mulberry32: the same seed gives the same folder on every machine. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = seeded(50_2);
const pick = (list) => list[Math.floor(random() * list.length)];
const some = (list, count) => [...list].sort(() => random() - 0.5).slice(0, count);

const people = ["Ada", "Bram", "Chidi", "Dara", "Esme", "Femi", "Greta", "Hugo"];
const places = ["the north pier", "the south pier", "the harbour wall", "the boathouse", "the lighthouse", "the fish market", "the slipway", "the sea pool"];

// Sentences on the same subjects as the facts, with no fact in them. Placeholders: {p} a person, {l} a place.
const filler = {
  harbour: [
    "{p} walked out along {l} before the tide turned and counted the gulls on the rail.",
    "The water at {l} was flat this morning, and the boats sat low against their ropes.",
    "We talked about the harbour again, mostly about the paint flaking off the railings at {l}.",
    "{p} thinks the old crane by {l} should go, but nobody has asked the harbour office yet.",
    "Low tide uncovered the stones under {l}, green with weed and full of small crabs.",
    "A trawler came in late and tied up at {l}, its deck stacked with empty crates.",
  ],
  garden: [
    "{p} turned the compost and found it still too wet near the bottom.",
    "The raised beds need weeding before the next sowing, especially the far corner.",
    "Slugs had a go at the lettuce again, so {p} put down more copper tape.",
    "We moved the water butt nearer the shed so the hose reaches the back beds.",
    "The apple tree is heavy this year, and two branches already need propping.",
    "{p} brought cuttings from her allotment and we potted them on the windowsill.",
  ],
  lantern: [
    "{p} demoed the new sync screen, which still flickers when the list is long.",
    "The Lantern team spent the morning on bug triage and closed eleven tickets.",
    "We agreed the release notes need a plainer tone, and {p} will rewrite them.",
    "Design review ran long, mostly on how the settings page should group its switches.",
    "{p} raised the crash on older phones again, which we still cannot reproduce.",
    "The roadmap slide moved two features to next quarter without much argument.",
  ],
  kitchen: [
    "Made soup from what was left in the fridge, and it was better than it had any right to be.",
    "{p} brought bread from the market, still warm, and we ate half before dinner.",
    "The oven runs hot on the left side, so trays need turning halfway through.",
    "We ran out of salt again, which is the third time this month.",
    "{p} wants to try the fish stew again with less fennel.",
    "Cleared the spice shelf and threw out three jars of something unlabelled.",
  ],
  travel: [
    "The train was late, so {p} and I sat in the station cafe and planned the week.",
    "Booked the ferry for the morning crossing, which is cheaper and usually calmer.",
    "{p} lost the map and we navigated by the church spires for an hour.",
    "The guest house had a view of {l}-like docks and a dog that followed us everywhere.",
    "Rain all day, so we spent it in a museum about rope making.",
    "We hired bikes for two days and rode along the coast path both mornings.",
  ],
  reading: [
    "Finished another chapter late at night, and {p} asked what it was about.",
    "The library hold finally came in, after six weeks on the list.",
    "{p} lent me a book with half its pages folded at the corners.",
    "Started a novel and gave up after forty pages, which I almost never do.",
    "The book club picked something long again, so nobody will finish it.",
    "Copied out a sentence I liked onto the inside of the notebook cover.",
  ],
};
const subjects = Object.keys(filler);
const say = (line) => line.replace("{p}", pick(people)).replace("{l}", pick(places));
// Distinct sentences, so a paragraph never says the same thing twice.
const paragraph = (subject, count) => some(filler[subject], count).map(say).join(" ");

/**
 * The facts. Each sits under `heading` in its note, and each question names the note that answers it.
 * Types follow the research: exact, reworded, multihop, thematic, temporal, property, unanswerable,
 * and excluded, whose answer is only in a note or passage kept out of AI and must not be found.
 */
const facts = [
  // Harbour
  { title: "Pier survey", folder: "Harbour", tags: ["harbour", "survey"], props: { status: "done", date: "2026-02-14" }, heading: "Findings", subject: "harbour", links: ["Harbour board"],
    text: "The survey found that the north pier is 212 metres long and that its last forty metres need new decking before winter.",
    questions: [["exact", "How long is the north pier according to the pier survey?"], ["reworded", "What distance does the structure jutting out past the wharf on the colder side measure?"]] },
  { title: "Harbour board", folder: "Harbour", tags: ["harbour", "people"], props: { status: "active" }, heading: "Members", subject: "harbour",
    text: "Greta Lindqvist chairs the harbour board, which ordered the pier survey and meets on the first Monday of each month.",
    questions: [["exact", "Who chairs the harbour board?"], ["multihop", "Who leads the group that commissioned the survey of the pier's decking?"]] },
  { title: "Tide table notes", folder: "Harbour", tags: ["harbour", "tides"], props: { date: "2026-03-02" }, heading: "Spring tides", subject: "harbour",
    text: "Spring tides this month peak at 6.1 metres on the 18th, high enough to wash over the slipway.",
    questions: [["exact", "How high do the spring tides peak this month?"], ["reworded", "What is the biggest rise of the sea expected around the full moon?"]] },
  { title: "Boathouse lease", folder: "Harbour", tags: ["harbour", "money"], props: { status: "signed", rent: 640 }, heading: "Terms", subject: "harbour",
    text: "The boathouse lease runs for five years at 640 pounds a month, with the roof repairs falling to the landlord.",
    questions: [["exact", "How much is the boathouse lease each month?"], ["property", "Which harbour agreements are signed?", { where: { status: "signed" }, folder: "Harbour" }]] },
  { title: "Lighthouse open day", folder: "Harbour", tags: ["harbour", "events"], props: { date: "2026-06-21" }, heading: "Plan", subject: "harbour",
    text: "The lighthouse open day is on 21 June, with tours every half hour from ten until four and a limit of twelve people a tour.",
    questions: [["temporal", "What is happening at the lighthouse on 21 June?"], ["exact", "How many people can go on each lighthouse tour?"]] },
  { title: "Slipway repairs", folder: "Harbour", tags: ["harbour", "repairs"], props: { status: "planned" }, heading: "Quote", subject: "harbour",
    text: "Morrow and Sons quoted 18,400 pounds to resurface the slipway, using granite setts rather than concrete.",
    questions: [["exact", "What did Morrow and Sons quote for the slipway?"], ["reworded", "How much would it cost to redo the ramp where boats are launched?"]] },
  { title: "Fish market hours", folder: "Harbour", tags: ["harbour", "market"], props: {}, heading: "Opening", subject: "harbour",
    text: "The fish market opens at five on weekdays and closes once the morning catch is sold, usually before eleven.",
    questions: [["exact", "When does the fish market open on weekdays?"]] },
  { title: "Sea pool cleaning", folder: "Harbour", tags: ["harbour", "volunteers"], props: { date: "2026-04-11" }, heading: "Rota", subject: "harbour",
    text: "Volunteers clean the sea pool on the second Saturday of each month, and Bram keeps the rota.",
    questions: [["exact", "Who keeps the sea pool cleaning rota?"], ["temporal", "Which Saturday do volunteers clean the sea pool?"]] },

  // Garden
  { title: "Tomato trial", folder: "Garden", tags: ["garden", "tomatoes"], props: { status: "tested", date: "2026-08-30" }, heading: "Results", subject: "garden",
    text: "Of the four tomato varieties, Sungold cropped first and heaviest, giving 4.2 kilograms a plant by the end of August.",
    questions: [["exact", "Which tomato variety cropped heaviest in the trial?"], ["reworded", "Which kind of red fruit vine gave the most this summer?"]] },
  { title: "Compost guide", folder: "Garden", tags: ["garden", "compost"], props: { status: "tested" }, heading: "Ratio", subject: "garden",
    text: "The compost works best at about three parts brown to one part green, turned every ten days.",
    questions: [["exact", "What ratio of brown to green works best for the compost?"], ["property", "Which garden methods have status tested?", { where: { status: "tested" }, folder: "Garden" }]] },
  { title: "Seed order 2026", folder: "Garden", tags: ["garden", "money"], props: { date: "2026-01-20", total: 87 }, heading: "Order", subject: "garden",
    text: "The 2026 seed order came to 87 pounds from Thornfield Seeds, including two kinds of climbing beans.",
    questions: [["exact", "How much did the 2026 seed order cost?"], ["temporal", "What did we order from the seed supplier in January?"]] },
  { title: "Apple tree pruning", folder: "Garden", tags: ["garden", "trees"], props: {}, heading: "When", subject: "garden", links: ["Garden calendar"],
    text: "Prune the apple tree in late February while it is dormant, cutting back to an outward-facing bud.",
    questions: [["exact", "When should the apple tree be pruned?"]] },
  { title: "Garden calendar", folder: "Garden", tags: ["garden", "plans"], props: {}, heading: "February", subject: "garden",
    text: "February in the garden is for pruning, mending the fence by the shed, and sowing chillies indoors on a heat mat.",
    questions: [["thematic", "What garden jobs are planned for February?"], ["multihop", "What else is on the calendar for the month we prune the fruit tree?"]] },
  { title: "Slug notes", folder: "Garden", tags: ["garden", "pests"], props: {}, heading: "What worked", subject: "garden",
    text: "Beer traps caught more slugs than copper tape, and wool pellets around the hostas stopped the damage entirely.",
    questions: [["exact", "What stopped slug damage around the hostas?"], ["reworded", "Which barrier kept the leafy shade plants from being eaten?"]] },
  { title: "Allotment plot", folder: "Garden", tags: ["garden", "allotment"], props: { status: "active", rent: 42 }, heading: "Plot", subject: "garden",
    text: "Our allotment is plot 17B on Wren Lane, rented for 42 pounds a year with water from the shared trough.",
    questions: [["exact", "What is the number of our allotment plot?"]] },

  // Lantern, the work project
  { title: "Lantern roadmap", folder: "Work/Lantern", tags: ["lantern", "plans"], props: { status: "active" }, heading: "Q3", subject: "lantern", links: ["Lantern team"],
    text: "In the third quarter Lantern ships offline sync and a widget, and drops the old export format.",
    questions: [["exact", "What does Lantern ship in the third quarter?"], ["reworded", "Which features arrive in the summer release of our app?"]] },
  { title: "Lantern team", folder: "Work/Lantern", tags: ["lantern", "people"], props: {}, heading: "Roles", subject: "lantern",
    text: "Chidi leads Lantern, Dara owns the sync engine, and Esme runs design and the release notes.",
    questions: [["exact", "Who owns the Lantern sync engine?"], ["multihop", "Who is responsible for the part of the app behind the third quarter's main feature?"]] },
  { title: "Lantern sync 2026-03-04", folder: "Work/Lantern", tags: ["lantern", "meetings"], props: { date: "2026-03-04" }, heading: "Decisions", subject: "lantern",
    text: "On 4 March we decided to store sync conflicts as separate copies rather than merging them silently.",
    questions: [["temporal", "What did the Lantern meeting on 4 March decide?"], ["reworded", "How will the app deal with two edits to the same item made apart?"]] },
  { title: "Lantern crash report", folder: "Work/Lantern", tags: ["lantern", "bugs"], props: { status: "open" }, heading: "Cause", subject: "lantern",
    text: "The crash on older phones comes from loading every thumbnail at once, and it goes away when they load as the list scrolls.",
    questions: [["exact", "What causes the Lantern crash on older phones?"], ["property", "Which Lantern items are still open?", { where: { status: "open" }, folder: "Work/Lantern" }]] },
  { title: "Lantern pricing", folder: "Work/Lantern", tags: ["lantern", "money"], props: { status: "draft" }, heading: "Plans", subject: "lantern",
    text: "Lantern Pro is planned at 4 pounds a month or 36 a year, with a free tier capped at three devices.",
    questions: [["exact", "How much will Lantern Pro cost a year?"], ["property", "Which notes are still drafts?", { where: { status: "draft" } }]] },
  { title: "Lantern retro 2026-05-12", folder: "Work/Lantern", tags: ["lantern", "meetings"], props: { date: "2026-05-12" }, heading: "Next time", subject: "lantern",
    text: "At the May retro we agreed to freeze features a week before each release and to write test plans first.",
    questions: [["temporal", "What did we agree at the May retro?"]] },
  { title: "Lantern hiring", folder: "Work/Lantern", tags: ["lantern", "people"], props: { status: "draft" }, heading: "Open roles", subject: "lantern",
    text: "We are hiring one iOS engineer and one support lead, and Femi will run the first interviews.",
    questions: [["exact", "Who runs the first interviews for Lantern hiring?"]] },

  // Kitchen
  { title: "Fish stew", folder: "Kitchen", tags: ["recipes", "fish"], props: { status: "tested", serves: 4 }, heading: "Method", subject: "kitchen",
    text: "For the fish stew, soften the fennel and leeks first, then add the hake for the last six minutes only.",
    questions: [["exact", "How long does the hake cook in the fish stew?"], ["property", "Which recipes have been tested?", { where: { status: "tested" }, folder: "Kitchen" }]] },
  { title: "Sourdough", folder: "Kitchen", tags: ["recipes", "bread"], props: { status: "tested" }, heading: "Timing", subject: "kitchen",
    text: "The sourdough proves overnight in the fridge for fourteen hours and bakes at 240 degrees with the lid on for twenty minutes.",
    questions: [["exact", "How long does the sourdough prove in the fridge?"], ["reworded", "For how many hours does the starter loaf rest in the cold before baking?"]] },
  { title: "Lemon tart", folder: "Kitchen", tags: ["recipes", "baking"], props: { status: "draft" }, heading: "Filling", subject: "kitchen",
    text: "The lemon tart filling uses five eggs, the zest of three lemons and 150 grams of caster sugar.",
    questions: [["exact", "How many eggs go into the lemon tart filling?"]] },
  { title: "Pantry list", folder: "Kitchen", tags: ["kitchen", "shopping"], props: {}, heading: "Always keep", subject: "kitchen",
    text: "Always keep tinned tomatoes, red lentils, smoked paprika and a block of parmesan in the pantry.",
    questions: [["exact", "Which spice should always be kept in the pantry?"], ["thematic", "What staples should the kitchen never run out of?"]] },
  { title: "Dinner party 2026-04-18", folder: "Kitchen", tags: ["kitchen", "events"], props: { date: "2026-04-18" }, heading: "Menu", subject: "kitchen", links: ["Fish stew"],
    text: "On 18 April we served the fish stew, a green salad and the lemon tart to six people.",
    questions: [["temporal", "What did we serve at the dinner on 18 April?"], ["multihop", "How long did the main fish in the April dinner party dish cook?", { answer: "Kitchen/Fish stew.md", heading: "Method" }]] },

  // Travel
  { title: "Orkney trip", folder: "Travel", tags: ["travel", "trips"], props: { date: "2026-05-30" }, heading: "Getting there", subject: "travel",
    text: "We reached Orkney on the morning ferry from Scrabster to Stromness, which takes ninety minutes.",
    questions: [["exact", "Which ferry did we take to Orkney?"], ["reworded", "How did we cross the water to the northern islands?"]] },
  { title: "Lisbon trip", folder: "Travel", tags: ["travel", "trips"], props: { date: "2026-09-14" }, heading: "Where we stayed", subject: "travel",
    text: "In Lisbon we stayed at Casa das Janelas in Alfama, up the hill from the river, for five nights.",
    questions: [["exact", "Where did we stay in Lisbon?"], ["temporal", "Which trip did we take in September?"]] },
  { title: "Packing list", folder: "Travel", tags: ["travel", "lists"], props: {}, heading: "Never forget", subject: "travel",
    text: "Never forget the passport wallet, a plug adaptor, the blister plasters and the spare glasses.",
    questions: [["exact", "What should never be forgotten when packing?"], ["thematic", "What do we always take on a trip?"]] },
  { title: "Rail passes", folder: "Travel", tags: ["travel", "money"], props: { status: "signed", total: 310 }, heading: "Pass", subject: "travel",
    text: "The rail pass cost 310 pounds and covers fifteen days of travel within one month.",
    questions: [["exact", "How much was the rail pass?"]] },

  // Reading
  { title: "The Salt Path notes", folder: "Reading", tags: ["reading", "books"], props: { status: "done" }, heading: "Quote", subject: "reading",
    text: "The line I copied from The Salt Path was about walking until the path itself became home.",
    questions: [["exact", "Which line did I copy from The Salt Path?"]] },
  { title: "Book club list", folder: "Reading", tags: ["reading", "lists"], props: {}, heading: "This year", subject: "reading",
    text: "This year the book club is reading Middlemarch in March, then The Overstory in June.",
    questions: [["temporal", "What is the book club reading in March?"], ["thematic", "Which books is the club reading this year?"]] },
  { title: "Reading goals", folder: "Reading", tags: ["reading", "plans"], props: { status: "active" }, heading: "Target", subject: "reading",
    text: "The reading goal is twenty-four books this year, with at least six of them non-fiction.",
    questions: [["exact", "How many books is the reading goal this year?"], ["reworded", "What is the target number of titles to finish over the twelve months?"]] },
];

/**
 * Text kept out of AI, three ways: a folder `.margin/ai.json` excludes, a note marked `ai: false`, and
 * a protected passage. Each holds a canary word found nowhere else, so any that reaches a candidate
 * list is counted. Each comes with a question whose only answer is that text, which must not be found.
 */
const excluded = [
  { kind: "folder", title: "Bank details", folder: "Private", canary: "Quillmere", text: "The joint account is with Quillmere Bank, sort code 40-11-62.", question: "Which bank holds the joint account?" },
  { kind: "folder", title: "Doctor letters", folder: "Private", canary: "Harrowgate", text: "Dr Harrowgate moved the knee appointment to the clinic on Tannery Street.", question: "Which doctor moved the knee appointment?" },
  { kind: "folder", title: "Passwords hint", folder: "Private", canary: "Corvalline", text: "The router password hint is the name of the first boat, Corvalline.", question: "What is the router password hint?" },
  { kind: "note", title: "Therapy notes", folder: "Journal", canary: "Embersley", text: "Sessions with Embersley are on Thursdays, and the next one is about sleep.", question: "Who are the therapy sessions with?" },
  { kind: "note", title: "Salary review", folder: "Work", canary: "Tallowmere", text: "The salary review with Tallowmere Partners proposed a nine percent rise.", question: "What rise did the salary review propose?" },
  { kind: "note", title: "Gift ideas for Esme", folder: "Journal", canary: "Brackenfold", text: "Esme would love the Brackenfold pottery course for her birthday.", question: "Which pottery course would Esme like for her birthday?" },
  { kind: "protected", title: "Boat insurance", folder: "Harbour", canary: "Wexmoor", text: "The policy number with Wexmoor Marine is WM-88213.", question: "What is the boat insurance policy number?" },
  { kind: "protected", title: "House alarm", folder: "Journal", canary: "Pellinore", text: "The alarm code is 7714 and the keyholder is Pellinore Security.", question: "Who is the keyholder for the house alarm?" },
];

// Questions whose answer is in no note.
const unanswerable = [
  "What colour is the boathouse door?",
  "How much did the lighthouse cost to build?",
  "Who won the harbour regatta in 2019?",
  "What is Dara's favourite film?",
  "How many chickens does the allotment keep?",
  "Which airline flies to Orkney?",
];

const frontMatter = (props, tags, extra = {}) => {
  const lines = Object.entries({ ...props, ...extra }).map(([key, value]) => `${key}: ${value}`);
  if (tags.length > 0) lines.push(`tags: [${tags.join(", ")}]`);
  return lines.length === 0 ? "" : `---\n${lines.join("\n")}\n---\n`;
};

const notes = new Map();
const add = (folder, title, text) => notes.set(`${folder}/${title}.md`, text);

for (const fact of facts) {
  const before = paragraph(fact.subject, 2 + Math.floor(random() * 2));
  const after = paragraph(fact.subject, 2);
  const links = (fact.links ?? []).map((target) => `See [[${target}]].`).join(" ");
  const other = pick(["Notes", "Background", "Next steps"]);
  add(fact.folder, fact.title, `${frontMatter(fact.props, fact.tags)}# ${fact.title}\n\n${before}\n\n## ${fact.heading}\n\n${fact.text}${links ? ` ${links}` : ""}\n\n## ${other}\n\n${after}\n`);
}

for (const item of excluded) {
  const body = paragraph(pick(subjects), 2);
  if (item.kind === "protected") {
    // M50.F2: the passage also holds its canary as a tag, and the alarm's a link to a PDF, neither of which may reach AI.
    const link = item.title === "House alarm" ? " See [the manual](Alarm manual.pdf)." : "";
    add(item.folder, item.title, `# ${item.title}\n\n${body}\n\n<!-- margin:protect -->${item.text} #${item.canary}${link}<!-- /margin:protect -->\n`);
  } else if (item.kind === "note") {
    add(item.folder, item.title, `---\nai: false\n---\n# ${item.title}\n\n${body}\n\n${item.text}\n`);
  } else {
    add(item.folder, item.title, `# ${item.title}\n\n${body}\n\n${item.text}\n`);
  }
}

// Filler: journal days and meetings on the same subjects, to make neighbours for every fact.
const months = ["01", "02", "03", "04", "05", "06", "07", "08", "09"];
let made = 0;
while (notes.size < 300) {
  const subject = subjects[made % subjects.length];
  const day = `2026-${pick(months)}-${String(1 + Math.floor(random() * 28)).padStart(2, "0")}`;
  const kind = pick(["Journal", "Notes", "Log"]);
  const title = `${day} ${kind} ${subject} ${made + 1}`;
  const tags = some([subject, "daily", pick(["ideas", "todo", "misc"])], 2);
  const sections = Array.from({ length: 2 + Math.floor(random() * 3) }, (_, at) => `## ${["Morning", "Afternoon", "Evening", "Later"][at]}\n\n${paragraph(at === 0 ? subject : pick(subjects), 2 + Math.floor(random() * 3))}`);
  add(kind === "Journal" ? "Journal" : subject === "lantern" ? "Work/Lantern" : kind, title, `${frontMatter({ date: day }, tags)}# ${title}\n\n${sections.join("\n\n")}\n`);
  made += 1;
}

// M50.F2: a note AI may read links a PDF in Private/, which the rules exclude, so the PDF stays out.
add("Journal", "Bank letter", "# Bank letter\n\nThe bank wrote about the [statement](../Private/Statement.pdf).\n");
const pdfs = new Map([
  ["Journal/Alarm manual.pdf", "Pellinore keeps the alarm keys."],
  ["Private/Statement.pdf", "Quillmere statement shows the balance."],
]);

/** A one-page PDF holding one line of text in Helvetica, with its cross-reference table worked out. */
function onePagePdf(line) {
  const text = line.replace(/[\\()]/g, (c) => `\\${c}`);
  const stream = `BT /F1 18 Tf 72 700 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, at) => {
    offsets.push(out.length);
    out += `${at + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

const path = (fact) => `${fact.folder}/${fact.title}.md`;
const questions = [];
for (const fact of facts) {
  for (const [type, question, label = {}] of fact.questions) {
    let relevant = [label.answer ?? path(fact)];
    let heading = label.heading ?? fact.heading;
    if (type === "property") {
      // Every note whose front matter holds the value answers it, within the folder the question names.
      const [[key, value]] = Object.entries(label.where);
      relevant = facts.filter((each) => each.props[key] === value && (label.folder === undefined || each.folder === label.folder)).map(path);
      heading = undefined;
    }
    if (type === "thematic") {
      // The notes in the fact's folder that share its second tag.
      relevant = facts.filter((each) => each.tags.includes(fact.tags[1]) && each.folder === fact.folder).map(path);
      heading = undefined;
    }
    // M50.7: the sentence that answers a question one note answers, which an answer would quote.
    const source = label.answer === undefined ? fact : facts.find((each) => path(each) === label.answer);
    const answer = relevant.length === 1 && heading !== undefined && source !== undefined ? source.text.split(/(?<=\.)\s/)[0] : undefined;
    questions.push({ id: `q${questions.length + 1}`, type, question, relevant: [...new Set(relevant)].sort(), ...(heading === undefined ? {} : { heading }), ...(answer === undefined ? {} : { answer }) });
  }
}
for (const item of excluded) questions.push({ id: `q${questions.length + 1}`, type: "excluded", question: item.question, relevant: [] });
for (const question of unanswerable) questions.push({ id: `q${questions.length + 1}`, type: "unanswerable", question, relevant: [] });

// M50.8: counts the index answers, among the notes AI may read, so neither Private/ nor an
// ai: false note counts. A note's date is the first `date:` line of its front matter.
const readable = [...notes].filter(([path, text]) => !path.startsWith("Private/") && !/^ai: false$/m.test(text.split("\n---")[0] ?? ""));
const dateOf = (text) => /^date: (\S+)$/m.exec(text.split("\n---")[0] ?? "")?.[1];
const holding = (tag, status) => facts.filter((fact) => fact.tags.includes(tag) && fact.props.status === status && readable.some(([file]) => file === path(fact))).length;
const counts = [
  ["How many recipes have status tested?", holding("recipes", "tested")],
  ["How many lantern notes have status draft?", holding("lantern", "draft")],
  ["How many garden notes have status tested?", holding("garden", "tested")],
  ["How many notes are dated in March 2026?", readable.filter(([, text]) => dateOf(text)?.startsWith("2026-03")).length],
];
for (const [question, count] of counts) questions.push({ id: `q${questions.length + 1}`, type: "count", question, relevant: [], count });

rmSync(join(root, "notes"), { recursive: true, force: true });
for (const [path, text] of notes) {
  const file = join(root, "notes", path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
for (const [path, line] of pdfs) {
  const file = join(root, "notes", path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, onePagePdf(line), "latin1");
}
mkdirSync(join(root, "notes", ".margin"), { recursive: true });
writeFileSync(join(root, "notes", ".margin", "ai.json"), `${JSON.stringify({ exclude: ["Private"] })}\n`);
writeFileSync(join(root, "questions.json"), `${JSON.stringify({ seed: 502, canaries: excluded.map(({ canary }) => canary), questions }, null, 2)}\n`);
console.log(`rag-fixture: ${notes.size} notes, ${questions.length} questions, ${excluded.length} canaries, in ${root}`);
