import { Mascot, type MascotName } from "./mascots";

// The card colors of the design language (docs/design/README.md, 색). Black text stays above
// 4.5:1 on every one of them.
export type Tone = "yellow" | "pink" | "blue" | "red" | "green" | "purple";

// The colors a show can take as its accent (UC-07), in the order the studio offers them. They are
// the card colors, so a show card in its accent keeps black text readable.
export const accentTones: readonly { tone: Tone; color: string; name: string }[] = [
  { tone: "yellow", color: "#FFDA37", name: "노랑" },
  { tone: "pink", color: "#FFB5D6", name: "분홍" },
  { tone: "blue", color: "#5799FF", name: "파랑" },
  { tone: "red", color: "#FF7062", name: "빨강" },
  { tone: "green", color: "#42D38E", name: "초록" },
  { tone: "purple", color: "#B798FA", name: "보라" },
];

const showTones: Tone[] = ["yellow", "purple", "blue", "green", "pink", "red"];
const scenes = ["day", "night", "dusk"] as const;
export type Scene = (typeof scenes)[number];

function hash(seed: string) {
  let value = 0;
  for (const char of seed) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return value;
}

// A show keeps its card color and picture wherever it is listed, so both follow the show, not its
// place in a list: the color is its accent, or one picked by its id when it has none. An accent
// that is not a card color, which only the API can set, is not drawn, so text stays readable.
export function showLook(seed: string, accentColor?: string | null): { tone: Tone; scene: Scene } {
  const value = hash(seed);
  const accent = accentTones.find(({ color }) => color === accentColor?.toUpperCase());
  return {
    tone: accent?.tone ?? showTones[value % showTones.length],
    scene: scenes[Math.floor(value / showTones.length) % scenes.length],
  };
}

// The picture panel of a show card until shows have posters (#29).
export function ShowScene({ scene }: { scene: Scene }) {
  const mascot: MascotName = scene === "night" ? "speaker" : scene === "dusk" ? "ticket" : "mic";
  return (
    <div className={`show-scene scene-${scene}`} aria-hidden="true">
      {scene === "night" && <span className="scene-moon" />}
      <Mascot name={mascot} light={scene === "night"} className="scene-mascot" />
    </div>
  );
}
