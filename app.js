/* White Habit Dashboard (SPA)
   Pages:
   - #/home
   - #/tasks
   - #/task/<id>
   - #/settings

   Storage:
   - state saved in localStorage by date keys (never resets next day)
   - stopwatch time tracked per day per task
*/

const STORAGE_KEY = "white_habit_dashboard_v1";

const DEFAULT_TASKS = [
  { id: "projects", name: "Projects (client/personal)", color: "#16a34a", icon: "briefcase" },
  { id: "youtube", name: "YouTube video", color: "#2563eb", icon: "video" },
  { id: "instagram", name: "Instagram video", color: "#f97316", icon: "camera" },
  { id: "medium", name: "Medium blog", color: "#7c3aed", icon: "file-text" },
  { id: "learn", name: "Learn something new", color: "#0891b2", icon: "graduation-cap" },
  { id: "try", name: "Try new stuff", color: "#dc2626", icon: "flask-conical" },
];

let state = null;

// Stopwatch runtime (not saved directly as "running", only elapsed is saved)
let activeTimer = null; // { taskId, startedAtMs }
let charts = {}; // task charts

function nowDate(){
  return new Date();
}
function todayISO(){
  return new Date().toISOString().slice(0,10);
}
function weekdayLine(d = new Date()){
  const wd = d.toLocaleDateString(undefined, { weekday: "long" });
  const pretty = d.toLocaleDateString(undefined, { year:"numeric", month:"long", day:"numeric" });
  return `${wd}, ${pretty}`;
}
function daysInMonth(year, monthIndex){
  return new Date(year, monthIndex+1, 0).getDate();
}
function isoDate(year, monthIndex, day){
  const m = String(monthIndex+1).padStart(2,"0");
  const dd = String(day).padStart(2,"0");
  return `${year}-${m}-${dd}`;
}
function clamp(n, a, b){ return Math.max(a, Math.min(b, n)); }

function loadState(){
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw){
    return {
      year: new Date().getFullYear(),
      tasks: DEFAULT_TASKS,
      // ticks: { "YYYY-MM-DD": { taskId: true } }
      ticks: {},
      // time: { "YYYY-MM-DD": { taskId: secondsNumber } }
      time: {},
    };
  }
  try{
    const s = JSON.parse(raw);
    if (!s.tasks || !Array.isArray(s.tasks)) s.tasks = DEFAULT_TASKS;
    if (!s.ticks || typeof s.ticks !== "object") s.ticks = {};
    if (!s.time || typeof s.time !== "object") s.time = {};
    if (!s.year) s.year = new Date().getFullYear();
    // normalize missing fields
    s.tasks = s.tasks.map(t => ({
      color: "#2563eb",
      icon: "check-circle",
      ...t
    }));
    return s;
  }catch{
    localStorage.removeItem(STORAGE_KEY);
    return loadState();
  }
}
function saveState(){
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getTick(dateISO, taskId){
  return Boolean(state.ticks?.[dateISO]?.[taskId]);
}
function setTick(dateISO, taskId, val){
  if (!state.ticks[dateISO]) state.ticks[dateISO] = {};
  state.ticks[dateISO][taskId] = Boolean(val);
  saveState();
}
function getTimeSeconds(dateISO, taskId){
  return Number(state.time?.[dateISO]?.[taskId] || 0);
}
function addTimeSeconds(dateISO, taskId, secondsToAdd){
  if (!state.time[dateISO]) state.time[dateISO] = {};
  const prev = Number(state.time[dateISO][taskId] || 0);
  state.time[dateISO][taskId] = Math.max(0, prev + secondsToAdd);
  saveState();
}

function getAppEl(){
  return document.getElementById("app");
}

function setActiveNav(){
  const hash = location.hash || "#/home";
  const map = [
    ["navHome", hash.startsWith("#/home")],
    ["navTasks", hash.startsWith("#/tasks") || hash.startsWith("#/task/")],
    ["navSettings", hash.startsWith("#/settings")]
  ];
  for (const [id, on] of map){
    const el = document.getElementById(id);
    if (!el) continue;
    el.classList.toggle("active", Boolean(on));
  }
}

function route(){
  setActiveNav();
  const h = location.hash || "#/home";
  const parts = h.replace(/^#\//, "").split("/");

  if (parts[0] === "home") return renderHome();
  if (parts[0] === "tasks") return renderTasks();
  if (parts[0] === "task" && parts[1]) return renderTask(parts[1]);
  if (parts[0] === "settings") return renderSettings();

  location.hash = "#/home";
}

function repaintIcons(){
  if (window.lucide) window.lucide.createIcons();
}

/* ---------- Stats helpers ---------- */

function yearDates(year){
  const dates = [];
  for (let m=0; m<12; m++){
    const dim = daysInMonth(year, m);
    for (let d=1; d<=dim; d++){
      dates.push(isoDate(year, m, d));
    }
  }
  return dates;
}

function dayDoneCount(dateISO){
  let c = 0;
  for (const t of state.tasks){
    if (getTick(dateISO, t.id)) c++;
  }
  return c;
}

function totalDoneForTask(taskId){
  const dates = yearDates(state.year);
  let c = 0;
  for (const d of dates){
    if (getTick(d, taskId)) c++;
  }
  return c;
}

function totalSecondsForTask(taskId){
  const dates = yearDates(state.year);
  let s = 0;
  for (const d of dates) s += getTimeSeconds(d, taskId);
  return s;
}

function totalDoneOverall(){
  const dates = yearDates(state.year);
  let sum = 0;
  for (const d of dates){
    sum += dayDoneCount(d);
  }
  return sum;
}

function activeDaysOverall(){
  const dates = yearDates(state.year);
  let days = 0;
  for (const d of dates){
    if (dayDoneCount(d) > 0) days++;
  }
  return days;
}

function formatHMS(seconds){
  const s = Math.max(0, Math.floor(seconds));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(hh).padStart(2,"0")}:${String(mm).padStart(2,"0")}:${String(ss).padStart(2,"0")}`;
}

function weeklySeriesForTask(taskId){
  // last 7 days including today (based on real calendar, not only year)
  const out = [];
  const labels = [];
  const base = new Date();
  base.setHours(0,0,0,0);
  for (let i=6; i>=0; i--){
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const iso = d.toISOString().slice(0,10);
    labels.push(d.toLocaleDateString(undefined, { month:"short", day:"numeric" }));
    out.push({
      dateISO: iso,
      tick: getTick(iso, taskId) ? 1 : 0,
      minutes: Math.round(getTimeSeconds(iso, taskId) / 60)
    });
  }
  return { labels, out };
}

function monthlyDoneForTask(taskId){
  const y = state.year;
  const months = [];
  for (let m=0; m<12; m++){
    const dim = daysInMonth(y, m);
    let c = 0;
    for (let d=1; d<=dim; d++){
      if (getTick(isoDate(y, m, d), taskId)) c++;
    }
    months.push({ month: m, done: c, total: dim });
  }
  return months;
}

/* ---------- UI builders ---------- */

function el(tag, attrs={}, children=[]){
  const node = document.createElement(tag);
  for (const [k,v] of Object.entries(attrs)){
    if (k === "class") node.className = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, String(v));
  }
  for (const c of children){
    if (c === null || c === undefined) continue;
    node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function progressBar(pct, color){
  const p = clamp(pct, 0, 100);
  const outer = el("div", { class:"bar" });
  const inner = el("div");
  inner.style.width = `${p}%`;
  inner.style.background = color || "var(--blue)";
  outer.appendChild(inner);
  return outer;
}

/* ---------- Pages ---------- */

function renderHome(){
  const app = getAppEl();
  app.innerHTML = "";

  const today = todayISO();
  const todayDone = dayDoneCount(today);
  const totalTasks = state.tasks.length;
  const todayPct = totalTasks ? Math.round((todayDone / totalTasks) * 100) : 0;

  // identify done tasks today
  const doneList = state.tasks.filter(t => getTick(today, t.id));
  const doneNames = doneList.map(t => t.name).join(", ");

  const totalOverall = totalDoneOverall();
  const activeDays = activeDaysOverall();

  const totalTimeToday = state.tasks.reduce((acc, t) => acc + getTimeSeconds(today, t.id), 0);
  const totalTimeYear = state.tasks.reduce((acc, t) => acc + totalSecondsForTask(t.id), 0);

  const header = el("div", { class:"card" }, [
    el("div", { class:"row" }, [
      el("div", {}, [
        el("div", { class:"card-title", html:`<span data-lucide="sparkles"></span> Home` }),
        el("div", { class:"muted" }, [
          `Today overview + overall progress for ${state.year}.`
        ])
      ]),
      el("div", { class:"badges" }, [
        el("div", { class:"badge", html:`<span data-lucide="calendar-days"></span> ${today}` }),
        el("div", { class:"badge", html:`<span data-lucide="check-circle-2"></span> ${todayDone}/${totalTasks} today` }),
        el("div", { class:"badge", html:`<span data-lucide="timer"></span> ${formatHMS(totalTimeToday)} today` }),
      ])
    ]),
    el("div", { style:"margin-top:12px;" }, [
      el("div", { class:"progress" }, [
        el("div", { class:"progress-top" }, [
          el("div", { class:"label" }, ["Today completion"]),
          el("div", { class:"val" }, [`${todayPct}%`]),
        ]),
        progressBar(todayPct, "var(--blue)")
      ]),
      el("div", { class:"muted", style:"margin-top:10px;" }, [
        doneList.length ? `Done today: ${doneNames}` : "Done today: none yet"
      ])
    ])
  ]);

  const cards = el("div", { class:"grid cols-3" }, [
    el("div", { class:"card" }, [
      el("div", { class:"card-title", html:`<span data-lucide="bar-chart-3"></span> Overall stats` }),
      el("div", { class:"badges" }, [
        el("div", { class:"badge", html:`<span data-lucide="check-check"></span> Total ticks: ${totalOverall}` }),
        el("div", { class:"badge", html:`<span data-lucide="calendar-check"></span> Active days: ${activeDays}` }),
        el("div", { class:"badge", html:`<span data-lucide="clock-3"></span> Total time: ${formatHMS(totalTimeYear)}` }),
      ]),
      el("div", { class:"muted", style:"margin-top:10px;" }, [
        "Tip: Use each task page to run the stopwatch and tick today."
      ])
    ]),
    el("div", { class:"card" }, [
      el("div", { class:"card-title", html:`<span data-lucide="list-checks"></span> Quick tasks` }),
      el("div", { class:"list" }, state.tasks.map(t => homeTaskRow(t, today))),
      el("div", { class:"muted", style:"margin-top:10px;" }, [
        el("a", { class:"smalllink", href:"#/tasks" }, ["Open full task list →"])
      ])
    ]),
    el("div", { class:"card" }, [
      el("div", { class:"card-title", html:`<span data-lucide="target"></span> Today focus` }),
      el("div", { class:"muted" }, ["Pick a task → open its page → start stopwatch."]),
      el("div", { class:"list", style:"margin-top:10px;" }, [
        ...state.tasks.slice(0, 4).map(t => el("div", { class:"task" }, [
          el("div", { class:"task-left" }, [
            el("div", { class:"dot", style:`background:${t.color}` }),
            el("div", {}, [
              el("div", { class:"task-name" }, [t.name]),
              el("div", { class:"task-sub" }, [`Today time: ${formatHMS(getTimeSeconds(today, t.id))}`]),
            ])
          ]),
          el("div", { class:"task-actions" }, [
            el("a", { class:"btn primary", href:`#/task/${encodeURIComponent(t.id)}` , role:"button" }, [
              iconSpan("play"), document.createTextNode("Open")
            ])
          ])
        ]))
      ])
    ])
  ]);

  app.appendChild(header);
  app.appendChild(cards);
  repaintIcons();
}

function homeTaskRow(task, todayISODate){
  const done = getTick(todayISODate, task.id);
  const sec = getTimeSeconds(todayISODate, task.id);

  const pct = Math.round((totalDoneForTask(task.id) / daysInMonth(state.year, new Date().getMonth())) * 100);
  // pct above is just "current month pacing" (light info). Clamp safely:
  const pctClamped = clamp(pct, 0, 100);

  return el("div", { class:"task" }, [
    el("div", { class:"task-left" }, [
      el("div", { class:"dot", style:`background:${task.color}` }),
      el("div", {}, [
        el("div", { class:"task-name" }, [task.name]),
        el("div", { class:"task-sub" }, [
          `${done ? "Done today" : "Not done today"} • Time: ${formatHMS(sec)}`
        ])
      ])
    ]),
    el("div", { class:"task-actions" }, [
      el("input", {
        class:"toggle",
        type:"checkbox",
        checked: done ? "checked" : null,
        onchange: () => {
          setTick(todayISODate, task.id, !done);
          route();
        }
      }),
      el("a", { class:"btn", href:`#/task/${encodeURIComponent(task.id)}` }, [
        iconSpan("arrow-right"), document.createTextNode("Stats")
      ])
    ])
  ]);
}

function renderTasks(){
  const app = getAppEl();
  app.innerHTML = "";

  const today = todayISO();

  const header = el("div", { class:"card" }, [
    el("div", { class:"row" }, [
      el("div", {}, [
        el("div", { class:"card-title", html:`<span data-lucide="list-checks"></span> Tasks` }),
        el("div", { class:"muted" }, ["All tasks with progress bars. Click a task to open its stopwatch + stats page."])
      ]),
      el("div", { class:"badges" }, [
        el("div", { class:"badge", html:`<span data-lucide="calendar-days"></span> ${today}` }),
        el("div", { class:"badge", html:`<span data-lucide="check-circle-2"></span> ${dayDoneCount(today)}/${state.tasks.length} done` }),
      ])
    ])
  ]);

  const listCard = el("div", { class:"card" }, [
    el("div", { class:"row" }, [
      el("div", { class:"muted" }, ["Tip: Keep Home for overview; use per-task pages for focused stats."]),
      el("a", { class:"btn primary", href:"#/home" }, [iconSpan("home"), document.createTextNode("Home")])
    ]),
    el("div", { class:"list", style:"margin-top:12px;" }, state.tasks.map(t => taskListRow(t)))
  ]);

  app.appendChild(header);
  app.appendChild(listCard);
  repaintIcons();
}

function taskListRow(task){
  const total = totalDoneForTask(task.id);
  const yearDays = yearDates(state.year).length;
  const pct = yearDays ? Math.round((total / yearDays) * 100) : 0;

  return el("div", { class:"task" }, [
    el("div", { class:"task-left" }, [
      el("div", { class:"dot", style:`background:${task.color}` }),
      el("div", {}, [
        el("div", { class:"task-name" }, [task.name]),
        el("div", { class:"task-sub" }, [
          `Year: ${total}/${yearDays} days • Time: ${formatHMS(totalSecondsForTask(task.id))}`
        ])
      ])
    ]),
    el("div", { class:"task-actions" }, [
      el("div", { class:"progress" }, [
        el("div", { class:"progress-top" }, [
          el("div", { class:"label" }, ["Year progress"]),
          el("div", { class:"val" }, [`${pct}%`]),
        ]),
        progressBar(pct, task.color)
      ]),
      el("a", { class:"btn primary", href:`#/task/${encodeURIComponent(task.id)}` }, [
        iconSpan("arrow-right"), document.createTextNode("Open")
      ])
    ])
  ]);
}

function renderTask(taskId){
  const app = getAppEl();
  app.innerHTML = "";

  const task = state.tasks.find(t => t.id === taskId);
  if (!task){
    app.appendChild(el("div", { class:"card" }, [
      el("div", { class:"card-title", html:`<span data-lucide="alert-triangle"></span> Task not found` }),
      el("a", { class:"smalllink", href:"#/tasks" }, ["Back to tasks"])
    ]));
    repaintIcons();
    return;
  }

  const today = todayISO();
  const doneToday = getTick(today, task.id);
  const todaySeconds = getTimeSeconds(today, task.id);
  const totalSeconds = totalSecondsForTask(task.id);
  const totalTicks = totalDoneForTask(task.id);

  const header = el("div", { class:"card" }, [
    el("div", { class:"row" }, [
      el("div", {}, [
        el("div", { class:"card-title" }, [
          iconSpan(task.icon || "activity"),
          el("span", {}, [task.name])
        ]),
        el("div", { class:"muted" }, ["This page shows stats only for this task + a stopwatch."])
      ]),
      el("div", { class:"badges" }, [
        el("div", { class:"badge", html:`<span data-lucide="calendar-days"></span> ${today}` }),
        el("div", { class:"badge", html:`<span data-lucide="check-circle-2"></span> ${doneToday ? "Done today" : "Not done today"}` }),
        el("div", { class:"badge", html:`<span data-lucide="timer"></span> ${formatHMS(todaySeconds)} today` }),
      ])
    ])
  ]);

  const main = el("div", { class:"split" }, [
    // LEFT: stats + charts
    el("div", { class:"grid" }, [
      el("div", { class:"card" }, [
        el("div", { class:"card-title", html:`<span data-lucide="bar-chart-3"></span> Task stats` }),
        el("div", { class:"badges" }, [
          el("div", { class:"badge", html:`<span data-lucide="check-check"></span> Total ticks: ${totalTicks}` }),
          el("div", { class:"badge", html:`<span data-lucide="clock-3"></span> Total time: ${formatHMS(totalSeconds)}` }),
        ]),
        el("div", { style:"margin-top:12px;" }, [
          el("div", { class:"progress" }, [
            el("div", { class:"progress-top" }, [
              el("div", { class:"label" }, ["Year consistency"]),
              el("div", { class:"val" }, [
                `${Math.round((totalTicks / yearDates(state.year).length) * 100)}%`
              ]),
            ]),
            progressBar((totalTicks / yearDates(state.year).length) * 100, task.color)
          ])
        ]),
      ]),

      el("div", { class:"card" }, [
        el("div", { class:"card-title", html:`<span data-lucide="calendar"></span> Monthly progress` }),
        el("div", { class:"muted" }, ["Bars show days done / days in month for this task."]),
        el("div", { class:"list", style:"margin-top:12px;" }, monthlyDoneForTask(task.id).map(m => {
          const pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
          return el("div", { class:"task" }, [
            el("div", { class:"task-left" }, [
              el("div", { class:"dot", style:`background:${task.color}` }),
              el("div", {}, [
                el("div", { class:"task-name" }, [`${new Date(state.year, m.month, 1).toLocaleDateString(undefined,{ month:"long" })}`]),
                el("div", { class:"task-sub" }, [`${m.done}/${m.total} days`])
              ])
            ]),
            el("div", { class:"progress" }, [
              el("div", { class:"progress-top" }, [
                el("div", { class:"label" }, ["Done"]),
                el("div", { class:"val" }, [`${pct}%`]),
              ]),
              progressBar(pct, task.color)
            ])
          ]);
        }))
      ]),

      el("div", { class:"card" }, [
        el("div", { class:"card-title", html:`<span data-lucide="activity"></span> Last 7 days` }),
        el("div", { class:"muted" }, ["Minutes tracked + tick (0/1) for this task."]),
        el("canvas", { id:`chart_${task.id}`, height:"120" })
      ])
    ]),

    // RIGHT: actions + stopwatch
    el("div", { class:"grid" }, [
      el("div", { class:"card" }, [
        el("div", { class:"card-title", html:`<span data-lucide="check-circle"></span> Today controls` }),
        el("div", { class:"row" }, [
          el("div", { class:"muted" }, ["Mark done for today."]),
          el("input", {
            class:"toggle",
            type:"checkbox",
            checked: doneToday ? "checked" : null,
            onchange: () => {
              setTick(today, task.id, !doneToday);
              route();
            }
          })
        ]),
        el("div", { class:"muted", style:"margin-top:10px;" }, [
          el("a", { class:"smalllink", href:"#/home" }, ["Back to Home"])
        ])
      ]),

      el("div", { class:"card" }, [
        el("div", { class:"card-title", html:`<span data-lucide="timer"></span> Stopwatch` }),
        stopwatchUI(task.id)
      ]),

      el("div", { class:"card" }, [
        el("div", { class:"card-title", html:`<span data-lucide="list-checks"></span> Quick links` }),
        el("div", { class:"btnbar" }, [
          el("a", { class:"btn", href:"#/tasks" }, [iconSpan("list-checks"), document.createTextNode("All tasks")]),
          el("a", { class:"btn", href:"#/home" }, [iconSpan("home"), document.createTextNode("Home")]),
        ])
      ])
    ])
  ]);

  app.appendChild(header);
  app.appendChild(main);
  repaintIcons();

  renderTaskChart(task.id, task.color);
}

function stopwatchUI(taskId){
  const wrap = el("div", { class:"stopwatch" });

  const timeEl = el("div", { class:"time", id:`sw_time_${taskId}` }, ["00:00:00"]);
  const sub = el("div", { class:"muted", id:`sw_sub_${taskId}`, style:"margin-top:6px;" }, ["Today time saved automatically."]);

  const startBtn = el("button", { class:"btn primary", type:"button" }, [iconSpan("play"), "Start"]);
  const pauseBtn = el("button", { class:"btn", type:"button" }, [iconSpan("pause"), "Pause"]);
  const resetBtn = el("button", { class:"btn danger", type:"button" }, [iconSpan("rotate-ccw"), "Reset today"]);

  const btns = el("div", { class:"btnbar", style:"margin-top:12px;" }, [startBtn, pauseBtn, resetBtn]);

  function refresh(){
    // If running, include unsaved live time too
    const base = getTimeSeconds(todayISO(), taskId);
    let live = 0;
    if (activeTimer && activeTimer.taskId === taskId){
      live = Math.floor((Date.now() - activeTimer.startedAtMs) / 1000);
    }
    timeEl.textContent = formatHMS(base + live);
  }

  function start(){
    if (activeTimer && activeTimer.taskId === taskId) return; // already running
    // if another task timer running, pause it
    if (activeTimer) pauseActiveTimer();
    activeTimer = { taskId, startedAtMs: Date.now() };
    tickTimerLoop();
    refresh();
  }

  function pause(){
    if (!activeTimer || activeTimer.taskId !== taskId) return;
    pauseActiveTimer();
    refresh();
  }

  function resetToday(){
    // pause first
    if (activeTimer && activeTimer.taskId === taskId) pauseActiveTimer();
    // set today time to 0
    const d = todayISO();
    if (!state.time[d]) state.time[d] = {};
    state.time[d][taskId] = 0;
    saveState();
    refresh();
    route(); // update badges on page
  }

  startBtn.addEventListener("click", start);
  pauseBtn.addEventListener("click", pause);
  resetBtn.addEventListener("click", resetToday);

  // initial
  refresh();

  wrap.appendChild(timeEl);
  wrap.appendChild(sub);
  wrap.appendChild(btns);

  return wrap;
}

function pauseActiveTimer(){
  if (!activeTimer) return;
  const { taskId, startedAtMs } = activeTimer;
  const elapsed = Math.floor((Date.now() - startedAtMs) / 1000);
  if (elapsed > 0) addTimeSeconds(todayISO(), taskId, elapsed);
  activeTimer = null;
  // update UI
  route();
}

function tickTimerLoop(){
  // light loop to update display while running
  const loop = () => {
    if (!activeTimer) return;
    // Update current task stopwatch display if present
    const elTime = document.getElementById(`sw_time_${activeTimer.taskId}`);
    if (elTime){
      const base = getTimeSeconds(todayISO(), activeTimer.taskId);
      const live = Math.floor((Date.now() - activeTimer.startedAtMs) / 1000);
      elTime.textContent = formatHMS(base + live);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function renderTaskChart(taskId, color){
  const canvas = document.getElementById(`chart_${taskId}`);
  if (!canvas) return;

  const { labels, out } = weeklySeriesForTask(taskId);
  const minutes = out.map(x => x.minutes);
  const ticks = out.map(x => x.tick);

  // destroy old chart if exists
  if (charts[taskId]) {
    charts[taskId].destroy();
    charts[taskId] = null;
  }

  charts[taskId] = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Minutes",
          data: minutes,
          borderWidth: 1,
          backgroundColor: color
        },
        {
          label: "Tick (0/1)",
          data: ticks,
          borderWidth: 1,
          backgroundColor: "#94a3b8"
        }
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: "bottom" }
      },
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0 } }
      }
    }
  });
}

function renderSettings(){
  const app = getAppEl();
  app.innerHTML = "";

  const exportBtn = el("button", { class:"btn primary", type:"button" }, [iconSpan("download"), "Export JSON"]);
  const importInput = el("input", { type:"file", accept:"application/json" });
  const importBtn = el("label", { class:"btn", style:"cursor:pointer;" }, [iconSpan("upload"), "Import JSON", importInput]);
  const resetBtn = el("button", { class:"btn danger", type:"button" }, [iconSpan("trash-2"), "Reset all data"]);

  exportBtn.addEventListener("click", () => {
    // ensure running timer is saved first
    if (activeTimer) pauseActiveTimer();
    const blob = new Blob([JSON.stringify(state, null, 2)], { type:"application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `habit-dashboard-${state.year}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  importInput.addEventListener("change", async () => {
    const f = importInput.files?.[0];
    if (!f) return;
    const txt = await f.text();
    try{
      const parsed = JSON.parse(txt);
      if (!parsed || typeof parsed !== "object") throw new Error("Invalid JSON");
      // stop timer
      if (activeTimer) pauseActiveTimer();
      state = parsed;
      if (!state.tasks || !Array.isArray(state.tasks)) state.tasks = DEFAULT_TASKS;
      if (!state.ticks || typeof state.ticks !== "object") state.ticks = {};
      if (!state.time || typeof state.time !== "object") state.time = {};
      if (!state.year) state.year = new Date().getFullYear();
      state.tasks = state.tasks.map(t => ({ color:"#2563eb", icon:"check-circle", ...t }));
      saveState();
      location.hash = "#/home";
      route();
    }catch(err){
      alert("Import failed: " + err.message);
    }finally{
      importInput.value = "";
    }
  });

  resetBtn.addEventListener("click", () => {
    if (!confirm("Reset everything? This cannot be undone.")) return;
    if (activeTimer) pauseActiveTimer();
    localStorage.removeItem(STORAGE_KEY);
    state = loadState();
    saveState();
    location.hash = "#/home";
    route();
  });

  const card = el("div", { class:"card" }, [
    el("div", { class:"card-title", html:`<span data-lucide="settings"></span> Settings` }),
    el("div", { class:"muted" }, [
      "Export for backup. Import to restore across browsers/devices."
    ]),
    el("div", { class:"btnbar", style:"margin-top:12px;" }, [exportBtn, importBtn, resetBtn]),
    el("div", { class:"muted", style:"margin-top:12px;" }, [
      "Note: This app stores data locally. If you want true cross-browser sync (Firefox + mobile + Chrome) without manual import/export, you need a cloud store."
    ])
  ]);

  // simple "Add task" section
  const addCard = el("div", { class:"card" }, [
    el("div", { class:"card-title", html:`<span data-lucide="plus"></span> Add task` }),
    el("div", { class:"muted" }, ["Creates a new task with its own page and stopwatch."]),
    el("div", { class:"row", style:"margin-top:10px;" }, [
      el("div", { class:"field" }, [
        el("span", {}, ["Task name"]),
        el("input", { id:"newTaskName", type:"text", placeholder:"e.g., Client outreach" })
      ]),
      el("div", { class:"field" }, [
        el("span", {}, ["Color"]),
        el("select", { id:"newTaskColor" }, [
          opt("var(--blue)", "Blue"),
          opt("var(--green)", "Green"),
          opt("var(--orange)", "Orange"),
          opt("var(--purple)", "Purple"),
          opt("var(--cyan)", "Cyan"),
          opt("var(--red)", "Red"),
        ])
      ]),
      el("button", { class:"btn primary", type:"button", onclick: addTaskFromSettings }, [
        iconSpan("plus"), "Add"
      ])
    ])
  ]);

  const manageCard = el("div", { class:"card" }, [
    el("div", { class:"card-title", html:`<span data-lucide="wrench"></span> Manage tasks` }),
    el("div", { class:"muted" }, ["Delete carefully: it removes saved ticks/time for that task."]),
    el("div", { class:"list", style:"margin-top:12px;" }, state.tasks.map(t => {
      return el("div", { class:"task" }, [
        el("div", { class:"task-left" }, [
          el("div", { class:"dot", style:`background:${t.color}` }),
          el("div", {}, [
            el("div", { class:"task-name" }, [t.name]),
            el("div", { class:"task-sub" }, [`ID: ${t.id}`])
          ])
        ]),
        el("div", { class:"task-actions" }, [
          el("a", { class:"btn", href:`#/task/${encodeURIComponent(t.id)}` }, [iconSpan("arrow-right"), "Open"]),
          el("button", { class:"btn danger", type:"button", onclick: () => deleteTask(t.id) }, [
            iconSpan("trash-2"), "Delete"
          ])
        ])
      ]);
    }))
  ]);

  app.appendChild(card);
  app.appendChild(addCard);
  app.appendChild(manageCard);
  repaintIcons();
}

function opt(value, label){
  const o = document.createElement("option");
  o.value = value;
  o.textContent = label;
  return o;
}

function addTaskFromSettings(){
  const nameEl = document.getElementById("newTaskName");
  const colorEl = document.getElementById("newTaskColor");
  const name = (nameEl?.value || "").trim();
  if (!name) return alert("Enter a task name.");
  const color = colorEl?.value || "var(--blue)";

  const baseId = name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,24) || "task";
  let id = baseId;
  let i = 2;
  while (state.tasks.some(t => t.id === id)) id = `${baseId}-${i++}`;

  const paletteMap = {
    "var(--blue)":"#2563eb",
    "var(--green)":"#16a34a",
    "var(--orange)":"#f97316",
    "var(--purple)":"#7c3aed",
    "var(--cyan)":"#0891b2",
    "var(--red)":"#dc2626",
  };

  state.tasks.push({
    id,
    name,
    color: paletteMap[color] || "#2563eb",
    icon: "check-circle"
  });
  saveState();
  nameEl.value = "";
  location.hash = `#/task/${encodeURIComponent(id)}`;
  route();
}

function deleteTask(taskId){
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  if (!confirm(`Delete "${task.name}"? This removes its ticks and time history too.`)) return;

  // pause timer if this task is running
  if (activeTimer && activeTimer.taskId === taskId) pauseActiveTimer();

  state.tasks = state.tasks.filter(t => t.id !== taskId);

  // remove from ticks/time objects
  for (const d of Object.keys(state.ticks)){
    if (state.ticks[d] && taskId in state.ticks[d]) delete state.ticks[d][taskId];
  }
  for (const d of Object.keys(state.time)){
    if (state.time[d] && taskId in state.time[d]) delete state.time[d][taskId];
  }

  saveState();
  location.hash = "#/tasks";
  route();
}

/* ---------- small helpers ---------- */

function iconSpan(name){
  const s = document.createElement("span");
  s.setAttribute("data-lucide", name);
  return s;
}

/* ---------- init ---------- */

function initHeader(){
  const dateLine = document.getElementById("dateLine");
  if (dateLine) dateLine.textContent = weekdayLine(new Date());

  const brand = document.getElementById("brandHome");
  if (brand){
    brand.addEventListener("click", () => location.hash = "#/home");
    brand.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") location.hash = "#/home";
    });
  }
}

window.addEventListener("hashchange", () => route());

// Save running timer on tab close
window.addEventListener("beforeunload", () => {
  if (activeTimer) pauseActiveTimer();
});

function main(){
  state = loadState();
  saveState();

  initHeader();

  // default route
  if (!location.hash) location.hash = "#/home";
  route();
  repaintIcons();
}

main();

