import { formatNumber } from '../lib/format';
import type { SheetLayout } from '../../shared/pricing';

const COLORS = {
  base: { fill: '#bfdbfe', stroke: '#1d4ed8' },
  lid: { fill: '#fde68a', stroke: '#b45309' },
};

/**
 * نقشه ساده SVG از یک ورق/شیت و محل قطعات.
 * ابعاد به میلی‌متر و به نسبت واقعی رسم می‌شوند.
 */
export function SheetMap({
  layout,
  title,
  ariaLabel,
}: {
  layout: SheetLayout;
  title?: string;
  ariaLabel?: string;
}) {
  const { sheetWidthMm, sheetLengthMm } = layout;
  if (sheetWidthMm <= 0 || sheetLengthMm <= 0) return null;

  // SVG با نسبت واقعی؛ ارتفاع ثابت نگه داشته می‌شود تا نقشه‌ها هم‌اندازه باشند
  const viewHeight = 240;
  const viewWidth = Math.round((sheetWidthMm / sheetLengthMm) * viewHeight);
  const padding = 2;

  return (
    <figure style={{ margin: 0 }}>
      {title ? (
        <figcaption className="tiny muted" style={{ marginBottom: '0.3rem', fontWeight: 600 }}>
          {title}
        </figcaption>
      ) : null}
      <svg
        className="sheet-map"
        viewBox={`0 0 ${viewWidth} ${viewHeight}`}
        role="img"
        aria-label={ariaLabel ?? `نقشه شیت‌بندی ${formatNumber(sheetWidthMm)} در ${formatNumber(sheetLengthMm)} میلی‌متر`}
        preserveAspectRatio="xMidYMid meet"
      >
        <rect
          x={padding}
          y={padding}
          width={viewWidth - padding * 2}
          height={viewHeight - padding * 2}
          fill="#ffffff"
          stroke="#94a3b8"
          strokeWidth={0.8}
        />
        {layout.rows.map((row, rowIndex) =>
          row.pieces.map((piece, pieceIndex) => {
            const palette = COLORS[piece.kind];
            const x = (piece.x / sheetWidthMm) * viewWidth;
            const y = (piece.y / sheetLengthMm) * viewHeight;
            const w = (piece.w / sheetWidthMm) * viewWidth;
            const h = (piece.h / sheetLengthMm) * viewHeight;
            const showLabel = w > 26 && h > 14;
            return (
              <g key={`${rowIndex}-${pieceIndex}`}>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={palette.fill}
                  stroke={palette.stroke}
                  strokeWidth={0.7}
                />
                {showLabel ? (
                  <text x={x + w / 2} y={y + h / 2 + 3} textAnchor="middle" fontSize={Math.min(9, w / 4)}>
                    {formatNumber(piece.w)}×{formatNumber(piece.h)}
                  </text>
                ) : null}
              </g>
            );
          }),
        )}
        <text x={viewWidth / 2} y={viewHeight - 5} textAnchor="middle" fontSize={8} fill="#475569">
          {formatNumber(sheetWidthMm)} × {formatNumber(sheetLengthMm)} میلی‌متر
        </text>
      </svg>
    </figure>
  );
}

export function SheetLegend({ showLid = true }: { showLid?: boolean }) {
  return (
    <div className="legend">
      <span>
        <span className="legend__swatch" style={{ background: COLORS.base.fill, border: `1px solid ${COLORS.base.stroke}` }} />
        کفی
      </span>
      {showLid ? (
        <span>
          <span className="legend__swatch" style={{ background: COLORS.lid.fill, border: `1px solid ${COLORS.lid.stroke}` }} />
          درب
        </span>
      ) : null}
    </div>
  );
}
