const PALETTE = [
  { border: "#2dd4bf", bg: "rgba(45, 212, 191, 0.16)" },
  { border: "#fb7185", bg: "rgba(251, 113, 133, 0.16)" },
  { border: "#facc15", bg: "rgba(250, 204, 21, 0.15)" },
  { border: "#a78bfa", bg: "rgba(167, 139, 250, 0.18)" },
  { border: "#38bdf8", bg: "rgba(56, 189, 248, 0.16)" },
  { border: "#fb923c", bg: "rgba(251, 146, 60, 0.16)" },
  { border: "#4ade80", bg: "rgba(74, 222, 128, 0.16)" }
];

const START_HOUR = 8;  // 08:00 AM
const END_HOUR = 18;   // 06:00 PM
const PX_PER_MIN = 1;  // 60px per hour -> 600px total

let ALL_SECTIONS = [];
let SELECTED_COURSES = []; // [{ code, title, colorIdx, fixed: bool, activeClassId }]
let GENERATED_COMBOS = [];
let CURRENT_COMBO_IDX = 0;

async function init() {
  buildTimeAxis();
  try {
    const res = await fetch("./courses.json");
    ALL_SECTIONS = await res.json();
    document.getElementById("routineSubtitle").textContent =
      `Loaded ${ALL_SECTIONS.length} sections. Search above to add courses.`;
  } catch (e) {
    document.getElementById("routineSubtitle").textContent =
      "Could not load courses.json (open via GitHub Pages or localhost).";
  }
}

function buildTimeAxis() {
  const axis = document.getElementById("timeAxis");
  axis.innerHTML = "";
  for (let h = START_HOUR; h <= END_HOUR; h++) {
    const top = (h - START_HOUR) * 60 * PX_PER_MIN;
    const ampm = h >= 12 ? "PM" : "AM";
    const hr12 = h % 12 === 0 ? 12 : h % 12;
    const label = `${String(hr12).padStart(2, "0")}:00 ${ampm}`;
    const div = document.createElement("div");
    div.className = "time-label";
    div.style.top = `${top}px`;
    div.textContent = label;
    axis.appendChild(div);
  }
}

function cleanTitle(rawTitle) {
  return rawTitle.replace(/\s*\[.*?\]\s*$/, "").trim();
}

function getCourseCatalog() {
  const map = new Map();
  for (const s of ALL_SECTIONS) {
    if (!map.has(s.code)) {
      map.set(s.code, cleanTitle(s.title));
    }
  }
  return [...map.entries()].map(([code, title]) => ({ code, title }));
}

function renderDropdown(query) {
  const dd = document.getElementById("searchDropdown");
  const q = query.trim().toLowerCase();
  if (!q) {
    dd.style.display = "none";
    return;
  }
  const matches = getCourseCatalog()
    .filter(c => c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q))
    .slice(0, 30);

  if (!matches.length) {
    dd.style.display = "none";
    return;
  }
  dd.innerHTML = matches.map(m => `
    <div class="dropdown-item" data-code="${m.code}">
      <strong>${m.code}</strong> — ${m.title}
    </div>
  `).join("");
  dd.style.display = "block";

  dd.querySelectorAll(".dropdown-item").forEach(el => {
    el.addEventListener("click", () => {
      addCourse(el.dataset.code);
      dd.style.display = "none";
      document.getElementById("courseSearch").value = "";
    });
  });
}

function getFilteredSections(code) {
  const mode = document.getElementById("modeSelect").value;
  return ALL_SECTIONS.filter(s => {
    if (s.code !== code) return false;
    if (mode === "final") {
      return s.status.toLowerCase() === "open" && s.count < s.capacity;
    }
    return s.status.toLowerCase() !== "closed";
  });
}

function addCourse(code) {
  if (SELECTED_COURSES.some(c => c.code === code)) return;
  const secs = getFilteredSections(code);
  const allForCode = ALL_SECTIONS.filter(s => s.code === code);
  if (!allForCode.length) return;

  const firstSec = secs[0] || allForCode[0];
  SELECTED_COURSES.push({
    code,
    title: cleanTitle(firstSec.title),
    colorIdx: SELECTED_COURSES.length % PALETTE.length,
    fixed: false,
    activeClassId: firstSec.classId
  });
  recomputeAndRender();
}

function removeCourse(code) {
  SELECTED_COURSES = SELECTED_COURSES.filter(c => c.code !== code);
  recomputeAndRender();
}

function toggleFix(code) {
  const item = SELECTED_COURSES.find(c => c.code === code);
  if (item) {
    item.fixed = !item.fixed;
    recomputeAndRender();
  }
}

function pickSection(code, classId) {
  const item = SELECTED_COURSES.find(c => c.code === code);
  if (item) {
    item.activeClassId = classId;
    GENERATED_COMBOS = [];
    renderAll();
  }
}

function slotsOverlap(combo) {
  const flat = [];
  for (const sec of combo) {
    for (const sl of sec.slots) flat.push({ code: sec.code, sec: sec.section, sl });
  }
  for (let i = 0; i < flat.length; i++) {
    for (let j = i + 1; j < flat.length; j++) {
      const a = flat[i], b = flat[j];
      if (a.code !== b.code && a.sl.day === b.sl.day) {
        if (a.sl.start < b.sl.end && b.sl.start < a.sl.end) return true;
      }
    }
  }
  return false;
}

function recomputeAndRender() {
  if (!SELECTED_COURSES.length) {
    GENERATED_COMBOS = [];
    renderAll();
    return;
  }

  const pools = SELECTED_COURSES.map(c => {
    const valid = getFilteredSections(c.code);
    if (c.fixed) {
      const locked = ALL_SECTIONS.find(s => s.classId === c.activeClassId);
      return locked ? [locked] : valid;
    }
    return valid;
  });

  if (pools.some(p => p.length === 0)) {
    GENERATED_COMBOS = [];
    renderAll();
    return;
  }

  const results = [];
  let checks = 0;
  function dfs(idx, cur) {
    if (checks > 45000 || results.length >= 30) return;
    if (idx === pools.length) {
      if (!slotsOverlap(cur)) results.push([...cur]);
      return;
    }
    for (const s of pools[idx]) {
      checks++;
      cur.push(s);
      if (!slotsOverlap(cur)) dfs(idx + 1, cur);
      cur.pop();
      if (checks > 45000 || results.length >= 30) return;
    }
  }
  dfs(0, []);
  GENERATED_COMBOS = results;
  CURRENT_COMBO_IDX = 0;

  if (results.length > 0) {
    results[0].forEach(sec => {
      const c = SELECTED_COURSES.find(x => x.code === sec.code);
      if (c && !c.fixed) c.activeClassId = sec.classId;
    });
  }
  renderAll();
}

function getActiveCombo() {
  if (GENERATED_COMBOS.length > 0) {
    return GENERATED_COMBOS[CURRENT_COMBO_IDX];
  }
  return SELECTED_COURSES
    .map(c => ALL_SECTIONS.find(s => s.classId === c.activeClassId))
    .filter(Boolean);
}

function formatTimingLine(sec) {
  return sec.slots.map(sl => `${sl.day}[${sl.time.replace(" - ", "-")}]`).join(" - ");
}

function findMatchingSections(sec) {
  const sig = sec.slots.map(sl => `${sl.day}|${sl.start}|${sl.end}`).sort().join(";");
  return getFilteredSections(sec.code)
    .filter(other => {
      const osig = other.slots.map(sl => `${sl.day}|${sl.start}|${sl.end}`).sort().join(";");
      return osig === sig;
    })
    .map(o => o.section);
}

function renderTimeline() {
  document.querySelectorAll(".day-col").forEach(col => (col.innerHTML = ""));
  const sub = document.getElementById("routineSubtitle");

  if (!SELECTED_COURSES.length) {
    sub.className = "sub-status";
    sub.textContent = "No generated routines to display.";
    return;
  }

  const combo = getActiveCombo();
  const clash = slotsOverlap(combo);

  if (GENERATED_COMBOS.length > 0) {
    sub.className = "sub-status";
    sub.textContent = `Showing Option ${CURRENT_COMBO_IDX + 1} of ${GENERATED_COMBOS.length} clash-free routines`;
  } else if (clash) {
    sub.className = "sub-status clash-warn";
    sub.textContent = "⚠ Schedule conflict detected! Change section or unlock 'Fix'.";
  } else {
    sub.className = "sub-status";
    sub.textContent = "Custom selection (Clash-free)";
  }

  for (const sec of combo) {
    const meta = SELECTED_COURSES.find(c => c.code === sec.code);
    const color = PALETTE[meta ? meta.colorIdx : 0];
    const sameSecs = findMatchingSections(sec);
    const secLabel = sameSecs.length > 1 ? sameSecs.join(", ") : sec.section;

    for (const sl of sec.slots) {
      const col = document.querySelector(`.day-col[data-day="${sl.day}"]`);
      if (!col) continue;

      const topPx = (sl.start - START_HOUR * 60) * PX_PER_MIN;
      const heightPx = Math.max(32, (sl.end - sl.start) * PX_PER_MIN);

      const block = document.createElement("div");
      block.className = "slot-block";
      block.style.top = `${topPx}px`;
      block.style.height = `${heightPx}px`;
      block.style.background = color.bg;
      block.style.borderLeftColor = color.border;

      block.innerHTML = `
        <strong>${cleanTitle(sec.title)}</strong>
        <span>(${sl.type || "Class"})</span>
        <span>${sl.time}</span>
        <span>Sec: ${secLabel}</span>
      `;
      col.appendChild(block);
    }
  }
}

function renderCards() {
  const grid = document.getElementById("cardsGrid");
  grid.innerHTML = "";

  SELECTED_COURSES.forEach((c, idx) => {
    const color = PALETTE[c.colorIdx];
    const secs = getFilteredSections(c.code);
    const activeSec = ALL_SECTIONS.find(s => s.classId === c.activeClassId) || secs[0];
    if (!activeSec) return;

    const card = document.createElement("div");
    const isWide = SELECTED_COURSES.length % 2 === 1 && idx === SELECTED_COURSES.length - 1;
    card.className = `course-card ${isWide ? "span-2" : ""}`;
    card.style.borderLeftColor = color.border;

    const rowsHtml = secs.map(s => {
      const stClass = s.status.toLowerCase() === "open"
        ? "status-open"
        : s.status.toLowerCase() === "reserved"
        ? "status-reserved"
        : "status-closed";
      const isSel = s.classId === c.activeClassId;
      return `
        <tr class="sec-row ${isSel ? "selected-sec" : ""}" data-code="${c.code}" data-cid="${s.classId}">
          <td>${s.section}</td>
          <td>${s.count}</td>
          <td>${s.capacity}</td>
          <td class="${stClass}">${s.status}</td>
        </tr>
      `;
    }).join("");

    card.innerHTML = `
      <div class="card-top">
        <div class="card-title">${c.title}</div>
        <div class="card-actions">
          <div class="fix-btn ${c.fixed ? "active" : ""}" data-fix="${c.code}">
            <div class="fix-circle"></div>
            <span>Fix</span>
          </div>
          <button class="remove-btn" data-rem="${c.code}" title="Remove">✕</button>
        </div>
      </div>
      <div class="timing-text">Timing: ${formatTimingLine(activeSec)}</div>
      <table class="sec-table">
        <thead>
          <tr><th>Sec</th><th>Count</th><th>Cap</th><th>Status</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
    grid.appendChild(card);
  });

  grid.querySelectorAll("[data-fix]").forEach(el =>
    el.addEventListener("click", () => toggleFix(el.dataset.fix))
  );
  grid.querySelectorAll("[data-rem]").forEach(el =>
    el.addEventListener("click", () => removeCourse(el.dataset.rem))
  );
  grid.querySelectorAll(".sec-row").forEach(el =>
    el.addEventListener("click", () => pickSection(el.dataset.code, Number(el.dataset.cid)))
  );
}

function renderAll() {
  renderTimeline();
  renderCards();
}

function downloadCSV() {
  const combo = getActiveCombo();
  if (!combo.length) return alert("Select courses first.");
  const lines = ["Day,Time,Course Code,Course Title,Section,Type,Room,Status"];
  for (const sec of combo) {
    for (const sl of sec.slots) {
      lines.push([sl.day, sl.time, sec.code, cleanTitle(sec.title), sec.section, sl.type, sl.room, sec.status]
        .map(v => `"${String(v || "").replace(/"/g, '""')}"`).join(","));
    }
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `AIUB_Class_Routine_${CURRENT_COMBO_IDX + 1}.csv`;
  a.click();
}

document.getElementById("courseSearch").addEventListener("input", e => renderDropdown(e.target.value));
document.getElementById("modeSelect").addEventListener("change", recomputeAndRender);
document.getElementById("autoGenBtn").addEventListener("click", recomputeAndRender);
document.getElementById("clearBtn").addEventListener("click", () => {
  SELECTED_COURSES = [];
  GENERATED_COMBOS = [];
  renderAll();
});
document.getElementById("prevOptBtn").addEventListener("click", () => {
  if (!GENERATED_COMBOS.length) return;
  CURRENT_COMBO_IDX = (CURRENT_COMBO_IDX - 1 + GENERATED_COMBOS.length) % GENERATED_COMBOS.length;
  GENERATED_COMBOS[CURRENT_COMBO_IDX].forEach(sec => {
    const c = SELECTED_COURSES.find(x => x.code === sec.code);
    if (c) c.activeClassId = sec.classId;
  });
  renderAll();
});
document.getElementById("nextOptBtn").addEventListener("click", () => {
  if (!GENERATED_COMBOS.length) return;
  CURRENT_COMBO_IDX = (CURRENT_COMBO_IDX + 1) % GENERATED_COMBOS.length;
  GENERATED_COMBOS[CURRENT_COMBO_IDX].forEach(sec => {
    const c = SELECTED_COURSES.find(x => x.code === sec.code);
    if (c) c.activeClassId = sec.classId;
  });
  renderAll();
});
document.getElementById("csvBtn").addEventListener("click", downloadCSV);
document.getElementById("printBtn").addEventListener("click", () => window.print());

init();