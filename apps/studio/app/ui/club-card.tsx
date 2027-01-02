import { ShowScene, showLook } from "@stage/ui";
import "./club-card.css";

// The club card (S100, S181, S184): a picture with the club on it. Clubs have no picture of their own, so
// it is the design language's picture for a card without one, chosen by seed (docs/design/README.md).
// flush drops the space under the card when what follows starts right under it.
export function ClubCard({ seed, slug, name, line, flush }: {
  seed: string;
  slug: string;
  name: string;
  line: string;
  flush?: boolean;
}) {
  return (
    <div className={flush ? "s-club s-club-flush" : "s-club"}>
      <ShowScene scene={showLook(seed).scene} />
      <div className="s-club-text">
        <small className="email">/{slug}</small>
        <b>{name}</b>
        <span>{line}</span>
      </div>
    </div>
  );
}
