import type { PricingBreakdown } from '../../shared/pricing';

export interface PricingLineItem {
  label: string;
  amountToman: number;
}

/** ریزهزینه‌های قابل‌نمایش؛ snapshots قدیمی که breakdown جدید ندارند هم پشتیبانی می‌شوند. */
export function pricingLineItems(pricing: PricingBreakdown): PricingLineItem[] {
  const lines: PricingLineItem[] = [{ label: 'مقوا', amountToman: pricing.boardCostToman }];
  const hasDetailedCover =
    typeof pricing.coverPaperCostToman === 'number' &&
    typeof pricing.cellophaneCostToman === 'number' &&
    typeof pricing.coverWasteCostToman === 'number';

  if (hasDetailedCover) {
    lines.push(
      { label: 'کاغذ/روکش', amountToman: pricing.coverPaperCostToman },
      { label: 'سلفون', amountToman: pricing.cellophaneCostToman },
      { label: 'پرت کاغذ و سلفون', amountToman: pricing.coverWasteCostToman },
    );
  } else {
    lines.push({ label: 'روکش', amountToman: pricing.coverCostToman });
  }

  lines.push({ label: 'خدمات و اجرت دستی', amountToman: pricing.servicesCostToman });

  const hasDetailedPrint = typeof pricing.manualPrintCostToman === 'number';
  if (hasDetailedPrint) {
    lines.push(
      { label: 'چاپ چهاررنگ (تیراژی)', amountToman: pricing.fourColorPrintCostToman ?? 0 },
      { label: 'چهار زینک چاپ', amountToman: pricing.fourColorZincCostToman ?? 0 },
      { label: 'چاپ UV (تیراژی)', amountToman: pricing.uvProductionCostToman ?? 0 },
      { label: 'شابلون UV', amountToman: pricing.uvStencilCostToman ?? 0 },
      { label: 'فیلم UV (مبلغ دستی سفارش)', amountToman: pricing.uvFilmCostToman ?? 0 },
      { label: 'چاپ/سلفون دستی اضافی', amountToman: pricing.manualPrintCostToman },
    );
  } else {
    lines.push({ label: 'چاپ و سلفون دستی', amountToman: pricing.printCostToman });
  }

  lines.push(
    { label: 'قالب', amountToman: pricing.moldCostToman ?? 0 },
    { label: 'متعلقات دستی', amountToman: pricing.accessoriesCostToman },
    { label: 'سایر هزینه‌ها', amountToman: pricing.otherCostToman },
  );
  return lines;
}
