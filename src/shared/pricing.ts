/**
 * هسته محاسبات فاز اول: هندسه جعبه دوتکه، شیت‌بندی مقوا و روکش، و قیمت‌گذاری.
 * این ماژول pure است، به UI، دیتابیس یا DOM وابسته نیست و هم در Worker و هم در تست‌ها استفاده می‌شود.
 */

/** ثابت‌های پیش‌فرض فرمول. هرگز در چند نقطه تکرار نشوند؛ همیشه از snapshot تنظیمات خوانده می‌شوند. */
export const DEFAULT_FORMULA_CONSTANTS = {
  /** BOARD_TRIM بر حسب میلی‌متر */
  boardTrimMm: 15,
  /** LID_CLEARANCE بر حسب میلی‌متر */
  lidClearanceMm: 5,
  /** COVER_TURN_IN بر حسب میلی‌متر */
  coverTurnInMm: 31,
} as const;

export interface FormulaConstants {
  boardTrimMm: number;
  lidClearanceMm: number;
  coverTurnInMm: number;
}

export interface BoxInput {
  /** عرض داخلی جعبه (mm) */
  widthMm: number;
  /** طول داخلی جعبه (mm) */
  lengthMm: number;
  /** ارتفاع کفی (mm) */
  baseHeightMm: number;
  /** ارتفاع درب (mm) */
  lidHeightMm: number;
}

export interface PartDimensions {
  baseWidthMm: number;
  baseLengthMm: number;
  lidWidthMm: number;
  lidLengthMm: number;
}

export interface CoverDimensions {
  baseWidthMm: number;
  baseLengthMm: number;
  lidWidthMm: number;
  lidLengthMm: number;
}

export interface ExpandedDimensions {
  board: PartDimensions;
  cover: CoverDimensions;
}

/**
 * ابعاد گسترده مقوا و روکش یک جعبه دوتکه معمولی را محاسبه می‌کند.
 * ورودی و خروجی بر حسب میلی‌متر است و خروجی به نزدیک‌ترین میلی‌متر گرد می‌شود.
 */
export function computeExpandedDimensions(input: BoxInput, constants: FormulaConstants): ExpandedDimensions {
  const { widthMm: W, lengthMm: L, baseHeightMm: Hbase, lidHeightMm: Hlid } = input;
  const { boardTrimMm, lidClearanceMm, coverTurnInMm } = constants;

  return {
    board: {
      baseWidthMm: Math.round(W + 2 * Hbase + boardTrimMm),
      baseLengthMm: Math.round(L + 2 * Hbase + boardTrimMm),
      lidWidthMm: Math.round(W + lidClearanceMm + 2 * Hlid + boardTrimMm),
      lidLengthMm: Math.round(L + lidClearanceMm + 2 * Hlid + boardTrimMm),
    },
    cover: {
      baseWidthMm: Math.round(W + 2 * Hbase + coverTurnInMm),
      baseLengthMm: Math.round(L + 2 * Hbase + coverTurnInMm),
      lidWidthMm: Math.round(W + lidClearanceMm + 2 * Hlid + coverTurnInMm),
      lidLengthMm: Math.round(L + lidClearanceMm + 2 * Hlid + coverTurnInMm),
    },
  };
}

/* -------------------------------------------------------------------------- */
/*                            چیدمان روی ورق / شیت                            */
/* -------------------------------------------------------------------------- */

export interface Size2D {
  w: number;
  h: number;
}

export type PieceKind = 'base' | 'lid';

export interface Placement {
  x: number;
  y: number;
  w: number;
  h: number;
  rotated: boolean;
  kind: PieceKind;
}

export interface LayoutRow {
  y: number;
  height: number;
  pieces: Placement[];
}

export interface SheetLayout {
  sheetWidthMm: number;
  sheetLengthMm: number;
  rows: LayoutRow[];
  baseCount: number;
  lidCount: number;
  /** حداکثر ست کامل (کفی + درب) روی یک شیت */
  setsPerSheet: number;
  usedAreaMm2: number;
  sheetAreaMm2: number;
  wastePercent: number;
}

const EPS = 1e-6;

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** انتخاب آخرین بازه‌ای که حداقل تیراژ آن از تیراژ سفارش بیشتر نیست. */
export function tierForQuantity<T extends { minQuantity: number }>(quantity: number, tiers: readonly T[]): T | null {
  let selected: T | null = null;
  for (const tier of tiers) {
    if (tier.minQuantity <= quantity && (!selected || tier.minQuantity > selected.minQuantity)) selected = tier;
  }
  return selected;
}

/** گردکردن به بالا با تلورانس ممیز شناور (مثلاً 2.0000000001 → 2) */
export function ceilSafe(value: number): number {
  return Math.ceil(value - 1e-9);
}

interface RowPattern {
  width: number;
  height: number;
  baseCount: number;
  lidCount: number;
  pieces: { x: number; w: number; h: number; kind: PieceKind; rotated: boolean }[];
}

/**
 * الگوهای ردیف ممکن را می‌سازد. در هر ردیف، قطعات کنار هم با ارتفاع مشترک
 * (ارتفاع بلندترین قطعه ردیف) چیده می‌شوند و می‌توانند ۰ یا ۹۰ درجه چرخیده باشند.
 * این پایه الگوریتم "قفسه‌ای / shelf" است.
 */
function generateRowPatterns(
  base: Size2D,
  lid: Size2D,
  sheetWidthMm: number,
  allowRotation = true,
): RowPattern[] {
  const patterns: RowPattern[] = [];
  const seen = new Set<string>();

  const baseOrientations = [
    { w: base.w, h: base.h, rotated: false },
    ...(allowRotation ? [{ w: base.h, h: base.w, rotated: true }] : []),
  ];
  const lidOrientations = [
    { w: lid.w, h: lid.h, rotated: false },
    ...(allowRotation ? [{ w: lid.h, h: lid.w, rotated: true }] : []),
  ];

  for (const bo of baseOrientations) {
    for (const lo of lidOrientations) {
      if (bo.w > sheetWidthMm + EPS || lo.w > sheetWidthMm + EPS) continue;
      const maxBase = Math.floor((sheetWidthMm + EPS) / bo.w);
      const maxLid = Math.floor((sheetWidthMm + EPS) / lo.w);
      for (let nb = 0; nb <= maxBase; nb += 1) {
        for (let nl = 0; nl <= maxLid; nl += 1) {
          if (nb === 0 && nl === 0) continue;
          for (const baseFirst of [true, false]) {
            const width = nb * bo.w + nl * lo.w;
            if (width > sheetWidthMm + EPS) continue;
            const key = `${bo.w}x${bo.h}#${lo.w}x${lo.h}#${nb}#${nl}#${baseFirst}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const pieces: RowPattern['pieces'] = [];
            let x = 0;
            const pushBase = () => {
              for (let i = 0; i < nb; i += 1) {
                pieces.push({ x, w: bo.w, h: bo.h, kind: 'base', rotated: bo.rotated });
                x += bo.w;
              }
            };
            const pushLid = () => {
              for (let i = 0; i < nl; i += 1) {
                pieces.push({ x, w: lo.w, h: lo.h, kind: 'lid', rotated: lo.rotated });
                x += lo.w;
              }
            };
            if (baseFirst) {
              pushBase();
              pushLid();
            } else {
              pushLid();
              pushBase();
            }

            const height = Math.max(
              nb > 0 ? bo.h : 0,
              nl > 0 ? lo.h : 0,
            );
            patterns.push({ width, height, baseCount: nb, lidCount: nl, pieces });
          }
        }
      }
    }
  }

  return patterns;
}

const MAX_STATES_PER_HEIGHT = 60;

function score(state: StackState): number {
  return Math.min(state.base, state.lid) * 1000 + state.base + state.lid;
}

interface StackState {
  base: number;
  lid: number;
  rows: number[];
}

/**
 * بهترین چیدمان ستون‌بندی (ردیف‌های پشت سر هم) را روی یک ورق پیدا می‌کند.
 * معیار: بیشترین تعداد ست کامل، سپس بیشترین تعداد قطعه، سپس کمترین پرت.
 *
 * محدودیت: فقط چیدمان‌های نوع shelf/potential-guillotine بررسی می‌شوند؛
 * این الگوریتم تضمین بهینه‌بودن جهانی (global optimum) نمی‌دهد.
 */
export function packSheet(base: Size2D, lid: Size2D, sheetWidthMm: number, sheetLengthMm: number, allowRotation = true): SheetLayout | null {
  const patterns = generateRowPatterns(base, lid, sheetWidthMm, allowRotation).filter((p) => p.height <= sheetLengthMm + EPS);
  if (patterns.length === 0) return null;

  // DP روی ارتفاع مصرف‌شده؛ در هر ارتفاع مجموعه‌ای از حالت‌های غیرمغلوب نگه داشته می‌شود.
  const maxY = Math.floor(sheetLengthMm + EPS);
  const buckets: StackState[][] = Array.from({ length: maxY + 1 }, () => []);
  buckets[0]!.push({ base: 0, lid: 0, rows: [] });

  for (let y = 0; y <= maxY; y += 1) {
    const bucket = buckets[y]!;
    for (let si = 0; si < bucket.length; si += 1) {
      const state = bucket[si]!;
      for (let pi = 0; pi < patterns.length; pi += 1) {
        const pattern = patterns[pi]!;
        const newY = y + pattern.height;
        if (newY > maxY + EPS) continue;
        const target = buckets[newY]!;
        const candidate: StackState = {
          base: state.base + pattern.baseCount,
          lid: state.lid + pattern.lidCount,
          rows: [...state.rows, pi],
        };
        let dominated = false;
        for (const existing of target) {
          if (existing.base >= candidate.base && existing.lid >= candidate.lid) {
            dominated = true;
            break;
          }
        }
        if (dominated) continue;
        for (let i = target.length - 1; i >= 0; i -= 1) {
          const existing = target[i]!;
          if (candidate.base >= existing.base && candidate.lid >= existing.lid) target.splice(i, 1);
        }
        target.push(candidate);
        if (target.length > MAX_STATES_PER_HEIGHT) {
          target.sort((a, b) => score(b) - score(a));
          target.length = MAX_STATES_PER_HEIGHT;
        }
      }
    }
  }

  let best: StackState | null = null;
  let bestSets = 0;
  let bestPieces = 0;
  for (let y = 0; y <= maxY; y += 1) {
    for (const state of buckets[y]!) {
      const sets = Math.min(state.base, state.lid);
      const pieces = state.base + state.lid;
      if (sets > bestSets || (sets === bestSets && pieces > bestPieces)) {
        best = state;
        bestSets = sets;
        bestPieces = pieces;
      }
    }
  }

  if (!best || best.rows.length === 0) return null;

  const rows: LayoutRow[] = [];
  let cursorY = 0;
  for (const pi of best.rows) {
    const pattern = patterns[pi]!;
    rows.push({
      y: cursorY,
      height: pattern.height,
      pieces: pattern.pieces.map((p) => ({
        x: p.x,
        y: cursorY,
        w: p.w,
        h: p.h,
        rotated: p.rotated,
        kind: p.kind,
      })),
    });
    cursorY += pattern.height;
  }

  const allPieces = rows.flatMap((r) => r.pieces);
  const usedArea = allPieces.reduce((sum, p) => sum + p.w * p.h, 0);

  return {
    sheetWidthMm,
    sheetLengthMm,
    rows,
    baseCount: best.base,
    lidCount: best.lid,
    setsPerSheet: bestSets,
    usedAreaMm2: usedArea,
    sheetAreaMm2: sheetWidthMm * sheetLengthMm,
    wastePercent: percentWaste(usedArea, sheetWidthMm * sheetLengthMm),
  };
}

function percentWaste(used: number, total: number): number {
  if (total <= 0) return 100;
  return round2(((total - used) / total) * 100);
}

/** حداکثر تعداد یک قطعه تکی که در یک شیت جا می‌شود (با چرخش ۰ یا ۹۰ درجه). */
export function countSinglePiecePerSheet(piece: Size2D, sheetWidthMm: number, sheetLengthMm: number): number {
  const variants = [
    { w: piece.w, h: piece.h },
    { w: piece.h, h: piece.w },
  ];
  let best = 0;
  for (const v of variants) {
    if (v.w > sheetWidthMm + EPS || v.h > sheetLengthMm + EPS) continue;
    const cols = Math.floor((sheetWidthMm + EPS) / v.w);
    const rows = Math.floor((sheetLengthMm + EPS) / v.h);
    best = Math.max(best, cols * rows);
  }
  return best;
}

export type BoardPattern = 'combined' | 'separate-sheets';

export interface BoardPlan {
  pattern: BoardPattern;
  label: string;
  /** تعداد کفی روی یک ورق (در چیدمان ترکیبی؛ در حالت جداگانه: بازده ورق کفی) */
  basePerSheet: number;
  /** تعداد درب روی یک ورق */
  lidPerSheet: number;
  /** بیشترین ست کامل قابل تولید از یک ورق در این راهبرد */
  setsPerSheet: number;
  /** نقشه (های) ورق. در حالت جداگانه: [ورق کفی، ورق درب] */
  layouts: SheetLayout[];
  sheetWidthMm: number;
  sheetLengthMm: number;
  /** میانگین پرت وزنی راهبرد */
  wastePercent: number;
  /** تعداد ورق موردنیاز برای تیراژ همین سفارش (با احتساب ضایعات) */
  sheetsNeeded: number;
  /** فقط در حالت ورق‌های جداگانه: تعداد ورق کفی و درب */
  baseSheetsNeeded: number | null;
  lidSheetsNeeded: number | null;
}

/** تعداد ورق موردنیاز یک راهبرد برای تعداد مشخصی ست کامل */
export function sheetsForSets(plan: BoardPlan, sets: number): number {
  if (plan.pattern === 'combined') {
    return plan.setsPerSheet > 0 ? ceilSafe(sets / plan.setsPerSheet) : 0;
  }
  const base = plan.basePerSheet > 0 ? ceilSafe(sets / plan.basePerSheet) : 0;
  const lid = plan.lidPerSheet > 0 ? ceilSafe(sets / plan.lidPerSheet) : 0;
  return base + lid;
}

export interface BoardPlanInput {
  board: PartDimensions;
  sheetWidthMm: number;
  sheetLengthMm: number;
  /** تیراژ (تعداد جعبه) برای انتخاب اقتصادی‌ترین راهبرد */
  quantity: number;
  wastePercent: number;
  allowRotation?: boolean;
}

export interface BoardPlanResult {
  chosen: BoardPlan | null;
  alternatives: BoardPlan[];
  /** تعداد ست موردنیاز با احتساب ضایعات */
  setsWithWaste: number;
  boardSheets: number;
  error: string | null;
}

/** چیدمان روکش (کفی و درب) روی یک شیت */
export interface CoverPlanInput {
  cover: CoverDimensions;
  sheetWidthMm: number;
  sheetLengthMm: number;
}

export interface CoverPlan {
  sheetWidthMm: number;
  sheetLengthMm: number;
  pattern: 'combined' | 'separate-sheets';
  /** در حالت ترکیبی بازده ست کامل در هر شیت؛ در حالت جداگانه صرفاً کمینه بازده دو شیت اختصاصی است. */
  setsPerSheet: number;
  basePerSheet: number;
  lidPerSheet: number;
  /** برای سازگاری نمایش: در حالت ترکیبی همان نقشه واحد و در حالت جداگانه اولین نقشه است. */
  layout: SheetLayout | null;
  /** یک نقشه در حالت ترکیبی؛ دو نقشه کفی و درب در حالت جداگانه. */
  layouts: SheetLayout[];
  wastePercent: number;
  /** تعداد کل شیت موردنیاز برای تیراژ همین سفارش */
  sheetsNeeded: number;
  baseSheetsNeeded: number | null;
  lidSheetsNeeded: number | null;
  error: string | null;
}

/** تعداد شیت روکش موردنیاز برای تعداد مشخصی ست */
export function coverSheetsForSets(plan: CoverPlan, sets: number): number {
  if (plan.pattern === 'separate-sheets') {
    if (plan.basePerSheet <= 0 || plan.lidPerSheet <= 0) return 0;
    return ceilSafe(sets / plan.basePerSheet) + ceilSafe(sets / plan.lidPerSheet);
  }
  return plan.setsPerSheet > 0 ? ceilSafe(sets / plan.setsPerSheet) : 0;
}

export function planCoverCutting(input: CoverPlanInput & { quantity?: number }): CoverPlan {
  const { cover, sheetWidthMm, sheetLengthMm } = input;
  const quantity = Math.max(0, Math.trunc(input.quantity ?? 0));
  const base: Size2D = { w: cover.baseWidthMm, h: cover.baseLengthMm };
  const lid: Size2D = { w: cover.lidWidthMm, h: cover.lidLengthMm };

  const layout = packSheet(base, lid, sheetWidthMm, sheetLengthMm);

  if (!layout || layout.baseCount < 1 || layout.lidCount < 1) {
    const baseLayout = layoutSinglePiece(base, sheetWidthMm, sheetLengthMm, 'base');
    const lidLayout = layoutSinglePiece(lid, sheetWidthMm, sheetLengthMm, 'lid');
    const baseOnly = baseLayout?.baseCount ?? 0;
    const lidOnly = lidLayout?.lidCount ?? 0;
    if (baseOnly > 0 && lidOnly > 0 && baseLayout && lidLayout) {
      const baseSheetsNeeded = quantity > 0 ? ceilSafe(quantity / baseOnly) : 0;
      const lidSheetsNeeded = quantity > 0 ? ceilSafe(quantity / lidOnly) : 0;
      const totalUsedArea = baseLayout.usedAreaMm2 + lidLayout.usedAreaMm2;
      return {
        sheetWidthMm,
        sheetLengthMm,
        pattern: 'separate-sheets',
        setsPerSheet: Math.min(baseOnly, lidOnly),
        basePerSheet: baseOnly,
        lidPerSheet: lidOnly,
        layout: baseLayout,
        layouts: [baseLayout, lidLayout],
        wastePercent: percentWaste(totalUsedArea, 2 * sheetWidthMm * sheetLengthMm),
        sheetsNeeded: baseSheetsNeeded + lidSheetsNeeded,
        baseSheetsNeeded,
        lidSheetsNeeded,
        error: null,
      };
    }
    return {
      sheetWidthMm,
      sheetLengthMm,
      pattern: 'combined',
      setsPerSheet: 0,
      basePerSheet: baseOnly,
      lidPerSheet: lidOnly,
      layout,
      layouts: layout ? [layout] : [],
      wastePercent: 100,
      sheetsNeeded: 0,
      baseSheetsNeeded: null,
      lidSheetsNeeded: null,
      error: 'روکش کفی یا درب روی شیت انتخابی جا نمی‌شود. اندازه شیت روکش یا ابعاد جعبه را بررسی کنید.',
    };
  }

  const setsPerSheet = Math.min(layout.baseCount, layout.lidCount);
  return {
    sheetWidthMm,
    sheetLengthMm,
    pattern: 'combined',
    setsPerSheet,
    basePerSheet: layout.baseCount,
    lidPerSheet: layout.lidCount,
    layout,
    layouts: [layout],
    wastePercent: layout.wastePercent,
    sheetsNeeded: quantity > 0 ? ceilSafe(quantity / setsPerSheet) : 0,
    baseSheetsNeeded: null,
    lidSheetsNeeded: null,
    error: null,
  };
}

/**
 * بهترین راهبرد شیت‌بندی مقوا را انتخاب می‌کند:
 *  ۱) ورق ترکیبی: کفی و درب روی همان ورق چیده می‌شوند.
 *  ۲) ورق‌های جداگانه: یک ورق فقط کفی و یک ورق فقط درب.
 * معیار انتخاب: کمترین تعداد ورق مصرفی برای همان تیراژ (اقتصادی‌ترین حالت)،
 * سپس بیشترین بازده و کمترین پرت.
 */
export function planBoardCutting(input: BoardPlanInput): BoardPlanResult {
  const { board, sheetWidthMm, sheetLengthMm, quantity, wastePercent, allowRotation = true } = input;
  const base: Size2D = { w: board.baseWidthMm, h: board.baseLengthMm };
  const lid: Size2D = { w: board.lidWidthMm, h: board.lidLengthMm };

  const setsWithWaste = ceilSafe(quantity * (1 + Math.max(0, wastePercent) / 100));

  const combinedLayout = packSheet(base, lid, sheetWidthMm, sheetLengthMm, allowRotation);
  const baseOnlyLayout = layoutSinglePiece(base, sheetWidthMm, sheetLengthMm, 'base', allowRotation);
  const lidOnlyLayout = layoutSinglePiece(lid, sheetWidthMm, sheetLengthMm, 'lid', allowRotation);

  const alternatives: BoardPlan[] = [];

  if (combinedLayout && combinedLayout.baseCount > 0 && combinedLayout.lidCount > 0) {
    const setsPerSheet = Math.min(combinedLayout.baseCount, combinedLayout.lidCount);
    alternatives.push({
      pattern: 'combined',
      label: 'ورق ترکیبی (کفی و درب روی یک ورق)',
      basePerSheet: combinedLayout.baseCount,
      lidPerSheet: combinedLayout.lidCount,
      setsPerSheet,
      layouts: [combinedLayout],
      sheetWidthMm,
      sheetLengthMm,
      wastePercent: combinedLayout.wastePercent,
      sheetsNeeded: setsWithWaste > 0 ? ceilSafe(setsWithWaste / setsPerSheet) : 0,
      baseSheetsNeeded: null,
      lidSheetsNeeded: null,
    });
  }

  const basePerSheet = baseOnlyLayout?.baseCount ?? 0;
  const lidPerSheet = lidOnlyLayout?.lidCount ?? 0;
  if (basePerSheet > 0 && lidPerSheet > 0 && baseOnlyLayout && lidOnlyLayout) {
    const layouts = [baseOnlyLayout, lidOnlyLayout];
    const totalUsed = layouts.reduce((sum, l) => sum + l.usedAreaMm2, 0);
    const baseSheetsNeeded = ceilSafe(setsWithWaste / basePerSheet);
    const lidSheetsNeeded = ceilSafe(setsWithWaste / lidPerSheet);
    alternatives.push({
      pattern: 'separate-sheets',
      label: 'ورق‌های جداگانه (یک ورق کفی، یک ورق درب)',
      basePerSheet,
      lidPerSheet,
      setsPerSheet: Math.min(basePerSheet, lidPerSheet),
      layouts,
      sheetWidthMm,
      sheetLengthMm,
      wastePercent: percentWaste(totalUsed, 2 * sheetWidthMm * sheetLengthMm),
      sheetsNeeded: baseSheetsNeeded + lidSheetsNeeded,
      baseSheetsNeeded,
      lidSheetsNeeded,
    });
  }

  if (alternatives.length === 0) {
    return {
      chosen: null,
      alternatives: [],
      setsWithWaste,
      boardSheets: 0,
      error: 'قطعات مقوا روی ورق انتخابی جا نمی‌شوند. اندازه ورق یا ابعاد جعبه را بررسی کنید.',
    };
  }

  const sorted = [...alternatives].sort((a, b) => {
    const diff = a.sheetsNeeded - b.sheetsNeeded;
    if (diff !== 0) return diff;
    if (b.setsPerSheet !== a.setsPerSheet) return b.setsPerSheet - a.setsPerSheet;
    return a.wastePercent - b.wastePercent;
  });

  const chosen = sorted[0]!;
  return {
    chosen,
    alternatives: sorted,
    setsWithWaste,
    boardSheets: chosen.sheetsNeeded,
    error: null,
  };
}

/** چیدمان شبکه‌ای یک نوع قطعه (روی ورق/شیت)، با انتخاب بهترین جهت */
export function layoutSinglePiece(
  piece: Size2D,
  sheetWidthMm: number,
  sheetLengthMm: number,
  kind: PieceKind = 'base',
  allowRotation = true,
): SheetLayout | null {
  const variants = [
    { w: piece.w, h: piece.h, rotated: false },
    ...(allowRotation ? [{ w: piece.h, h: piece.w, rotated: true }] : []),
  ];
  let best: { v: (typeof variants)[number]; cols: number; rows: number } | null = null;
  for (const v of variants) {
    if (v.w > sheetWidthMm + EPS || v.h > sheetLengthMm + EPS) continue;
    const cols = Math.floor((sheetWidthMm + EPS) / v.w);
    const rows = Math.floor((sheetLengthMm + EPS) / v.h);
    if (cols <= 0 || rows <= 0) continue;
    if (!best || cols * rows > best.cols * best.rows) best = { v, cols, rows };
  }
  if (!best) return null;

  const { v, cols, rows } = best;
  const layoutRows: LayoutRow[] = [];
  for (let r = 0; r < rows; r += 1) {
    const pieces: Placement[] = [];
    for (let c = 0; c < cols; c += 1) {
      pieces.push({ x: c * v.w, y: r * v.h, w: v.w, h: v.h, rotated: v.rotated, kind });
    }
    layoutRows.push({ y: r * v.h, height: v.h, pieces });
  }

  const count = cols * rows;
  const usedArea = count * v.w * v.h;
  return {
    sheetWidthMm,
    sheetLengthMm,
    rows: layoutRows,
    baseCount: kind === 'base' ? count : 0,
    lidCount: kind === 'lid' ? count : 0,
    setsPerSheet: 0,
    usedAreaMm2: usedArea,
    sheetAreaMm2: sheetWidthMm * sheetLengthMm,
    wastePercent: percentWaste(usedArea, sheetWidthMm * sheetLengthMm),
  };
}

/* -------------------------------------------------------------------------- */
/*                                  قیمت‌گذاری                                */
/* -------------------------------------------------------------------------- */

export interface PricingInput {
  boardPricePerSheetToman: number;
  boardSheets: number;
  /** هزینه تجمیعی وقتی کفی و در از نرخ‌های جداگانه استفاده می‌کنند. */
  boardCostToman?: number;
  /** legacy/simple cover rate; detailed cover costs override it when supplied */
  coverPricePerSheetToman: number;
  coverSheets: number;
  coverPaperCostToman?: number;
  cellophaneCostToman?: number;
  coverWasteCostToman?: number;
  fourColorPrintCostToman?: number;
  fourColorZincCostToman?: number;
  uvProductionCostToman?: number;
  uvStencilCostToman?: number;
  uvFilmCostToman?: number;
  /** هزینه ساخت قالب (یک‌بار برای سفارش)؛ از نرخ مقوای کفی یا override استعلام */
  moldCostToman?: number;
  servicesCostToman: number;
  /** هزینه دستی چاپ/سلفون، جدا از هزینه‌های خودکار */
  printCostToman: number;
  accessoriesCostToman: number;
  otherCostToman: number;
  discountToman: number;
  profitPercent: number;
  taxEnabled: boolean;
  taxPercent: number;
}

export interface PricingBreakdown {
  boardCostToman: number;
  coverPaperCostToman: number;
  cellophaneCostToman: number;
  coverWasteCostToman: number;
  coverCostToman: number;
  materialsCostToman: number;
  servicesCostToman: number;
  manualPrintCostToman: number;
  fourColorPrintCostToman: number;
  fourColorZincCostToman: number;
  uvProductionCostToman: number;
  uvStencilCostToman: number;
  uvFilmCostToman: number;
  moldCostToman: number;
  /** جمع هزینه‌های چاپ دستی و خودکار */
  printCostToman: number;
  accessoriesCostToman: number;
  otherCostToman: number;
  baseCostToman: number;
  profitToman: number;
  subtotalToman: number;
  discountToman: number;
  afterDiscountToman: number;
  taxToman: number;
  finalTotalToman: number;
}

/**
 * ترتیب قطعی محاسبه (pure و تست‌شده):
 *  ۱) جمع پایه = مقوا + روکش + خدمات + چاپ + قالب + متعلقات + سایر
 *  ۲) سود درصدی روی جمع پایه
 *  ۳) تخفیف (مبلغ ثابت) از (جمع پایه + سود) کم می‌شود
 *  ۴) مالیات اختیاری روی مبلغ پس از تخفیف
 *  ۵) مبلغ نهایی
 * همه مبالغ به تومان و عدد صحیح گرد می‌شوند.
 */
export function computePricing(input: PricingInput): PricingBreakdown {
  const boardCostToman = Math.round(input.boardCostToman ?? input.boardPricePerSheetToman * input.boardSheets);
  const hasDetailedCoverCosts =
    input.coverPaperCostToman !== undefined ||
    input.cellophaneCostToman !== undefined ||
    input.coverWasteCostToman !== undefined;
  const legacyCoverCostToman = Math.round(input.coverPricePerSheetToman * input.coverSheets);
  const coverPaperCostToman = Math.round(input.coverPaperCostToman ?? (hasDetailedCoverCosts ? 0 : legacyCoverCostToman));
  const cellophaneCostToman = Math.round(input.cellophaneCostToman ?? 0);
  const coverWasteCostToman = Math.round(input.coverWasteCostToman ?? 0);
  const coverCostToman = hasDetailedCoverCosts
    ? coverPaperCostToman + cellophaneCostToman + coverWasteCostToman
    : legacyCoverCostToman;
  const materialsCostToman = boardCostToman + coverCostToman;

  const manualPrintCostToman = Math.round(input.printCostToman);
  const fourColorPrintCostToman = Math.round(input.fourColorPrintCostToman ?? 0);
  const fourColorZincCostToman = Math.round(input.fourColorZincCostToman ?? 0);
  const uvProductionCostToman = Math.round(input.uvProductionCostToman ?? 0);
  const uvStencilCostToman = Math.round(input.uvStencilCostToman ?? 0);
  const uvFilmCostToman = Math.round(input.uvFilmCostToman ?? 0);
  const moldCostToman = Math.round(input.moldCostToman ?? 0);
  const printCostToman =
    manualPrintCostToman +
    fourColorPrintCostToman +
    fourColorZincCostToman +
    uvProductionCostToman +
    uvStencilCostToman +
    uvFilmCostToman;

  const baseCostToman =
    materialsCostToman +
    input.servicesCostToman +
    printCostToman +
    moldCostToman +
    input.accessoriesCostToman +
    input.otherCostToman;

  const profitToman = Math.round((baseCostToman * input.profitPercent) / 100);
  const subtotalToman = baseCostToman + profitToman;
  const discountToman = Math.min(Math.max(0, Math.round(input.discountToman)), subtotalToman);
  const afterDiscountToman = subtotalToman - discountToman;
  const taxToman = input.taxEnabled ? Math.round((afterDiscountToman * Math.max(0, input.taxPercent)) / 100) : 0;

  return {
    boardCostToman,
    coverPaperCostToman,
    cellophaneCostToman,
    coverWasteCostToman,
    coverCostToman,
    materialsCostToman,
    servicesCostToman: input.servicesCostToman,
    manualPrintCostToman,
    fourColorPrintCostToman,
    fourColorZincCostToman,
    uvProductionCostToman,
    uvStencilCostToman,
    uvFilmCostToman,
    moldCostToman,
    printCostToman,
    accessoriesCostToman: input.accessoriesCostToman,
    otherCostToman: input.otherCostToman,
    baseCostToman,
    profitToman,
    subtotalToman,
    discountToman,
    afterDiscountToman,
    taxToman,
    finalTotalToman: afterDiscountToman + taxToman,
  };
}

/** نمایش ریال فقط در خروجی؛ ذخیره‌سازی داخلی به تومان است. */
export function toRial(toman: number): number {
  return toman * 10;
}

/** قیمت یک ورق مقوا از نرخ کیلویی و وزن ورق */
export function boardSheetPrice(pricePerKgToman: number, sheetWeightKg: number): number {
  return Math.round(pricePerKgToman * sheetWeightKg);
}
