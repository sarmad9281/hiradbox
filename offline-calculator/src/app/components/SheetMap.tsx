import { formatNumber, formatPercent } from '../../engine/jalali';
import type { SheetLayout } from '../../engine/pricing';

/**
 * نقشه شیت — مستقیماً از داده چیدمان موتور رسم می‌شود (بدون هیچ منبع بیرونی).
 * محور خارجی = طول شیت، محور داخلی = عرض شیت (هر دو میلی‌متر).
 */
export function SheetMap({
  layout,
  title,
}: {
  layout: SheetLayout | null | undefined;
  title: string;
}) {
  if (!layout || layout.rows.length === 0) return null;

  // هر شیت به یک واحد نرمال تبدیل می‌شود تا مقایسه شیت‌ها (مثلاً ۵۰۰×۷۰۰ با
  // ۱۲۰۰×۸۸۰) یکسان و بدون سرریز در ستون کنار نمایش داده شود.
  const padding = 10;
  const normW = 100;
  const normH = 100;
  const scale = Math.min(normW / layout.sheetWidthMm, normH / layout.sheetLengthMm);
  const sheetW = layout.sheetWidthMm * scale;
  const sheetH = layout.sheetLengthMm * scale;
  const viewW = sheetW + padding * 2;
  const viewH = sheetH + padding * 2;

  // همه اجزا باید داخل شیت بمانند؛ اگر موتور عددی بیرون بدهد، همان‌جا بریده می‌شود
  // تا نقشه گمراه‌کننده نباشد (خودِ محاسبه مقادیر باگ‌دار را استفاده نمی‌کند).
  const overflow = layout.rows.some((row) =>
    row.pieces.some((piece) => piece.x + piece.w > layout.sheetWidthMm + 0.5 || piece.y + piece.h > layout.sheetLengthMm + 0.5),
  );

  return (
    <div className="sheetmap">
      <svg
        className="sheetmap__svg"
        viewBox={`0 0 ${viewW} ${viewH}`}
        role="img"
        aria-label={`${title} — ${formatNumber(layout.baseCount)} کفی و ${formatNumber(layout.lidCount)} درب روی شیت ${formatNumber(layout.sheetWidthMm)} در ${formatNumber(layout.sheetLengthMm)} میلی‌متر`}
      >
        <rect x={0} y={0} width={viewW} height={viewH} fill="#f8fafc" />
        <rect
          x={padding}
          y={padding}
          width={sheetW}
          height={sheetH}
          fill="#ffffff"
          stroke="#94a3b8"
          strokeWidth={1.5}
        />
        {overflow ? (
          <text x={viewW / 2} y={14} textAnchor="middle" fontSize={9} fill="#b91c1c">
            بخشی از اجزا از شیت بیرون است — این چیدمان را مبنا نگیرید
          </text>
        ) : null}
        {layout.rows.map((row, rowIndex) =>
          row.pieces.map((piece, pieceIndex) => {
            const isBase = piece.kind === 'base';
            return (
              <g key={`${rowIndex}-${pieceIndex}`}>
                <rect
                  x={padding + piece.x * scale}
                  y={padding + piece.y * scale}
                  width={piece.w * scale}
                  height={piece.h * scale}
                  fill={isBase ? '#bae6fd' : '#fde68a'}
                  stroke={isBase ? '#0369a1' : '#b45309'}
                  strokeWidth={1}
                />
                {piece.w * scale > 26 && piece.h * scale > 12 ? (
                  <text
                    x={padding + (piece.x + piece.w / 2) * scale}
                    y={padding + (piece.y + piece.h / 2) * scale}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={Math.max(6.5, Math.min(12, (piece.w * scale) / 6))}
                    fill="#0f172a"
                    direction="ltr"
                  >
                    {formatNumber(piece.w)}×{formatNumber(piece.h)}
                  </text>
                ) : null}
              </g>
            );
          }),
        )}
      </svg>
      <div className="tiny muted" style={{ padding: '0.3rem 0.5rem' }}>
        {title} — شیت {formatNumber(layout.sheetWidthMm)}×{formatNumber(layout.sheetLengthMm)} میلی‌متر
        {` — پرت ${formatPercent(layout.wastePercent)}`}
      </div>
    </div>
  );
}

export function SheetLegend() {
  return (
    <div className="tiny muted" style={{ display: 'flex', gap: '0.9rem', marginTop: '0.35rem' }}>
      <span>
        <span
          style={{
            display: 'inline-block',
            width: 10,
            height: 10,
            background: '#bae6fd',
            border: '1px solid #0369a1',
            marginInlineEnd: 4,
          }}
        />
        کفی
      </span>
      <span>
        <span
          style={{
            display: 'inline-block',
            width: 10,
            height: 10,
            background: '#fde68a',
            border: '1px solid #b45309',
            marginInlineEnd: 4,
          }}
        />
        درب
      </span>
    </div>
  );
}
