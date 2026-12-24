// What Daughter's neurons are for, as kinds of character: her 382 characters and marks, each sorted once by its main use
// in her verse. A blossom takes the colour of the kind its neuron fires on most.
import { showTip } from "@stdlogits/logprob";
import type { Neuron } from "./neurons";

export interface Kind {
  name: string;
  /** Its pigment, from the foot of a petal to its rim: named for what a Chinese painter would grind for it. */
  pigment: readonly [foot: string, middle: string, rim: string];
  /** The same, strong enough to read as ink: by day and by night. */
  ink: readonly [day: string, night: string];
  /** What is in it, in a few words. */
  note: string;
  holds: string;
}

/** In the order the key gives them (the shaders know each by its place here). */
export const KINDS: readonly Kind[] = [
  // Rouge.
  { name: "People and feeling", note: "Lovers, bodies, longing", pigment: ["#8a1c2a", "#c63f4b", "#eda79f"], ink: ["#a8323f", "#f08e88"], holds: "愛戀喜歡樂笑淚疼怕想念思憶記忘懷願許望夢心情魂意親吻幸寂醉等待期欲要兒女子童娘妹姊姐人君侯漢身手眼耳頭髮面生美好依離逢別盈覺碎老輕暖" },
  // Malachite.
  { name: "Nature and things", note: "Moon, wind, lamps, letters", pigment: ["#3f7358", "#83b090", "#dcead0"], ink: ["#1f6b57", "#8bc9ae"], holds: "月花風雲雨雪霜星天山水江潮流木樹枝葉草梨桃荷朵青日光影螢蝶貓煙塵火香華開落吹飛謝照亮冷寒滴清深衣袖絲燈窗門橋路舟家裏裡中間邊處遠長鈴琴弦歌曲詩字句言名信紙頁音聲響杯酒債價玉珠金色紅白黃藍戲原空直微小點" },
  // Gamboge.
  { name: "Time and number", note: "Years, nights, once, a thousand", pigment: ["#a5661b", "#dfaa48", "#f8e2a9"], ink: ["#8a5a12", "#e3b75f"], holds: "年歲時候今昨明早晚夜宵夕朝午季久永遲初終前後先昔舊故世刻春夏秋冬一二兩三四七十百千萬幾多少半雙寸里次遍新餘每第滿盡慢分重輪片盞" },
  // Wisteria.
  { name: "Actions", note: "Come, go, say, wait for", pigment: ["#64407a", "#a17cb8", "#e4d0ea"], ink: ["#6b4684", "#c6a8dc"], holds: "來去回歸返到行走出入過起住留搬帶穿買賣換給寄寫看見聽聞說話問答叫喚喊唱呼告訴教學做成知識道睡醒尋隨戴繡完夠讓把經至下上" },
  // Indigo.
  { name: "Questions and pauses", note: "What, who, and the marks between lines", pigment: ["#345a88", "#7a9fc8", "#d3e2ee"], ink: ["#345a88", "#98badf"], holds: "~＊。⏎，？！ 誰何什甚怎哪幾麼嗎呢嘛吧呀啊啦兮" },
  // White lead with a little rouge.
  { name: "Grammar", note: "I, you, and the words that join", pigment: ["#c4675c", "#efb9ab", "#fdeae0"], ink: ["#a4523f", "#f1b6a7"], holds: "我你妳她他汝吾自們的之了著地得者所也亦都皆總還又再復更最很太越就才只已曾未不沒無若如像似是為有在於與和及從以而然這那此個可能會敢當將同相共樣猶真方" },
];
const of = new Map<string, number>();
KINDS.forEach(({ holds }, at) => { for (const letter of holds) if (!of.has(letter)) of.set(letter, at); });
/** A character's kind, by its place in KINDS. */
export const kindOf = (letter: string) => of.get(letter);

/** How much of a neuron's firing goes to each kind: of its 64 strongest firings, and of the characters that drive it. */
export function mixOf({ peaks, drivers }: Pick<Neuron, "peaks" | "drivers">): number[] {
  const share = KINDS.map(() => 0);
  for (const list of [peaks, drivers]) {
    const total = list.reduce((sum, [, much]) => sum + Math.max(0, much), 0) || 1;
    for (const [letter, much] of list) { const at = of.get(letter); if (at !== undefined) share[at] += Math.max(0, much) / total / 2; }
  }
  return share;
}
let tint: number | null = null, card: HTMLElement | null = null;
/** Tint the hover card like the petals of a kind; null takes the tint out again. It changes with the card's words, so one
 * that is still fading away keeps its own. */
export function tintTip(kind: number | null) {
  tint = kind;
  if (card?.isConnected) return;
  // (There is no card until the first tip. An empty one makes it, and shows nothing.)
  if (!document.getElementById("tip")) showTip(new DOMRect(), {});
  const made = (card = document.getElementById("tip")!);
  new MutationObserver(() => { if (tint === null) made.style.removeProperty("--petal"); else made.style.setProperty("--petal", KINDS[tint].pigment[1]); }).observe(made, { childList: true });
}
/** The kind a neuron is of, by its place in KINDS. */
export const kindOfNeuron = (neuron: Pick<Neuron, "peaks" | "drivers">) => { const mix = mixOf(neuron); return mix.indexOf(Math.max(...mix)); };
