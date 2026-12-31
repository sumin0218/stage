// Line icons from the confirmed mockup: a 24 grid, a 1.85 stroke in the text color.
const paths = {
  back: "M14 4l-8 8 8 8",
  next: "M9 5l7 7-7 7",
  outward: "M5 19 19 5M6 5h13v13",
  ticket: "M2 5h20v4a3 3 0 0 0 0 6v4H2v-4a3 3 0 0 0 0-6zM15 5v2m0 4v2m0 4v2",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size }: { name: IconName; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
  );
}
