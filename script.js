"use strict";

/* ---------- Storage service: the only code that touches localStorage ---------- */
const STORAGE_KEY = "learntrack-data";

const emptyData = () => ({ goals: [], topics: [], sessions: [], profile: { name: "Student", email: "", theme: "light" } });

const storage = {
  load() {
    const clean = emptyData();
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) return clean;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") throw new Error("Saved data is not an object");
      // Keep only well-formed records, so array methods are always safe
      const list = (value) => (Array.isArray(value) ? value.filter((r) => r && typeof r.id === "string") : []);
      const text = (value) => String(value ?? "");
      clean.goals = list(saved.goals).map((g) => ({ ...g, title: text(g.title), description: text(g.description), targetDate: text(g.targetDate), status: text(g.status || "Active") }));
      clean.topics = list(saved.topics)
        .filter((t) => clean.goals.some((g) => g.id === t.goalId))
        .map((t) => ({ ...t, name: text(t.name), completed: t.completed === true }));
      clean.sessions = list(saved.sessions)
        .filter((s) => clean.goals.some((g) => g.id === s.goalId))
        .map((s) => ({ ...s, date: text(s.date), notes: text(s.notes), minutes: Number(s.minutes) || 0 }));
      const profile = saved.profile || {};
      clean.profile = { name: text(profile.name || "Student"), email: text(profile.email), theme: profile.theme === "dark" ? "dark" : "light" };
    } catch (error) {
      console.error("Could not load data:", error);
      showMessage("Saved data could not be read. LearnTrack started empty.");
      try {
        if (raw !== null) localStorage.setItem(STORAGE_KEY + "-backup", raw);
      } catch (backupError) {
        console.error("Backup failed:", backupError);
      }
    }
    return clean;
  },
  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
      console.error("Could not save data:", error);
      showMessage("Your change could not be saved. Check browser storage settings.");
    }
  },
};

/* ---------- Helpers ---------- */
const $ = (selector) => document.querySelector(selector);

function showMessage(text) {
  $("#message").textContent = text;
  $("#message").hidden = false;
}

let data = storage.load();

const goalForm = $("#goal-form");
const topicForm = $("#topic-form");
const sessionForm = $("#session-form");
const settingsForm = $("#settings-form");

const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const findById = (collection, id) => data[collection].find((r) => r.id === id);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hours = (sessions) => (sessions.reduce((sum, s) => sum + s.minutes, 0) / 60).toFixed(1) + " h";
const matches = (text, inputId) => text.toLowerCase().includes($(inputId).value.trim().toLowerCase());
const newestFirst = () => [...data.sessions].sort((a, b) => b.date.localeCompare(a.date));
const empty = (text) => `<p class="muted">${text}</p>`;
const renderList = (selector, records, template, emptyText) => {
  $(selector).innerHTML = records.map(template).join("") || empty(emptyText);
};

// Local date as YYYY-MM-DD (daysAgo = 1 means yesterday)
function dateKey(daysAgo = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* ---------- Add, update, delete ---------- */
function commit() {
  storage.save();
  renderAll();
}

function addRecord(collection, record) {
  data[collection].push({ ...record, id: makeId() });
  commit();
  toast("Added");
}

function updateRecord(collection, id, changes) {
  const record = findById(collection, id);
  if (record) Object.assign(record, changes);
  commit();
  if (changes.completed) celebrate();
  toast(changes.completed ? "Topic completed. Nice work!" : "Updated");
}

function deleteRecord(collection, id) {
  data[collection] = data[collection].filter((r) => r.id !== id);
  // Clean up records that pointed to the deleted one
  if (collection === "goals") {
    data.topics = data.topics.filter((t) => t.goalId !== id);
    data.sessions = data.sessions.filter((s) => s.goalId !== id);
  }
  if (collection === "topics") {
    data.sessions.forEach((s) => { if (s.topicId === id) s.topicId = ""; });
  }
  commit();
  toast("Deleted");
}

/* ---------- Calculations ---------- */
function progress(goal) {
  const topics = data.topics.filter((t) => t.goalId === goal.id);
  const done = topics.filter((t) => t.completed).length;
  let percent = topics.length ? Math.round((done / topics.length) * 100) : 0;
  if (goal.status === "Completed") percent = 100;
  return { done, total: topics.length, percent };
}

// Consecutive study days, ending today or yesterday
function streak() {
  const days = new Set(data.sessions.map((s) => s.date));
  let offset = days.has(dateKey()) ? 0 : 1;
  let count = 0;
  while (days.has(dateKey(offset))) {
    count++;
    offset++;
  }
  return count;
}

/* ---------- Templates ---------- */
const buttons = (type, id) => `<span>
  <button class="plain" data-action="edit" data-type="${type}" data-id="${escapeHtml(id)}">Edit</button>
  <button class="danger" data-action="delete" data-type="${type}" data-id="${escapeHtml(id)}">Delete</button></span>`;

function progressBar(goal) {
  const p = progress(goal);
  return `<div class="bar"><i style="width:${p.percent}%"></i></div><small>${p.percent}% complete, ${p.done} of ${p.total} topics done</small>`;
}

const goalSummary = (g) => `<div class="item"><strong>${escapeHtml(g.title)}</strong>${progressBar(g)}</div>`;

function sessionItem(s, editable) {
  const goal = findById("goals", s.goalId);
  const topic = findById("topics", s.topicId);
  return `<div class="item"><div class="row"><strong>${escapeHtml(goal?.title ?? "")}</strong><span class="badge">${s.minutes} min</span></div>
    <div class="muted">${escapeHtml(s.date)}, ${escapeHtml(topic?.name ?? "No specific topic")}</div>
    <div>${escapeHtml(s.notes)}</div>${editable ? buttons("sessions", s.id) : ""}</div>`;
}

const statCards = (stats) => stats.map(([label, value]) => `<div class="stat">${label}<b>${value}</b></div>`).join("");

/* ---------- Dropdowns ---------- */
function fillSelect(select, records, labelKey, placeholder) {
  const previous = select.value;
  select.innerHTML = `<option value="">${placeholder}</option>` +
    records.map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r[labelKey])}</option>`).join("");
  select.value = records.some((r) => r.id === previous) ? previous : "";
}

function fillSessionTopics() {
  const goalId = sessionForm.elements.goalId.value;
  fillSelect(sessionForm.elements.topicId, data.topics.filter((t) => t.goalId === goalId), "name", "No specific topic");
}

/* ---------- Rendering ---------- */
function renderDashboard() {
  $("#welcome").textContent = `Welcome, ${data.profile.name}`;
  $("#today").textContent = new Date().toLocaleDateString(undefined, { dateStyle: "full" });
  $("#dash-stats").innerHTML = statCards([
    ["Total goals", data.goals.length],
    ["Active goals", data.goals.filter((g) => g.status === "Active").length],
    ["Completed topics", data.topics.filter((t) => t.completed).length],
    ["Study time", hours(data.sessions)],
    ["Current streak", `${streak()} days`],
  ]);
  renderList("#dash-goals", data.goals, goalSummary, "No goals yet. Create one in My Goals.");
  renderList("#dash-sessions", newestFirst().slice(0, 5), (s) => sessionItem(s, false), "No sessions yet. Record one in Study Sessions.");
}

function renderGoals() {
  const status = $("#goal-filter").value;
  const goals = data.goals.filter((g) => matches(`${g.title} ${g.description}`, "#goal-search") && (!status || g.status === status));
  renderList("#goal-list", goals, (g) => `<div class="item">
    <div class="row"><strong>${escapeHtml(g.title)}</strong><span class="badge">${escapeHtml(g.status)}</span></div>
    <div>${escapeHtml(g.description)}</div><div class="muted">Target: ${escapeHtml(g.targetDate)}</div>
    ${progressBar(g)}<div>${buttons("goals", g.id)}</div></div>`,
    data.goals.length ? "No goals match your search." : "No goals yet. Add your first one above.");
}

function renderTopics() {
  const filter = $("#topic-filter").value;
  const visible = data.topics.filter((t) => matches(t.name, "#topic-search") && (!filter || t.completed === (filter === "done")));
  const goals = data.goals.filter((g) => visible.some((t) => t.goalId === g.id));
  renderList("#topic-list", goals, (g) => `<div class="card"><h2>${escapeHtml(g.title)}</h2>${progressBar(g)}
    ${visible.filter((t) => t.goalId === g.id).map((t) => `<div class="item row">
      <label class="row"><input type="checkbox" data-toggle="${escapeHtml(t.id)}" ${t.completed ? "checked" : ""} style="width:auto">
      <span class="${t.completed ? "done" : ""}">${escapeHtml(t.name)}</span></label>${buttons("topics", t.id)}</div>`).join("")}</div>`,
    data.topics.length ? "No topics match your search." : data.goals.length ? "No topics yet. Add one above." : "Create a goal first, then add topics to it.");
}

function renderSessions() {
  const goalId = $("#session-filter").value;
  const from = $("#session-from").value;
  const to = $("#session-to").value;
  const visible = newestFirst().filter((s) => {
    const text = `${s.notes} ${findById("goals", s.goalId)?.title ?? ""} ${findById("topics", s.topicId)?.name ?? ""}`;
    return matches(text, "#session-search") && (!goalId || s.goalId === goalId) && (!from || s.date >= from) && (!to || s.date <= to);
  });
  $("#session-total").textContent = `Total shown: ${hours(visible)}. All time: ${hours(data.sessions)}.`;
  renderList("#session-list", visible, (s) => sessionItem(s, true),
    data.sessions.length ? "No sessions match your filters." : "No sessions yet. Record your first one above.");
}

function renderReports() {
  const weekday = (new Date().getDay() + 6) % 7; // Monday = 0
  const weekStart = dateKey(weekday);
  const month = dateKey().slice(0, 7);
  $("#report-stats").innerHTML = statCards([
    ["Total study time", hours(data.sessions)],
    ["This week", hours(data.sessions.filter((s) => s.date >= weekStart && s.date <= dateKey()))],
    ["This month", hours(data.sessions.filter((s) => s.date.startsWith(month)))],
    ["Completed topics", data.topics.filter((t) => t.completed).length],
  ]);

  const minutesOn = (date) => data.sessions.filter((s) => s.date === date).reduce((sum, s) => sum + s.minutes, 0);
  const week = [6, 5, 4, 3, 2, 1, 0].map((n) => ({ date: dateKey(n), minutes: minutesOn(dateKey(n)) }));
  const max = Math.max(1, ...week.map((d) => d.minutes));
  $("#report-chart").innerHTML = week.map((d) => `<div class="column"><span>${d.minutes}m</span>
    <i style="height:${(d.minutes / max) * 130}px"></i><span>${d.date.slice(5)}</span></div>`).join("");

  renderList("#report-goals", data.goals, goalSummary, "Add a goal to see its completion.");
  const dates = [...new Set(newestFirst().map((s) => s.date))];
  renderList("#report-history", dates, (date) => `<div class="item row"><span>${escapeHtml(date)}</span><strong>${minutesOn(date)} min</strong></div>`,
    "Your study history appears after your first session.");
}

function renderAll() {
  document.documentElement.dataset.theme = data.profile.theme;
  fillSelect(topicForm.elements.goalId, data.goals, "title", "Choose a goal");
  fillSelect(sessionForm.elements.goalId, data.goals, "title", "Choose a goal");
  fillSelect($("#session-filter"), data.goals, "title", "All goals");
  fillSessionTopics();
  renderDashboard();
  renderGoals();
  renderTopics();
  renderSessions();
  renderReports();
}

/* ---------- Forms ---------- */
function resetForm(form) {
  form.reset();
  form.elements.id.value = ""; // reset() does not clear hidden inputs
  form.querySelector(".error").textContent = "";
  if (form === sessionForm) {
    form.elements.date.value = dateKey();
    fillSessionTopics();
  }
}

// The Clear button also has to empty the hidden id, so it calls resetForm()
function handleClear(form) {
  const button = form.querySelector('[type="reset"]');
  button.type = "button";
  button.addEventListener("click", () => resetForm(form));
}

// validate() returns an error message, or "" when the values are valid
function setupForm(form, collection, validate) {
  handleClear(form);
  form.addEventListener("submit", (event) => submitForm(event, form, collection, validate));
}

function submitForm(event, form, collection, validate) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  Object.keys(values).forEach((key) => { values[key] = values[key].trim(); });
  const error = validate(values);
  form.querySelector(".error").textContent = error;
  if (error) return;

  const { id, ...record } = values;
  if (collection === "sessions") record.minutes = Number(record.minutes);
  if (collection === "topics") {
    if (!id) record.completed = false;
    // A topic moved to another goal is unlinked from the old goal's sessions
    else if (findById("topics", id)?.goalId !== record.goalId) {
      data.sessions.forEach((s) => { if (s.topicId === id) s.topicId = ""; });
    }
  }
  resetForm(form);
  if (id) updateRecord(collection, id, record);
  else addRecord(collection, record);
}

const forms = { goals: goalForm, topics: topicForm, sessions: sessionForm };

function startEdit(type, id) {
  const record = findById(type, id);
  if (!record) return;
  const form = forms[type];
  resetForm(form);
  for (const [key, value] of Object.entries(record)) {
    const field = form.elements.namedItem(key);
    if (field) field.value = value;
  }
  // topicId may be restored only after the topic list matches the goal
  if (type === "sessions") {
    fillSessionTopics();
    form.elements.topicId.value = record.topicId || "";
  }
  form.scrollIntoView();
}

/* ---------- Events ---------- */
setupForm(goalForm, "goals", (v) => {
  if (!v.title) return "Enter a goal title.";
  if (v.title.length > 60) return "Title must be 60 characters or fewer.";
  return v.targetDate ? "" : "Choose a target date.";
});

setupForm(topicForm, "topics", (v) => {
  if (!findById("goals", v.goalId)) return "Choose a learning goal.";
  return v.name ? "" : "Enter a topic name.";
});

setupForm(sessionForm, "sessions", (v) => {
  if (!findById("goals", v.goalId)) return "Choose a learning goal.";
  if (v.topicId && findById("topics", v.topicId)?.goalId !== v.goalId) return "Choose a topic from this goal.";
  if (!v.date || v.date > dateKey()) return "Choose a study date that is not in the future.";
  const minutes = Number(v.minutes);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440 ? "" : "Enter whole minutes from 1 to 1440.";
});

function fillSettings() {
  settingsForm.elements.displayName.value = data.profile.name;
  settingsForm.elements.email.value = data.profile.email;
  settingsForm.elements.theme.value = data.profile.theme;
  settingsForm.querySelector(".error").textContent = "";
}

settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const { displayName, email, theme } = settingsForm.elements;
  const error = email.validity.valid ? "" : "Enter a valid email address, or leave it empty.";
  settingsForm.querySelector(".error").textContent = error;
  if (error) return;
  data.profile = { name: displayName.value.trim() || "Student", email: email.value.trim(), theme: theme.value };
  commit();
  showMessage("Settings saved.");
});

// The theme applies as soon as it is selected
settingsForm.elements.theme.addEventListener("change", (event) => {
  data.profile.theme = event.target.value;
  commit();
});

$("#reset-data").addEventListener("click", () => {
  if (!confirm("Delete all goals, topics, sessions and settings? This cannot be undone.")) return;
  data = emptyData();
  Object.values(forms).forEach(resetForm);
  commit();
  fillSettings();
  showMessage("All data has been reset.");
});

sessionForm.elements.goalId.addEventListener("change", fillSessionTopics);

// One listener handles every Edit and Delete button
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, type, id } = button.dataset;
  if (action === "edit") return startEdit(type, id);
  const warning = type === "goals" ? "Delete this goal with its topics and sessions?" : "Delete this item?";
  if (!confirm(warning)) return;
  Object.values(forms).forEach(resetForm);
  deleteRecord(type, id);
});

document.addEventListener("change", (event) => {
  const id = event.target.dataset.toggle;
  if (id) updateRecord("topics", id, { completed: event.target.checked });
});

["goal", "topic", "session"].forEach((name) => {
  const render = { goal: renderGoals, topic: renderTopics, session: renderSessions }[name];
  document.querySelectorAll(`[id^="${name}-search"], [id^="${name}-filter"], #${name}-from, #${name}-to`)
    .forEach((input) => input.addEventListener("input", render));
});

/* ---------- Interactive extras ---------- */
let toastTimeout;
function toast(text) {
  showMessage(text);
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { $("#message").hidden = true; }, 2500);
}

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function celebrate() {
  if (calm()) return;
  for (let i = 0; i < 50; i++) {
    const piece = document.createElement("i");
    piece.className = "confetti";
    piece.style.cssText = `left:${Math.random() * 100}vw;background:hsl(${Math.random() * 360} 85% 60%);animation-delay:${Math.random() * 0.4}s`;
    document.body.append(piece);
    setTimeout(() => piece.remove(), 2200);
  }
}

// Numbers on the visible page count up when you open it
function countUp() {
  if (calm()) return;
  document.querySelectorAll(".view:not([hidden]) .stat b").forEach((element) => {
    const final = element.textContent;
    const target = parseFloat(final);
    const start = performance.now();
    function step(now) {
      const part = Math.min((now - start) / 700, 1);
      const decimals = final.includes(".") ? 1 : 0;
      element.textContent = part < 1 ? final.replace(/[\d.]+/, (target * part).toFixed(decimals)) : final;
      if (part < 1 && element.isConnected) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}

// Focus timer: uses clock time, so it stays accurate in background tabs
let timerStart = null;
let timerSaved = 0;
let timerTick;
const elapsed = () => timerSaved + (timerStart ? Date.now() - timerStart : 0);

function showTimer() {
  const seconds = Math.floor(elapsed() / 1000);
  $("#timer-display").textContent = [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

function setTimer(running) {
  timerSaved = elapsed();
  timerStart = running ? Date.now() : null;
  clearInterval(timerTick);
  if (running) timerTick = setInterval(showTimer, 500);
  $("#timer-toggle").textContent = running ? "Pause" : "Start";
  showTimer();
}

$("#timer-toggle").addEventListener("click", () => setTimer(!timerStart));
$("#timer-reset").addEventListener("click", () => {
  setTimer(false);
  timerSaved = 0;
  showTimer();
});
$("#timer-use").addEventListener("click", () => {
  if (elapsed() < 60000) return toast("Run the timer for at least 1 minute.");
  setTimer(false);
  sessionForm.elements.minutes.value = Math.min(1440, Math.round(elapsed() / 60000));
  toast("Duration filled in. Save the session to keep it.");
});

$("#theme-toggle").addEventListener("click", () => {
  data.profile.theme = data.profile.theme === "dark" ? "light" : "dark";
  commit();
  settingsForm.elements.theme.value = data.profile.theme;
});

/* ---------- Navigation ---------- */
function showView() {
  const views = [...document.querySelectorAll(".view")];
  const current = views.find((v) => "#" + v.id === location.hash) || views[0];
  views.forEach((v) => { v.hidden = v !== current; });
  document.querySelectorAll(".sidebar a").forEach((a) => a.classList.toggle("active", a.hash === "#" + current.id));
  if (current.id === "settings") fillSettings();
  renderAll(); // refreshes date-based values too
  window.scrollTo(0, 0);
  countUp();
}

window.addEventListener("hashchange", () => {
  $("#message").hidden = true;
  showView();
});

resetForm(sessionForm);
showView();

/* ---------- Sidebar icons, collapse and keyboard shortcuts ---------- */
const iconPaths = [
  "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  "M12 3a9 9 0 1 0 9 9M12 8a4 4 0 1 0 4 4M12 12l8-8",
  "M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1",
  "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 3",
  "M4 20V10M10 20V4M16 20v-7M22 20H2",
  "M4 7h16M4 17h16M9 4v6M15 14v6",
];
const navLinks = [...document.querySelectorAll(".sidebar a")];
navLinks.forEach((link, i) => {
  const name = link.textContent;
  link.title = `${name} (Alt+${i + 1})`;
  link.setAttribute("aria-label", name);
  link.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${iconPaths[i]}"/></svg><span class="label">${name}</span>`;
});

function makeButton(text, parent, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "plain";
  button.textContent = text;
  button.addEventListener("click", onClick);
  parent.append(button);
  return button;
}

const collapseButton = makeButton("☰", $(".sidebar"), () => document.body.classList.toggle("collapsed"));
collapseButton.id = "collapse";
collapseButton.setAttribute("aria-label", "Collapse or expand sidebar");

document.addEventListener("keydown", (event) => {
  const number = event.code.startsWith("Digit") ? Number(event.code.slice(5)) : 0;
  if (event.altKey && navLinks[number - 1]) {
    event.preventDefault();
    location.hash = navLinks[number - 1].hash;
  }
});

/* ---------- Backup: export and import ---------- */
makeButton("Export backup", $("#settings"), () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  link.download = `learntrack-${dateKey()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

const filePicker = document.createElement("input");
filePicker.type = "file";
filePicker.accept = ".json";
makeButton("Import backup", $("#settings"), () => filePicker.click());

filePicker.addEventListener("change", async () => {
  const file = filePicker.files[0];
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (![imported?.goals, imported?.topics, imported?.sessions].every(Array.isArray)) throw new Error("Not a LearnTrack backup");
    if (!confirm("Replace your current data with this backup?")) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(imported));
    data = storage.load(); // reuses the same safety checks as startup
    Object.values(forms).forEach(resetForm);
    commit();
    fillSettings();
    toast("Backup imported.");
  } catch (error) {
    console.error("Import failed:", error);
    toast("That file is not a valid LearnTrack backup.");
  } finally {
    filePicker.value = "";
  }
});