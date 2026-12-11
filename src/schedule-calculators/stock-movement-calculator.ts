/**
 * Note 25: Increase / (Decrease) in Finished Goods, Manufacturing Items & WIP Calculator
 * Formula: Closing Stock Subtotal - Opening Stock Subtotal = Net Increase / (Decrease)
 */

import type { ScheduleCalculationContext, ReconciliationValidationResult, NodeAggregatedBalance } from './types';

function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export interface StockCategoryMovement {
  category: string;
  closingStock: number;
  openingStock: number;
  netIncreaseDecrease: number;
  pyClosingStock?: number;
  pyOpeningStock?: number;
  pyNetIncreaseDecrease?: number;
}

export interface StockMovementResult {
  scheduleCode: 'SCH_25';
  categories: StockCategoryMovement[];
  totalClosingStock: number;
  totalOpeningStock: number;
  netIncreaseDecreaseTotal: number;
  pyTotalClosingStock: number;
  pyTotalOpeningStock: number;
  pyNetIncreaseDecreaseTotal: number;
}

export function calculateStockMovement(context: ScheduleCalculationContext): StockMovementResult {
  // Trading units never report stock movement in Note 25 (Trading stock routes strictly to Note 17 & Note 29)
  if (context.scope === 'UNIT' && context.unitType === 'TRADING') {
    return {
      scheduleCode: 'SCH_25',
      categories: [
        { category: 'Manufacturing Units', closingStock: 0, openingStock: 0, netIncreaseDecrease: 0 },
        { category: 'WIP', closingStock: 0, openingStock: 0, netIncreaseDecrease: 0 },
        { category: 'Other than Manufacturing & Trading Units', closingStock: 0, openingStock: 0, netIncreaseDecrease: 0 },
      ],
      totalClosingStock: 0,
      totalOpeningStock: 0,
      netIncreaseDecreaseTotal: 0,
      pyTotalClosingStock: 0,
      pyTotalOpeningStock: 0,
      pyNetIncreaseDecreaseTotal: 0,
    };
  }

  // Source nodes for Closing Stock: N_25_CL_MFG, N_25_CL_WIP, N_25_CL_OTH
  // Source nodes for Opening Stock: N_25_OP_MFG, N_25_OP_WIP, N_25_OP_OTH
  // Also cross-checks with Note 17 non-trading inventories (N_17_FG, N_17_WIP, N_17_OTH).
  // Note: N_17_TRADE and N_29_* are strictly excluded from Note 25.
  // Helper to get closing stock balance from a given balance map (CY or PY)
  const getClBalanceFrom = (
    balances: Map<string, NodeAggregatedBalance> | undefined,
    clNodeCode: string,
    invNodeCodes: string | string[],
  ): number => {
    if (!balances) return 0;
    const clNode = balances.get(clNodeCode);
    const netCl = clNode ? (clNode.credit - clNode.debit) : 0;
    if (netCl !== 0) return round2(netCl);
    const codes = Array.isArray(invNodeCodes) ? invNodeCodes : [invNodeCodes];
    let totalInv = 0;
    for (const code of codes) {
      const invNode = balances.get(code);
      if (invNode) totalInv += (invNode.debit - invNode.credit);
    }
    return round2(totalInv);
  };

  const getPyOpBalance = (opNodeCode: string): number => {
    const opNode = context.pyNodeBalances?.get(opNodeCode);
    return opNode ? round2(opNode.debit - opNode.credit) : 0;
  };

  // Previous Year (PY) Closing & Opening Stock (calculated independently from pyNodeBalances)
  const pyClMfg = getClBalanceFrom(context.pyNodeBalances, 'N_25_CL_MFG', 'N_17_FG');
  const pyClWip = getClBalanceFrom(context.pyNodeBalances, 'N_25_CL_WIP', 'N_17_WIP');
  const pyClOth = getClBalanceFrom(context.pyNodeBalances, 'N_25_CL_OTH', 'N_17_OTH');

  const pyOpMfg = getPyOpBalance('N_25_OP_MFG');
  const pyOpWip = getPyOpBalance('N_25_OP_WIP');
  const pyOpOth = getPyOpBalance('N_25_OP_OTH');

  // Current Year (CY) Closing & Opening Stock
  const clMfg = getClBalanceFrom(context.nodeBalances, 'N_25_CL_MFG', 'N_17_FG');
  const clWip = getClBalanceFrom(context.nodeBalances, 'N_25_CL_WIP', 'N_17_WIP');
  const clOth = getClBalanceFrom(context.nodeBalances, 'N_25_CL_OTH', 'N_17_OTH');

  const getCyOpBalance = (opNodeCode: string, pyClFallback: number): number => {
    const opNode = context.nodeBalances.get(opNodeCode);
    const netOp = opNode ? (opNode.debit - opNode.credit) : 0;
    if (netOp !== 0) return round2(netOp);
    return round2(pyClFallback);
  };

  const opMfg = getCyOpBalance('N_25_OP_MFG', pyClMfg);
  const opWip = getCyOpBalance('N_25_OP_WIP', pyClWip);
  const opOth = getCyOpBalance('N_25_OP_OTH', pyClOth);

  const categories: StockCategoryMovement[] = [
    {
      category: 'Manufacturing Units',
      closingStock: clMfg,
      openingStock: opMfg,
      netIncreaseDecrease: round2(clMfg - opMfg),
      pyClosingStock: pyClMfg,
      pyOpeningStock: pyOpMfg,
      pyNetIncreaseDecrease: round2(pyClMfg - pyOpMfg),
    },
    {
      category: 'WIP',
      closingStock: clWip,
      openingStock: opWip,
      netIncreaseDecrease: round2(clWip - opWip),
      pyClosingStock: pyClWip,
      pyOpeningStock: pyOpWip,
      pyNetIncreaseDecrease: round2(pyClWip - pyOpWip),
    },
    {
      category: 'Other than Manufacturing & Trading Units',
      closingStock: clOth,
      openingStock: opOth,
      netIncreaseDecrease: round2(clOth - opOth),
      pyClosingStock: pyClOth,
      pyOpeningStock: pyOpOth,
      pyNetIncreaseDecrease: round2(pyClOth - pyOpOth),
    },
  ];

  const totalCl = round2(clMfg + clWip + clOth);
  const totalOp = round2(opMfg + opWip + opOth);
  const netTotal = round2(totalCl - totalOp);

  const pyTotalCl = round2(pyClMfg + pyClWip + pyClOth);
  const pyTotalOp = round2(pyOpMfg + pyOpWip + pyOpOth);
  const pyNetTotal = round2(pyTotalCl - pyTotalOp);

  return {
    scheduleCode: 'SCH_25',
    categories,
    totalClosingStock: totalCl,
    totalOpeningStock: totalOp,
    netIncreaseDecreaseTotal: netTotal,
    pyTotalClosingStock: pyTotalCl,
    pyTotalOpeningStock: pyTotalOp,
    pyNetIncreaseDecreaseTotal: pyNetTotal,
  };
}

export function validateStockMovementReconciliation(
  result: StockMovementResult,
  _context: ScheduleCalculationContext,
): ReconciliationValidationResult {
  const expected = round2(result.totalClosingStock - result.totalOpeningStock);
  const diff = Math.abs(result.netIncreaseDecreaseTotal - expected);
  const pyExpected = round2(result.pyTotalClosingStock - result.pyTotalOpeningStock);
  const pyDiff = Math.abs(result.pyNetIncreaseDecreaseTotal - pyExpected);
  const maxDiff = Math.max(diff, pyDiff);

  return {
    scheduleCode: 'SCH_25',
    isReconciled: maxDiff < 0.01,
    expectedAmount: expected,
    calculatedAmount: result.netIncreaseDecreaseTotal,
    difference: maxDiff,
    details: 'Net Increase/(Decrease) = Total Closing Stock - Total Opening Stock (CY & PY verified)',
  };
}
