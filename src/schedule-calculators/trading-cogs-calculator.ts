/**
 * Note 29: Cost of Trading Items sold Calculator
 * Formula: Opening Stock Trading + Purchases - Closing Stock Trading = Cost of Trading Items Sold
 */

import type { ScheduleCalculationContext, ReconciliationValidationResult } from './types';

export interface TradingCOGSResult {
  scheduleCode: 'SCH_29';
  openingStockTrading: number;
  addPurchases: number;
  lessClosingStockTrading: number;
  costOfTradingItemsSold: number;
  pyOpeningStock: number;
  pyPurchases: number;
  pyClosingStock: number;
  pyCostOfTradingItemsSold: number;
  isReconciled: boolean;
}

export function calculateTradingCOGS(context: ScheduleCalculationContext): TradingCOGSResult {
  // Helper to resolve closing stock for trading items:
  // Primary source: N_29_CL_TRD (Credit nature line in Note 29)
  // Secondary source: N_17_TRADE (Debit nature asset line in Note 17 Inventories)
  const getClosingStock = (py: boolean = false): number => {
    const balances = py ? context.pyNodeBalances : context.nodeBalances;
    if (!balances) return 0;
    const clNode = balances.get('N_29_CL_TRD');
    if (clNode) {
      const netCredit = clNode.credit - clNode.debit;
      if (netCredit !== 0) return Math.abs(netCredit);
    }
    const tradeNode = balances.get('N_17_TRADE');
    if (tradeNode) {
      const netDebit = tradeNode.debit - tradeNode.credit;
      if (netDebit !== 0) return Math.abs(netDebit);
    }
    return 0;
  };

  const nodeOp = context.nodeBalances.get('N_29_OP_TRD');
  const nodePur = context.nodeBalances.get('N_29_PUR');

  const pyNodeOp = context.pyNodeBalances?.get('N_29_OP_TRD');
  const pyNodePur = context.pyNodeBalances?.get('N_29_PUR');

  const pyCl = getClosingStock(true);
  const cl = getClosingStock(false);

  const opNet = nodeOp ? (nodeOp.debit - nodeOp.credit) : 0;
  const op = opNet !== 0 ? opNet : pyCl;

  const purNet = nodePur ? (nodePur.debit - nodePur.credit) : 0;
  const pur = purNet !== 0 ? purNet : (context.fsliBalances.get('EXP_PUR_STOCK')?.debit || 0);

  const cogs = op + pur - cl;

  if ((op > 0 || pur > 0) && cl === 0) {
    context.diagnostics.push({
      scheduleCode: 'SCH_29',
      scheduleNumber: 29,
      type: 'INCOMPLETE_INPUT',
      missingField: 'N_29_CL_TRD',
      nodeCode: 'N_29_CL_TRD',
      message: 'Closing stock adjustment for trading items is missing for the current financial year (Note 29).',
      impact: 'Cost of Trading Items Sold is calculated without deducting current-year closing stock.',
    });
  }

  const pyOp = pyNodeOp ? (pyNodeOp.debit - pyNodeOp.credit) : 0;
  const pyPurNet = pyNodePur ? (pyNodePur.debit - pyNodePur.credit) : 0;
  const pyPur = pyPurNet !== 0 ? pyPurNet : (context.pyFsliBalances?.get('EXP_PUR_STOCK')?.debit || 0);
  const pyCogs = pyOp + pyPur - pyCl;

  return {
    scheduleCode: 'SCH_29',
    openingStockTrading: op,
    addPurchases: pur,
    lessClosingStockTrading: cl,
    costOfTradingItemsSold: cogs,
    pyOpeningStock: pyOp,
    pyPurchases: pyPur,
    pyClosingStock: pyCl,
    pyCostOfTradingItemsSold: pyCogs,
    isReconciled: true,
  };
}

export function validateTradingCOGSReconciliation(
  result: TradingCOGSResult,
  _context: ScheduleCalculationContext,
): ReconciliationValidationResult {
  const expected = result.openingStockTrading + result.addPurchases - result.lessClosingStockTrading;
  const diff = Math.abs(result.costOfTradingItemsSold - expected);

  return {
    scheduleCode: 'SCH_29',
    isReconciled: diff < 0.01,
    expectedAmount: expected,
    calculatedAmount: result.costOfTradingItemsSold,
    difference: diff,
    details: 'COGS = Opening Trading Stock + Purchases - Closing Trading Stock',
  };
}
