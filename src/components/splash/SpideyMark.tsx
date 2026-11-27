/**
 * The Spidey OS symbol: an outer orbit, a two-ring hexagonal web held by six
 * threads, a centre node and a teal "purpose" arc travelling along the orbit.
 *
 * Every stroke uses pathLength={1}, so the splash screen can draw any part with
 * a simple stroke-dashoffset animation, whatever its real length.
 */

const C = 60; // centre of the 120 × 120 view box
const ORBIT = 46;

const point = (radius: number, degrees: number) => {
  const a = (degrees * Math.PI) / 180;
  return `${(C + radius * Math.cos(a)).toFixed(2)} ${(C + radius * Math.sin(a)).toFixed(2)}`;
};

const hexagon = (radius: number) =>
  `M${[0, 1, 2, 3, 4, 5].map((i) => point(radius, -90 + i * 60)).join(" L")} Z`;

const THREAD_ANGLES = [-90, -30, 30, 90, 150, 210];

export function SpideyMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 120 120"
      fill="none"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <circle
        className="mark-orbit"
        cx={C}
        cy={C}
        r={ORBIT}
        pathLength={1}
        transform={`rotate(-90 ${C} ${C})`}
      />
      <g className="mark-threads">
        {THREAD_ANGLES.map((angle, i) => (
          <path
            key={angle}
            className="mark-thread"
            style={{ ["--i" as string]: i }}
            d={`M${point(9, angle)} L${point(ORBIT - 4, angle)}`}
            pathLength={1}
          />
        ))}
      </g>
      <path className="mark-web mark-web-outer" d={hexagon(33)} pathLength={1} />
      <path className="mark-web mark-web-inner" d={hexagon(20)} pathLength={1} />
      <g className="mark-arc-group">
        <circle
          className="mark-arc"
          cx={C}
          cy={C}
          r={ORBIT}
          pathLength={1}
          transform={`rotate(-90 ${C} ${C})`}
        />
      </g>
      <circle className="mark-halo" cx={C} cy={C} r={6} />
      <circle className="mark-node" cx={C} cy={C} r={5} />
    </svg>
  );
}
