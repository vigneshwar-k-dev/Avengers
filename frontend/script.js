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
    queueSync(); // also send the change to the Spring Boot backend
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

// Which goal card is open, and which of its two choices
let openGoalId = "";
let openTab = "";
const isPractice = (name) => /^(problem solving|solve|practice)/i.test(name);
const tabNames = { concepts: "Conceptual questions", practice: "Problem solving" };
const inTab = (topic, tab) => isPractice(topic.name) === (tab === "practice");
const topicsOf = (goalId, tab) => data.topics.filter((t) => t.goalId === goalId && inTab(t, tab));

function choiceCard(attributes, title, topics) {
  const done = topics.filter((t) => t.completed).length;
  const percent = topics.length ? Math.round((done / topics.length) * 100) : 0;
  return `<button type="button" class="plain pick" ${attributes}><strong>${escapeHtml(title)}</strong>
    <span class="bar"><i style="width:${percent}%"></i></span><small>${done} of ${topics.length} done</small></button>`;
}

function renderTopics() {
  const goal = findById("goals", openGoalId);
  if (!goal) openTab = "";
  $("#topic-search").parentElement.hidden = !openTab;

  if (!goal) { // Step 1: one card per goal
    $("#topic-list").innerHTML = `<div class="stats">${data.goals.map((g) =>
      choiceCard(`data-open="${escapeHtml(g.id)}"`, g.title, data.topics.filter((t) => t.goalId === g.id))).join("")}</div>` +
      (data.goals.length ? "" : empty("Create a goal first, then add topics to it."));
    return;
  }

  const back = `<button type="button" class="plain" data-back>Back</button><h2>${escapeHtml(goal.title)}${openTab ? ": " + tabNames[openTab] : ""}</h2>`;
  if (!openTab) { // Step 2: two choices
    $("#topic-list").innerHTML = back + `<div class="stats">${Object.entries(tabNames).map(([tab, title]) =>
      choiceCard(`data-tab="${tab}"`, title, topicsOf(goal.id, tab))).join("")}</div>`;
    return;
  }

  const filter = $("#topic-filter").value; // Step 3: the topic list
  const visible = topicsOf(goal.id, openTab).filter((t) => matches(t.name, "#topic-search") && (!filter || t.completed === (filter === "done")));
  const generate = openTab === "practice" ? `<button type="button" data-generate>Get problems with AI</button>` : "";
  $("#topic-list").innerHTML = back + generate + (visible.map((t) => `<div class="item row">
    <label class="row"><input type="checkbox" data-toggle="${escapeHtml(t.id)}" ${t.completed ? "checked" : ""} style="width:auto">
    <span class="${t.completed ? "done" : ""}">${escapeHtml(t.name)}</span></label>${buttons("topics", t.id)}</div>`).join("") || empty("Nothing to show here yet."));
}

$("#topic-list").addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const { open, tab } = button.dataset;
  if (open) {
    openGoalId = open;
    topicForm.elements.goalId.value = open;
  } else if (tab) {
    openTab = tab;
  } else if ("back" in button.dataset) {
    if (openTab) openTab = "";
    else openGoalId = "";
  } else if ("generate" in button.dataset) {
    const goal = findById("goals", openGoalId);
    const items = await askAI({ role: goal.title, level: goal.level, topic: "problem solving practice problems" }, button);
    if (!items || !findById("goals", goal.id)) return;
    const names = items.map((item) => `Problem solving: ${item}`);
    showPreview(`${goal.title}: problems`, names, () => addTopics(goal.id, names));
    return;
  } else {
    return; // Edit, Delete and Break down have their own handlers
  }
  renderTopics();
});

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

/* ---------- AI roadmap and topic breakdown ---------- */
async function askAI(request, button) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Thinking...";
  try {
    const response = await fetch(API + "/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (!result.items?.length) throw new Error("The AI returned no topics. Try again.");
    return result.items;
  } catch (error) {
    console.error("AI request failed:", error);
    toast(`AI request failed: ${error.message}`);
    return null;
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

// Adds new topics to a goal, skipping names it already has
function addTopics(goalId, names) {
  names.forEach((full) => {
    const name = full.slice(0, 80);
    if (!data.topics.some((t) => t.goalId === goalId && t.name === name)) {
      data.topics.push({ id: makeId(), goalId, name, completed: false });
    }
  });
  commit();
}

const aiBox = document.createElement("div");
aiBox.className = "card";
aiBox.innerHTML = `<h2>Create a roadmap with AI</h2>
  <div class="filters"><label>Your dream role<input id="ai-role" maxlength="40" placeholder="Data analyst, UI designer..."></label>
  <label>Months<input id="ai-months" type="number" min="1" max="24" value="3"></label>
  <label>Your level<select id="ai-level"><option>Beginner</option><option>Intermediate</option><option>Proficient</option><option>Advanced</option><option>Master</option></select></label></div>`;
goalForm.before(aiBox);

const generateButton = makeButton("Generate roadmap", aiBox, async () => {
  const role = $("#ai-role").value.trim();
  const months = Number($("#ai-months").value);
  if (!role || !(months >= 1 && months <= 24)) return toast("Enter a role and 1 to 24 months.");
  const level = $("#ai-level").value;
  const items = await askAI({ role, months, level }, generateButton);
  if (!items) return;
  showPreview(`${role} (${level}, ${months} months)`, items, () => {
    const target = new Date();
    target.setMonth(target.getMonth() + Math.round(months));
    const goalId = makeId();
    data.goals.push({ id: goalId, title: role, level, description: `AI roadmap, ${level} level`, targetDate: target.toLocaleDateString("en-CA"), status: "Active" });
    addTopics(goalId, items);
  });
});

/* ---------- Preview page for AI results ---------- */
const previewPage = document.createElement("section");
previewPage.id = "preview";
previewPage.className = "view";
previewPage.hidden = true;
$("main").append(previewPage);

function showPreview(title, items, onAdd) {
  const group = (heading, list) => list.length
    ? `<div class="card"><h2>${heading}</h2>${list.map((item) => `<div class="item">${escapeHtml(item)}</div>`).join("")}</div>` : "";
  const concepts = items.filter((item) => !isPractice(item));
  const practice = items.filter(isPractice);
  previewPage.innerHTML = `<h1>${escapeHtml(title)}</h1>` + group("Topics to learn", concepts) + group("Practice questions", practice);

  const leave = () => {
    previewPage.innerHTML = "";
    location.hash = "topics";
  };
  makeButton("Add to my topics", previewPage, () => {
    onAdd();
    leave();
    toast("Added to your topics.");
  }).className = "";
  makeButton("Cancel", previewPage, leave);
  location.hash = "preview";
}

// Put a "Break down" button on every topic, again after each re-render
function addBreakdownButtons() {
  document.querySelectorAll("#topic-list [data-toggle]").forEach((box) => {
    const topic = findById("topics", box.dataset.toggle);
    const row = box.closest(".item");
    const button = makeButton("Break down", row, async () => {
      const goal = findById("goals", topic.goalId);
      const items = await askAI({ role: goal.title, level: goal.level, topic: topic.name }, button);
      // The goal may have been deleted while the AI was working
      if (!items || !findById("goals", topic.goalId)) return;
      const short = topic.name.split(": ").pop();
      const prefix = isPractice(topic.name) ? "Problem solving: " : "";
      const names = items.map((item) => `${prefix}${short} > ${item}`);
      showPreview(topic.name, names, () => addTopics(topic.goalId, names));
    });
  });
}
new MutationObserver(addBreakdownButtons).observe($("#topic-list"), { childList: true });
addBreakdownButtons();

/* ---------- Career roadmaps ---------- */
// Format: "Role": "Module: topic, topic | Module: topic, topic"
const careers = {
  "Software Development": {
    "Software Developer": "Basics: one language, Git, debugging|Core: OOP, DSA, SQL|Build: REST APIs, testing, a project",
    "Java Developer": "Basics: Data types, Variables, Operators, Code blocks and scope, If conditions, For loop, While loop, Methods|OOP: Classes and objects, Constructors, Encapsulation, Inheritance, Polymorphism, Abstraction, Interfaces|DSA Arrays: Two pointers, Sliding window, Prefix sum, Kadane's algorithm, Binary search|DSA Strings: Frequency counting, Palindromes with two pointers, Anagrams, Substring sliding window|Advanced: Exception handling, Collections, Generics, Streams and lambdas, Multithreading, JDBC|Problem solving: Solve 20 easy array problems, Solve 20 easy string problems, Solve 10 medium problems",
    "Python Developer": "Basics: syntax, loops, functions|Core: OOP, files, exceptions|Web: Flask or Django, SQL, APIs",
    "Full Stack Developer": "Frontend: HTML, CSS, JavaScript, React|Backend: Node.js, REST APIs, authentication|Data and deploy: SQL, Git, hosting",
    "Frontend Developer": "Basics: HTML, CSS, JavaScript|Core: responsive design, DOM, accessibility|Advanced: React, API calls, testing",
    "Backend Developer": "Basics: one language, HTTP, Git|Core: REST APIs, SQL, authentication|Advanced: caching, testing, deployment",
    "Mobile App Developer": "Basics: Kotlin or Swift or Dart, UI layouts|Core: navigation, APIs, local storage|Release: testing, app store publishing",
    "Software Engineer": "Foundations: DSA, OOP, operating systems|Design: system design, design patterns, databases|Quality: testing, code review, CI/CD",
  },
  "Data and AI": {
    "Data Analyst": "Tools: Excel, SQL, Python|Analysis: data cleaning, statistics|Reporting: Power BI or Tableau, portfolio project",
    "Data Scientist": "Math: statistics, probability, linear algebra|Tools: Python, Pandas, SQL|ML: regression, classification, model evaluation",
    "Data Engineer": "Basics: Python, SQL, Linux|Pipelines: ETL, Airflow, data modelling|Scale: Spark, Kafka, cloud warehouses",
    "Machine Learning Engineer": "Basics: Python, math, DSA|ML: scikit-learn, neural networks, PyTorch|Production: model APIs, Docker, MLOps",
    "AI Engineer": "Basics: Python, APIs, ML concepts|LLMs: prompting, embeddings, RAG|Production: evaluation, agents, deployment",
    "Business Intelligence Developer": "Data: SQL, data warehousing|Modelling: star schema, ETL|Dashboards: Power BI, DAX, reporting",
  },
  "Cybersecurity": {
    "Cybersecurity Analyst": "Basics: networking, Linux, security concepts|Defence: firewalls, SIEM, vulnerability scans|Response: incident handling, reporting",
    "Ethical Hacker": "Basics: networking, Linux, law and authorization|Web: OWASP Top 10, Burp Suite|Practice: legal labs, reporting findings",
    "Penetration Tester": "Basics: networking, scripting, scope and consent|Testing: web, network, Active Directory in labs|Delivery: methodology, risk reports",
    "Security Engineer": "Basics: networking, Linux, scripting|Design: encryption, identity and access|Operations: cloud security, threat modelling",
    "SOC Analyst": "Basics: networking, operating systems|Monitoring: SIEM, log analysis, alert triage|Response: MITRE ATT&CK, escalation",
  },
  "Cloud and DevOps": {
    "Cloud Engineer": "Basics: Linux, networking|Cloud: compute, storage, IAM|Automation: Terraform, monitoring",
    "AWS Engineer": "Basics: Linux, networking|Services: EC2, S3, IAM, VPC, RDS|Advanced: Lambda, CloudFormation, CloudWatch",
    "Azure Engineer": "Basics: Linux, networking|Services: VMs, Storage, Entra ID, VNet|Advanced: Functions, Bicep, Azure Monitor",
    "DevOps Engineer": "Basics: Linux, Git, scripting|Delivery: CI/CD, Docker, Kubernetes|Operations: Terraform, monitoring",
    "Site Reliability Engineer (SRE)": "Basics: Linux, coding, networking|Reliability: SLOs, monitoring, alerting|Operations: incidents, automation, capacity",
    "Kubernetes Engineer": "Basics: Linux, Docker|Core: pods, deployments, services|Advanced: Helm, security, troubleshooting",
  },
  "Testing and QA": {
    "Manual Tester": "Basics: SDLC, testing types|Practice: test cases, bug reports|Tools: Jira, basic SQL",
    "Automation Tester": "Basics: testing concepts, Java or Python|Tools: Selenium or Playwright, API testing|Delivery: frameworks, CI/CD",
    "QA Engineer": "Basics: SDLC, test planning|Testing: manual, API, automation|Quality: metrics, CI/CD",
    "Selenium Tester": "Basics: Java, HTML|Selenium: locators, waits, WebDriver|Framework: TestNG, Page Object Model, Maven",
    "Performance Tester": "Basics: HTTP, performance metrics|Tools: JMeter, load and stress tests|Analysis: bottlenecks, monitoring",
  },
  "Database and Networking": {
    "Database Administrator (DBA)": "Basics: SQL, database design|Admin: backup, recovery, security|Performance: indexing, query tuning",
    "SQL Developer": "Basics: SELECT, joins, grouping|Objects: views, procedures, triggers|Performance: indexes, execution plans",
    "MongoDB Developer": "Basics: documents, CRUD|Design: schema modelling, indexes|Advanced: aggregation, replication",
    "Network Engineer": "Basics: OSI model, IP addressing|Core: routing, switching, VLANs|Advanced: firewalls, VPN, troubleshooting",
    "System Administrator": "Basics: Linux, Windows Server|Services: users, DNS, DHCP|Operations: scripting, backups, monitoring",
  },
  "Other IT Careers": {
    "UI/UX Designer": "Research: user interviews, personas|Design: wireframes, Figma, prototypes|Validate: usability testing, portfolio",
    "Technical Support Engineer": "Basics: operating systems, networking|Support: troubleshooting, ticketing|Skills: communication, documentation",
    "IT Business Analyst": "Analysis: requirements, user stories|Tools: SQL, Excel, process diagrams|Delivery: Agile, stakeholder communication",
    "Product Manager": "Discovery: user research, market analysis|Planning: roadmaps, prioritization|Delivery: metrics, Agile",
    "Scrum Master": "Basics: Agile values, Scrum roles|Events: sprint planning, retrospectives|Coaching: facilitation, removing blockers",
    "Technical Consultant": "Foundations: one tech stack, cloud basics|Consulting: requirements, solution design|Skills: presentations, client communication",
    "ERP Developer": "Basics: SQL, business processes|Platform: SAP ABAP or Odoo|Build: customization, integration, reports",
    "Blockchain Developer": "Basics: cryptography, blockchain concepts|Contracts: Solidity, testing|Apps: Web3 libraries, security",
    "Game Developer": "Basics: C# or C++, game math|Engine: Unity or Unreal, physics|Release: optimization, a finished game",
    "Embedded Systems Engineer": "Basics: C, electronics|Hardware: microcontrollers, GPIO, protocols|Advanced: RTOS, debugging",
  },
};

const careerBox = document.createElement("div");
careerBox.className = "card";
careerBox.innerHTML = `<h2>Choose a career roadmap</h2><label>Job role<select id="career-select">${Object.entries(careers).map(([group, roles]) =>
  `<optgroup label="${group}">${Object.keys(roles).map((role) => `<option>${escapeHtml(role)}</option>`).join("")}</optgroup>`).join("")}</select></label><br>`;
goalForm.before(careerBox);

makeButton("Add this roadmap", careerBox, () => {
  const role = $("#career-select").value;
  if (data.goals.some((g) => g.title === role)) return toast("You already have this goal.");
  const plan = Object.values(careers).find((roles) => roles[role])[role];
  const names = plan.split("|").flatMap((part) => {
    const [module, topics] = part.split(": ");
    return topics.split(", ").map((topic) => `${module}: ${topic}`);
  });
  const target = new Date();
  target.setMonth(target.getMonth() + 3);
  const goalId = makeId();
  data.goals.push({ id: goalId, title: role, description: "Career roadmap", targetDate: target.toLocaleDateString("en-CA"), status: "Active" });
  addTopics(goalId, names);
  toast("Roadmap added. Open Topics to start.");
});

/* ---------- Card styles ---------- */
const cardStyle = document.createElement("style");
cardStyle.textContent = `.pick { display:block; text-align:left; padding:24px; background:var(--card) !important; border-radius:18px; }
.pick strong { display:block; font:600 1.25rem "Fraunces",Georgia,serif; }
.pick .bar { display:block; }
#topic-list > button { margin:0 8px 14px 0; }`;
document.head.append(cardStyle);

/* ---------- Spring Boot backend sync ---------- */
const API = "http://localhost:8080/api";
const collections = ["goals", "topics", "sessions"]; // parents first
let backendOnline = false;
let synced = null; // what the backend is known to hold
let syncQueue = Promise.resolve();

// Turns the data into { goals: { id: "json" }, ... } so changes are easy to compare
function snapshotOf(source) {
  const snapshot = { profile: JSON.stringify(source.profile) };
  collections.forEach((name) => {
    snapshot[name] = Object.fromEntries(source[name].map((r) => [r.id, JSON.stringify(r)]));
  });
  return snapshot;
}

async function callApi(method, path, body) {
  const response = await fetch(API + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!response.ok) throw new Error(`${method} ${path} failed (${response.status})`);
}

async function syncNow() {
  if (!backendOnline) return;
  const now = snapshotOf(data);
  for (const name of collections) { // create and update
    for (const [id, json] of Object.entries(now[name])) {
      if (synced[name][id] === json) continue;
      await callApi(id in synced[name] ? "PUT" : "POST", id in synced[name] ? `/${name}/${id}` : `/${name}`, JSON.parse(json));
    }
  }
  for (const name of [...collections].reverse()) { // delete
    for (const id of Object.keys(synced[name])) {
      if (!(id in now[name])) await callApi("DELETE", `/${name}/${id}`);
    }
  }
  if (synced.profile !== now.profile) await callApi("PUT", "/profile", data.profile);
  synced = now;
}

// Changes are sent one batch at a time, in order
function queueSync() {
  syncQueue = syncQueue.then(syncNow).catch((error) => {
    console.error("Backend sync failed:", error);
    toast("Could not save to the backend. Is Spring Boot running?");
  });
}

async function loadFromServer() {
  try {
    const response = await fetch(API + "/data");
    if (!response.ok) throw new Error("Backend returned " + response.status);
    const server = await response.json();
    const serverEmpty = !server.goals.length && !server.topics.length && !server.sessions.length;
    backendOnline = true;
    if (serverEmpty) {
      // First run: send what this browser already has to the backend
      synced = snapshotOf(emptyData());
      queueSync();
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(server)); // storage.load() cleans it
      data = storage.load();
      synced = snapshotOf(data);
    }
    renderAll();
    fillSettings();
  } catch (error) {
    console.error("Backend not available:", error);
    toast("Backend is offline. Showing data saved in this browser.");
  }
}
loadFromServer();