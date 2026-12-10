const snow = [
  "100010001",
  "010010010",
  "001111100",
  "001010100",
  "111111111",
  "001010100",
  "001111100",
  "010010010",
  "100010001",
];
export function Mark({ size = 25 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="-1 -1 11 11"
      fill="currentColor"
      shapeRendering="crispEdges"
    >
      {snow.flatMap((row, y) =>
        [...row].map((b, x) =>
          b === "1" ? (
            <rect key={x + "," + y} x={x} y={y} width="1" height="1" />
          ) : null
        )
      )}
    </svg>
  );
}
export function Stamp() {
  return (
    <div className="stamp-set" aria-hidden="true">
      <div className="postmark">
        <span>CHRISTMAS POST</span>
        <strong>25 DEC</strong>
        <small>WINTER MAIL</small>
      </div>
      <div className="stamp">
        <div className="stamp-ink">
          <div className="stamp-line">
            <b>CHRISTMAS</b>
            <b>25</b>
          </div>
          <svg viewBox="0 0 80 58" fill="currentColor" aria-hidden="true">
            <path d="M35 2h4v5h5v3h-5v5h-4v-5h-5V7h5z" />
            <path d="m37 14-9 8h6l-15 11h10L10 45h21l-3 5h18l-4-5h21L46 33h9L41 22h5z" />
            <path d="M6 14h2v3h3v2H8v3H6v-3H3v-2h3zm57 7h2v3h3v2h-3v3h-2v-3h-3v-2h3z" />
          </svg>
          <small>WINTER SERIES</small>
        </div>
      </div>
    </div>
  );
}
