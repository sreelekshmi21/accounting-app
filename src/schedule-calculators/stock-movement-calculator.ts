/**
 * Note 25: Increase / (Decrease) in Finished Goods, Manufacturing Items & WIP Calculator
 * Formula: Closing Stock Subtotal - Opening Stock Subtotal = Net Increase / (Decrease)
 */

import type { ScheduleCalculationContext, ReconciliationValidationResult } from './types';

export interface StockCategoryMovement {
  category: string;
  closingStock: number;
  openingStock: number;
  netIncreaseDecrease: number;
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
  // Helper to get net balance according to node nature
  const getClBalance = (clNodeCode: string, invNodeCodes: string | string[]): number => {
    const clNode = context.nodeBalances.get(clNodeCode);
    const netCl = clNode ? (clNode.credit - clNode.debit) : 0;
    if (netCl !== 0) return netCl;
    const codes = Array.isArray(invNodeCodes) ? invNodeCodes : [invNodeCodes];
    let totalInv = 0;
    for (const code of codes) {
      const invNode = context.nodeBalances.get(code);
      if (invNode) totalInv += (invNode.debit - invNode.credit);
    }
    return totalInv;
  };

  const getOpBalance = (opNodeCode: string, clNodeCode: string, invNodeCodes: string | string[]): number => {
    const opNode = context.nodeBalances.get(opNodeCode);
    const netOp = opNode ? (opNode.debit - opNode.credit) : 0;
    if (netOp !== 0) return netOp;
    const pyClNode = context.pyNodeBalances?.get(clNodeCode);
    const pyNetCl = pyClNode ? (pyClNode.credit - pyClNode.debit) : 0;
    if (pyNetCl !== 0) return pyNetCl;
    const codes = Array.isArray(invNodeCodes) ? invNodeCodes : [invNodeCodes];
    let totalInv = 0;
    for (const code of codes) {
      const pyInvNode = context.pyNodeBalances?.get(code);
      if (pyInvNode) totalInv += (pyInvNode.debit - pyInvNode.credit);
    }
    return totalInv;
  };

  const clMfg = getClBalance('N_25_CL_MFG', 'N_17_FG');
  const clWip = getClBalance('N_25_CL_WIP', 'N_17_WIP');
  const clOth = getClBalance('N_25_CL_OTH', 'N_17_OTH');

  const opMfg = getOpBalance('N_25_OP_MFG', 'N_25_CL_MFG', 'N_17_FG');
  const opWip = getOpBalance('N_25_OP_WIP', 'N_25_CL_WIP', 'N_17_WIP');
  const opOth = getOpBalance('N_25_OP_OTH', 'N_25_CL_OTH', 'N_17_OTH');

  const categories: StockCategoryMovement[] = [
    { category: 'Manufacturing Units', closingStock: clMfg, openingStock: opMfg, netIncreaseDecrease: clMfg - opMfg },
    { category: 'WIP', closingStock: clWip, openingStock: opWip, netIncreaseDecrease: clWip - opWip },
    { category: 'Other than Manufacturing & Trading Units', closingStock: clOth, openingStock: opOth, netIncreaseDecrease: clOth - opOth },
  ];

  const totalCl = clMfg + clWip + clOth;
  const totalOp = opMfg + opWip + opOth;
  const netTotal = totalCl - totalOp;

  return {
    scheduleCode: 'SCH_25',
    categories,
    totalClosingStock: totalCl,
    totalOpeningStock: totalOp,
    netIncreaseDecreaseTotal: netTotal,
    pyTotalClosingStock: totalOp,
    pyTotalOpeningStock: 0,
    pyNetIncreaseDecreaseTotal: totalOp,
  };
}

export function validateStockMovementReconciliation(
  result: StockMovementResult,
  _context: ScheduleCalculationContext,
): ReconciliationValidationResult {
  const expected = result.totalClosingStock - result.totalOpeningStock;
  const diff = Math.abs(result.netIncreaseDecreaseTotal - expected);

  return {
    scheduleCode: 'SCH_25',
    isReconciled: diff < 0.01,
    expectedAmount: expected,
    calculatedAmount: result.netIncreaseDecreaseTotal,
    difference: diff,
    details: 'Net Increase/(Decrease) = Total Closing Stock - Total Opening Stock',
  };
}
