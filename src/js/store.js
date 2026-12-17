/**
 * State management & localStorage persistence for Tour Expense Splitter.
 */

const STORAGE_KEY = 'tour_expense_app_v1';

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function getDefaultState() {
  return {
    activeTourId: null,
    tours: [],
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.tours)) return getDefaultState();
    return {
      activeTourId: parsed.activeTourId || (parsed.tours[0]?.id ?? null),
      tours: parsed.tours,
    };
  } catch {
    return getDefaultState();
  }
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function getActiveTour(state) {
  if (!state.tours.length) return null;
  return state.tours.find((t) => t.id === state.activeTourId) || state.tours[0];
}

export function createTour(state, name, currency = '₹') {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    throw new Error('Tour name cannot be empty.');
  }

  const tour = {
    id: generateId('tour'),
    name: trimmed,
    currency: currency || '₹',
    settleMode: 'direct', // 'direct' | 'admin'
    createdAt: new Date().toISOString(),
    members: [],
    expenses: [],
  };

  const next = {
    activeTourId: tour.id,
    tours: [tour, ...state.tours],
  };
  saveState(next);
  return { state: next, tour };
}

export function selectTour(state, tourId) {
  const exists = state.tours.some((t) => t.id === tourId);
  if (!exists) return state;
  const next = { ...state, activeTourId: tourId };
  saveState(next);
  return next;
}

export function updateTourSettings(state, tourId, updates) {
  const next = {
    ...state,
    tours: state.tours.map((t) => (t.id === tourId ? { ...t, ...updates } : t)),
  };
  saveState(next);
  return next;
}

export function deleteTour(state, tourId) {
  const remaining = state.tours.filter((t) => t.id !== tourId);
  const next = {
    tours: remaining,
    activeTourId:
      state.activeTourId === tourId ? (remaining[0]?.id ?? null) : state.activeTourId,
  };
  saveState(next);
  return next;
}

export function addMember(state, tourId, name, isAdmin = false) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    throw new Error('Member name cannot be empty.');
  }

  const tour = state.tours.find((t) => t.id === tourId);
  if (!tour) throw new Error('Tour not found.');

  const duplicate = tour.members.some(
    (m) => m.name.toLowerCase() === trimmed.toLowerCase()
  );
  if (duplicate) {
    throw new Error(`"${trimmed}" is already in this tour.`);
  }

  const member = {
    id: generateId('mem'),
    name: trimmed,
    isAdmin: Boolean(isAdmin),
  };

  const next = {
    ...state,
    tours: state.tours.map((t) =>
      t.id === tourId ? { ...t, members: [...t.members, member] } : t
    ),
  };
  saveState(next);
  return { state: next, member };
}

export function toggleAdmin(state, tourId, memberId) {
  const next = {
    ...state,
    tours: state.tours.map((t) => {
      if (t.id !== tourId) return t;
      return {
        ...t,
        members: t.members.map((m) =>
          m.id === memberId ? { ...m, isAdmin: !m.isAdmin } : m
        ),
      };
    }),
  };
  saveState(next);
  return next;
}

export function removeMember(state, tourId, memberId) {
  const tour = state.tours.find((t) => t.id === tourId);
  if (!tour) return state;

  const hasExpenses = tour.expenses.some(
    (e) => e.paidById === memberId || e.splitBetweenIds.includes(memberId)
  );
  if (hasExpenses) {
    throw new Error('Cannot remove a member who is part of an existing expense.');
  }

  const next = {
    ...state,
    tours: state.tours.map((t) =>
      t.id === tourId
        ? { ...t, members: t.members.filter((m) => m.id !== memberId) }
        : t
    ),
  };
  saveState(next);
  return next;
}

export function addExpense(state, tourId, { title, amount, paidById, splitBetweenIds }) {
  const trimmedTitle = String(title || '').trim();
  const numAmount = Number(amount);

  if (!trimmedTitle) {
    throw new Error('Expense description cannot be empty.');
  }
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    throw new Error('Amount must be greater than 0.');
  }
  if (!paidById) {
    throw new Error('Please select who paid.');
  }
  if (!Array.isArray(splitBetweenIds) || splitBetweenIds.length === 0) {
    throw new Error('Select at least one member to split the expense.');
  }

  const expense = {
    id: generateId('exp'),
    title: trimmedTitle,
    amount: Math.round(numAmount * 100) / 100,
    paidById,
    splitBetweenIds: [...splitBetweenIds],
    createdAt: new Date().toISOString(),
  };

  const next = {
    ...state,
    tours: state.tours.map((t) =>
      t.id === tourId ? { ...t, expenses: [expense, ...t.expenses] } : t
    ),
  };
  saveState(next);
  return { state: next, expense };
}

export function deleteExpense(state, tourId, expenseId) {
  const next = {
    ...state,
    tours: state.tours.map((t) =>
      t.id === tourId
        ? { ...t, expenses: t.expenses.filter((e) => e.id !== expenseId) }
        : t
    ),
  };
  saveState(next);
  return next;
}

export function exportTourJson(tour) {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      tour,
    },
    null,
    2
  );
}

export function importTourJson(state, jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON file.');
  }

  const rawTour = parsed?.tour || parsed;
  if (
    !rawTour ||
    typeof rawTour.name !== 'string' ||
    !Array.isArray(rawTour.members) ||
    !Array.isArray(rawTour.expenses)
  ) {
    throw new Error('File does not match the Tour Expense format.');
  }

  const importedTour = {
    id: generateId('tour'),
    name: rawTour.name.trim() || 'Imported Tour',
    currency: rawTour.currency || '₹',
    settleMode: rawTour.settleMode === 'admin' ? 'admin' : 'direct',
    createdAt: rawTour.createdAt || new Date().toISOString(),
    members: rawTour.members.map((m) => ({
      id: String(m.id),
      name: String(m.name),
      isAdmin: Boolean(m.isAdmin),
    })),
    expenses: rawTour.expenses.map((e) => ({
      id: String(e.id || generateId('exp')),
      title: String(e.title),
      amount: Number(e.amount) || 0,
      paidById: String(e.paidById),
      splitBetweenIds: Array.isArray(e.splitBetweenIds)
        ? e.splitBetweenIds.map(String)
        : rawTour.members.map((m) => String(m.id)),
      createdAt: e.createdAt || new Date().toISOString(),
    })),
  };

  const next = {
    activeTourId: importedTour.id,
    tours: [importedTour, ...state.tours],
  };
  saveState(next);
  return { state: next, tour: importedTour };
}
