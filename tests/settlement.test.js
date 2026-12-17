import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBalances,
  formatSummaryText,
  settleViaAdmin,
  simplifyDebts,
} from '../src/js/settlement.js';

const members = [
  { id: 'm1', name: 'Rahul', isAdmin: true },
  { id: 'm2', name: 'Priya', isAdmin: false },
  { id: 'm3', name: 'Amit', isAdmin: false },
];

test('equal split across all members', () => {
  const expenses = [
    { id: 'e1', title: 'Hotel', amount: 3000, paidById: 'm1', splitBetweenIds: ['m1', 'm2', 'm3'] },
    { id: 'e2', title: 'Dinner', amount: 1500, paidById: 'm2', splitBetweenIds: ['m1', 'm2', 'm3'] },
  ];

  const summary = calculateBalances(members, expenses);
  assert.equal(summary.totalSpend, 4500);

  const byId = Object.fromEntries(summary.memberBalances.map((b) => [b.id, b]));
  assert.equal(byId.m1.net, 1500); // paid 3000, share 1500
  assert.equal(byId.m2.net, 0);    // paid 1500, share 1500
  assert.equal(byId.m3.net, -1500); // paid 0, share 1500

  const debts = simplifyDebts(summary.memberBalances);
  assert.deepEqual(debts, [
    {
      fromId: 'm3',
      fromName: 'Amit',
      toId: 'm1',
      toName: 'Rahul',
      amountMinor: 150000,
      amount: 1500,
    },
  ]);
});

test('subset split excludes non-participating member', () => {
  const expenses = [
    { id: 'e1', title: 'Cab', amount: 1000, paidById: 'm1', splitBetweenIds: ['m1', 'm2'] },
  ];

  const summary = calculateBalances(members, expenses);
  const byId = Object.fromEntries(summary.memberBalances.map((b) => [b.id, b]));
  assert.equal(byId.m1.share, 500);
  assert.equal(byId.m2.share, 500);
  assert.equal(byId.m3.share, 0);

  const debts = simplifyDebts(summary.memberBalances);
  assert.equal(debts.length, 1);
  assert.equal(debts[0].fromId, 'm2');
  assert.equal(debts[0].toId, 'm1');
  assert.equal(debts[0].amount, 500);
});

test('rounding remainder sums net balances to exact zero', () => {
  const expenses = [
    { id: 'e1', title: 'Snacks', amount: 100, paidById: 'm1', splitBetweenIds: ['m1', 'm2', 'm3'] },
  ];

  const summary = calculateBalances(members, expenses);
  const netMinorSum = summary.memberBalances.reduce((acc, m) => acc + m.netMinor, 0);
  assert.equal(netMinorSum, 0);

  const debts = simplifyDebts(summary.memberBalances);
  const settledTotal = debts.reduce((acc, d) => acc + d.amountMinor, 0);
  const totalOwed = summary.memberBalances
    .filter((m) => m.netMinor < 0)
    .reduce((acc, m) => acc + -m.netMinor, 0);
  assert.equal(settledTotal, totalOwed);
});

test('settleViaAdmin routes all payments through admin', () => {
  const expenses = [
    { id: 'e1', title: 'Tickets', amount: 3000, paidById: 'm2', splitBetweenIds: ['m1', 'm2', 'm3'] },
  ];

  const summary = calculateBalances(members, expenses);
  // m1 (Admin) net = -1000, m2 net = +2000, m3 net = -1000
  const adminTransfers = settleViaAdmin(summary.memberBalances, 'm1');
  assert.deepEqual(
    adminTransfers.map((t) => ({ from: t.fromName, to: t.toName, amount: t.amount })),
    [
      { from: 'Rahul', to: 'Priya', amount: 2000 },
      { from: 'Amit', to: 'Rahul', amount: 1000 },
    ]
  );
});

test('formatSummaryText includes tour name, admin, and transfers', () => {
  const tour = {
    name: 'Goa Trip',
    currency: '₹',
    members,
    expenses: [{ id: 'e1', title: 'Hotel', amount: 3000, paidById: 'm1', splitBetweenIds: ['m1', 'm2', 'm3'] }],
  };
  const summary = calculateBalances(tour.members, tour.expenses);
  const debts = simplifyDebts(summary.memberBalances);
  const text = formatSummaryText(tour, summary, debts);

  assert.match(text, /Tour: Goa Trip/);
  assert.match(text, /Admin: Rahul/);
  assert.match(text, /Priya → Rahul/);
  assert.match(text, /Amit → Rahul/);
});

test('recorded repayments reduce remaining debts without inflating total spend', () => {
  const expenses = [
    { id: 'e1', title: 'Hotel', amount: 3000, paidById: 'm1', splitBetweenIds: ['m1', 'm2', 'm3'] },
  ];
  const payments = [
    { id: 'p1', fromId: 'm2', toId: 'm1', amount: 1000 },
  ];

  const summary = calculateBalances(members, expenses, payments);
  assert.equal(summary.totalSpend, 3000);

  const debts = simplifyDebts(summary.memberBalances);
  assert.deepEqual(
    debts.map((d) => ({ from: d.fromName, to: d.toName, amount: d.amount })),
    [{ from: 'Amit', to: 'Rahul', amount: 1000 }]
  );

  const summaryText = formatSummaryText({ ...{ name: 'Goa', members, expenses, payments } }, summary, debts);
  assert.match(summaryText, /Recorded Repayments:/);
  assert.match(summaryText, /Priya paid Rahul/);
});

test('exact custom splits allocate specified amounts per member', () => {
  const expenses = [
    {
      id: 'e1',
      title: 'Room Upgrade',
      amount: 3000,
      paidById: 'm1',
      splitBetweenIds: ['m1', 'm2', 'm3'],
      splitType: 'exact',
      customSplits: { m1: 500, m2: 1500, m3: 1000 },
    },
  ];

  const summary = calculateBalances(members, expenses);
  assert.equal(summary.totalSpend, 3000);
  const byId = Object.fromEntries(summary.memberBalances.map((m) => [m.id, m]));
  assert.equal(byId.m1.share, 500);
  assert.equal(byId.m2.share, 1500);
  assert.equal(byId.m3.share, 1000);
  assert.equal(byId.m1.net, 2500);
  assert.equal(byId.m2.net, -1500);
  assert.equal(byId.m3.net, -1000);
  assert.equal(byId.m1.paidPercent, 100);
  assert.equal(byId.m2.paidPercent, 0);
});
