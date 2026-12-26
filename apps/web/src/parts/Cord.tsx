/** The coiled cord of a telephone, drawn as you scroll. */
const LOOPS = 34;
const STEP = 34;
const path = () => {
  const points: string[] = [];
  for (let i = 0; i <= LOOPS * 16; i++) {
    const angle = (i / 16) * 2 * Math.PI;
    const x = 40 + (i / 16) * STEP + 21 * Math.sin(angle);
    const sag = 34 * Math.sin((i / (LOOPS * 16)) * Math.PI);
    points.push(`${x.toFixed(1)} ${(34 + sag + 21 * Math.cos(angle)).toFixed(1)}`);
  }
  return `M-40 ${34 + 21} L${points.join(" L")} L1280 ${34 + 21}`;
};
const CORD = path();

export const Cord = () => (
  <svg className="cord" viewBox="0 0 1240 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path pathLength="1" d={CORD} />
  </svg>
);
