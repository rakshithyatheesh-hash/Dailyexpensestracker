const storageKey = "daily-expense-tracker-v1";
const currencyKey = "daily-expense-tracker-currency";
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const dayName = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const colors = ["#0f766e", "#2563eb", "#b7791f", "#2f855a", "#7c3aed", "#b42318", "#475467"];

let expenses = loadExpenses();
let editingId = null;
let activeRange = "all";
let deferredInstallPrompt = null;

const form = document.querySelector("#expenseForm");
const amountInput = document.querySelector("#amount");
const categoryInput = document.querySelector("#category");
const noteInput = document.querySelector("#note");
const dateInput = document.querySelector("#date");
const timeInput = document.querySelector("#time");
const submitBtn = document.querySelector("#submitBtn");
const cancelEditBtn = document.querySelector("#cancelEditBtn");
const formMode = document.querySelector("#formMode");
const searchInput = document.querySelector("#search");
const currencyInput = document.querySelector("#currencyCode");
const installCard = document.querySelector("#installCard");
const installBtn = document.querySelector("#installBtn");

setDefaults();
currencyInput.value = localStorage.getItem(currencyKey) || "INR";
render();
registerServiceWorker();

form.addEventListener("submit", (event) => {
  event.preventDefault();

  const amount = Number(amountInput.value);
  if (!Number.isFinite(amount) || amount <= 0) return;

  const expense = {
    id: editingId || crypto.randomUUID(),
    amount,
    category: categoryInput.value,
    note: noteInput.value.trim(),
    date: dateInput.value,
    time: timeInput.value
  };

  if (editingId) {
    expenses = expenses.map((item) => item.id === editingId ? expense : item);
  } else {
    expenses = [expense, ...expenses];
  }

  saveExpenses();
  resetForm();
  render();
});

cancelEditBtn.addEventListener("click", resetForm);

document.querySelectorAll(".filter").forEach((button) => {
  button.addEventListener("click", () => {
    activeRange = button.dataset.range;
    document.querySelectorAll(".filter").forEach((item) => item.classList.toggle("active", item === button));
    render();
  });
});

searchInput.addEventListener("input", render);

currencyInput.addEventListener("change", () => {
  localStorage.setItem(currencyKey, currencyInput.value);
  render();
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installCard.hidden = false;
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  installCard.hidden = true;
});

installBtn.addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installCard.hidden = true;
});

document.querySelector("#seedBtn").addEventListener("click", () => {
  expenses = sampleExpenses();
  saveExpenses();
  resetForm();
  render();
});

document.querySelector("#exportBtn").addEventListener("click", exportCsv);

document.querySelector("#clearBtn").addEventListener("click", () => {
  if (!expenses.length || !confirm("Clear all expenses?")) return;
  expenses = [];
  saveExpenses();
  resetForm();
  render();
});

document.querySelector("#expenseRows").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const id = button.dataset.id;
  if (button.dataset.action === "edit") {
    startEdit(id);
  }

  if (button.dataset.action === "delete") {
    expenses = expenses.filter((expense) => expense.id !== id);
    saveExpenses();
    render();
  }
});

function loadExpenses() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) || [];
  } catch {
    return [];
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  if (!window.isSecureContext) return;

  navigator.serviceWorker.register("service-worker.js").catch(() => {
    // The app still works without offline install support.
  });
}

function saveExpenses() {
  localStorage.setItem(storageKey, JSON.stringify(expenses));
}

function setDefaults() {
  const now = new Date();
  dateInput.value = toDateValue(now);
  timeInput.value = toTimeValue(now);
}

function resetForm() {
  editingId = null;
  form.reset();
  setDefaults();
  submitBtn.textContent = "Add";
  formMode.textContent = "New";
  cancelEditBtn.hidden = true;
}

function startEdit(id) {
  const expense = expenses.find((item) => item.id === id);
  if (!expense) return;

  editingId = id;
  amountInput.value = expense.amount;
  categoryInput.value = expense.category;
  noteInput.value = expense.note;
  dateInput.value = expense.date;
  timeInput.value = expense.time;
  submitBtn.textContent = "Save";
  formMode.textContent = "Editing";
  cancelEditBtn.hidden = false;
  amountInput.focus();
}

function render() {
  const visible = getVisibleExpenses();
  renderMetrics();
  renderChart("#categoryChart", sumBy(visible, "category"), "amount");
  renderChart("#hourChart", sumByHour(visible), "amount");
  renderChart("#placeChart", countBy(visible, "note"), "count");
  renderChart("#dayChart", sumByDay(visible), "amount");
  renderRows(visible);

  const total = visible.reduce((sum, item) => sum + item.amount, 0);
  document.querySelector("#categoryTotal").textContent = formatMoney(total);
  document.querySelector("#hourTotal").textContent = formatMoney(total);
  document.querySelector("#dayTotal").textContent = formatMoney(total);
  document.querySelector("#placeTotal").textContent = `${visible.length} ${visible.length === 1 ? "entry" : "entries"}`;
  document.querySelector("#entryCount").textContent = `${visible.length} ${visible.length === 1 ? "entry" : "entries"}`;
}

function renderMetrics() {
  const now = new Date();
  const today = toDateValue(now);
  const month = today.slice(0, 7);
  const todayTotal = expenses.filter((item) => item.date === today).reduce((sum, item) => sum + item.amount, 0);
  const monthTotal = expenses.filter((item) => item.date.startsWith(month)).reduce((sum, item) => sum + item.amount, 0);
  const topCategory = topEntry(sumBy(expenses, "category"));
  const peakTime = topEntry(sumByHour(expenses));

  document.querySelector("#todayTotal").textContent = formatMoney(todayTotal);
  document.querySelector("#monthTotal").textContent = formatMoney(monthTotal);
  document.querySelector("#topCategory").textContent = topCategory ? topCategory.label : "None";
  document.querySelector("#peakTime").textContent = peakTime ? peakTime.label : "None";
}

function renderChart(selector, rows, type) {
  const container = document.querySelector(selector);
  container.innerHTML = "";

  if (!rows.length) {
    container.innerHTML = `<div class="empty-note"><strong>No data</strong><span>Nothing in this range.</span></div>`;
    return;
  }

  const max = Math.max(...rows.map((row) => row.value));
  rows.slice(0, 8).forEach((row, index) => {
    const width = max ? Math.max((row.value / max) * 100, 5) : 0;
    const value = type === "amount" ? formatMoney(row.value) : `${row.value}x`;
    const element = document.createElement("div");
    element.className = "bar-row";
    element.innerHTML = `
      <div class="bar-meta">
        <span class="bar-label" title="${escapeAttribute(row.label)}">${escapeHtml(row.label)}</span>
        <span class="bar-value">${value}</span>
      </div>
      <div class="bar-track">
        <div class="bar-fill" style="--bar-width: ${width}%; --bar-color: ${colors[index % colors.length]}"></div>
      </div>
    `;
    container.append(element);
  });
}

function renderRows(rows) {
  const tbody = document.querySelector("#expenseRows");
  const emptyState = document.querySelector("#emptyState");
  tbody.innerHTML = "";
  emptyState.style.display = rows.length ? "none" : "block";

  rows.forEach((expense) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${formatDate(expense.date)}</td>
      <td>${formatTime(expense.time)}</td>
      <td>${escapeHtml(expense.category)}</td>
      <td>${escapeHtml(expense.note)}</td>
      <td class="amount-cell">${formatMoney(expense.amount)}</td>
      <td class="action-cell">
        <div class="row-actions">
          <button class="small-action" type="button" data-action="edit" data-id="${expense.id}" title="Edit" aria-label="Edit">E</button>
          <button class="small-action delete" type="button" data-action="delete" data-id="${expense.id}" title="Delete" aria-label="Delete">x</button>
        </div>
      </td>
    `;
    tbody.append(tr);
  });
}

function getVisibleExpenses() {
  const query = searchInput.value.trim().toLowerCase();
  return expenses
    .filter((expense) => inRange(expense.date))
    .filter((expense) => {
      if (!query) return true;
      return `${expense.category} ${expense.note}`.toLowerCase().includes(query);
    })
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`));
}

function inRange(dateValue) {
  if (activeRange === "all") return true;

  const today = new Date();
  const expenseDate = new Date(`${dateValue}T00:00:00`);
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);

  if (activeRange === "today") {
    return dateValue === toDateValue(today);
  }

  if (activeRange === "week") {
    start.setDate(start.getDate() - 6);
    return expenseDate >= start;
  }

  if (activeRange === "month") {
    return dateValue.startsWith(toDateValue(today).slice(0, 7));
  }

  return true;
}

function sumBy(items, key) {
  const map = new Map();
  items.forEach((item) => map.set(item[key], (map.get(item[key]) || 0) + item.amount));
  return mapToRows(map);
}

function countBy(items, key) {
  const map = new Map();
  items.forEach((item) => map.set(item[key], (map.get(item[key]) || 0) + 1));
  return mapToRows(map);
}

function sumByHour(items) {
  const map = new Map();
  items.forEach((item) => {
    const hour = Number(item.time.slice(0, 2));
    const label = `${String(hour).padStart(2, "0")}:00-${String(hour).padStart(2, "0")}:59`;
    map.set(label, (map.get(label) || 0) + item.amount);
  });
  return mapToRows(map);
}

function sumByDay(items) {
  const map = new Map();
  items.forEach((item) => {
    const label = dayName.format(new Date(`${item.date}T00:00:00`));
    map.set(label, (map.get(label) || 0) + item.amount);
  });
  return mapToRows(map);
}

function mapToRows(map) {
  return [...map.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

function topEntry(rows) {
  return rows.length ? rows[0] : null;
}

function exportCsv() {
  const header = ["date", "time", "category", "note", "amount", "currency"];
  const rows = expenses.map((item) => [item.date, item.time, item.category, item.note, item.amount, currencyInput.value]);
  const csv = [header, ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `expenses-${toDateValue(new Date())}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function sampleExpenses() {
  const today = new Date();
  const daysAgo = (days) => {
    const date = new Date(today);
    date.setDate(date.getDate() - days);
    return toDateValue(date);
  };

  return [
    { id: crypto.randomUUID(), amount: 8.25, category: "Food", note: "Coffee", date: daysAgo(0), time: "09:10" },
    { id: crypto.randomUUID(), amount: 18.8, category: "Transport", note: "Ride share", date: daysAgo(0), time: "18:35" },
    { id: crypto.randomUUID(), amount: 42.2, category: "Food", note: "Dinner", date: daysAgo(1), time: "20:05" },
    { id: crypto.randomUUID(), amount: 79.99, category: "Shopping", note: "Shoes", date: daysAgo(2), time: "16:25" },
    { id: crypto.randomUUID(), amount: 14.5, category: "Food", note: "Lunch", date: daysAgo(3), time: "13:00" },
    { id: crypto.randomUUID(), amount: 65.0, category: "Bills", note: "Internet", date: daysAgo(4), time: "11:15" },
    { id: crypto.randomUUID(), amount: 22.0, category: "Entertainment", note: "Movie", date: daysAgo(5), time: "21:00" },
    { id: crypto.randomUUID(), amount: 31.4, category: "Health", note: "Pharmacy", date: daysAgo(6), time: "17:45" },
    { id: crypto.randomUUID(), amount: 120.0, category: "Travel", note: "Train ticket", date: daysAgo(9), time: "07:50" },
    { id: crypto.randomUUID(), amount: 54.8, category: "Shopping", note: "Groceries", date: daysAgo(12), time: "19:20" }
  ];
}

function toDateValue(date) {
  return date.toISOString().slice(0, 10);
}

function toTimeValue(date) {
  return date.toTimeString().slice(0, 5);
}

function formatDate(value) {
  return shortDate.format(new Date(`${value}T00:00:00`));
}

function formatTime(value) {
  const [hour, minute] = value.split(":").map(Number);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit"
  });
}

function formatMoney(value) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: currencyInput.value,
    maximumFractionDigits: currencyInput.value === "JPY" ? 0 : 2
  }).format(value);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}
