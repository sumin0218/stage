// The STAGE mascots (docs/design/README.md, 캐릭터). Flat colors with a black outline, drawn for
// decoration only: every one is hidden from screen readers, so the text around it has to carry
// the meaning.

export type MascotName = "mic" | "ticket" | "envelope" | "letter" | "speaker";

const ink = "#151410";

interface DrawingProps {
  sparkles: boolean;
  light?: boolean;
}

// A four-point sparkle centered on x, y with radius r.
function sparkle(x: number, y: number, r: number) {
  const k = r * 0.16;
  return `M${x} ${y - r}Q${x + k} ${y - k} ${x + r} ${y}Q${x + k} ${y + k} ${x} ${y + r}Q${x - k} ${y + k} ${x - r} ${y}Q${x - k} ${y - k} ${x} ${y - r}Z`;
}

function Sparkles({ points, color = ink }: { points: [number, number, number][]; color?: string }) {
  return <path d={points.map(([x, y, r]) => sparkle(x, y, r)).join("")} fill={color} />;
}

function Legs({ left, right, top, bottom }: { left: number; right: number; top: number; bottom: number }) {
  return (
    <>
      <path d={`M${left + 4} ${top} L${left} ${bottom} M${right - 4} ${top} L${right} ${bottom}`} stroke={ink} strokeWidth="6" strokeLinecap="round" />
      <ellipse cx={left - 8} cy={bottom + 3} rx="11" ry="6" fill={ink} />
      <ellipse cx={right + 8} cy={bottom + 3} rx="11" ry="6" fill={ink} />
    </>
  );
}

function Eyes({ x1, x2, y, look = 2 }: { x1: number; x2: number; y: number; look?: number }) {
  return (
    <>
      <ellipse cx={x1} cy={y} rx="8" ry="10" fill="#fff" stroke={ink} strokeWidth="3" />
      <ellipse cx={x2} cy={y} rx="8" ry="10" fill="#fff" stroke={ink} strokeWidth="3" />
      <circle cx={x1 + look} cy={y + 2} r="4" fill={ink} />
      <circle cx={x2 + look} cy={y + 2} r="4" fill={ink} />
    </>
  );
}

// light draws the arms white, for when the arms stand out over the dark page.
function Mic({ sparkles, light }: DrawingProps) {
  return (
    <svg viewBox="0 0 200 190">
      {sparkles && <Sparkles points={[[30, 70, 11], [172, 40, 9]]} />}
      <ellipse cx="100" cy="182" rx="56" ry="7" fill={ink} />
      <Legs left={88} right={112} top={152} bottom={172} />
      <path d="M84 114 Q62 118 52 100 M116 114 Q140 108 146 88" stroke={light ? "#fff" : ink} strokeWidth="5" fill="none" strokeLinecap="round" />
      <circle cx="51" cy="98" r="7" fill="#fff" stroke={ink} strokeWidth="3" />
      <circle cx="147" cy="86" r="7" fill="#fff" stroke={ink} strokeWidth="3" />
      <rect x="82" y="94" width="36" height="62" rx="12" fill="#FF7062" stroke={ink} strokeWidth="4" />
      <rect x="76" y="90" width="48" height="12" rx="5" fill={ink} />
      <circle cx="100" cy="56" r="40" fill="#fff" stroke={ink} strokeWidth="4" />
      <path d="M70 38 H130 M63 54 H137 M65 70 H135" stroke={ink} strokeWidth="4" strokeOpacity=".14" />
      <Eyes x1={88} x2={113} y={56} />
      <path d="M92 76 Q100 82 108 76" stroke={ink} strokeWidth="3.5" fill="none" strokeLinecap="round" />
    </svg>
  );
}

function Ticket({ sparkles }: DrawingProps) {
  return (
    <svg viewBox="0 0 190 170">
      {sparkles && <Sparkles points={[[22, 40, 10], [172, 18, 9]]} />}
      <Legs left={76} right={112} top={124} bottom={146} />
      <g transform="rotate(8 95 80)">
        <path d="M36 38 H154 V64 A12 12 0 0 0 154 88 V120 H36 V88 A12 12 0 0 0 36 64 Z" fill="#FF9ECA" stroke={ink} strokeWidth="4" strokeLinejoin="round" />
        <path d="M120 44 V114" stroke={ink} strokeWidth="3" strokeDasharray="6 6" />
        <Eyes x1={66} x2={90} y={72} />
        <path d="M70 94 Q79 102 88 94" stroke={ink} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        <path d="M137 62 L141 71 L150 72 L143 78 L145 87 L137 82 L129 87 L131 78 L124 72 L133 71 Z" fill="#FFDA37" stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

function Envelope({ sparkles }: DrawingProps) {
  return (
    <svg viewBox="0 0 200 170">
      {sparkles && <Sparkles points={[[18, 56, 10], [184, 30, 9]]} />}
      <Legs left={82} right={118} top={136} bottom={152} />
      <g transform="rotate(-6 100 84)">
        <rect x="35" y="40" width="130" height="94" rx="10" fill="#fff" stroke={ink} strokeWidth="4" />
        <path d="M39 46 L100 92 L161 46" fill="none" stroke={ink} strokeWidth="4" strokeLinejoin="round" />
        <circle cx="100" cy="92" r="9" fill="#FFDA37" stroke={ink} strokeWidth="3" />
        <Eyes x1={78} x2={122} y={110} look={1} />
        <path d="M93 122 Q100 128 107 122" stroke={ink} strokeWidth="3" fill="none" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function Letter({ sparkles }: DrawingProps) {
  return (
    <svg viewBox="0 0 200 180">
      {sparkles && <Sparkles points={[[20, 60, 10], [184, 26, 9]]} />}
      <Legs left={82} right={118} top={146} bottom={162} />
      <g transform="rotate(6 100 92)">
        <path d="M35 66 L100 24 L165 66 Z" fill="#fff" stroke={ink} strokeWidth="4" strokeLinejoin="round" />
        <rect x="55" y="32" width="90" height="56" rx="6" fill="#FFDA37" stroke={ink} strokeWidth="3.5" />
        <path d="M72 50 H128" stroke={ink} strokeWidth="5" strokeLinecap="round" />
        <rect x="35" y="66" width="130" height="78" rx="8" fill="#fff" stroke={ink} strokeWidth="4" />
        <path d="M39 140 L100 104 L161 140" fill="none" stroke={ink} strokeWidth="3.5" strokeLinejoin="round" />
        <Eyes x1={80} x2={120} y={86} look={1} />
        <path d="M94 98 Q100 103 106 98" stroke={ink} strokeWidth="3" fill="none" strokeLinecap="round" />
      </g>
    </svg>
  );
}

// light draws the sparkles and the sound white, for a dark picture.
function Speaker({ sparkles, light }: DrawingProps) {
  const glow = light ? "#fff" : ink;
  return (
    <svg viewBox="0 0 180 180">
      {sparkles && <Sparkles points={[[22, 40, 9], [160, 70, 8]]} color={glow} />}
      <ellipse cx="90" cy="172" rx="44" ry="6" fill={ink} />
      <Legs left={76} right={104} top={146} bottom={162} />
      <rect x="40" y="22" width="100" height="126" rx="14" fill="#FFDA37" stroke={ink} strokeWidth="4" />
      <circle cx="68" cy="52" r="13" fill="#fff" stroke={ink} strokeWidth="4" />
      <circle cx="112" cy="52" r="13" fill="#fff" stroke={ink} strokeWidth="4" />
      <circle cx="70" cy="54" r="5" fill={ink} />
      <circle cx="114" cy="54" r="5" fill={ink} />
      <circle cx="90" cy="106" r="30" fill="#fff" stroke={ink} strokeWidth="4" />
      <circle cx="90" cy="106" r="13" fill={ink} />
      <path d="M150 46 Q158 36 154 26 M158 58 Q170 46 164 32" stroke={glow} strokeWidth="3.5" fill="none" strokeLinecap="round" />
    </svg>
  );
}

const drawings = { mic: Mic, ticket: Ticket, envelope: Envelope, letter: Letter, speaker: Speaker };

export function Mascot({ name, sparkles = true, light = false, className }: {
  name: MascotName;
  sparkles?: boolean;
  light?: boolean;
  className?: string;
}) {
  const Drawing = drawings[name];
  return (
    <span className={className ? `mascot ${className}` : "mascot"} aria-hidden="true">
      <Drawing sparkles={sparkles} light={light} />
    </span>
  );
}
