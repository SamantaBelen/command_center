"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { suggestPriority, buildETDateTime, weekBounds } from "@/lib/planning";
import ViajesView from "./viajes-view";

const NAME = "Samanta";

// The viewer's device timezone. Scheduled calendar events (absolute instants)
// are shown in this zone, so a 3pm-NY meeting reads as 12pm when you're in LA.
// Habits and tasks stay "floating" (their wall-clock number never changes).
const TZ =
  typeof Intl !== "undefined"
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : "America/New_York";

type Task = {
  id: string;
  title: string;
  status: string;
  priority: string | null;
  type: string | null;
  date: string | null;
  plan: string | null;
  estMin: number | null;
  realMin: number | null;
  importance: string | null;
  impact: number | null;
  effort: number | null;
};
type PlanData = {
  today: string;
  which: "this" | "next";
  bucket: string;
  weekStart: string;
  weekEnd: string;
  weekDays: string[];
  week: Task[];
  pool: Task[];
  weekHabits: Habit[];
  hoursHabits: HoursHabit[];
};
type Habit = {
  id: string;
  title: string;
  done: boolean;
  cadence: string | null;
  order: number | null;
  itemId: string | null;
  timeOfDay: string | null; // morning / afternoon / night
  estMin: number | null;
  realMin: number | null;
  planned: string | null; // "Fecha planeada": ISO date or datetime, or null
  weeklyHours: number | null; // the habit's weekly-hours goal, if any
};
type HoursHabit = {
  id: string;
  name: string;
  goalMin: number;
  loggedMin: number;
  timeOfDay: string | null;
  order: number | null;
};
type HabitDef = {
  id: string;
  name: string;
  active: boolean;
  cadence: string | null;
  target: number | null;
  order: number | null;
  timeOfDay: string | null;
  estMin: number | null;
  lastDone: string | null;
  timesDone: number | null;
  constancia: number | null;
};
type CalEvent = {
  id: string;
  title: string;
  start: string; // ISO datetime, or "YYYY-MM-DD" for all-day
  end: string;
  allDay: boolean;
  htmlLink?: string;
};
type Data = {
  today: string;
  date: string;
  tasks: Task[];
  habits: Habit[];
  hoursHabits: HoursHabit[];
};
type TaskDetailData = {
  id: string;
  url: string | null;
  title: string;
  lastEdited: string | null;
  fields: { label: string; value: string }[];
};

const LABEL_ES: Record<string, string> = {
  Status: "Estado",
  Priority: "Prioridad",
  Date: "Fecha",
  Importance: "Importancia",
  "Task Type": "Tipo",
  "Estimated Time (min)": "Tiempo estimado (min)",
  "Planeación": "Planeación",
};
const labelES = (l: string) => LABEL_ES[l] ?? l;

const BUCKETS = [
  { key: "Esta semana", label: "Esta semana" },
  { key: "Próxima semana", label: "La próxima semana" },
  { key: "Eventualmente", label: "Eventualmente" },
];

const STATUS_META: Record<string, { es: string; color: string }> = {
  "Not started": { es: "Sin empezar", color: "#9a8f84" },
  "In progress": { es: "En progreso", color: "#4a6d8c" },
  "Waiting": { es: "En espera", color: "#b98a3e" },
  "Done": { es: "Hecha", color: "#b4894e" },
  "Cancel": { es: "Cancelada", color: "#a1392c" },
};
// Options offered in the quick picker (in order).
const STATUS_OPTIONS = ["Not started", "In progress", "Waiting", "Done"];
const statusES = (s: string) => STATUS_META[s]?.es ?? s;
const statusColor = (s: string) => STATUS_META[s]?.color ?? "#9a8f84";
const prioES = (p: string) =>
  ({ High: "Alta", Medium: "Media", Low: "Baja" } as Record<string, string>)[p] ?? p;


const PRIORITY_OPTS = [
  { v: "High", l: "Alta" },
  { v: "Medium", l: "Media" },
  { v: "Low", l: "Baja" },
];
const IMPORTANCE_OPTS = [
  { v: "Urgent", l: "Urgente" },
  { v: "Need", l: "Necesaria" },
  { v: "Required", l: "Requerida" },
  { v: "Schedule", l: "Programar" },
  { v: "Want", l: "Quiero" },
];
const TIME_OPTS = [
  { v: 15, l: "15m" },
  { v: 30, l: "30m" },
  { v: 45, l: "45m" },
  { v: 60, l: "1h" },
  { v: 90, l: "1h30" },
  { v: 120, l: "2h" },
  { v: 180, l: "3h" },
  { v: 240, l: "4h" },
  { v: 300, l: "5h" },
];
const SCALE = [1, 2, 3, 4, 5];

const CADENCE_ES: Record<string, string> = {
  daily: "Diario",
  weekly: "Semanal",
  monthly: "Mensual",
  bimonthly: "Bimensual",
  yearly: "Anual",
};
const cadenceES = (c: string | null) =>
  c ? CADENCE_ES[c.toLowerCase()] ?? c : "";

// Order habits by cadence (Daily→Weekly→Monthly→Bimonthly→Yearly), then by
// their own Order, then title — used in the Día "Sin hora" and Semana pools.
const CAD_RANK: Record<string, number> = {
  daily: 0, weekly: 1, monthly: 2, bimonthly: 3, yearly: 4,
};
const byCadence = (a: Habit, b: Habit) =>
  (CAD_RANK[(a.cadence ?? "").toLowerCase()] ?? 9) -
    (CAD_RANK[(b.cadence ?? "").toLowerCase()] ?? 9) ||
  (a.order ?? 9999) - (b.order ?? 9999) ||
  a.title.localeCompare(b.title);

const TOD_ES: Record<string, { label: string; ico: string }> = {
  morning: { label: "Mañana", ico: "☀" },
  afternoon: { label: "Tarde", ico: "✦" },
  night: { label: "Noche", ico: "☾" },
};

/* ---------- small icons ---------- */
function CheckMark() {
  return (
    <span className="check" aria-hidden>
      <svg viewBox="0 0 16 16" fill="none">
        <path
          d="M3 8.5l3.2 3.2L13 5"
          stroke="#f6efe9"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
function Leaf({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M20 4C9 4 4 9.5 4 17c0 1 .2 2 .5 3M20 4c0 9-5.5 13-13 13.5M20 4c-2.3.3-7 1.5-10 5"
        stroke="#9aa48f"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Heart() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 20s-7-4.6-9.2-9C1.3 7.6 3 4.5 6.2 4.5c1.9 0 3.2 1.1 3.8 2.2.6-1.1 1.9-2.2 3.8-2.2 3.2 0 4.9 3.1 3.4 6.5C19 15.4 12 20 12 20z"
        stroke="#6e2b3a"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Chevron() {
  return (
    <span className="chev" aria-hidden>
      <svg viewBox="0 0 16 16" fill="none">
        <path
          d="M6 3l5 5-5 5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
function CalIcon() {
  return (
    <svg className="seg-ico" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M3.5 9.5h17M8 3.5v3M16 3.5v3"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}
function Sprout() {
  // small consistent task glyph (per-task category icons would need a Notion field)
  return (
    <svg className="task-ico" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M5 19c7 0 13-5 14-14C10 5 5 10 5 19zm0 0c0-4 2-7 5-9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
/* ---------- date helpers (Eastern) ---------- */
function partsET(d: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}
function weekDays(todayISO: string) {
  const [y, m, d] = todayISO.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  const dow = base.getUTCDay();
  const toMonday = (dow + 6) % 7;
  const monday = new Date(base);
  monday.setUTCDate(base.getUTCDate() - toMonday);
  const labels = ["L", "M", "M", "J", "V", "S", "D"];
  const out: { iso: string; num: number; dow: string }[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday);
    cur.setUTCDate(monday.getUTCDate() + i);
    const iso = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, "0")}-${String(cur.getUTCDate()).padStart(2, "0")}`;
    out.push({ iso, num: cur.getUTCDate(), dow: labels[i] });
  }
  return out;
}
function longDateES(dateStr: string): string {
  const hasTime = dateStr.length > 10 && dateStr.includes("T");
  if (hasTime) {
    return new Intl.DateTimeFormat("es-ES", {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "America/New_York",
    }).format(new Date(dateStr));
  }
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}
// Build detail rows from what we already know, so the sheet opens full immediately.
function basicDetail(t: Task): TaskDetailData {
  const fields: { label: string; value: string }[] = [];
  if (t.status) fields.push({ label: "Status", value: t.status });
  if (t.priority) fields.push({ label: "Priority", value: t.priority });
  if (t.date) fields.push({ label: "Date", value: longDateES(t.date) });
  if (t.type) fields.push({ label: "Task Type", value: t.type });
  if (t.plan) fields.push({ label: "Planeación", value: t.plan });
  return { id: t.id, url: null, title: t.title, lastEdited: null, fields };
}
function dayLabelES(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const s = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(dt);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function shortDayES(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const s = new Intl.DateTimeFormat("es-ES", {
    weekday: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(dt);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function isSundayISO(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}
function dowLetter(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sun..6 Sat
  return ["D", "L", "M", "M", "J", "V", "S"][dow];
}
function addDaysISO(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
// ET calendar date (YYYY-MM-DD) of an event start (date-only passes through).
function etDayOf(iso: string): string {
  if (iso.length === 10) return iso;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}
// Device-local variants, used for scheduled calendar events so their absolute
// time renders in the viewer's current timezone.
function dayOfLocal(iso: string): string {
  if (iso.length === 10) return iso;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}
function clockLocal(dateStr: string): string {
  if (!(dateStr.length > 10 && dateStr.includes("T"))) return "";
  return new Intl.DateTimeFormat("es-ES", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: TZ,
  }).format(new Date(dateStr));
}
function timeHHMM_local(dateStr: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: TZ,
  }).formatToParts(new Date(dateStr));
  const h = parts.find((p) => p.type === "hour")?.value ?? "00";
  const m = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${h}:${m}`;
}
function eventsForDay(events: CalEvent[], iso: string): CalEvent[] {
  return events
    .filter((e) =>
      e.allDay
        ? iso >= e.start.slice(0, 10) && iso < e.end.slice(0, 10)
        : dayOfLocal(e.start) === iso
    )
    .sort((a, b) => a.start.localeCompare(b.start));
}
function CalGlyph() {
  return (
    <svg className="cal-ico" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
      <path d="M3.5 9.5h17M8 3.5v3M16 3.5v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M20 11a8 8 0 1 0-.9 4.2"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M20 4.5V11h-6.3"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
// elapsed seconds → "m:ss" or "h:mm:ss"
function fmtElapsed(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}
function PlayGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M8 5.5v13l11-6.5z" />
    </svg>
  );
}
function StopGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
    </svg>
  );
}
// "Jueves, 29 de mayo"
function fullDayES(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const s = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(dt);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function clockES(dateStr: string): string {
  if (!(dateStr.length > 10 && dateStr.includes("T"))) return "";
  return new Intl.DateTimeFormat("es-ES", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  }).format(new Date(dateStr));
}
function hasTime(dateStr: string | null): boolean {
  return !!dateStr && dateStr.length > 10 && dateStr.includes("T");
}
// "HH:MM" (24h, zero-padded) in Eastern — for <input type="time">.
function timeHHMM_ET(dateStr: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/New_York",
  }).formatToParts(new Date(dateStr));
  const h = parts.find((p) => p.type === "hour")?.value ?? "00";
  const m = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${h}:${m}`;
}
// Clock label for (start + minutes), in Eastern.
function clockPlusES(dateStr: string, addMin: number): string {
  const d = new Date(new Date(dateStr).getTime() + addMin * 60000);
  return new Intl.DateTimeFormat("es-ES", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  }).format(d);
}
function fmtMin(total: number): string {
  if (!total) return "";
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

// ---- Día hour-grid (Google-Calendar-style timeline) -------------------------
const GRID_PX_PER_HOUR = 120; // 2px per minute → heights are proportional to duration
const GRID_SNAP_MIN = 5; // drop snaps to 5-minute increments
const GRID_MIN_BLOCK = 22; // floored height = 20px = 10 min: text fits, 10-min items stay exact
const DAY_MIN = 24 * 60;
const minToPx = (min: number) => (min / 60) * GRID_PX_PER_HOUR;
const pxToMin = (px: number) => (px / GRID_PX_PER_HOUR) * 60;
const snapMin = (min: number) =>
  Math.max(0, Math.min(DAY_MIN - GRID_SNAP_MIN, Math.round(min / GRID_SNAP_MIN) * GRID_SNAP_MIN));
function minToHHMM(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
// Label like "7 AM" / "12 PM" for the gutter.
function hourLabel(h: number): string {
  if (h === 0 || h === 24) return "12 AM";
  if (h === 12) return "12 PM";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}
// Side-by-side lanes for time-overlapping blocks (interval-graph greedy).
function layoutLanes(
  items: { id: string; startMin: number; endMin: number }[]
): Record<string, { lane: number; cols: number }> {
  const out: Record<string, { lane: number; cols: number }> = {};
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  let cluster: typeof sorted = [];
  let clusterEnd = -1;
  const flush = () => {
    if (!cluster.length) return;
    const laneEnds: number[] = []; // end time per lane
    const laneOf: Record<string, number> = {};
    for (const it of cluster) {
      let lane = laneEnds.findIndex((e) => e <= it.startMin);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(it.endMin);
      } else {
        laneEnds[lane] = it.endMin;
      }
      laneOf[it.id] = lane;
    }
    const cols = laneEnds.length;
    for (const it of cluster) out[it.id] = { lane: laneOf[it.id], cols };
    cluster = [];
    clusterEnd = -1;
  };
  for (const it of sorted) {
    if (cluster.length && it.startMin >= clusterEnd) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.endMin);
  }
  flush();
  return out;
}
// Default guide times for the Día dayparts; overridable per day (on-device).
const DEFAULT_GUIDES = { am: "07:00", noon: "13:00", pm: "21:00" };

export default function Home() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<
    | null
    | "habits"
    | "add"
    | "addhabit"
    | "event"
    | "soon"
    | "task"
    | "plan"
    | "status"
    | "assign"
    | "analyze"
    | "time"
    | "habit"
  >(null);
  const [soonLabel, setSoonLabel] = useState("");
  const [newTask, setNewTask] = useState("");
  const [adding, setAdding] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [activeHabit, setActiveHabit] = useState<Habit | null>(null);
  const [taskDetail, setTaskDetail] = useState<TaskDetailData | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [skipUndo, setSkipUndo] = useState<Habit | null>(null);
  const skipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [view, setView] = useState<
    "hoy" | "semana" | "planear" | "dia" | "perfil" | "viajes"
  >("hoy");
  const [profileHabits, setProfileHabits] = useState<HabitDef[] | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  // New-habit form.
  const [nhName, setNhName] = useState("");
  const [nhCadence, setNhCadence] = useState("Daily");
  const [nhTarget, setNhTarget] = useState(1);
  const [nhTod, setNhTod] = useState<string | null>(null);
  const [nhEst, setNhEst] = useState<number | null>(null);
  const [addingHabit, setAddingHabit] = useState(false);
  const [weekTasks, setWeekTasks] = useState<Task[] | null>(null);
  const [weekLoading, setWeekLoading] = useState(false);
  const [planData, setPlanData] = useState<PlanData | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planWeek, setPlanWeek] = useState<"this" | "next">("this");
  // Google Calendar events for the current day / week.
  const [dayEvents, setDayEvents] = useState<CalEvent[]>([]);
  const [weekEvents, setWeekEvents] = useState<CalEvent[]>([]);
  // While dragging a "Sin hora" card over the grid: the snapped minute to drop at.
  const [gridDropMin, setGridDropMin] = useState<number | null>(null);
  // Event editor sheet.
  const [editEventId, setEditEventId] = useState<string | null>(null);
  const [evTitle, setEvTitle] = useState("");
  const [evDay, setEvDay] = useState("");
  const [evAllDay, setEvAllDay] = useState(false);
  const [evStart, setEvStart] = useState("09:00");
  const [evEnd, setEvEnd] = useState("10:00");
  const [evLink, setEvLink] = useState<string | null>(null);
  const [savingEvent, setSavingEvent] = useState(false);
  const [evConfirmDelete, setEvConfirmDelete] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  // Focused day in the weekly agenda (Semana); null = default to today/first.
  const [selDay, setSelDay] = useState<string | null>(null);
  // Drag & drop. The dragged id lives in a ref so starting a drag doesn't
  // re-render the dragged card (which aborts the native drag in browsers).
  const dragIdRef = useRef<string | null>(null);
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [dragOverPool, setDragOverPool] = useState(false);
  // True while a card is being dragged over the Día timeline, so the ephemeral
  // daypart drop zones appear. Set on dragover (never on dragstart, which would
  // re-render the dragged element and abort the native drag).
  const [dayDragging, setDayDragging] = useState(false);
  function endDrag() {
    dragIdRef.current = null;
    setDragOverDay(null);
    setDragOverPool(false);
    setDayDragging(false);
  }

  // --- Día hour-grid drag-to-reschedule (touch + mouse) ---------------------
  // Live position of the card being dragged (null = none). The rest of the drag
  // state lives in a ref so pointermove doesn't thrash identity.
  const [gdrag, setGdrag] = useState<{ id: string; topPx: number } | null>(null);
  const gdragRef = useRef<any>(null);
  const gArmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gListeners = useRef<null | { move: (e: PointerEvent) => void; up: (e: PointerEvent) => void }>(null);
  const gJustDragged = useRef(false);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const gridInnerRef = useRef<HTMLDivElement | null>(null);

  function detachGrid() {
    const l = gListeners.current;
    if (l) {
      window.removeEventListener("pointermove", l.move);
      window.removeEventListener("pointerup", l.up);
      window.removeEventListener("pointercancel", l.up);
      gListeners.current = null;
    }
    if (gArmTimer.current) {
      clearTimeout(gArmTimer.current);
      gArmTimer.current = null;
    }
  }

  function commitGridMove(d: any, newStartMin: number) {
    const start = Math.max(0, Math.min(DAY_MIN - d.durMin, newStartMin));
    if (start === d.origStartMin) return;
    if (d.kind === "cal") {
      const ev = d.raw as CalEvent;
      const deltaMs = (start - d.origStartMin) * 60000;
      const ns = new Date(new Date(ev.start).getTime() + deltaMs).toISOString();
      const ne = new Date(new Date(ev.end).getTime() + deltaMs).toISOString();
      setDayEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, start: ns, end: ne } : x)));
      fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "move", id: ev.id, startISO: ns, endISO: ne, tz: TZ }),
      })
        .then((r) => {
          if (!r.ok) throw new Error();
          reloadCalendar();
        })
        .catch(() => {
          setError("No se pudo mover el evento");
          reloadCalendar();
        });
    } else if (d.kind === "task") {
      saveTime(d.raw as Task, minToHHMM(start));
    } else if (d.kind === "habit") {
      saveHabitTime(d.raw as Habit, minToHHMM(start));
    }
  }

  // Attached to each grid card's onPointerDown. Long-press on touch (so plain
  // swipes still scroll the grid); small-threshold on mouse.
  function startGridPointer(
    e: React.PointerEvent,
    b: { key: string; kind: string; id: string; startMin: number; durMin: number; raw: any }
  ) {
    if (e.button != null && e.button > 0) return; // ignore right/middle click
    const base = minToPx(b.startMin);
    gdragRef.current = {
      id: b.key,
      kind: b.kind,
      raw: b.raw,
      pointerType: e.pointerType,
      startClientY: e.clientY,
      originTopPx: base,
      origStartMin: b.startMin,
      durMin: b.durMin,
      armed: false,
      moved: false,
    };

    const move = (ev: PointerEvent) => {
      const d = gdragRef.current;
      if (!d) return;
      const dy = ev.clientY - d.startClientY;
      if (!d.armed) {
        if (d.pointerType === "mouse" && Math.abs(dy) > 4) {
          d.armed = true;
        } else if (d.pointerType !== "mouse" && Math.abs(dy) > 12) {
          detachGrid(); // moved before long-press armed → let it scroll
          gdragRef.current = null;
          return;
        } else {
          return;
        }
      }
      d.moved = true;
      ev.preventDefault();
      const top = Math.max(0, Math.min(minToPx(DAY_MIN - d.durMin), d.originTopPx + dy));
      setGdrag({ id: d.id, topPx: top });
    };
    const up = (ev: PointerEvent) => {
      const d = gdragRef.current;
      detachGrid();
      gdragRef.current = null;
      setGdrag(null);
      if (d && d.armed && d.moved) {
        gJustDragged.current = true; // swallow the click that follows
        const top = Math.max(0, Math.min(minToPx(DAY_MIN - d.durMin), d.originTopPx + (ev.clientY - d.startClientY)));
        commitGridMove(d, snapMin(pxToMin(top)));
      }
    };

    gListeners.current = { move, up };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);

    if (e.pointerType !== "mouse") {
      gArmTimer.current = setTimeout(() => {
        const d = gdragRef.current;
        if (!d) return;
        d.armed = true;
        setGdrag({ id: d.id, topPx: d.originTopPx });
        try {
          navigator.vibrate?.(8);
        } catch {}
      }, 170);
    }
  }

  // Auto-scroll the Día grid to ~now (today) or morning, when it opens / day changes.
  useEffect(() => {
    if (view !== "dia" || !data?.date) return;
    const el = gridRef.current;
    if (!el) return;
    const isToday = data.today === data.date;
    let targetMin = 7 * 60;
    if (isToday) {
      const p = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ,
      }).formatToParts(new Date());
      const h = +(p.find((x) => x.type === "hour")?.value ?? "7");
      const m = +(p.find((x) => x.type === "minute")?.value ?? "0");
      targetMin = h * 60 + m;
    }
    el.scrollTop = Math.max(0, minToPx(targetMin) - 120);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, data?.date, data?.today]);

  // Clean up any dangling grid-drag listeners on unmount.
  useEffect(() => () => detachGrid(), []);

  // Timer: one running at a time. We store the start timestamp (not a counter),
  // persisted on-device, so it survives reloads/sleep: elapsed = now - startedAt.
  type RunTimer = { kind: "task" | "habit"; id: string; title: string; startedAt: number };
  const [timer, setTimer] = useState<RunTimer | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    try {
      const raw = localStorage.getItem("cc_timer");
      if (raw) setTimer(JSON.parse(raw));
    } catch {}
  }, []);
  useEffect(() => {
    if (!timer) return;
    setNowTick(Date.now());
    const h = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(h);
  }, [timer]);
  function persistTimer(t: RunTimer | null) {
    setTimer(t);
    try {
      if (t) localStorage.setItem("cc_timer", JSON.stringify(t));
      else localStorage.removeItem("cc_timer");
    } catch {}
  }
  function currentRealMin(kind: "task" | "habit", id: string): number {
    if (kind === "task") {
      const t =
        (data?.tasks ?? []).find((x) => x.id === id) ??
        (weekTasks ?? []).find((x) => x.id === id) ??
        (planData?.pool ?? []).find((x) => x.id === id) ??
        (planData?.week ?? []).find((x) => x.id === id);
      return t?.realMin ?? 0;
    }
    const h =
      (data?.habits ?? []).find((x) => x.id === id) ??
      (planData?.weekHabits ?? []).find((x) => x.id === id);
    return h?.realMin ?? 0;
  }
  async function stopTimer() {
    const t = timer;
    if (!t) return;
    persistTimer(null);
    const elapsedMin = Math.round((Date.now() - t.startedAt) / 60000);
    if (elapsedMin <= 0) return; // ignore an accidental quick start/stop
    const total = currentRealMin(t.kind, t.id) + elapsedMin;
    try {
      if (t.kind === "task") {
        applyPatch(t.id, { realMin: total });
        const res = await fetch("/api/task", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: t.id, fields: { realMin: total } }),
        });
        if (!res.ok) throw new Error();
      } else {
        patchHabit(t.id, { realMin: total });
        const res = await fetch("/api/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: t.id, real: total }),
        });
        if (!res.ok) throw new Error();
      }
    } catch {
      setError("No se pudo guardar el tiempo");
      reloadCurrent();
    }
  }
  function startTimer(kind: "task" | "habit", id: string, title: string) {
    // One at a time: toggle off if it's the same item, else stop the other first.
    if (timer) {
      const same = timer.kind === kind && timer.id === id;
      stopTimer();
      if (same) return;
    }
    persistTimer({ kind, id, title, startedAt: Date.now() });
  }
  function TimerButton({
    kind,
    id,
    title,
    compact,
  }: {
    kind: "task" | "habit";
    id: string;
    title: string;
    compact?: boolean;
  }) {
    const running = !!timer && timer.kind === kind && timer.id === id;
    const secs = running ? Math.max(0, Math.floor((nowTick - timer!.startedAt) / 1000)) : 0;
    return (
      <button
        className={`timer-btn ${running ? "running" : ""} ${compact ? "compact" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          running ? stopTimer() : startTimer(kind, id, title);
        }}
        aria-label={running ? "Parar timer" : "Empezar timer"}
      >
        {running ? <StopGlyph /> : <PlayGlyph />}
        {running && <span className="timer-elapsed">{fmtElapsed(secs)}</span>}
      </button>
    );
  }

  // Per-day guide times for the Día dayparts (visual anchors, stored on-device).
  const [guides, setGuides] = useState(DEFAULT_GUIDES);
  useEffect(() => {
    const d = data?.date;
    if (!d) return;
    try {
      const raw = localStorage.getItem("cc_guides_" + d);
      setGuides(raw ? { ...DEFAULT_GUIDES, ...JSON.parse(raw) } : DEFAULT_GUIDES);
    } catch {
      setGuides(DEFAULT_GUIDES);
    }
  }, [data?.date]);
  const sheetOpenedAt = useRef(0);

  useEffect(() => {
    if (sheet) sheetOpenedAt.current = Date.now();
  }, [sheet]);

  // Lift sheets above the on-screen keyboard (iOS).
  const [kbInset, setKbInset] = useState(0);
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const onResize = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbInset(kb > 80 ? kb : 0); // ignore tiny toolbar changes
    };
    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", onResize);
    onResize();
    return () => {
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", onResize);
    };
  }, []);

  function closeSheet() {
    // Ignore the ghost tap that can "pass through" to the backdrop right
    // after opening (iOS), which otherwise closes the sheet instantly.
    if (Date.now() - sheetOpenedAt.current < 400) return;
    setSheet(null);
    setConfirmDelete(false);
    setConfirmSkip(false);
  }

  const load = useCallback(async (dateISO?: string) => {
    setError(null);
    if (dateISO) setSwitching(true);
    try {
      const tzq = `tz=${encodeURIComponent(TZ)}`;
      const url = dateISO ? `/api/today?date=${dateISO}&${tzq}` : `/api/today?${tzq}`;
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) {
        let detail = "";
        try {
          detail = (await res.json())?.error ?? "";
        } catch {}
        throw new Error(detail || `No se pudo cargar (${res.status})`);
      }
      const d = await res.json();
      setData(d);
      fetch(`/api/calendar?start=${d.date}&end=${d.date}&tz=${encodeURIComponent(TZ)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { events: [] }))
        .then((j) => setDayEvents(j.events ?? []))
        .catch(() => setDayEvents([]));
    } catch (e: any) {
      setError(e?.message ?? "Error");
    } finally {
      setSwitching(false);
    }
  }, []);

  const loadWeek = useCallback(async () => {
    setWeekLoading(true);
    try {
      const res = await fetch("/api/week", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (res.ok) setWeekTasks((await res.json()).tasks);
      else {
        let detail = "";
        try {
          detail = (await res.json())?.error ?? "";
        } catch {}
        setError(detail || "No se pudo cargar la semana");
      }
    } catch (e: any) {
      setError(e?.message ?? "Error");
    } finally {
      setWeekLoading(false);
    }
  }, []);

  const loadPlan = useCallback(async (which: "this" | "next" = "this") => {
    setPlanLoading(true);
    try {
      const res = await fetch(
        `/api/plan?week=${which === "next" ? "next" : "this"}&tz=${encodeURIComponent(TZ)}`,
        { cache: "no-store" },
      );
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (res.ok) {
        const json = await res.json();
        setPlanData(json);
        fetch(`/api/calendar?start=${json.weekStart}&end=${json.weekEnd}&tz=${encodeURIComponent(TZ)}`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : { events: [] }))
          .then((j) => setWeekEvents(j.events ?? []))
          .catch(() => setWeekEvents([]));
      } else {
        let detail = "";
        try {
          detail = (await res.json())?.error ?? "";
        } catch {}
        setError(detail || "No se pudo cargar la planeación");
      }
    } catch (e: any) {
      setError(e?.message ?? "Error");
    } finally {
      setPlanLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const markPending = (id: string, on: boolean) =>
    setPending((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const week = useMemo(
    () => (data ? weekDays(data.today) : weekDays(partsET(new Date()))),
    [data]
  );

  async function toggleTask(t: Task) {
    if (pending.has(t.id)) return;
    const willBeDone = t.status !== "Done";
    const next = willBeDone ? "Done" : "Not started";
    markPending(t.id, true);
    applyPatch(t.id, { status: next });
    try {
      const res = await fetch("/api/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, done: willBeDone }),
      });
      if (!res.ok) throw new Error();
    } catch {
      applyPatch(t.id, { status: t.status });
      setError("No se pudo guardar la tarea");
    } finally {
      markPending(t.id, false);
    }
  }

  async function toggleHabit(h: Habit) {
    if (pending.has(h.id)) return;
    markPending(h.id, true);
    const nextDone = !h.done;
    // Patch everywhere the check-in may live: today's list, the weekly planner,
    // and the open habit sheet.
    patchHabit(h.id, { done: nextDone });
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: h.id, done: nextDone }),
      });
      if (!res.ok) throw new Error();
    } catch {
      patchHabit(h.id, { done: h.done });
      setError("No se pudo guardar el hábito");
    } finally {
      markPending(h.id, false);
    }
  }

  // Patch a habit check-in in place across every list it may appear in.
  function patchHabit(id: string, patch: Partial<Habit>) {
    const f = (x: Habit) => (x.id === id ? { ...x, ...patch } : x);
    setData((d) => (d ? { ...d, habits: d.habits.map(f) } : d));
    setPlanData((p) => (p ? { ...p, weekHabits: p.weekHabits.map(f) } : p));
    setActiveHabit((cur) => (cur && cur.id === id ? { ...cur, ...patch } : cur));
  }

  // Set (or clear) a check-in's planned date/time ("Fecha planeada").
  async function saveHabitPlanned(h: Habit, iso: string | null) {
    patchHabit(h.id, { planned: iso });
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: h.id, planned: iso }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo guardar la hora del hábito");
      patchHabit(h.id, { planned: h.planned });
    }
  }
  // Give a habit a clock time (or clear it). Keep it on its own assigned day if
  // it has one, otherwise use the day being viewed in Día.
  function saveHabitTime(h: Habit, hhmm: string | null) {
    const day = (h.planned ?? "").slice(0, 10) || data?.date;
    if (!day) return;
    saveHabitPlanned(h, hhmm ? buildETDateTime(day, hhmm) : null);
  }
  // Semana: assign a habit to a day (date only), or clear back to the pool.
  function saveHabitDay(h: Habit, dayISO: string | null) {
    saveHabitPlanned(h, dayISO);
  }

  // Create a new session block for an hours-habit on a day (drag the goal card).
  async function createBlock(itemId: string, dayISO: string) {
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "block", itemId, day: dayISO }),
      });
      if (!res.ok) throw new Error();
      const { block } = await res.json();
      setPlanData((p) => (p ? { ...p, weekHabits: [...p.weekHabits, block] } : p));
    } catch {
      setError("No se pudo crear el bloque");
      reloadCurrent();
    }
  }
  // Delete a session block (hours-habit).
  async function removeBlock(id: string) {
    setData((d) => (d ? { ...d, habits: d.habits.filter((x) => x.id !== id) } : d));
    setPlanData((p) => (p ? { ...p, weekHabits: p.weekHabits.filter((x) => x.id !== id) } : p));
    if (sheet === "habit") setSheet(null);
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "delete", id }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo borrar el bloque");
      reloadCurrent();
    }
  }

  // "No aplica hoy": remove this day's check-in so the habit isn't counted as
  // missed — it just didn't have to happen. Deleting the check-in drops it from
  // the constancia denominator (excused, not failed).
  async function skipHabitToday(h: Habit) {
    setConfirmSkip(false);
    setData((d) => (d ? { ...d, habits: d.habits.filter((x) => x.id !== h.id) } : d));
    setPlanData((p) =>
      p ? { ...p, weekHabits: p.weekHabits.filter((x) => x.id !== h.id) } : p,
    );
    if (sheet === "habit") setSheet(null);
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "delete", id: h.id }),
      });
      if (!res.ok) throw new Error();
      // Offer an undo for a few seconds.
      if (skipTimer.current) clearTimeout(skipTimer.current);
      setSkipUndo(h);
      skipTimer.current = setTimeout(() => setSkipUndo(null), 6000);
    } catch {
      setError("No se pudo quitar el hábito del día");
      reloadCurrent();
    }
  }

  // Undo a "No aplica hoy": restore the archived check-in and put it back.
  async function undoSkip() {
    const h = skipUndo;
    if (!h) return;
    if (skipTimer.current) clearTimeout(skipTimer.current);
    setSkipUndo(null);
    setData((d) =>
      d
        ? { ...d, habits: [...d.habits, h].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) }
        : d,
    );
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "restore", id: h.id }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo deshacer");
      reloadCurrent();
    }
  }

  // Manually set the tracked minutes (for when the timer wasn't used): patch
  // optimistically and write to Notion.
  async function saveRealMinutes(kind: "task" | "habit", id: string, minutes: number | null) {
    if (kind === "task") applyPatch(id, { realMin: minutes });
    else patchHabit(id, { realMin: minutes });
    try {
      const res =
        kind === "task"
          ? await fetch("/api/task", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id, fields: { realMin: minutes } }),
            })
          : await fetch("/api/checkin", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id, real: minutes }),
            });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo guardar el tiempo");
      reloadCurrent();
    }
  }
  // Set the estimated minutes (task's "Estimated Time" or a block's own estimate).
  async function saveEst(kind: "task" | "habit", id: string, minutes: number | null) {
    if (kind === "task") applyPatch(id, { estMin: minutes });
    else patchHabit(id, { estMin: minutes });
    try {
      const res =
        kind === "task"
          ? await fetch("/api/task", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id, fields: { estMin: minutes } }),
            })
          : await fetch("/api/checkin", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id, est: minutes }),
            });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo guardar");
      reloadCurrent();
    }
  }
  // Generic hours+minutes editor; commits total minutes (or null) on blur.
  function HMEditor({
    minutes,
    onCommit,
    lead,
  }: {
    minutes: number | null;
    onCommit: (m: number | null) => void;
    lead?: React.ReactNode;
  }) {
    const [hStr, setHStr] = useState("");
    const [mStr, setMStr] = useState("");
    useEffect(() => {
      setHStr(minutes && minutes >= 60 ? String(Math.floor(minutes / 60)) : "");
      setMStr(minutes ? (minutes % 60 ? String(minutes % 60) : "") : "");
    }, [minutes]);
    const commit = () => {
      const hv = hStr === "" ? 0 : Math.max(0, Math.floor(Number(hStr) || 0));
      const mv = mStr === "" ? 0 : Math.max(0, Math.floor(Number(mStr) || 0));
      const total = hv * 60 + mv;
      onCommit(total > 0 ? total : null);
    };
    const onNum = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value;
      if (v !== "" && Number.isNaN(Number(v))) return;
      set(v);
    };
    return (
      <div className="chips" style={{ alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {lead}
        <input
          className="min-input sm"
          type="number"
          inputMode="numeric"
          min={0}
          value={hStr}
          onChange={onNum(setHStr)}
          onBlur={commit}
          aria-label="horas"
        />
        <span className="min-unit">h</span>
        <input
          className="min-input sm"
          type="number"
          inputMode="numeric"
          min={0}
          value={mStr}
          onChange={onNum(setMStr)}
          onBlur={commit}
          aria-label="minutos"
        />
        <span className="min-unit">min</span>
      </div>
    );
  }
  // "Tiempo real" row: timer + editable hours/minutes. On habits, also an
  // editable "Tiempo estimado" (per block); tasks keep their estimate chips.
  function RealTimeEditor({
    kind,
    live,
    editableEst,
  }: {
    kind: "task" | "habit";
    live: { id: string; title: string; realMin: number | null; estMin: number | null };
    editableEst?: boolean;
  }) {
    return (
      <>
        {editableEst && (
          <div className="q">
            <div className="q-label">Tiempo estimado</div>
            <HMEditor minutes={live.estMin} onCommit={(m) => saveEst(kind, live.id, m)} />
          </div>
        )}
        <div className="q">
          <div className="q-label">Tiempo real</div>
          <div className="chips" style={{ alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <HMEditor
              minutes={live.realMin}
              onCommit={(m) => saveRealMinutes(kind, live.id, m)}
              lead={<TimerButton kind={kind} id={live.id} title={live.title} />}
            />
            {!editableEst && live.estMin ? (
              <span className="time-compare">/ {fmtMin(live.estMin)} est.</span>
            ) : null}
          </div>
        </div>
      </>
    );
  }

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    const title = newTask.trim();
    if (!title || adding || !data) return;
    setAdding(true);
    try {
      const planBucket = planWeek === "next" ? "Próxima semana" : "Esta semana";
      const body =
        view === "planear"
          ? { title, plan: planBucket }
          : view === "semana"
          ? { title, plan: "Esta semana" }
          : { title, date: data.date };
      const res = await fetch("/api/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error();
      const payload = await res.json();
      if (view === "planear") {
        setPlanData((p) => (p ? { ...p, pool: [...p.pool, payload.task] } : p));
      } else if (view === "semana") {
        setWeekTasks((ws) => (ws ? [...ws, payload.task] : [payload.task]));
      } else {
        setData((d) => (d ? { ...d, tasks: [...d.tasks, payload.task] } : d));
      }
      setNewTask("");
      setSheet(null);
    } catch {
      setError("No se pudo crear la tarea");
    } finally {
      setAdding(false);
    }
  }

  // Move a task to a planning bucket (clears its date), or schedule it to today.
  // Patch a task in place across every list it may appear in.
  function applyPatch(id: string, patch: Partial<Task>) {
    const f = (x: Task) => (x.id === id ? { ...x, ...patch } : x);
    setData((d) => (d ? { ...d, tasks: d.tasks.map(f) } : d));
    setWeekTasks((ws) => (ws ? ws.map(f) : ws));
    setPlanData((p) => (p ? { ...p, pool: p.pool.map(f), week: p.week.map(f) } : p));
    setActiveTask((cur) => (cur && cur.id === id ? { ...cur, ...patch } : cur));
  }
  // Re-fetch the current view's source (used after moves or on error).
  function reloadCurrent() {
    if (!data) return;
    if (view === "hoy" || view === "dia") load(data.date);
    else if (view === "planear") loadPlan(planWeek);
    else if (view === "semana") loadWeek();
  }

  // Manual refresh (the little button in the header). Covers every view; Viajes
  // manages its own data, so bump its key to remount and refetch.
  const [refreshing, setRefreshing] = useState(false);
  const [viajesKey, setViajesKey] = useState(0);
  function refreshView() {
    if (refreshing) return;
    setRefreshing(true);
    if (view === "perfil") loadHabits();
    else if (view === "viajes") setViajesKey((k) => k + 1);
    else reloadCurrent(); // hoy/dia also refetch calendar via load()
    setTimeout(() => setRefreshing(false), 800);
  }

  async function setStatus(t: Task, status: string) {
    applyPatch(t.id, { status });
    try {
      const res = await fetch("/api/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, status }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo cambiar el estado");
      reloadCurrent();
    }
  }

  // --- Google Calendar events: refetch, open editor, save, delete ---
  function reloadCalendar() {
    if (data?.date) {
      fetch(`/api/calendar?start=${data.date}&end=${data.date}&tz=${encodeURIComponent(TZ)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { events: [] }))
        .then((j) => setDayEvents(j.events ?? []))
        .catch(() => {});
    }
    if (planData) {
      fetch(`/api/calendar?start=${planData.weekStart}&end=${planData.weekEnd}&tz=${encodeURIComponent(TZ)}`, {
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : { events: [] }))
        .then((j) => setWeekEvents(j.events ?? []))
        .catch(() => {});
    }
  }
  function openEventSheet(ev: CalEvent) {
    setEditEventId(ev.id);
    setEvTitle(ev.title);
    setEvAllDay(ev.allDay);
    setEvDay(ev.allDay ? ev.start.slice(0, 10) : etDayOf(ev.start));
    setEvStart(ev.allDay ? "09:00" : timeHHMM_ET(ev.start));
    setEvEnd(ev.allDay ? "10:00" : timeHHMM_ET(ev.end));
    setEvLink(ev.htmlLink ?? null);
    setEvConfirmDelete(false);
    setSheet("event");
  }
  function openNewEvent(dayISO?: string) {
    setEditEventId(null);
    setEvTitle("");
    setEvAllDay(false);
    setEvDay(dayISO ?? data?.date ?? data?.today ?? "");
    setEvStart("09:00");
    setEvEnd("10:00");
    setEvLink(null);
    setEvConfirmDelete(false);
    setFabOpen(false);
    setSheet("event");
  }
  async function saveEvent(e: React.FormEvent) {
    e.preventDefault();
    const title = evTitle.trim();
    if (!title || savingEvent || !evDay) return;
    setSavingEvent(true);
    try {
      const res = await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: editEventId ? "update" : "create",
          id: editEventId ?? undefined,
          title,
          dayISO: evDay,
          allDay: evAllDay,
          startTime: evAllDay ? null : evStart,
          endTime: evAllDay ? null : evEnd,
        }),
      });
      if (!res.ok) throw new Error();
      setSheet(null);
      reloadCalendar();
    } catch {
      setError("No se pudo guardar el evento");
    } finally {
      setSavingEvent(false);
    }
  }
  async function removeEvent() {
    if (!editEventId || savingEvent) return;
    setSavingEvent(true);
    try {
      const res = await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "delete", id: editEventId }),
      });
      if (!res.ok) throw new Error();
      setSheet(null);
      reloadCalendar();
    } catch {
      setError("No se pudo borrar el evento");
    } finally {
      setSavingEvent(false);
    }
  }

  // Move to a planning bucket (clears the date).
  async function moveTask(t: Task, plan: string) {
    applyPatch(t.id, { plan, date: null });
    // Optimistically reflect the move in the weekly view (e.g. day -> pool).
    setPlanData((pd) => {
      if (!pd) return pd;
      const found = pd.week.find((x) => x.id === t.id) ?? pd.pool.find((x) => x.id === t.id);
      if (!found) return pd;
      const updated = { ...found, plan, date: null };
      const week = pd.week.filter((x) => x.id !== t.id);
      let pool = pd.pool.filter((x) => x.id !== t.id);
      if (plan === pd.bucket) pool = [...pool, updated];
      return { ...pd, week, pool };
    });
    try {
      const res = await fetch("/api/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, plan, clearDate: true }),
      });
      if (!res.ok) throw new Error();
      reloadCurrent();
    } catch {
      setError("No se pudo mover la tarea");
      reloadCurrent();
    }
  }

  function openSoon(label: string) {
    setSoonLabel(label);
    setSheet("soon");
  }

  async function loadHabits() {
    setProfileLoading(true);
    try {
      const res = await fetch("/api/habits", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const json = await res.json();
      setProfileHabits(json.habits ?? []);
    } catch {
      setError("No se pudieron cargar los hábitos");
    } finally {
      setProfileLoading(false);
    }
  }

  async function toggleHabitActive(h: HabitDef) {
    const next = !h.active;
    const flip = (a: boolean) =>
      setProfileHabits((list) =>
        list ? list.map((x) => (x.id === h.id ? { ...x, active: a } : x)) : list
      );
    flip(next);
    try {
      const res = await fetch("/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: h.id, active: next }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo actualizar el hábito");
      flip(h.active);
    }
  }

  function openAddHabit() {
    setNhName("");
    setNhCadence("Daily");
    setNhTarget(1);
    setNhTod(null);
    setNhEst(null);
    setSheet("addhabit");
  }

  async function addHabit(e: React.FormEvent) {
    e.preventDefault();
    const name = nhName.trim();
    if (!name || addingHabit) return;
    setAddingHabit(true);
    try {
      // Append after the last habit of the same cadence.
      const sameCad = (profileHabits ?? []).filter((h) => h.cadence === nhCadence);
      const maxOrder = sameCad.reduce((m, h) => Math.max(m, h.order ?? 0), 0);
      const res = await fetch("/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          cadence: nhCadence,
          target: nhTarget,
          timeOfDay: nhTod,
          estMin: nhEst,
          order: maxOrder + 1,
        }),
      });
      if (!res.ok) throw new Error();
      const payload = await res.json();
      if (payload.habit) {
        setProfileHabits((list) => (list ? [...list, payload.habit] : [payload.habit]));
      } else {
        loadHabits();
      }
      setSheet(null);
    } catch {
      setError("No se pudo crear el hábito");
    } finally {
      setAddingHabit(false);
    }
  }

  function onNav(tab: string) {
    if (tab === "hoy") {
      setView("hoy");
    } else if (tab === "dia") {
      // Plan today's day.
      if (data && data.date !== data.today) load(data.today);
      setView("dia");
    } else if (tab === "semana") {
      // Weekly planning board. On Sundays, default to next week.
      const w: "this" | "next" = data && isSundayISO(data.today) ? "next" : "this";
      setView("planear");
      setPlanWeek(w);
      loadPlan(w);
    } else if (tab === "pendientes") {
      setView("semana");
      loadWeek();
    } else if (tab === "viajes") {
      setView("viajes");
    } else {
      setView("perfil");
      loadHabits();
    }
  }

  // Assign a task to a specific day: set its date + Planeación "Agendado".
  async function assignTaskToDay(t: Task, dayISO: string) {
    applyPatch(t.id, { date: dayISO, plan: "Agendado" });
    // Optimistically move a pool task into the week so it lands on the day at once.
    setPlanData((pd) => {
      if (!pd) return pd;
      const inPool = pd.pool.find((x) => x.id === t.id);
      if (!inPool) return pd;
      const moved = { ...inPool, date: dayISO, plan: "Agendado" };
      return {
        ...pd,
        pool: pd.pool.filter((x) => x.id !== t.id),
        week: [...pd.week.filter((x) => x.id !== t.id), moved],
      };
    });
    try {
      const res = await fetch("/api/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, plan: "Agendado", date: dayISO }),
      });
      if (!res.ok) throw new Error();
      reloadCurrent();
    } catch {
      setError("No se pudo agendar la tarea");
      reloadCurrent();
    }
  }

  function openHabitSheet(h: Habit) {
    setActiveHabit(h);
    setSheet("habit");
  }

  // The one task sheet for every tab. Opens with what we know, then fills the
  // Notion detail (URL + extra fields) in the background.
  async function openTaskSheet(t: Task) {
    setActiveTask(t);
    setConfirmDelete(false);
    setTaskDetail(basicDetail(t));
    setSheet("task");
    try {
      const res = await fetch(`/api/task?id=${t.id}`, { cache: "no-store" });
      if (res.ok) {
        const full = await res.json();
        setTaskDetail((cur) => (cur && cur.id === full.id ? full : cur));
      }
    } catch {
      // the sheet still works with the basics
    }
  }

  // Set or clear a task's start time for the current day.
  async function saveTime(t: Task, hhmm: string | null) {
    if (!data) return;
    const newDate = hhmm ? buildETDateTime(data.date, hhmm) : data.date;
    applyPatch(t.id, { date: newDate });
    try {
      const res = await fetch("/api/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, day: data.date, startTime: hhmm }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo guardar la hora");
      reloadCurrent();
    }
  }

  // Save one or more scoring fields (Priority, Importance, estMin, Impact, Effort).
  async function setField(t: Task, patch: Partial<Task>) {
    applyPatch(t.id, patch);
    try {
      const fields: any = {};
      for (const k of ["priority", "importance", "estMin", "impact", "effort"] as const) {
        if (k in patch) fields[k] = (patch as any)[k];
      }
      const res = await fetch("/api/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, fields }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo guardar");
      reloadCurrent();
    }
  }

  async function removeTask(t: Task) {
    setSheet(null);
    setConfirmDelete(false);
    setData((d) => (d ? { ...d, tasks: d.tasks.filter((x) => x.id !== t.id) } : d));
    setWeekTasks((ws) => (ws ? ws.filter((x) => x.id !== t.id) : ws));
    setPlanData((p) =>
      p
        ? {
            ...p,
            pool: p.pool.filter((x) => x.id !== t.id),
            week: p.week.filter((x) => x.id !== t.id),
          }
        : p
    );
    try {
      const res = await fetch(`/api/task?id=${t.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
    } catch {
      setError("No se pudo borrar la tarea");
      reloadCurrent();
    }
  }

  // The single task card used in every list view.
  function renderCard(t: Task) {
    const done = t.status === "Done";
    const worth =
      t.impact != null && t.effort != null
        ? t.impact >= 4 && t.effort <= 2
          ? "win"
          : t.effort >= 4 && t.impact <= 2
          ? "heavy"
          : ""
        : "";
    const overdue = !!t.date && !done && t.date.slice(0, 10) < data!.today;
    const clock = hasTime(t.date) ? clockES(t.date!) : "";
    return (
      <div key={t.id} className={`item ${done ? "done" : ""}`}>
        <span
          onClick={(e) => {
            e.stopPropagation();
            toggleTask(t);
          }}
        >
          <CheckMark />
        </span>
        <div className="item-body" onClick={() => openTaskSheet(t)}>
          <div className="item-title">
            {worth === "win" && "⭐ "}
            {worth === "heavy" && "🪨 "}
            {t.title}
          </div>
          <div className="item-meta">
            <span className="status-chip" style={{ color: statusColor(t.status) }}>
              <i className="dot" style={{ background: statusColor(t.status) }} />
              {statusES(t.status)}
            </span>
            {t.priority && (
              <>
                <span className="meta-sep">·</span>
                <span className="prio-chip">{prioES(t.priority)}</span>
              </>
            )}
            {t.estMin ? (
              <>
                <span className="meta-sep">·</span>
                <span>{fmtMin(t.estMin)}</span>
              </>
            ) : null}
            {clock && (
              <>
                <span className="meta-sep">·</span>
                <span>{clock}</span>
              </>
            )}
            {overdue && (
              <>
                <span className="meta-sep">·</span>
                <span className="tag overdue">Vencida</span>
              </>
            )}
          </div>
        </div>
        <span onClick={() => openTaskSheet(t)}>
          <Chevron />
        </span>
      </div>
    );
  }

  function renderHabit(h: Habit) {
    return (
      <div key={h.id} className={`item ${h.done ? "done" : ""}`}>
        <span
          onClick={(e) => {
            e.stopPropagation();
            toggleHabit(h);
          }}
        >
          <CheckMark />
        </span>
        <div className="item-body" onClick={() => openHabitSheet(h)}>
          <div className="item-title">{h.title}</div>
          {h.cadence && (
            <div className="item-meta">
              <span>{cadenceES(h.cadence)}</span>
            </div>
          )}
        </div>
        <span onClick={() => openHabitSheet(h)}>
          <Chevron />
        </span>
      </div>
    );
  }

  /* ----- render states ----- */
  if (error && !data) {
    return (
      <>
        <Header onProfile={() => onNav("perfil")} />
        <div className="empty">{error}</div>
        <div className="center">
          <button className="refresh" onClick={() => load()}>
            Reintentar
          </button>
        </div>
        <BottomNav view={view} onNav={onNav} />
      </>
    );
  }
  if (!data) {
    return (
      <>
        <Header onProfile={() => onNav("perfil")} />
        <div className="loading">Cargando…</div>
        <BottomNav view={view} onNav={onNav} />
      </>
    );
  }

  const pendingTasks = data.tasks.filter((t) => t.status !== "Done").length;
  const isDaily = (h: Habit) => (h.cadence ?? "").toLowerCase() === "daily";
  const dailyHabits = data.habits.filter(isDaily);
  const otherHabits = data.habits.filter((h) => !isDaily(h));
  // Tea drops count only daily habits.
  const habitsDone = dailyHabits.filter((h) => h.done).length;
  const habitsTotal = dailyHabits.length;
  const pct = habitsTotal ? Math.round((habitsDone / habitsTotal) * 100) : 0;
  const isToday = data.date === data.today;
  const heroLabel = isToday ? "Tu té de hoy" : dayLabelES(data.date);

  // planning view grouping
  const planned = (weekTasks ?? []).filter((t) => t.status !== "Done");
  const groups = BUCKETS.map((b) => ({
    ...b,
    items: planned.filter((t) => (t.plan ?? "") === b.key),
  }));
  const unclassified = planned.filter(
    (t) => !BUCKETS.some((b) => b.key === (t.plan ?? ""))
  );

  return (
    <>
      <Header
        onProfile={() => onNav("perfil")}
        onRefresh={refreshView}
        refreshing={refreshing}
      />

      {view === "hoy" && (
        <>
          {/* week strip */}
          <div className="week">
            {week.map((d, i) => {
              const sel = data.date === d.iso;
              const now = data.today === d.iso;
              return (
                <div
                  key={i}
                  className={`day ${sel ? "sel" : ""} ${now ? "now" : ""}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (!sel) load(d.iso);
                  }}
                >
                  <div className="dow">{d.dow}</div>
                  <div className="dnum">{d.num}</div>
                </div>
              );
            })}
          </div>

          <div style={{ opacity: switching ? 0.45 : 1, transition: "opacity 0.2s ease" }}>
            {/* tea hero -> habits */}
            <div className="hero" role="button" tabIndex={0} onClick={() => setSheet("habits")}>
              <div className="hero-text">
                <p className="hero-label serif">{heroLabel}</p>
                <p className="hero-count serif">
                  {habitsTotal ? `${habitsDone} de ${habitsTotal} gotas` : "Sin hábitos"}
                </p>
                <div className="hero-bar">
                  <span style={{ width: `${pct}%` }} />
                </div>
                <p className="hero-sub">
                  {habitsTotal
                    ? "Cada hábito te acerca a tu meta."
                    : "Aún no hay hábitos para hoy."}
                </p>
              </div>
            </div>

            {/* tasks */}
            <section className="section">
              <div className="section-head">
                <h2 className="section-title serif">Tareas</h2>
                <span className="count">{pendingTasks} pendientes</span>
              </div>
              {data.tasks.length === 0 ? (
                <div className="empty">Nada pendiente. Respira. ✦</div>
              ) : (
                <div className="list">{data.tasks.map((t) => renderCard(t))}</div>
              )}
              <p className="hint">Mantén presionada una tarea para moverla de semana.</p>
            </section>

            <div className="center" style={{ marginTop: 20 }}>
              <button className="refresh" onClick={() => load(data.date)}>
                Actualizar
              </button>
              {process.env.NEXT_PUBLIC_BUILD && (
                <p className="build">versión {process.env.NEXT_PUBLIC_BUILD}</p>
              )}
            </div>
          </div>
        </>
      )}

      {view === "semana" && (
        <>
          <section className="section" style={{ marginTop: 22 }}>
            <div className="section-head">
              <h2 className="section-title serif">Para agendar</h2>
              <span className="count">{planned.length} tareas</span>
            </div>
            {weekLoading && !weekTasks ? (
              <div className="loading">Cargando…</div>
            ) : planned.length === 0 ? (
              <div className="empty">
                No hay tareas sin agendar. ✦
                <br />
                Mantén presionada una tarea del día para traerla aquí.
              </div>
            ) : (
              <>
                {groups.map((g) => (
                  <div key={g.key} className="bucket">
                    <h3 className="bucket-title">{g.label}</h3>
                    {g.items.length === 0 ? (
                      <div className="bucket-empty">—</div>
                    ) : (
                      <div className="list">{g.items.map((t) => renderCard(t))}</div>
                    )}
                  </div>
                ))}
                {unclassified.length > 0 && (
                  <div className="bucket">
                    <h3 className="bucket-title">Sin clasificar</h3>
                    <div className="list">{unclassified.map((t) => renderCard(t))}</div>
                  </div>
                )}
              </>
            )}
            <p className="hint">
              Mantén presionada una tarea para cambiarla de semana o agendarla.
            </p>
          </section>
        </>
      )}

      {view === "planear" && (
        <section className="section plan-section" style={{ marginTop: 22 }}>
          <div className="section-head">
            <h2 className="section-title serif plan-title">Planea tu semana</h2>
          </div>
          <div className="plan-cols">
          {planLoading && !planData ? (
            <div className="plan-loading">Cargando…</div>
          ) : planData ? (
            (() => {
              const stats = planData.weekDays.map((iso) => {
                const dayTasks = planData.week.filter(
                  (t) => (t.date ?? "").slice(0, 10) === iso
                );
                const done = dayTasks.filter((t) => t.status === "Done");
                const pend = dayTasks.filter((t) => t.status !== "Done");
                return {
                  iso,
                  pendMins: pend.reduce((s, t) => s + (t.estMin ?? 0), 0),
                  doneMins: done.reduce((s, t) => s + (t.estMin ?? 0), 0),
                  pendCount: pend.length,
                  doneCount: done.length,
                };
              });
              const useMins = stats.some((s) => s.pendMins > 0 || s.doneMins > 0);
              const val = (s: (typeof stats)[number]) =>
                useMins
                  ? { pend: s.pendMins, done: s.doneMins }
                  : { pend: s.pendCount, done: s.doneCount };
              const max = Math.max(1, ...stats.map((s) => val(s).pend + val(s).done));
              // Focused day: the chosen one if it's in this week, else today, else first.
              const sel =
                selDay && planData.weekDays.includes(selDay)
                  ? selDay
                  : planData.weekDays.includes(planData.today)
                  ? planData.today
                  : planData.weekDays[0];
              const selIdx = planData.weekDays.indexOf(sel);
              return (
                <>
                  <div
                    className={`plan-pool ${dragOverPool ? "drag-over-pool" : ""}`}
                    onDragOver={(e) => {
                      if (!dragIdRef.current) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (!dragOverPool) {
                        setDragOverPool(true);
                        setDragOverDay(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const id = e.dataTransfer.getData("text/plain");
                      const task = planData.week.find((x) => x.id === id);
                      const hab = (planData.weekHabits ?? []).find((x) => x.id === id);
                      endDrag();
                      if (task) moveTask(task, planData.bucket);
                      else if (hab && hab.weeklyHours)
                        removeBlock(hab.id); // drag a block off → delete it
                      else if (hab && hab.planned) saveHabitDay(hab, null);
                    }}
                  >
                  {(() => {
                    const prank: Record<string, number> = { High: 0, Medium: 1, Low: 2 };
                    const sortedPool = [...planData.pool].sort(
                      (a, b) =>
                        (prank[a.priority ?? ""] ?? 3) - (prank[b.priority ?? ""] ?? 3) ||
                        (a.estMin ?? 9999) - (b.estMin ?? 9999)
                    );
                    // Non-daily habits that aren't placed on a day of THIS week
                    // (no planned date, outside the shown week), not done, and not
                    // hours-based (those get a goal card instead) live in the pool.
                    const habitPool = (planData.weekHabits ?? [])
                      .filter(
                        (h) =>
                          !h.done &&
                          !h.weeklyHours &&
                          !planData.weekDays.includes((h.planned ?? "").slice(0, 10))
                      )
                      .sort(byCadence);
                    const goalCards = planData.hoursHabits ?? [];
                    const poolMins =
                      sortedPool.reduce((s, t) => s + (t.estMin ?? 0), 0) +
                      habitPool.reduce((s, h) => s + (h.estMin ?? 0), 0);
                    const poolCount = sortedPool.length + habitPool.length + goalCards.length;
                    return (
                      <>
                        <div className="section-head" style={{ marginTop: 0 }}>
                          <h3 className="bucket-title" style={{ margin: 0 }}>
                            {planData.bucket} · por repartir
                          </h3>
                          <span className="count">
                            {poolCount}
                            {poolMins ? ` · ≈ ${fmtMin(poolMins)}` : ""}
                          </span>
                        </div>
                        {poolCount === 0 ? (
                          <div className="empty">¡Semana repartida! ✦</div>
                        ) : (
                          <div className="list">
                            {goalCards.map((g) => {
                              const met = g.loggedMin >= g.goalMin;
                              const pctv = Math.min(
                                100,
                                Math.round((g.loggedMin / g.goalMin) * 100)
                              );
                              return (
                                <div
                                  key={g.id}
                                  className={`goal-card ${met ? "met" : ""}`}
                                  draggable
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData("text/plain", "goal:" + g.id);
                                    e.dataTransfer.effectAllowed = "move";
                                    dragIdRef.current = "goal:" + g.id;
                                  }}
                                  onDragEnd={endDrag}
                                >
                                  <div className="goal-head">
                                    <span className="goal-name">{g.name}</span>
                                    <span className="goal-nums">
                                      {met && "✓ "}
                                      {fmtMin(g.loggedMin) || "0m"} / {fmtMin(g.goalMin)}
                                    </span>
                                  </div>
                                  <div className="goal-bar">
                                    <span style={{ width: `${pctv}%` }} />
                                  </div>
                                  <div className="goal-hint">Arrastra a un día para un bloque</div>
                                </div>
                              );
                            })}
                            {sortedPool.map((t) => (
                              <div
                                key={t.id}
                                className="pool-drag"
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.setData("text/plain", t.id);
                                  e.dataTransfer.effectAllowed = "move";
                                  dragIdRef.current = t.id;
                                }}
                                onDragEnd={endDrag}
                              >
                                {renderCard(t)}
                              </div>
                            ))}
                            {habitPool.map((h) => (
                              <div
                                key={h.id}
                                className="pool-drag"
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.setData("text/plain", h.id);
                                  e.dataTransfer.effectAllowed = "move";
                                  dragIdRef.current = h.id;
                                }}
                                onDragEnd={endDrag}
                              >
                                {renderHabit(h)}
                              </div>
                            ))}
                          </div>
                        )}
                        <p className="hint">
                          Arrastra una tarea o hábito a un día para agendarlo, o tócalo.
                        </p>
                      </>
                    );
                  })()}
                  </div>

                  <div className="plan-right">
                  <div className="seg">
                    <button
                      className={planWeek === "this" ? "seg-on" : ""}
                      onClick={() => {
                        setPlanWeek("this");
                        loadPlan("this");
                      }}
                    >
                      <CalIcon />
                      Esta semana
                    </button>
                    <button
                      className={planWeek === "next" ? "seg-on" : ""}
                      onClick={() => {
                        setPlanWeek("next");
                        loadPlan("next");
                      }}
                    >
                      <CalIcon />
                      La próxima semana
                    </button>
                  </div>

                  <div className="plan-balance">
                  <div className="balance">
                    {stats.map((s) => {
                      const m = val(s);
                      const total = m.pend + m.done;
                      const h = total ? Math.max(12, Math.round((total / max) * 100)) : 0;
                      return (
                        <button
                          key={s.iso}
                          className={`bal-day ${s.iso === planData.today ? "bal-today" : ""} ${
                            s.iso === sel ? "bal-sel" : ""
                          }`}
                          onClick={() => setSelDay(s.iso)}
                        >
                          <span className="bal-dow">{dowLetter(s.iso)}</span>
                          <span className="bal-num">{Number(s.iso.slice(8, 10))}</span>
                          <span className="bal-bar">
                            <span className="bal-fill" style={{ height: `${h}%` }}>
                              {m.pend > 0 && (
                                <i className="bal-pend" style={{ flexGrow: m.pend }} />
                              )}
                              {m.done > 0 && (
                                <i className="bal-done" style={{ flexGrow: m.done }} />
                              )}
                            </span>
                          </span>
                          <span className="bal-count">
                            {useMins
                              ? s.pendMins
                                ? fmtMin(s.pendMins)
                                : s.doneMins
                                ? "✓"
                                : "—"
                              : s.pendCount || (s.doneCount ? "✓" : "—")}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  </div>

                  <div className="plan-agenda">
                  <div className="agenda-dayhead">
                    <h3 className="agenda-daytitle serif">{fullDayES(sel)}</h3>
                    <div className="agenda-daynav">
                      <button
                        className="daynav-btn"
                        aria-label="Día anterior"
                        disabled={selIdx <= 0}
                        onClick={() =>
                          selIdx > 0 && setSelDay(planData.weekDays[selIdx - 1])
                        }
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M15 6l-6 6 6 6" />
                        </svg>
                      </button>
                      <button className="daynav-today" onClick={() => setSelDay(planData.today)}>
                        Hoy
                      </button>
                      <button
                        className="daynav-btn"
                        aria-label="Día siguiente"
                        disabled={selIdx >= planData.weekDays.length - 1}
                        onClick={() =>
                          selIdx < planData.weekDays.length - 1 &&
                          setSelDay(planData.weekDays[selIdx + 1])
                        }
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M9 6l6 6-6 6" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  <div className="agenda">
                    {planData.weekDays.map((iso) => {
                      const dayTasks = planData.week
                        .filter((t) => (t.date ?? "").slice(0, 10) === iso)
                        .sort((a, b) => {
                          const ad = a.status === "Done" ? 1 : 0;
                          const bd = b.status === "Done" ? 1 : 0;
                          if (ad !== bd) return ad - bd;
                          return (a.date ?? "").localeCompare(b.date ?? "");
                        });
                      const dayEvs = eventsForDay(weekEvents, iso);
                      const dayHabits = (planData.weekHabits ?? []).filter(
                        (h) => (h.planned ?? "").slice(0, 10) === iso
                      );
                      const isToday = iso === planData.today;
                      const isSel = iso === sel;
                      const dayCount = dayTasks.length + dayEvs.length + dayHabits.length;
                      return (
                        <div
                          key={iso}
                          className={`agenda-day ${isToday ? "agenda-now" : ""} ${
                            isSel ? "agenda-sel" : ""
                          } ${dragOverDay === iso ? "drag-over" : ""}`}
                          onDragOver={(e) => {
                            if (!dragIdRef.current) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (dragOverDay !== iso) {
                              setDragOverDay(iso);
                              setDragOverPool(false);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const id = e.dataTransfer.getData("text/plain");
                            endDrag();
                            // Dragging an hours-habit goal card creates a block.
                            if (id.startsWith("goal:")) {
                              createBlock(id.slice(5), iso);
                              return;
                            }
                            const task =
                              planData.pool.find((x) => x.id === id) ??
                              planData.week.find((x) => x.id === id);
                            const hab = (planData.weekHabits ?? []).find((x) => x.id === id);
                            if (task && (task.date ?? "").slice(0, 10) !== iso) {
                              assignTaskToDay(task, iso);
                            } else if (hab && (hab.planned ?? "").slice(0, 10) !== iso) {
                              saveHabitDay(hab, iso);
                            }
                          }}
                        >
                          <div className="agenda-head" onClick={() => setSelDay(iso)}>
                            <span className="agenda-dow">{shortDayES(iso)}</span>
                            {isToday && <span className="agenda-today">Hoy</span>}
                            {dayCount > 0 && <span className="agenda-n">{dayCount}</span>}
                          </div>
                          {dayEvs.map((ev) => (
                            <div
                              key={ev.id}
                              className={`cal-event ${ev.allDay ? "allday" : ""}`}
                              onClick={() => openEventSheet(ev)}
                            >
                              <div className="agenda-item-head">
                                <CalGlyph />
                                <span className="agenda-title">{ev.title}</span>
                              </div>
                              {!ev.allDay && clockLocal(ev.start) && (
                                <span className="agenda-time">
                                  {clockLocal(ev.start)}
                                  {clockLocal(ev.end) ? ` – ${clockLocal(ev.end)}` : ""}
                                </span>
                              )}
                            </div>
                          ))}
                          {dayCount === 0 ? (
                            <div className="agenda-empty">
                              <Sprout />
                              Libre
                            </div>
                          ) : (
                            <>
                              {dayTasks.map((t) => {
                                const start = clockES(t.date ?? "");
                                const end =
                                  hasTime(t.date) && t.estMin
                                    ? clockPlusES(t.date ?? "", t.estMin)
                                    : "";
                                return (
                                  <div
                                    key={t.id}
                                    className={`agenda-item ${t.status === "Done" ? "done" : ""}`}
                                    draggable
                                    onDragStart={(e) => {
                                      e.dataTransfer.setData("text/plain", t.id);
                                      e.dataTransfer.effectAllowed = "move";
                                      dragIdRef.current = t.id;
                                    }}
                                    onDragEnd={endDrag}
                                    onClick={() => openTaskSheet(t)}
                                  >
                                    <div className="agenda-item-head">
                                      <Sprout />
                                      <span className="agenda-title">{t.title}</span>
                                    </div>
                                    {start && (
                                      <span className="agenda-time">
                                        {start}
                                        {end ? ` – ${end}` : ""}
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                              {dayHabits.map((h) => (
                                <div
                                  key={h.id}
                                  className={`agenda-item agenda-habit ${h.done ? "done" : ""}`}
                                  draggable
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData("text/plain", h.id);
                                    e.dataTransfer.effectAllowed = "move";
                                    dragIdRef.current = h.id;
                                  }}
                                  onDragEnd={endDrag}
                                  onClick={() => openHabitSheet(h)}
                                >
                                  <div className="agenda-item-head">
                                    <span
                                      className="habit-check"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleHabit(h);
                                      }}
                                    >
                                      <CheckMark />
                                    </span>
                                    <span className="agenda-title">{h.title}</span>
                                  </div>
                                  {h.estMin ? (
                                    <span className="agenda-time">{fmtMin(h.estMin)}</span>
                                  ) : null}
                                </div>
                              ))}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  </div>
                  </div>
                </>
              );
            })()
          ) : null}
          </div>
        </section>
      )}

      {view === "dia" && (() => {
        const toMin = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
        const fmtClock = (min: number) => {
          const d = new Date(Date.UTC(2000, 0, 1, Math.floor(min / 60), min % 60));
          return new Intl.DateTimeFormat("es-ES", {
            hour: "numeric", minute: "2-digit", timeZone: "UTC",
          }).format(d);
        };
        // Fallback duration (min) for habits with no "Tiempo estimado", so they
        // still take a visible slot when sequenced.
        const H_FALLBACK = 15;
        // Effective duration: the real tracked time once it's set, else the
        // estimate. The timeline (sequencing, block end, overlaps, chip) uses it.
        const effDur = (x: { realMin: number | null; estMin: number | null }) =>
          x.realMin ?? x.estMin;
        // A habit's "Fecha planeada" lands on the viewed day with a clock time.
        const plannedHere = (h: Habit) =>
          !!h.planned && h.planned.includes("T") && etDayOf(h.planned) === data.date;

        const isDailyC = (c: string | null) => (c ?? "").toLowerCase() === "daily";
        const dayHabits = data.habits;
        // "Check-only" habits (estimated time = 0) are a yes/no for the day, not a
        // timed block — they live in a strip above the grid, not on the timeline.
        const isCheckOnly = (h: Habit) => h.estMin === 0;
        const checkOnlyHabits = dayHabits
          .filter(isCheckOnly)
          .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));
        const timedHabits = dayHabits.filter((h) => !isCheckOnly(h));
        const dailyH = timedHabits.filter((h) => isDailyC(h.cadence));
        const otherH = timedHabits.filter((h) => !isDailyC(h.cadence));
        const plannedDay = (h: Habit) => (h.planned ?? "").slice(0, 10);
        const otherTimed = otherH.filter(plannedHere);
        // "Sin hora" shows non-daily, not-done habits that are either unassigned
        // or assigned to THIS day (so one assigned to another day only shows
        // there). Done habits drop out — no need to still plan them.
        const otherUntimed = otherH
          .filter(
            (h) =>
              !plannedHere(h) &&
              !h.done &&
              (plannedDay(h) === "" || plannedDay(h) === data.date)
          )
          .sort(byCadence);

        // Daily habits sit on the timeline, sequenced within their daypart
        // (morning/afternoon/night) from the daypart's base time, using their
        // duration — unless one has an explicit planned time, which pins it.
        const base: Record<string, number> = {
          morning: toMin(guides.am), afternoon: toMin(guides.noon), night: toMin(guides.pm),
        };
        type Placed = { h: Habit; min: number; endMin: number };
        const placedDaily: Placed[] = [];
        (["morning", "afternoon", "night"] as const).forEach((k) => {
          const grp = dailyH
            .filter((h) => (h.timeOfDay ?? "morning") === k)
            .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));
          let cursor = base[k];
          for (const h of grp) {
            const start = plannedHere(h) ? toMin(timeHHMM_ET(h.planned!)) : cursor;
            const dur = effDur(h) ?? H_FALLBACK;
            placedDaily.push({ h, min: start, endMin: start + dur });
            cursor = Math.max(cursor, start) + dur;
          }
        });

        const untimed = data.tasks.filter((t) => !hasTime(t.date));
        const dayEvs = dayEvents.filter((e) =>
          e.allDay
            ? data.date >= e.start.slice(0, 10) && data.date < e.end.slice(0, 10)
            : dayOfLocal(e.start) === data.date
        );
        const allDayEvs = dayEvs.filter((e) => e.allDay);
        const timedEvs = dayEvs.filter((e) => !e.allDay);

        type Ev =
          | { kind: "task"; id: string; t: Task; min: number; endMin: number }
          | { kind: "cal"; id: string; ev: CalEvent; min: number }
          | { kind: "habit"; id: string; h: Habit; min: number; endMin: number };
        const events: Ev[] = [
          ...data.tasks.filter((t) => hasTime(t.date)).map((t) => {
            const min = toMin(timeHHMM_ET(t.date!));
            return { kind: "task" as const, id: t.id, t, min, endMin: min + (effDur(t) ?? 0) };
          }),
          ...timedEvs.map((e) => ({
            kind: "cal" as const, id: "cal-" + e.id, ev: e, min: toMin(timeHHMM_local(e.start)),
          })),
          ...placedDaily.map((p) => ({
            kind: "habit" as const, id: p.h.id, h: p.h, min: p.min, endMin: p.endMin,
          })),
          ...otherTimed.map((h) => {
            const min = toMin(timeHHMM_ET(h.planned!));
            return { kind: "habit" as const, id: h.id, h, min, endMin: min + (effDur(h) ?? H_FALLBACK) };
          }),
        ];
        // Everything in order by time; on a tie, habits lead (routines frame the slot).
        events.sort((a, b) => a.min - b.min || (a.kind === "habit" ? -1 : 1));
        // An item "se solapa" when its duration runs past the next event's start.
        const overlaps = new Set<string>();
        events.forEach((e, i) => {
          const next = events[i + 1];
          const end = e.kind === "cal" ? undefined : e.endMin;
          const hasDur =
            e.kind === "task"
              ? effDur(e.t) != null
              : e.kind === "habit"
              ? effDur(e.h) != null
              : false;
          if (hasDur && end != null && next && end > next.min) overlaps.add(e.id);
        });

        // Unified geometry for the hour grid. Cal events get a real end (clamped
        // to midnight if they cross it); tasks/habits use their duration.
        type GBlock = {
          key: string;
          kind: "cal" | "task" | "habit";
          id: string;
          startMin: number;
          endMin: number;
          durMin: number;
          title: string;
          sub: string;
          color: string;
          done: boolean;
          checkable: boolean;
          overlap: boolean;
          raw: any;
        };
        const blocks: GBlock[] = events.map((e): GBlock => {
          if (e.kind === "cal") {
            const sMin = toMin(timeHHMM_local(e.ev.start));
            let eMin = toMin(timeHHMM_local(e.ev.end));
            const crosses = dayOfLocal(e.ev.end) !== dayOfLocal(e.ev.start);
            if (crosses || eMin <= sMin) eMin = DAY_MIN;
            const endLbl = clockLocal(e.ev.end);
            return {
              key: e.id, kind: "cal", id: e.ev.id,
              startMin: sMin, endMin: eMin, durMin: Math.max(1, eMin - sMin),
              title: e.ev.title,
              sub: clockLocal(e.ev.start) + (endLbl ? " – " + endLbl : ""),
              color: "cal", done: false, checkable: false, overlap: false, raw: e.ev,
            };
          }
          if (e.kind === "habit") {
            const dur = effDur(e.h) ?? H_FALLBACK;
            return {
              key: e.id, kind: "habit", id: e.h.id,
              startMin: e.min, endMin: e.min + dur, durMin: dur,
              title: e.h.title, sub: fmtClock(e.min),
              color: isDailyC(e.h.cadence) ? "habit" : "nondaily",
              done: e.h.done, checkable: true, overlap: overlaps.has(e.id), raw: e.h,
            };
          }
          const dur = effDur(e.t) ?? 0;
          return {
            key: e.id, kind: "task", id: e.t.id,
            startMin: e.min, endMin: e.min + dur, durMin: Math.max(dur, GRID_SNAP_MIN),
            title: e.t.title, sub: fmtClock(e.min),
            color: "task", done: e.t.status === "Done",
            checkable: false, overlap: overlaps.has(e.id), raw: e.t,
          };
        });
        const lanes = layoutLanes(
          blocks.map((b) => ({ id: b.key, startMin: b.startMin, endMin: b.endMin }))
        );
        const isToday = data.today === data.date;
        const nowMinLocal = (() => {
          const p = new Intl.DateTimeFormat("en-GB", {
            hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ,
          }).formatToParts(new Date());
          return (
            +(p.find((x) => x.type === "hour")?.value ?? "0") * 60 +
            +(p.find((x) => x.type === "minute")?.value ?? "0")
          );
        })();
        const GUTTER = 52;
        const RIGHTPAD = 8;

        // Drop an untimed task or habit onto a daypart to give it that base time.
        const dropOnDaypart = (id: string, k: "am" | "noon" | "pm") => {
          const hhmm = guides[k];
          const task = data.tasks.find((x) => x.id === id);
          if (task) { saveTime(task, hhmm); return; }
          const hab = data.habits.find((x) => x.id === id);
          if (hab) saveHabitTime(hab, hhmm);
        };
        // Drop a "Sin hora" card at an exact grid position → that clock time.
        const assignFromPool = (id: string, hhmm: string) => {
          if (!id) return;
          if (id.startsWith("goal:")) { createBlock(id.slice(5), data.date); return; }
          const task = data.tasks.find((x) => x.id === id);
          if (task) { saveTime(task, hhmm); return; }
          const hab = data.habits.find((x) => x.id === id);
          if (hab) saveHabitTime(hab, hhmm);
        };
        const gridDropMinutes = (clientY: number): number => {
          const inner = gridInnerRef.current;
          const y = inner ? clientY - inner.getBoundingClientRect().top : 0;
          return snapMin(pxToMin(y));
        };

        return (
          <section className="section" style={{ marginTop: 22 }}>
            <div className="section-head">
              <h2 className="section-title serif">Planea tu día</h2>
              <div className="agenda-daynav">
                <button
                  className="daynav-btn"
                  aria-label="Día anterior"
                  onClick={() => load(addDaysISO(data.date, -1))}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M15 6l-6 6 6 6" />
                  </svg>
                </button>
                <button className="daynav-today" onClick={() => load(data.today)}>
                  Hoy
                </button>
                <button
                  className="daynav-btn"
                  aria-label="Día siguiente"
                  onClick={() => load(addDaysISO(data.date, 1))}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="week">
              {weekDays(data.date).map((d, i) => {
                const sel = data.date === d.iso;
                const now = data.today === d.iso;
                return (
                  <div
                    key={i}
                    className={`day ${sel ? "sel" : ""} ${now ? "now" : ""}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (!sel) load(d.iso);
                    }}
                  >
                    <div className="dow">{d.dow}</div>
                    <div className="dnum">{d.num}</div>
                  </div>
                );
              })}
            </div>

            <div
              className="day-cols"
              onDragOver={() => {
                if (dragIdRef.current && !dayDragging) setDayDragging(true);
              }}
            >
            <div className="day-pool">
              <h3 className="bucket-title" style={{ margin: 0 }}>
                Sin hora
              </h3>
              {untimed.length === 0 && otherUntimed.length === 0 ? (
                <div className="empty">Todo tiene hora ✦</div>
              ) : (
                <div className="list">
                  {untimed.map((t) => (
                    <div
                      key={t.id}
                      className="pool-drag"
                      draggable
                      onDragStart={(ev) => {
                        ev.dataTransfer.setData("text/plain", t.id);
                        ev.dataTransfer.effectAllowed = "move";
                        dragIdRef.current = t.id;
                      }}
                      onDragEnd={endDrag}
                    >
                      {renderCard(t)}
                    </div>
                  ))}
                  {otherUntimed.map((h) => (
                    <div
                      key={h.id}
                      className="pool-drag"
                      draggable
                      onDragStart={(ev) => {
                        ev.dataTransfer.setData("text/plain", h.id);
                        ev.dataTransfer.effectAllowed = "move";
                        dragIdRef.current = h.id;
                      }}
                      onDragEnd={endDrag}
                    >
                      {renderHabit(h)}
                    </div>
                  ))}
                </div>
              )}
              <p className="hint">
                Arrástralas a la hora exacta en la grilla, o a una franja (mañana · tarde ·
                noche) para la hora base. Los hábitos no-diarios (Gimnasio, Job Hunting…)
                viven aquí hasta que les des un momento.
              </p>
            </div>

            <div className="day-flow-col">
            {allDayEvs.length > 0 && (
              <div className="allday-row">
                {allDayEvs.map((ev) => (
                  <button
                    key={ev.id}
                    className="allday-chip"
                    onClick={() => openEventSheet(ev)}
                  >
                    <CalGlyph />
                    {ev.title}
                  </button>
                ))}
              </div>
            )}

            {checkOnlyHabits.length > 0 && (
              <div className="checkonly-row">
                {checkOnlyHabits.map((h) => (
                  <button
                    key={h.id}
                    className={`checkonly-chip ${h.done ? "done" : ""}`}
                    onClick={() => openHabitSheet(h)}
                  >
                    <span
                      className="checkonly-box"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleHabit(h);
                      }}
                    >
                      <CheckMark />
                    </span>
                    <span className="checkonly-title">{h.title}</span>
                  </button>
                ))}
              </div>
            )}

            {/* ephemeral daypart drop zones — only while dragging */}
            {dayDragging && (
              <div className="daypart-zones">
                {([["am", "☀", "Mañana"], ["noon", "✦", "Tarde"], ["pm", "☾", "Noche"]] as const).map(
                  ([k, ico, label]) => (
                    <div
                      key={k}
                      className={`daypart-zone ${dragOverDay === k ? "drag-over" : ""}`}
                      onDragOver={(ev) => {
                        if (!dragIdRef.current) return;
                        ev.preventDefault();
                        ev.dataTransfer.dropEffect = "move";
                        if (dragOverDay !== k) setDragOverDay(k);
                      }}
                      onDrop={(ev) => {
                        ev.preventDefault();
                        const id = ev.dataTransfer.getData("text/plain");
                        endDrag();
                        dropOnDaypart(id, k);
                      }}
                    >
                      <span className="daypart-ico">{ico}</span>
                      {label}
                      <span className="daypart-zone-time">{guides[k]}</span>
                    </div>
                  )
                )}
              </div>
            )}

            <div
              className="daygrid"
              ref={gridRef}
              onDragOver={(e) => {
                if (!dragIdRef.current) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setGridDropMin(gridDropMinutes(e.clientY));
              }}
              onDragLeave={(e) => {
                if (e.target === e.currentTarget) setGridDropMin(null);
              }}
              onDrop={(e) => {
                if (!dragIdRef.current) return;
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain") || dragIdRef.current || "";
                const hhmm = minToHHMM(gridDropMinutes(e.clientY));
                setGridDropMin(null);
                endDrag();
                assignFromPool(id, hhmm);
              }}
            >
              <div
                className="daygrid-inner"
                ref={gridInnerRef}
                style={{ height: minToPx(DAY_MIN) }}
              >
                {Array.from({ length: 25 }, (_, h) => (
                  <div className="hourline" key={h} style={{ top: minToPx(h * 60) }}>
                    <span className="hourlabel">
                      {h === 0 || h === 24 ? "" : hourLabel(h)}
                    </span>
                  </div>
                ))}

                {isToday && (
                  <div className="nowline" style={{ top: minToPx(nowMinLocal) }}>
                    <span className="nowdot" />
                  </div>
                )}

                {gridDropMin != null && (
                  <div className="drop-indicator" style={{ top: minToPx(gridDropMin) }}>
                    <span className="drop-indicator-time">{minToHHMM(gridDropMin)}</span>
                  </div>
                )}

                {blocks.map((b) => {
                  const ln = lanes[b.key] ?? { lane: 0, cols: 1 };
                  const dragging = gdrag?.id === b.key;
                  const top = dragging ? gdrag!.topPx : minToPx(b.startMin);
                  const height = Math.max(GRID_MIN_BLOCK, minToPx(b.durMin)) - 2;
                  const left = `calc(${GUTTER}px + (100% - ${GUTTER + RIGHTPAD}px) * ${
                    ln.lane / ln.cols
                  })`;
                  const width = `calc((100% - ${GUTTER + RIGHTPAD}px) / ${ln.cols} - 4px)`;
                  const badge = dragging
                    ? minToHHMM(snapMin(pxToMin(gdrag!.topPx)))
                    : null;
                  return (
                    <div
                      key={b.key}
                      className={`gblock gblock--${b.color} ${b.done ? "done" : ""} ${
                        b.overlap ? "overlap" : ""
                      } ${dragging ? "dragging" : ""}`}
                      style={{ top, height, left, width }}
                      onPointerDown={(e) =>
                        startGridPointer(e, {
                          key: b.key,
                          kind: b.kind,
                          id: b.id,
                          startMin: b.startMin,
                          durMin: b.durMin,
                          raw: b.raw,
                        })
                      }
                      onClick={() => {
                        if (gJustDragged.current) {
                          gJustDragged.current = false;
                          return;
                        }
                        if (b.kind === "cal") openEventSheet(b.raw as CalEvent);
                        else if (b.kind === "habit") openHabitSheet(b.raw as Habit);
                        else openTaskSheet(b.raw as Task);
                      }}
                    >
                      {b.checkable && (
                        <span
                          className="gcheck"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleHabit(b.raw as Habit);
                          }}
                        >
                          <CheckMark />
                        </span>
                      )}
                      {!b.checkable && b.kind === "cal" && <CalGlyph />}
                      {!b.checkable && b.kind === "task" && (
                        <i className="dot" style={{ background: statusColor((b.raw as Task).status) }} />
                      )}
                      <span className="gblock-main">
                        <span className="gblock-title">{b.title}</span>
                        {height >= 32 && (
                          <span className="gblock-sub">{badge ?? b.sub}</span>
                        )}
                      </span>
                      {badge && height < 32 && <span className="gblock-badge">{badge}</span>}
                    </div>
                  );
                })}
              </div>
            </div>

            <p className="hint">
              Arrastra cualquier tarjeta para moverla de hora (en el teléfono, mantenla
              presionada y muévela). Los eventos se guardan en Google Calendar; tareas y
              hábitos en Notion. Tócala para abrir sus detalles.
            </p>
            </div>
            </div>
          </section>
        );
      })()}

      {view === "perfil" && (() => {
        const all = profileHabits ?? [];
        const active = all.filter((h) => h.active);
        const inactive = all.filter((h) => !h.active);
        const fmtDay = (iso: string) =>
          new Intl.DateTimeFormat("es-ES", {
            day: "numeric",
            month: "short",
            timeZone: "America/New_York",
          }).format(new Date(iso.length === 10 ? iso + "T12:00:00" : iso));

        // Summary: average constancia + totals across active habits.
        const withC = active.filter((h) => h.constancia != null);
        const avg = withC.length
          ? Math.round((withC.reduce((s, h) => s + (h.constancia ?? 0), 0) / withC.length) * 100)
          : null;
        const totalDone = active.reduce((s, h) => s + (h.timesDone ?? 0), 0);

        // Group a list by cadence, in a fixed order.
        const CAD_SEQ = ["Daily", "Weekly", "Monthly", "Bimonthly", "Yearly"];
        const CAD_PLURAL: Record<string, string> = {
          Daily: "Diarios",
          Weekly: "Semanales",
          Monthly: "Mensuales",
          Bimonthly: "Bimensuales",
          Yearly: "Anuales",
        };
        const groupByCadence = (list: HabitDef[]) => {
          const groups = CAD_SEQ.map((c) => ({
            key: c,
            label: CAD_PLURAL[c] ?? c,
            items: list.filter((h) => h.cadence === c),
          })).filter((g) => g.items.length);
          const rest = list.filter((h) => !CAD_SEQ.includes(h.cadence ?? ""));
          if (rest.length) groups.push({ key: "otros", label: "Otros", items: rest });
          return groups;
        };

        const renderHabit = (h: HabitDef) => {
          const tod = h.timeOfDay ? TOD_ES[h.timeOfDay] : null;
          const pct = h.constancia != null ? Math.round(h.constancia * 100) : null;
          return (
            <div key={h.id} className={`habit ${h.active ? "" : "habit-off"}`}>
              <div className="habit-head">
                <span className="habit-name">{h.name}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={h.active}
                  aria-label={h.active ? "Pausar hábito" : "Activar hábito"}
                  className={`hswitch ${h.active ? "on" : ""}`}
                  onClick={() => toggleHabitActive(h)}
                >
                  <span className="hswitch-knob" />
                </button>
              </div>
              <div className="habit-meta">
                {h.cadence && <span className="hchip">{cadenceES(h.cadence)}</span>}
                {h.target != null && h.target > 1 && (
                  <span className="hchip">meta {h.target}×</span>
                )}
                {tod && (
                  <span className="hchip">
                    {tod.ico} {tod.label}
                  </span>
                )}
                {h.estMin ? <span className="hchip">{fmtMin(h.estMin)}</span> : null}
              </div>
              {pct != null && (
                <div className="habit-barrow">
                  <div className="habit-bar">
                    <span style={{ width: pct + "%" }} />
                  </div>
                  <span className="habit-pct">{pct}%</span>
                </div>
              )}
              {(h.timesDone != null || h.lastDone) && (
                <div className="habit-foot">
                  {h.timesDone != null && (
                    <span>
                      Hecho {h.timesDone} {h.timesDone === 1 ? "vez" : "veces"}
                    </span>
                  )}
                  {h.lastDone && <span>· última: {fmtDay(h.lastDone)}</span>}
                </div>
              )}
            </div>
          );
        };

        return (
          <section className="section" style={{ marginTop: 22 }}>
            <div className="section-head">
              <h2 className="section-title serif">Mis hábitos</h2>
              <span className="count">
                {profileLoading && !profileHabits ? "…" : `${active.length} activos`}
              </span>
            </div>

            {profileLoading && !profileHabits ? (
              <div className="empty">Cargando…</div>
            ) : active.length === 0 ? (
              <div className="empty">No hay hábitos activos. ✦</div>
            ) : (
              <>
                <div className="hsummary">
                  <div>
                    <span className="hsummary-pct serif">{avg != null ? `${avg}%` : "—"}</span>
                    <span className="hsummary-label">Constancia promedio</span>
                  </div>
                  <div className="hsummary-sub">
                    <span>{active.length} activos</span>
                    <span>{totalDone} check-ins</span>
                  </div>
                </div>

                {groupByCadence(active).map((g) => (
                  <div key={g.key} className="hgroup">
                    <div className="group-label">{g.label}</div>
                    <div className="habits-list">{g.items.map(renderHabit)}</div>
                  </div>
                ))}
              </>
            )}

            {inactive.length > 0 && (
              <>
                <button
                  className="inactive-toggle"
                  onClick={() => setShowInactive((v) => !v)}
                >
                  <span>
                    {showInactive ? "Ocultar" : "Ver"} inactivos ({inactive.length})
                  </span>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`chev ${showInactive ? "open" : ""}`}
                  >
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                {showInactive && (
                  <div className="habits-list">{inactive.map(renderHabit)}</div>
                )}
              </>
            )}
          </section>
        );
      })()}

      {view === "viajes" && <ViajesView key={viajesKey} />}

      {/* add task / event / habit */}
      {(view === "dia" || view === "planear") && fabOpen && (
        <>
          <div className="fab-scrim" onClick={() => setFabOpen(false)} />
          <div className="fab-menu">
            <button
              className="fab-opt"
              onClick={() => {
                setFabOpen(false);
                setSheet("add");
              }}
            >
              <span className="fab-opt-ico">✓</span>
              Nueva tarea
            </button>
            <button className="fab-opt" onClick={() => openNewEvent()}>
              <span className="fab-opt-ico cal">
                <CalGlyph />
              </span>
              Nuevo evento
            </button>
          </div>
        </>
      )}
      <button
        className={`fab ${fabOpen ? "fab-x" : ""}`}
        aria-label={
          view === "perfil"
            ? "Añadir hábito"
            : view === "dia" || view === "planear"
            ? "Añadir"
            : "Añadir tarea"
        }
        onClick={() => {
          if (view === "perfil") openAddHabit();
          else if (view === "dia" || view === "planear") setFabOpen((v) => !v);
          else setSheet("add");
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>

      {skipUndo && (
        <div className="snackbar" role="status">
          <span>Quitado de hoy · no cuenta como no hecho</span>
          <button className="snackbar-undo" onClick={undoSkip}>
            Deshacer
          </button>
        </div>
      )}

      <BottomNav view={view} onNav={onNav} />

      {/* sheets */}
      {sheet && (
        <div
          className="sheet-backdrop"
          onClick={closeSheet}
          style={kbInset ? { paddingBottom: kbInset } : undefined}
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="grabber" />
            {sheet === "habits" && (
              <>
                <h3 className="sheet-title serif">
                  {isToday ? "Hábitos de hoy" : `Hábitos · ${dayLabelES(data.date)}`}
                </h3>
                <p className="sheet-sub">
                  {habitsDone} de {habitsTotal} ✦ cada gota cuenta
                </p>
                {dailyHabits.length === 0 && otherHabits.length === 0 ? (
                  <div className="empty">No hay hábitos para hoy.</div>
                ) : (
                  <>
                    {dailyHabits.length > 0 && (
                      <div className="list">{dailyHabits.map(renderHabit)}</div>
                    )}
                    {otherHabits.length > 0 && (
                      <>
                        <div className="sheet-divider">
                          <span>Puedes hacerlos hoy · opcional</span>
                        </div>
                        <div className="list">{otherHabits.map(renderHabit)}</div>
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {sheet === "add" && (
              <>
                <h3 className="sheet-title serif">Nueva tarea</h3>
                <p className="sheet-sub">
                  {view === "planear"
                    ? `Se agrega a '${planWeek === "next" ? "Próxima semana" : "Esta semana"}' por repartir.`
                    : view === "semana"
                    ? "Se agrega a 'Esta semana' (sin fecha)."
                    : `Se agrega a ${isToday ? "hoy" : dayLabelES(data.date)} en tu Notion.`}
                </p>
                <form className="sheet-form" onSubmit={addTask}>
                  <input
                    autoFocus
                    placeholder="¿Qué quieres hacer?"
                    value={newTask}
                    onChange={(e) => setNewTask(e.target.value)}
                  />
                  <button className="btn" type="submit" disabled={adding || !newTask.trim()}>
                    {adding ? "Guardando…" : "Añadir tarea"}
                  </button>
                </form>
              </>
            )}
            {sheet === "addhabit" && (
              <>
                <h3 className="sheet-title serif">Nuevo hábito</h3>
                <p className="sheet-sub">Se agrega a tu base de hábitos en Notion (activo).</p>
                <form className="sheet-form" onSubmit={addHabit}>
                  <input
                    autoFocus
                    placeholder="¿Qué hábito quieres construir?"
                    value={nhName}
                    onChange={(e) => setNhName(e.target.value)}
                  />

                  <div className="q">
                    <div className="q-label">Cadencia</div>
                    <div className="chips">
                      {["Daily", "Weekly", "Monthly", "Bimonthly", "Yearly"].map((c) => (
                        <button
                          type="button"
                          key={c}
                          className={`chip ${nhCadence === c ? "chip-on" : ""}`}
                          onClick={() => setNhCadence(c)}
                        >
                          {cadenceES(c)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="q">
                    <div className="q-label">Meta (veces por periodo)</div>
                    <div className="chips">
                      {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                        <button
                          type="button"
                          key={n}
                          className={`chip chip-num ${nhTarget === n ? "chip-on" : ""}`}
                          onClick={() => setNhTarget(n)}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="q">
                    <div className="q-label">Momento del día (opcional)</div>
                    <div className="chips">
                      {(["morning", "afternoon", "night"] as const).map((t) => (
                        <button
                          type="button"
                          key={t}
                          className={`chip ${nhTod === t ? "chip-on" : ""}`}
                          onClick={() => setNhTod(nhTod === t ? null : t)}
                        >
                          {TOD_ES[t].ico} {TOD_ES[t].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="q">
                    <div className="q-label">Tiempo estimado (opcional)</div>
                    <div className="chips">
                      {TIME_OPTS.map((o) => (
                        <button
                          type="button"
                          key={o.v}
                          className={`chip ${nhEst === o.v ? "chip-on" : ""}`}
                          onClick={() => setNhEst(nhEst === o.v ? null : o.v)}
                        >
                          {o.l}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    className="btn"
                    type="submit"
                    disabled={addingHabit || !nhName.trim()}
                  >
                    {addingHabit ? "Guardando…" : "Añadir hábito"}
                  </button>
                </form>
              </>
            )}
            {sheet === "event" && (
              <>
                <h3 className="sheet-title serif">
                  {editEventId ? "Editar evento" : "Nuevo evento"}
                </h3>
                <p className="sheet-sub">
                  {editEventId
                    ? "Los cambios se guardan en tu Google Calendar."
                    : "Se crea en tu Google Calendar."}
                </p>
                <form className="sheet-form" onSubmit={saveEvent}>
                  <input
                    autoFocus
                    placeholder="Título del evento"
                    value={evTitle}
                    onChange={(e) => setEvTitle(e.target.value)}
                  />
                  <div className="q">
                    <div className="q-label">Día</div>
                    <input
                      type="date"
                      className="time-input"
                      value={evDay}
                      onChange={(e) => setEvDay(e.target.value)}
                    />
                  </div>
                  <div className="q">
                    <div className="chips">
                      <button
                        type="button"
                        className={`chip ${evAllDay ? "chip-on" : ""}`}
                        onClick={() => setEvAllDay((v) => !v)}
                      >
                        Todo el día
                      </button>
                    </div>
                  </div>
                  {!evAllDay && (
                    <div className="q">
                      <div className="q-label">Hora</div>
                      <div className="chips" style={{ alignItems: "center" }}>
                        <input
                          type="time"
                          className="time-input"
                          value={evStart}
                          onChange={(e) => setEvStart(e.target.value)}
                        />
                        <span style={{ color: "var(--muted)" }}>–</span>
                        <input
                          type="time"
                          className="time-input"
                          value={evEnd}
                          onChange={(e) => setEvEnd(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                  <button
                    className="btn"
                    type="submit"
                    disabled={savingEvent || !evTitle.trim() || !evDay}
                  >
                    {savingEvent
                      ? "Guardando…"
                      : editEventId
                      ? "Guardar cambios"
                      : "Crear evento"}
                  </button>
                </form>

                {editEventId && evLink && (
                  <a
                    className="btn btn-ghost"
                    href={evLink}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: "block",
                      textAlign: "center",
                      textDecoration: "none",
                      marginTop: 12,
                    }}
                  >
                    Abrir en Google Calendar ↗
                  </a>
                )}
                {editEventId &&
                  (!evConfirmDelete ? (
                    <button className="btn-text-danger" onClick={() => setEvConfirmDelete(true)}>
                      Borrar evento
                    </button>
                  ) : (
                    <div className="confirm">
                      <p className="confirm-q">¿Borrar este evento de tu calendario?</p>
                      <div className="confirm-row">
                        <button className="btn btn-ghost" onClick={() => setEvConfirmDelete(false)}>
                          Cancelar
                        </button>
                        <button className="btn btn-danger" onClick={removeEvent}>
                          Sí, borrar
                        </button>
                      </div>
                    </div>
                  ))}
              </>
            )}
            {sheet === "habit" && activeHabit && (() => {
              const live =
                (data?.habits ?? []).find((x) => x.id === activeHabit.id) ??
                (planData?.weekHabits ?? []).find((x) => x.id === activeHabit.id) ??
                activeHabit;
              const hhmm =
                live.planned && live.planned.includes("T") ? timeHHMM_ET(live.planned) : "";
              const daily = (live.cadence ?? "").toLowerCase() === "daily";
              return (
                <>
                  <h3 className="sheet-title serif">{live.title}</h3>
                  {live.cadence && (
                    <p className="hint" style={{ marginTop: 0, marginBottom: 10 }}>
                      {cadenceES(live.cadence)}
                      {live.estMin ? ` · ${fmtMin(live.estMin)}` : ""}
                    </p>
                  )}
                  <button
                    className={`btn ${live.done ? "btn-ghost" : ""}`}
                    style={{ width: "100%", marginTop: 4, marginBottom: 10 }}
                    onClick={() => toggleHabit(live)}
                  >
                    {live.done ? "Marcar como no hecho" : "Marcar como hecho ✓"}
                  </button>
                  <div className="q">
                    <div className="q-label">Hora</div>
                    <div className="chips" style={{ alignItems: "center" }}>
                      <input
                        type="time"
                        className="time-input"
                        value={hhmm}
                        onChange={(e) =>
                          saveHabitTime(live, e.target.value ? e.target.value : null)
                        }
                      />
                      {hhmm && (
                        <button className="chip" onClick={() => saveHabitTime(live, null)}>
                          Quitar hora
                        </button>
                      )}
                    </div>
                  </div>
                  <RealTimeEditor kind="habit" live={live} editableEst />
                  <p className="hint">
                    {live.weeklyHours
                      ? "Bloque de un hábito por horas; el tiempo real suma a tu meta de la semana."
                      : daily
                      ? "Si no le das hora propia, se acomoda solo en su franja usando su duración."
                      : "Dale una hora para verlo en tu día; si no, vive en “Sin hora”."}
                  </p>
                  {live.weeklyHours ? (
                    <button className="btn-text-danger" onClick={() => removeBlock(live.id)}>
                      Borrar bloque
                    </button>
                  ) : daily && !confirmSkip ? (
                    <button
                      className="btn btn-ghost"
                      style={{ width: "100%", marginTop: 4 }}
                      onClick={() => setConfirmSkip(true)}
                    >
                      No aplica hoy · quitar del día
                    </button>
                  ) : daily && confirmSkip ? (
                    <div className="confirm">
                      <p className="confirm-q">
                        ¿Quitar “{live.title}” de este día? No cuenta como no hecho —
                        solo como que hoy no tocaba. (Vuelve sola mañana.)
                      </p>
                      <div className="confirm-row">
                        <button className="btn btn-ghost" onClick={() => setConfirmSkip(false)}>
                          Cancelar
                        </button>
                        <button className="btn" onClick={() => skipHabitToday(live)}>
                          Sí, quitar
                        </button>
                      </div>
                    </div>
                  ) : null}
                </>
              );
            })()}
            {sheet === "task" && activeTask && (() => {
              const live =
                (data?.tasks ?? []).find((x) => x.id === activeTask.id) ??
                (weekTasks ?? []).find((x) => x.id === activeTask.id) ??
                (planData?.pool ?? []).find((x) => x.id === activeTask.id) ??
                (planData?.week ?? []).find((x) => x.id === activeTask.id) ??
                activeTask;
              const done = live.status === "Done";
              const sug = suggestPriority(live);
              const showSug = sug && sug !== live.priority;
              const days = data ? weekBounds(data.today).days : [];
              return (
                <>
                  <h3 className="sheet-title serif">{live.title}</h3>

                  <button
                    className={`btn ${done ? "btn-ghost" : ""}`}
                    style={{ width: "100%", marginTop: 4, marginBottom: 6 }}
                    onClick={() => setStatus(live, done ? "Not started" : "Done")}
                  >
                    {done ? "Marcar como no hecha" : "Marcar como hecha ✓"}
                  </button>

                  <RealTimeEditor kind="task" live={live} />

                  <div className="q">
                    <div className="q-label">Estado</div>
                    <div className="chips">
                      {STATUS_OPTIONS.map((s) => (
                        <button
                          key={s}
                          className={`chip ${live.status === s ? "chip-on" : ""}`}
                          onClick={() => setStatus(live, s)}
                        >
                          {statusES(s)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sheet-divider">
                    <span>Puntuar</span>
                  </div>

                  <div className="q">
                    <div className="q-label">Importancia</div>
                    <div className="chips">
                      {IMPORTANCE_OPTS.map((o) => (
                        <button
                          key={o.v}
                          className={`chip ${live.importance === o.v ? "chip-on" : ""}`}
                          onClick={() =>
                            setField(live, { importance: live.importance === o.v ? null : o.v })
                          }
                        >
                          {o.l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="q">
                    <div className="q-label">Impacto</div>
                    <div className="chips">
                      {SCALE.map((n) => (
                        <button
                          key={n}
                          className={`chip chip-num ${live.impact === n ? "chip-on" : ""}`}
                          onClick={() => setField(live, { impact: live.impact === n ? null : n })}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="q">
                    <div className="q-label">Esfuerzo</div>
                    <div className="chips">
                      {SCALE.map((n) => (
                        <button
                          key={n}
                          className={`chip chip-num ${live.effort === n ? "chip-on" : ""}`}
                          onClick={() => setField(live, { effort: live.effort === n ? null : n })}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="q">
                    <div className="q-label">Tiempo estimado</div>
                    <div className="chips">
                      {TIME_OPTS.map((o) => (
                        <button
                          key={o.v}
                          className={`chip ${live.estMin === o.v ? "chip-on" : ""}`}
                          onClick={() => setField(live, { estMin: live.estMin === o.v ? null : o.v })}
                        >
                          {o.l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="q">
                    <div className="q-head">
                      <div className="q-label">Prioridad</div>
                      {showSug && (
                        <button
                          className="suggest-pill"
                          onClick={() => setField(live, { priority: sug })}
                        >
                          ✦ Sugerida: {prioES(sug!)}
                        </button>
                      )}
                    </div>
                    <div className="chips">
                      {PRIORITY_OPTS.map((o) => (
                        <button
                          key={o.v}
                          className={`chip ${live.priority === o.v ? "chip-on" : ""} ${
                            sug === o.v && live.priority !== o.v ? "chip-suggested" : ""
                          }`}
                          onClick={() =>
                            setField(live, { priority: live.priority === o.v ? null : o.v })
                          }
                        >
                          {o.l}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sheet-divider">
                    <span>Agendar</span>
                  </div>

                  <div className="q">
                    <div className="q-label">Día</div>
                    <div className="assign-days">
                      {days.map((iso) => {
                        const sel = (live.date ?? "").slice(0, 10) === iso;
                        return (
                          <button
                            key={iso}
                            className={`btn assign-day ${sel ? "" : "btn-ghost"}`}
                            onClick={() => assignTaskToDay(live, iso)}
                          >
                            <span>
                              {shortDayES(iso)}
                              {iso === data!.today ? " · hoy" : ""}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="q">
                    <div className="q-label">Hora de inicio</div>
                    <div className="chips" style={{ alignItems: "center" }}>
                      <input
                        type="time"
                        className="time-input"
                        value={hasTime(live.date) ? timeHHMM_ET(live.date!) : ""}
                        onChange={(e) => saveTime(live, e.target.value ? e.target.value : null)}
                      />
                      {hasTime(live.date) && (
                        <button className="chip" onClick={() => saveTime(live, null)}>
                          Quitar hora
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="sheet-divider">
                    <span>Mover</span>
                  </div>
                  <div className="chips">
                    {BUCKETS.map((b) => (
                      <button
                        key={b.key}
                        className={`chip ${live.plan === b.key ? "chip-on" : ""}`}
                        onClick={() => moveTask(live, b.key)}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>

                  {taskDetail?.url && (
                    <a
                      className="btn btn-ghost"
                      href={taskDetail.url}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: "block",
                        textAlign: "center",
                        textDecoration: "none",
                        marginTop: 16,
                      }}
                    >
                      Abrir en Notion ↗
                    </a>
                  )}

                  {!confirmDelete ? (
                    <button className="btn-text-danger" onClick={() => setConfirmDelete(true)}>
                      Borrar tarea
                    </button>
                  ) : (
                    <div className="confirm">
                      <p className="confirm-q">
                        ¿Borrar esta tarea? Se mueve a la papelera de Notion.
                      </p>
                      <div className="confirm-row">
                        <button className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
                          Cancelar
                        </button>
                        <button className="btn btn-danger" onClick={() => removeTask(live)}>
                          Sí, borrar
                        </button>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
            {sheet === "soon" && (
              <div className="soon">
                <span className="big">🌱</span>
                <strong>{soonLabel}</strong>
                <p>Próximamente. Lo construimos en la siguiente versión.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- header ---------- */
function Header({
  onProfile,
  onRefresh,
  refreshing,
}: {
  onProfile: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  return (
    <header className="head">
      <div>
        <p className="kicker">Mi día</p>
        <h1 className="hello serif">
          Hola, {NAME} <Heart />
        </h1>
        <p className="subtitle">Pequeños pasos, grandes cambios.</p>
      </div>
      <div className="head-actions">
        {onRefresh && (
          <button
            className={`refresh-btn ${refreshing ? "spinning" : ""}`}
            aria-label="Actualizar"
            onClick={onRefresh}
          >
            <RefreshIcon />
          </button>
        )}
        <button className="avatar" aria-label="Perfil" onClick={onProfile}>
          <Leaf />
        </button>
      </div>
    </header>
  );
}

/* ---------- bottom nav ---------- */
function BottomNav({
  view,
  onNav,
}: {
  view: string;
  onNav: (tab: string) => void;
}) {
  const sw = { strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <nav className="nav">
      <div className="nav-inner">
        <button
          className={`tab ${view === "hoy" ? "active" : ""}`}
          onClick={() => onNav("hoy")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...sw}>
            <path d="M4 11l8-6 8 6" />
            <path d="M6 10v9h12v-9" />
          </svg>
          Hoy
        </button>
        <button
          className={`tab ${view === "dia" ? "active" : ""}`}
          onClick={() => onNav("dia")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...sw}>
            <circle cx="12" cy="12" r="8" />
            <path d="M12 8v4l2.5 2" />
          </svg>
          Día
        </button>
        <button
          className={`tab ${view === "planear" ? "active" : ""}`}
          onClick={() => onNav("semana")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...sw}>
            <rect x="3.5" y="5" width="17" height="16" rx="2" />
            <path d="M3.5 9.5h17M8 3.5v3M16 3.5v3" />
            <path d="M7.5 13h3M7.5 17h3M13.5 13h3M13.5 17h3" />
          </svg>
          Semana
        </button>
        <button
          className={`tab ${view === "semana" ? "active" : ""}`}
          onClick={() => onNav("pendientes")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...sw}>
            <path d="M4 6l1.4 1.4L8 4.8" />
            <path d="M4 12l1.4 1.4L8 10.8" />
            <path d="M4 18h2" />
            <path d="M11 6h9M11 12h9M11 18h9" />
          </svg>
          Pendientes
        </button>
        <button
          className={`tab ${view === "viajes" ? "active" : ""}`}
          onClick={() => onNav("viajes")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...sw}>
            <rect x="4" y="8" width="16" height="11" rx="2" />
            <path d="M9 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
            <path d="M12 12v3" />
          </svg>
          Viajes
        </button>
        <button
          className={`tab ${view === "perfil" ? "active" : ""}`}
          onClick={() => onNav("perfil")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" {...sw}>
            <circle cx="12" cy="8" r="3.5" />
            <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
          </svg>
          Perfil
        </button>
      </div>
    </nav>
  );
}
