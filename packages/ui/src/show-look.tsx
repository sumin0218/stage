import { Mascot, type MascotName } from "./mascots";

// The card colors of the design language (docs/design/README.md, 색). Black text stays above
// 4.5:1 on every one of them.
export type Tone = "yellow" | "pink" | "blue" | "red" | "green" | "purple";

const scenes = ["day", "night", "dusk"] as const;
export type Scene = (typeof scenes)[number];

function hash(seed: string) {
  let value = 0;
  for (const char of seed) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return value;
}

// A show keeps its picture wherever it is listed, so the picture follows the show, not its place in
// a list. Shows have no color of their own: each app draws them in its color, LIVE pink and STUDIO
// yellow (D55).
export function showLook(seed: string): { scene: Scene } {
  return { scene: scenes[hash(seed) % scenes.length] };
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
