/**
 * چیدمان قطعات روی ورق مقوا و شیت روکش.
 *
 * اصول (سند §۷ و §۸):
 *  - هیچ چیدمانی hardcode نیست؛ برای هر ابعاد محاسبه واقعی انجام می‌شود.
 *  - چرخش ۹۰ درجه بررسی می‌شود.
 *  - هیچ placement از مرز ورق/شیت بیرون نمی‌زند (assertPlacement).
 *  - برای مقوا، چیدمان «ترکیبی» و «ورق‌های جداگانه» مقایسه و کم‌مصرف‌ترین
 *    راهبرد معتبر انتخاب می‌شود؛ مبنا «دست کامل» = یک کفی + یک درب است.
 */
import type { PartDimensions } from './geometry';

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
  setsPerSheet: number;
  usedAreaMm2: number;
  sheetAreaMm2: number;
  wastePercent: number;
  /** محدوده مصرف‌شده (برای گزارش «۸۳۰×۱۱۹۰») */
  usedWidthMm: number;
  usedLengthMm: number;
}

const EPS = 1e-6;

export function ceilSafe(value: number): number {
  return Math.ceil(value - 1e-9);
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** آیا همه اجزا داخل مرز هستند؟ (کنترل نهایی قبل از خروجی) */
export function placementsFit(layout: SheetLayout): boolean {
  return layout.rows.every((row) =>
    row.pieces.every(
      (p) =>
        p.x >= -EPS &&
        p.y >= -EPS &&
        p.x + p.w <= layout.sheetWidthMm + EPS &&
        p.y + p.h <= layout.sheetLengthMm + EPS,
    ),
  );
}

function percentWaste(used: number, total: number): number {
  if (total <= 0) return 100;
  return round2(((total - used) / total) * 100);
}

function finalize(
  sheetWidthMm: number,
  sheetLengthMm: number,
  rows: LayoutRow[],
  kindCount: { base: number; lid: number },
): SheetLayout {
  const pieces = rows.flatMap((r) => r.pieces);
  const usedArea = pieces.reduce((sum, p) => sum + p.w * p.h, 0);
  const usedWidth = pieces.reduce((max, p) => Math.max(max, p.x + p.w), 0);
  const usedLength = rows.reduce((max, r) => Math.max(max, r.y + r.height), 0);
  const layout: SheetLayout = {
    sheetWidthMm,
    sheetLengthMm,
    rows,
    baseCount: kindCount.base,
    lidCount: kindCount.lid,
    setsPerSheet: Math.min(kindCount.base, kindCount.lid),
    usedAreaMm2: usedArea,
    sheetAreaMm2: sheetWidthMm * sheetLengthMm,
    wastePercent: percentWaste(usedArea, sheetWidthMm * sheetLengthMm),
    usedWidthMm: Math.round(usedWidth * 100) / 100,
    usedLengthMm: Math.round(usedLength * 100) / 100,
  };
  if (!placementsFit(layout)) {
    throw new Error('چیدمان از مرز ورق بیرون زد — این یک باگ است و نباید به UI برسد.');
  }
  return layout;
}

interface RowPattern {
  width: number;
  height: number;
  baseCount: number;
  lidCount: number;
  pieces: { x: number; w: number; h: number; kind: PieceKind; rotated: boolean }[];
}

/**
 * الگوهای ردیف ممکن: قطعات کنار هم با ارتفاع مشترک (بلندترین قطعه ردیف)،
 * هر قطعه با جهت اصلی یا چرخیده ۹۰ درجه.
 */
function generateRowPatterns(base: Size2D, lid: Size2D, sheetWidthMm: number): RowPattern[] {
  const patterns: RowPattern[] = [];
  const seen = new Set<string>();

  const baseOrientations = [
    { w: base.w, h: base.h, rotated: false },
    { w: base.h, h: base.w, rotated: true },
  ];
  const lidOrientations = [
    { w: lid.w, h: lid.h, rotated: false },
    { w: lid.h, h: lid.w, rotated: true },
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

            const height = Math.max(nb > 0 ? bo.h : 0, nl > 0 ? lo.h : 0);
            patterns.push({ width, height, baseCount: nb, lidCount: nl, pieces });
          }
        }
      }
    }
  }

  return patterns;
}

const MAX_STATES_PER_HEIGHT = 60;

interface StackState {
  base: number;
  lid: number;
  rows: number[];
}

function score(state: StackState): number {
  return Math.min(state.base, state.lid) * 1000 + state.base + state.lid;
}

/**
 * بهترین چیدمان «ردیف‌های پشت‌سرهم» روی یک ورق.
 * معیار: بیشترین دست کامل، سپس بیشترین قطعه، سپس کمترین پرت.
 * تضمین بهینه‌بودن جهانی ندارد (فقط چیدمان‌های shelf بررسی می‌شوند).
 */
export function packSheet(base: Size2D, lid: Size2D, sheetWidthMm: number, sheetLengthMm: number): SheetLayout | null {
  const patterns = generateRowPatterns(base, lid, sheetWidthMm).filter((p) => p.height <= sheetLengthMm + EPS);
  if (patterns.length === 0) return null;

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

  return finalize(sheetWidthMm, sheetLengthMm, rows, { base: best.base, lid: best.lid });
}

/** چیدمان شبکه‌ای یک نوع قطعه با انتخاب بهترین جهت. */
export function layoutSinglePiece(
  piece: Size2D,
  sheetWidthMm: number,
  sheetLengthMm: number,
  kind: PieceKind = 'base',
): SheetLayout | null {
  const variants = [
    { w: piece.w, h: piece.h, rotated: false },
    { w: piece.h, h: piece.w, rotated: true },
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
  return finalize(sheetWidthMm, sheetLengthMm, layoutRows, {
    base: kind === 'base' ? count : 0,
    lid: kind === 'lid' ? count : 0,
  });
}

/* -------------------------------------------------------------------------- */
/*                                   روکش                                     */
/* -------------------------------------------------------------------------- */

export interface CoverPlan {
  sheetWidthMm: number;
  sheetLengthMm: number;
  pattern: 'combined' | 'separate-sheets';
  setsPerSheet: number;
  basePerSheet: number;
  lidPerSheet: number;
  layout: SheetLayout | null;
  layouts: SheetLayout[];
  wastePercent: number;
  /** تعداد شیت پایه (بدون ضایعات) */
  baseSheetsNeeded: number;
  /** تعداد شیت پس از اعمال ضایعات */
  sheetsNeeded: number;
  baseSheetsNeededOnly: number | null;
  lidSheetsNeededOnly: number | null;
  overflow: boolean;
  error: string | null;
}

function coverSheetsBase(plan: Pick<CoverPlan, 'pattern' | 'setsPerSheet' | 'basePerSheet' | 'lidPerSheet'>, sets: number): number {
  if (sets <= 0) return 0;
  if (plan.pattern === 'separate-sheets') {
    if (plan.basePerSheet <= 0 || plan.lidPerSheet <= 0) return 0;
    return ceilSafe(sets / plan.basePerSheet) + ceilSafe(sets / plan.lidPerSheet);
  }
  return plan.setsPerSheet > 0 ? ceilSafe(sets / plan.setsPerSheet) : 0;
}

export const COVER_OVERFLOW_ERROR =
  'روکش کفی یا درب روی شیت انتخابی جا نمی‌شود. اندازه شیت روکش یا ابعاد جعبه را بررسی کنید.';

/**
 * چیدمان روکش: اول «ترکیبی» (کفی و درب روی یک شیت) بررسی می‌شود و اگر ممکن
 * بود همان انتخاب است؛ در غیر این صورت شیت‌های جداگانه کفی/درب.
 */
export function planCoverCutting(input: {
  cover: PartDimensions;
  sheetWidthMm: number;
  sheetLengthMm: number;
  quantity: number;
  wastePercent: number;
}): CoverPlan {
  const { cover, sheetWidthMm, sheetLengthMm } = input;
  const quantity = Math.max(0, Math.trunc(input.quantity));
  const wastePercent = Math.max(0, input.wastePercent || 0);
  const base: Size2D = { w: cover.baseWidthMm, h: cover.baseLengthMm };
  const lid: Size2D = { w: cover.lidWidthMm, h: cover.lidLengthMm };

  const combined = packSheet(base, lid, sheetWidthMm, sheetLengthMm);

  if (combined && combined.baseCount >= 1 && combined.lidCount >= 1) {
    const setsPerSheet = Math.min(combined.baseCount, combined.lidCount);
    const baseSheets = quantity > 0 ? ceilSafe(quantity / setsPerSheet) : 0;
    const sheets = quantity > 0 ? applyWasteCeil(quantity / setsPerSheet, wastePercent) : 0;
    return {
      sheetWidthMm,
      sheetLengthMm,
      pattern: 'combined',
      setsPerSheet,
      basePerSheet: combined.baseCount,
      lidPerSheet: combined.lidCount,
      layout: combined,
      layouts: [combined],
      wastePercent: combined.wastePercent,
      baseSheetsNeeded: baseSheets,
      sheetsNeeded: sheets,
      baseSheetsNeededOnly: null,
      lidSheetsNeededOnly: null,
      overflow: false,
      error: null,
    };
  }

  const baseLayout = layoutSinglePiece(base, sheetWidthMm, sheetLengthMm, 'base');
  const lidLayout = layoutSinglePiece(lid, sheetWidthMm, sheetLengthMm, 'lid');
  const baseOnly = baseLayout?.baseCount ?? 0;
  const lidOnly = lidLayout?.lidCount ?? 0;

  if (baseOnly > 0 && lidOnly > 0 && baseLayout && lidLayout) {
    const baseSheets = quantity > 0 ? ceilSafe(quantity / baseOnly) : 0;
    const lidSheets = quantity > 0 ? ceilSafe(quantity / lidOnly) : 0;
    const baseWithWaste = quantity > 0 ? applyWasteCeil(quantity / baseOnly, wastePercent) : 0;
    const lidWithWaste = quantity > 0 ? applyWasteCeil(quantity / lidOnly, wastePercent) : 0;
    const totalUsed = baseLayout.usedAreaMm2 + lidLayout.usedAreaMm2;
    return {
      sheetWidthMm,
      sheetLengthMm,
      pattern: 'separate-sheets',
      setsPerSheet: Math.min(baseOnly, lidOnly),
      basePerSheet: baseOnly,
      lidPerSheet: lidOnly,
      layout: baseLayout,
      layouts: [baseLayout, lidLayout],
      wastePercent: percentWaste(totalUsed, 2 * sheetWidthMm * sheetLengthMm),
      baseSheetsNeeded: baseSheets + lidSheets,
      sheetsNeeded: baseWithWaste + lidWithWaste,
      baseSheetsNeededOnly: baseWithWaste,
      lidSheetsNeededOnly: lidWithWaste,
      overflow: false,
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
    layout: null,
    layouts: [],
    wastePercent: 100,
    baseSheetsNeeded: 0,
    sheetsNeeded: 0,
    baseSheetsNeededOnly: null,
    lidSheetsNeededOnly: null,
    overflow: true,
    error: COVER_OVERFLOW_ERROR,
  };
}

function applyWasteCeil(raw: number, wastePercent: number): number {
  if (!Number.isFinite(wastePercent) || wastePercent <= 0) return ceilSafe(raw);
  return ceilSafe(raw * (1 + wastePercent / 100));
}

/** تعداد شیت روکش برای تعداد ست مشخص (با ضایعات) */
export function coverSheetsForSets(plan: CoverPlan, sets: number): number {
  return coverSheetsBase(plan, sets);
}

/* -------------------------------------------------------------------------- */
/*                                   مقوا                                     */
/* -------------------------------------------------------------------------- */

export type BoardPattern = 'combined' | 'separate-sheets';

export interface BoardPlan {
  pattern: BoardPattern;
  label: string;
  basePerSheet: number;
  lidPerSheet: number;
  setsPerSheet: number;
  layouts: SheetLayout[];
  sheetWidthMm: number;
  sheetLengthMm: number;
  wastePercent: number;
  sheetsNeeded: number;
  baseSheetsNeeded: number | null;
  lidSheetsNeeded: number | null;
}

export interface BoardPlanResult {
  chosen: BoardPlan | null;
  alternatives: BoardPlan[];
  setsWithWaste: number;
  boardSheets: number;
  error: string | null;
}

export const BOARD_OVERFLOW_ERROR =
  'قطعات مقوا روی ورق انتخابی جا نمی‌شوند. اندازه ورق یا ابعاد جعبه را بررسی کنید.';

/**
 * انتخاب کم‌مصرف‌ترین راهبرد شیت‌بندی مقوا.
 * مبنا: تعداد «دست کامل» (کفی + درب) با احتساب ضایعات؛ هزینه نیز بر اساس همان
 * تعداد ورق کامل محاسبه می‌شود.
 */
export function planBoardCutting(input: {
  board: PartDimensions;
  sheetWidthMm: number;
  sheetLengthMm: number;
  quantity: number;
  wastePercent: number;
}): BoardPlanResult {
  const { board, sheetWidthMm, sheetLengthMm, quantity } = input;
  const wastePercent = Math.max(0, input.wastePercent || 0);
  const base: Size2D = { w: board.baseWidthMm, h: board.baseLengthMm };
  const lid: Size2D = { w: board.lidWidthMm, h: board.lidLengthMm };

  const setsWithWaste = ceilSafe(Math.max(0, Math.trunc(quantity)) * (1 + wastePercent / 100));
  const alternatives: BoardPlan[] = [];

  const combinedLayout = packSheet(base, lid, sheetWidthMm, sheetLengthMm);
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

  const baseOnlyLayout = layoutSinglePiece(base, sheetWidthMm, sheetLengthMm, 'base');
  const lidOnlyLayout = layoutSinglePiece(lid, sheetWidthMm, sheetLengthMm, 'lid');
  const basePerSheet = baseOnlyLayout?.baseCount ?? 0;
  const lidPerSheet = lidOnlyLayout?.lidCount ?? 0;
  if (basePerSheet > 0 && lidPerSheet > 0 && baseOnlyLayout && lidOnlyLayout) {
    const baseSheetsNeeded = ceilSafe(setsWithWaste / basePerSheet);
    const lidSheetsNeeded = ceilSafe(setsWithWaste / lidPerSheet);
    const layouts = [baseOnlyLayout, lidOnlyLayout];
    const totalUsed = layouts.reduce((sum, l) => sum + l.usedAreaMm2, 0);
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
    return { chosen: null, alternatives: [], setsWithWaste, boardSheets: 0, error: BOARD_OVERFLOW_ERROR };
  }

  const sorted = [...alternatives].sort((a, b) => {
    const diff = a.sheetsNeeded - b.sheetsNeeded;
    if (diff !== 0) return diff;
    if (b.setsPerSheet !== a.setsPerSheet) return b.setsPerSheet - a.setsPerSheet;
    return a.wastePercent - b.wastePercent;
  });

  const chosen = sorted[0]!;
  return { chosen, alternatives: sorted, setsWithWaste, boardSheets: chosen.sheetsNeeded, error: null };
}
