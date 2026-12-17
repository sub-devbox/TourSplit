import {
  calculateBalances,
  formatCurrency,
  formatSummaryText,
  settleViaAdmin,
  simplifyDebts,
} from './settlement.js';
import {
  addExpense,
  addMember,
  addPayment,
  createTour,
  deleteExpense,
  deletePayment,
  deleteTour,
  exportTourJson,
  getActiveTour,
  importTourJson,
  loadState,
  removeMember,
  selectTour,
  toggleAdmin,
  updateExpense,
  updateTourSettings,
} from './store.js';

let state = loadState();
let editingExpenseId = null;
let toastTimer = null;

const el = {
  toast: document.getElementById('toast'),
  createTourForm: document.getElementById('create-tour-form'),
  tourNameInput: document.getElementById('tour-name-input'),
  tourSwitcherWrap: document.getElementById('tour-switcher-wrap'),
  tourSelect: document.getElementById('tour-select'),
  btnDeleteTour: document.getElementById('btn-delete-tour'),
  btnImport: document.getElementById('btn-import'),
  btnExport: document.getElementById('btn-export'),
  btnExportPdf: document.getElementById('btn-export-pdf'),
  printReportMeta: document.getElementById('print-report-meta'),
  importFileInput: document.getElementById('import-file-input'),
  emptyState: document.getElementById('empty-state'),
  workspace: document.getElementById('workspace'),
  memberCountBadge: document.getElementById('member-count-badge'),
  addMemberForm: document.getElementById('add-member-form'),
  memberNameInput: document.getElementById('member-name-input'),
  memberAdminCheckbox: document.getElementById('member-admin-checkbox'),
  memberList: document.getElementById('member-list'),
  addExpenseForm: document.getElementById('add-expense-form'),
  expenseHeading: document.getElementById('expense-heading'),
  expenseTitleInput: document.getElementById('expense-title-input'),
  expenseAmountInput: document.getElementById('expense-amount-input'),
  expensePaidBySelect: document.getElementById('expense-paidby-select'),
  expenseDateInput: document.getElementById('expense-date-input'),
  splitTypeSelect: document.getElementById('split-type-select'),
  splitMembersContainer: document.getElementById('split-members-container'),
  customSplitsContainer: document.getElementById('custom-splits-container'),
  btnSelectAllSplit: document.getElementById('btn-select-all-split'),
  btnAddExpense: document.getElementById('btn-add-expense'),
  btnCancelEdit: document.getElementById('btn-cancel-edit'),
  activeTourMeta: document.getElementById('active-tour-meta'),
  settleModeSelect: document.getElementById('settle-mode-select'),
  settleAdminWrap: document.getElementById('settle-admin-wrap'),
  settleAdminSelect: document.getElementById('settle-admin-select'),
  btnCopySummary: document.getElementById('btn-copy-summary'),
  btnShareWhatsapp: document.getElementById('btn-share-whatsapp'),
  kpiTotalSpend: document.getElementById('kpi-total-spend'),
  kpiExpenseCount: document.getElementById('kpi-expense-count'),
  kpiAvgShare: document.getElementById('kpi-avg-share'),
  balancesTbody: document.getElementById('balances-tbody'),
  settlementList: document.getElementById('settlement-list'),
  repaymentsWrap: document.getElementById('repayments-wrap'),
  repaymentsList: document.getElementById('repayments-list'),
  expenseSearchInput: document.getElementById('expense-search-input'),
  expenseFilterMember: document.getElementById('expense-filter-member'),
  expenseCountBadge: document.getElementById('expense-count-badge'),
  expensesTbody: document.getElementById('expenses-tbody'),
};

function showToast(message, isError = false) {
  el.toast.textContent = message;
  el.toast.classList.toggle('error', isError);
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 3500);
}

function getSelectedSplitIds() {
  return Array.from(
    el.splitMembersContainer.querySelectorAll('input[type="checkbox"]:checked')
  ).map((input) => input.value);
}

function getSettlements(tour, summary) {
  if (tour.settleMode === 'admin') {
    const admins = tour.members.filter((m) => m.isAdmin);
    const chosen = admins.find((m) => m.id === tour.settleAdminId) || admins[0];
    return settleViaAdmin(summary.memberBalances, chosen?.id);
  }
  return simplifyDebts(summary.memberBalances);
}

function renderTourSelector(activeTour) {
  const hasTours = state.tours.length > 0;
  el.tourSwitcherWrap.hidden = !hasTours;
  el.btnExport.disabled = !activeTour;
  el.btnExportPdf.disabled = !activeTour;

  el.tourSelect.innerHTML = '';
  for (const tour of state.tours) {
    const opt = document.createElement('option');
    opt.value = tour.id;
    opt.textContent = tour.name;
    opt.selected = activeTour && tour.id === activeTour.id;
    el.tourSelect.appendChild(opt);
  }
}

function renderMembers(tour) {
  el.memberCountBadge.textContent = `${tour.members.length} ${
    tour.members.length === 1 ? 'member' : 'members'
  }`;

  el.memberList.innerHTML = '';
  if (tour.members.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = 'Add at least 2 members to start splitting expenses.';
    el.memberList.appendChild(li);
    return;
  }

  for (const member of tour.members) {
    const li = document.createElement('li');
    li.className = 'member-item';

    const nameWrap = document.createElement('span');
    nameWrap.textContent = member.name;
    if (member.isAdmin) {
      const badge = document.createElement('span');
      badge.className = 'badge-admin';
      badge.textContent = 'Admin';
      nameWrap.appendChild(badge);
    }

    const actions = document.createElement('div');
    actions.className = 'member-actions';

    const adminBtn = document.createElement('button');
    adminBtn.type = 'button';
    adminBtn.className = 'btn btn-secondary btn-sm';
    adminBtn.textContent = member.isAdmin ? 'Remove Admin' : 'Make Admin';
    adminBtn.addEventListener('click', () => {
      state = toggleAdmin(state, tour.id, member.id);
      render();
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-danger-outline btn-sm';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', () => {
      try {
        state = removeMember(state, tour.id, member.id);
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    actions.append(adminBtn, removeBtn);
    li.append(nameWrap, actions);
    el.memberList.appendChild(li);
  }
}

function renderCustomSplits(tour, existingSplits = null) {
  const isExact = el.splitTypeSelect.value === 'exact';
  el.customSplitsContainer.hidden = !isExact;
  el.customSplitsContainer.innerHTML = '';
  if (!isExact) return;

  const selectedIds = getSelectedSplitIds();
  const memberById = new Map(tour.members.map((m) => [m.id, m]));
  const currentInputs = new Map(
    Array.from(el.customSplitsContainer.querySelectorAll('input[data-member-id]')).map((inp) => [
      inp.dataset.memberId,
      inp.value,
    ])
  );

  const totalAmount = Number(el.expenseAmountInput.value) || 0;
  const defaultShare =
    selectedIds.length > 0 && totalAmount > 0
      ? (totalAmount / selectedIds.length).toFixed(2)
      : '';

  for (const id of selectedIds) {
    const member = memberById.get(id);
    if (!member) continue;

    const row = document.createElement('label');
    row.className = 'custom-split-row';

    const nameSpan = document.createElement('span');
    nameSpan.textContent = member.name;

    const input = document.createElement('input');
    input.type = 'number';
    input.step = '0.01';
    input.min = '0';
    input.placeholder = '0.00';
    input.dataset.memberId = id;
    if (existingSplits && existingSplits[id] != null) {
      input.value = String(existingSplits[id]);
    } else if (currentInputs.has(id)) {
      input.value = currentInputs.get(id);
    } else if (defaultShare) {
      input.value = defaultShare;
    }

    row.append(nameSpan, input);
    el.customSplitsContainer.appendChild(row);
  }
}

function getCustomSplitsPayload() {
  if (el.splitTypeSelect.value !== 'exact') return null;
  const splits = {};
  el.customSplitsContainer.querySelectorAll('input[data-member-id]').forEach((inp) => {
    splits[inp.dataset.memberId] = Number(inp.value) || 0;
  });
  return splits;
}

function resetExpenseForm() {
  editingExpenseId = null;
  el.expenseHeading.textContent = '3. Add Expense';
  el.btnAddExpense.textContent = 'Add Expense';
  el.btnCancelEdit.hidden = true;
  el.expenseTitleInput.value = '';
  el.expenseAmountInput.value = '';
  el.expenseDateInput.value = new Date().toISOString().slice(0, 10);
  el.splitTypeSelect.value = 'equal';
  el.customSplitsContainer.hidden = true;
  el.customSplitsContainer.innerHTML = '';
}

function renderExpenseForm(tour) {
  const hasMembers = tour.members.length > 0;
  el.btnAddExpense.disabled = !hasMembers;
  if (!editingExpenseId && !el.expenseDateInput.value) {
    el.expenseDateInput.value = new Date().toISOString().slice(0, 10);
  }

  const previousPayer = el.expensePaidBySelect.value;
  el.expensePaidBySelect.innerHTML = '';

  if (!hasMembers) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Add members first';
    el.expensePaidBySelect.appendChild(opt);
  } else {
    for (const m of tour.members) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.isAdmin ? `${m.name} (Admin)` : m.name;
      if (m.id === previousPayer) opt.selected = true;
      el.expensePaidBySelect.appendChild(opt);
    }
  }

  el.splitMembersContainer.innerHTML = '';
  for (const m of tour.members) {
    const label = document.createElement('label');
    label.className = 'split-chip';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = m.id;
    checkbox.checked = true;
    checkbox.addEventListener('change', () => {
      renderCustomSplits(tour);
    });

    const text = document.createElement('span');
    text.textContent = m.name;

    label.append(checkbox, text);
    el.splitMembersContainer.appendChild(label);
  }

  renderCustomSplits(tour);
}

function renderOutput(tour, summary, settlements) {
  const adminMembers = tour.members.filter((m) => m.isAdmin);
  const admins = adminMembers.map((m) => m.name);
  el.activeTourMeta.textContent =
    admins.length > 0
      ? `Tour: ${tour.name} • Admin: ${admins.join(', ')}`
      : `Tour: ${tour.name} • No admin assigned yet`;

  el.settleModeSelect.value = tour.settleMode || 'direct';

  const showAdminPicker = tour.settleMode === 'admin' && adminMembers.length > 1;
  el.settleAdminWrap.hidden = !showAdminPicker;
  el.settleAdminSelect.innerHTML = '';
  if (showAdminPicker) {
    const activeAdminId =
      adminMembers.find((m) => m.id === tour.settleAdminId)?.id || adminMembers[0].id;
    for (const adm of adminMembers) {
      const opt = document.createElement('option');
      opt.value = adm.id;
      opt.textContent = adm.name;
      opt.selected = adm.id === activeAdminId;
      el.settleAdminSelect.appendChild(opt);
    }
  }

  const memberCount = tour.members.length;
  const avgShare = memberCount > 0 ? summary.totalSpend / memberCount : 0;

  el.kpiTotalSpend.textContent = formatCurrency(summary.totalSpend);
  el.kpiExpenseCount.textContent = String(tour.expenses.length);
  el.kpiAvgShare.textContent = formatCurrency(avgShare);

  el.balancesTbody.innerHTML = '';
  if (summary.memberBalances.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.className = 'muted';
    td.textContent = 'No members yet.';
    tr.appendChild(td);
    el.balancesTbody.appendChild(tr);
  } else {
    for (const m of summary.memberBalances) {
      const tr = document.createElement('tr');

      const nameTd = document.createElement('td');
      nameTd.textContent = m.name;
      if (m.isAdmin) {
        const badge = document.createElement('span');
        badge.className = 'badge-admin';
        badge.textContent = 'Admin';
        nameTd.appendChild(badge);
      }

      const paidTd = document.createElement('td');
      paidTd.className = 'num';
      paidTd.textContent = formatCurrency(m.paid);
      const pctSpan = document.createElement('span');
      pctSpan.className = 'muted';
      pctSpan.textContent = ` (${m.paidPercent}%)`;
      paidTd.appendChild(pctSpan);

      const shareTd = document.createElement('td');
      shareTd.className = 'num';
      shareTd.textContent = formatCurrency(m.share);

      const netTd = document.createElement('td');
      netTd.className = 'num';
      if (m.netMinor > 0) {
        netTd.classList.add('net-pos');
        netTd.textContent = `+${formatCurrency(m.net)} (gets back)`;
      } else if (m.netMinor < 0) {
        netTd.classList.add('net-neg');
        netTd.textContent = `-${formatCurrency(Math.abs(m.net))} (owes)`;
      } else {
        netTd.classList.add('net-zero');
        netTd.textContent = 'Settled';
      }

      tr.append(nameTd, paidTd, shareTd, netTd);
      el.balancesTbody.appendChild(tr);
    }
  }

  el.settlementList.innerHTML = '';
  if (tour.members.length === 0 || tour.expenses.length === 0) {
    const li = document.createElement('li');
    li.className = 'settlement-item muted';
    li.textContent = 'Add members and expenses to see who owes how much.';
    el.settlementList.appendChild(li);
  } else if (settlements.length === 0) {
    const li = document.createElement('li');
    li.className = 'settlement-item';
    li.textContent = 'Everyone is settled! No payments needed.';
    el.settlementList.appendChild(li);
  } else {
    for (const s of settlements) {
      const li = document.createElement('li');
      li.className = 'settlement-item';

      const text = document.createElement('span');
      const fromStrong = document.createElement('strong');
      fromStrong.textContent = s.fromName;
      const midText = document.createTextNode(' → ');
      const toStrong = document.createElement('strong');
      toStrong.textContent = s.toName;
      text.append(fromStrong, midText, toStrong);

      const right = document.createElement('div');
      right.className = 'settlement-right';

      const amount = document.createElement('span');
      amount.className = 'settlement-amount';
      amount.textContent = formatCurrency(s.amount);

      const paidBtn = document.createElement('button');
      paidBtn.type = 'button';
      paidBtn.className = 'btn btn-secondary btn-sm no-print';
      paidBtn.textContent = 'Mark Paid';
      paidBtn.addEventListener('click', () => {
        const result = addPayment(state, tour.id, {
          fromId: s.fromId,
          toId: s.toId,
          amount: s.amount,
        });
        state = result.state;
        showToast(`Recorded repayment: ${s.fromName} → ${s.toName}.`);
        render();
      });

      right.append(amount, paidBtn);
      li.append(text, right);
      el.settlementList.appendChild(li);
    }
  }

  const payments = tour.payments || [];
  el.repaymentsList.innerHTML = '';
  el.repaymentsWrap.hidden = payments.length === 0;
  if (payments.length > 0) {
    const memberNameById = new Map(tour.members.map((m) => [m.id, m.name]));
    for (const p of payments) {
      const li = document.createElement('li');
      li.className = 'settlement-item';

      const text = document.createElement('span');
      text.textContent = `${memberNameById.get(p.fromId) || 'Unknown'} paid ${
        memberNameById.get(p.toId) || 'Unknown'
      }`;

      const right = document.createElement('div');
      right.className = 'settlement-right';

      const amount = document.createElement('span');
      amount.className = 'settlement-amount';
      amount.textContent = formatCurrency(p.amount);

      const undoBtn = document.createElement('button');
      undoBtn.type = 'button';
      undoBtn.className = 'btn btn-danger-outline btn-sm no-print';
      undoBtn.textContent = 'Undo';
      undoBtn.addEventListener('click', () => {
        state = deletePayment(state, tour.id, p.id);
        render();
      });

      right.append(amount, undoBtn);
      li.append(text, right);
      el.repaymentsList.appendChild(li);
    }
  }
}

function renderExpenses(tour) {
  const prevMemberFilter = el.expenseFilterMember.value;
  el.expenseFilterMember.innerHTML = '<option value="">All Members</option>';
  for (const m of tour.members) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.name;
    if (m.id === prevMemberFilter) opt.selected = true;
    el.expenseFilterMember.appendChild(opt);
  }

  const query = el.expenseSearchInput.value.trim().toLowerCase();
  const memberFilter = el.expenseFilterMember.value;

  const filteredExpenses = tour.expenses.filter((exp) => {
    if (memberFilter) {
      const involved =
        exp.paidById === memberFilter ||
        (exp.splitBetweenIds || []).includes(memberFilter);
      if (!involved) return false;
    }
    if (query) {
      const dateStr = (exp.date || (exp.createdAt ? String(exp.createdAt).slice(0, 10) : '')).toLowerCase();
      const titleStr = exp.title.toLowerCase();
      if (!titleStr.includes(query) && !dateStr.includes(query)) return false;
    }
    return true;
  });

  el.expenseCountBadge.textContent =
    filteredExpenses.length === tour.expenses.length
      ? `${tour.expenses.length} ${tour.expenses.length === 1 ? 'expense' : 'expenses'}`
      : `${filteredExpenses.length} of ${tour.expenses.length}`;

  const memberNameById = new Map(tour.members.map((m) => [m.id, m.name]));
  el.expensesTbody.innerHTML = '';

  if (filteredExpenses.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.className = 'muted';
    td.textContent =
      tour.expenses.length === 0
        ? 'No expenses logged yet.'
        : 'No expenses match your filter.';
    tr.appendChild(td);
    el.expensesTbody.appendChild(tr);
    return;
  }

  for (const exp of filteredExpenses) {
    const tr = document.createElement('tr');

    const dateTd = document.createElement('td');
    dateTd.textContent = exp.date || (exp.createdAt ? String(exp.createdAt).slice(0, 10) : '—');

    const titleTd = document.createElement('td');
    titleTd.textContent = exp.title;

    const payerTd = document.createElement('td');
    payerTd.textContent = memberNameById.get(exp.paidById) || 'Unknown';

    const splitTd = document.createElement('td');
    const isAll =
      tour.members.length > 0 && exp.splitBetweenIds.length === tour.members.length;
    const baseSplitLabel = isAll
      ? `All (${tour.members.length})`
      : exp.splitBetweenIds.map((id) => memberNameById.get(id) || '?').join(', ');
    splitTd.textContent =
      exp.splitType === 'exact' ? `${baseSplitLabel} (Custom)` : baseSplitLabel;

    const amountTd = document.createElement('td');
    amountTd.className = 'num';
    amountTd.textContent = formatCurrency(exp.amount);

    const actionTd = document.createElement('td');
    actionTd.className = 'num no-print';
    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'table-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-secondary btn-sm';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => {
      editingExpenseId = exp.id;
      el.expenseHeading.textContent = '3. Edit Expense';
      el.btnAddExpense.textContent = 'Save Changes';
      el.btnCancelEdit.hidden = false;
      el.expenseTitleInput.value = exp.title;
      el.expenseAmountInput.value = String(exp.amount);
      el.expensePaidBySelect.value = exp.paidById;
      el.expenseDateInput.value =
        exp.date || (exp.createdAt ? String(exp.createdAt).slice(0, 10) : '');
      const boxes = el.splitMembersContainer.querySelectorAll('input[type="checkbox"]');
      boxes.forEach((box) => {
        box.checked = exp.splitBetweenIds.includes(box.value);
      });
      el.splitTypeSelect.value = exp.splitType === 'exact' ? 'exact' : 'equal';
      renderCustomSplits(tour, exp.customSplits || null);
      el.expenseTitleInput.focus();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger-outline btn-sm';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => {
      if (!window.confirm(`Delete expense "${exp.title}"?`)) return;
      if (editingExpenseId === exp.id) {
        resetExpenseForm();
      }
      state = deleteExpense(state, tour.id, exp.id);
      render();
    });
    actionsWrap.append(editBtn, delBtn);
    actionTd.appendChild(actionsWrap);

    tr.append(dateTd, titleTd, payerTd, splitTd, amountTd, actionTd);
    el.expensesTbody.appendChild(tr);
  }
}

function render() {
  const activeTour = getActiveTour(state);
  renderTourSelector(activeTour);

  if (!activeTour) {
    el.emptyState.hidden = false;
    el.workspace.hidden = true;
    return;
  }

  el.emptyState.hidden = true;
  el.workspace.hidden = false;

  const summary = calculateBalances(
    activeTour.members,
    activeTour.expenses,
    activeTour.payments || []
  );
  const settlements = getSettlements(activeTour, summary);

  renderMembers(activeTour);
  renderExpenseForm(activeTour);
  renderOutput(activeTour, summary, settlements);
  renderExpenses(activeTour);
}

// Event Listeners
el.createTourForm.addEventListener('submit', (e) => {
  e.preventDefault();
  try {
    const result = createTour(state, el.tourNameInput.value);
    state = result.state;
    el.tourNameInput.value = '';
    showToast(`Created tour "${result.tour.name}".`);
    render();
  } catch (err) {
    showToast(err.message, true);
  }
});

el.tourSelect.addEventListener('change', (e) => {
  resetExpenseForm();
  state = selectTour(state, e.target.value);
  render();
});

el.btnDeleteTour.addEventListener('click', () => {
  const tour = getActiveTour(state);
  if (!tour) return;
  if (!window.confirm(`Delete tour "${tour.name}" and all its expenses?`)) return;
  resetExpenseForm();
  state = deleteTour(state, tour.id);
  showToast(`Deleted tour "${tour.name}".`);
  render();
});

el.addMemberForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const tour = getActiveTour(state);
  if (!tour) return;
  try {
    const result = addMember(
      state,
      tour.id,
      el.memberNameInput.value,
      el.memberAdminCheckbox.checked
    );
    state = result.state;
    el.memberNameInput.value = '';
    el.memberAdminCheckbox.checked = false;
    render();
  } catch (err) {
    showToast(err.message, true);
  }
});

el.btnSelectAllSplit.addEventListener('click', () => {
  const boxes = el.splitMembersContainer.querySelectorAll('input[type="checkbox"]');
  boxes.forEach((box) => {
    box.checked = true;
  });
  const tour = getActiveTour(state);
  if (tour) renderCustomSplits(tour);
});

el.splitTypeSelect.addEventListener('change', () => {
  const tour = getActiveTour(state);
  if (tour) renderCustomSplits(tour);
});

el.btnCancelEdit.addEventListener('click', () => {
  resetExpenseForm();
});

el.addExpenseForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const tour = getActiveTour(state);
  if (!tour) return;
  try {
    const payload = {
      title: el.expenseTitleInput.value,
      amount: el.expenseAmountInput.value,
      paidById: el.expensePaidBySelect.value,
      splitBetweenIds: getSelectedSplitIds(),
      splitType: el.splitTypeSelect.value,
      customSplits: getCustomSplitsPayload(),
      date: el.expenseDateInput.value,
    };
    if (editingExpenseId) {
      const result = updateExpense(state, tour.id, editingExpenseId, payload);
      state = result.state;
      showToast(`Updated "${payload.title}".`);
    } else {
      const result = addExpense(state, tour.id, payload);
      state = result.state;
      showToast(`Added "${result.expense.title}".`);
    }
    resetExpenseForm();
    render();
  } catch (err) {
    showToast(err.message, true);
  }
});

el.settleModeSelect.addEventListener('change', (e) => {
  const tour = getActiveTour(state);
  if (!tour) return;
  const mode = e.target.value;
  if (mode === 'admin' && !tour.members.some((m) => m.isAdmin)) {
    showToast('Assign at least one Admin first to settle via Admin.', true);
    e.target.value = 'direct';
    return;
  }
  state = updateTourSettings(state, tour.id, { settleMode: mode });
  render();
});

el.settleAdminSelect.addEventListener('change', (e) => {
  const tour = getActiveTour(state);
  if (!tour) return;
  state = updateTourSettings(state, tour.id, { settleAdminId: e.target.value });
  render();
});

el.expenseSearchInput.addEventListener('input', () => {
  const tour = getActiveTour(state);
  if (tour) renderExpenses(tour);
});

el.expenseFilterMember.addEventListener('change', () => {
  const tour = getActiveTour(state);
  if (tour) renderExpenses(tour);
});

el.btnCopySummary.addEventListener('click', async () => {
  const tour = getActiveTour(state);
  if (!tour) return;
  const summary = calculateBalances(tour.members, tour.expenses, tour.payments || []);
  const settlements = getSettlements(tour, summary);
  const text = formatSummaryText(tour, summary, settlements);

  try {
    await navigator.clipboard.writeText(text);
    showToast('Summary copied to clipboard!');
  } catch {
    showToast('Could not access clipboard in this browser.', true);
  }
});

el.btnShareWhatsapp.addEventListener('click', () => {
  const tour = getActiveTour(state);
  if (!tour) return;
  const summary = calculateBalances(tour.members, tour.expenses, tour.payments || []);
  const settlements = getSettlements(tour, summary);
  const text = formatSummaryText(tour, summary, settlements);
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
});

el.btnExport.addEventListener('click', () => {
  const tour = getActiveTour(state);
  if (!tour) return;
  const json = exportTourJson(tour);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = tour.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tour';
  a.href = url;
  a.download = `${safeName}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Exported "${tour.name}".`);
});

el.btnExportPdf.addEventListener('click', () => {
  const tour = getActiveTour(state);
  if (!tour) return;

  const originalTitle = document.title;
  document.title = `${tour.name} - TourSplit Report`;

  const modeLabel =
    tour.settleMode === 'admin' ? 'Settle via Admin' : 'Simplest (Fewest Transfers)';
  const generatedAt = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  el.printReportMeta.innerHTML = '';
  const modeLine = document.createElement('div');
  modeLine.textContent = `Mode: ${modeLabel}`;
  const dateLine = document.createElement('div');
  dateLine.textContent = `Generated: ${generatedAt}`;
  el.printReportMeta.append(modeLine, dateLine);

  const restoreTitle = () => {
    document.title = originalTitle;
  };
  window.addEventListener('afterprint', restoreTitle, { once: true });

  window.print();
});

el.btnImport.addEventListener('click', () => {
  el.importFileInput.click();
});

el.importFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const result = importTourJson(state, text);
    state = result.state;
    showToast(`Imported tour "${result.tour.name}".`);
    render();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    el.importFileInput.value = '';
  }
});

render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
