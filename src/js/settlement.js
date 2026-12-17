/**
 * Core tour expense calculation and debt settlement engine.
 * All monetary math uses integer minor units (e.g. paise/cents) to prevent floating-point drift.
 */

export function toMinorUnits(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function fromMinorUnits(minor) {
  return Math.round(minor) / 100;
}

export function formatCurrency(amount, currency = '₹') {
  const num = Number(amount) || 0;
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${currency}${formatted}`;
}

/**
 * Computes total tour spend and per-member paid, fair share, and net balance.
 * @param {Array<{id: string, name: string, isAdmin?: boolean}>} members
 * @param {Array<{id: string, title: string, amount: number, paidById: string, splitBetweenIds?: string[]}>} expenses
 */
export function calculateBalances(members, expenses, payments = []) {
  const memberMap = new Map();
  for (const m of members) {
    memberMap.set(m.id, {
      id: m.id,
      name: m.name,
      isAdmin: Boolean(m.isAdmin),
      paidMinor: 0,
      shareMinor: 0,
      netMinor: 0,
    });
  }

  let totalSpendMinor = 0;
  const allMemberIds = members.map((m) => m.id);

  for (const exp of expenses) {
    const amountMinor = toMinorUnits(exp.amount);
    if (amountMinor <= 0) continue;
    if (!memberMap.has(exp.paidById)) continue;

    const rawSplit =
      Array.isArray(exp.splitBetweenIds) && exp.splitBetweenIds.length > 0
        ? exp.splitBetweenIds
        : allMemberIds;
    const participants = rawSplit.filter((id) => memberMap.has(id));
    if (participants.length === 0) continue;

    totalSpendMinor += amountMinor;
    memberMap.get(exp.paidById).paidMinor += amountMinor;

    const hasExactSplits =
      exp.splitType === 'exact' &&
      exp.customSplits &&
      typeof exp.customSplits === 'object';

    if (hasExactSplits) {
      const exactPairs = participants.map((id) => [
        id,
        toMinorUnits(exp.customSplits[id]),
      ]);
      const exactSum = exactPairs.reduce((acc, [, val]) => acc + val, 0);
      if (exactSum === amountMinor) {
        for (const [id, shareMinor] of exactPairs) {
          memberMap.get(id).shareMinor += shareMinor;
        }
        continue;
      }
    }

    const baseShare = Math.floor(amountMinor / participants.length);
    const remainder = amountMinor % participants.length;

    participants.forEach((id, idx) => {
      const extra = idx < remainder ? 1 : 0;
      memberMap.get(id).shareMinor += baseShare + extra;
    });
  }

  for (const p of payments) {
    const amountMinor = toMinorUnits(p.amount);
    if (amountMinor <= 0) continue;
    if (!memberMap.has(p.fromId) || !memberMap.has(p.toId) || p.fromId === p.toId) continue;
    memberMap.get(p.fromId).netMinor += amountMinor;
    memberMap.get(p.toId).netMinor -= amountMinor;
  }

  const memberBalances = Array.from(memberMap.values()).map((entry) => {
    const netMinor = entry.paidMinor - entry.shareMinor + entry.netMinor;
    const paidPercent =
      totalSpendMinor > 0
        ? Math.round((entry.paidMinor / totalSpendMinor) * 1000) / 10
        : 0;
    return {
      ...entry,
      netMinor,
      paidPercent,
      paid: fromMinorUnits(entry.paidMinor),
      share: fromMinorUnits(entry.shareMinor),
      net: fromMinorUnits(netMinor),
    };
  });

  return {
    totalSpendMinor,
    totalSpend: fromMinorUnits(totalSpendMinor),
    memberBalances,
  };
}

/**
 * Greedy minimum-transactions debt simplification.
 * Matches largest debtor with largest creditor until all balances settle to zero.
 */
export function simplifyDebts(memberBalances) {
  const creditors = memberBalances
    .filter((m) => m.netMinor > 0)
    .map((m) => ({ id: m.id, name: m.name, remaining: m.netMinor }))
    .sort((a, b) => b.remaining - a.remaining);

  const debtors = memberBalances
    .filter((m) => m.netMinor < 0)
    .map((m) => ({ id: m.id, name: m.name, remaining: -m.netMinor }))
    .sort((a, b) => b.remaining - a.remaining);

  const transfers = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const amountMinor = Math.min(debtor.remaining, creditor.remaining);

    if (amountMinor > 0) {
      transfers.push({
        fromId: debtor.id,
        fromName: debtor.name,
        toId: creditor.id,
        toName: creditor.name,
        amountMinor,
        amount: fromMinorUnits(amountMinor),
      });
    }

    debtor.remaining -= amountMinor;
    creditor.remaining -= amountMinor;

    if (debtor.remaining === 0) i++;
    if (creditor.remaining === 0) j++;
  }

  return transfers;
}

/**
 * Routes all settlements through a designated tour Admin.
 * Debtors pay the Admin; the Admin pays creditors.
 */
export function settleViaAdmin(memberBalances, adminId) {
  const admin = memberBalances.find((m) => m.id === adminId && m.isAdmin) ||
    memberBalances.find((m) => m.isAdmin);

  if (!admin) {
    return simplifyDebts(memberBalances);
  }

  const transfers = [];
  for (const m of memberBalances) {
    if (m.id === admin.id || m.netMinor === 0) continue;

    if (m.netMinor < 0) {
      const amountMinor = -m.netMinor;
      transfers.push({
        fromId: m.id,
        fromName: m.name,
        toId: admin.id,
        toName: admin.name,
        amountMinor,
        amount: fromMinorUnits(amountMinor),
      });
    } else {
      const amountMinor = m.netMinor;
      transfers.push({
        fromId: admin.id,
        fromName: admin.name,
        toId: m.id,
        toName: m.name,
        amountMinor,
        amount: fromMinorUnits(amountMinor),
      });
    }
  }

  return transfers;
}

/**
 * Generates a plain-text summary suitable for sharing on WhatsApp or clipboard.
 */
export function formatSummaryText(tour, summary, settlements) {
  const currency = tour.currency || '₹';
  const admins = (tour.members || [])
    .filter((m) => m.isAdmin)
    .map((m) => m.name);

  const lines = [
    `Tour: ${tour.name}`,
    admins.length > 0 ? `Admin: ${admins.join(', ')}` : 'Admin: Not assigned',
    `Total Spend: ${formatCurrency(summary.totalSpend, currency)} (${tour.expenses.length} expenses)`,
    '',
    'Member Balances:',
  ];

  for (const m of summary.memberBalances) {
    const status =
      m.netMinor > 0
        ? `gets back ${formatCurrency(m.net, currency)}`
        : m.netMinor < 0
          ? `owes ${formatCurrency(Math.abs(m.net), currency)}`
          : 'settled';
    lines.push(
      `- ${m.name}${m.isAdmin ? ' (Admin)' : ''}: Paid ${formatCurrency(m.paid, currency)} (${m.paidPercent}%) | Share ${formatCurrency(m.share, currency)} -> ${status}`
    );
  }

  lines.push('', 'Who Owes How Much:');
  if (settlements.length === 0) {
    lines.push('- Everyone is settled!');
  } else {
    for (const s of settlements) {
      lines.push(`- ${s.fromName} → ${s.toName} ${formatCurrency(s.amount, currency)}`);
    }
  }

  const payments = tour.payments || [];
  if (payments.length > 0) {
    const memberNameById = new Map((tour.members || []).map((m) => [m.id, m.name]));
    lines.push('', 'Recorded Repayments:');
    for (const p of payments) {
      lines.push(
        `- ${memberNameById.get(p.fromId) || 'Unknown'} paid ${
          memberNameById.get(p.toId) || 'Unknown'
        } ${formatCurrency(p.amount, currency)}`
      );
    }
  }

  return lines.join('\n');
}
