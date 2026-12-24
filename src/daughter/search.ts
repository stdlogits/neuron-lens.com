// What the search box finds, in all five beds at once: an ID, characters and marks, or words. A neuron is looked up by the
// character on its flower, by the others it meets and what each of them means, and by what its label says. What is found is
// ranked by which of those it was, and says so, with a few of the words round it.
import { VIEWS, beds, isSide, type One, type Side, type View } from "./beds.svelte";
import { curled, gloss, glossed, neuron } from "./neurons";

/** A stretch of text, and whether it is what was asked for. */
export interface Piece { text: string; hit: boolean }
export interface Hit { key: string; view: View; f: number; one: One; score: number; /** Its words, cut where they were found (worked out for the few that show). */ says: () => Said }
/** Its title; and where else it was found, and what stands there. */
export interface Said { title: Piece[]; where: string; bit: Piece[] }
export interface Answer {
  hits: Hit[];
  /** The flowers of each bed among them. */
  lit: Partial<Record<View, Set<number>>>;
  /** Nothing has every word asked for, and these have some. */
  some: boolean;
  /** What may have been meant, where nothing was found. */
  meant: string | null;
}

/** The characters it knows that are written another way in simplified Chinese: that way first. (里 is one of its own as well.) */
const SIMPLIFIED = "爱愛 来來 还還 儿兒 听聽 梦夢 吗嗎 声聲 时時 见見 岁歲 记記 问問 谁誰 说說 里裏 给給 风風 么麼 轻輕 开開 这這 过過 归歸 会會 点點 们們 长長 唤喚 着著 愿願 为為 没沒 与與 样樣 乐樂 闻聞 间間 远遠 叶葉 头頭 几幾 个個 发髮 买買 识識 丝絲 里裡 写寫 欢歡 后後 红紅 两兩 尽盡 万萬 无無 犹猶 离離 云雲 亲親 寻尋 从從 灯燈 总總 处處 别別 随隨 戏戲 余餘 恋戀 当當 学學 迟遲 让讓 萤螢 飞飛 边邊 于於 猫貓 满滿 谢謝 忆憶 卖賣 许許 尘塵 诗詩 经經 将將 旧舊 泪淚 响響 页頁 华華 汉漢 蓝藍 铃鈴 够夠 树樹 价價 烟煙 换換 诉訴 复復 带帶 怀懷 黄黃 桥橋 盏盞 门門 终終 绣繡 轮輪 觉覺 双雙 话話 纸紙 债債";
const others = new Map<string, string[]>();
for (const [simple, own] of SIMPLIFIED.split(" ").map((pair) => [...pair])) others.set(simple, [...(others.get(simple) ?? []), own]);
/** The characters a typed one may stand for. */
const standsFor = (letter: string) => [...(gloss(letter) ? [letter] : []), ...(others.get(letter) ?? [])];

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const wordsOf = (text: string) => [...text.matchAll(/[\p{Script=Latin}\p{N}]+/gu)].map((found) => plain(found[0]));

/** Something said of a neuron, or a character of its, and how much it is worth to have found it there. */
interface Text { where: string; text: string; words: string[]; worth: number }
interface Sign { where: string; worth: number }
interface Entry { view: View; f: number; one: One; title: string[]; texts: Text[]; signs: Map<string, Sign> }
const books = new Map<View, Entry[]>();
/** What there is to look through in a bed, worked out once. */
export function book(view: View): Entry[] {
  const had = books.get(view), bed = beds.have[view];
  if (had || !bed) return had ?? [];
  const made = bed.ones.map((one, f): Entry => {
    const texts: Text[] = [], signs = new Map<string, Sign>();
    const say = (where: string, text: string | undefined, worth: number) => { if (text) texts.push({ where, text: curled(text), words: wordsOf(text), worth }); };
    const sign = (where: string, list: readonly [string, number][] | undefined, worth: (value: number, i: number) => number) => (list ?? []).forEach(([token, value], i) => { const much = worth(value, i); if (much > (signs.get(token)?.worth ?? 0)) signs.set(token, { where, worth: much }); });
    const often = (from: number) => (times: number) => (times > 3 ? from + (times / 64) * 18 : 0);
    if (view === "mlp") {
      const { label, drivers, peaks, writes } = neuron(one.layer, one.index);
      say("Fires on", label.fires, 60);
      say("Writes", label.writes, 40);
      sign("Fires on", drivers.slice(0, 8), (_, i) => 80 - i * 4);
      sign("Fires on", peaks, often(58));
      sign("Writes", writes, (_, i) => 44 - i * 2);
    } else if (isSide(view)) {
      const { label, peaks, meets, writes } = beds.unit(view, one.layer, one.index)!, met = { ov: "Attends to", q: "Looks for", k: "Found by" }[view];
      say(met, label.meets, view === "ov" ? 62 : 46);
      say("Fires on", label.fires, view === "ov" ? 54 : 60);
      say("Writes", label.writes, 40);
      sign(met, meets, often(view === "ov" ? 62 : 44));
      sign("Fires on", peaks, often(view === "ov" ? 48 : 62));
      sign("Writes", writes, (_, i) => 44 - i * 2);
    }
    return { view, f, one, title: wordsOf(one.title), texts, signs };
  });
  books.set(view, made);
  return made;
}

/** An ID, as far as it goes: its layer, its kind and its number. */
const ID = /^(?:l([01]))?\s*\/?\s*(n|mlp|ov|q|k)?\s*(\d{1,3})?$/;
const viewIn = (letters: string): View => (letters === "n" || letters === "mlp" ? "mlp" : (letters as Side));

/** A word asked for, as it is and without its ending. */
interface Word { kind: "word"; text: string; root: string | null; /** How far each character answers to it, once asked. */ known: Map<string, number> }
interface Mark { kind: "mark"; text: string; tokens: string[] }
type Term = Word | Mark;
function termsOf(query: string): Term[] {
  // (A space alone is a mark that it knows, too.)
  if (query && !query.trim()) return [{ kind: "mark", text: " ", tokens: [" "] }];
  return [...query.trim().matchAll(/[\p{Script=Latin}\p{N}]+|[^\s]/gu)].flatMap(([text]): Term[] => {
    if (/^[\p{Script=Latin}\p{N}]/u.test(text)) { const word = plain(text), end = /(?:ing|ed|s)$/.exec(word)?.[0]; return [{ kind: "word", text: word, root: end && word.length - end.length > 2 ? word.slice(0, -end.length) : null, known: new Map() }]; }
    const tokens = standsFor(text);
    return tokens.length || /[\u3400-\u9fff]/.test(text) ? [{ kind: "mark", text, tokens: tokens.length ? tokens : [text] }] : [];
  });
}
/** Whether a word is the one asked for (2), or begins with it, or is another form of it (1). */
const begins = (word: string, { text, root }: Word) => (word === text ? 2 : word.startsWith(text) && (text.length > 2 || word.length - text.length < 3) || root !== null && word.startsWith(root) && /^(?:e?s|e?d|ing)?$/.test(word.slice(root.length)) ? 1 : 0);
/** How far a character answers to a word: by what it means, or by how it is said. */
function means(token: string, term: Word) {
  let much = term.known.get(token);
  if (much !== undefined) return much;
  const [said, word, meaning] = gloss(token) ?? ["", "", ""], how = Math.max(0, ...wordsOf(meaning).map((one) => begins(one, term)));
  much = plain(word) === term.text ? 1 : how === 2 ? 0.94 : how ? 0.86 : plain(said) === term.text && term.text.length > 1 ? 0.72 : 0;
  term.known.set(token, much);
  return much;
}

/** Where a term is best found in a neuron, and how good that is (0: nowhere). */
interface Place { worth: number; where: string; text: Text | null; token: string | null }
function seek({ view, one, title, texts, signs }: Entry, term: Term): Place {
  let best: Place = { worth: 0, where: "", text: null, token: null };
  const better = (worth: number, where: string, text: Text | null, token: string | null) => { if (worth > best.worth) best = { worth, where, text, token }; };
  const own = texts[0]?.where ?? "";
  if (term.kind === "mark") {
    for (const token of term.tokens) {
      if (one.token === token) better(view === "tokens" ? 99 : 100, own, null, token);
      const sign = signs.get(token);
      if (sign) better(sign.worth, sign.where, null, token);
      // (Any label has a space in it.)
      if (token !== " ") for (const text of texts) if (text.text.includes(token)) better(text.worth - 6, text.where, text, token);
    }
    return best;
  }
  const much = means(one.token, term);
  if (much) better(96 * much, own, null, one.token);
  for (const word of title) { const how = begins(word, term); if (how) better(how === 2 ? 92 : 84, own, null, null); }
  for (const [token, sign] of signs) { if (sign.worth * 0.8 > best.worth) { const much = means(token, term); if (much) better(sign.worth * 0.8 * much, sign.where, null, token); } }
  for (const text of texts) for (const word of text.words) { const how = begins(word, term); if (how) better(text.worth + (how === 2 ? 8 : 0), text.where, text, null); }
  return best;
}

/** A text cut where what was asked for stands in it. */
export function marked(text: string, terms: readonly Term[]): Piece[] {
  const words = terms.filter((term): term is Word => term.kind === "word"), tokens = new Set(terms.flatMap((term) => (term.kind === "mark" ? term.tokens : [])));
  const out: Piece[] = [], add = (piece: string, hit: boolean) => { const last = out.at(-1); if (last && last.hit === hit) last.text += piece; else out.push({ text: piece, hit }); };
  for (const [piece] of text.matchAll(/[\p{Script=Latin}\p{N}]+|./gsu)) add(piece, tokens.has(piece) || /^[\p{Script=Latin}\p{N}]/u.test(piece) && words.some((term) => begins(plain(piece), term)));
  return out;
}
/** Some of a text, from a little before the first of what was asked for. (What the title has said already is left out: most
 * labels begin with it, and go on in brackets or after a colon.) */
function round(text: string, title: string, terms: readonly Term[]): Piece[] {
  const rest = text.startsWith(title) ? text.slice(title.length).replace(/^[\s:;,]+/, "") : text, inside = /^\(([^()]*)\)$/.exec(rest)?.[1] ?? rest;
  const whole = marked(inside || text, terms), first = whole.findIndex(({ hit }) => hit), before = whole.slice(0, Math.max(0, first)).map(({ text: one }) => one).join("");
  if (first < 0 || before.length <= 22) return whole;
  // (From the start of what it stands in, or else from a word's.)
  const near = before.slice(-26), cut = Math.max(near.search(/\((?!‘)[^(]*$/) + 1, near.lastIndexOf(", ") + 1, near.lastIndexOf(": ") + 1), from = cut > 0 ? near.slice(cut).trimStart() : near.slice(near.indexOf(" ") + 1);
  return [{ text: `… ${from}`, hit: false }, ...whole.slice(first)];
}

function shown({ view, f, one, texts }: Entry, places: Place[], terms: Term[], score: number): Hit {
  const says = (): Said => {
    const name = curled(one.title), best = places.reduce((a, b) => (b.worth > a.worth ? b : a), { worth: -1, where: "", text: null, token: null } as Place), { token } = best;
    // What is said there; or if it was found by a character, the words that name it; or that character and what it means.
    const near = best.text ?? texts.find(({ where, text }) => where === best.where && (token !== null ? text.includes(token) : marked(text, terms).some(({ hit }) => hit))) ?? null, entry = token === null ? undefined : gloss(token);
    const bit = near ? round(near.text, name, token !== null ? [...terms, { kind: "mark", text: token, tokens: [token] }] : terms)
      : entry && token ? [{ text: token, hit: true }, { text: ` ${view === "tokens" ? [entry[0], entry[2]].filter(Boolean).join(", ") : `‘${entry[1]}’`}`, hit: false }] : texts[0] ? round(texts[0].text, name, terms) : [];
    return { title: marked(name, terms), where: view === "tokens" ? "" : near?.where ?? (best.where || texts[0]?.where || ""), bit };
  };
  return { key: `${view} ${f}`, view, f, one, score, says };
}

/** Everything there is to find for a query, best first; those of the bed on the tree (`here`) before others as good. Null for an empty one. */
export function search(query: string, here: View): Answer | null {
  if (!query) return null;
  const order = [here, ...VIEWS.filter((view) => view !== here)], all = order.flatMap(book), asked = query.trim().toLowerCase();
  const answer = (hits: Hit[], some = false, meant: string | null = null): Answer => {
    const lit: Answer["lit"] = Object.fromEntries(VIEWS.map((view) => [view, new Set<number>()]));
    for (const { view, f } of hits) lit[view]!.add(f);
    return { hits, lit, some, meant };
  };
  const [, layer, letters, number] = asked.match(ID) ?? [];
  if (layer || number) {
    const hits = all.filter(({ view, one }) => (view === "tokens" ? !layer && !letters && one.index === Number(number) : (!layer || one.layer === Number(layer)) && (!letters || viewIn(letters) === view) && (!number || one.index === Number(number))));
    return answer(hits.map((entry) => shown(entry, [], [], 0)));
  }
  const terms = termsOf(query);
  if (!terms.length) return answer([]);
  const rank = (every: boolean) => all.flatMap((entry) => {
    const places = terms.map((term) => seek(entry, term)), found = places.filter(({ worth }) => worth > 0);
    if (every ? found.length < terms.length : !found.length) return [];
    return [shown(entry, places, terms, found.reduce((sum, { worth }) => sum + worth, 0) / terms.length + (entry.view === here ? 3 : 0) + entry.one.open * 3)];
  }).sort((a, b) => b.score - a.score);
  const hits = rank(true);
  if (hits.length) return answer(hits);
  const meant = nearest(terms), some = terms.length > 1 ? rank(false) : [];
  return answer(some, some.length > 0, meant);
}

// --- what may have been meant ---------------------------------------------------------------------------------------
let vocabulary: Map<string, number> | null = null;
function known() {
  if (vocabulary) return vocabulary;
  vocabulary = new Map();
  const add = (word: string) => { if (word.length > 2 && !/\d/.test(word)) vocabulary!.set(word, (vocabulary!.get(word) ?? 0) + 1); };
  for (const token of glossed) wordsOf(gloss(token)!.slice(1).join(" ")).forEach(add);
  for (const view of VIEWS) for (const { title, texts } of book(view)) { title.forEach(add); for (const { words } of texts) words.forEach(add); }
  return vocabulary;
}
/** How many letters apart two words are: changed, added, left out, or two that changed places. */
function apart(a: string, b: string, most: number) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let [two, one]: number[][] = [[], Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) row.push(Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? two[j - 2] + 1 : 99));
    [two, one] = [one, row];
  }
  return one[b.length];
}
function nearest(terms: Term[]): string | null {
  let changed = false;
  const words = terms.map((term) => {
    if (term.kind === "mark" || term.text.length < 3) return term.text;
    const most = term.text.length < 5 ? 1 : 2;
    let best = term.text, least = most + 1, often = 0;
    for (const [word, times] of known()) {
      if (begins(word, term)) return term.text;
      const far = apart(term.text, word, most);
      if (far < least || far === least && far <= most && times > often) [best, least, often] = [word, far, times];
    }
    if (best !== term.text) changed = true;
    return best;
  });
  return changed ? words.join(" ") : null;
}
