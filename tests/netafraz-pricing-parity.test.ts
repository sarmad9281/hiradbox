/**
 * برابری فرمول‌ها: src/shared/pricing.ts (مرجع) در برابر netafraz/app Pricing.php
 * هر ورودی هم در TS و هم در PHP اجرا می‌شود و خروجی JSON-به-JSON مقایسه می‌شود.
 * نیازمند PHP محلی: متغیر محیطی HIRADBOX_PHP یا `php` در PATH.
 * (در CI گیت‌هاب php از پیش نصب است؛ در محیط محلی از build ابزار TASK-003.)
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FORMULA_CONSTANTS as C,
  boardSheetPrice,
  ceilSafe,
  computeExpandedDimensions,
  computePricing,
  layoutSinglePiece,
  packSheet,
  planBoardCutting,
  planCoverCutting,
  round2,
  tierForQuantity,
  toRial,
} from '../src/shared/pricing';
import { computeQuote } from '../src/shared/quote-engine';

const PHP_BIN =
  process.env.HIRADBOX_PHP ??
  (existsSync('/home/user/hiradbox/tmp/toolchain/prefix/php/bin/php')
    ? '/home/user/hiradbox/tmp/toolchain/prefix/php/bin/php'
    : 'php');
const HARNESS = path.join(__dirname, '..', 'netafraz', 'tests', 'php', 'pricing-harness.php');

type Case = { fn: string; args: unknown[] };

function runPhp(cases: Case[]): unknown[] {
  const out = execFileSync(PHP_BIN, [HARNESS], {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  return JSON.parse(out);
}

/** PRNG تکرارشونده برای ورودی‌های تصادفی */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildCases(): { cases: Case[]; tsRun: () => unknown[] } {
  const cases: Case[] = [];
  const tsResults: unknown[] = [];
  const push = (fn: string, args: unknown[], tsCall: () => unknown) => {
    cases.push({ fn, args });
    tsResults.push(tsCall());
  };

  // — ابعاد گسترده —
  const boxInputs = [
    { widthMm: 200, lengthMm: 300, baseHeightMm: 50, lidHeightMm: 30 },
    { widthMm: 627, lengthMm: 827, baseHeightMm: 431, lidHeightMm: 20 },
    { widthMm: 100.5, lengthMm: 150.25, baseHeightMm: 40.75, lidHeightMm: 25.5 },
    { widthMm: 1, lengthMm: 1, baseHeightMm: 1, lidHeightMm: 1 },
    { widthMm: 2000, lengthMm: 3000, baseHeightMm: 500, lidHeightMm: 300 },
  ];
  const rand = mulberry32(20261208);
  for (let i = 0; i < 12; i++) {
    boxInputs.push({
      widthMm: Math.round(rand() * 4000 * 100) / 100,
      lengthMm: Math.round(rand() * 4000 * 100) / 100,
      baseHeightMm: Math.round(rand() * 600 * 10) / 10,
      lidHeightMm: Math.round(rand() * 400 * 10) / 10,
    });
  }
  for (const input of boxInputs) {
    const variants = [C, { boardTrimMm: 10, lidClearanceMm: 3, coverTurnInMm: 20 }];
    for (const consts of variants) {
      push('computeExpandedDimensions', [input, consts], () =>
        computeExpandedDimensions(input, consts as typeof C),
      );
    }
  }

  // — توابع کمکی —
  for (const [p, w] of [
    [50000, 3.2],
    [43500, 2.75],
    [0, 1],
    [123456, 0.001],
  ] as const) {
    push('boardSheetPrice', [p, w], () => boardSheetPrice(p, w));
  }
  for (const v of [1234, 0, -5, 0.1, 2.5, -2.5]) {
    push('toRial', [v], () => toRial(v));
  }
  for (const v of [0, 1, 1.0000000001, 2.0000000009, 2.999999999, -1.2]) {
    push('ceilSafe', [v], () => ceilSafe(v));
  }
  for (const v of [25.456, 1.005, 2.55, -1.25, 0, 99.995, 10.005]) {
    push('round2', [v], () => round2(v));
  }
  const tiers = [
    { minQuantity: 1, percent: 15 },
    { minQuantity: 2000, percent: 8 },
    { minQuantity: 3000, percent: 7 },
    { minQuantity: 4000, percent: 6 },
  ];
  for (const q of [0, 1, 1999, 2000, 3500, 99999]) {
    push('tierForQuantity', [q, tiers], () => tierForQuantity(q, tiers));
  }

  // — شیت‌بندی —
  const dims = computeExpandedDimensions(
    { widthMm: 200, lengthMm: 300, baseHeightMm: 50, lidHeightMm: 30 },
    C,
  );
  const dimsTall = computeExpandedDimensions({ widthMm: 627, lengthMm: 827, baseHeightMm: 431, lidHeightMm: 40 }, C);
  const sheets: [number, number][] = [
    [700, 1000],
    [1010, 700],
    [1220, 2440],
    [600, 600],
    [250, 250],
    [315, 415], // دقیقاً اندازهٔ قطعه
  ];
  for (const [sw, sl] of sheets) {
    for (const d of [dims, dimsTall]) {
      const base = { w: d.board.baseWidthMm, h: d.board.baseLengthMm };
      const lid = { w: d.board.lidWidthMm, h: d.board.lidLengthMm };
      push('packSheet', [base, lid, sw, sl], () => packSheet(base, lid, sw, sl));
      push(
        'layoutSinglePiece',
        [{ w: d.cover.baseWidthMm, h: d.cover.baseLengthMm }, sw, sl, 'base'],
        () => layoutSinglePiece({ w: d.cover.baseWidthMm, h: d.cover.baseLengthMm }, sw, sl, 'base'),
      );
    }
  }

  // — راهبردهای برد/روکش —
  const boardInputs = [
    { board: dims.board, sheetWidthMm: 700, sheetLengthMm: 1000, quantity: 500, wastePercent: 15 },
    { board: dims.board, sheetWidthMm: 1010, sheetLengthMm: 700, quantity: 5000, wastePercent: 8 },
    { board: dims.board, sheetWidthMm: 1220, sheetLengthMm: 2440, quantity: 50, wastePercent: 0 },
    { board: dimsTall.board, sheetWidthMm: 700, sheetLengthMm: 1000, quantity: 1200, wastePercent: 7 },
    { board: dims.board, sheetWidthMm: 200, sheetLengthMm: 200, quantity: 10, wastePercent: 15 },
  ];
  for (const input of boardInputs) {
    push('planBoardCutting', [input], () => planBoardCutting(input));
  }

  const coverInputs = [
    { cover: dims.cover, sheetWidthMm: 700, sheetLengthMm: 1000, quantity: 500 },
    { cover: dims.cover, sheetWidthMm: 1010, sheetLengthMm: 700, quantity: 3000 },
    { cover: dimsTall.cover, sheetWidthMm: 700, sheetLengthMm: 1000, quantity: 100 },
    { cover: dims.cover, sheetWidthMm: 300, sheetLengthMm: 300, quantity: 20 },
  ];
  for (const input of coverInputs) {
    push('planCoverCutting', [input], () => planCoverCutting(input));
  }

  // — قیمت‌گذاری —
  const pricingInputs = [
    {
      boardPricePerSheetToman: 160000,
      boardSheets: 42,
      coverPricePerSheetToman: 5000,
      coverSheets: 40,
      servicesCostToman: 100000,
      printCostToman: 50000,
      accessoriesCostToman: 0,
      otherCostToman: 0,
      discountToman: 10000,
      profitPercent: 20,
      taxEnabled: true,
      taxPercent: 9,
    },
    {
      boardPricePerSheetToman: 160000,
      boardSheets: 42,
      coverPricePerSheetToman: 0,
      coverSheets: 40,
      coverPaperCostToman: 35000,
      cellophaneCostToman: 12000,
      coverWasteCostToman: 7000,
      fourColorPrintCostToman: 450000,
      fourColorZincCostToman: 6800000,
      uvProductionCostToman: 4500000,
      uvStencilCostToman: 1000000,
      uvFilmCostToman: 250000,
      servicesCostToman: 0,
      printCostToman: 0,
      accessoriesCostToman: 15000,
      otherCostToman: 5000,
      discountToman: 0,
      profitPercent: 35,
      taxEnabled: false,
      taxPercent: 0,
    },
    {
      boardPricePerSheetToman: 0,
      boardSheets: 0,
      coverPricePerSheetToman: 0,
      coverSheets: 0,
      coverPaperCostToman: 0,
      servicesCostToman: 0,
      printCostToman: 0,
      accessoriesCostToman: 0,
      otherCostToman: 0,
      discountToman: 999999999,
      profitPercent: 0,
      taxEnabled: true,
      taxPercent: -5,
    },
  ];
  for (const input of pricingInputs) {
    push('computePricing', [input], () => computePricing(input));
  }

  // — computeQuote کامل (با و بدون overrideهای همین استعلام) —
  const quoteInput = {
    widthMm: 200,
    lengthMm: 300,
    baseHeightMm: 50,
    lidHeightMm: 30,
    quantity: 1000,
    extraCoverSheets: 0,
    fourColorPrintEnabled: false,
    uvEnabled: false,
    uvAreaWidthCm: 0,
    uvAreaHeightCm: 0,
    uvFilmCostToman: 0,
    servicesCostToman: 0,
    printCostToman: 0,
    accessoriesCostToman: 0,
    otherCostToman: 0,
    discountToman: 0,
    profitPercent: 0,
    taxEnabled: false,
    taxPercent: 0,
  };
  const quoteMaterials = {
    board: {
      id: 'board-1',
      title: 'مقوا',
      thicknessMm: 2,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      pricePerKgToman: 50000,
      sheetWeightKg: 3.2,
      moldCostToman: 10771200,
    },
    cover: {
      id: 'cover-1',
      title: 'گلاسه',
      kind: 'custom',
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      pricePerSheetToman: 12000,
    },
  };
  const quoteSettings = {
    coverPaperGsm: 130,
    coverPaperPricePerGramToman: 550,
    cellophanePricePerCm2Toman: 4,
    coverWasteTiers: [{ minQuantity: 1, percent: 0 }],
    fourColorZincPricePerPlateToman: 1700000,
    fourColorPrintTiers: [{ minQuantity: 1, ratePerBoxToman: 0 }],
    uvPricePerBoxToman: 4500,
    uvMinimumQuantity: 1000,
    uvStencilCostToman: 1000000,
  };
  push('computeQuote', [quoteInput, C, quoteMaterials, quoteSettings], () =>
    computeQuote(quoteInput, C, quoteMaterials, quoteSettings),
  );
  const overrideInput = {
    ...quoteInput,
    fourColorPrintEnabled: true,
    uvEnabled: true,
    uvAreaWidthCm: 10,
    uvAreaHeightCm: 20,
    uvFilmCostToman: 100000,
    pricingOverrides: {
      boardTrimMm: 115,
      coverWastePercent: 10,
      boardWastePercent: 4,
      fourColorPrintRatePerBoxToman: 4500,
      fourColorZincPricePerPlateToman: 1000000,
      uvPricePerBoxToman: 3000,
      uvStencilCostToman: 500000,
      moldCostToman: 5000000,
      cover: { sheetWidthMm: 700, sheetLengthMm: 500 },
      baseBoard: { sheetLengthMm: 1760 },
    },
  };
  push('computeQuote', [overrideInput, C, quoteMaterials, quoteSettings], () =>
    computeQuote(overrideInput, C, quoteMaterials, quoteSettings),
  );

  return { cases, tsRun: () => tsResults };
}

describe('پورت PHP فرمول‌ها برابر با TypeScript است', () => {
  const { cases, tsRun } = buildCases();
  const phpResults = runPhp(cases);

  it('تعداد نتایج یکسان است', () => {
    expect(phpResults).toHaveLength(cases.length);
  });

  it('هر خروجی دقیقاً برابر خروجی TS است', () => {
    const ts = tsRun();
    for (let i = 0; i < cases.length; i++) {
      const fn = cases[i].fn;
      // قرارداد انتقال JSON است؛ هر دو سمت از JSON عبور می‌کنند (-0 ↔ 0 و …)
      const tsJson = JSON.parse(JSON.stringify(ts[i]));
      const phpJson = JSON.parse(JSON.stringify(phpResults[i]));
      try {
        expect(phpJson, `${fn} #${i}`).toEqual(tsJson);
      } catch {
        throw new Error(
          `Mismatch in ${fn} case #${i}\nargs=${JSON.stringify(cases[i].args)}\nTS=${JSON.stringify(
            ts[i],
          )}\nPHP=${JSON.stringify(phpResults[i])}`,
        );
      }
    }
  });

  it('هیچ خطای ناشناخته‌ای در PHP نیست', () => {
    for (let i = 0; i < phpResults.length; i++) {
      const r = phpResults[i] as Record<string, unknown>;
      expect(r?.__error, `case #${i} (${cases[i].fn})`).toBeUndefined();
    }
  });
});
