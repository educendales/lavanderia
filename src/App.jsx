import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl as openExternalTauri } from "@tauri-apps/plugin-opener";

const SUPABASE_URL = process.env.REACT_APP_BASE_URL;
const SUPABASE_KEY = process.env.REACT_APP_BASE_KEY;

const QZ_CERTIFICATE = "-----BEGIN CERTIFICATE-----\nMIIDxzCCAq+gAwIBAgIUW4qFv2DjwDtoy1YZ0gjJRthPsQ8wDQYJKoZIhvcNAQEL\nBQAwczELMAkGA1UEBhMCQ08xDzANBgNVBAgMBkJvZ290YTEPMA0GA1UEBwwGQm9n\nb3RhMREwDwYDVQQKDAhMYXZhR2VzdDEcMBoGA1UECwwTTGF2YW5kZXJpYXMgU2hh\nZGRhaTERMA8GA1UEAwwITGF2YUdlc3QwHhcNMjYwOTA3MTcyNTEzWhcNMzYwOTA0\nMTcyNTEzWjBzMQswCQYDVQQGEwJDTzEPMA0GA1UECAwGQm9nb3RhMQ8wDQYDVQQH\nDAZCb2dvdGExETAPBgNVBAoMCExhdmFHZXN0MRwwGgYDVQQLDBNMYXZhbmRlcmlh\ncyBTaGFkZGFpMREwDwYDVQQDDAhMYXZhR2VzdDCCASIwDQYJKoZIhvcNAQEBBQAD\nggEPADCCAQoCggEBAL6dr0Pymcx5sfYQEEu+By6NZB+IGx1N5fvqdLhIotN9YL3D\nVYXkEao1vAy2jV5SQKHYzz5E83CkMTvogMetsaCdUOwC9YMmo0cHLUgyCr7EnNBy\nEbOn914T5bC3NCR4rQ348s8V7h+QanKpUs241TaYVw301W9JpXkeU2jPMVrJqqM+\nJ8o7DgIpDWZLuYqTgBN7H7RQxhqLaEZmO9/PUpd4oRMzNpzq4+ESoOQiCp95BmOo\nJe5svK1WXflLvA1q8BPOMoyTBlMWo3A5SamB8UAX/QybAd9pQCT0sUTUISdX7B8t\ntEqsGCeTbjuZUFqlO2gnRPUBiMEOo9wKY+hZ2ysCAwEAAaNTMFEwHQYDVR0OBBYE\nFEo96NpZV63Y1EInwvh2AqofpOJxMB8GA1UdIwQYMBaAFEo96NpZV63Y1EInwvh2\nAqofpOJxMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBADRprd0v\nv1DT6g9f9CuhTiAPTRHsY+NHkEt0uAuAFuwNbqu+SQF+up86YeMPDPWc/jprrgVs\nPDiG9LuuUdr1ZQJoeYyx77BaflGAbvYSoMufpGaasZZcHLVe2CH5AovSHpq2uKIs\nOFpVgGNbmVV4Ib++qmD1XvK33myLU8IobCMgHVg8Cs8xVyDEZB4/3dqdK4ZDo7QA\n6ya0RdzwTucn7XcgJ/kPeOl9Fpkvhxb8GD7VA8bNRL4x1nLXFdqehk31tNSztZkv\nlv4+sfYXeRQhiwluNv2F8jBcAsXCwFB48Sg+58D1PwDifXN4dSXeFWlNNoKGxU+g\nNY+75B00ilCQ8Ts=\n-----END CERTIFICATE-----\n";

// Motor de datos: hoy solo existe el de Supabase (nube). Cuando armemos la
// versión de escritorio con Tauri + SQLite, "localBackend" se completa con
// comandos Tauri (invoke) y la app entera cambia de motor sola, sin tocar
// ninguna pantalla — todas llaman a "db.algo(...)", nunca a un motor directo.
const RUNS_IN_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

const supabaseBackend = {
  async get(table, params = "") {
    let allRows = [];
    let from = 0;
    const pageSize = 1000;
    // Orden DETERMINÍSTICO: muchas filas importadas comparten el mismo created_at,
    // así que se desempata por id. Sin eso, entre una página y otra se pueden
    // saltar o repetir filas. "config" no tiene id ni created_at: se ordena por key.
    const orderBy = table === "config" ? "key.asc" : "created_at.desc,id.desc";
    while (true) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?order=${orderBy}${params}`, {
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, Range: `${from}-${from + pageSize - 1}` }
      });
      const page = await res.json();
      if (!Array.isArray(page)) return page;
      allRows = allRows.concat(page);
      if (page.length < pageSize) break;
      from += pageSize;
    }
    // Red de seguridad: quitar filas repetidas por id
    if (allRows.length && allRows[0].id !== undefined) {
      const seen = new Set();
      allRows = allRows.filter(r => { if (seen.has(r.id)) return false; seen.add(r.id); return true; });
    }
    return allRows;
  },
  async post(table, body) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify(body)
    });
    return res.json();
  },
  async patch(table, id, body) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?id=eq.${id}`, {
      method: "PATCH",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify(body)
    });
    return res.json();
  },
  async delete(table, id) {
    await fetch(`${SUPABASE_URL}/rest/v1/${table}?id=eq.${id}`, {
      method: "DELETE",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
    });
  },
  async deleteBy(table, column, value) {
    await fetch(`${SUPABASE_URL}/rest/v1/${table}?${column}=eq.${value}`, {
      method: "DELETE",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
    });
  },
  // Borra TODAS las filas de una tabla (usado por Cero KM y "eliminar todos los clientes")
  async deleteAll(table) {
    await fetch(`${SUPABASE_URL}/rest/v1/${table}?id=neq.00000000-0000-0000-0000-000000000000`, {
      method: "DELETE",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
    });
  },
  // Llama a una función RPC de Postgres (reset_order_seq, set_order_seq, etc.)
  async rpc(fn, body = {}) {
    await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
  },
  // Lee un valor de la tabla config (clave-valor)
  async getConfig(key) {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/config?key=eq.${key}&select=value`, {
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
      });
      const data = await res.json();
      return data[0]?.value ?? null;
    } catch { return null; }
  },
  // Escribe un valor en la tabla config (clave-valor)
  async setConfig(key, value) {
    await fetch(`${SUPABASE_URL}/rest/v1/config?key=eq.${key}`, {
      method: "PATCH",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ value })
    });
  }
};

// Motor local (SQLite dentro del PC, vía Tauri). Cada método le habla a un
// comando Rust (src-tauri/src/main.rs) que guarda todo en un archivo SQLite
// local — sin internet, sin Supabase. Misma forma de devolver datos que
// supabaseBackend, para que el resto de la app no note la diferencia.
const localBackend = {
  async get(table, params = "") {
    return await invoke("db_get", { collection: table, params });
  },
  async post(table, body) {
    return await invoke("db_post", { collection: table, body });
  },
  async patch(table, id, body) {
    return await invoke("db_patch", { collection: table, id, body });
  },
  async delete(table, id) {
    await invoke("db_delete", { collection: table, id });
  },
  async deleteBy(table, column, value) {
    await invoke("db_delete_by", { collection: table, column, value: String(value) });
  },
  async deleteAll(table) {
    await invoke("db_delete_all", { collection: table });
  },
  async rpc(fn, body = {}) {
    await invoke("db_rpc", { fnName: fn, body });
  },
  async getConfig(key) {
    return await invoke("db_get_config", { key });
  },
  async setConfig(key, value) {
    await invoke("db_set_config", { key, value: String(value) });
  }
};

const db = RUNS_IN_TAURI ? localBackend : supabaseBackend;

const DEFAULT_GARMENT_TYPES = ["Camisa","Pantalón","Vestido","Sábana","Toalla","Chaqueta","Ropa interior","Calcetines","Cortina","Cubrelecho","Falda","Blusa","Shorts","Chompa","Otro"];
const DEFAULT_COLORS = ["Blanco","Negro","Gris","Rojo","Azul","Azul marino","Azul cielo","Verde","Verde oliva","Amarillo","Naranja","Morado","Rosa","Rosado","Café","Beige","Crema","Vino","Turquesa","Celeste","Plateado","Dorado","Multicolor","Estampado"];
const GARMENT_ICONS = {"Camisa":"👔","Pantalón":"👖","Vestido":"👗","Sábana":"🛏","Toalla":"🏊","Chaqueta":"🧥","Ropa interior":"🩲","Calcetines":"🧦","Cortina":"🪟","Cubrelecho":"🛌","Falda":"👘","Blusa":"👚","Shorts":"🩳","Chompa":"🧶","Otro":"📦"};

const DEFAULT_SERVICES = [
  { id: "lavado_normal", label: "Lavado Normal", color: "#4FC3F7", icon: "💧" },
  { id: "planchado", label: "Planchado", color: "var(--warning-text)", icon: "🔥" },
  { id: "tintura", label: "Tintura", color: "#C792EA", icon: "🎨" },
  { id: "secado", label: "Secado", color: "#66BB6A", icon: "💨" },
];

const STATUS_LABELS = {
  recibido: { label: "Recibido", color: "#64B5F6" },
  en_proceso: { label: "En Proceso", color: "var(--warning-text)" },
  listo: { label: "Listo", color: "#66BB6A" },
  parcial: { label: "Entrega Parcial", color: "#FF8A65" },
  entregado: { label: "Entregado", color: "#9E9E9E" },
};

const MENSAJE_DECORACIONES = {
  ninguna: { label: "Ninguna", emoji: "", asciiChar: "" },
  flores: { label: "🌸 Flores", emoji: "🌸", asciiChar: "*" },
  corazones: { label: "💕 Corazones", emoji: "💕", asciiChar: "*" },
  navideno: { label: "🎄 Navideño", emoji: "🎄🔔", asciiChar: "*" },
  estrellas: { label: "✨ Estrellas", emoji: "✨", asciiChar: "*" },
  globos: { label: "🎈 Fiesta", emoji: "🎈🎉", asciiChar: "*" },
};

// ---- Festivos de Colombia ----
const getEasterSunday = (year) => {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19*a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2*e + 2*i - h - k) % 7;
  const m = Math.floor((a + 11*h + 22*l) / 451);
  const month = Math.floor((h + l - 7*m + 114) / 31);
  const day = ((h + l - 7*m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
};
const addDays = (date, n) => { const d = new Date(date); d.setDate(d.getDate() + n); return d; };
const nextMonday = (date) => { const d = new Date(date); const day = d.getDay(); const diff = day === 1 ? 0 : ((8 - day) % 7 || 7); return addDays(d, diff); };
const toYMD = (date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
const getColombianHolidays = (year) => {
  const list = [];
  list.push(new Date(year,0,1), new Date(year,4,1), new Date(year,6,20), new Date(year,7,7), new Date(year,11,8), new Date(year,11,25));
  [[0,6],[2,19],[5,29],[6,9],[7,15],[9,12],[10,1],[10,11]].forEach(([m,d]) => list.push(nextMonday(new Date(year,m,d))));
  const easter = getEasterSunday(year);
  list.push(addDays(easter,-3), addDays(easter,-2), addDays(easter,43), addDays(easter,64), addDays(easter,71));
  return list.map(toYMD);
};
const isColombianHoliday = (ymd) => {
  const year = Number(ymd.slice(0,4));
  const holidays = new Set([...getColombianHolidays(year-1), ...getColombianHolidays(year), ...getColombianHolidays(year+1)]);
  return holidays.has(ymd);
};
const addBusinessDaysSkippingHolidays = (startDate, days) => {
  let d = new Date(startDate);
  d.setDate(d.getDate() + days);
  while (d.getDay() === 0 || isColombianHoliday(toYMD(d))) {
    d.setDate(d.getDate() + 1);
  }
  return d;
};
// ---- Fin festivos ----

const getToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const getDeliveryDefault = () => { const d = addBusinessDaysSkippingHolidays(new Date(), 2); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const today = getToday();
const emptyOrder = { client_name: "", phone: "", status: "listo", notes: "", delivery_date: getDeliveryDefault(), agencia_id: null, agencia_name: "", domiciliario_id: null, a_domicilio: false, address: "", paid_at_intake: false, payment_method: null, abono_amount: "", abono_method: "efectivo" };
// Número de orden como se ve en recibos: las normales sin la "S" ni ceros al inicio (S070266 -> 70266); agencias (A) y domicilios (D) conservan su letra.
// true = recibos sin "S" ni ceros (versión LUIS). false = como Shaddai/Ricardo (número completo grande, "Factura No." sin letra).
// Algunos escáneres mandan el guion "-" como comilla (') cuando el teclado de Windows está en español.
// Aquí se corrige: una comilla entre dos números se vuelve guion (ej. OFF0912'002 -> OFF0912-002).
const fixScan = (c) => String(c || "").replace(/(\d)['´`‘’](?=\d)/g, "$1-");
const NUMERO_SIN_S_NI_CEROS = false;
const shownOrderNum = (n) => NUMERO_SIN_S_NI_CEROS ? String(n || "").replace(/^S0*(?=\d)/i, "") : String(n || "");
const factOrderNum = (n) => NUMERO_SIN_S_NI_CEROS ? shownOrderNum(n) : String(n || "").replace(/^[A-Za-z]/, "");
const orderNumKey = (n) => String(n || "").trim().toLowerCase().replace(/^s?0*(?=\d)/, "");
// Busca por número exacto primero; si no, tolera "S" y ceros al inicio (70266 = S070266 = 070266).
const findOrderByNum = (list, q) => { const t = String(q || "").trim().toLowerCase(); if (!t) return undefined; return list.find(o => String(o.order_number || "").toLowerCase() === t) || list.find(o => orderNumKey(o.order_number) === orderNumKey(t)); };
const PAY_LABELS = { efectivo: "Efectivo", nequi: "Nequi", daviplata: "Daviplata", breb: "Bre-b", tarjeta: "Tarjeta" };
const fmtCOP = (n) => "$" + String(Math.round(Number(n)||0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const emptyItem = { garment_type: "", quantity: "", price: "", colors: [], service: "lavado_normal", decolorado: false, percudido: false, roto: false, manchado: false };
const getServiceLabel = (serviceStr, svcs) => { if (!serviceStr) return ""; return serviceStr.split(",").map(sid => { const sv = (svcs||DEFAULT_SERVICES).find(s => s.id === sid.trim()); return sv ? `${sv.icon} ${sv.label}` : sid; }).join(" + "); };

export default function LavanderiaApp() {
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem("lavagest_theme") || "dark"; } catch { return "dark"; } });
  useEffect(() => {
    try { localStorage.setItem("lavagest_theme", theme); } catch {}
    let styleTag = document.getElementById("lavagest-theme-vars");
    if (!styleTag) { styleTag = document.createElement("style"); styleTag.id = "lavagest-theme-vars"; document.head.appendChild(styleTag); }
    const vars = theme === "light"
      ? { "--bg-app": "#CCE2F7", "--bg-card": "#E4F1FC", "--bg-surface": "#B9D9F2", "--border": "#7FB8E6", "--text-primary": "#1F2328", "--text-muted": "#57606A", "--text-dim": "#8C959F", "--warning-text": "#000000" }
      : { "--bg-app": "#0D1117", "--bg-card": "#161B22", "--bg-surface": "#21262D", "--border": "#30363D", "--text-primary": "#E6EDF3", "--text-muted": "#8B949E", "--text-dim": "#484F58", "--warning-text": "#FFD54F" };
    styleTag.textContent = `:root { ${Object.entries(vars).map(([k, v]) => `${k}: ${v};`).join(" ")} } body { background: var(--bg-app); }`;
  }, [theme]);
  const [user, setUser] = useState(null);
  const [licenciaOk, setLicenciaOk] = useState(null);
  const [trialExpiresAt, setTrialExpiresAt] = useState(null);
  const [licenseInfo, setLicenseInfo] = useState(null); // solo versión de escritorio (Tauri)
  const [licCode, setLicCode] = useState("");
  const [licDays, setLicDays] = useState(15);
  const [licBusy, setLicBusy] = useState(false);
  const [qzReady, setQzReady] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState(false);
  const [firstEmpName, setFirstEmpName] = useState("");
  const [firstEmpPin, setFirstEmpPin] = useState("");
  const [tab, setTab] = useState("dashboard");
  const [orders, setOrders] = useState([]);
  const [orderItems, setOrderItems] = useState({});
  const [expenses, setExpenses] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [filterDate, setFilterDate] = useState(today);
  const [buscarPrendaTipo, setBuscarPrendaTipo] = useState("");
  const [galeriaDesde, setGaleriaDesde] = useState(today);
  const [galeriaHasta, setGaleriaHasta] = useState(today);
  const [galeriaMedia, setGaleriaMedia] = useState([]);
  const [galeriaLoading, setGaleriaLoading] = useState(false);
  const [copiaLocalFotos, setCopiaLocalFotos] = useState(() => { try { return localStorage.getItem("copiaLocalFotos") === "true"; } catch { return false; } });
  const [diasEvidencia, setDiasEvidencia] = useState(() => { try { return Number(localStorage.getItem("diasEvidencia")) || 60; } catch { return 60; } });
  const [carpetaLocalNombre, setCarpetaLocalNombre] = useState(() => { try { return localStorage.getItem("carpetaLocalNombre") || ""; } catch { return ""; } });
  const [limpiandoEvidencia, setLimpiandoEvidencia] = useState(false);
  // Foto automática de quien deja y quien retira la ropa (por computador). Luis la trae activada.
  const [fotoAuto, setFotoAuto] = useState(() => { try { const v = localStorage.getItem("fotoAuto"); return v === null ? NUMERO_SIN_S_NI_CEROS : v === "true"; } catch { return NUMERO_SIN_S_NI_CEROS; } });
  const [diasFotoAuto, setDiasFotoAuto] = useState(() => { try { return Number(localStorage.getItem("diasFotoAuto")) || 120; } catch { return 120; } });
  const fotoAutoAvisoRef = useRef(false);
  // De dónde sale la foto automática: "webcam" (cámara del computador) o "puente" (cámara de seguridad vía programa puente local)
  const [fotoFuente, setFotoFuente] = useState(() => { try { return localStorage.getItem("fotoFuente") === "puente" ? "puente" : "webcam"; } catch { return "webcam"; } });
  const [fotoPuenteUrl, setFotoPuenteUrl] = useState(() => { try { return localStorage.getItem("fotoPuenteUrl") || "http://127.0.0.1:8765/foto"; } catch { return "http://127.0.0.1:8765/foto"; } });
  const [borrarDesde, setBorrarDesde] = useState(today);
  const [borrarHasta, setBorrarHasta] = useState(today);
  const [borrarTipo, setBorrarTipo] = useState("todas"); // todas | manuales | auto
  const [galeriaSel, setGaleriaSel] = useState([]);
  const [deletedOrdersLog, setDeletedOrdersLog] = useState([]);
  const [deletedLogFilter, setDeletedLogFilter] = useState("");
  const [buscarPrendaDesde, setBuscarPrendaDesde] = useState(today);
  const [buscarPrendaHasta, setBuscarPrendaHasta] = useState(today);
  const [desgloseServDesde, setDesgloseServDesde] = useState(today);
  const [desgloseServHasta, setDesgloseServHasta] = useState(today);
  const [desgloseServExpandido, setDesgloseServExpandido] = useState(null);
  const [orderFilterDate, setOrderFilterDate] = useState(today);
  const [orderStatusFilter, setOrderStatusFilter] = useState("");
  const [newOrder, setNewOrder] = useState(emptyOrder);
  const [items, setItems] = useState([{ ...emptyItem }]);
  const [newExpense, setNewExpense] = useState({ concept: "", amount: "", date: today, category: "insumos", payment_method: "efectivo" });
  const [newClient, setNewClient] = useState({ name: "", phone: "", email: "" });
  const [saving, setSaving] = useState(false);
  const [colorFocusIdx, setColorFocusIdx] = useState(null);
  const [phoneSuggestIdx, setPhoneSuggestIdx] = useState(-1);
  const [colorSuggestIdx, setColorSuggestIdx] = useState(-1);
  const [garmentFocusIdx, setGarmentFocusIdx] = useState(null);
  const [garmentSuggestIdx, setGarmentSuggestIdx] = useState(-1);
  const [editingClient, setEditingClient] = useState(null);
  const [agencies, setAgencies] = useState([]);
  const [newAgency, setNewAgency] = useState({ name: "", phone: "", contact_name: "", address: "", discount_percent: "" });
  const [editingAgency, setEditingAgency] = useState(null);
  const [agencySearch, setAgencySearch] = useState("");
  const [selectedAgencyId, setSelectedAgencyId] = useState("");
  const [agencyOrderFilterDate, setAgencyOrderFilterDate] = useState("");
  const [agencyReportFrom, setAgencyReportFrom] = useState(() => { const d = new Date(); d.setDate(1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-01`; });
  const [agencyReportTo, setAgencyReportTo] = useState(today);
  const [agencyReportId, setAgencyReportId] = useState("todas");
  const [domiciliarios, setDomiciliarios] = useState([]);
  const [newDomiciliario, setNewDomiciliario] = useState({ name: "", phone: "", contact_name: "", address: "" });
  const [editingDomiciliario, setEditingDomiciliario] = useState(null);
  const [domiciliarioSearch, setDomiciliarioSearch] = useState("");
  const [selectedDomiciliarioId, setSelectedDomiciliarioId] = useState("");
  const [domiciliarioOrderFilterDate, setDomiciliarioOrderFilterDate] = useState("");
  const [domiciliarioReportFrom, setDomiciliarioReportFrom] = useState(() => { const d = new Date(); d.setDate(1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-01`; });
  const [domiciliarioReportTo, setDomiciliarioReportTo] = useState(today);
  const [domiciliarioReportId, setDomiciliarioReportId] = useState("todas");
  const [domicilioReportFrom, setDomicilioReportFrom] = useState(() => { const d = new Date(); d.setDate(1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-01`; });
  const [domicilioReportTo, setDomicilioReportTo] = useState(today);
  const [entregaSearch, setEntregaSearch] = useState("");
  const [selectedEntregas, setSelectedEntregas] = useState([]);
  const [entregaMultiPayment, setEntregaMultiPayment] = useState("");
  const [entregaMultiPaymentByOrder, setEntregaMultiPaymentByOrder] = useState({});
  const [entregaMultiSinRecibo, setEntregaMultiSinRecibo] = useState(false);
  const [entregaMultiDate, setEntregaMultiDate] = useState(today);
  const [entregaMultiExpandido, setEntregaMultiExpandido] = useState(false);
  const [confirmingMulti, setConfirmingMulti] = useState(false);
  const [entregaResults, setEntregaResults] = useState(null);
  const [entregaResult, setEntregaResult] = useState(null);
  const [entregaResultMedia, setEntregaResultMedia] = useState([]);
  const [entregaPayment, setEntregaPayment] = useState("");
  const [entregaSinRecibo, setEntregaSinRecibo] = useState(false);
  const [entregaDate, setEntregaDate] = useState(today);
  const [entregaConfirmed, setEntregaConfirmed] = useState(false);
  const [partialDeliveries, setPartialDeliveries] = useState([]);
  const [showParcialForm, setShowParcialForm] = useState(false);
  const [parcialQtys, setParcialQtys] = useState({});
  const [parcialPayment, setParcialPayment] = useState("");
  const [parcialDate, setParcialDate] = useState(today);
  const [parcialConfirmedInfo, setParcialConfirmedInfo] = useState(null);
  const [savingParcial, setSavingParcial] = useState(false);
  const [garmentTypes, setGarmentTypes] = useState(() => { try { const s = localStorage.getItem("garmentTypes"); return s ? JSON.parse(s) : DEFAULT_GARMENT_TYPES; } catch { return DEFAULT_GARMENT_TYPES; } });
  const [garmentPieces, setGarmentPieces] = useState(() => { try { const s = localStorage.getItem("garmentPieces"); return s ? JSON.parse(s) : {}; } catch { return {}; } });
  const [garmentExtraDays, setGarmentExtraDays] = useState(() => { try { const s = localStorage.getItem("garmentExtraDays"); return s ? JSON.parse(s) : {}; } catch { return {}; } });
  const [services, setServices] = useState(() => { try { const s = localStorage.getItem("services"); return s ? JSON.parse(s) : DEFAULT_SERVICES; } catch { return DEFAULT_SERVICES; } });
  const [colors, setColors] = useState(() => { try { const s = localStorage.getItem("colors"); return s ? JSON.parse(s) : DEFAULT_COLORS; } catch { return DEFAULT_COLORS; } });
  const [newGarment, setNewGarment] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [precioDefaults, setPrecioDefaults] = useState(() => { try { const s = localStorage.getItem("precioDefaults"); return s ? JSON.parse(s) : {}; } catch { return {}; } });
  const [precioByService, setPrecioByService] = useState(() => { try { const s = localStorage.getItem("precioByService"); return s ? JSON.parse(s) : {}; } catch { return {}; } });
  const [configServiceTab, setConfigServiceTab] = useState("lavado_normal");
  const [precioPrend, setPrecioPrend] = useState(() => { try { return Number(localStorage.getItem("precioPrend")) || 6500; } catch { return 6500; } });
  const [showTotalPrendas, setShowTotalPrendas] = useState(false);
  const [editingPrecio, setEditingPrecio] = useState(false);
  const [tempPrecio, setTempPrecio] = useState("");
  const [inventoryFilter, setInventoryFilter] = useState("");
  const [reportFrom, setReportFrom] = useState(() => { const d = new Date(); d.setDate(1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-01`; });
  const [reportTo, setReportTo] = useState(today);
  const [reportView, setReportView] = useState("dia");
  const [inventoryDaysFilter, setInventoryDaysFilter] = useState("");
  const [selectedInventory, setSelectedInventory] = useState([]);
  const [abonos, setAbonos] = useState([]);
  const [abonoModal, setAbonoModal] = useState(null);
  const [markPaidModal, setMarkPaidModal] = useState(null);
  const [passwordPrompt, setPasswordPrompt] = useState(null);
  const [passwordPromptValue, setPasswordPromptValue] = useState("");
  const [showManualOrder, setShowManualOrder] = useState(false);
  // Importar órdenes desde CSV (migración desde cuaderno / otro programa)
  const [importData, setImportData] = useState(null); // { fileName, rows, stats }
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState("");
  const [newManualOrder, setNewManualOrder] = useState({ order_number: "", client_name: "", phone: "", garment_desc: "", price: "", date: today, already_delivered: false, delivered_at: today, payment_method: "efectivo" });
  const [savingManualOrder, setSavingManualOrder] = useState(false);
  const [markPaidMethod, setMarkPaidMethod] = useState("efectivo");
  const [newAbono, setNewAbono] = useState({ amount: "", payment_method: "efectivo", date: today });
  const [advances, setAdvances] = useState([]);
  const [cajaBaseList, setCajaBaseList] = useState([]);
  const [donationsLosses, setDonationsLosses] = useState([]);
  const [newDonationLoss, setNewDonationLoss] = useState({ type: "donacion", description: "", quantity: "", estimated_value: "", foundation_name: "", order_number: "", client_name: "", date: today, notes: "" });
  const [dlTypeFilter, setDlTypeFilter] = useState("");
  const [dlFrom, setDlFrom] = useState(() => { const d = new Date(); d.setDate(1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-01`; });
  const [dlTo, setDlTo] = useState(today);
  const [cajaBaseInput, setCajaBaseInput] = useState("");
  const [savingBase, setSavingBase] = useState(false);
  const [newAdvance, setNewAdvance] = useState({ employee_id: "", amount: "", date: today, note: "", payment_method: "efectivo" });
  const [advanceFrom, setAdvanceFrom] = useState(() => { const d = new Date(); return d.getDate() <= 15 ? `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-01` : `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-16`; });
  const [advanceTo, setAdvanceTo] = useState(() => { const d = new Date(); if (d.getDate() <= 15) return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-15`; const lastDay = new Date(d.getFullYear(), d.getMonth()+1, 0).getDate(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(lastDay).padStart(2,"0")}`; });
  const [expenseFilterDate, setExpenseFilterDate] = useState(today);
  const [showEliminados, setShowEliminados] = useState(false);
  const [reversadasSearch, setReversadasSearch] = useState("");
  const [showCalc, setShowCalc] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [capturedMedia, setCapturedMedia] = useState([]); // {id, type:'photo'|'video', blob, previewUrl, orderNumber, uploading, uploaded}
  const [cameraPanelPos, setCameraPanelPos] = useState(null); // {x,y} en px, null = posición por defecto
  const [cameraPanelSize, setCameraPanelSize] = useState({ width: 340, height: null });
  const dragStateRef = useRef(null);
  const resizeStateRef = useRef(null);
  const videoElRef = useRef(null);
  const canvasElRef = useRef(null);
  const cameraStreamRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const [calcInputMode, setCalcInputMode] = useState("manual");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showAyuda, setShowAyuda] = useState(false);
  const [showInformeDiario, setShowInformeDiario] = useState(false);
  const [ayudaSeccion, setAyudaSeccion] = useState("dashboard");
  const [calcDisplay, setCalcDisplay] = useState("0");
  const [calcPrev, setCalcPrev] = useState(null);
  const [calcOp, setCalcOp] = useState(null);
  const [calcNew, setCalcNew] = useState(true);
  const [newEmployee, setNewEmployee] = useState({ name: "", pin: "", role: "employee", turno: "mañana" });
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [reversarSearch, setReversarSearch] = useState("");
  const [reversarResults, setReversarResults] = useState(null);
  const [reversarDone, setReversarDone] = useState(false);
  const [savedOrder, setSavedOrder] = useState(null);
  const [reciboModal, setReciboModal] = useState(false);
  const [newColor, setNewColor] = useState("");
  const [conditions, setConditions] = useState(() => {
    try { const s = localStorage.getItem("conditions"); return s ? JSON.parse(s) : ["Decolorado","Percudido","Roto","Manchado","Sin etiqueta de cuidado legible"]; } catch { return ["Decolorado","Percudido","Roto","Manchado","Sin etiqueta de cuidado legible"]; }
  });
  const [newCondition, setNewCondition] = useState("");
  const [shoeBrands, setShoeBrands] = useState(() => {
    try { const s = localStorage.getItem("shoeBrands"); return s ? JSON.parse(s) : ["Nike","Adidas","Puma","Reebok","New Balance","Converse","Vans","Otra"]; } catch { return ["Nike","Adidas","Puma","Reebok","New Balance","Converse","Vans","Otra"]; }
  });
  const [newShoeBrand, setNewShoeBrand] = useState("");
  const [showCambiarClave, setShowCambiarClave] = useState(false);
  const [nuevoConsecutivo, setNuevoConsecutivo] = useState("");
  const WA_MENSAJES_DEFAULT = [
    "Hola {nombre}, le informamos que su(s) prenda(s) en {negocio} ya están listas para retirar. Recuerde que puede recogerlas después de las 5pm. Orden: {orden}. ¡Gracias por preferirnos!",
    "¡Hola {nombre}! Le recordamos que ya puede pasar por su(s) prenda(s) de la orden {orden} en {negocio}. La recepción abre hasta las 5pm. ¡Gracias por confiar en nosotros!",
    "Buen día {nombre}, su pedido {orden} en {negocio} está listo desde hace unos días. Cuando pueda, ya lo puede recoger. ¡Gracias!",
    "{nombre}, le comentamos que su ropa de la orden {orden} sigue esperando en {negocio}, ya lista para entregar. Quedamos atentos a su visita. ¡Gracias por su preferencia!",
    "Hola {nombre}, un recordatorio amable: su(s) prenda(s) (orden {orden}) están listas en {negocio} desde hace un tiempo. Le esperamos para entregárselas. ¡Gracias!",
  ];
  const [waMensajes, setWaMensajes] = useState(() => {
    try {
      const s = localStorage.getItem("waMensajes");
      if (s) return JSON.parse(s);
      const old = localStorage.getItem("waMensaje");
      return old ? [old] : WA_MENSAJES_DEFAULT;
    } catch { return WA_MENSAJES_DEFAULT; }
  });
  const getRandomWaMensaje = (nombre, orden) => {
    const list = waMensajes.length ? waMensajes : WA_MENSAJES_DEFAULT;
    const tpl = list[Math.floor(Math.random() * list.length)];
    return tpl.replace("{nombre}", nombre).replace("{orden}", orden || "").replace("{negocio}", negocioNombre);
  };
  const [waSending, setWaSending] = useState(false);
  const [waSendProgress, setWaSendProgress] = useState({ current: 0, total: 0 });
  const [claveActual, setClaveActual] = useState("");
  const [claveNueva, setClaveNueva] = useState("");
  const [claveConfirm, setClaveConfirm] = useState("");
  const [nombreImpresora, setNombreImpresora] = useState(() => { try { return localStorage.getItem("nombreImpresora") || "BIXOLON SRP-330II"; } catch { return "BIXOLON SRP-330II"; } });
  const [anchoRecibo, setAnchoRecibo] = useState(() => { try { return Number(localStorage.getItem("anchoRecibo")) || 42; } catch { return 42; } });
  const [numeroOrdenTamano, setNumeroOrdenTamano] = useState(() => {
    try {
      const v = localStorage.getItem("numeroOrdenTamano");
      if (v === "muy_grande") return 5;
      if (v === "grande") return 3;
      if (v === "normal") return 2;
      const n = Number(v);
      return n >= 1 && n <= 8 ? n : 2;
    } catch { return 2; }
  });
  const [numeroOrdenTamanoLab, setNumeroOrdenTamanoLab] = useState(() => { try { const n = Number(localStorage.getItem("numeroOrdenTamanoLab")); return n >= 0 && n <= 8 && localStorage.getItem("numeroOrdenTamanoLab") !== null ? n : (NUMERO_SIN_S_NI_CEROS ? 4 : 0); } catch { return NUMERO_SIN_S_NI_CEROS ? 4 : 0; } }); // 0 = igual que la copia del cliente
  // Orden de los campos al digitar prendas: false = Prenda, Cant., Precio, Colores · true = Cant., Prenda, Color, Valor
  const [ordenCantPrimero, setOrdenCantPrimero] = useState(() => { try { const v = localStorage.getItem("ordenCantPrimero"); return v === null ? NUMERO_SIN_S_NI_CEROS : v === "true"; } catch { return NUMERO_SIN_S_NI_CEROS; } });
  const [numeroOrdenCuadro, setNumeroOrdenCuadro] = useState(() => { try { return localStorage.getItem("numeroOrdenCuadro") !== "false"; } catch { return true; } });
  const [nombreTelTamano, setNombreTelTamano] = useState(() => {
    try {
      const v = localStorage.getItem("nombreTelTamano");
      if (v === "muy_grande") return 4;
      if (v === "grande") return 2;
      if (v === "normal") return 1;
      const n = Number(v);
      return n >= 1 && n <= 8 ? n : 1;
    } catch { return 1; }
  });
  const [negocioPais, setNegocioPais] = useState(() => { try { return localStorage.getItem("negocioPais") || "57"; } catch { return "57"; } });
  const [negocioLogo, setNegocioLogo] = useState(() => { try { return localStorage.getItem("negocioLogo") || ""; } catch { return ""; } });
  const [logoEnRecibo, setLogoEnRecibo] = useState(() => { try { return localStorage.getItem("logoEnRecibo") !== "false"; } catch { return true; } });
  const [negocioNombre, setNegocioNombre] = useState(() => { try { return localStorage.getItem("negocioNombre") || "Lavanderías Shaddai"; } catch { return "Lavanderías Shaddai"; } });
  const [whatsappWebMode, setWhatsappWebModeState] = useState(() => { try { return localStorage.getItem("whatsappWebMode") === "true"; } catch { return false; } });
  const [adminAutoLogoutTime, setAdminAutoLogoutTimeState] = useState(() => { try { return localStorage.getItem("adminAutoLogoutTime") || "14:30"; } catch { return "14:30"; } });
  const setAdminAutoLogoutTime = (val) => { setAdminAutoLogoutTimeState(val); try { localStorage.setItem("adminAutoLogoutTime", val); localStorage.removeItem("adminAutoLogoutDate"); } catch {} };
  const [offlineQueue, setOfflineQueue] = useState(() => { try { const s = localStorage.getItem("offlineQueue"); return s ? JSON.parse(s) : []; } catch { return []; } });
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const [offlineActionQueue, setOfflineActionQueue] = useState(() => { try { const s = localStorage.getItem("offlineActionQueue"); return s ? JSON.parse(s) : []; } catch { return []; } });
  const [cashDrawerLog, setCashDrawerLog] = useState([]);
  const setWhatsappWebMode = (val) => { setWhatsappWebModeState(val); try { localStorage.setItem("whatsappWebMode", String(val)); } catch {} };
  const getWhatsAppUrl = (phone, text) => whatsappWebMode
    ? `https://web.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(text)}`
    : `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  const WA_BULK_MAX = 15;
  const WA_BULK_INTERVAL_MS = 6000;
  const sendBulkWhatsApp = (selected) => {
    if (waSending || selected.length === 0) return;
    const toSend = selected.slice(0, WA_BULK_MAX);
    const remaining = selected.length - toSend.length;
    setWaSending(true);
    setWaSendProgress({ current: 0, total: toSend.length });
    let omitidos = 0;
    toSend.forEach((o, i) => {
      setTimeout(() => {
        const ordenActual = ordersRef.current.find(x => x.id === o.id);
        const sigueListo = ordenActual && ordenActual.status === "listo";
        if (sigueListo) {
          const msg = getRandomWaMensaje(o.client_name, shownOrderNum(o.order_number));
          openExternal(getWhatsAppUrl(negocioPais + (o.phone||"").replace(/[^0-9]/g,""), msg));
        } else {
          omitidos++;
        }
        setWaSendProgress({ current: i+1, total: toSend.length });
        if (i === toSend.length - 1) {
          setTimeout(() => {
            setWaSending(false);
            let aviso = "";
            if (omitidos > 0) aviso += `⏭️ ${omitidos} no se enviaron porque ya habían sido entregadas o cambiaron de estado mientras tanto.\n\n`;
            if (remaining > 0) aviso += `⏳ Quedaron ${remaining} sin enviar — el límite por tanda es ${WA_BULK_MAX}, para cuidar tu cuenta de WhatsApp. Selecciónalos y dale enviar de nuevo en un rato (no de una vez seguida).`;
            if (aviso) alert(`✅ Se enviaron ${toSend.length - omitidos} recordatorios.\n\n${aviso}`);
          }, 800);
        }
      }, i * WA_BULK_INTERVAL_MS);
    });
  };
  const [negocioDireccion, setNegocioDireccion] = useState(() => { try { return localStorage.getItem("negocioDireccion") || "CARRERA 113 # 75-56"; } catch { return "CARRERA 113 # 75-56"; } });
  const [negocioTelefono, setNegocioTelefono] = useState(() => { try { return localStorage.getItem("negocioTelefono") || ""; } catch { return ""; } });
  const [reciboSubtitulo, setReciboSubtitulo] = useState(() => { try { return localStorage.getItem("reciboSubtitulo") || "PRENDAS EL DIA INDICADO DESPUES DE LAS 5"; } catch { return "PRENDAS EL DIA INDICADO DESPUES DE LAS 5"; } });
  const [mensajeTemporada, setMensajeTemporada] = useState(() => { try { return localStorage.getItem("mensajeTemporada") || ""; } catch { return ""; } });
  const [mostrarMensajeTemporada, setMostrarMensajeTemporada] = useState(() => { try { return localStorage.getItem("mostrarMensajeTemporada") === "true"; } catch { return false; } });
  const [mensajeTemporadaTamano, setMensajeTemporadaTamano] = useState(() => { try { return localStorage.getItem("mensajeTemporadaTamano") || "normal"; } catch { return "normal"; } });
  const [mensajeTemporadaNegrita, setMensajeTemporadaNegrita] = useState(() => { try { return localStorage.getItem("mensajeTemporadaNegrita") !== "false"; } catch { return true; } });
  const [mensajeTemporadaDecoracion, setMensajeTemporadaDecoracion] = useState(() => { try { return localStorage.getItem("mensajeTemporadaDecoracion") || "ninguna"; } catch { return "ninguna"; } });
  const [reciboLegal, setReciboLegal] = useState(() => { try { return localStorage.getItem("reciboLegal") || "CONTRATO DE SERVICIO ENTRE LA EMPRESA Y EL CLIENTE. Para entregar el trabajo exigimos este recibo. La empresa no sera responsable por perdida o dano cuando este se deba a fuerza mayor o caso fortuito (robo, incendio, etc), hecho de un tercero, uso indebido de la prenda, o ausencia o inobservancia de instrucciones de cuidado. Pasados 30 dias de la fecha de este recibo cesa la responsabilidad de la empresa sobre las prendas no reclamadas. NO respondemos por objetos como dinero, joyas y demas dejados en los vestidos, ni por telas, panos o colores afectados por procesos anteriores a este servicio (encogimiento, decoloracion previa). En caso de perdida o dano imputable a la lavanderia, se indemnizara el valor razonable de la prenda declarado por el cliente al momento de la entrega, descontando un porcentaje por desgaste segun su antiguedad. Se recomienda declarar el valor de prendas especiales o de alto costo al momento de dejarlas."; } catch { return ""; } });

  // window.open() no abre nada dentro de la ventana de Tauri (no hay navegador
  // detrás) — en la app de escritorio hay que pedirle a Windows que abra el
  // enlace en el navegador predeterminado del usuario.
  const openExternal = (url) => {
    if (RUNS_IN_TAURI) { openExternalTauri(url); return; }
    window.open(url, "lavagest_whatsapp");
  };

  const getClave = async () => {
    const value = await db.getConfig("admin_clave");
    return value || "9621";
  };

  const askClave = (message) => {
    setPasswordPromptValue("");
    return new Promise((resolve) => { setPasswordPrompt({ message, resolve }); });
  };

  const checkClave = async (accion) => {
    const clave = await getClave();
    const pwd = await askClave(`Clave para ${accion}:`);
    if (pwd === null) return false;
    if (pwd !== clave) { alert("❌ Clave incorrecta"); return false; }
    return true;
  };

  const calcInput = (val) => { if (calcNew) { setCalcDisplay(String(val)); setCalcNew(false); } else { setCalcDisplay(prev => prev === "0" ? String(val) : prev + val); } };
  const calcDot = () => { if (calcNew) { setCalcDisplay("0."); setCalcNew(false); return; } if (!calcDisplay.includes(".")) setCalcDisplay(prev => prev + "."); };
  const calcOperation = (op) => {
    if (calcOp !== null && !calcNew) {
      const cur = parseFloat(calcDisplay);
      let result = calcPrev;
      if (calcOp === "+") result = calcPrev + cur;
      if (calcOp === "-") result = calcPrev - cur;
      if (calcOp === "×") result = calcPrev * cur;
      if (calcOp === "÷") result = cur !== 0 ? calcPrev / cur : 0;
      result = parseFloat(result.toFixed(6));
      setCalcDisplay(result.toString());
      setCalcPrev(result);
    } else {
      setCalcPrev(parseFloat(calcDisplay));
    }
    setCalcOp(op);
    setCalcNew(true);
  };
  const calcEquals = () => {
    if (calcOp === null || calcPrev === null) return;
    const cur = parseFloat(calcDisplay);
    let result = 0;
    if (calcOp === "+") result = calcPrev + cur;
    if (calcOp === "-") result = calcPrev - cur;
    if (calcOp === "×") result = calcPrev * cur;
    if (calcOp === "÷") result = cur !== 0 ? calcPrev / cur : 0;
    setCalcDisplay(parseFloat(result.toFixed(6)).toString());
    setCalcPrev(null); setCalcOp(null); setCalcNew(true);
  };
  const calcClear = () => { setCalcDisplay("0"); setCalcPrev(null); setCalcOp(null); setCalcNew(true); };
  const calcBackspace = () => { if (calcNew) return; const next = calcDisplay.slice(0,-1); setCalcDisplay(next.length === 0 || next === "-" ? "0" : next); };
  const calcToggleSign = () => setCalcDisplay(prev => prev.startsWith("-") ? prev.slice(1) : "-" + prev);
  const calcPercent = () => setCalcDisplay(prev => String(parseFloat(prev) / 100));

  useEffect(() => {
    if (!showCalc || calcInputMode !== "manual") return;
    const handleKey = (e) => {
      if (e.key >= "0" && e.key <= "9") calcInput(e.key);
      else if (e.key === ".") calcDot();
      else if (e.key === "+") calcOperation("+");
      else if (e.key === "-") calcOperation("-");
      else if (e.key === "*") calcOperation("×");
      else if (e.key === "/") { e.preventDefault(); calcOperation("÷"); }
      else if (e.key === "Enter" || e.key === "=") { e.preventDefault(); calcEquals(); }
      else if (e.key === "Backspace") calcBackspace();
      else if (e.key === "Escape") setShowCalc(false);
      else if (e.key === "c" || e.key === "C") calcClear();
      else if (e.key === "%") calcPercent();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [showCalc, calcInputMode, calcDisplay, calcPrev, calcOp, calcNew]);

  const resetOrderCounter = async () => {
    const clave = await getClave();
    const pwd = await askClave("Clave para reiniciar contador:");
    if (pwd !== clave) { if (pwd !== null) alert("❌ Clave incorrecta"); return; }
    if (!window.confirm("¿Reiniciar el contador de recibos a S0001? Esto no afecta las órdenes existentes.")) return;
    await db.rpc("reset_order_seq");
    alert("✅ Contador reiniciado. La próxima orden será S0001.");
  };

  const deleteAllClients = async () => {
    const clave = await getClave();
    const pwd = await askClave("Clave para eliminar clientes:");
    if (pwd !== clave) { if (pwd !== null) alert("❌ Clave incorrecta"); return; }
    if (!window.confirm("⚠️ ¿Eliminar TODOS los clientes? Esta acción no se puede deshacer.")) return;
    if (!window.confirm("¿Estás seguro? Se borrarán todos los clientes registrados.")) return;
    await db.deleteAll("clients");
    setClients([]);
    alert("✅ Todos los clientes han sido eliminados.");
  };

  const resetAppToZero = async () => {
    const clave = await getClave();
    const pwd = await askClave("Clave de administrador para REINICIAR TODA LA APP:");
    if (pwd !== clave) { if (pwd !== null) alert("❌ Clave incorrecta"); return; }
    if (!window.confirm("⚠️⚠️ Esto va a borrar TODAS las órdenes, prendas, abonos, entregas parciales, gastos, adelantos de nómina, clientes, agencias, domiciliarios, donaciones/pérdidas, el registro del cajón monedero y la base de caja.\n\nLos empleados/usuarios, servicios, tipos de prenda, colores e información del negocio NO se tocan.\n\nEsta acción NO se puede deshacer. ¿Continuar?")) return;
    const confirmText = prompt('Para confirmar, escribe exactamente: BORRAR TODO');
    if (confirmText !== "BORRAR TODO") { alert("❌ Texto de confirmación incorrecto. No se borró nada."); return; }

    const wipeTable = async (table) => { await db.deleteAll(table); };

    try {
      // Borrar primero las tablas "hijas" que dependen de orders
      await wipeTable("order_items");
      await wipeTable("abonos");
      await wipeTable("partial_deliveries");
      // Ahora orders (ya sin hijos que lo bloqueen)
      await wipeTable("orders");
      // Ahora las tablas que orders referenciaba
      await wipeTable("agencies");
      await wipeTable("domiciliarios");
      // El resto, independientes
      await wipeTable("clients");
      await wipeTable("expenses");
      await wipeTable("employee_advances");
      await wipeTable("caja_base");
      await wipeTable("donations_losses");
      await wipeTable("cash_drawer_log");

      setOrders([]); setOrderItems({}); setAbonos([]); setPartialDeliveries([]);
      setAgencies([]); setDomiciliarios([]); setClients([]); setExpenses([]);
      setAdvances([]); setCajaBaseList([]); setDonationsLosses([]); setCashDrawerLog([]);

      alert("✅ La app quedó en cero. Empleados, servicios, tipos de prenda, colores e información del negocio se mantuvieron.");
    } catch (e) {
      alert("❌ Ocurrió un error durante el reinicio. Revisa qué tablas quedaron sin borrar: " + e.message);
    }
  };

  const saveServices = (list) => { setServices(list); try { localStorage.setItem("services", JSON.stringify(list)); } catch {} saveConfig("services", list); };
  const saveConditions = (list) => { setConditions(list); try { localStorage.setItem("conditions", JSON.stringify(list)); } catch {} saveConfig("conditions", list); };
  const saveShoeBrands = (list) => { setShoeBrands(list); try { localStorage.setItem("shoeBrands", JSON.stringify(list)); } catch {} saveConfig("shoeBrands", list); };
  const saveGarmentTypes = (list) => { setGarmentTypes(list); try { localStorage.setItem("garmentTypes", JSON.stringify(list)); } catch {} saveConfig("garmentTypes", list); };
  const saveGarmentPieces = (map) => { setGarmentPieces(map); try { localStorage.setItem("garmentPieces", JSON.stringify(map)); } catch {} };
  const getPiecesPerUnit = (garmentType) => Number(garmentPieces[garmentType]) || 1;
  const saveGarmentExtraDays = (map) => { setGarmentExtraDays(map); try { localStorage.setItem("garmentExtraDays", JSON.stringify(map)); } catch {} };
  const getExtraDays = (garmentType) => Number(garmentExtraDays[garmentType]) || 0;
  const saveColors = (list) => { setColors(list); try { localStorage.setItem("colors", JSON.stringify(list)); } catch {} saveConfig("colors", list); };

  const confirmarMultiEntrega = async () => {
    const faltantes = selectedEntregas.filter(o => !entregaMultiPaymentByOrder[o.id]);
    if (faltantes.length) { alert(`⚠️ Falta el método de pago de ${faltantes.length} recibo(s) antes de confirmar.`); return; }
    const fotoP = capturarFotoAuto(); // una foto de quien retira, se asocia a todos los recibos
    let workingQueue = [...offlineQueue];
    let queueChanged = false;
    const newQueuedActions = [];
    let huboEfectivo = false;
    for (const order of selectedEntregas) {
      const metodoOrden = entregaMultiPaymentByOrder[order.id];
      if (metodoOrden === "efectivo") huboEfectivo = true;
      const patchBody = { status: "entregado", payment_method: metodoOrden, sin_recibo: entregaMultiSinRecibo, delivered_at: entregaMultiDate, delivered_by: user.name };
      const its = orderItems[order.id] || [];
      const pendientes = its.filter(it => (Number(it.delivered_qty)||0) < Number(it.quantity));
      const isOfflineOrder = String(order.id).startsWith("offline-");

      if (isOfflineOrder) {
        workingQueue = workingQueue.map(q => q.order_number === order.order_number
          ? { ...q, ...patchBody, _items: (q._items||[]).map((it,idx) => ({ ...it, delivered_qty: Number(its[idx]?.quantity)||it.delivered_qty })) }
          : q
        );
        queueChanged = true;
      } else {
        try {
          await db.patch("orders", order.id, patchBody);
          for (const it of pendientes) await db.patch("order_items", it.id, { delivered_qty: Number(it.quantity) });
        } catch (err) {
          newQueuedActions.push({ type: "entrega_completa", orderId: order.id, orderPatch: patchBody, itemPatches: pendientes.map(it => ({ id: it.id, delivered_qty: Number(it.quantity) })) });
        }
      }

      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, ...patchBody } : o));
      if (entregaMultiSinRecibo) await printConstanciaSinRecibo(order, null);
      if (pendientes.length) {
        setOrderItems(prev => ({ ...prev, [order.id]: its.map(it => ({ ...it, delivered_qty: Number(it.quantity) })) }));
      }
    }
    if (queueChanged) saveOfflineQueue(workingQueue);
    if (newQueuedActions.length) saveOfflineActionQueue([...offlineActionQueue, ...newQueuedActions]);
    { const numsFoto = selectedEntregas.map(o => o.order_number); fotoP.then(b => subirFotoAuto(b, "entrega", numsFoto)); }
    if (huboEfectivo) openCashDrawer("entrega_multiple", `${selectedEntregas.length} órdenes`);
    setEntregaResults(prev => prev.map(o => selectedEntregas.find(s => s.id === o.id) ? { ...o, status: "entregado", payment_method: entregaMultiPaymentByOrder[o.id], delivered_at: entregaMultiDate, delivered_by: user.name } : o));
    setSelectedEntregas([]);
    setEntregaMultiPaymentByOrder({});
    setEntregaMultiPayment("");
    setConfirmingMulti(false);
  };

  const searchReversar = () => {
    const q = reversarSearch.trim().toLowerCase();
    if (!q) return;
    const byOrder = findOrderByNum(orders, q);
    if (byOrder) { setReversarResults([byOrder]); }
    else { setReversarResults(orders.filter(o => o.phone?.toLowerCase().includes(q))); }
    setReversarDone(false);
  };

  const confirmarReversar = async (order) => {
    const clave = await getClave();
    const pwd = await askClave("Ingresa la clave:");
    if (pwd !== clave) { if (pwd !== null) alert("❌ Clave incorrecta"); return; }
    if (order.status === "entregado" || order.status === "parcial") {
      if (!window.confirm(`¿Reversar la orden ${shownOrderNum(order.order_number)} a "Listo"? Todas sus prendas volverán a quedar como pendientes por recoger.`)) return;
      await logDeletedOrder(order, "Reversada a Listo (no se borró)");
      await db.patch("orders", order.id, { status: "listo", payment_method: null, sin_recibo: false, delivered_at: null, reversada: true });
      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status: "listo", payment_method: null, delivered_at: null, reversada: true } : o));
      setReversarResults(prev => prev.map(o => o.id === order.id ? { ...o, status: "listo", reversada: true } : o));
      const its = orderItems[order.id] || [];
      if (its.length) {
        for (const it of its) await db.patch("order_items", it.id, { delivered_qty: 0 });
        setOrderItems(prev => ({ ...prev, [order.id]: its.map(it => ({ ...it, delivered_qty: 0 })) }));
      }
    } else {
      if (!window.confirm(`¿Eliminar la orden ${shownOrderNum(order.order_number)}? El cliente no dejó las prendas.\n\nEsto también borrará sus abonos, entregas parciales y prendas registradas — no podrás deshacerlo.`)) return;
      await logDeletedOrder(order, "Reversar");
      await db.deleteBy("order_items", "order_id", order.id);
      await db.deleteBy("abonos", "order_id", order.id);
      await db.deleteBy("partial_deliveries", "order_id", order.id);
      await db.delete("orders", order.id);
      setOrders(prev => prev.filter(o => o.id !== order.id));
      setReversarResults(prev => prev.filter(o => o.id !== order.id));
      setOrderItems(prev => { const next = { ...prev }; delete next[order.id]; return next; });
      setAbonos(prev => prev.filter(a => a.order_id !== order.id));
      setPartialDeliveries(prev => prev.filter(p => p.order_id !== order.id));
    }
    setReversarDone(true);
  };

  const addEmployee = async () => {
    if (!newEmployee.name || !newEmployee.pin) return;
    const res = await db.post("employees", newEmployee);
    if (Array.isArray(res) && res[0]) { setEmployees(prev => [...prev, res[0]]); setNewEmployee({ name: "", pin: "", role: "employee", turno: "mañana" }); }
  };
  const updateEmployee = async () => {
    if (!editingEmployee) return;
    await db.patch("employees", editingEmployee.id, { name: editingEmployee.name, pin: editingEmployee.pin, role: editingEmployee.role, turno: editingEmployee.turno });
    setEmployees(prev => prev.map(e => e.id === editingEmployee.id ? { ...e, ...editingEmployee } : e));
    setEditingEmployee(null);
  };
  const deleteEmployee = async (id) => {
    const ok = await checkClave("eliminar"); if (!ok) return;
    if (!window.confirm("¿Eliminar este usuario?")) return;
    await db.delete("employees", id); setEmployees(prev => prev.filter(e => e.id !== id));
  };

  useEffect(() => {
    // Load QZ Tray
    if (!window.qz) {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/qz-tray@2.2.4/qz-tray.js';
      script.onload = () => { setQzReady(true); };
      document.head.appendChild(script);
    } else {
      setQzReady(true);
    }
  }, []);

  useEffect(() => {
    if (!qzReady || !window.qz) return;
    window.qz.security.setCertificatePromise((resolve) => resolve(QZ_CERTIFICATE));
    window.qz.security.setSignatureAlgorithm("SHA512");
    window.qz.security.setSignaturePromise((toSign) => (resolve, reject) => {
      if (RUNS_IN_TAURI) {
        invoke("sign_message", { request: toSign }).then(resolve).catch(reject);
        return;
      }
      fetch("/api/sign-message?request=" + encodeURIComponent(toSign), { cache: "no-store" })
        .then((r) => r.ok ? r.text().then(resolve) : r.text().then(reject))
        .catch(reject);
    });
  }, [qzReady]);

  useEffect(() => {
    // Load Twemoji so icons (📦🛵🏢💸 etc.) look identical on every computer,
    // regardless of Windows version or installed emoji font.
    const parseEmojis = (root) => {
      if (window.twemoji && root) window.twemoji.parse(root, { folder: "svg", ext: ".svg" });
    };
    const startObserving = () => {
      parseEmojis(document.body);
      const observer = new MutationObserver((mutations) => {
        mutations.forEach(m => {
          m.addedNodes.forEach(node => {
            if (node.nodeType === 1) parseEmojis(node);
          });
        });
      });
      observer.observe(document.body, { childList: true, subtree: true });
    };
    if (!window.twemoji) {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/twemoji@14.0.2/dist/twemoji.min.js';
      script.onload = startObserving;
      document.head.appendChild(script);
    } else {
      startObserving();
    }
  }, []);

  useEffect(() => { db.get("employees").then(data => { if (Array.isArray(data) && data.length) { setEmployees(data); setSelectedEmp(data[0]); } setLoading(false); }); }, []);

  useEffect(() => {
    const checkLicencia = async () => {
      try {
        const dominio = (await db.getConfig("dominio_autorizado")) || "";
        const actual = window.location.hostname;
        // Allow exact match, localhost, or any vercel preview URL containing the project name
        const projectName = dominio.replace(".vercel.app", "");
        const isOk = actual === dominio || 
                     actual === "localhost" || 
                     actual.startsWith(projectName);
        setLicenciaOk(isOk);
      } catch { setLicenciaOk(false); }
    };
    checkLicencia();
  }, []);

  const refreshLicense = async () => {
    try {
      const info = await invoke("license_status");
      setLicenseInfo(info);
      setTrialExpiresAt(info.licensed ? null : (info.trial_expires_at || null));
    } catch { setLicenseInfo(null); }
  };
  const licenseAction = async (action) => {
    if (!licCode.trim()) { alert("Escribe el código del proveedor."); return; }
    setLicBusy(true);
    try {
      const msg = await invoke("license_manage", { code: licCode, action, days: action === "trial" ? Number(licDays) : null });
      alert(msg);
      setLicCode("");
      await refreshLicense();
    } catch (e) { alert("❌ " + e); }
    setLicBusy(false);
  };
  useEffect(() => {
    if (RUNS_IN_TAURI) {
      // Versión de escritorio: la licencia la maneja Rust (y se revisa cada 10 min por si la app queda abierta)
      refreshLicense();
      const t = setInterval(refreshLicense, 10 * 60 * 1000);
      return () => clearInterval(t);
    }
    const checkTrial = async () => {
      try {
        const val = await db.getConfig("trial_expires_at");
        setTrialExpiresAt(val || null);
      } catch { setTrialExpiresAt(null); }
    };
    checkTrial();
  }, []);

  const loadData = async () => {
    const [o, e, c, oi, ab, adv, ag, dom, cb, pd, dl, cdl, cfg, dol] = await Promise.all([db.get("orders"), db.get("expenses"), db.get("clients"), db.get("order_items"), db.get("abonos"), db.get("employee_advances"), db.get("agencies"), db.get("domiciliarios"), db.get("caja_base"), db.get("partial_deliveries"), db.get("donations_losses"), db.get("cash_drawer_log"), db.get("config"), db.get("deleted_orders_log")]);
    if (Array.isArray(o)) setOrders(o);
    if (Array.isArray(e)) setExpenses(e);
    if (Array.isArray(c)) setClients(c);
    if (Array.isArray(oi)) { const grouped = {}; oi.forEach(item => { if (!grouped[item.order_id]) grouped[item.order_id] = []; grouped[item.order_id].push(item); }); setOrderItems(grouped); }
    if (Array.isArray(ab)) setAbonos(ab);
    if (Array.isArray(adv)) setAdvances(adv);
    if (Array.isArray(ag)) setAgencies(ag);
    if (Array.isArray(dom)) setDomiciliarios(dom);
    if (Array.isArray(cb)) setCajaBaseList(cb);
    if (Array.isArray(pd)) setPartialDeliveries(pd);
    if (Array.isArray(dl)) setDonationsLosses(dl);
    if (Array.isArray(cdl)) setCashDrawerLog(cdl);
    if (Array.isArray(dol)) setDeletedOrdersLog(dol);
    if (Array.isArray(cfg)) {
      const cmap = {};
      cfg.forEach(row => { cmap[row.key] = row.value; });
      const applyJSON = (key, setter) => { if (cmap[key] !== undefined) { try { setter(JSON.parse(cmap[key])); localStorage.setItem(key, cmap[key]); } catch {} } };
      const applyStr = (key, setter) => { if (cmap[key] !== undefined) { setter(cmap[key]); try { localStorage.setItem(key, cmap[key]); } catch {} } };
      applyJSON("garmentTypes", setGarmentTypes);
      applyJSON("services", setServices);
      applyJSON("colors", setColors);
      applyJSON("conditions", setConditions);
      applyJSON("shoeBrands", setShoeBrands);
      applyJSON("precioDefaults", setPrecioDefaults);
      applyJSON("precioByService", setPrecioByService);
      applyStr("negocioNombre", setNegocioNombre);
      applyStr("negocioDireccion", setNegocioDireccion);
      applyStr("negocioTelefono", setNegocioTelefono);
      applyStr("negocioPais", setNegocioPais);
      applyStr("negocioLogo", setNegocioLogo);
    }
  };
  const mainContentRef = useRef(null);
  const firstGarmentInputRef = useRef(null);
  const phoneInputRef = useRef(null);
  const lastAutoNotesRef = useRef("");
  const guardarImprimirBtnRef = useRef(null);
  const manualOrderNumberRef = useRef(null);
  const inventarioSectionRef = useRef(null);
  const buscarPrendaSectionRef = useRef(null);
  const evidenciaSectionRef = useRef(null);
  const [barcodeTrigger, setBarcodeTrigger] = useState(0);
  const [scannedCodes, setScannedCodes] = useState([]);
  const [comparisonResult, setComparisonResult] = useState(null);
  const [lastScanFlash, setLastScanFlash] = useState("");
  const barcodeBufferRef = useRef("");
  const barcodeLastTimeRef = useRef(0);
  useEffect(() => { firstGarmentInputRef.current?.focus(); firstGarmentInputRef.current?.select(); }, [items.length]);
  useEffect(() => { document.title = "LavaGest"; }, []);
  const tabRef = useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  const modalRef = useRef(modal);
  useEffect(() => { modalRef.current = modal; }, [modal]);
  const ordersRef = useRef(orders);
  useEffect(() => { ordersRef.current = orders; }, [orders]);
  const showCalcRef = useRef(showCalc);
  useEffect(() => { showCalcRef.current = showCalc; }, [showCalc]);
  const calcInputModeRef = useRef(calcInputMode);
  useEffect(() => { calcInputModeRef.current = calcInputMode; }, [calcInputMode]);
  const calcDisplayRef = useRef(calcDisplay);
  useEffect(() => { calcDisplayRef.current = calcDisplay; }, [calcDisplay]);
  const calcOpRef = useRef(calcOp);
  useEffect(() => { calcOpRef.current = calcOp; }, [calcOp]);
  const calcPrevRef = useRef(calcPrev);
  useEffect(() => { calcPrevRef.current = calcPrev; }, [calcPrev]);
  const calcNewRef = useRef(calcNew);
  useEffect(() => { calcNewRef.current = calcNew; }, [calcNew]);
  const [calcLastScan, setCalcLastScan] = useState(null);
  useEffect(() => {
    const handleGlobalKeydown = (e) => {
      const active = document.activeElement;
      const isTyping = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT" || active.isContentEditable);

      const fKeyTabs = { F2: "entregas", F3: "expenses", F5: "report", F6: "inventario_comparativo", F7: "report", F8: "report" };
      if (e.key === "F1") {
        e.preventDefault();
        if (!isTyping) {
          setTab("orders");
          const defaultSvc = emptyItem.service;
          const defaultType = emptyItem.garment_type;
          const priceByService = precioByService[defaultSvc]?.[defaultType];
          const priceDefault = precioDefaults[defaultType];
          const defaultPrice = priceByService || priceDefault || "";
          setItems([{ ...emptyItem, price: defaultPrice }]);
          setNewOrder({ ...emptyOrder, delivery_date: getDeliveryDefault() }); lastAutoNotesRef.current = "";
          setModal("newOrder");
          setTimeout(()=>{phoneInputRef.current?.focus();},50);
        }
        return;
      }
      if (fKeyTabs[e.key]) {
        e.preventDefault();
        if (!isTyping) {
          setTab(fKeyTabs[e.key]);
          if (e.key === "F5") setTimeout(() => inventarioSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
          if (e.key === "F7") setTimeout(() => buscarPrendaSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
          if (e.key === "F8") setTimeout(() => evidenciaSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
        }
        return;
      }
      if (e.key === "F4") {
        e.preventDefault();
        if (!isTyping) {
          setShowManualOrder(true);
          setTimeout(() => { manualOrderNumberRef.current?.focus(); }, 50);
        }
        return;
      }
      if (e.key === "F12") {
        if (modalRef.current === "newOrder") {
          e.preventDefault();
          guardarImprimirBtnRef.current?.click();
        }
        return;
      }
      if (e.key === "Escape" && showCalcRef.current) {
        setCalcDisplay("0"); setCalcPrev(null); setCalcOp(null); setCalcNew(true);
        setCalcLastScan(null);
        return;
      }

      if (isTyping) { barcodeBufferRef.current = ""; return; }
      if (showCalcRef.current && calcInputModeRef.current === "manual") { return; }

      const now = Date.now();
      const gap = now - barcodeLastTimeRef.current;
      barcodeLastTimeRef.current = now;
      if (gap > 100) barcodeBufferRef.current = "";

      if (e.key === "Enter") {
        const code = fixScan(barcodeBufferRef.current.trim());
        barcodeBufferRef.current = "";
        if (code.length >= 3) {
          if (showCalcRef.current) {
            const order = ordersRef.current.find(o => (o.order_number||"").toUpperCase() === code.toUpperCase());
            if (order) {
              const saldo = getSaldo(order);
              const prevTotal = calcNewRef.current ? 0 : (parseFloat(calcDisplayRef.current) || 0);
              const nuevoTotal = parseFloat((prevTotal + saldo).toFixed(6));
              setCalcDisplay(String(nuevoTotal));
              setCalcPrev(null);
              setCalcOp(null);
              setCalcNew(false);
              setCalcLastScan({ code: order.order_number, amount: saldo, client: order.client_name });
              setTimeout(() => setCalcLastScan(null), 2500);
            } else {
              setCalcLastScan({ code, amount: null });
              setTimeout(() => setCalcLastScan(null), 2500);
            }
          } else if (tabRef.current === "inventario_comparativo") {
            setScannedCodes(prev => prev.some(c => c.toUpperCase() === code.toUpperCase()) ? prev : [...prev, code.toUpperCase()]);
            setLastScanFlash(code.toUpperCase());
            setTimeout(() => setLastScanFlash(""), 1200);
          } else {
            setTab("entregas");
            setEntregaSearch(code);
            setBarcodeTrigger(t => t + 1);
          }
        }
        return;
      }
      if (e.key.length === 1) barcodeBufferRef.current += e.key;
    };
    window.addEventListener("keydown", handleGlobalKeydown);
    return () => window.removeEventListener("keydown", handleGlobalKeydown);
  }, []);
  // Escáner con el cursor en el campo Teléfono de "Nueva orden": en vez de escribir el número de orden ahí,
  // cierra la orden nueva y manda a Entregas con ese número. Detecta el escáner por la velocidad (letras casi seguidas);
  // una persona escribiendo no lo activa, y no se bloquea ninguna tecla (solo se corrige el campo al terminar el escaneo).
  useEffect(() => {
    const st = { buf: "", last: 0, before: "" };
    const onKey = (e) => {
      const el = phoneInputRef.current;
      if (!el || e.target !== el) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const now = Date.now(); const gap = now - st.last; st.last = now;
      if (e.key === "Enter") {
        if (st.buf.length >= 5 && gap <= 80) {
          e.preventDefault(); e.stopPropagation();
          const code = fixScan(st.buf); const before = st.before; st.buf = "";
          setNewOrder(p => ({ ...p, phone: before }));
          setModal(null); setTab("entregas"); setEntregaSearch(code); setBarcodeTrigger(t => t + 1);
        } else { st.buf = ""; }
        return;
      }
      if (e.key.length !== 1) return;
      if (st.buf === "" || gap > 60) { st.buf = e.key; st.before = el.value; }
      else st.buf += e.key;
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  useEffect(() => { if (barcodeTrigger > 0) searchEntrega(); }, [barcodeTrigger]);
  useEffect(() => { loadGaleriaMedia(); }, []);
  useEffect(() => {
    if (entregaResult?.order_number) { getOrderMedia(entregaResult.order_number).then(setEntregaResultMedia); }
    else { setEntregaResultMedia([]); }
  }, [entregaResult?.order_number]);
  useEffect(() => { window.scrollTo(0, 0); mainContentRef.current?.scrollTo(0, 0); }, [tab]);
  useEffect(() => { if (user) loadData(); }, [user]);
  useEffect(() => { if (!user) setPin(""); }, [user]);
  useEffect(() => {
    const checkAutoLogout = () => {
      if (!user || user.role !== "admin") return;
      const [h, m] = adminAutoLogoutTime.split(":").map(Number);
      const now = new Date();
      const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h||0, m||0, 0);
      if (now < cutoff) return;
      let lastAutoLogout = "";
      try { lastAutoLogout = localStorage.getItem("adminAutoLogoutDate") || ""; } catch {}
      if (lastAutoLogout === today) return;
      try { localStorage.setItem("adminAutoLogoutDate", today); } catch {}
      setUser(null);
    };
    checkAutoLogout();
    const interval = setInterval(checkAutoLogout, 60000);
    return () => clearInterval(interval);
  }, [user, adminAutoLogoutTime]);
  useEffect(() => {
    if (!showInformeDiario) return;
    const existing = cajaBaseList.find(cb => cb.date === filterDate);
    setCajaBaseInput(existing ? String(existing.amount) : "");
  }, [showInformeDiario, filterDate, cajaBaseList]);

  const handleLogin = () => { if (selectedEmp && pin === selectedEmp.pin) { setUser(selectedEmp); setPinError(false); } else { setPinError(true); setPin(""); } };
  const createFirstEmployee = async () => {
    if (!firstEmpName.trim() || !firstEmpPin.trim()) { alert("Completa el nombre y el PIN"); return; }
    const res = await db.post("employees", { name: firstEmpName.trim(), pin: firstEmpPin.trim(), role: "admin", turno: "mañana" });
    if (Array.isArray(res) && res[0]) {
      setEmployees([res[0]]);
      setSelectedEmp(res[0]);
      setFirstEmpName("");
      setFirstEmpPin("");
    }
  };
  const totalGarments = (its) => its.reduce((s, i) => s + Number(i.quantity) * getPiecesPerUnit(i.garment_type), 0);
  const totalPrice = (its) => its.reduce((s, i) => s + Number(i.price) * Number(i.quantity), 0);
  const buildNotes = (its) => { const lines = its.map(it => { const found = conditions.filter(c => { const k=c.toLowerCase().replace(/\s+/g,"_"); return it[k]; }); const brandFound = shoeBrands.filter(b => { const k="marca_"+b.toLowerCase().replace(/\s+/g,"_"); return it[k]; }); const extraTxt = String(it.obs_extra||"").replace(/\|/g,"/").replace(/\s+/g," ").trim(); if (!found.length && !brandFound.length && !extraTxt) return null; const qty = Number(it.quantity)||1; const brandTxt = brandFound.length ? ` (${brandFound.join(", ")})` : ""; const detail = [found.join(", "), extraTxt].filter(Boolean).join(", "); return `${qty>1?qty+" ":""}${it.garment_type}${brandTxt}${detail?": "+detail:""}`; }).filter(Boolean); return lines.join(" | "); };
  const applyAutoNotes = (its) => {
    const newAuto = buildNotes(its);
    setNewOrder(p => {
      let manual = p.notes || "";
      if (lastAutoNotesRef.current && manual.endsWith(lastAutoNotesRef.current)) {
        manual = manual.slice(0, manual.length - lastAutoNotesRef.current.length);
        manual = manual.replace(/\s*\|\s*$/, "").trim();
      } else if (manual === lastAutoNotesRef.current) {
        manual = "";
      }
      lastAutoNotesRef.current = newAuto;
      const combined = [manual, newAuto].filter(Boolean).join(manual && newAuto ? " | " : "");
      return { ...p, notes: combined };
    });
  };

  useEffect(() => { const h = () => { try { reintentarFotosAuto(); } catch {} }; window.addEventListener("online", h); return () => window.removeEventListener("online", h); }, []);
  const saveOfflineQueue = (q) => { setOfflineQueue(q); try { localStorage.setItem("offlineQueue", JSON.stringify(q)); } catch {} };
  const getNextOfflineNumber = () => {
    let counter = 1;
    try { counter = Number(localStorage.getItem("offlineCounter") || "0") + 1; } catch {}
    try { localStorage.setItem("offlineCounter", String(counter)); } catch {}
    const d = new Date();
    return `OFF${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}-${String(counter).padStart(3,"0")}`;
  };
  const trySaveOrderOrQueue = async (orderPayload, itemsList, abonoRec) => {
    try {
      const res = await db.post("orders", orderPayload);
      if (!Array.isArray(res) || !res[0]) throw new Error("Respuesta inesperada del servidor");
      const orderId = res[0].id;
      for (const item of itemsList) await db.post("order_items", { order_id: orderId, garment_type: item.garment_type, quantity: Number(item.quantity), price: Number(item.price), color: (item.colors||[]).join(", "), service: item.service });
      if (abonoRec) {
        try {
          const ar = await db.post("abonos", { ...abonoRec, order_id: orderId });
          if (Array.isArray(ar) && ar[0]) setAbonos(prev => [...prev, ar[0]]);
          else throw new Error("abono no guardado");
        } catch {
          const rec = { ...abonoRec, order_id: orderId };
          saveOfflineActionQueue([...offlineActionQueue, { type: "abono", record: rec }]);
          setAbonos(prev => [...prev, { ...rec, id: `offline-abono-${Date.now()}` }]);
        }
      }
      return { ok: true, offline: false, order: res[0] };
    } catch (err) {
      const tempNumber = getNextOfflineNumber();
      const cleanItems = itemsList.map(it => ({ garment_type: it.garment_type, quantity: Number(it.quantity), price: Number(it.price), color: (it.colors||[]).join(", "), service: it.service }));
      const queuedOrder = { ...orderPayload, order_number: tempNumber, _tempId: tempNumber, _items: cleanItems, ...(abonoRec ? { _abonos: [abonoRec] } : {}) };
      saveOfflineQueue([...offlineQueue, queuedOrder]);
      const localId = `offline-${tempNumber}`;
      const localOrder = { ...orderPayload, id: localId, order_number: tempNumber, _offline: true };
      setOrders(prev => [localOrder, ...prev]);
      const localItems = cleanItems.map((it,i) => ({ ...it, id: `${localId}-${i}`, order_id: localId }));
      setOrderItems(prev => ({ ...prev, [localId]: localItems }));
      if (abonoRec) setAbonos(prev => [...prev, { ...abonoRec, order_id: localId, id: `offline-abono-${tempNumber}` }]);
      return { ok: true, offline: true, order: localOrder, itemsMap: { [localId]: localItems } };
    }
  };
  const saveOfflineActionQueue = (q) => { setOfflineActionQueue(q); try { localStorage.setItem("offlineActionQueue", JSON.stringify(q)); } catch {} };
  const syncOfflineQueue = async () => {
    if (offlineQueue.length === 0 || syncing) return;
    setSyncing(true);
    const queue = [...offlineQueue];
    const remaining = [];
    let syncedAny = false;
    for (const q of queue) {
      try {
        const { _items, _tempId, _partials, _abonos, ...orderPayload } = q;
        const res = await db.post("orders", orderPayload);
        if (Array.isArray(res) && res[0]) {
          const orderId = res[0].id;
          for (const item of _items) await db.post("order_items", { order_id: orderId, ...item });
          if (_partials && _partials.length) {
            for (const p of _partials) await db.post("partial_deliveries", { ...p, order_id: orderId });
          }
          if (_abonos && _abonos.length) {
            for (const ab of _abonos) {
              const ar = await db.post("abonos", { ...ab, order_id: orderId });
              if (!(Array.isArray(ar) && ar[0])) saveOfflineActionQueue([...JSON.parse(localStorage.getItem("offlineActionQueue") || "[]"), { type: "abono", record: { ...ab, order_id: orderId } }]);
            }
          }
          setAbonos(prev => prev.filter(a => a.order_id !== `offline-${_tempId}`));
          setOrders(prev => prev.filter(o => o.id !== `offline-${_tempId}`));
          setPartialDeliveries(prev => prev.filter(p => !(typeof p.id === "string" && p.id.startsWith("offline-partial-") && p.order_id === `offline-${_tempId}`)));
          syncedAny = true;
        } else {
          remaining.push(q);
        }
      } catch {
        remaining.push(q);
      }
    }
    saveOfflineQueue(remaining);
    if (syncedAny) await loadData();
    setSyncing(false);
  };
  const syncOfflineActionQueue = async () => {
    if (offlineActionQueue.length === 0 || syncing) return;
    setSyncing(true);
    const queue = [...offlineActionQueue];
    const remaining = [];
    let syncedAny = false;
    for (const a of queue) {
      try {
        if (a.type === "entrega_completa") {
          await db.patch("orders", a.orderId, a.orderPatch);
          for (const ip of a.itemPatches) await db.patch("order_items", ip.id, { delivered_qty: ip.delivered_qty });
          syncedAny = true;
        } else if (a.type === "abono") {
          const ar = await db.post("abonos", a.record);
          if (!(Array.isArray(ar) && ar[0])) throw new Error("abono no guardado");
          syncedAny = true;
        } else if (a.type === "entrega_parcial") {
          for (const ip of a.itemPatches) await db.patch("order_items", ip.id, { delivered_qty: ip.delivered_qty });
          const res = await db.post("partial_deliveries", a.partialRecord);
          if (Array.isArray(res) && res[0]) setPartialDeliveries(prev => prev.map(p => p.id === a.localPartialId ? res[0] : p));
          await db.patch("orders", a.orderId, a.orderPatch);
          syncedAny = true;
        }
      } catch {
        remaining.push(a);
      }
    }
    saveOfflineActionQueue(remaining);
    if (syncedAny) await loadData();
    setSyncing(false);
  };
  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => { window.removeEventListener("online", goOnline); window.removeEventListener("offline", goOffline); };
  }, []);
  useEffect(() => { if (isOnline) { syncOfflineQueue(); syncOfflineActionQueue(); } }, [isOnline]);
  useEffect(() => {
    if (offlineQueue.length === 0 && offlineActionQueue.length === 0) return;
    const interval = setInterval(() => { if (navigator.onLine) { syncOfflineQueue(); syncOfflineActionQueue(); } }, 30000);
    return () => clearInterval(interval);
  }, [offlineQueue.length, offlineActionQueue.length]);

  const buildPaymentInfo = (price) => {
    if (newOrder.paid_at_intake) return { note: `PAGADO ${fmtCOP(price)} (${PAY_LABELS[newOrder.payment_method] || "Efectivo"})`, abono: null };
    const a = Math.round(Number(newOrder.abono_amount) || 0);
    if (a <= 0) return { note: "", abono: null };
    if (a > Math.round(price)) return { error: `⚠️ El abono (${fmtCOP(a)}) es mayor que el total de la orden (${fmtCOP(price)}). Corrige el valor del abono.` };
    const method = newOrder.abono_method || "efectivo";
    return { note: `ABONO: ${fmtCOP(a)} (${PAY_LABELS[method] || method}) | SALDO: ${fmtCOP(price - a)}`, abono: { amount: a, payment_method: method, date: today, employee: user.name } };
  };
  const addOrder = async () => {
    if (!newOrder.client_name || items.length === 0) return;
    if (items.some(it => !(Number(it.quantity) > 0))) { alert("⚠️ Falta la cantidad (Cant.) de prendas en uno de los ítems. Escríbela antes de guardar."); return; }
    if (!newOrder.agencia_id && !newOrder.domiciliario_id && String(newOrder.phone||"").replace(/\D/g,"").length < 7) { alert("⚠️ Falta el número de teléfono del cliente. Escríbelo antes de guardar."); return; }
    setSaving(true);
    const pctDesc = getAgencyDiscountPctFor(newOrder.agencia_id);
    const itemsFinal = pctDesc ? items.map(it => ({ ...it, price: Math.round(Number(it.price) * (1 - pctDesc/100)) })) : items;
    const garments = totalGarments(itemsFinal), price = totalPrice(itemsFinal);
    const pay = buildPaymentInfo(price);
    if (pay.error) { alert(pay.error); setSaving(false); return; }
    const uniqueServices = [...new Set(itemsFinal.map(it => it.service))];
    const o = { client_name: newOrder.client_name, phone: newOrder.phone, status: newOrder.status, notes: [newOrder.notes, pay.note].filter(Boolean).join(" | "), delivery_date: newOrder.delivery_date, service: uniqueServices.join(","), employee: user.name, date: today, garments, price, agencia_id: newOrder.agencia_id || null, domiciliario_id: newOrder.domiciliario_id || null, a_domicilio: !!newOrder.a_domicilio, address: newOrder.address || "", paid_at_intake: !!newOrder.paid_at_intake, payment_method: newOrder.paid_at_intake ? newOrder.payment_method : null };
    const savedItems = [...itemsFinal];
    const result = await trySaveOrderOrQueue(o, itemsFinal, pay.abono);
    if (result.ok && !result.offline && !newOrder.agencia_id && !newOrder.domiciliario_id) {
      const existing = clients.find(c => c.phone === newOrder.phone);
      if (existing) { await db.patch("clients", existing.id, { total_orders: (existing.total_orders||0)+1 }); setClients(prev => prev.map(c => c.id === existing.id ? { ...c, total_orders: (c.total_orders||0)+1 } : c)); }
      else if (newOrder.client_name) { const nc = await db.post("clients", { name: newOrder.client_name, phone: newOrder.phone, email: "", total_orders: 1 }); if (Array.isArray(nc)) setClients(prev => [nc[0], ...prev]); }
    }
    setNewOrder({ ...emptyOrder, delivery_date: getDeliveryDefault() }); lastAutoNotesRef.current = "";
    setItems([{ ...emptyItem, price: precioDefaults[emptyItem.garment_type] || "" }]);
    setSaving(false);
    if (!result.offline) loadData();
    if (result.ok) {
      const imap = result.offline ? result.itemsMap : { [result.order.id]: savedItems.map((it,i) => ({ ...it, color: (it.colors||[]).join(", "), id: i, order_id: result.order.id })) };
      setSavedOrder({ order: result.order, itemsMap: imap });
      setModal("reciboOpciones");
    }
  };

  const getAgencyDiscountPctFor = (agenciaId) => {
    if (!agenciaId) return 0;
    const ag = agencies.find(a => a.id === agenciaId);
    return Number(ag?.discount_percent) || 0;
  };

  const addItem = () => { const defaultType = emptyItem.garment_type; const defaultSvc = emptyItem.service; const priceByService = precioByService[defaultSvc]?.[defaultType]; const priceDefault = precioDefaults[defaultType]; const defaultPrice = priceByService || priceDefault || ""; setItems(prev => [{ ...emptyItem, price: defaultPrice }, ...prev]); };
  const removeItem = (i) => setItems(prev => prev.filter((_, idx) => idx !== i));
  const updateItem = (i, field, val) => {
    setItems(prev => {
      let updated = prev.map((item, idx) => idx === i ? { ...item, [field]: val } : item);
      if (field === "garment_type" || field === "service") {
        const item = updated[i];
        const svc = field === "service" ? val : item.service;
        const gmt = field === "garment_type" ? val : item.garment_type;
        const priceByService = precioByService[svc]?.[gmt];
        const priceDefault = precioDefaults[gmt];
        const newPrice = priceByService || priceDefault || "";
        if (newPrice) updated = updated.map((it, idx) => idx === i ? { ...it, price: newPrice } : it);
      }
      if (field === "garment_type" && !String(val).toLowerCase().includes("tenis")) {
        const brandKeysClear = shoeBrands.map(b => "marca_"+b.toLowerCase().replace(/\s+/g,"_"));
        updated = updated.map((it, idx) => {
          if (idx !== i) return it;
          const clean = { ...it };
          brandKeysClear.forEach(k => { delete clean[k]; });
          return clean;
        });
      }
      const conditionKeys = conditions.map(c => c.toLowerCase().replace(/\s+/g,"_"));
      const brandKeys = shoeBrands.map(b => "marca_"+b.toLowerCase().replace(/\s+/g,"_"));
      if (conditionKeys.includes(field) || brandKeys.includes(field) || field === "obs_extra") applyAutoNotes(updated);
      if (field === "garment_type") {
        applyAutoNotes(updated);
      }
      if (field === "garment_type") {
        const maxExtra = Math.max(0, ...updated.map(it => getExtraDays(it.garment_type)));
        const newDate = addBusinessDaysSkippingHolidays(new Date(), 2 + maxExtra);
        setNewOrder(p => ({ ...p, delivery_date: `${newDate.getFullYear()}-${String(newDate.getMonth()+1).padStart(2,"0")}-${String(newDate.getDate()).padStart(2,"0")}` }));
      }
      return updated;
    });
  };

  const addExpense = async () => { setSaving(true); const res = await db.post("expenses", { ...newExpense, amount: Number(newExpense.amount) }); if (Array.isArray(res)) setExpenses(prev => [res[0], ...prev]); if (newExpense.payment_method === "efectivo") openCashDrawer("gasto", newExpense.concept); setNewExpense({ concept: "", amount: "", date: today, category: "insumos", payment_method: "efectivo" }); setModal(null); setSaving(false); };
  const deleteExpense = async (id) => { await db.patch("expenses", id, { eliminado: true }); setExpenses(prev => prev.map(e => e.id === id ? { ...e, eliminado: true } : e)); };
  const addAdvance = async () => {
    if (!newAdvance.employee_id || !newAdvance.amount) return;
    setSaving(true);
    const emp = employees.find(e => e.id === newAdvance.employee_id);
    const res = await db.post("employee_advances", { employee_id: newAdvance.employee_id, employee_name: emp?.name || "", amount: Number(newAdvance.amount), date: newAdvance.date, note: newAdvance.note, payment_method: newAdvance.payment_method, created_by: user.name });
    if (Array.isArray(res) && res[0]) setAdvances(prev => [res[0], ...prev]);
    setNewAdvance({ employee_id: "", amount: "", date: today, note: "", payment_method: "efectivo" });
    setModal(null); setSaving(false);
  };
  const deleteAdvance = async (id) => {
    const ok = await checkClave("eliminar"); if (!ok) return;
    if (!window.confirm("¿Eliminar este adelanto?")) return;
    await db.delete("employee_advances", id);
    setAdvances(prev => prev.filter(a => a.id !== id));
  };
  const getCajaBase = (date) => cajaBaseList.find(cb => cb.date === date);
  const addDonationLoss = async () => {
    if (!newDonationLoss.description) return;
    setSaving(true);
    const res = await db.post("donations_losses", { ...newDonationLoss, quantity: Number(newDonationLoss.quantity)||0, estimated_value: Number(newDonationLoss.estimated_value)||0, employee: user.name });
    if (Array.isArray(res) && res[0]) setDonationsLosses(prev => [res[0], ...prev]);
    setNewDonationLoss({ type: "donacion", description: "", quantity: "", estimated_value: "", foundation_name: "", order_number: "", client_name: "", date: today, notes: "" });
    setModal(null); setSaving(false);
  };
  const deleteDonationLoss = async (id) => {
    const ok = await checkClave("eliminar"); if (!ok) return;
    if (!window.confirm("¿Eliminar este registro?")) return;
    await db.delete("donations_losses", id);
    setDonationsLosses(prev => prev.filter(d => d.id !== id));
  };
  const deleteAbono = async (abono) => {
    const ok = await checkClave("eliminar el abono"); if (!ok) return;
    if (!window.confirm(`¿Eliminar el abono de $${Math.round(Number(abono.amount)).toLocaleString()} del ${abono.date}? El saldo de la orden volverá a subir.`)) return;
    await db.delete("abonos", abono.id);
    setAbonos(prev => prev.filter(a => a.id !== abono.id));
  };
  const saveCajaBase = async (date, amount) => {
    setSavingBase(true);
    const existing = getCajaBase(date);
    if (existing) {
      await db.patch("caja_base", existing.id, { amount: Number(amount), employee: user.name });
      setCajaBaseList(prev => prev.map(cb => cb.id === existing.id ? { ...cb, amount: Number(amount), employee: user.name } : cb));
    } else {
      const res = await db.post("caja_base", { date, amount: Number(amount), employee: user.name });
      if (Array.isArray(res) && res[0]) setCajaBaseList(prev => [...prev, res[0]]);
    }
    setSavingBase(false);
  };
  const addClient = async () => { setSaving(true); const res = await db.post("clients", { ...newClient, total_orders: 0 }); if (Array.isArray(res)) setClients(prev => [res[0], ...prev]); setNewClient({ name: "", phone: "", email: "" }); setModal(null); setSaving(false); };
  const deleteClient = async (id) => { setClients(prev => prev.filter(c => c.id !== id)); await db.delete("clients", id); };
  const updateClient = async () => { if (!editingClient) return; await db.patch("clients", editingClient.id, { name: editingClient.name, phone: editingClient.phone, email: editingClient.email }); setClients(prev => prev.map(c => c.id === editingClient.id ? { ...c, ...editingClient } : c)); setEditingClient(null); };
  const addAgency = async () => { if (!newAgency.name) return; setSaving(true); const res = await db.post("agencies", { ...newAgency, discount_percent: Number(newAgency.discount_percent)||0 }); if (Array.isArray(res) && res[0]) setAgencies(prev => [res[0], ...prev]); setNewAgency({ name: "", phone: "", contact_name: "", address: "", discount_percent: "" }); setModal(null); setSaving(false); };
  const deleteAgency = async (id) => { const ok = await checkClave("eliminar"); if (!ok) return; if (!window.confirm("¿Eliminar esta agencia? Sus órdenes históricas no se borran.")) return; await db.delete("agencies", id); setAgencies(prev => prev.filter(a => a.id !== id)); };
  const updateAgency = async () => { if (!editingAgency) return; await db.patch("agencies", editingAgency.id, { name: editingAgency.name, phone: editingAgency.phone, contact_name: editingAgency.contact_name, address: editingAgency.address, discount_percent: Number(editingAgency.discount_percent)||0 }); setAgencies(prev => prev.map(a => a.id === editingAgency.id ? { ...a, ...editingAgency, discount_percent: Number(editingAgency.discount_percent)||0 } : a)); setEditingAgency(null); };
  const addDomiciliario = async () => { if (!newDomiciliario.name) return; setSaving(true); const res = await db.post("domiciliarios", newDomiciliario); if (Array.isArray(res) && res[0]) setDomiciliarios(prev => [res[0], ...prev]); setNewDomiciliario({ name: "", phone: "", contact_name: "", address: "" }); setModal(null); setSaving(false); };
  const deleteDomiciliario = async (id) => { const ok = await checkClave("eliminar"); if (!ok) return; if (!window.confirm("¿Eliminar este domiciliario? Sus órdenes históricas no se borran.")) return; await db.delete("domiciliarios", id); setDomiciliarios(prev => prev.filter(d => d.id !== id)); };
  const updateDomiciliario = async () => { if (!editingDomiciliario) return; await db.patch("domiciliarios", editingDomiciliario.id, { name: editingDomiciliario.name, phone: editingDomiciliario.phone, contact_name: editingDomiciliario.contact_name, address: editingDomiciliario.address }); setDomiciliarios(prev => prev.map(d => d.id === editingDomiciliario.id ? { ...d, ...editingDomiciliario } : d)); setEditingDomiciliario(null); };
  // Guarda una copia de la orden ANTES de borrarla, para saber qué se eliminó y quién lo hizo.
  // Si la tabla deleted_orders_log todavía no existe, no pasa nada: el borrado sigue normal.
  const logDeletedOrder = async (order, origen) => {
    try {
      const its = orderItems[order.id] || [];
      const abonado = abonos.filter(a => a.order_id === order.id).reduce((sum, a) => sum + Number(a.amount || 0), 0);
      const res = await db.post("deleted_orders_log", {
        order_number: order.order_number, client_name: order.client_name, phone: order.phone,
        status: order.status, price: Number(order.price) || 0, garments: Number(order.garments) || 0,
        order_date: order.date || null, delivery_date: order.delivery_date || null, abonado,
        items: its.map(it => `${it.quantity}x ${it.garment_type}${it.color ? " " + it.color : ""} $${Math.round(Number(it.price) || 0)}`).join(" | "),
        notes: order.notes || "", deleted_by: user?.name || "", origen, date: today
      });
      if (Array.isArray(res) && res[0]) { setDeletedOrdersLog(prev => [res[0], ...prev]); return true; }
      console.error("Registro de borrado rechazado:", res);
      alert("⚠️ La acción se hizo, pero NO se pudo guardar en el registro de órdenes eliminadas.\n\nLo más probable: falta crear la tabla 'deleted_orders_log' en Supabase (corre el SQL del registro) o le falta alguna columna.\n\nDetalle: " + (res && (res.message || res.hint || res.details) || "respuesta inesperada"));
      return false;
    } catch (e) {
      console.error("No se pudo registrar el borrado:", e);
      alert("⚠️ La acción se hizo, pero NO se pudo guardar en el registro de órdenes eliminadas (sin conexión o error de Supabase).");
      return false;
    }
  };
  const deleteLogEntry = async (l) => {
    const ok = await checkClave("eliminar del registro"); if (!ok) return;
    if (!window.confirm(`¿Quitar del registro la orden ${shownOrderNum(l.order_number)||""} de ${l.client_name || ""}? Solo se borra la anotación del registro, no hay forma de recuperarla.`)) return;
    await db.delete("deleted_orders_log", l.id);
    setDeletedOrdersLog(prev => prev.filter(x => x.id !== l.id));
  };
  const deleteOrder = async (id) => {
    const orderToLog = orders.find(o => o.id === id);
    if (orderToLog) await logDeletedOrder(orderToLog, "Tabla de órdenes");
    setOrders(prev => prev.filter(o => o.id !== id));
    setOrderItems(prev => { const next = { ...prev }; delete next[id]; return next; });
    setAbonos(prev => prev.filter(a => a.order_id !== id));
    setPartialDeliveries(prev => prev.filter(p => p.order_id !== id));
    await db.deleteBy("order_items", "order_id", id);
    await db.deleteBy("abonos", "order_id", id);
    await db.deleteBy("partial_deliveries", "order_id", id);
    await db.delete("orders", id);
  };

  const searchEntrega = () => {
    const q = fixScan(entregaSearch.trim()).toLowerCase(); if (!q) return;
    const byOrder = findOrderByNum(orders, q);
    const results = byOrder ? [byOrder] : orders.filter(o => o.phone?.toLowerCase().includes(q));
    setEntregaResults(results);
    setEntregaResult(null); setEntregaConfirmed(false); setEntregaSinRecibo(false); setEntregaPayment("");
    setShowParcialForm(false); setParcialQtys({}); setParcialConfirmedInfo(null); setParcialPayment("");
    setEntregaDate(today); setParcialDate(today); setEntregaMultiDate(today); setEntregaMultiPayment(""); setEntregaMultiSinRecibo(false); setEntregaMultiPaymentByOrder({}); setSelectedEntregas([]);
    const yaSinRecibo = results.filter(o => o.status === "entregado" && o.sin_recibo);
    if (yaSinRecibo.length > 0) {
      const msg = yaSinRecibo.map(o => {
        const fecha = o.delivered_at ? new Date(o.delivered_at + "T00:00:00").toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : "fecha desconocida";
        return `Orden ${shownOrderNum(o.order_number)||"—"}: entregada SIN RECIBO el ${fecha} por ${o.delivered_by || "—"}.`;
      }).join("\n");
      alert("⚠️ ATENCIÓN — Esta orden ya fue entregada SIN RECIBO:\n\n" + msg + "\n\nSi el cliente presenta el comprobante físico, verifica bien antes de entregar nuevamente.");
    }
  };

  const confirmarEntrega = async () => {
    if (!entregaResult) return;
    if (!entregaPayment) { alert("⚠️ Selecciona un método de pago antes de confirmar la entrega."); return; }
    const fotoP = capturarFotoAuto(); // foto de quien retira la ropa
    const patchBody = { status: "entregado", payment_method: entregaPayment, sin_recibo: entregaSinRecibo, delivered_at: entregaDate, delivered_by: user.name };
    const its = orderItems[entregaResult.id] || [];
    const pendientes = its.filter(it => (Number(it.delivered_qty)||0) < Number(it.quantity));
    const isOfflineOrder = String(entregaResult.id).startsWith("offline-");

    if (isOfflineOrder) {
      const newQueue = offlineQueue.map(q => q.order_number === entregaResult.order_number
        ? { ...q, ...patchBody, _items: (q._items||[]).map((it,idx) => ({ ...it, delivered_qty: Number(its[idx]?.quantity)||it.delivered_qty })) }
        : q
      );
      saveOfflineQueue(newQueue);
    } else {
      try {
        await db.patch("orders", entregaResult.id, patchBody);
        for (const it of pendientes) await db.patch("order_items", it.id, { delivered_qty: Number(it.quantity) });
      } catch (err) {
        saveOfflineActionQueue([...offlineActionQueue, { type: "entrega_completa", orderId: entregaResult.id, orderPatch: patchBody, itemPatches: pendientes.map(it => ({ id: it.id, delivered_qty: Number(it.quantity) })) }]);
      }
    }

    setOrders(prev => prev.map(o => o.id === entregaResult.id ? { ...o, ...patchBody } : o));
    setEntregaResult(prev => ({ ...prev, ...patchBody }));
    setEntregaConfirmed(true);
    fotoP.then(b => subirFotoAuto(b, "entrega", [entregaResult.order_number]));
    if (entregaPayment === "efectivo") openCashDrawer("entrega", entregaResult.order_number || "");
    if (entregaSinRecibo) printConstanciaSinRecibo(entregaResult, null);
    if (pendientes.length) {
      setOrderItems(prev => ({ ...prev, [entregaResult.id]: its.map(it => ({ ...it, delivered_qty: Number(it.quantity) })) }));
    }
  };

  const confirmarEntregaParcial = async () => {
    if (!entregaResult) return;
    const its = orderItems[entregaResult.id] || [];
    const seleccionados = its.map(it => ({ it, qty: Math.min(Number(parcialQtys[it.id])||0, Number(it.quantity)-(Number(it.delivered_qty)||0)) })).filter(x => x.qty > 0);
    if (seleccionados.length === 0) { alert("⚠️ No ingresaste ninguna cantidad. Escribe cuántas prendas se lleva el cliente antes de confirmar."); return; }
    if (!parcialPayment) { alert("⚠️ Selecciona un método de pago antes de confirmar la entrega parcial."); return; }
    setSavingParcial(true);
    const fotoP = capturarFotoAuto(); // foto de quien retira (entrega parcial)
    const amount = seleccionados.reduce((s,x) => s + x.qty*Number(x.it.price), 0);
    const itemsSummary = seleccionados.map(x => `${x.qty} ${x.it.garment_type}${x.it.color?" "+x.it.color:""}`).join(", ");

    const updatedItems = its.map(it => {
      const sel = seleccionados.find(x => x.it.id === it.id);
      if (!sel) return it;
      return { ...it, delivered_qty: (Number(it.delivered_qty)||0) + sel.qty };
    });

    const fullyDelivered = updatedItems.every(it => (Number(it.delivered_qty)||0) >= Number(it.quantity));
    const orderPatch = fullyDelivered
      ? { status: "entregado", payment_method: parcialPayment, delivered_at: parcialDate, delivered_by: user.name }
      : { status: "parcial" };
    const partialRecord = { order_id: entregaResult.id, date: parcialDate, items_summary: itemsSummary, amount, payment_method: parcialPayment, employee: user.name };
    const isOfflineOrder = String(entregaResult.id).startsWith("offline-");

    if (isOfflineOrder) {
      const newQueue = offlineQueue.map(q => q.order_number === entregaResult.order_number
        ? { ...q, ...orderPatch, _items: (q._items||[]).map((it,idx) => ({ ...it, delivered_qty: Number(updatedItems[idx]?.delivered_qty)||it.delivered_qty })), _partials: [...(q._partials||[]), partialRecord] }
        : q
      );
      saveOfflineQueue(newQueue);
      setPartialDeliveries(prev => [...prev, { ...partialRecord, id: `offline-partial-${Date.now()}` }]);
    } else {
      try {
        for (const x of seleccionados) await db.patch("order_items", x.it.id, { delivered_qty: (Number(x.it.delivered_qty)||0) + x.qty });
        const res = await db.post("partial_deliveries", partialRecord);
        if (Array.isArray(res) && res[0]) setPartialDeliveries(prev => [...prev, res[0]]);
        await db.patch("orders", entregaResult.id, orderPatch);
      } catch (err) {
        const localPartialId = `offline-partial-${Date.now()}`;
        saveOfflineActionQueue([...offlineActionQueue, {
          type: "entrega_parcial",
          orderId: entregaResult.id,
          itemPatches: seleccionados.map(x => ({ id: x.it.id, delivered_qty: (Number(x.it.delivered_qty)||0)+x.qty })),
          partialRecord,
          orderPatch,
          localPartialId,
        }]);
        setPartialDeliveries(prev => [...prev, { ...partialRecord, id: localPartialId }]);
      }
    }

    setOrderItems(prev => ({ ...prev, [entregaResult.id]: updatedItems }));
    setOrders(prev => prev.map(o => o.id === entregaResult.id ? { ...o, ...orderPatch } : o));
    setEntregaResult(prev => ({ ...prev, ...orderPatch }));
    if (parcialPayment === "efectivo") openCashDrawer("entrega_parcial", entregaResult.order_number || "");

    const pendientes = updatedItems.filter(it => (Number(it.delivered_qty)||0) < Number(it.quantity));
    setParcialConfirmedInfo({
      itemsSummary, amount, fullyDelivered,
      pendientesSummary: pendientes.map(it => `${Number(it.quantity)-(Number(it.delivered_qty)||0)} ${it.garment_type}${it.color?" "+it.color:""}`).join(", "),
      saldo: Math.max(0, Number(entregaResult.price) - getAbonado(entregaResult.id) - (getParcialPagado(entregaResult.id)+amount)),
    });
    setParcialQtys({});
    setShowParcialForm(false);
    setSavingParcial(false);
    fotoP.then(b => subirFotoAuto(b, "entrega", [entregaResult.order_number]));
  };

  const printOrder = (order, itemsMap) => {
    const its = (itemsMap || orderItems)[order.id] || [];
    const hora = new Date().toLocaleTimeString('es-CO', {hour:'2-digit',minute:'2-digit'});
    const w = window.open("", "_blank", "width=400,height=800");
    if (!w) { alert("No se pudo abrir la ventana de impresión. Si estás en la app de escritorio, revisa que QZ Tray esté corriendo y conectado."); return; }
    w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title></title>
    <script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.5/dist/barcodes/JsBarcode.code128.min.js"><\/script>
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      html, body { width:80mm; }
      body {
        font-family: 'Courier New', Courier, monospace;
        font-size: 13px;
        color: #000;
        background: #fff;
        padding: 2mm 3mm;
        width: 80mm;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .center { text-align: center; }
      .right { text-align: right; }
      .bold { font-weight: bold; }
      .big { font-size: 16px; font-weight: bold; }
      .negocio-nombre { font-size: 19px; font-weight: bold; }
      .huge { font-size: 24px; font-weight: bold; letter-spacing: 3px; margin: 6px 0; }
      .line { border-top: 1px dashed #000; margin: 5px 0; }
      .line-solid { border-top: 1px solid #000; margin: 3px 0; }
      table { width: 100%; border-collapse: collapse; font-size: 13px; }
      td { padding: 2px 1px; vertical-align: top; }
      .small { font-size: 11px; }
      .obs { font-size: 9px; }
      .legal { font-size: 10px; text-align: justify; margin-top: 4px; line-height: 1.35; }
      #barcode { display: block; width: 100%; max-width: 180px; margin: 4px auto; }
      @page { size: 80mm auto; margin: 0; }
      @media print {
        html, body { width: 80mm; margin: 0; padding: 2mm 3mm; }
      }
    </style></head><body>
      <div class="center">
        <div style="font-size:11px">Factura No.: ${factOrderNum(order.order_number)}</div>
        ${logoEnRecibo && negocioLogo ? `<img src="${negocioLogo}" style="width:60px;height:60px;object-fit:cover;border-radius:6px;margin:4px 0" />` : ''}
        <div class="negocio-nombre">${negocioNombre.toUpperCase()}</div>
        <div style="font-size:11px;margin-top:2px">${negocioDireccion}</div>
        <div style="font-size:11px">${reciboSubtitulo}</div>
        <div class="huge">*${shownOrderNum(order.order_number)}*</div>
        <svg id="barcode"></svg>
      </div>
      <script>
        JsBarcode("#barcode","${order.order_number||''}",{format:"CODE128",width:2,height:48,displayValue:false,margin:2});
      <\/script>
      <div class="line"></div>
      <table>
        <tr><td class="bold">Atendido Por:</td><td>${(order.employee||"—").toUpperCase()}</td></tr>
        <tr><td class="bold">Fecha Entrada:</td><td>${order.date||"—"}</td></tr>
        <tr><td class="bold">Hora:</td><td>${hora}</td></tr>
      </table>
      <div class="line"></div>
      <div class="center" style="font-size:15px;font-weight:bold;background:#000;color:#fff;padding:4px 0;margin:4px 0">FECHA DE ENTREGA: ${order.delivery_date||"—"}</div>
      <div class="line"></div>
      <table>
        <tr><td class="bold">Cliente</td><td>${(order.client_name||"—").toUpperCase()}</td></tr>
        <tr><td class="bold">Telefono</td><td>${order.phone||"—"}</td></tr>
        ${order.a_domicilio && order.address ? `<tr><td class="bold">Direccion</td><td>${order.address.toUpperCase()}</td></tr>` : ''}
      </table>
      <div class="line"></div>
      <table>
        <tr>
          <td class="bold" style="width:36%">Prenda</td>
          <td class="bold" style="width:28%">Servicio</td>
          <td class="bold right" style="width:10%">Cant</td>
          <td class="bold right" style="width:26%">Total</td>
        </tr>
        <tr><td colspan="4"><div class="line-solid"></div></td></tr>
        ${its.map(it => {
          const svcLabel = it.service === 'lavado_normal' ? 'LAV. NORMAL' : it.service === 'planchado' ? 'PLANCHADO' : it.service === 'tintura' ? 'TINTURA' : it.service === 'secado' ? 'SECADO' : (it.service||"").toUpperCase();
          const total = Math.round(Number(it.price) * Number(it.quantity));
          const color = it.color ? it.color.toUpperCase() : '';
          return `<tr>
            <td>${(it.garment_type||"").toUpperCase().substring(0,13)}</td>
            <td>${svcLabel}</td>
            <td class="right">${it.quantity}</td>
            <td class="right">$${total.toLocaleString('es-CO')}</td>
          </tr>${color ? `<tr><td colspan="4" class="small">${color}</td></tr>` : ''}<tr><td colspan="4"><div class="line"></div></td></tr>`;
        }).join('')}
      </table>
      <div class="line"></div>
      <table>
        <tr><td class="bold big">Total a Pagar</td><td class="right bold big">$${Math.round(Number(order.price)).toLocaleString('es-CO')}</td></tr>
        <tr><td class="bold">No. Piezas</td><td class="right bold">${order.garments}</td></tr>
      </table>
      ${order.notes ? `<div class="line"></div><div class="obs"><b>Obs:</b> ${order.notes.toUpperCase()}</div>` : ''}
      ${mostrarMensajeTemporada && mensajeTemporada ? `<div class="line"></div><div class="center" style="font-size:${mensajeTemporadaTamano==="muy_grande"?22:mensajeTemporadaTamano==="grande"?17:13}px;font-weight:${mensajeTemporadaNegrita?700:400};padding:8px;border:2px dashed #999;border-radius:8px;margin:4px 0">${MENSAJE_DECORACIONES[mensajeTemporadaDecoracion]?.emoji||""} ${mensajeTemporada} ${MENSAJE_DECORACIONES[mensajeTemporadaDecoracion]?.emoji||""}</div>` : ''}
      <div class="line"></div>
      <div class="small center">RESPONDEMOS POR SUS PRENDAS SOLO POR 30 DIAS</div>
      <div class="legal">${reciboLegal}</div>
      <br/><br/>
    </body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => { w.print(); }, 900);
  };

  const generateReciboImage = (order, itemsMap) => {
    return new Promise((resolve) => {
      const its = (itemsMap || orderItems)[order.id] || [];
      const div = document.createElement("div");
      div.style.cssText = "position:fixed;left:-9999px;top:0;width:300px;background:#fff;padding:16px;font-family:Courier New,monospace;font-size:11px;color:#000;";
      div.innerHTML = `
        <div style="text-align:center;margin-bottom:8px">
          <div style="font-weight:bold;font-size:13px">Factura No.: ${factOrderNum(order.order_number)}</div>
          ${logoEnRecibo && negocioLogo ? `<img src="${negocioLogo}" style="width:60px;height:60px;object-fit:cover;border-radius:8px;margin-bottom:4px" />` : ''}
          <div style="font-weight:bold;font-size:15px;margin:4px 0">${negocioNombre.toUpperCase()}</div>
          <div>${negocioDireccion}</div>
          <div style="font-size:10px">${reciboSubtitulo}</div>
          <div style="font-weight:bold;font-size:20px;letter-spacing:2px;margin:6px 0">*${shownOrderNum(order.order_number)}*</div>
        </div>
        <hr style="border:1px dashed #000;margin:6px 0"/>
        <table style="width:100%;font-size:10px">
          <tr><td><b>Atendido Por:</b></td><td>${(order.employee||"").toUpperCase()}</td></tr>
          <tr><td><b>Fecha Entrada:</b></td><td>${order.date||""}</td></tr>
          <tr><td><b>Hora:</b></td><td>${new Date().toLocaleTimeString('es-CO', {hour:'2-digit',minute:'2-digit'})}</td></tr>
        </table>
        <div style="text-align:center;font-size:14px;font-weight:bold;background:#000;color:#fff;padding:5px 0;margin:6px 0;border-radius:4px">FECHA DE ENTREGA: ${order.delivery_date||""}</div>
        <table style="width:100%;font-size:10px">
          <tr><td><b>Cliente:</b></td><td>${(order.client_name||"").toUpperCase()}</td></tr>
          <tr><td><b>Teléfono:</b></td><td>${order.phone||""}</td></tr>
          ${order.a_domicilio && order.address ? `<tr><td><b>📍 Dirección:</b></td><td>${order.address.toUpperCase()}</td></tr>` : ''}
        </table>
        <hr style="border:1px dashed #000;margin:6px 0"/>
        <table style="width:100%;font-size:10px;border-collapse:collapse">
          <tr style="border-bottom:1px solid #000"><th style="text-align:left">Prenda</th><th style="text-align:left">Serv.</th><th style="text-align:right">Cant</th><th style="text-align:right">Total</th></tr>
          ${its.map(it => {
            const svc = it.service==="lavado_normal"?"LAV.NOR":it.service==="planchado"?"PLANCH":it.service==="lavado_express"?"EXPRESS":it.service==="secado"?"SECADO":"";
            const color = it.color ? it.color.toUpperCase() : '';
            return `<tr><td>${(it.garment_type||"").toUpperCase().substring(0,10)}</td><td>${svc}</td><td style="text-align:right">${it.quantity}</td><td style="text-align:right">$${Math.round(Number(it.price)*Number(it.quantity)).toLocaleString("es-CO")}</td></tr>${color ? `<tr><td colspan="4" style="font-size:9px;color:#555;padding-top:0">${color}</td></tr>` : ''}`;
          }).join("")}
        </table>
        <hr style="border:1px dashed #000;margin:6px 0"/>
        <div style="display:flex;justify-content:space-between;font-weight:bold;font-size:13px"><span>Total a Pagar</span><span>$${Math.round(Number(order.price)).toLocaleString("es-CO")}</span></div>
        <div style="display:flex;justify-content:space-between"><span>No. Piezas</span><span>${order.garments}</span></div>
        ${order.notes ? `<hr style="border:1px dashed #000;margin:6px 0"/><div style="font-size:9px"><b>Obs:</b> ${order.notes.toUpperCase()}</div>` : ''}
        ${mostrarMensajeTemporada && mensajeTemporada ? `<hr style="border:1px dashed #000;margin:6px 0"/><div style="font-size:${mensajeTemporadaTamano==="muy_grande"?18:mensajeTemporadaTamano==="grande"?14:11}px;font-weight:${mensajeTemporadaNegrita?700:400};text-align:center;padding:6px;border:2px dashed #999;border-radius:6px">${MENSAJE_DECORACIONES[mensajeTemporadaDecoracion]?.emoji||""} ${mensajeTemporada} ${MENSAJE_DECORACIONES[mensajeTemporadaDecoracion]?.emoji||""}</div>` : ''}
        <hr style="border:1px dashed #000;margin:6px 0"/>
        <div style="font-size:8px;text-align:center;margin-top:4px">${reciboLegal}</div>
      `;
      document.body.appendChild(div);
      window.html2canvas(div, { scale: 2, backgroundColor: "#ffffff" }).then(canvas => {
        document.body.removeChild(div);
        canvas.toBlob(blob => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `recibo_${shownOrderNum(order.order_number)||"orden"}.png`;
          a.click();
          URL.revokeObjectURL(url);
          resolve();
        }, "image/png");
      });
    });
  };

  // Enviar el recibo por WhatsApp de una orden ya creada (aunque ya se haya impreso)
  const enviarReciboWA = async (o, itemsMap = null) => {
    const phone = (o.phone || "").replace(/[^0-9]/g, "");
    if (!phone) { alert("⚠️ Esta orden no tiene número de teléfono."); return; }
    await generateReciboImage(o, itemsMap);
    const partes = ["Hola " + o.client_name + ", adjunto su recibo de " + negocioNombre + ".", "Orden: " + shownOrderNum(o.order_number), "Total: $" + Math.round(Number(o.price)), "Entrega: " + (o.delivery_date || ""), "Gracias por preferirnos!"];
    openExternal(getWhatsAppUrl(negocioPais + phone, partes.join(String.fromCharCode(10))));
    if (!String(o.id).startsWith("offline-")) {
      try { await db.patch("orders", o.id, { recibo_enviado: "whatsapp" }); } catch {}
    }
    setOrders(prev => prev.map(ord => ord.id === o.id ? { ...ord, recibo_enviado: "whatsapp" } : ord));
    setEntregaResult(prev => prev && prev.id === o.id ? { ...prev, recibo_enviado: "whatsapp" } : prev);
  };

  const startCamera = async () => {
    setCameraError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true });
      cameraStreamRef.current = stream;
      if (videoElRef.current) { videoElRef.current.srcObject = stream; await videoElRef.current.play().catch(()=>{}); }
    } catch (e) {
      setCameraError(e.name === "NotAllowedError" ? "Debes darle permiso al navegador para usar la cámara." : "No se pudo abrir la cámara: " + e.message);
    }
  };
  const stopCamera = () => {
    if (cameraStreamRef.current) { cameraStreamRef.current.getTracks().forEach(t => t.stop()); cameraStreamRef.current = null; }
    if (recordTimerRef.current) { clearInterval(recordTimerRef.current); recordTimerRef.current = null; }
    setIsRecording(false);
    setRecordSeconds(0);
  };
  const closeCameraPanel = () => { stopCamera(); setShowCamera(false); };
  const handleEnterAdvance = (e) => {
    if (e.key !== "Enter") return;
    const tag = e.target.tagName;
    if (tag === "TEXTAREA" || tag === "BUTTON" || tag === "A") return;
    e.preventDefault();
    const container = e.currentTarget;
    const focusables = Array.from(container.querySelectorAll('input:not([type="checkbox"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'))
      .filter(el => el.offsetParent !== null);
    const idx = focusables.indexOf(e.target);
    if (idx > -1 && idx < focusables.length - 1) {
      const next = focusables[idx + 1];
      next.focus();
      if (next.select) next.select();
    }
  };
  const startDragCamera = (e) => {
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const panelEl = document.getElementById("camera-panel");
    const rect = panelEl ? panelEl.getBoundingClientRect() : { left: window.innerWidth-368, top: window.innerHeight-500 };
    dragStateRef.current = { startX: clientX, startY: clientY, startLeft: rect.left, startTop: rect.top };
    const onMove = (ev) => {
      const cx = ev.touches ? ev.touches[0].clientX : ev.clientX;
      const cy = ev.touches ? ev.touches[0].clientY : ev.clientY;
      const dx = cx - dragStateRef.current.startX, dy = cy - dragStateRef.current.startY;
      const panelW = panelEl ? panelEl.offsetWidth : 340;
      const panelH = panelEl ? panelEl.offsetHeight : 400;
      let newLeft = dragStateRef.current.startLeft + dx;
      let newTop = dragStateRef.current.startTop + dy;
      newLeft = Math.max(0, Math.min(window.innerWidth - panelW, newLeft));
      newTop = Math.max(0, Math.min(window.innerHeight - panelH, newTop));
      setCameraPanelPos({ x: newLeft, y: newTop });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchmove", onMove);
    window.addEventListener("touchend", onUp);
  };
  const startResizeCamera = (e) => {
    e.stopPropagation();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const panelEl = document.getElementById("camera-panel");
    const rect = panelEl ? panelEl.getBoundingClientRect() : { width: 340, height: 400 };
    resizeStateRef.current = { startX: clientX, startY: clientY, startW: rect.width, startH: rect.height };
    const onMove = (ev) => {
      const cx = ev.touches ? ev.touches[0].clientX : ev.clientX;
      const cy = ev.touches ? ev.touches[0].clientY : ev.clientY;
      const dx = cx - resizeStateRef.current.startX, dy = cy - resizeStateRef.current.startY;
      const newW = Math.max(260, Math.min(window.innerWidth - 20, resizeStateRef.current.startW + dx));
      const newH = Math.max(300, Math.min(window.innerHeight - 20, resizeStateRef.current.startH + dy));
      setCameraPanelSize({ width: newW, height: newH });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchmove", onMove);
    window.addEventListener("touchend", onUp);
  };
  const takePhoto = () => {
    if (!videoElRef.current || !canvasElRef.current) return;
    const video = videoElRef.current, canvas = canvasElRef.current;
    // Se reduce a máx. 1280 px del lado largo y se comprime (JPG 0.7): ~70% menos peso que antes
    const sc = Math.min(1, 1280 / Math.max(video.videoWidth || 1, video.videoHeight || 1));
    canvas.width = Math.round(video.videoWidth * sc); canvas.height = Math.round(video.videoHeight * sc);
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) return;
      const id = Date.now() + "-" + Math.random();
      setCapturedMedia(prev => [{ id, type: "photo", blob, previewUrl: URL.createObjectURL(blob), orderNumber: "", uploading: false, uploaded: false }, ...prev]);
    }, "image/jpeg", 0.7);
  };
  const startRecording = () => {
    if (!cameraStreamRef.current) return;
    recordedChunksRef.current = [];
    let mr;
    // Video liviano: ~0.8 Mbps de imagen y 64 kbps de audio
    const mrOpts = { videoBitsPerSecond: 800000, audioBitsPerSecond: 64000 };
    try { mr = new MediaRecorder(cameraStreamRef.current, { mimeType: "video/webm;codecs=vp8,opus", ...mrOpts }); }
    catch { try { mr = new MediaRecorder(cameraStreamRef.current, mrOpts); } catch { mr = new MediaRecorder(cameraStreamRef.current); } }
    mr.ondataavailable = e => { if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data); };
    mr.onstop = () => {
      const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
      const id = Date.now() + "-" + Math.random();
      setCapturedMedia(prev => [{ id, type: "video", blob, previewUrl: URL.createObjectURL(blob), orderNumber: "", uploading: false, uploaded: false }, ...prev]);
    };
    mediaRecorderRef.current = mr;
    mr.start();
    setIsRecording(true);
    setRecordSeconds(0);
    let secs = 0;
    recordTimerRef.current = setInterval(() => { secs++; setRecordSeconds(secs); if (secs >= 60) stopRecording(); }, 1000); // máx. 60 s por video
  };
  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") mediaRecorderRef.current.stop();
    if (recordTimerRef.current) { clearInterval(recordTimerRef.current); recordTimerRef.current = null; }
    setIsRecording(false);
  };
  const discardCapturedMedia = (id) => setCapturedMedia(prev => prev.filter(m => m.id !== id));
  // ---- Foto automática (ingreso / entrega) ----
  const esFotoAuto = (m) => /\/(ingreso|entrega)_/.test(m?.url || "");
  const etiquetaFotoAuto = (m) => (m?.evento === "ingreso" || /\/ingreso_/.test(m?.url || "")) ? "🧍 Ingreso" : (m?.evento === "entrega" || /\/entrega_/.test(m?.url || "")) ? "✅ Entrega" : "";
  // Foto desde la cámara de seguridad a través del programa puente (se reduce a 720 px y se comprime)
  const fotoDesdePuente = async () => {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 9000);
    try {
      const r = await fetch(fotoPuenteUrl, { signal: ctrl.signal, cache: "no-store" });
      if (!r.ok) throw new Error("el puente respondió " + r.status + " (" + (await r.text()).slice(0, 120) + ")");
      const blob = await r.blob();
      const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("imagen inválida")); im.src = URL.createObjectURL(blob); });
      const sc = Math.min(1, 720 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      return await new Promise(res => c.toBlob(b => res(b), "image/jpeg", 0.55));
    } finally { clearTimeout(t); }
  };
  const capturarFotoAuto = async (forzar = false) => {
    if (!fotoAuto && !forzar) return null;
    let errPuente = "";
    if (fotoFuente === "puente") {
      try { return await fotoDesdePuente(); }
      catch (e) { errPuente = e.name === "AbortError" ? "el puente no respondió a tiempo" : e.message; } // si falla, intenta con la webcam
    }
    let stream = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("este navegador no permite usar la cámara");
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" }, audio: false });
      const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = stream;
      await v.play();
      await new Promise(r => setTimeout(r, 700)); // deja que la cámara ajuste la luz
      const sc = Math.min(1, 480 / Math.max(v.videoWidth || 1, v.videoHeight || 1));
      const c = document.createElement("canvas");
      c.width = Math.round((v.videoWidth || 480) * sc); c.height = Math.round((v.videoHeight || 360) * sc);
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      return await new Promise(res => c.toBlob(b => res(b), "image/jpeg", 0.55));
    } catch (e) {
      if (!fotoAutoAvisoRef.current || forzar) { fotoAutoAvisoRef.current = true; alert("⚠️ No se pudo tomar la foto automática (" + (errPuente ? "cámara de seguridad: " + errPuente + "; webcam: " : "") + (e.name === "NotAllowedError" ? "falta dar permiso a la cámara en el navegador" : e.message) + "). La orden se guardó normal."); }
      return null;
    } finally { if (stream) stream.getTracks().forEach(t => t.stop()); }
  };
  const subirUnaFotoAuto = async (path, blob, orderNumber) => {
    if (RUNS_IN_TAURI) {
      // Versión de escritorio: no hay Supabase Storage; la foto se guarda como texto (base64) en el registro
      const dataUrl = await blobToDataUrl(blob);
      if (!dataUrl) throw new Error("no se pudo leer la foto");
      const rowL = await db.post("order_media", { order_number: orderNumber, type: "photo", url: dataUrl, employee: user?.name || "", date: today, evento: /\/ingreso_/.test(path) ? "ingreso" : "entrega" });
      if (!(Array.isArray(rowL) && rowL[0])) throw new Error("no se guardó el registro");
      return;
    }
    const r = await fetch(`${SUPABASE_URL}/storage/v1/object/evidencias/${path}`, { method: "POST", headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "image/jpeg" }, body: blob });
    if (!r.ok) throw new Error("subida " + r.status);
    const url = `${SUPABASE_URL}/storage/v1/object/public/evidencias/${path}`;
    const row = await db.post("order_media", { order_number: orderNumber, type: "photo", url, employee: user?.name || "", date: today });
    if (!(Array.isArray(row) && row[0])) throw new Error("no se guardó el registro");
  };
  const blobToDataUrl = (blob) => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(blob); });
  const reintentarFotosAuto = async () => {
    let q = []; try { q = JSON.parse(localStorage.getItem("fotoAutoQueue") || "[]"); } catch {}
    if (!q.length) return;
    const rest = [];
    for (const it of q) {
      try { const b = await (await fetch(it.dataUrl)).blob(); await subirUnaFotoAuto(it.path, b, it.order_number); }
      catch { rest.push(it); }
    }
    try { localStorage.setItem("fotoAutoQueue", JSON.stringify(rest)); } catch {}
  };
  // evento: "ingreso" | "entrega". Una foto separada por orden (así borrar una no afecta a las demás).
  const subirFotoAuto = async (blob, evento, orderNumbers) => {
    if (!blob) return;
    const nums = [...new Set((orderNumbers || []).filter(n => n && !/^OFF\d/i.test(String(n))))];
    for (const n of nums) {
      const path = `${today}/${evento}_${String(n).replace(/[^\w-]/g, "")}_${Date.now()}.jpg`;
      try { await subirUnaFotoAuto(path, blob, n); }
      catch {
        const dataUrl = await blobToDataUrl(blob); if (!dataUrl) continue;
        try { const q = JSON.parse(localStorage.getItem("fotoAutoQueue") || "[]"); q.push({ path, order_number: n, dataUrl }); localStorage.setItem("fotoAutoQueue", JSON.stringify(q.slice(-30))); } catch {}
      }
    }
    reintentarFotosAuto();
  };
  const probarFotoAuto = async () => {
    const b = await capturarFotoAuto(true);
    if (b) {
      const u = URL.createObjectURL(b);
      const w = window.open(u, "_blank", "width=700,height=560");
      if (!w) alert(`✅ Funciona. La foto pesa ${Math.round(b.size / 1024)} KB.`);
      else setTimeout(() => alert(`✅ Funciona${fotoFuente === "puente" ? " (cámara de seguridad)" : " (webcam)"}. La foto pesa ${Math.round(b.size / 1024)} KB. Se abrió una ventana para que la veas.`), 400);
    }
  };

  // ---- Copia local en el computador (Chrome/Edge) ----
  const idbCarpeta = (modo, val) => new Promise(res => {
    try {
      const rq = indexedDB.open("lavagest_fs", 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore("h");
      rq.onerror = () => res(null);
      rq.onsuccess = () => {
        try {
          const st = rq.result.transaction("h", modo === "set" ? "readwrite" : "readonly").objectStore("h");
          const r = modo === "set" ? st.put(val, "dir") : st.get("dir");
          r.onsuccess = () => res(r.result || null); r.onerror = () => res(null);
        } catch { res(null); }
      };
    } catch { res(null); }
  });
  const elegirCarpetaLocal = async () => {
    if (!window.showDirectoryPicker) { alert("Este navegador no permite guardar en una carpeta. Usa Chrome o Edge en el computador."); return; }
    try {
      const h = await window.showDirectoryPicker({ mode: "readwrite" });
      await idbCarpeta("set", h);
      setCarpetaLocalNombre(h.name); setCopiaLocalFotos(true);
      try { localStorage.setItem("carpetaLocalNombre", h.name); localStorage.setItem("copiaLocalFotos", "true"); } catch {}
    } catch {}
  };
  const toggleCopiaLocal = (v) => { setCopiaLocalFotos(v); try { localStorage.setItem("copiaLocalFotos", String(v)); } catch {} };
  const guardarCopiaLocal = async (item) => {
    try {
      const h = await idbCarpeta("get");
      if (!h) return "Aún no has elegido la carpeta del computador.";
      let perm = await h.queryPermission({ mode: "readwrite" });
      if (perm !== "granted") perm = await h.requestPermission({ mode: "readwrite" });
      if (perm !== "granted") return "El navegador no dio permiso para escribir en la carpeta.";
      const sub = await h.getDirectoryHandle(today.slice(0, 7), { create: true });
      const num = String(item.orderNumber || "sin-orden").replace(/[^\w-]/g, "");
      const fname = `${num}_${today}_${item.type === "photo" ? "foto" : "video"}_${Date.now()}.${item.type === "photo" ? "jpg" : "webm"}`;
      const fh = await sub.getFileHandle(fname, { create: true });
      const w = await fh.createWritable(); await w.write(item.blob); await w.close();
      return "";
    } catch (e) { return e.message || "error desconocido"; }
  };
  const borrarFilasEvidencia = async (rows) => {
      const marker = "/evidencias/";
      let borrados = 0, fallos = 0;
      for (let i = 0; i < rows.length; i += 50) {
        const lote = rows.slice(i, i + 50);
        const prefixes = lote.map(r => { const ix = (r.url || "").indexOf(marker); return ix === -1 ? null : r.url.slice(ix + marker.length); }).filter(Boolean);
        let okStorage = true;
        if (prefixes.length) {
          try {
            const r = await fetch(`${SUPABASE_URL}/storage/v1/object/evidencias`, { method: "DELETE", headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ prefixes }) });
            okStorage = r.ok;
          } catch { okStorage = false; }
        }
        if (!okStorage) { fallos += lote.length; continue; } // si no se pudo borrar el archivo, no se borra la fila
        for (const r of lote) { try { await db.delete("order_media", r.id); borrados++; } catch { fallos++; } }
      }
      return { borrados, fallos };
  };
  const limpiarEvidenciaVieja = async () => {
    const dias = Math.max(7, Number(diasEvidencia) || 60);
    const ok = await checkClave(`borrar evidencia de más de ${dias} días`); if (!ok) return;
    setLimpiandoEvidencia(true);
    try {
      const lim = new Date(); lim.setDate(lim.getDate() - dias);
      const cutoff = `${lim.getFullYear()}-${String(lim.getMonth() + 1).padStart(2, "0")}-${String(lim.getDate()).padStart(2, "0")}`;
      const limA = new Date(); limA.setDate(limA.getDate() - Math.max(7, Number(diasFotoAuto) || 120));
      const cutoffAuto = `${limA.getFullYear()}-${String(limA.getMonth() + 1).padStart(2, "0")}-${String(limA.getDate()).padStart(2, "0")}`;
      const cutoffMax = cutoffAuto > cutoff ? cutoffAuto : cutoff;
      const rowsAll = await db.get("order_media", `&date=lt.${cutoffMax}`);
      const rows = Array.isArray(rowsAll) ? rowsAll.filter(r => esFotoAuto(r) ? r.date < cutoffAuto : r.date < cutoff) : rowsAll;
      if (!Array.isArray(rows)) { alert("❌ No se pudo consultar la evidencia."); setLimpiandoEvidencia(false); return; }
      if (rows.length === 0) { alert(`No hay evidencia para borrar (manual anterior a ${cutoff}, automática anterior a ${cutoffAuto}).`); setLimpiandoEvidencia(false); return; }
      if (!window.confirm(`Se borrarán ${rows.length} archivos de Supabase (fotos/videos manuales anteriores a ${cutoff} y fotos automáticas de ingreso/entrega anteriores a ${cutoffAuto}).\n\nSi tienes activada la copia en el computador, esos archivos seguirán allí. No se puede deshacer. ¿Continuar?`)) { setLimpiandoEvidencia(false); return; }
      const { borrados, fallos } = await borrarFilasEvidencia(rows);
      setGaleriaMedia(prev => prev.filter(m => esFotoAuto(m) ? m.date >= cutoffAuto : m.date >= cutoff));
      alert(`✅ Limpieza lista: ${borrados} archivos borrados${fallos ? ` · ${fallos} no se pudieron borrar (intenta de nuevo)` : ""}.`);
    } catch (e) { alert("❌ " + e.message); }
    setLimpiandoEvidencia(false);
  };
  const borrarEvidenciaPorRango = async () => {
    if (!borrarDesde || !borrarHasta) { alert("⚠️ Elige las dos fechas (desde y hasta)."); return; }
    if (borrarDesde > borrarHasta) { alert("⚠️ La fecha 'desde' no puede ser mayor que la fecha 'hasta'."); return; }
    const tipoTxt = borrarTipo === "manuales" ? "fotos y videos manuales" : borrarTipo === "auto" ? "fotos automáticas de ingreso/entrega" : "TODA la evidencia (manual y automática)";
    const ok = await checkClave(`borrar ${tipoTxt} del ${borrarDesde} al ${borrarHasta}`); if (!ok) return;
    setLimpiandoEvidencia(true);
    try {
      const all = await db.get("order_media", `&date=gte.${borrarDesde}&date=lte.${borrarHasta}`);
      if (!Array.isArray(all)) { alert("❌ No se pudo consultar la evidencia."); setLimpiandoEvidencia(false); return; }
      const rows = all.filter(r => borrarTipo === "todas" ? true : borrarTipo === "auto" ? esFotoAuto(r) : !esFotoAuto(r));
      if (rows.length === 0) { alert("No hay evidencia de ese tipo en ese rango de fechas."); setLimpiandoEvidencia(false); return; }
      const nAuto = rows.filter(esFotoAuto).length;
      if (!window.confirm(`Se borrarán ${rows.length} archivos de Supabase (${nAuto} fotos automáticas y ${rows.length - nAuto} manuales) del ${borrarDesde} al ${borrarHasta}.\n\nNo se puede deshacer. ¿Continuar?`)) { setLimpiandoEvidencia(false); return; }
      const { borrados, fallos } = await borrarFilasEvidencia(rows);
      const ids = new Set(rows.map(r => r.id));
      setGaleriaMedia(prev => prev.filter(m => !ids.has(m.id)));
      alert(`✅ Listo: ${borrados} archivos borrados${fallos ? ` · ${fallos} no se pudieron borrar (intenta de nuevo)` : ""}.`);
    } catch (e) { alert("❌ " + e.message); }
    setLimpiandoEvidencia(false);
  };
  const borrarSeleccionadas = async () => {
    const rows = galeriaMedia.filter(m => galeriaSel.includes(m.id));
    if (rows.length === 0) { alert("Marca primero las fotos o videos que quieres borrar."); return; }
    const ok = await checkClave(`borrar ${rows.length} archivo(s) de evidencia seleccionados`); if (!ok) return;
    if (!window.confirm(`Se borrarán ${rows.length} archivos de Supabase. No se puede deshacer. ¿Continuar?`)) return;
    setLimpiandoEvidencia(true);
    try {
      const { borrados, fallos } = await borrarFilasEvidencia(rows);
      const ids = new Set(rows.map(r => r.id));
      setGaleriaMedia(prev => prev.filter(m => !ids.has(m.id)));
      setEntregaResultMedia(prev => prev.filter(m => !ids.has(m.id)));
      setGaleriaSel([]);
      alert(`✅ Listo: ${borrados} archivos borrados${fallos ? ` · ${fallos} no se pudieron borrar (intenta de nuevo)` : ""}.`);
    } catch (e) { alert("❌ " + e.message); }
    setLimpiandoEvidencia(false);
  };
  const saveCapturedMedia = async (id) => {
    const item = capturedMedia.find(m => m.id === id);
    if (!item) return;
    setCapturedMedia(prev => prev.map(m => m.id === id ? { ...m, uploading: true } : m));
    let avisoLocal = "";
    if (copiaLocalFotos) { const er = await guardarCopiaLocal(item); if (er) avisoLocal = er; }
    try {
      let publicUrl;
      if (RUNS_IN_TAURI) {
        // En la versión local no hay Supabase Storage — la foto/video se
        // guarda directo como texto (base64) dentro del mismo registro,
        // así queda incluida automáticamente en los respaldos.
        publicUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(item.blob);
        });
      } else {
        const ext = item.type === "photo" ? "jpg" : "webm";
        const path = `${today}/${item.type}-${item.id}.${ext}`;
        const uploadRes = await fetch(`${SUPABASE_URL}/storage/v1/object/evidencias/${path}`, {
          method: "POST",
          headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": item.type === "photo" ? "image/jpeg" : "video/webm" },
          body: item.blob
        });
        if (!uploadRes.ok) throw new Error("No se pudo subir el archivo (revisa que el bucket 'evidencias' exista y sea público)");
        publicUrl = `${SUPABASE_URL}/storage/v1/object/public/evidencias/${path}`;
      }
      await db.post("order_media", { order_number: item.orderNumber || null, type: item.type, url: publicUrl, employee: user?.name || "", date: today });
      setCapturedMedia(prev => prev.map(m => m.id === id ? { ...m, uploading: false, uploaded: true } : m));
      if (avisoLocal) alert("⚠️ Se subió a la nube, pero NO se pudo guardar la copia en el computador: " + avisoLocal);
    } catch (e) {
      setCapturedMedia(prev => prev.map(m => m.id === id ? { ...m, uploading: false } : m));
      alert("❌ " + e.message);
    }
  };
  const getOrderMedia = async (orderNumber) => {
    try { const res = await db.get("order_media", `&order_number=eq.${orderNumber}`); return Array.isArray(res) ? res : []; }
    catch { return []; }
  };
  const loadGaleriaMedia = async () => {
    setGaleriaLoading(true);
    try {
      const res = await db.get("order_media", `&date=gte.${galeriaDesde}&date=lte.${galeriaHasta}`);
      setGaleriaMedia(Array.isArray(res) ? res : []);
    } catch { setGaleriaMedia([]); }
    setGaleriaLoading(false);
  };
  const deleteMediaItem = async (item) => {
    const ok = await checkClave("eliminar esta evidencia"); if (!ok) return;
    if (!window.confirm("¿Eliminar esta foto/video? No se puede deshacer.")) return;
    try {
      const marker = "/evidencias/";
      const idx = RUNS_IN_TAURI ? -1 : item.url.indexOf(marker);
      if (idx !== -1) {
        const path = item.url.slice(idx + marker.length);
        await fetch(`${SUPABASE_URL}/storage/v1/object/evidencias/${path}`, {
          method: "DELETE",
          headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
        });
      }
    } catch (e) { console.error("No se pudo borrar el archivo del almacenamiento:", e); }
    await db.delete("order_media", item.id);
    setGaleriaMedia(prev => prev.filter(m => m.id !== item.id));
    setEntregaResultMedia(prev => prev.filter(m => m.id !== item.id));
  };
  const logoToEscPosRaster = async (dataUrl, maxWidthDots = 200) => {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = dataUrl;
    });

    // Paso 1: dibujar a resolución original y recortar el espacio en blanco/transparente sobrante
    const rawCanvas = document.createElement("canvas");
    rawCanvas.width = img.width; rawCanvas.height = img.height;
    const rawCtx = rawCanvas.getContext("2d");
    rawCtx.drawImage(img, 0, 0);
    const rawData = rawCtx.getImageData(0, 0, img.width, img.height).data;

    let minX = img.width, minY = img.height, maxX = 0, maxY = 0;
    let foundContent = false;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const idx = (y * img.width + x) * 4;
        const r = rawData[idx], g = rawData[idx+1], b = rawData[idx+2], a = rawData[idx+3];
        const isBlankPixel = a < 20 || (r > 245 && g > 245 && b > 245);
        if (!isBlankPixel) {
          foundContent = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (!foundContent) { minX = 0; minY = 0; maxX = img.width - 1; maxY = img.height - 1; }
    const pad = Math.round(Math.max(img.width, img.height) * 0.03);
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(img.width - 1, maxX + pad); maxY = Math.min(img.height - 1, maxY + pad);
    const cropW = maxX - minX + 1, cropH = maxY - minY + 1;

    // Paso 2: reescalar el recorte al ancho final y convertir a blanco y negro
    let w = Math.min(cropW, maxWidthDots);
    w = w - (w % 8);
    if (w < 8) w = 8;
    const maxHeightDots = 250; // evita logos desproporcionadamente altos que traben la impresora
    let h = Math.max(1, Math.round(cropH * (w / cropW)));
    if (h > maxHeightDots) {
      h = maxHeightDots;
      w = Math.max(8, Math.round(cropW * (h / cropH)));
      w = w - (w % 8);
      if (w < 8) w = 8;
    }
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(rawCanvas, minX, minY, cropW, cropH, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h).data;

    const widthBytes = w / 8;
    const bytes = new Uint8Array(widthBytes * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const r = imageData[idx], g = imageData[idx+1], b = imageData[idx+2], a = imageData[idx+3];
        const gray = a < 128 ? 255 : (0.299*r + 0.587*g + 0.114*b);
        if (gray < 150) {
          const byteIndex = y * widthBytes + Math.floor(x/8);
          const bitIndex = 7 - (x % 8);
          bytes[byteIndex] |= (1 << bitIndex);
        }
      }
    }
    const GS = "\x1D";
    const xL = widthBytes & 0xFF, xH = (widthBytes >> 8) & 0xFF;
    const yL = h & 0xFF, yH = (h >> 8) & 0xFF;
    let out = GS + "v0" + String.fromCharCode(0) + String.fromCharCode(xL) + String.fromCharCode(xH) + String.fromCharCode(yL) + String.fromCharCode(yH);
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  };
  const saveConfig = async (key, value) => {
    const strValue = typeof value === "string" ? value : JSON.stringify(value);
    try { localStorage.setItem(key, strValue); } catch {}
    try {
      await db.setConfig(key, strValue);
      return true;
    } catch (e) { console.error("No se pudo guardar en config:", key, e); return false; }
  };
  const configSaveTimersRef = useRef({});
  const saveConfigDebounced = (key, value, delay = 800) => {
    if (configSaveTimersRef.current[key]) clearTimeout(configSaveTimersRef.current[key]);
    configSaveTimersRef.current[key] = setTimeout(() => saveConfig(key, value), delay);
  };
  const openCashDrawer = async (reason = "otro", detail = "") => {
    const hora = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
    try {
      if (!window.qz) throw new Error("QZ Tray no disponible");
      if (!window.qz.websocket.isActive()) await window.qz.websocket.connect();
      const config = window.qz.configs.create(nombreImpresora);
      const kick = "\x1B\x70\x00\x19\xFA";
      await window.qz.print(config, [{ type: 'raw', format: 'plain', data: kick }]);
      const res = await db.post("cash_drawer_log", { date: today, time: hora, reason, detail, employee: user?.name || "" });
      if (Array.isArray(res) && res[0]) setCashDrawerLog(prev => [res[0], ...prev]);
    } catch (e) {
      console.error("No se pudo abrir el cajón monedero:", e);
    }
  };

  const printOrderQZ = async (order, itemsMap, copies = 2) => {
    const its = (itemsMap || orderItems)[order.id] || [];
    const hora = new Date().toLocaleTimeString('es-CO', {hour:'2-digit',minute:'2-digit'});
    const normalize = (txt) => String(txt).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^\x00-\x7F]/g,"").toUpperCase();

    // ESC/POS commands
    const ESC = "\x1B";
    const GS = "\x1D";
    const RESET = ESC + "@";
    const CENTER = ESC + "a\x01";
    const LEFT = ESC + "a\x00";
    const BOLD_ON = ESC + "E\x01";
    const BOLD_OFF = ESC + "E\x00";
    const BIG_ON = GS + "!\x11";   // double width + double height
    const NAME_BIG = GS + "!\x21"; // double width + triple height (para el nombre del negocio)
    const CLIENT_BIG = GS + "!\x01"; // doble ancho, alto normal (para el nombre del cliente)
    const BIG_OFF = GS + "!\x00";
    const SMALL = ESC + "M\x01";   // small font
    const NORMAL_FONT = ESC + "M\x00";
    const CUT = GS + "V\x41\x00";
    const LF = "\n";
    const LINE = "-".repeat(anchoRecibo);
    const W = anchoRecibo;

    const rpad = (left, right) => {
      const l = normalize(String(left));
      const r = normalize(String(right));
      const spaces = Math.max(1, W - l.length - r.length);
      return l + " ".repeat(spaces) + r;
    };

    let data = "";
    data += RESET;
    data += ESC + "3\x18";  // reduce line spacing to 24 dots
    if (logoEnRecibo && negocioLogo) {
      try {
        const logoRaster = await logoToEscPosRaster(negocioLogo, Math.min(200, Math.round(anchoRecibo * 4.2)));
        data += CENTER + logoRaster + LF;
      } catch (e) { console.error("No se pudo imprimir el logo:", e); }
    }
    // Header - centered bold
    data += CENTER + BOLD_ON;
    data += "Factura No.: " + factOrderNum(order.order_number) + LF;
    data += BOLD_OFF;
    data += LF;
    data += BOLD_ON + BIG_ON;
    data += normalize(negocioNombre).toUpperCase() + LF;
    data += BIG_OFF + BOLD_OFF;
    data += normalize(negocioDireccion) + LF;
    // Wrap subtitulo
    const subWords = normalize(reciboSubtitulo).split(" ");
    let subLine = "";
    subWords.forEach(word => {
      if ((subLine + " " + word).trim().length <= W) {
        subLine = (subLine + " " + word).trim();
      } else {
        data += subLine + LF;
        subLine = word;
      }
    });
    if (subLine) data += subLine + LF;
    data += LF;

    // Order number, tamaño y cuadro de asteriscos configurables por computador
    // El tamaño se pone al final (marcador) porque la copia de la lavandería lleva el número más grueso
    const sizeCmdOf = (n) => { const m = Math.max(1, Math.min(8, Number(n) || 2)) - 1; return String.fromCharCode((m << 4) | m); };
    const NUM_MARK = "@@NUMSIZE@@";
    const numSizeCmd = NUM_MARK;
    const sideLine = "*" + " ".repeat(Math.max(0, anchoRecibo - 2)) + "*";
    data += BOLD_ON;
    if (numeroOrdenCuadro) {
      data += "*".repeat(anchoRecibo) + LF;
      data += sideLine + LF;
    }
    data += GS + "!" + numSizeCmd;
    data += shownOrderNum(order.order_number) + LF;
    data += GS + "!\x00";
    if (numeroOrdenCuadro) {
      data += sideLine + LF;
      data += "*".repeat(anchoRecibo) + LF;
    }
    data += BOLD_OFF;

    // Barcode
    data += CENTER;
    data += GS + "h\x50";          // barcode height 80px
    data += GS + "w\x02";          // barcode width
    data += GS + "H\x00";          // no text below
    data += GS + "k\x49";          // CODE128
    const barcodeData = order.order_number || "";
    data += String.fromCharCode(barcodeData.length) + barcodeData;
    data += LF;

    // Info section - left aligned
    data += LEFT;
    data += LINE + LF;
    data += rpad("Atendido Por:", normalize(order.employee||"")) + LF;
    data += rpad("Fecha Entrada:", order.date||"") + LF;
    data += rpad("Hora:", hora) + LF;
    data += LINE + LF;
    data += CENTER + BOLD_ON + BIG_ON;
    data += "ENTREGA: " + (order.delivery_date||"") + LF;
    data += BIG_OFF + BOLD_OFF + LEFT;
    data += LINE + LF;
    const infoMult = Math.max(1, Math.min(8, Number(nombreTelTamano) || 1));
    if (infoMult <= 1) {
      data += BOLD_ON + rpad("Cliente:", normalize(order.client_name||"")) + BOLD_OFF + LF;
      data += rpad("Telefono:", order.phone||"") + LF;
    } else {
      const im = infoMult - 1;
      const infoSizeCmd = String.fromCharCode((im << 4) | im);
      data += "Cliente:" + LF;
      data += GS + "!" + infoSizeCmd + BOLD_ON;
      data += normalize(order.client_name||"") + LF;
      data += GS + "!\x00" + BOLD_OFF;
      data += "Telefono:" + LF;
      data += GS + "!" + infoSizeCmd;
      data += (order.phone||"") + LF;
      data += GS + "!\x00";
    }
    if (order.a_domicilio && order.address) data += rpad("Direccion:", normalize(order.address)) + LF;
    data += LINE + LF;

    // Items header
    data += BOLD_ON;
    data += "Prenda         Servicio  Cant  Total" + LF;
    data += BOLD_OFF;
    data += LINE + LF;

    // Items
    its.forEach(it => {
      const svc = it.service === 'lavado_normal' ? 'LAV.NOR' : it.service === 'planchado' ? 'PLANCH' : it.service === 'tintura' ? 'TINTURA' : it.service === 'secado' ? 'SECADO' : (it.service||"").toUpperCase().substring(0,7);
      const total = "$" + Math.round(Number(it.price)*Number(it.quantity)).toLocaleString('es-CO');
      const prenda = normalize(it.garment_type||"").toUpperCase().substring(0,13);
      const cant = String(it.quantity);
      const p1 = Math.max(1, 15 - prenda.length);
      const p2 = Math.max(1, 10 - svc.length);
      const p3 = Math.max(1, 6 - cant.length);
      data += prenda + " ".repeat(p1) + svc + " ".repeat(p2) + cant + " ".repeat(p3) + total + LF;
      if (it.color) data += "  " + normalize(it.color).toUpperCase() + LF;
      data += LINE + LF;
    });

    // Totals
    data += LF;
    data += BOLD_ON;
    data += rpad("Total a Pagar:", "$" + Math.round(Number(order.price)).toLocaleString('es-CO')) + LF;
    data += BOLD_OFF;
    data += rpad("No. Piezas:", String(order.garments)) + LF;
    data += LINE + LF;
    if (order.notes) {
      data += NORMAL_FONT;
      data += SMALL;
      data += "Obs: " + normalize(order.notes) + LF;
      data += NORMAL_FONT;
      data += LINE + LF;
    }
    if (mostrarMensajeTemporada && mensajeTemporada) {
      const sizeCmd = mensajeTemporadaTamano === "muy_grande" ? (GS + "!\x22") : mensajeTemporadaTamano === "grande" ? (GS + "!\x11") : (GS + "!\x00");
      const borderChar = MENSAJE_DECORACIONES[mensajeTemporadaDecoracion]?.asciiChar || "";
      data += CENTER + GS + "!\x00";
      if (borderChar) data += borderChar.repeat(anchoRecibo) + LF;
      data += sizeCmd;
      if (mensajeTemporadaNegrita) data += BOLD_ON;
      data += normalize(mensajeTemporada) + LF;
      if (mensajeTemporadaNegrita) data += BOLD_OFF;
      data += GS + "!\x00";
      if (borderChar) data += borderChar.repeat(anchoRecibo) + LF;
      data += LEFT;
      data += LINE + LF;
    }

    // Footer
    data += CENTER + BOLD_ON;
    data += "RESPONDEMOS POR SUS PRENDAS" + LF;
    data += "SOLO POR 30 DIAS" + LF;
    data += BOLD_OFF + LEFT;
    data += LF;

    // Legal text - smallest font, ancho proporcional al de la impresora, justificado
    const LEGALW = Math.round(anchoRecibo * (56/42));
    const FONT_B = ESC + "M\x01";
    const FONT_A = ESC + "M\x00";
    const TINY = GS + "!\x00" + ESC + "M\x01";
    data += CENTER + TINY;
    const legalNorm = normalize(reciboLegal);
    const legalWords = legalNorm.split(" ");
    const legalLines = [];
    let currentWords = [];
    let currentLen = 0;
    legalWords.forEach(word => {
      const addLen = currentWords.length === 0 ? word.length : currentLen + 1 + word.length;
      if (addLen <= LEGALW) { currentWords.push(word); currentLen = addLen; }
      else { legalLines.push(currentWords); currentWords = [word]; currentLen = word.length; }
    });
    if (currentWords.length) legalLines.push(currentWords);
    const justifyLine = (words, width) => {
      if (words.length === 1) return words[0];
      const wordsLen = words.reduce((s,w)=>s+w.length,0);
      const totalSpaces = Math.max(words.length-1, width - wordsLen);
      const gaps = words.length - 1;
      const baseSpace = Math.floor(totalSpaces / gaps);
      let extra = totalSpaces - baseSpace*gaps;
      let line = words[0];
      for (let i=1;i<words.length;i++){
        let spaces = baseSpace + (extra > 0 ? 1 : 0);
        if (extra > 0) extra--;
        line += " ".repeat(Math.max(1,spaces)) + words[i];
      }
      return line;
    };
    legalLines.forEach((lineWords, idx) => {
      const isLast = idx === legalLines.length - 1;
      data += (isLast || lineWords.length === 1 ? lineWords.join(" ") : justifyLine(lineWords, LEGALW)) + LF;
    });
    data += FONT_A + GS + "!\x00" + NORMAL_FONT + LEFT;
    data += LF + LF + LF;
    data += CUT;

    try {
      if (!window.qz) throw new Error("QZ no disponible");
      if (!window.qz.websocket.isActive()) await window.qz.websocket.connect();
      const config = window.qz.configs.create(nombreImpresora);
      // Con 2 copias: la 1ª (cliente) usa el tamaño normal y la 2ª (se queda en la lavandería) el tamaño de lavandería
      const printData = Array.from({length: copies}, (_, i) => ({ type: 'raw', format: 'plain', data: data.split(NUM_MARK).join(sizeCmdOf(copies > 1 && i === copies - 1 && numeroOrdenTamanoLab > 0 ? numeroOrdenTamanoLab : numeroOrdenTamano)) }));
      await window.qz.print(config, printData);
    } catch(e) {
      console.error("QZ Error:", e);
      alert("Error con QZ Tray: " + e.message + ". Usando impresion normal...");
      printOrder(order, itemsMap);
    }
  };

  const printConstanciaSinReciboBrowser = (order, itemsMap) => {
    const its = (itemsMap || orderItems)[order.id] || [];
    const detalle = its.length
      ? its.map(it => `${it.quantity} ${it.garment_type}${it.color ? " " + it.color : ""}`).join(", ")
      : `${order.garments} prenda(s)`;
    const fechaHoy = new Date().toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
    const horaImpresion = new Date().toLocaleString('es-CO');
    const w = window.open("", "_blank", "width=400,height=800");
    if (!w) { alert("No se pudo abrir la ventana de impresión."); return; }
    w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title></title>
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      html, body { width:80mm; }
      body { font-family:'Courier New', Courier, monospace; font-size:12px; color:#000; background:#fff; padding:3mm; width:80mm; }
      .center { text-align:center; }
      .bold { font-weight:bold; }
      .title { font-size:14px; font-weight:bold; margin-bottom:6px; }
      .ordernum { font-size:22px; font-weight:bold; letter-spacing:2px; margin:8px 0; }
      .line { border-top:1px dashed #000; margin:6px 0; }
      .firma { border-top:1px solid #000; margin-top:36px; padding-top:4px; text-align:center; }
      p { margin:6px 0; line-height:1.4; }
      @page { size:80mm auto; margin:0; }
    </style></head><body>
      <div class="center title">CONSTANCIA DE ENTREGA<br/>SIN RECIBO FÍSICO</div>
      <div class="center">${negocioNombre.toUpperCase()}</div>
      <div class="center ordernum">*${shownOrderNum(order.order_number)||""}*</div>
      <div class="line"></div>
      <p><b>Fecha:</b> ${fechaHoy}</p>
      <p>Yo <b>${order.client_name || ""}</b>, recibí de parte de <b>${negocioNombre}</b> las siguientes prendas correspondientes a la orden de servicio <b>${shownOrderNum(order.order_number)||""}</b>:</p>
      <p>${detalle}</p>
      <p>Mi firma en este documento certifica que he recibido las prendas a satisfacción y que el comprobante físico de la orden de servicio <b>${shownOrderNum(order.order_number)||""}</b> pierde toda validez para el reclamo de prendas.</p>
      <div class="firma">${order.client_name || ""}<br/>C.C./Tel: ${order.phone || ""}</div>
      <div class="line"></div>
      <div class="center" style="font-size:10px">Fecha de impresión: ${horaImpresion}<br/>${negocioNombre}</div>
      <br/><br/>
    </body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => { w.print(); }, 700);
  };

  const printConstanciaSinRecibo = async (order, itemsMap) => {
    const its = (itemsMap || orderItems)[order.id] || [];
    const normalize = (txt) => String(txt).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^\x00-\x7F]/g,"").toUpperCase();
    const detalle = its.length
      ? its.map(it => `${it.quantity} ${it.garment_type}${it.color ? " " + it.color : ""}`).join(", ")
      : `${order.garments} prenda(s)`;
    const fechaHoy = new Date().toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
    const horaImpresion = new Date().toLocaleString('es-CO');

    const ESC = "\x1B";
    const GS = "\x1D";
    const RESET = ESC + "@";
    const CENTER = ESC + "a\x01";
    const LEFT = ESC + "a\x00";
    const BOLD_ON = ESC + "E\x01";
    const BOLD_OFF = ESC + "E\x00";
    const BIG_ON = GS + "!\x11";
    const BIG_OFF = GS + "!\x00";
    const SMALL = ESC + "M\x01";
    const NORMAL_FONT = ESC + "M\x00";
    const CUT = GS + "V\x41\x00";
    const LF = "\n";
    const LINE = "-".repeat(anchoRecibo);
    const W = anchoRecibo;

    const wrap = (text) => {
      let out = "";
      let line = "";
      normalize(text).split(" ").forEach(word => {
        if ((line + " " + word).trim().length <= W) { line = (line + " " + word).trim(); }
        else { out += line + LF; line = word; }
      });
      if (line) out += line + LF;
      return out;
    };

    let data = "";
    data += RESET;
    data += CENTER + BOLD_ON;
    data += "CONSTANCIA DE ENTREGA" + LF;
    data += "SIN RECIBO FISICO" + LF;
    data += BOLD_OFF;
    data += normalize(negocioNombre).toUpperCase() + LF;
    data += BOLD_ON + BIG_ON;
    data += "*" + (order.order_number||"") + "*" + LF;
    data += BIG_OFF + BOLD_OFF;
    data += LINE + LF;
    data += LEFT;
    data += "Fecha: " + fechaHoy + LF + LF;
    data += wrap(`Yo ${order.client_name || ""}, recibi de parte de ${negocioNombre} las siguientes prendas correspondientes a la orden de servicio ${shownOrderNum(order.order_number)||""}:`);
    data += LF;
    data += wrap(detalle);
    data += LF;
    data += wrap(`Mi firma en este documento certifica que he recibido las prendas a satisfaccion y que el comprobante fisico de la orden de servicio ${shownOrderNum(order.order_number)||""} pierde toda validez para el reclamo de prendas.`);
    data += LF + LF + LF;
    data += CENTER;
    data += "_______________________________" + LF;
    data += normalize(order.client_name || "") + LF;
    data += "C.C./Tel: " + (order.phone || "") + LF;
    data += LINE + LF;
    data += SMALL;
    data += "Fecha de impresion: " + horaImpresion + LF;
    data += NORMAL_FONT;
    data += LF + LF;
    data += CUT;

    try {
      if (!window.qz) throw new Error("QZ no disponible");
      if (!window.qz.websocket.isActive()) await window.qz.websocket.connect();
      const config = window.qz.configs.create(nombreImpresora);
      await window.qz.print(config, [{ type: 'raw', format: 'plain', data: data }]);
    } catch(e) {
      console.error("QZ Error:", e);
      printConstanciaSinReciboBrowser(order, itemsMap);
    }
  };

  const compararInventario = () => {
    const pendientes = orders.filter(o => o.status !== "entregado");
    const scannedSet = new Set(scannedCodes.map(c => c.toUpperCase()));
    const faltantes = pendientes.filter(o => !scannedSet.has((o.order_number||"").toUpperCase()));
    const noEsperadas = scannedCodes.map(code => {
      const found = orders.find(o => (o.order_number||"").toUpperCase() === code.toUpperCase());
      return { code, order: found };
    }).filter(x => !x.order || x.order.status === "entregado");
    setComparisonResult({
      totalPendientes: pendientes.length,
      totalEscaneadas: scannedCodes.length,
      coinciden: pendientes.length - faltantes.length,
      faltantes,
      noEsperadas,
    });
  };

  const marcarSinReciboEImprimir = async (order) => {
    if (!order.sin_recibo) {
      await db.patch("orders", order.id, { sin_recibo: true });
      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, sin_recibo: true } : o));
      setEntregaResult(prev => prev && prev.id === order.id ? { ...prev, sin_recibo: true } : prev);
      order = { ...order, sin_recibo: true };
    }
    printConstanciaSinRecibo(order, null);
  };

  const confirmarMarcarPagada = async () => {
    if (!markPaidModal) return;
    if (markPaidModal.paid_at_intake) {
      const ok = await checkClave("corregir el método de pago");
      if (!ok) return;
    }
    await db.patch("orders", markPaidModal.id, { paid_at_intake: true, payment_method: markPaidMethod });
    setOrders(prev => prev.map(o => o.id === markPaidModal.id ? { ...o, paid_at_intake: true, payment_method: markPaidMethod } : o));
    setMarkPaidModal(null);
    setMarkPaidMethod("efectivo");
  };

  const addManualOrder = async () => {
    const num = newManualOrder.order_number.trim().toUpperCase();
    if (!num || !newManualOrder.client_name || !newManualOrder.price) { alert("⚠️ Completa al menos el número de recibo, cliente y precio."); return; }
    if (orders.some(o => (o.order_number||"").toUpperCase() === num)) { alert(`❌ Ya existe una orden con el número ${num}. Revisa el número.`); return; }
    setSavingManualOrder(true);
    const price = Number(newManualOrder.price) || 0;
    const o = {
      order_number: num,
      client_name: newManualOrder.client_name,
      phone: newManualOrder.phone || "",
      status: newManualOrder.already_delivered ? "entregado" : "listo",
      notes: "Orden manual/histórica agregada — no estaba en la migración original.",
      delivery_date: newManualOrder.date,
      service: "lavado_normal",
      employee: user.name,
      date: newManualOrder.date,
      garments: 1,
      price,
      a_domicilio: false,
      ...(newManualOrder.already_delivered ? { delivered_at: newManualOrder.delivered_at, delivered_by: user.name, payment_method: newManualOrder.payment_method } : {}),
    };
    const res = await db.post("orders", o);
    if (Array.isArray(res) && res[0]) {
      const orderId = res[0].id;
      await db.post("order_items", { order_id: orderId, garment_type: newManualOrder.garment_desc || "Prenda manual", quantity: 1, price, color: "", service: "lavado_normal", delivered_qty: newManualOrder.already_delivered ? 1 : 0 });
      setOrders(prev => [...prev, res[0]]);
      await loadData();
      alert(`✅ Orden ${num} creada correctamente.`);
      setNewManualOrder({ order_number: "", client_name: "", phone: "", garment_desc: "", price: "", date: today, already_delivered: false, delivered_at: today, payment_method: "efectivo" });
      setShowManualOrder(false);
    } else {
      alert("❌ Hubo un error creando la orden. Revisa que el número de recibo no esté repetido.");
    }
    setSavingManualOrder(false);
  };


  // ─── IMPORTAR ÓRDENES DESDE CSV ─────────────────────────────────────────────
  // Lee un CSV (como el que exporta el Inventario) y crea clientes + órdenes
  // conservando el número de recibo. Un renglón = una orden con una sola línea
  // de prendas "N prenda(s) (importado)".
  const parseCSVText = (text) => {
    text = text.replace(/^\uFEFF/, "");
    const firstLine = text.split(/\r?\n/)[0] || "";
    const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else if (ch !== "\r") cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ""));
  };

  const normHeader = (h) => String(h || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

  const readImportFile = async (file) => {
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) { alert("Por ahora solo se aceptan archivos CSV o el archivo .json de migración. En Excel usa: Archivo → Guardar como → CSV (delimitado por comas)."); return; }
    const text = await file.text();
    if (/\.json$/i.test(file.name)) {
      // Archivo de migración completo (con el detalle de prendas, abonos, etc.)
      let pack;
      try { pack = JSON.parse(text); } catch { alert("El archivo .json está dañado o incompleto."); return; }
      if (pack?.format !== "lavagest-migracion" || !Array.isArray(pack.orders)) { alert("Este .json no es un archivo de migración de LavaGest. Genéralo con el botón 'Exportar inventario completo' en Configuración."); return; }
      const existingJ = new Set(orders.map(o => String(o.order_number || "").toUpperCase()));
      const seenJ = new Set();
      const rowsJ = pack.orders.map((o, idx) => {
        const num = String(o.order_number || "").toUpperCase();
        let state = "ok";
        if (!num || !o.client_name) state = "error";
        else if (existingJ.has(num) || seenJ.has(num)) state = "duplicada";
        seenJ.add(num);
        const warnings = [];
        if (!(o.items || []).length) warnings.push("sin detalle de prendas");
        const phone = String(o.phone || "").replace(/\D/g, "");
        if (phone && phone.length !== 10) warnings.push("teléfono raro");
        return { line: idx + 1, num, client: o.client_name || "", phone, price: Math.round(Number(o.price) || 0), garments: Number(o.garments) || 0, date: o.date || "", delivery_date: o.delivery_date || "", status: o.status, service: o.service, warnings, state, full: o };
      });
      const validJ = rowsJ.filter(r => r.state === "ok");
      const knownJ = new Set(clients.map(c => String(c.phone || "").replace(/\D/g, "")).filter(Boolean));
      const statsJ = {
        total: rowsJ.length, ok: validJ.length,
        dup: rowsJ.filter(r => r.state === "duplicada").length,
        err: rowsJ.filter(r => r.state === "error").length,
        warn: validJ.filter(r => r.warnings.length).length,
        newClients: new Set((pack.clients || []).map(c => String(c.phone || "").replace(/\D/g, "")).filter(ph => ph && !knownJ.has(ph))).size,
        value: validJ.reduce((a, r) => a + r.price, 0),
        garments: validJ.reduce((a, r) => a + r.garments, 0),
        items: validJ.reduce((a, r) => a + (r.full.items || []).length, 0),
      };
      setImportData({ fileName: file.name, rows: rowsJ, stats: statsJ, meta: { clients: pack.clients || [], agencies: pack.agencies || [], domiciliarios: pack.domiciliarios || [] } });
      return;
    }
    const table = parseCSVText(text);
    if (table.length < 2) { alert("El archivo está vacío o no tiene datos."); return; }
    const headers = table[0].map(normHeader);
    const find = (...names) => headers.findIndex(h => names.some(n => h === n || h.startsWith(n)));
    const col = {
      num: find("orden", "numero", "n orden", "recibo", "factura"),
      client: find("cliente", "nombre"),
      phone: find("telefono", "celular", "tel", "movil"),
      service: find("servicio"),
      garments: find("prendas", "cantidad"),
      price: find("valor", "total", "precio"),
      status: find("estado"),
      date: find("f ingreso", "fecha ingreso", "ingreso", "fecha"),
      delivery: find("f entrega", "fecha entrega", "entrega"),
    };
    if (col.num < 0 || col.client < 0) { alert("No encuentro las columnas '# Orden' y 'Cliente' en el archivo. Revisa los encabezados de la primera fila."); return; }
    const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d + "T12:00:00"));
    const existing = new Set(orders.map(o => String(o.order_number || "").toUpperCase()));
    const seen = new Set();
    const rows = table.slice(1).map((r, idx) => {
      const get = (c) => (c >= 0 ? String(r[c] ?? "").trim() : "");
      const num = get(col.num).toUpperCase();
      const warnings = [];
      let state = "ok";
      if (!num) state = "error";
      else if (existing.has(num)) state = "duplicada";
      else if (seen.has(num)) state = "duplicada";
      seen.add(num);
      const client = get(col.client).replace(/\s+/g, " ");
      if (!client) state = "error";
      const phone = get(col.phone).replace(/\D/g, "");
      if (!phone) warnings.push("sin teléfono"); else if (phone.length !== 10) warnings.push("teléfono raro");
      const price = Math.round(Number(get(col.price).replace(/[^\d.-]/g, "")) || 0);
      if (!price) warnings.push("sin valor");
      const garments = Math.max(1, parseInt(get(col.garments), 10) || 1);
      const dIn = get(col.date), dOut = get(col.delivery);
      const date = validDate(dIn) ? dIn : today;
      const delivery_date = validDate(dOut) ? dOut : date;
      const st = normHeader(get(col.status));
      const status = st.startsWith("entreg") ? "entregado" : "listo";
      // servicio: quitar emojis y buscar por nombre en los servicios configurados
      const svcText = normHeader(get(col.service));
      const svcIds = (services || DEFAULT_SERVICES).filter(sv => svcText.includes(normHeader(sv.label))).map(sv => sv.id);
      const service = svcIds.length ? svcIds.join(",") : "lavado_normal";
      return { line: idx + 2, num, client, phone, price, garments, date, delivery_date, status, service, warnings, state };
    });
    const valid = rows.filter(r => r.state === "ok");
    const phonesNew = new Set(), namesNew = new Set();
    const knownPhones = new Set(clients.map(c => String(c.phone || "").replace(/\D/g, "")).filter(Boolean));
    valid.forEach(r => { if (r.phone ? !knownPhones.has(r.phone) : false) phonesNew.add(r.phone); });
    const stats = {
      total: rows.length, ok: valid.length,
      dup: rows.filter(r => r.state === "duplicada").length,
      err: rows.filter(r => r.state === "error").length,
      warn: valid.filter(r => r.warnings.length).length,
      newClients: phonesNew.size,
      value: valid.reduce((a, r) => a + r.price, 0),
      garments: valid.reduce((a, r) => a + r.garments, 0),
    };
    setImportData({ fileName: file.name, rows, stats });
  };

  const runImport = async () => {
    if (!importData || importing) return;
    const valid = importData.rows.filter(r => r.state === "ok");
    if (!valid.length) { alert("No hay órdenes nuevas para importar."); return; }
    const clave = await getClave();
    const pwd = await askClave("Clave de administrador para importar:");
    if (pwd !== clave) { if (pwd !== null) alert("❌ Clave incorrecta"); return; }
    if (!window.confirm(`¿Importar ${valid.length} órdenes? Se recomienda hacer un respaldo antes.`)) return;
    setImporting(true);
    let created = 0, failed = 0, newClients = 0;
    try {
      // 1) Clientes nuevos (por teléfono; sin teléfono, por nombre)
      const keyOf = (name, phone) => phone ? "p:" + phone : "n:" + String(name || "").toLowerCase();
      const known = new Set(clients.map(c => keyOf(c.name, String(c.phone || "").replace(/\D/g, ""))));
      const toCreate = new Map();
      if (importData.meta) {
        // Archivo de migración: se conservan todos los clientes tal cual estaban
        (importData.meta.clients || []).forEach(c => {
          const ph = String(c.phone || "").replace(/\D/g, "");
          const k = keyOf(c.name, ph);
          if (known.has(k) || toCreate.has(k)) return;
          toCreate.set(k, { name: c.name || "", phone: ph, email: c.email || "", total_orders: Number(c.total_orders) || 0 });
        });
      }
      valid.forEach(r => {
        const k = keyOf(r.client, r.phone);
        if (known.has(k)) return;
        if (!toCreate.has(k)) toCreate.set(k, { name: r.client, phone: r.phone, email: "", total_orders: 0 });
        if (!importData.meta) toCreate.get(k).total_orders += 1;
      });
      let n = 0;
      for (const c of toCreate.values()) {
        setImportProgress(`Creando clientes… ${++n}/${toCreate.size}`);
        try { await db.post("clients", c); newClients++; } catch {}
      }
      // 2) Órdenes (en la nube se mandan de a 8 en paralelo; en escritorio una a una)
      const size = RUNS_IN_TAURI ? 1 : 8;
      // Agencias y domiciliarios del archivo de migración: se reusan por nombre o se crean
      const agMap = {}, domMap = {};
      if (importData.meta) {
        const strip = (x) => { const { id, created_at, ...rest } = x; return rest; };
        for (const a of importData.meta.agencies || []) {
          const ex = agencies.find(z => String(z.name || "").toLowerCase() === String(a.name || "").toLowerCase());
          if (ex) { agMap[a.id] = ex.id; continue; }
          try { const res = await db.post("agencies", strip(a)); if (Array.isArray(res) && res[0]) agMap[a.id] = res[0].id; } catch {}
        }
        for (const d of importData.meta.domiciliarios || []) {
          const ex = domiciliarios.find(z => String(z.name || "").toLowerCase() === String(d.name || "").toLowerCase());
          if (ex) { domMap[d.id] = ex.id; continue; }
          try { const res = await db.post("domiciliarios", strip(d)); if (Array.isArray(res) && res[0]) domMap[d.id] = res[0].id; } catch {}
        }
      }
      const saveFull = async (r) => {
        const { id: _i, created_at: _c, items = [], abonos: ab = [], partials = [], ...base } = r.full;
        const body = { ...base, agencia_id: base.agencia_id ? (agMap[base.agencia_id] || null) : null, domiciliario_id: base.domiciliario_id ? (domMap[base.domiciliario_id] || null) : null };
        const res = await db.post("orders", body);
        if (!(Array.isArray(res) && res[0])) throw new Error("orden no creada");
        const oid = res[0].id;
        const clean = (x) => { const { id, created_at, order_id, ...rest } = x; return { order_id: oid, ...rest }; };
        for (const it of items) await db.post("order_items", clean(it));
        for (const a of ab) await db.post("abonos", clean(a));
        for (const pd of partials) await db.post("partial_deliveries", clean(pd));
      };
      const saveOne = async (r) => {
        if (r.full) return saveFull(r);
        const o = {
          order_number: r.num, client_name: r.client, phone: r.phone, status: r.status,
          notes: "Importada desde archivo.", delivery_date: r.delivery_date, service: r.service,
          employee: user.name, date: r.date, garments: r.garments, price: r.price, a_domicilio: false,
          ...(r.status === "entregado" ? { delivered_at: r.delivery_date, delivered_by: user.name, payment_method: "efectivo" } : {}),
        };
        const res = await db.post("orders", o);
        if (!(Array.isArray(res) && res[0])) throw new Error("orden no creada");
        await db.post("order_items", { order_id: res[0].id, garment_type: `${r.garments} prenda${r.garments > 1 ? "s" : ""} (importado)`, quantity: 1, price: r.price, color: "", service: r.service.split(",")[0], delivered_qty: r.status === "entregado" ? 1 : 0 });
      };
      for (let i = 0; i < valid.length; i += size) {
        setImportProgress(`Importando órdenes… ${Math.min(i + size, valid.length)}/${valid.length}`);
        const results = await Promise.allSettled(valid.slice(i, i + size).map(saveOne));
        results.forEach(x => x.status === "fulfilled" ? created++ : failed++);
      }
      // 3) Que el próximo recibo continúe después del mayor número "S" importado
      const sNums = (arr) => arr.map(x => /^S(\d+)$/i.exec(String(x || ""))).filter(Boolean).map(m => Number(m[1]));
      const maxOld = Math.max(0, ...sNums(orders.map(o => o.order_number)));
      const maxNew = Math.max(0, ...sNums(valid.map(r => r.num)));
      if (maxNew > maxOld) { try { await db.rpc("set_order_seq", { val: maxNew }); } catch {} }
      await loadData();
      alert(`✅ Importación terminada.\n\nÓrdenes creadas: ${created}${failed ? `\nFallaron: ${failed}` : ""}\nClientes nuevos: ${newClients}${maxNew > maxOld ? `\n\nEl próximo recibo será S${String(maxNew + 1).padStart(6, "0")}.` : ""}`);
      setImportData(null);
    } catch (e) {
      alert("❌ La importación se detuvo: " + (e?.message || e) + "\n\nLo ya importado quedó guardado; puedes volver a cargar el archivo (las órdenes repetidas se omiten).");
    }
    setImporting(false);
    setImportProgress("");
  };


  // Exporta TODO lo que está pendiente (con detalle de prendas, abonos y entregas parciales)
  // en un archivo .json para cargarlo en otra instalación. Usa los datos que la app ya
  // tiene en memoria: no hace ninguna consulta extra al servidor.
  const exportMigracion = () => {
    const pend = orders.filter(o => o.status !== "entregado");
    if (!pend.length) { alert("No hay órdenes pendientes para exportar."); return; }
    const ids = new Set(pend.map(o => o.id));
    const pack = {
      format: "lavagest-migracion", version: 1, exported_at: new Date().toISOString(),
      orders: pend.map(o => ({
        ...o,
        items: orderItems[o.id] || [],
        abonos: abonos.filter(a => a.order_id === o.id),
        partials: partialDeliveries.filter(p => p.order_id === o.id),
      })),
      clients, agencies, domiciliarios,
    };
    const blob = new Blob([JSON.stringify(pack)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `migracion_lavagest_${today}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    alert(`✅ Exportadas ${pend.length} órdenes pendientes con ${pend.reduce((n, o) => n + (orderItems[o.id] || []).length, 0)} líneas de detalle.`);
  };

  const exportClients = () => {
    const csv = [["Nombre","Telefono","Email","Total Ordenes"],...clients.map(c=>[c.name||"",c.phone||"",c.email||"",c.total_orders||0])].map(r=>r.join(",")).join("\n");
    const blob = new Blob(["\uFEFF"+csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `clientes_${today}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const exportOrders = () => {
    const csv = [
      ["# Orden","Cliente","Telefono","Prendas","Servicio","Total","Fecha Ingreso","Fecha Entrega","Estado","Recibo","Empleado"],
      ...filteredOrders.map(o => [
        o.order_number||"", o.client_name||"", o.phone||"", o.garments, getServiceLabel(o.service, services),
        Math.round(Number(o.price)), o.date||"", o.delivery_date||"", STATUS_LABELS[o.status]?.label||o.status||"",
        o.recibo_enviado==="whatsapp"?"WhatsApp":o.recibo_enviado==="impreso"?"Impreso":"—", o.employee||""
      ])
    ].map(r => r.join(",")).join("\n");
    const blob = new Blob(["\uFEFF"+csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `ordenes_${orderFilterDate||today}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const todayOrders = orders.filter(o => o.date === filterDate);
  const todayRevenue = todayOrders.reduce((s, o) => s + Number(o.price), 0);
  const todayExp = expenses.filter(e => e.date === filterDate && !e.eliminado).reduce((s, e) => s + Number(e.amount), 0);
  const todayGarments = todayOrders.reduce((s, o) => s + Number(o.garments), 0);
  const filteredOrders = orders.filter(o => {
    if (orderStatusFilter && o.status !== orderStatusFilter) return false;
    if (!orderFilterDate) return true;
    if (orderStatusFilter === "entregado") return o.delivered_at === orderFilterDate;
    return o.date === orderFilterDate;
  });
  const filteredExpenses = expenseFilterDate ? expenses.filter(e => e.date === expenseFilterDate && !e.eliminado) : expenses.filter(e => !e.eliminado);
  const filteredClients = clients.filter(c => c.name?.toLowerCase().includes(clientSearch.toLowerCase()) || c.phone?.includes(clientSearch));
  const isAdmin = user?.role === "admin";
  const getAbonado = (orderId) => abonos.filter(a => a.order_id === orderId).reduce((s,a) => s + Number(a.amount), 0);
  const getParcialPagado = (orderId) => partialDeliveries.filter(p => p.order_id === orderId).reduce((s,p) => s + Number(p.amount), 0);
  const getSaldo = (order) => order.paid_at_intake ? 0 : Math.max(0, Number(order.price) - getAbonado(order.id) - getParcialPagado(order.id));
  const getItemsPendientes = (orderId) => {
    const its = orderItems[orderId] || [];
    return its.map(it => ({ ...it, delivered_qty: Number(it.delivered_qty)||0, pendiente: Number(it.quantity) - (Number(it.delivered_qty)||0) })).filter(it => it.pendiente > 0);
  };
  const isOrderFullyDelivered = (orderId) => {
    const its = orderItems[orderId] || [];
    if (!its.length) return false;
    return its.every(it => (Number(it.delivered_qty)||0) >= Number(it.quantity));
  };

  const s = { fontFamily: "'Segoe UI', sans-serif", minHeight: "100vh", background: "var(--bg-app)", color: "var(--text-primary)" };
  const card = { background: "var(--bg-card)", borderRadius: 14, padding: 20, border: "1px solid var(--border)" };
  const btn = { padding: "10px 18px", borderRadius: 8, border: "none", fontWeight: 600, cursor: "pointer", fontSize: 15 };
  const inp = { padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-app)", color: "var(--text-primary)", fontSize: 16, width: "100%", boxSizing: "border-box" };

  if (loading) return <div style={{ minHeight: "100vh", background: "var(--bg-app)", display: "flex", alignItems: "center", justifyContent: "center", color: "#4FC3F7", fontSize: 21 }}>🫧 Cargando...</div>;

  if (licenciaOk === false) return (
    <div style={{ minHeight: "100vh", background: "var(--bg-app)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Segoe UI', sans-serif" }}>
      <div style={{ background: "var(--bg-card)", borderRadius: 20, padding: "48px 40px", width: 380, maxWidth: "90vw", border: "1px solid rgba(239,83,80,0.4)", textAlign: "center" }}>
        <div style={{ fontSize: 64, marginBottom: 16 }}>🔒</div>
        <h2 style={{ color: "#EF5350", fontSize: 25, fontWeight: 800, margin: "0 0 12px" }}>Acceso No Autorizado</h2>
        <p style={{ color: "var(--text-muted)", fontSize: 16, lineHeight: 1.6, margin: "0 0 20px" }}>Esta aplicación no está autorizada para funcionar en este dominio.</p>
        <p style={{ color: "var(--text-dim)", fontSize: 14 }}>Si crees que es un error contacta al administrador del sistema.</p>
      </div>
    </div>
  );

  if (RUNS_IN_TAURI && licenseInfo?.clock_tampered) return (
    <div style={{ minHeight: "100vh", background: "var(--bg-app)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Segoe UI', sans-serif" }}>
      <div style={{ background: "var(--bg-card)", borderRadius: 20, padding: "48px 40px", width: 400, maxWidth: "90vw", border: "1px solid rgba(255,213,79,0.4)", textAlign: "center" }}>
        <div style={{ fontSize: 64, marginBottom: 16 }}>🕒</div>
        <h2 style={{ color: "var(--warning-text)", fontSize: 25, fontWeight: 800, margin: "0 0 12px" }}>Revisa la fecha y hora del equipo</h2>
        <p style={{ color: "var(--text-muted)", fontSize: 16, lineHeight: 1.6, margin: "0 0 20px" }}>Se detectó que la fecha de Windows está atrasada respecto a la última vez que se usó el sistema. Corrige la fecha y hora del computador y vuelve a abrir LavaGest.</p>
        <button onClick={refreshLicense} style={{ ...btn, background: "linear-gradient(135deg,#FFD54F,#FFA000)", color: "#1a1a1a", fontWeight: 700 }}>🔄 Ya la corregí, reintentar</button>
      </div>
    </div>
  );

  if (RUNS_IN_TAURI ? !!licenseInfo?.expired : (trialExpiresAt && today > trialExpiresAt)) return (
    <div style={{ minHeight: "100vh", background: "var(--bg-app)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Segoe UI', sans-serif" }}>
      <div style={{ background: "var(--bg-card)", borderRadius: 20, padding: "48px 40px", width: 380, maxWidth: "90vw", border: "1px solid rgba(255,213,79,0.4)", textAlign: "center" }}>
        <div style={{ fontSize: 64, marginBottom: 16 }}>⏰</div>
        <h2 style={{ color: "var(--warning-text)", fontSize: 25, fontWeight: 800, margin: "0 0 12px" }}>Período de Prueba Finalizado</h2>
        <p style={{ color: "var(--text-muted)", fontSize: 16, lineHeight: 1.6, margin: "0 0 20px" }}>El período de prueba de LavaGest para este negocio ya terminó.</p>
        <p style={{ color: "var(--text-dim)", fontSize: 14 }}>Contacta a tu proveedor para continuar usando el sistema.</p>
        {RUNS_IN_TAURI && (
          <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid var(--border)", textAlign: "left" }}>
            <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 6, fontWeight: 600 }}>CÓDIGO DEL PROVEEDOR</label>
            <input type="password" value={licCode} onChange={e => setLicCode(e.target.value)} onKeyDown={e => e.key === "Enter" && licenseAction("activate")} placeholder="••••••" style={{ ...inp, marginBottom: 10 }} />
            <button onClick={() => licenseAction("activate")} disabled={licBusy} style={{ ...btn, width: "100%", background: "linear-gradient(135deg,#66BB6A,#2E7D32)", color: "#fff", fontWeight: 700, marginBottom: 10 }}>{licBusy ? "Verificando..." : "🔑 Activar licencia"}</button>
            <div style={{ display: "flex", gap: 8 }}>
              <input type="number" value={licDays} onChange={e => setLicDays(e.target.value)} style={{ ...inp, width: 80 }} />
              <button onClick={() => licenseAction("trial")} disabled={licBusy} style={{ ...btn, flex: 1, background: "rgba(255,213,79,0.15)", color: "#FFD54F", border: "1px solid rgba(255,213,79,0.4)", fontWeight: 700 }}>Extender prueba (días)</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (!user) return (
    <div style={{ minHeight: "100vh", background: "linear-gradient(135deg,#0F2027,#203A43,#2C5364)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Segoe UI', sans-serif" }}>
      <div style={{ background: "rgba(255,255,255,0.05)", backdropFilter: "blur(20px)", borderRadius: 24, padding: "48px 40px", width: 340, maxWidth: "90vw", border: "1px solid rgba(255,255,255,0.1)" }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          {negocioLogo
            ? <img src={negocioLogo} alt="logo" style={{ width: 80, height: 80, borderRadius: 16, objectFit: "cover", marginBottom: 12 }} />
            : <div style={{ fontSize: 55, marginBottom: 8 }}>🫧</div>}
          <h1 style={{ color: "#fff", fontSize: 30, fontWeight: 800, margin: 0 }}>{negocioNombre}</h1>
          <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 15, marginTop: 4 }}>Sistema de Gestión Lavanderías by LavaGest</p>
          {trialExpiresAt && today <= trialExpiresAt && (() => {
            const dias = Math.max(0, Math.round((new Date(trialExpiresAt+"T00:00:00") - new Date(today+"T00:00:00")) / 86400000));
            return <div style={{ marginTop: 10, display: "inline-block", background: "rgba(255,213,79,0.15)", border: "1px solid rgba(255,213,79,0.4)", borderRadius: 20, padding: "4px 12px", fontSize: 13, color: "#FFD54F", fontWeight: 700 }}>⏰ Prueba: {dias === 0 ? "vence hoy" : `${dias} día${dias!==1?"s":""} restante${dias!==1?"s":""}`}</div>;
          })()}
        </div>
        {employees.length === 0 ? (
          <>
            <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 14, textAlign: "center", marginBottom: 20 }}>Todavía no hay ningún usuario. Crea el primero (quedará como administrador):</p>
            <div style={{ marginBottom: 16 }}>
              <label style={{ color: "rgba(255,255,255,0.6)", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 6 }}>NOMBRE</label>
              <input value={firstEmpName} onChange={e => setFirstEmpName(e.target.value)} placeholder="Ej: Victor" style={{ width: "100%", padding: "12px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 16, boxSizing: "border-box" }} />
            </div>
            <div style={{ marginBottom: 24 }}>
              <label style={{ color: "rgba(255,255,255,0.6)", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 6 }}>PIN</label>
              <input type="password" value={firstEmpPin} onChange={e => setFirstEmpPin(e.target.value)} onKeyDown={e => e.key === "Enter" && createFirstEmployee()} maxLength={6} placeholder="••••"
                style={{ width: "100%", padding: "12px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 23, letterSpacing: 6, textAlign: "center", boxSizing: "border-box" }} />
            </div>
            <button onClick={createFirstEmployee} style={{ width: "100%", padding: 14, borderRadius: 10, border: "none", background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", fontWeight: 700, fontSize: 17, cursor: "pointer" }}>Crear usuario</button>
          </>
        ) : (
          <>
            <div style={{ marginBottom: 16 }}>
              <label style={{ color: "rgba(255,255,255,0.6)", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 6 }}>USUARIO</label>
              <select value={selectedEmp?.id || ""} onChange={e => setSelectedEmp(employees.find(u => u.id === e.target.value))} style={{ width: "100%", padding: "12px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 16 }}>
                {employees.map(u => <option key={u.id} value={u.id} style={{ background: "#1a1a2e" }}>{u.name}</option>)}
              </select>
            </div>
            <div style={{ marginBottom: 24 }}>
              <label style={{ color: "rgba(255,255,255,0.6)", fontSize: 14, fontWeight: 600, display: "block", marginBottom: 6 }}>PIN</label>
              <input type="password" value={pin} onChange={e => setPin(e.target.value)} onKeyDown={e => e.key === "Enter" && handleLogin()} maxLength={6} placeholder="••••"
                style={{ width: "100%", padding: "12px 14px", borderRadius: 10, border: `1px solid ${pinError ? "#EF5350" : "rgba(255,255,255,0.15)"}`, background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 23, letterSpacing: 6, textAlign: "center", boxSizing: "border-box" }} />
              {pinError && <p style={{ color: "#EF5350", fontSize: 14, marginTop: 4, textAlign: "center" }}>PIN incorrecto</p>}
            </div>
            <button onClick={handleLogin} style={{ width: "100%", padding: 14, borderRadius: 10, border: "none", background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", fontWeight: 700, fontSize: 17, cursor: "pointer" }}>Entrar</button>
          </>
        )}
      </div>
    </div>
  );

  const tabs = [
    { id: "dashboard", label: "Dashboard", icon: "📊" },
    { id: "orders", label: "Órdenes", icon: "👕" },
    { id: "entregas", label: "Entregas", icon: "📦" },
    { id: "clients", label: "Clientes", icon: "👤" },
    { id: "agencias", label: "Agencias", icon: "🏢" },
    { id: "domiciliarios", label: "Domiciliarios", icon: "🛵" },
    { id: "expenses", label: "Gastos", icon: "💰" },
    { id: "nomina", label: "Nómina", icon: "💸" },
    { id: "report", label: "Informes", icon: "📋" },
    { id: "config", label: "Configuración", icon: "⚙️" },
    { id: "reversar", label: "Reversar", icon: "↩️" },
    { id: "donaciones", label: "Donaciones y Pérdidas", icon: "🎁" },
    { id: "inventario_comparativo", label: "Inventario Comparativo", icon: "🔍" },
  ];

  const PayMethod = ({ m }) => { const map = { nequi: ["📱 Nequi","#C792EA","rgba(199,146,234,0.15)"], daviplata: ["💜 Daviplata","#667EEA","rgba(102,126,234,0.15)"], breb: ["🔵 Bre-b","#4FC3F7","rgba(79,195,247,0.15)"], tarjeta: ["💳 Tarjeta","#FFA726","rgba(255,167,38,0.15)"], efectivo: ["💵 Efectivo","#66BB6A","rgba(102,187,106,0.15)"] }; const [l,c,b] = map[m]||map.efectivo; return <span style={{ fontSize:14,background:b,color:c,padding:"3px 10px",borderRadius:20 }}>{l}</span>; };

  return (
    <div style={s}>
      <style>{`
        img.emoji { height:1em; width:1em; margin:0 .05em 0 .1em; vertical-align:-0.15em; display:inline-block; }
        input[type=number]::-webkit-outer-spin-button, input[type=number]::-webkit-inner-spin-button { -webkit-appearance:none; margin:0; }
        input[type=number] { -moz-appearance:textfield; }
        .lv-fixed-actionbar { position:fixed; left:0; right:0; bottom:0; z-index:200; padding:10px 16px; max-height:55vh; overflow-y:auto; }
        @media (min-width: 861px) { .lv-fixed-actionbar { left:200px; } }
        .lv-mobile-topbar { display:none; }
        .lv-sidebar-overlay { display:none; }
        .lv-sidebar-close { display:none !important; }
        @media (max-width: 860px) {
          .lv-app-shell { flex-direction: column !important; }
          .lv-mobile-topbar { display:flex; align-items:center; justify-content:space-between; padding:12px 16px; background:var(--bg-card); border-bottom:1px solid var(--border); position:sticky; top:0; z-index:60; }
          .lv-sidebar { position:fixed !important; top:0; left:0; height:100vh !important; z-index:100; transform:translateX(-104%); transition:transform .22s ease; box-shadow:4px 0 30px rgba(0,0,0,0.6); }
          .lv-sidebar.open { transform:translateX(0); }
          .lv-sidebar-overlay.open { display:block; position:fixed; inset:0; background:rgba(0,0,0,0.6); z-index:90; }
          .lv-sidebar-close { display:block !important; }
          .lv-main { padding:14px !important; }
          .lv-shortcuts-bar { display:none !important; }
        }
        .lv-item-grid { display:grid; grid-template-columns:2fr 55px 75px 1fr 30px; gap:6px; align-items:center; }
        .lv-item-grid.lv-item-luis { grid-template-columns:55px 2fr 1fr 75px 30px; }
        @media (max-width: 600px) {
          .lv-item-header { display:none !important; }
          .lv-item-grid { grid-template-columns: 1fr 1fr; row-gap:8px; }
          .lv-item-grid > *:nth-child(1) { grid-column: 1 / -1; }
          .lv-item-grid > *:nth-child(4) { grid-column: 1 / -1; }
          .lv-item-grid > *:nth-child(5) { grid-column: 1 / -1; justify-self:end; }
          .lv-item-grid.lv-item-luis { grid-template-columns: 1fr; }
          .lv-item-grid.lv-item-luis > * { grid-column: 1 / -1; }
        }
        @media (max-width: 480px) {
          .lv-kpi-grid { grid-template-columns: 1fr 1fr !important; }
        }
      `}</style>
      <div className="lv-app-shell" style={{ display: "flex", height: "100vh", overflow: "hidden" }}>
        {/* MOBILE TOPBAR */}
        <div className="lv-mobile-topbar">
          <button onClick={() => setSidebarOpen(true)} style={{ background: "transparent", border: "1px solid var(--border)", borderRadius: 8, color: "#4FC3F7", fontSize: 23, padding: "6px 12px", cursor: "pointer" }}>☰</button>
          <div style={{ fontWeight: 800, fontSize: 17, color: "#4FC3F7" }}>{negocioNombre}</div>
          <div style={{ width: 36 }} />
        </div>
        <div className={`lv-sidebar-overlay${sidebarOpen ? " open" : ""}`} onClick={() => setSidebarOpen(false)} />
        {/* SIDEBAR */}
        <div className={`lv-sidebar${sidebarOpen ? " open" : ""}`} style={{ width: 200, background: "var(--bg-card)", borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column", flexShrink: 0 }}>
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "20px 12px 8px" }}>
            <button className="lv-sidebar-close" onClick={() => setSidebarOpen(false)} style={{ alignSelf: "flex-end", background: "transparent", border: "none", color: "var(--text-muted)", fontSize: 23, cursor: "pointer", marginBottom: 8, marginLeft: "auto" }}>✕</button>
            <div style={{ textAlign: "center", marginBottom: 28 }}>
              {negocioLogo
                ? <img src={negocioLogo} alt="logo" style={{ width: 56, height: 56, borderRadius: 12, objectFit: "cover", marginBottom: 6 }} />
                : <div style={{ fontSize: 32 }}>🫧</div>}
              <div style={{ fontWeight: 800, fontSize: 17, color: "#4FC3F7", lineHeight: 1.2 }}>{negocioNombre}</div>
            </div>
            {tabs.map(t => (
              <button key={t.id} onClick={() => { setTab(t.id); setSidebarOpen(false); }} style={{ ...btn, background: tab === t.id ? "rgba(79,195,247,0.15)" : "transparent", color: tab === t.id ? "#4FC3F7" : "var(--text-muted)", textAlign: "left", padding: "10px 14px", marginBottom: 4, fontSize: 15, display: "flex", gap: 8, alignItems: "center", width: "100%", boxSizing: "border-box" }}>
                {t.icon} {t.label}
              </button>
            ))}
          </div>
          <div style={{ flexShrink: 0, padding: "10px 12px 16px", borderTop: "1px solid var(--border)" }}>
            <button onClick={() => { setShowTotalPrendas(true); setEditingPrecio(false); setSidebarOpen(false); }} style={{ ...btn, width: "100%", background: "linear-gradient(135deg,rgba(255,213,79,0.2),rgba(245,127,23,0.2))", color: "var(--warning-text)", border: "1px solid rgba(255,213,79,0.3)", padding: "10px 14px", marginBottom: 8, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
              👕 Total Prendas
            </button>
            <button onClick={() => { setShowInformeDiario(true); setSidebarOpen(false); }} style={{ ...btn, width: "100%", background: "rgba(199,146,234,0.15)", color: "#C792EA", border: "1px solid rgba(199,146,234,0.3)", padding: "8px 14px", marginBottom: 8, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
              💳 Informe Diario
            </button>
            <button onClick={() => { setShowAyuda(true); setAyudaSeccion(tab); setSidebarOpen(false); }} style={{ ...btn, width: "100%", background: "rgba(102,187,106,0.15)", color: "#66BB6A", border: "1px solid rgba(102,187,106,0.3)", padding: "8px 14px", marginBottom: 12, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
              ❓ Ayuda
            </button>
            <div style={{ paddingTop: 4 }}>
              <button onClick={() => setTheme(t => t === "dark" ? "light" : "dark")} style={{ ...btn, width: "100%", background: "rgba(79,195,247,0.15)", color: "#4FC3F7", border: "1px solid rgba(79,195,247,0.3)", padding: "8px 14px", marginBottom: 8, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                {theme === "dark" ? "☀️ Modo Claro" : "🌙 Modo Oscuro"}
              </button>
              <div style={{ fontSize: 14, color: "var(--text-muted)" }}>👤 {user.name}</div>
              <div style={{ fontSize: 13, color: "var(--text-dim)", marginBottom: 8 }}>{user.role === "admin" ? "Administrador" : "Empleado"}</div>
              <button onClick={() => setUser(null)} style={{ ...btn, background: "transparent", color: "#EF5350", padding: "6px 10px", fontSize: 14 }}>Cerrar sesión</button>
            </div>
          </div>
        </div>

        {/* MAIN CONTENT */}
        <div className="lv-main" ref={mainContentRef} style={{ flex: 1, padding: 28, overflowY: "auto", minWidth: 0 }}>

          <div className="lv-shortcuts-bar" style={{ position: "sticky", top: -28, marginTop: -28, marginLeft: -28, marginRight: -28, zIndex: 60, background: "var(--bg-card)", backdropFilter: "blur(6px)", borderBottom: "1px solid var(--border)", padding: "10px 28px", marginBottom: 20, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {[
              { key: "F1", icon: "👕", label: "Órdenes" },
              { key: "F2", icon: "📦", label: "Entregas" },
              { key: "F3", icon: "💰", label: "Gastos" },
              { key: "F4", icon: "🗂", label: "Orden Manual" },
              { key: "F5", icon: "📋", label: "Inventario" },
              { key: "F6", icon: "🔍", label: "Comparativo" },
              { key: "F7", icon: "🔎", label: "Buscar Prendas" },
              { key: "F8", icon: "📷", label: "Evidencia" },
            ].map(s => (
              <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.03)", border: "1px solid var(--bg-surface)", borderRadius: 8, padding: "4px 10px 4px 6px" }}>
                <span style={{ background: "var(--bg-app)", border: "1px solid var(--border)", borderRadius: 5, padding: "2px 6px", fontSize: 12, fontWeight: 800, color: "#4FC3F7", fontFamily: "monospace", boxShadow: "0 1px 0 var(--border)" }}>{s.key}</span>
                <span style={{ fontSize: 14, color: "var(--text-muted)" }}>{s.icon} {s.label}</span>
              </div>
            ))}
            {(!isOnline || offlineQueue.length > 0 || offlineActionQueue.length > 0) && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: "auto", background: !isOnline ? "rgba(239,83,80,0.15)" : "rgba(255,213,79,0.15)", border: `1px solid ${!isOnline ? "rgba(239,83,80,0.4)" : "rgba(255,213,79,0.4)"}`, borderRadius: 8, padding: "5px 12px" }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: !isOnline ? "#EF5350" : "var(--warning-text)" }}>
                  {!isOnline ? "📡 Sin conexión" : syncing ? "🔄 Sincronizando..." : `⏳ ${offlineQueue.length + offlineActionQueue.length} pendiente${(offlineQueue.length+offlineActionQueue.length)!==1?"s":""} por subir`}
                </span>
                {isOnline && (offlineQueue.length > 0 || offlineActionQueue.length > 0) && !syncing && (
                  <button onClick={() => { syncOfflineQueue(); syncOfflineActionQueue(); }} style={{ ...btn, background: "rgba(255,213,79,0.25)", color: "var(--warning-text)", padding: "3px 10px", fontSize: 13 }}>Sincronizar ahora</button>
                )}
              </div>
            )}
          </div>

          {/* DASHBOARD */}
          {tab === "dashboard" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
                <h2 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>Dashboard</h2>
                <input type="date" value={filterDate} onChange={e => setFilterDate(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 160 }} />
              </div>
              <div className="lv-kpi-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 16, marginBottom: 24 }}>
                {[{label:"Ingresos del día",value:`$${Math.round(todayRevenue)}`,icon:"💵",color:"#66BB6A"},{label:"Gastos del día",value:`$${Math.round(todayExp)}`,icon:"📤",color:"#EF5350"},{label:"Utilidad",value:`$${Math.round(todayRevenue-todayExp)}`,icon:"📈",color:"#4FC3F7"},{label:"Prendas del día",value:todayGarments,icon:"👕",color:"var(--warning-text)"}].map((kpi,i) => (
                  <div key={i} style={{ ...card, borderLeft: `4px solid ${kpi.color}` }}>
                    <div style={{ fontSize: 28, marginBottom: 6 }}>{kpi.icon}</div>
                    <div style={{ fontSize: 25, fontWeight: 800, color: kpi.color }}>{kpi.value}</div>
                    <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 2 }}>{kpi.label}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 16 }}>
                <div style={card}>
                  <h3 style={{ margin: "0 0 16px", fontSize: 17, color: "var(--text-muted)" }}>Órdenes recientes</h3>
                  {todayOrders.slice(0,5).map(o => (
                    <div key={o.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--bg-surface)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
                            {o.order_number && <span style={{ fontSize: 13, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", fontWeight: 800, padding: "2px 7px", borderRadius: 6 }}>{shownOrderNum(o.order_number)}</span>}
                            <div style={{ fontWeight: 600, fontSize: 16 }}>{o.client_name}</div>
                          </div>
                          <div style={{ fontSize: 14, color: "var(--text-muted)" }}>{getServiceLabel(o.service, services)} · {o.garments} prendas</div>
                          {orderItems[o.id] && <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>{orderItems[o.id].map((it,i) => <span key={i} style={{ fontSize: 13, background: "rgba(79,195,247,0.1)", color: "#4FC3F7", padding: "2px 7px", borderRadius: 10 }}>{it.service&&(() => { const sv=services.find(s=>s.id===it.service); return sv?sv.icon+" ":""; })()}{GARMENT_ICONS[it.garment_type]||"👕"} {it.garment_type} x{it.quantity}{it.color?` · ${it.color}`:""} · ${Math.round(Number(it.price)*Number(it.quantity))}</span>)}</div>}
                        </div>
                        <div style={{ textAlign: "right", flexShrink: 0, marginLeft: 8 }}>
                          <div style={{ fontWeight: 700, color: "#66BB6A" }}>${Math.round(Number(o.price))}</div>
                          <span style={{ fontSize: 13, background: STATUS_LABELS[o.status]?.color+"22", color: STATUS_LABELS[o.status]?.color, padding: "2px 8px", borderRadius: 20 }}>{STATUS_LABELS[o.status]?.label}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                  {todayOrders.length === 0 && <p style={{ color: "var(--text-dim)", fontSize: 15 }}>Sin órdenes en esta fecha</p>}
                </div>
                <div style={card}>
                  <h3 style={{ margin: "0 0 16px", fontSize: 17, color: "var(--text-muted)" }}>Servicios del día</h3>
                  {services.map(sv => {
                    const cnt = todayOrders.filter(o => (o.service||"").split(",").map(s=>s.trim()).includes(sv.id)).length;
                    return <div key={sv.id} style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
                      <div style={{ fontSize: 21 }}>{sv.icon}</div>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15, marginBottom: 4 }}><span>{sv.label}</span><span style={{ fontWeight: 700 }}>{cnt}</span></div>
                        <div style={{ height: 6, borderRadius: 3, background: "var(--bg-surface)" }}><div style={{ height: 6, borderRadius: 3, background: sv.color, width: `${todayOrders.length?(cnt/todayOrders.length)*100:0}%`, transition: "width 0.5s" }} /></div>
                      </div>
                    </div>;
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ORDERS */}
          {tab === "orders" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>Órdenes</h2>
                  <input type="date" value={orderFilterDate} onChange={e => setOrderFilterDate(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 160, fontSize: 15 }} />
                  {orderFilterDate && <button onClick={() => setOrderFilterDate("")} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "6px 12px", fontSize: 14 }}>Ver todas</button>}
                  <select value={orderStatusFilter} onChange={e => { setOrderStatusFilter(e.target.value); if (e.target.value) setOrderFilterDate(""); }} style={{ ...inp, width: 160, fontSize: 15 }}>
                    <option value="" style={{ background:"#1a1a2e",color:"#fff" }}>Todos los estados</option>
                    {Object.entries(STATUS_LABELS).map(([k,v]) => <option key={k} value={k} style={{ background:"#1a1a2e",color:"#fff" }}>{v.label}</option>)}
                  </select>
                </div>
                <div style={{ display: "flex", gap: 10 }}>
                  {isAdmin && <button onClick={exportOrders} style={{ ...btn, background: "rgba(102,187,106,0.15)", color: "#66BB6A", padding: "8px 14px", fontSize: 14 }}>📥 Exportar Excel</button>}
                  <button onClick={() => {
                    const defaultSvc = emptyItem.service;
                    const defaultType = emptyItem.garment_type;
                    const priceByService = precioByService[defaultSvc]?.[defaultType];
                    const priceDefault = precioDefaults[defaultType];
                    const defaultPrice = priceByService || priceDefault || "";
                    setItems([{ ...emptyItem, price: defaultPrice }]);
                    setNewOrder({ ...emptyOrder, delivery_date: getDeliveryDefault() }); lastAutoNotesRef.current = "";
                    setModal("newOrder");
                    setTimeout(()=>{phoneInputRef.current?.focus();},50);
                  }} style={{ ...btn, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff" }}>+ Nueva Orden</button>
                </div>
              </div>
              {orderFilterDate && <p style={{ margin: "0 0 14px", fontSize: 14, color: "var(--text-muted)" }}>{orderStatusFilter === "entregado" ? "📅 Filtrando por fecha de entrega" : "📅 Filtrando por fecha de ingreso"}</p>}
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 16 }}>
                  <thead><tr style={{ background: "var(--bg-surface)" }}>{["# Orden","Cliente","Prendas","Servicio","Total","Fecha","Entrega","Estado","Recibo",""].map((h,i) => <th key={i} style={{ padding: "10px 14px", textAlign: "left", color: "var(--text-muted)", fontWeight: 600, fontSize: 14 }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {filteredOrders.map(o => (
                      <tr key={o.id} style={{ borderBottom: "1px solid var(--bg-surface)" }}>
                        <td style={{ padding: "12px 14px" }}><span style={{ background: "rgba(79,195,247,0.15)", color: "#4FC3F7", fontWeight: 800, padding: "4px 10px", borderRadius: 8, fontSize: 15 }}>{shownOrderNum(o.order_number)||"—"}</span></td>
                        <td style={{ padding: "12px 14px" }}><div style={{ fontWeight: 600, display:"flex", alignItems:"center", gap:6 }}>{o.client_name}{o.a_domicilio && <span title="Recibido a domicilio" style={{ fontSize: 13, background: "rgba(102,187,106,0.15)", color: "#66BB6A", padding: "1px 6px", borderRadius: 10 }}>🛵</span>}{o.paid_at_intake && <span title="Pagado al recibir" style={{ fontSize: 13, background: "rgba(255,213,79,0.15)", color: "var(--warning-text)", padding: "1px 6px", borderRadius: 10 }}>💰</span>}{o._offline && <span title="Pendiente de sincronizar (guardado sin conexión)" style={{ fontSize: 13, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "1px 6px", borderRadius: 10 }}>⏳</span>}</div><div style={{ fontSize: 13, color: "var(--text-muted)" }}>{o.phone}</div></td>
                        <td style={{ padding: "12px 14px" }}>
                          <div style={{ fontWeight: 600 }}>{o.garments} prendas</div>
                          {orderItems[o.id] && <div style={{ display: "flex", gap: 3, flexWrap: "wrap", marginTop: 3 }}>{orderItems[o.id].map((it,i) => <span key={i} style={{ fontSize: 12, background: "var(--bg-surface)", borderRadius: 8, padding: "3px 7px" }}>{it.service&&(() => { const sv=services.find(s=>s.id===it.service); return sv?sv.icon+" ":""; })()}<strong>{it.quantity}×</strong> {GARMENT_ICONS[it.garment_type]||"👕"} {it.garment_type}{it.color&&<span style={{ color: "#C792EA" }}> · {it.color}</span>}<span style={{ color: "#66BB6A", fontWeight: 700 }}> ${Math.round(Number(it.price)*Number(it.quantity))}</span></span>)}</div>}
                        </td>
                        <td style={{ padding: "12px 14px" }}><div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>{(o.service||"").split(",").map(sid => { const sv=services.find(s=>s.id===sid.trim()); return sv?<span key={sid} style={{ background:sv.color+"22",color:sv.color,padding:"2px 8px",borderRadius:20,fontSize:13 }}>{sv.icon} {sv.label}</span>:null; })}</div></td>
                        <td style={{ padding: "12px 14px", fontWeight: 800, color: "#66BB6A", fontSize: 18 }}>${Math.round(Number(o.price))}</td>
                        <td style={{ padding: "12px 14px", color: "var(--text-muted)", fontSize: 14 }}>{o.date}</td>
                        <td style={{ padding: "12px 14px" }}><span style={{ fontSize: 14, background: "rgba(230,81,0,0.12)", color: "#E65100", fontWeight: 600, padding: "3px 8px", borderRadius: 8 }}>📅 {o.delivery_date||"—"}</span></td>
                        <td style={{ padding: "12px 14px" }}><span style={{ background: STATUS_LABELS[o.status]?.color+"22", color: STATUS_LABELS[o.status]?.color, padding: "3px 10px", borderRadius: 20, fontSize: 14, fontWeight: 600 }}>{STATUS_LABELS[o.status]?.label}</span></td>
                        <td style={{ padding: "12px 14px" }}>
                          {o.recibo_enviado === "whatsapp"
                            ? <span style={{ background:"rgba(37,211,102,0.15)",color:"#25D366",padding:"3px 8px",borderRadius:20,fontSize:13,fontWeight:600 }}>📱 WA</span>
                            : o.recibo_enviado === "impreso"
                            ? <span style={{ background:"rgba(79,195,247,0.15)",color:"#4FC3F7",padding:"3px 8px",borderRadius:20,fontSize:13,fontWeight:600 }}>🖨️ Impreso</span>
                            : <span style={{ color:"var(--text-dim)",fontSize:13 }}>—</span>}
                        </td>
                        <td style={{ padding: "12px 14px" }}>
                          {(() => { const abonado=getAbonado(o.id); const saldo=getSaldo(o); return abonado>0?<div style={{ fontSize:13 }}><div style={{ color:"#66BB6A" }}>Abonado: ${Math.round(abonado).toLocaleString()}</div><div style={{ color:saldo>0?"var(--warning-text)":"#66BB6A",fontWeight:700 }}>Saldo: ${Math.round(saldo).toLocaleString()}</div></div>:null; })()}
                        </td>
                        <td style={{ padding: "12px 14px" }}>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button title="Registrar abono" onClick={() => { setAbonoModal(o); setNewAbono({ amount:"", payment_method:"efectivo", date: today }); }} style={{ ...btn, background: "rgba(255,213,79,0.15)", color: "var(--warning-text)", padding: "5px 10px", fontSize: 14 }}>💰</button>
                            {!o.paid_at_intake ? (
                              <button title="Marcar como pagada al recibir" onClick={() => { setMarkPaidModal(o); setMarkPaidMethod("efectivo"); }} style={{ ...btn, background: "rgba(102,187,106,0.15)", color: "#66BB6A", padding: "5px 10px", fontSize: 14 }}>✅💰</button>
                            ) : (
                              <button title="Corregir método de pago" onClick={() => { setMarkPaidModal(o); setMarkPaidMethod(o.payment_method || "efectivo"); }} style={{ ...btn, background: "rgba(255,138,101,0.15)", color: "#FF8A65", padding: "5px 10px", fontSize: 14 }}>✏️💰</button>
                            )}
                            <button onClick={() => printOrderQZ(o, null, 1)} title="Imprimir" style={{ ...btn, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", padding: "5px 10px", fontSize: 14 }}>🖨️</button>{o.phone && <button onClick={() => enviarReciboWA(o)} title="Enviar recibo por WhatsApp" style={{ ...btn, background: "rgba(37,211,102,0.15)", color: "#25D366", padding: "5px 10px", fontSize: 14 }}>📱</button>}
                            <button onClick={async () => { const ok=await checkClave("eliminar"); if(!ok)return; if(window.confirm("¿Eliminar esta orden?"))deleteOrder(o.id); }} title="Eliminar" style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "5px 10px", fontSize: 14 }}>🗑</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredOrders.length === 0 && <p style={{ color: "var(--text-dim)", textAlign: "center", padding: 40 }}>No hay órdenes en esta fecha</p>}
              </div>
            </div>
          )}

          {/* ENTREGAS */}
          {tab === "entregas" && (
            <div>
              <h2 style={{ margin: "0 0 24px", fontSize: 25, fontWeight: 800 }}>📦 Entregas</h2>
              <div style={{ ...card, marginBottom: 20 }}>
                <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 8, fontWeight: 600 }}>BUSCAR POR TELÉFONO O NÚMERO DE ORDEN</label>
                <div style={{ display: "flex", gap: 10 }}>
                  <input style={{ ...inp, flex: 1, fontSize: 18 }} placeholder="Ej: 3105604421 o S0001" value={entregaSearch} onChange={e => { setEntregaSearch(e.target.value); setEntregaResults(null); setEntregaResult(null); }} onKeyDown={e => e.key === "Enter" && searchEntrega()} />
                  <button onClick={searchEntrega} style={{ ...btn, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", padding: "10px 24px" }}>🔍 Buscar</button>
                </div>
              </div>

              {entregaResults !== null && entregaResults.length === 0 && <div style={{ ...card, textAlign: "center", color: "#EF5350", padding: 32 }}><div style={{ fontSize: 46, marginBottom: 8 }}>😕</div><div style={{ fontWeight: 600 }}>No se encontró ninguna orden</div></div>}

              {entregaResults !== null && entregaResults.length > 0 && !entregaResult && (
                <div style={{ paddingBottom: selectedEntregas.length > 0 ? (entregaMultiExpandido ? 420 : 230) : 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                    <div style={{ fontSize: 15, color: "var(--text-muted)" }}>Se encontraron <strong style={{ color: "#4FC3F7" }}>{entregaResults.length} órdenes</strong> para este cliente</div>
                    {entregaResults.some(o => o.status !== "entregado") && (
                      <button onClick={() => { const pending=entregaResults.filter(o=>o.status!=="entregado"); if(selectedEntregas.length===pending.length)setSelectedEntregas([]);else setSelectedEntregas(pending); }} style={{ ...btn, background: "rgba(79,195,247,0.1)", color: "#4FC3F7", padding: "6px 14px", fontSize: 14 }}>
                        {selectedEntregas.length===entregaResults.filter(o=>o.status!=="entregado").length?"Deseleccionar todo":"Seleccionar pendientes"}
                      </button>
                    )}
                  </div>
                  {selectedEntregas.length > 0 && (
                    <div className="lv-fixed-actionbar" style={{ ...card, border: "1px solid #66BB6A", background: "var(--bg-card)", boxShadow: "0 -6px 24px rgba(0,0,0,0.6)", borderRadius: "16px 16px 0 0" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                        <div>
                          <div style={{ fontWeight: 700, color: "#66BB6A", fontSize: 18 }}>{selectedEntregas.length} orden{selectedEntregas.length>1?"es":""} seleccionada{selectedEntregas.length>1?"s":""}</div>
                          <div style={{ fontSize: 15, color: "var(--text-muted)" }}>Total: <strong style={{ color: "#66BB6A" }}>${Math.round(selectedEntregas.reduce((s,o)=>s+Number(o.price),0))}</strong> · {selectedEntregas.reduce((s,o)=>s+Number(o.garments),0)} prendas</div>
                        </div>
                        <button onClick={() => setSelectedEntregas([])} style={{ ...btn, background: "transparent", color: "var(--text-muted)", padding: "4px 10px", fontSize: 14 }}>✕ Cancelar</button>
                      </div>
                      <div style={{ marginBottom: 12 }}>
                        <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 8, fontWeight: 600 }}>MÉTODO DE PAGO <span style={{ fontWeight: 400, color: "var(--text-dim)" }}>(aplicar a todos)</span></label>
                        <div style={{ display: "flex", gap: 8 }}>
                          {[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt => (
                            <label key={opt.value} onClick={() => { setEntregaMultiPayment(opt.value); setEntregaMultiPaymentByOrder(prev => { const next = {...prev}; selectedEntregas.forEach(o => { next[o.id] = opt.value; }); return next; }); }} style={{ flex:1,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:13,fontWeight:600,background:entregaMultiPayment===opt.value?"rgba(102,187,106,0.2)":"rgba(255,255,255,0.04)",border:`2px solid ${entregaMultiPayment===opt.value?"#66BB6A":"var(--border)"}`,borderRadius:8,padding:"8px 4px",color:entregaMultiPayment===opt.value?"#66BB6A":"var(--text-muted)" }}>{opt.label}</label>
                          ))}
                        </div>
                      </div>
                      <button onClick={() => setEntregaMultiExpandido(v => !v)} style={{ ...btn, width:"100%",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",padding:"7px 10px",fontSize:14,marginBottom:10 }}>{entregaMultiExpandido ? "▲ Ocultar opciones" : "⚙️ Más opciones (fecha, pago mixto, sin recibo)"}</button>
                      {entregaMultiExpandido && (<>
                      <div style={{ marginBottom: 12 }}>
                        <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 4, fontWeight: 600 }}>FECHA DE LA ENTREGA</label>
                        <input type="date" value={entregaMultiDate} onChange={e=>setEntregaMultiDate(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 180 }} />
                      </div>
                      <div style={{ marginBottom: 12 }}>
                        <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 8, fontWeight: 600 }}>💸 PAGO MIXTO — ajusta el método de cada recibo si no pagaron todo con el mismo</label>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 180, overflowY: "auto" }}>
                          {selectedEntregas.map(o => (
                            <div key={o.id} style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--bg-app)", borderRadius: 8, padding: "6px 10px" }}>
                              <span style={{ fontSize: 13, color: "var(--text-muted)", minWidth: 90 }}>{shownOrderNum(o.order_number)} · ${Math.round(Number(o.price))}</span>
                              <div style={{ display: "flex", gap: 4, flex: 1 }}>
                                {[{value:"efectivo",label:"💵"},{value:"nequi",label:"📱"},{value:"daviplata",label:"💜"},{value:"breb",label:"🔵"},{value:"tarjeta",label:"💳"}].map(opt => (
                                  <button key={opt.value} onClick={() => setEntregaMultiPaymentByOrder(prev => ({ ...prev, [o.id]: opt.value }))} title={opt.value} style={{ flex:1,padding:"5px 0",borderRadius:6,border:`1.5px solid ${entregaMultiPaymentByOrder[o.id]===opt.value?"#66BB6A":"var(--border)"}`,background:entregaMultiPaymentByOrder[o.id]===opt.value?"rgba(102,187,106,0.2)":"transparent",cursor:"pointer",fontSize:14 }}>{opt.label}</button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div style={{ marginBottom: 16 }}>
                        <label onClick={() => setEntregaMultiSinRecibo(!entregaMultiSinRecibo)} style={{ display:"flex",alignItems:"center",gap:8,cursor:"pointer",background:entregaMultiSinRecibo?"rgba(255,213,79,0.1)":"rgba(255,255,255,0.04)",border:`1px solid ${entregaMultiSinRecibo?"#FFD54F":"var(--border)"}`,borderRadius:8,padding:"10px 14px" }}>
                          <input type="checkbox" checked={entregaMultiSinRecibo} onChange={e=>setEntregaMultiSinRecibo(e.target.checked)} style={{ width:16,height:16,accentColor:"#FFD54F" }} />
                          <span style={{ fontSize:15,color:entregaMultiSinRecibo?"var(--warning-text)":"var(--text-muted)" }}>📋 Entregado sin recibo</span>
                        </label>
                      </div>
                      </>)}
                      {(() => {
                        const faltantes = selectedEntregas.filter(o => !entregaMultiPaymentByOrder[o.id]).length;
                        return (
                          <button onClick={confirmarMultiEntrega} disabled={faltantes>0} style={{ ...btn, width:"100%",background:"linear-gradient(135deg,#66BB6A,#388E3C)",color:"#fff",padding:14,fontSize:17,fontWeight:800,borderRadius:10,opacity:faltantes>0?0.5:1,cursor:faltantes>0?"not-allowed":"pointer" }}>
                            {faltantes>0 ? `⚠️ Falta el método de pago de ${faltantes} recibo${faltantes>1?"s":""}` : `✅ Confirmar ${selectedEntregas.length} entrega${selectedEntregas.length>1?"s":""} · $${Math.round(selectedEntregas.reduce((s,o)=>s+Number(o.price),0))}`}
                          </button>
                        );
                      })()}
                    </div>
                  )}
                  {entregaResults.map(o => {
                    const isSelected=selectedEntregas.some(s=>s.id===o.id), isPending=o.status!=="entregado";
                    const yaSinRecibo = !isPending && o.sin_recibo;
                    return <div key={o.id} style={{ ...card, marginBottom: 10, borderLeft: `4px solid ${yaSinRecibo?"#EF5350":isSelected?"#66BB6A":STATUS_LABELS[o.status]?.color||"var(--border)"}`, background: yaSinRecibo?"rgba(239,83,80,0.06)":isSelected?"rgba(102,187,106,0.06)":"var(--bg-card)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1 }}>
                          {isPending && <input type="checkbox" checked={isSelected} onChange={() => { setSelectedEntregas(prev=>isSelected?prev.filter(s=>s.id!==o.id):[...prev,o]); setEntregaMultiPaymentByOrder(prev => { const next = { ...prev }; if (isSelected) delete next[o.id]; else next[o.id] = entregaMultiPayment || ""; return next; }); }} style={{ width:20,height:20,accentColor:"#66BB6A",cursor:"pointer",flexShrink:0 }} />}
                          {!isPending && <span style={{ fontSize: 21, flexShrink: 0 }}>{yaSinRecibo?"⚠️":"✅"}</span>}
                          <div style={{ flex: 1 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                              <span style={{ background: "rgba(79,195,247,0.15)", color: "#4FC3F7", fontWeight: 800, padding: "3px 10px", borderRadius: 6, fontSize: 15 }}>{shownOrderNum(o.order_number)||"—"}</span>
                              <span style={{ background: STATUS_LABELS[o.status]?.color+"22", color: STATUS_LABELS[o.status]?.color, padding: "3px 10px", borderRadius: 20, fontSize: 14, fontWeight: 600 }}>{STATUS_LABELS[o.status]?.label}</span>
                              {yaSinRecibo && <span style={{ background: "rgba(239,83,80,0.2)", color: "#EF5350", padding: "3px 10px", borderRadius: 20, fontSize: 14, fontWeight: 700 }}>⚠️ Entregada sin recibo</span>}
                            </div>
                            <div style={{ fontSize: 15, color: "var(--text-muted)" }}>{getServiceLabel(o.service, services)} · {o.garments} prendas</div>
                            <div style={{ fontSize: 14, color: "var(--text-dim)", marginTop: 2 }}>Ingreso: {o.date} · Entrega: {o.delivery_date||"—"}{o.delivered_by&&<span style={{ color:"#C792EA" }}> · 👤 {o.delivered_by}</span>}</div>
                          </div>
                        </div>
                        <div style={{ textAlign: "right", marginLeft: 12 }}>
                          <div style={{ fontWeight: 800, fontSize: 21, color: "#66BB6A", marginBottom: 4 }}>${Math.round(Number(o.price))}</div>
                          <button onClick={() => { setEntregaResult(o); setEntregaConfirmed(false); setEntregaPayment(""); setEntregaSinRecibo(false); setShowParcialForm(false); setParcialQtys({}); setParcialConfirmedInfo(null); setParcialPayment(""); }} style={{ ...btn, background: yaSinRecibo?"rgba(239,83,80,0.15)":"rgba(79,195,247,0.1)", color: yaSinRecibo?"#EF5350":"#4FC3F7", padding: "4px 10px", fontSize: 13 }}>Ver detalle →</button>
                        </div>
                      </div>
                    </div>;
                  })}
                </div>
              )}

              {entregaResult && (
                <div>
                  {entregaResults && entregaResults.length > 1 && <button onClick={() => { setEntregaResult(null); setEntregaConfirmed(false); }} style={{ ...btn, background: "rgba(79,195,247,0.1)", color: "#4FC3F7", marginBottom: 16, fontSize: 15, padding: "8px 16px" }}>← Volver a la lista</button>}
                  <div style={{ ...card, border: entregaConfirmed ? "1px solid #66BB6A" : "1px solid #4FC3F7" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                          <span style={{ background: "rgba(79,195,247,0.15)", color: "#4FC3F7", fontWeight: 800, padding: "4px 12px", borderRadius: 8, fontSize: 18 }}>{shownOrderNum(entregaResult.order_number)||"—"}</span>
                          <span style={{ background: STATUS_LABELS[entregaResult.status]?.color+"22", color: STATUS_LABELS[entregaResult.status]?.color, padding: "4px 12px", borderRadius: 20, fontSize: 15, fontWeight: 600 }}>{STATUS_LABELS[entregaResult.status]?.label}</span>
                        </div>
                        <div style={{ fontWeight: 800, fontSize: 23, marginBottom: 2 }}>{entregaResult.client_name}</div>
                        <div style={{ color: "var(--text-muted)", fontSize: 16 }}>📞 {entregaResult.phone}</div>
                        {(() => {
                          const env = (orders.find(x => x.id === entregaResult.id) || entregaResult).recibo_enviado;
                          return <div style={{ marginTop: 8 }}>
                            {env === "whatsapp"
                              ? <span style={{ background:"rgba(37,211,102,0.15)",color:"#25D366",padding:"4px 12px",borderRadius:20,fontSize:14,fontWeight:700 }}>📱 Recibo enviado por WhatsApp</span>
                              : env === "impreso"
                              ? <span style={{ background:"rgba(79,195,247,0.15)",color:"#4FC3F7",padding:"4px 12px",borderRadius:20,fontSize:14,fontWeight:700 }}>🖨️ Recibo impreso (no enviado por WhatsApp)</span>
                              : <span style={{ background:"rgba(255,255,255,0.06)",color:"var(--text-dim)",padding:"4px 12px",borderRadius:20,fontSize:14,fontWeight:600 }}>Recibo sin enviar por WhatsApp</span>}
                          </div>;
                        })()}
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontWeight: 800, fontSize: 32, color: "#66BB6A" }}>${Math.round(Number(entregaResult.price))}</div>
                        <div style={{ fontSize: 14, color: "var(--text-muted)" }}>Total orden</div>
                        {getAbonado(entregaResult.id) > 0 && <>
                          <div style={{ fontSize: 15, color: "#4FC3F7", marginTop: 4 }}>Abonado: ${Math.round(getAbonado(entregaResult.id)).toLocaleString()}</div>
                          <div style={{ fontSize: 17, fontWeight: 800, color: "var(--warning-text)" }}>Saldo: ${Math.round(getSaldo(entregaResult)).toLocaleString()}</div>
                        </>}
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 12, marginBottom: 20 }}>
                      {[{label:"SERVICIO",value:getServiceLabel(entregaResult.service, services)},{label:"PRENDAS",value:`${entregaResult.garments} prendas`},{label:"FECHA ENTREGA",value:`📅 ${entregaResult.delivery_date||"—"}`,color:"var(--warning-text)"}].map((item,i) => (
                        <div key={i} style={{ background: "var(--bg-app)", borderRadius: 8, padding: "10px 14px" }}>
                          <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 2 }}>{item.label}</div>
                          <div style={{ fontWeight: 600, color: item.color||"var(--text-primary)" }}>{item.value}</div>
                        </div>
                      ))}
                    </div>
                    {orderItems[entregaResult.id] && <div style={{ marginBottom: 20 }}><div style={{ fontSize: 14, color: "var(--text-muted)", marginBottom: 8, fontWeight: 600 }}>DETALLE DE PRENDAS</div><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{orderItems[entregaResult.id].map((it,i) => <div key={i} style={{ background: "var(--bg-surface)", borderRadius: 8, padding: "6px 12px", fontSize: 14 }}>{it.service&&(() => { const sv=services.find(s=>s.id===it.service); return sv?<span style={{ color:sv.color }}>{sv.icon} </span>:null; })()}<span style={{ fontWeight:700,color:"#4FC3F7" }}>{it.quantity}×</span> <span>{GARMENT_ICONS[it.garment_type]||"👕"} {it.garment_type}</span>{it.color&&<span style={{ color:"#C792EA" }}> · {it.color}</span>}<span style={{ color:"#66BB6A",fontWeight:700 }}> · ${Math.round(Number(it.price)*Number(it.quantity))}</span></div>)}</div></div>}
                    {entregaResultMedia.length > 0 && (
                      <div style={{ marginBottom: 20 }}>
                        <div style={{ fontSize: 14, color: "var(--text-muted)", marginBottom: 8, fontWeight: 600 }}>📷 EVIDENCIA GUARDADA ({entregaResultMedia.length})</div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {entregaResultMedia.map(m => (
                            <div key={m.id} style={{ position:"relative" }}>
                              <a href={RUNS_IN_TAURI ? undefined : m.url} target="_blank" rel="noreferrer" style={{ display:"block" }}>
                                {m.type === "photo" ? (
                                  <img src={m.url} alt="" style={{ width:70,height:70,objectFit:"cover",borderRadius:8,border:"1px solid var(--border)" }} />
                                ) : (
                                  RUNS_IN_TAURI ? <video src={m.url} controls style={{ width:70,height:70,objectFit:"cover",borderRadius:8,border:"1px solid var(--border)" }} /> : <div style={{ width:70,height:70,borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-surface)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:24 }}>🎬</div>
                                )}
                                {etiquetaFotoAuto(m) && <div style={{ position:"absolute",bottom:2,left:2,right:2,background:"rgba(0,0,0,0.7)",borderRadius:5,padding:"1px 3px",fontSize:10,color:"#fff",textAlign:"center" }}>{etiquetaFotoAuto(m)}</div>}
                              </a>
                              <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); deleteMediaItem(m); }} title="Eliminar" style={{ position:"absolute",top:-6,right:-6,width:20,height:20,borderRadius:"50%",border:"none",background:"rgba(239,83,80,0.95)",color:"#fff",fontSize:11,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center" }}>🗑</button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {entregaResult.paid_at_intake && <div style={{ background: "rgba(255,213,79,0.1)", border: "1px solid rgba(255,213,79,0.3)", borderRadius: 8, padding: "10px 14px", marginBottom: 20, fontSize: 15, color: "var(--warning-text)", fontWeight: 700 }}>💰 Esta orden ya fue pagada al recibir la ropa el {entregaResult.date} ({entregaResult.payment_method==="nequi"?"Nequi":entregaResult.payment_method==="daviplata"?"Daviplata":entregaResult.payment_method==="breb"?"Bre-b":entregaResult.payment_method==="tarjeta"?"Tarjeta":"Efectivo"}). No hay nada pendiente por cobrar.</div>}
                    {entregaResult.notes && <div style={{ background: "rgba(255,213,79,0.08)", border: "1px solid rgba(255,213,79,0.2)", borderRadius: 8, padding: "10px 14px", marginBottom: 20, fontSize: 15, color: "var(--warning-text)" }}>📝 {entregaResult.notes}</div>}
                    {entregaResult.status !== "entregado" && !entregaConfirmed && !showParcialForm && !parcialConfirmedInfo && (
                      <>
                        <div style={{ marginBottom: 16 }}>
                          <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 4, fontWeight: 600 }}>FECHA DE LA ENTREGA</label>
                          <input type="date" value={entregaDate} onChange={e=>setEntregaDate(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 180 }} />
                        </div>
                        <div style={{ marginBottom: 16 }}>
                          <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 8, fontWeight: 600 }}>MÉTODO DE PAGO</label>
                          <div style={{ display: "flex", gap: 10 }}>
                            {[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt => (
                              <label key={opt.value} onClick={() => setEntregaPayment(opt.value)} style={{ flex:1,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:14,fontWeight:600,background:entregaPayment===opt.value?"rgba(79,195,247,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${entregaPayment===opt.value?"#4FC3F7":"var(--border)"}`,borderRadius:10,padding:"8px 4px",color:entregaPayment===opt.value?"#4FC3F7":"var(--text-muted)" }}>{opt.label}</label>
                            ))}
                          </div>
                        </div>
                        <div style={{ marginBottom: 20 }}>
                          <label onClick={() => setEntregaSinRecibo(!entregaSinRecibo)} style={{ display:"flex",alignItems:"center",gap:10,cursor:"pointer",background:entregaSinRecibo?"rgba(255,213,79,0.1)":"rgba(255,255,255,0.04)",border:`1px solid ${entregaSinRecibo?"#FFD54F":"var(--border)"}`,borderRadius:10,padding:"12px 16px" }}>
                            <input type="checkbox" checked={entregaSinRecibo} onChange={e=>setEntregaSinRecibo(e.target.checked)} style={{ width:18,height:18,accentColor:"#FFD54F" }} />
                            <div><div style={{ fontWeight:600,color:entregaSinRecibo?"var(--warning-text)":"var(--text-muted)" }}>📋 Entregado sin recibo</div><div style={{ fontSize:14,color:"var(--text-dim)" }}>El cliente no presentó recibo físico</div></div>
                          </label>
                        </div>
                        <button onClick={confirmarEntrega} disabled={!entregaPayment} style={{ ...btn, width:"100%",background:"linear-gradient(135deg,#66BB6A,#388E3C)",color:"#fff",padding:16,fontSize:18,fontWeight:800,borderRadius:10,marginBottom:10,opacity:!entregaPayment?0.5:1,cursor:!entregaPayment?"not-allowed":"pointer" }}>{!entregaPayment?"⚠️ Selecciona un método de pago":`✅ Confirmar Entrega Completa · $${Math.round(getSaldo(entregaResult))}`}</button>
                        {getItemsPendientes(entregaResult.id).length > 1 && (
                          <button onClick={() => { setShowParcialForm(true); setParcialQtys({}); setParcialPayment(""); }} style={{ ...btn, width:"100%",background:"rgba(255,138,101,0.15)",color:"#FF8A65",border:"1px solid rgba(255,138,101,0.4)",padding:14,fontSize:16,fontWeight:700,borderRadius:10,marginTop:10 }}>📦 Entrega Parcial (solo algunas prendas)</button>
                        )}
                        <button onClick={() => { setAbonoModal(entregaResult); setNewAbono({ amount:"", payment_method:"efectivo", date: today }); }} style={{ ...btn, width:"100%",background:"rgba(255,213,79,0.1)",color:"var(--warning-text)",border:"1px solid rgba(255,213,79,0.3)",padding:14,fontSize:16,fontWeight:700,borderRadius:10,marginTop:10 }}>💰 Registrar Abono (el cliente no se lleva la ropa hoy)</button>
                      </>
                    )}

                    {showParcialForm && !parcialConfirmedInfo && (
                      <div>
                        <div style={{ fontSize:14,color:"var(--text-muted)",fontWeight:600,marginBottom:10 }}>¿CUÁNTAS SE LLEVA EL CLIENTE AHORA?</div>
                        <div style={{ display:"flex",flexDirection:"column",gap:8,marginBottom:16 }}>
                          {getItemsPendientes(entregaResult.id).map(it => (
                            <div key={it.id} style={{ background:"var(--bg-app)",borderRadius:10,padding:"10px 14px",display:"flex",justifyContent:"space-between",alignItems:"center",gap:10 }}>
                              <div>
                                <div style={{ fontWeight:600,fontSize:15 }}>{GARMENT_ICONS[it.garment_type]||"👕"} {it.garment_type}{it.color?<span style={{ color:"#C792EA" }}> · {it.color}</span>:null}</div>
                                <div style={{ fontSize:13,color:"var(--text-muted)" }}>Pendientes: {it.pendiente} · ${Math.round(Number(it.price)).toLocaleString()} c/u</div>
                              </div>
                              <input type="number" min={0} max={it.pendiente} placeholder="0" value={parcialQtys[it.id]||""} onChange={e=>{ const v=Math.max(0,Math.min(Number(e.target.value)||0,it.pendiente)); setParcialQtys(p=>({...p,[it.id]:v})); }} style={{ width:70,padding:"8px 6px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-card)",color:"var(--text-primary)",fontSize:17,fontWeight:700,textAlign:"center" }} />
                            </div>
                          ))}
                        </div>
                        <div style={{ marginBottom: 16 }}>
                          <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 4, fontWeight: 600 }}>FECHA DE ESTA ENTREGA PARCIAL</label>
                          <input type="date" value={parcialDate} onChange={e=>setParcialDate(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 180 }} />
                        </div>
                        <div style={{ marginBottom: 16 }}>
                          <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 8, fontWeight: 600 }}>MÉTODO DE PAGO</label>
                          <div style={{ display: "flex", gap: 10 }}>
                            {[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt => (
                              <label key={opt.value} onClick={() => setParcialPayment(opt.value)} style={{ flex:1,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:14,fontWeight:600,background:parcialPayment===opt.value?"rgba(255,138,101,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${parcialPayment===opt.value?"#FF8A65":"var(--border)"}`,borderRadius:10,padding:"8px 4px",color:parcialPayment===opt.value?"#FF8A65":"var(--text-muted)" }}>{opt.label}</label>
                            ))}
                          </div>
                        </div>
                        {(() => {
                          const its = getItemsPendientes(entregaResult.id);
                          const subtotal = its.reduce((s,it) => s + (Math.min(Number(parcialQtys[it.id])||0,it.pendiente))*Number(it.price), 0);
                          return <>
                            <div style={{ background:"rgba(255,138,101,0.08)",border:"1px solid rgba(255,138,101,0.3)",borderRadius:8,padding:"10px 14px",marginBottom:16,display:"flex",justifyContent:"space-between" }}>
                              <span style={{ color:"var(--text-muted)",fontSize:15 }}>Subtotal a cobrar ahora</span>
                              <span style={{ fontWeight:800,color:"#FF8A65",fontSize:20 }}>${Math.round(subtotal).toLocaleString()}</span>
                            </div>
                            <div style={{ display:"flex",gap:10 }}>
                              <button onClick={() => { setShowParcialForm(false); setParcialQtys({}); }} style={{ ...btn,background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",flex:1,padding:12 }}>‹ Cancelar</button>
                              <button onClick={confirmarEntregaParcial} disabled={savingParcial||subtotal<=0||!parcialPayment} style={{ ...btn,background:"linear-gradient(135deg,#FF8A65,#E64A19)",color:"#fff",flex:2,padding:14,fontSize:16,fontWeight:800,opacity:(savingParcial||subtotal<=0||!parcialPayment)?0.5:1,cursor:(savingParcial||subtotal<=0||!parcialPayment)?"not-allowed":"pointer" }}>{savingParcial?"Guardando...":subtotal<=0?"Ingresa una cantidad primero":!parcialPayment?"Selecciona un método de pago":"📦 Confirmar Entrega Parcial"}</button>
                            </div>
                          </>;
                        })()}
                      </div>
                    )}

                    {parcialConfirmedInfo && (
                      <div>
                        <div style={{ textAlign: "center", marginBottom: 20 }}>
                          <div style={{ fontSize: 55, marginBottom: 8 }}>{parcialConfirmedInfo.fullyDelivered?"✅":"📦"}</div>
                          <div style={{ fontWeight: 800, fontSize: 23, color: "#FF8A65" }}>{parcialConfirmedInfo.fullyDelivered?"¡Última entrega registrada!":"Entrega parcial registrada"}</div>
                        </div>
                        <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"14px 16px",marginBottom:12 }}>
                          <div style={{ fontSize:13,color:"var(--text-muted)",marginBottom:4,fontWeight:600 }}>SE ENTREGÓ AHORA</div>
                          <div style={{ fontWeight:700,fontSize:16 }}>{parcialConfirmedInfo.itemsSummary}</div>
                          <div style={{ fontWeight:800,fontSize:21,color:"#66BB6A",marginTop:4 }}>${Math.round(parcialConfirmedInfo.amount).toLocaleString()}</div>
                        </div>
                        {!parcialConfirmedInfo.fullyDelivered && <div style={{ background:"rgba(255,213,79,0.08)",border:"1px solid rgba(255,213,79,0.2)",borderRadius:10,padding:"14px 16px",marginBottom:12 }}>
                          <div style={{ fontSize:13,color:"var(--text-muted)",marginBottom:4,fontWeight:600 }}>PENDIENTE POR RECOGER</div>
                          <div style={{ fontWeight:700,fontSize:16,color:"var(--warning-text)" }}>{parcialConfirmedInfo.pendientesSummary}</div>
                          <div style={{ fontSize:15,color:"var(--text-muted)",marginTop:4 }}>Saldo: <b style={{ color:"var(--warning-text)" }}>${Math.round(parcialConfirmedInfo.saldo).toLocaleString()}</b></div>
                        </div>}
                        <div style={{ display:"flex",gap:10 }}>
                          {entregaResult.phone && <button onClick={() => {
                            const msg = `Hola ${entregaResult.client_name}, resumen de tu retiro en ${negocioNombre} (Orden ${shownOrderNum(entregaResult.order_number)}):\n\nSe entregó: ${parcialConfirmedInfo.itemsSummary}\nPagado ahora: $${Math.round(parcialConfirmedInfo.amount).toLocaleString()}\n${!parcialConfirmedInfo.fullyDelivered?`\nPendiente por recoger: ${parcialConfirmedInfo.pendientesSummary}\nSaldo: $${Math.round(parcialConfirmedInfo.saldo).toLocaleString()}`:"\n¡Ya recogiste todo! Gracias por preferirnos."}`;
                            openExternal(getWhatsAppUrl(negocioPais + entregaResult.phone.replace(/[^0-9]/g,""), msg));
                          }} style={{ ...btn, background: "linear-gradient(135deg,#25D366,#128C7E)", color: "#fff", flex: 1, padding: 12 }}>📱 Enviar resumen por WhatsApp</button>}
                          <button onClick={() => { setEntregaResult(null); setEntregaResults(null); setEntregaSearch(""); setEntregaConfirmed(false); setParcialConfirmedInfo(null); setEntregaPayment(""); setEntregaSinRecibo(false); setParcialPayment(""); }} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", flex: 1, padding: 12 }}>🔍 Nueva búsqueda</button>
                        </div>
                      </div>
                    )}
                    {(entregaResult.status === "entregado" || entregaConfirmed) && !parcialConfirmedInfo && (
                      <div style={{ padding: "16px 0" }}>
                        <div style={{ textAlign: "center", marginBottom: 20 }}><div style={{ fontSize: 55, marginBottom: 8 }}>✅</div><div style={{ fontWeight: 800, fontSize: 23, color: "#66BB6A" }}>¡Entrega confirmada!</div></div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 12, marginBottom: 16 }}>
                          {[{label:"📅 FECHA DE ENTREGA",value:entregaResult.delivered_at||today,color:"#66BB6A"},{label:"💳 MÉTODO DE PAGO",value:entregaResult.payment_method==="nequi"?"📱 Nequi":entregaResult.payment_method==="daviplata"?"💜 Daviplata":"💵 Efectivo",color:"#4FC3F7"},{label:"💰 TOTAL COBRADO",value:`$${Math.round(getSaldo(entregaResult))}`,color:"#66BB6A"},{label:"📋 RECIBO",value:entregaResult.sin_recibo?"⚠️ Sin recibo":"✅ Con recibo",color:entregaResult.sin_recibo?"var(--warning-text)":"#66BB6A"},{label:"👤 ENTREGADO POR",value:entregaResult.delivered_by||"—",color:"#C792EA"}].map((item,i) => (
                            <div key={i} style={{ background: "var(--bg-app)", borderRadius: 10, padding: "14px 16px" }}>
                              <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 4, fontWeight: 600 }}>{item.label}</div>
                              <div style={{ fontWeight: 800, fontSize: 18, color: item.color }}>{item.value}</div>
                            </div>
                          ))}
                        </div>
                        <div style={{ display: "flex", gap: 10 }}>
                          <button onClick={() => printOrderQZ(entregaResult, null, 1)} title="Imprimir recibo" style={{ ...btn, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", flex: 1, padding: 12 }}>🖨️ Imprimir recibo</button>
                          {entregaResult.phone && <button onClick={() => enviarReciboWA(entregaResult)} title="Enviar recibo por WhatsApp" style={{ ...btn, background: "rgba(37,211,102,0.15)", color: "#25D366", flex: 1, padding: 12 }}>📱 Enviar recibo por WhatsApp</button>}
                          <button onClick={() => marcarSinReciboEImprimir(entregaResult)} title="Imprimir constancia sin recibo" style={{ ...btn, background: "rgba(255,213,79,0.15)", color: "var(--warning-text)", flex: 1, padding: 12 }}>📝 {entregaResult.sin_recibo ? "Reimprimir constancia" : "Marcar sin recibo e imprimir"}</button>
                          <button onClick={() => { setEntregaResult(null); setEntregaResults(null); setEntregaSearch(""); setEntregaConfirmed(false); setEntregaPayment(""); setEntregaSinRecibo(false); }} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", flex: 1, padding: 12 }}>🔍 Nueva búsqueda</button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CLIENTS */}
          {tab === "clients" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <h2 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>Clientes</h2>
                <div style={{ display: "flex", gap: 10 }}>
                  {isAdmin && <button onClick={exportClients} style={{ ...btn, background: "rgba(102,187,106,0.15)", color: "#66BB6A", padding: "8px 14px", fontSize: 14 }}>📥 Exportar Excel</button>}
                  <button onClick={() => setModal("newClient")} style={{ ...btn, background: "linear-gradient(135deg,#66BB6A,#388E3C)", color: "#fff" }}>+ Nuevo Cliente</button>
                </div>
              </div>
              <div style={{ marginBottom: 16, display: "flex", gap: 10, alignItems: "center" }}>
                <input style={{ ...inp, maxWidth: 320 }} placeholder="🔍 Buscar por nombre o teléfono..." value={clientSearch} onChange={e => setClientSearch(e.target.value)} />
                {clientSearch && <button onClick={() => setClientSearch("")} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "8px 14px", fontSize: 14 }}>✕ Limpiar</button>}
                <span style={{ fontSize: 15, color: "var(--text-muted)" }}>{filteredClients.length} cliente{filteredClients.length !== 1 ? "s" : ""}</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 16 }}>
                {filteredClients.map(c => (
                  <div key={c.id} style={{ ...card, borderTop: "3px solid #4FC3F7" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                      <div style={{ fontSize: 32 }}>👤</div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button onClick={() => setEditingClient({ ...c })} title="Editar" style={{ ...btn, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", padding: "4px 10px", fontSize: 14 }}>✏️</button>
                        <button onClick={async () => { const ok=await checkClave("eliminar"); if(!ok)return; if(window.confirm("¿Eliminar este cliente?"))deleteClient(c.id); }} title="Eliminar" style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "4px 10px", fontSize: 14 }}>🗑</button>
                      </div>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 18 }}>{c.name}</div>
                    <div style={{ color: "var(--text-muted)", fontSize: 15, marginTop: 4 }}>📞 {c.phone}</div>
                    {c.email && <div style={{ color: "var(--text-muted)", fontSize: 15 }}>✉️ {c.email}</div>}
                    <div style={{ marginTop: 12, background: "rgba(79,195,247,0.1)", borderRadius: 8, padding: "8px 12px", display: "flex", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 14, color: "var(--text-muted)" }}>Total órdenes</span>
                      <span style={{ fontWeight: 800, color: "#4FC3F7" }}>{c.total_orders||0}</span>
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                    <button onClick={() => {
                      const defaultPrice = precioByService[emptyItem.service]?.[emptyItem.garment_type] || precioDefaults[emptyItem.garment_type] || "";
                      setItems([{ ...emptyItem, price: defaultPrice }]);
                      setNewOrder({ ...emptyOrder, delivery_date: getDeliveryDefault(), phone: c.phone || "", client_name: c.name || "" }); lastAutoNotesRef.current = "";
                      setTab("orders");
                      setModal("newOrder");
                      setTimeout(()=>{firstGarmentInputRef.current?.focus();firstGarmentInputRef.current?.select();},150);
                    }} style={{ ...btn, flex: 1, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", padding: "9px 8px", fontSize: 14, fontWeight: 700 }}>➕ Crear orden</button>
                    <button onClick={() => { setTab("entregas"); setEntregaSearch(c.phone || ""); setBarcodeTrigger(t => t + 1); }} disabled={!c.phone} style={{ ...btn, flex: 1, background: "linear-gradient(135deg,#66BB6A,#388E3C)", color: "#fff", padding: "9px 8px", fontSize: 14, fontWeight: 700, opacity: c.phone ? 1 : 0.5 }}>📦 Entregas</button>
                    </div>
                  </div>
                ))}
                {filteredClients.length === 0 && <p style={{ color: "var(--text-dim)" }}>No se encontraron clientes</p>}
              </div>
            </div>
          )}

          {/* AGENCIAS */}
          {tab === "agencias" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>🏢 Agencias</h2>
                <button onClick={() => setModal("newAgency")} style={{ ...btn, background: "linear-gradient(135deg,#FF8A65,#E64A19)", color: "#fff" }}>+ Nueva Agencia</button>
              </div>
              <div style={{ marginBottom: 16, display: "flex", gap: 10, alignItems: "center" }}>
                <input style={{ ...inp, maxWidth: 320 }} placeholder="🔍 Buscar por nombre o teléfono..." value={agencySearch} onChange={e => setAgencySearch(e.target.value)} />
                {agencySearch && <button onClick={() => setAgencySearch("")} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "8px 14px", fontSize: 14 }}>✕ Limpiar</button>}
              </div>

              {(() => {
                const filteredAgencies = agencies.filter(a => a.name?.toLowerCase().includes(agencySearch.toLowerCase()) || a.phone?.includes(agencySearch));
                return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 16, marginBottom: 24 }}>
                  {filteredAgencies.map(ag => {
                    const agOrders = orders.filter(o => o.agencia_id === ag.id);
                    const totalValor = agOrders.reduce((s,o) => s+Number(o.price), 0);
                    return <div key={ag.id} style={{ ...card, borderTop: "3px solid #FF8A65" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                        <div style={{ fontSize: 32 }}>🏢</div>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button onClick={() => setEditingAgency({ ...ag })} title="Editar" style={{ ...btn, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", padding: "4px 10px", fontSize: 14 }}>✏️</button>
                          <button onClick={() => deleteAgency(ag.id)} title="Eliminar" style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "4px 10px", fontSize: 14 }}>🗑</button>
                        </div>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 18 }}>{ag.name}</div>
                      {ag.contact_name && <div style={{ color: "var(--text-muted)", fontSize: 15, marginTop: 2 }}>👤 {ag.contact_name}</div>}
                      {ag.phone && <div style={{ color: "var(--text-muted)", fontSize: 15 }}>📞 {ag.phone}</div>}
                      {ag.address && <div style={{ color: "var(--text-muted)", fontSize: 15 }}>📍 {ag.address}</div>}
                      {Number(ag.discount_percent) > 0 && <div style={{ color: "#66BB6A", fontSize: 15, fontWeight: 600, marginTop: 2 }}>🏷️ {ag.discount_percent}% de descuento</div>}
                      <div style={{ marginTop: 12, background: "rgba(255,138,101,0.1)", borderRadius: 8, padding: "8px 12px", display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                        <span style={{ fontSize: 14, color: "var(--text-muted)" }}>{agOrders.length} orden{agOrders.length!==1?"es":""}</span>
                        <span style={{ fontWeight: 800, color: "#FF8A65" }}>${Math.round(totalValor).toLocaleString()}</span>
                      </div>
                      <button onClick={() => {
                        const defaultSvc = emptyItem.service, defaultType = emptyItem.garment_type;
                        const priceByService = precioByService[defaultSvc]?.[defaultType];
                        const priceDefault = precioDefaults[defaultType];
                        const defaultPrice = priceByService || priceDefault || "";
                        setNewOrder({ ...emptyOrder, client_name: ag.name, phone: ag.phone||"", agencia_id: ag.id, delivery_date: getDeliveryDefault() });
                        setItems([{ ...emptyItem, price: defaultPrice }]);
                        setModal("newOrder");
                      }} style={{ ...btn, width: "100%", background: "linear-gradient(135deg,#FF8A65,#E64A19)", color: "#fff", padding: 10, fontSize: 15, fontWeight: 700 }}>+ Nueva Orden</button>
                    </div>;
                  })}
                  {filteredAgencies.length === 0 && <p style={{ color: "var(--text-dim)" }}>No se encontraron agencias</p>}
                </div>;
              })()}

              <div style={{ ...card }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 18, color: "var(--text-muted)" }}>Órdenes de agencias</h3>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <select value={selectedAgencyId} onChange={e => setSelectedAgencyId(e.target.value)} style={{ ...inp, width: 180, fontSize: 15 }}>
                      <option value="" style={{ background:"#1a1a2e",color:"#fff" }}>Todas las agencias</option>
                      {agencies.map(ag => <option key={ag.id} value={ag.id} style={{ background:"#1a1a2e",color:"#fff" }}>{ag.name}</option>)}
                    </select>
                    <input type="date" value={agencyOrderFilterDate} onChange={e => setAgencyOrderFilterDate(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                    {agencyOrderFilterDate && <button onClick={() => setAgencyOrderFilterDate("")} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "6px 12px", fontSize: 14 }}>Ver todas</button>}
                  </div>
                </div>
                {(() => {
                  const agencyOrders = orders.filter(o => o.agencia_id && (!selectedAgencyId || o.agencia_id === selectedAgencyId) && (!agencyOrderFilterDate || o.date === agencyOrderFilterDate));
                  return agencyOrders.length === 0
                    ? <div style={{ textAlign: "center", padding: 32, color: "var(--text-dim)" }}><div style={{ fontSize: 41, marginBottom: 8 }}>🏢</div><div>No hay órdenes de agencias con este filtro</div></div>
                    : <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 16 }}>
                          <thead><tr style={{ background: "var(--bg-surface)" }}>{["# Orden","Agencia","Prendas","Total","Fecha","Entrega","Estado",""].map((h,i) => <th key={i} style={{ padding: "10px 14px", textAlign: "left", color: "var(--text-muted)", fontWeight: 600, fontSize: 14 }}>{h}</th>)}</tr></thead>
                          <tbody>
                            {agencyOrders.map(o => (
                              <tr key={o.id} style={{ borderBottom: "1px solid var(--bg-surface)" }}>
                                <td style={{ padding: "12px 14px" }}><span style={{ background: "rgba(255,138,101,0.15)", color: "#FF8A65", fontWeight: 800, padding: "4px 10px", borderRadius: 8, fontSize: 15 }}>{shownOrderNum(o.order_number)||"—"}</span></td>
                                <td style={{ padding: "12px 14px", fontWeight: 600 }}>{o.client_name}</td>
                                <td style={{ padding: "12px 14px" }}>{o.garments} prendas</td>
                                <td style={{ padding: "12px 14px", fontWeight: 800, color: "#66BB6A" }}>${Math.round(Number(o.price)).toLocaleString()}</td>
                                <td style={{ padding: "12px 14px", color: "var(--text-muted)", fontSize: 14 }}>{o.date}</td>
                                <td style={{ padding: "12px 14px", color: "var(--text-muted)", fontSize: 14 }}>{o.delivery_date||"—"}</td>
                                <td style={{ padding: "12px 14px" }}><span style={{ background: STATUS_LABELS[o.status]?.color+"22", color: STATUS_LABELS[o.status]?.color, padding: "3px 10px", borderRadius: 20, fontSize: 14, fontWeight: 600 }}>{STATUS_LABELS[o.status]?.label}</span></td>
                                <td style={{ padding: "12px 14px" }}>
                                  <div style={{ display: "flex", gap: 6 }}>
                                    <button onClick={() => printOrderQZ(o, null, 1)} title="Imprimir" style={{ ...btn, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", padding: "5px 10px", fontSize: 14 }}>🖨️</button>{o.phone && <button onClick={() => enviarReciboWA(o)} title="Enviar recibo por WhatsApp" style={{ ...btn, background: "rgba(37,211,102,0.15)", color: "#25D366", padding: "5px 10px", fontSize: 14 }}>📱</button>}
                                    <button onClick={async () => { const ok=await checkClave("eliminar"); if(!ok)return; if(window.confirm("¿Eliminar esta orden de agencia?"))deleteOrder(o.id); }} title="Eliminar" style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "5px 10px", fontSize: 14 }}>🗑</button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>;
                })()}
              </div>
            </div>
          )}

          {/* DOMICILIARIOS */}
          {tab === "domiciliarios" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>🛵 Domiciliarios</h2>
                <button onClick={() => setModal("newDomiciliario")} style={{ ...btn, background: "linear-gradient(135deg,#66BB6A,#388E3C)", color: "#fff" }}>+ Nuevo Domiciliario</button>
              </div>
              <div style={{ marginBottom: 16, display: "flex", gap: 10, alignItems: "center" }}>
                <input style={{ ...inp, maxWidth: 320 }} placeholder="🔍 Buscar por nombre o teléfono..." value={domiciliarioSearch} onChange={e => setDomiciliarioSearch(e.target.value)} />
                {domiciliarioSearch && <button onClick={() => setDomiciliarioSearch("")} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "8px 14px", fontSize: 14 }}>✕ Limpiar</button>}
              </div>

              {(() => {
                const filteredDomiciliarios = domiciliarios.filter(d => d.name?.toLowerCase().includes(domiciliarioSearch.toLowerCase()) || d.phone?.includes(domiciliarioSearch));
                return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 16, marginBottom: 24 }}>
                  {filteredDomiciliarios.map(dm => {
                    const dmOrders = orders.filter(o => o.domiciliario_id === dm.id);
                    const totalValor = dmOrders.reduce((s,o) => s+Number(o.price), 0);
                    return <div key={dm.id} style={{ ...card, borderTop: "3px solid #66BB6A" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                        <div style={{ fontSize: 32 }}>🛵</div>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button onClick={() => setEditingDomiciliario({ ...dm })} title="Editar" style={{ ...btn, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", padding: "4px 10px", fontSize: 14 }}>✏️</button>
                          <button onClick={() => deleteDomiciliario(dm.id)} title="Eliminar" style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "4px 10px", fontSize: 14 }}>🗑</button>
                        </div>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 18 }}>{dm.name}</div>
                      {dm.contact_name && <div style={{ color: "var(--text-muted)", fontSize: 15, marginTop: 2 }}>👤 {dm.contact_name}</div>}
                      {dm.phone && <div style={{ color: "var(--text-muted)", fontSize: 15 }}>📞 {dm.phone}</div>}
                      {dm.address && <div style={{ color: "var(--text-muted)", fontSize: 15 }}>📍 {dm.address}</div>}
                      <div style={{ marginTop: 12, background: "rgba(102,187,106,0.1)", borderRadius: 8, padding: "8px 12px", display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                        <span style={{ fontSize: 14, color: "var(--text-muted)" }}>{dmOrders.length} orden{dmOrders.length!==1?"es":""}</span>
                        <span style={{ fontWeight: 800, color: "#66BB6A" }}>${Math.round(totalValor).toLocaleString()}</span>
                      </div>
                      <button onClick={() => {
                        const defaultSvc = emptyItem.service, defaultType = emptyItem.garment_type;
                        const priceByService = precioByService[defaultSvc]?.[defaultType];
                        const priceDefault = precioDefaults[defaultType];
                        const defaultPrice = priceByService || priceDefault || "";
                        setNewOrder({ ...emptyOrder, client_name: dm.name, phone: dm.phone||"", domiciliario_id: dm.id, delivery_date: getDeliveryDefault() });
                        setItems([{ ...emptyItem, price: defaultPrice }]);
                        setModal("newOrder");
                      }} style={{ ...btn, width: "100%", background: "linear-gradient(135deg,#66BB6A,#388E3C)", color: "#fff", padding: 10, fontSize: 15, fontWeight: 700 }}>+ Nueva Orden</button>
                    </div>;
                  })}
                  {filteredDomiciliarios.length === 0 && <p style={{ color: "var(--text-dim)" }}>No se encontraron domiciliarios</p>}
                </div>;
              })()}

              <div style={{ ...card }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 18, color: "var(--text-muted)" }}>Órdenes de domiciliarios</h3>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <select value={selectedDomiciliarioId} onChange={e => setSelectedDomiciliarioId(e.target.value)} style={{ ...inp, width: 180, fontSize: 15 }}>
                      <option value="" style={{ background:"#1a1a2e",color:"#fff" }}>Todos los domiciliarios</option>
                      {domiciliarios.map(dm => <option key={dm.id} value={dm.id} style={{ background:"#1a1a2e",color:"#fff" }}>{dm.name}</option>)}
                    </select>
                    <input type="date" value={domiciliarioOrderFilterDate} onChange={e => setDomiciliarioOrderFilterDate(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                    {domiciliarioOrderFilterDate && <button onClick={() => setDomiciliarioOrderFilterDate("")} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "6px 12px", fontSize: 14 }}>Ver todas</button>}
                  </div>
                </div>
                {(() => {
                  const domiciliarioOrders = orders.filter(o => o.domiciliario_id && (!selectedDomiciliarioId || o.domiciliario_id === selectedDomiciliarioId) && (!domiciliarioOrderFilterDate || o.date === domiciliarioOrderFilterDate));
                  return domiciliarioOrders.length === 0
                    ? <div style={{ textAlign: "center", padding: 32, color: "var(--text-dim)" }}><div style={{ fontSize: 41, marginBottom: 8 }}>🛵</div><div>No hay órdenes de domiciliarios con este filtro</div></div>
                    : <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 16 }}>
                          <thead><tr style={{ background: "var(--bg-surface)" }}>{["# Orden","Domiciliario","Prendas","Total","Fecha","Entrega","Estado",""].map((h,i) => <th key={i} style={{ padding: "10px 14px", textAlign: "left", color: "var(--text-muted)", fontWeight: 600, fontSize: 14 }}>{h}</th>)}</tr></thead>
                          <tbody>
                            {domiciliarioOrders.map(o => (
                              <tr key={o.id} style={{ borderBottom: "1px solid var(--bg-surface)" }}>
                                <td style={{ padding: "12px 14px" }}><span style={{ background: "rgba(102,187,106,0.15)", color: "#66BB6A", fontWeight: 800, padding: "4px 10px", borderRadius: 8, fontSize: 15 }}>{shownOrderNum(o.order_number)||"—"}</span></td>
                                <td style={{ padding: "12px 14px", fontWeight: 600 }}>{o.client_name}</td>
                                <td style={{ padding: "12px 14px" }}>{o.garments} prendas</td>
                                <td style={{ padding: "12px 14px", fontWeight: 800, color: "#66BB6A" }}>${Math.round(Number(o.price)).toLocaleString()}</td>
                                <td style={{ padding: "12px 14px", color: "var(--text-muted)", fontSize: 14 }}>{o.date}</td>
                                <td style={{ padding: "12px 14px", color: "var(--text-muted)", fontSize: 14 }}>{o.delivery_date||"—"}</td>
                                <td style={{ padding: "12px 14px" }}><span style={{ background: STATUS_LABELS[o.status]?.color+"22", color: STATUS_LABELS[o.status]?.color, padding: "3px 10px", borderRadius: 20, fontSize: 14, fontWeight: 600 }}>{STATUS_LABELS[o.status]?.label}</span></td>
                                <td style={{ padding: "12px 14px" }}>
                                  <div style={{ display: "flex", gap: 6 }}>
                                    <button onClick={() => printOrderQZ(o, null, 1)} title="Imprimir" style={{ ...btn, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", padding: "5px 10px", fontSize: 14 }}>🖨️</button>{o.phone && <button onClick={() => enviarReciboWA(o)} title="Enviar recibo por WhatsApp" style={{ ...btn, background: "rgba(37,211,102,0.15)", color: "#25D366", padding: "5px 10px", fontSize: 14 }}>📱</button>}
                                    <button onClick={async () => { const ok=await checkClave("eliminar"); if(!ok)return; if(window.confirm("¿Eliminar esta orden de domiciliario?"))deleteOrder(o.id); }} title="Eliminar" style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "5px 10px", fontSize: 14 }}>🗑</button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>;
                })()}
              </div>
            </div>
          )}

          {/* EXPENSES */}
          {tab === "expenses" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>Gastos</h2>
                  {!showEliminados && <>
                    <input type="date" value={expenseFilterDate} onChange={e => setExpenseFilterDate(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 160, fontSize: 15 }} />
                    {expenseFilterDate && <button onClick={() => setExpenseFilterDate("")} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "6px 12px", fontSize: 14 }}>Ver todos</button>}
                  </>}
                </div>
                <div style={{ display: "flex", gap: 10 }}>
                  <button onClick={() => setShowEliminados(!showEliminados)} style={{ ...btn, background: showEliminados?"rgba(239,83,80,0.2)":"rgba(255,255,255,0.05)", color: showEliminados?"#EF5350":"var(--text-muted)", padding: "8px 14px", fontSize: 14 }}>
                    {showEliminados ? "← Volver" : "🗑 Ver eliminados"}
                  </button>
                  {!showEliminados && <button onClick={() => setModal("newExpense")} style={{ ...btn, background: "linear-gradient(135deg,#EF5350,#B71C1C)", color: "#fff" }}>+ Nuevo Gasto</button>}
                </div>
              </div>

              {showEliminados && (
                <div>
                  <div style={{ ...card, marginBottom: 16, border: "1px solid rgba(239,83,80,0.4)" }}>
                    <div style={{ display: "flex", gap: 40 }}>
                      <div><div style={{ fontSize: 25, fontWeight: 800, color: "#EF5350" }}>${Math.round(expenses.filter(e=>e.eliminado).reduce((s,e)=>s+Number(e.amount),0))}</div><div style={{ fontSize: 14, color: "var(--text-muted)" }}>Total eliminado</div></div>
                      <div><div style={{ fontSize: 25, fontWeight: 800, color: "var(--warning-text)" }}>{expenses.filter(e=>e.eliminado).length}</div><div style={{ fontSize: 14, color: "var(--text-muted)" }}>Registros</div></div>
                    </div>
                  </div>
                  {expenses.filter(e=>e.eliminado).length === 0
                    ? <div style={{ ...card, textAlign: "center", padding: 40, color: "var(--text-dim)" }}><div style={{ fontSize: 46, marginBottom: 8 }}>🗑</div><div>No hay gastos eliminados</div></div>
                    : <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 16 }}>
                        <thead><tr style={{ background: "var(--bg-surface)" }}>{["Concepto","Categoría","Pago","Monto","Fecha",""].map(h=><th key={h} style={{ padding:"10px 14px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:14 }}>{h}</th>)}</tr></thead>
                        <tbody>{expenses.filter(e=>e.eliminado).map(e=>(
                          <tr key={e.id} style={{ borderBottom:"1px solid var(--bg-surface)",opacity:0.7 }}>
                            <td style={{ padding:"12px 14px",fontWeight:600 }}>{e.concept}</td>
                            <td style={{ padding:"12px 14px" }}><span style={{ background:"rgba(255,213,79,0.1)",color:"var(--warning-text)",padding:"3px 10px",borderRadius:20,fontSize:14 }}>{e.category}</span></td>
                            <td style={{ padding:"12px 14px" }}><PayMethod m={e.payment_method} /></td>
                            <td style={{ padding:"12px 14px",fontWeight:700,color:"#EF5350" }}>${e.amount}</td>
                            <td style={{ padding:"12px 14px",color:"var(--text-muted)",fontSize:14 }}>{e.date}</td>
                            <td style={{ padding:"12px 14px" }}><button onClick={async()=>{ await db.patch("expenses",e.id,{eliminado:false}); setExpenses(prev=>prev.map(ex=>ex.id===e.id?{...ex,eliminado:false}:ex)); }} title="Restaurar" style={{ ...btn,background:"rgba(102,187,106,0.15)",color:"#66BB6A",padding:"5px 10px",fontSize:14 }}>↩️ Restaurar</button></td>
                          </tr>
                        ))}</tbody>
                      </table>
                  }
                </div>
              )}

              {!showEliminados && <>
                <div style={{ ...card, marginBottom: 20 }}>
                  <div style={{ display: "flex", gap: 40 }}>
                    <div><div style={{ fontSize: 25, fontWeight: 800, color: "#EF5350" }}>${Math.round(filteredExpenses.reduce((s,e)=>s+Number(e.amount),0))}</div><div style={{ fontSize: 14, color: "var(--text-muted)" }}>{expenseFilterDate?"Gastos del día":"Total gastos"}</div></div>
                    <div><div style={{ fontSize: 25, fontWeight: 800, color: "var(--warning-text)" }}>{filteredExpenses.length}</div><div style={{ fontSize: 14, color: "var(--text-muted)" }}>Registros</div></div>
                  </div>
                </div>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 16 }}>
                  <thead><tr style={{ background: "var(--bg-surface)" }}>{["Concepto","Categoría","Pago","Monto","Fecha",""].map(h=><th key={h} style={{ padding:"10px 14px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:14 }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {filteredExpenses.map(e => (
                      <tr key={e.id} style={{ borderBottom: "1px solid var(--bg-surface)" }}>
                        <td style={{ padding:"12px 14px",fontWeight:600 }}>{e.concept}</td>
                        <td style={{ padding:"12px 14px" }}><span style={{ background:"rgba(255,213,79,0.1)",color:"var(--warning-text)",padding:"3px 10px",borderRadius:20,fontSize:14 }}>{e.category}</span></td>
                        <td style={{ padding:"12px 14px" }}><PayMethod m={e.payment_method} /></td>
                        <td style={{ padding:"12px 14px",fontWeight:700,color:"#EF5350" }}>${e.amount}</td>
                        <td style={{ padding:"12px 14px",color:"var(--text-muted)",fontSize:14 }}>{e.date}</td>
                        <td style={{ padding:"12px 14px" }}><button onClick={async()=>{ const ok=await checkClave("eliminar"); if(!ok)return; if(window.confirm("¿Eliminar este gasto?"))deleteExpense(e.id); }} title="Eliminar" title="Eliminar" style={{ ...btn,background:"rgba(239,83,80,0.15)",color:"#EF5350",padding:"5px 10px",fontSize:14 }}>🗑</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>}
            </div>
          )}

          {/* NOMINA */}
          {tab === "nomina" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>💸 Nómina — Adelantos de Empleados</h2>
                <button onClick={() => setModal("newAdvance")} style={{ ...btn, background: "linear-gradient(135deg,#FFD54F,#F57F17)", color: "#000" }}>+ Registrar Adelanto</button>
              </div>

              <div style={{ ...card, marginBottom: 20 }}>
                <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={advanceFrom} onChange={e => setAdvanceFrom(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={advanceTo} onChange={e => setAdvanceTo(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div style={{ display: "flex", gap: 8, alignSelf: "flex-end" }}>
                    <button onClick={() => { const d=new Date(); const ym=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`; setAdvanceFrom(`${ym}-01`); setAdvanceTo(`${ym}-15`); }} style={{ ...btn, background: "rgba(255,213,79,0.15)", color: "var(--warning-text)", padding: "8px 14px", fontSize: 14 }}>Quincena 1 (1-15)</button>
                    <button onClick={() => { const d=new Date(); const ym=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`; const lastDay=new Date(d.getFullYear(), d.getMonth()+1, 0).getDate(); setAdvanceFrom(`${ym}-16`); setAdvanceTo(`${ym}-${String(lastDay).padStart(2,"0")}`); }} style={{ ...btn, background: "rgba(255,213,79,0.15)", color: "var(--warning-text)", padding: "8px 14px", fontSize: 14 }}>Quincena 2 (16-fin)</button>
                  </div>
                </div>
              </div>

              {(() => {
                const filteredAdvances = advances.filter(a => a.date >= advanceFrom && a.date <= advanceTo);
                const totalPeriodo = filteredAdvances.reduce((s,a) => s + Number(a.amount), 0);
                const porEmpleado = {};
                filteredAdvances.forEach(a => {
                  const key = a.employee_id || a.employee_name || "—";
                  if (!porEmpleado[key]) porEmpleado[key] = { name: a.employee_name || "—", total: 0, count: 0 };
                  porEmpleado[key].total += Number(a.amount);
                  porEmpleado[key].count += 1;
                });
                const empleadosList = Object.values(porEmpleado).sort((a,b) => b.total - a.total);

                const exportNomina = () => {
                  const csv = [
                    ["Empleado","Fecha","Monto","Método","Nota","Registrado por"],
                    ...filteredAdvances.map(a => [a.employee_name||"", a.date, Math.round(Number(a.amount)), a.payment_method||"efectivo", a.note||"", a.created_by||""]),
                    ["","","TOTAL", Math.round(totalPeriodo), "", "", ""]
                  ].map(r => r.join(",")).join("\n");
                  const blob = new Blob(["\uFEFF"+csv], { type: "text/csv;charset=utf-8;" });
                  const url = URL.createObjectURL(blob); const a = document.createElement("a");
                  a.href = url; a.download = `adelantos_${advanceFrom}_${advanceTo}.csv`; a.click(); URL.revokeObjectURL(url);
                };

                return <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 16, marginBottom: 20 }}>
                    <div style={{ ...card, borderLeft: "4px solid #FFD54F" }}>
                      <div style={{ fontSize: 28, marginBottom: 6 }}>💸</div>
                      <div style={{ fontSize: 25, fontWeight: 800, color: "var(--warning-text)" }}>${Math.round(totalPeriodo).toLocaleString()}</div>
                      <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 2 }}>Total adelantado en el período</div>
                    </div>
                    <div style={{ ...card, borderLeft: "4px solid #4FC3F7" }}>
                      <div style={{ fontSize: 28, marginBottom: 6 }}>👥</div>
                      <div style={{ fontSize: 25, fontWeight: 800, color: "#4FC3F7" }}>{empleadosList.length}</div>
                      <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 2 }}>Empleados con adelantos</div>
                    </div>
                    <div style={{ ...card, borderLeft: "4px solid #66BB6A" }}>
                      <div style={{ fontSize: 28, marginBottom: 6 }}>📋</div>
                      <div style={{ fontSize: 25, fontWeight: 800, color: "#66BB6A" }}>{filteredAdvances.length}</div>
                      <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 2 }}>Registros</div>
                    </div>
                  </div>

                  {empleadosList.length > 0 && (
                    <div style={{ ...card, marginBottom: 20 }}>
                      <h3 style={{ margin: "0 0 14px", fontSize: 17, color: "var(--text-muted)" }}>Total a descontar por empleado</h3>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 12 }}>
                        {empleadosList.map((emp,i) => (
                          <div key={i} style={{ background: "var(--bg-app)", borderRadius: 10, padding: "12px 16px", borderLeft: "3px solid #FFD54F" }}>
                            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>{emp.name}</div>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                              <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{emp.count} adelanto{emp.count!==1?"s":""}</span>
                              <span style={{ fontWeight: 800, fontSize: 20, color: "var(--warning-text)" }}>${Math.round(emp.total).toLocaleString()}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {isAdmin && filteredAdvances.length > 0 && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}>
                    <button onClick={exportNomina} style={{ ...btn,background:"rgba(102,187,106,0.15)",color:"#66BB6A",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button>
                  </div>}

                  {filteredAdvances.length === 0
                    ? <div style={{ ...card, textAlign: "center", padding: 40, color: "var(--text-dim)" }}><div style={{ fontSize: 46, marginBottom: 8 }}>💸</div><div>No hay adelantos registrados en este período</div></div>
                    : <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 16 }}>
                          <thead><tr style={{ background: "var(--bg-surface)" }}>{["Empleado","Fecha","Monto","Método","Nota","Registrado por",""].map(h=><th key={h} style={{ padding:"10px 14px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:14 }}>{h}</th>)}</tr></thead>
                          <tbody>
                            {filteredAdvances.map(a => (
                              <tr key={a.id} style={{ borderBottom: "1px solid var(--bg-surface)" }}>
                                <td style={{ padding:"12px 14px",fontWeight:600 }}>{a.employee_name}</td>
                                <td style={{ padding:"12px 14px",color:"var(--text-muted)",fontSize:14 }}>{a.date}</td>
                                <td style={{ padding:"12px 14px",fontWeight:700,color:"var(--warning-text)" }}>${Math.round(Number(a.amount)).toLocaleString()}</td>
                                <td style={{ padding:"12px 14px" }}><PayMethod m={a.payment_method||"efectivo"} /></td>
                                <td style={{ padding:"12px 14px",color:"var(--text-muted)",fontSize:15 }}>{a.note||"—"}</td>
                                <td style={{ padding:"12px 14px",color:"var(--text-muted)",fontSize:14 }}>{a.created_by||"—"}</td>
                                <td style={{ padding:"12px 14px" }}><button onClick={()=>deleteAdvance(a.id)} title="Eliminar" style={{ ...btn,background:"rgba(239,83,80,0.15)",color:"#EF5350",padding:"5px 10px",fontSize:14 }}>🗑</button></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                  }
                </>;
              })()}
            </div>
          )}

          {/* REPORT */}
          {tab === "report" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
                <h2 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>Informe del Día</h2>
                <input type="date" value={filterDate} onChange={e => setFilterDate(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 160 }} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 16, marginBottom: 20 }}>
                <div style={{ ...card, borderColor: "#66BB6A" }}>
                  <h3 style={{ margin: "0 0 16px", color: "#66BB6A" }}>💵 Resumen Financiero</h3>
                  {[["Ingresos totales",`$${Math.round(todayRevenue)}`,"#66BB6A"],["Gastos totales",`$${Math.round(todayExp)}`,"#EF5350"],["Utilidad neta",`$${Math.round(todayRevenue-todayExp)}`,"#4FC3F7"]].map(([l,v,c]) => (
                    <div key={l} style={{ display:"flex",justifyContent:"space-between",padding:"10px 0",borderBottom:"1px solid var(--bg-surface)" }}><span style={{ color:"var(--text-muted)" }}>{l}</span><span style={{ fontWeight:800,color:c,fontSize:18 }}>{v}</span></div>
                  ))}
                </div>
                <div style={card}>
                  <h3 style={{ margin: "0 0 16px", color: "#4FC3F7" }}>👕 Resumen de Prendas</h3>
                  {[["Total prendas",todayGarments],["Total órdenes",todayOrders.length],["Ticket promedio",todayOrders.length?`$${Math.round(todayRevenue/todayOrders.length)}`:"$0"]].map(([l,v]) => (
                    <div key={l} style={{ display:"flex",justifyContent:"space-between",padding:"10px 0",borderBottom:"1px solid var(--bg-surface)" }}><span style={{ color:"var(--text-muted)" }}>{l}</span><span style={{ fontWeight:800,fontSize:18 }}>{v}</span></div>
                  ))}
                </div>
              </div>
              <div style={card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
                  <h3 style={{ margin: 0, color: "var(--text-muted)" }}>📊 Desglose por Servicio</h3>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input type="date" value={desgloseServDesde} onChange={e => setDesgloseServDesde(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 140, fontSize: 14, padding: "6px 10px" }} />
                    <span style={{ color: "var(--text-dim)", fontSize: 14 }}>a</span>
                    <input type="date" value={desgloseServHasta} onChange={e => setDesgloseServHasta(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 140, fontSize: 14, padding: "6px 10px" }} />
                    <button onClick={() => { setDesgloseServDesde(today); setDesgloseServHasta(today); }} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "6px 12px", fontSize: 14 }}>Hoy</button>
                  </div>
                </div>
                {(() => {
                  const ordenesRango = orders.filter(o => o.date >= desgloseServDesde && o.date <= desgloseServHasta);
                  return services.map(sv => {
                    const ords = ordenesRango.filter(o=>(o.service||"").split(",").map(s=>s.trim()).includes(sv.id));
                    const expandido = desgloseServExpandido === sv.id;
                    return <div key={sv.id}>
                      <div onClick={() => setDesgloseServExpandido(expandido ? null : sv.id)} style={{ display:"flex",alignItems:"center",gap:16,padding:"12px 0",borderBottom: expandido ? "none" : "1px solid var(--bg-surface)",cursor:"pointer" }}>
                        <div style={{ fontSize:28 }}>{sv.icon}</div>
                        <div style={{ flex:1 }}><div style={{ fontWeight:600 }}>{sv.label}</div><div style={{ fontSize:14,color:"var(--text-muted)" }}>{ords.length} órdenes · {ords.reduce((s,o)=>s+Number(o.garments),0)} prendas</div></div>
                        <div style={{ fontWeight:800,color:sv.color,fontSize:18 }}>${Math.round(ords.reduce((s,o)=>s+Number(o.price),0))}</div>
                        <div style={{ color:"var(--text-dim)",fontSize:14 }}>{expandido?"▲":"▼"}</div>
                      </div>
                      {expandido && (
                        <div style={{ padding:"4px 0 14px",borderBottom:"1px solid var(--bg-surface)" }}>
                          {ords.length === 0 ? (
                            <p style={{ color:"var(--text-dim)",fontSize:15,padding:"8px 0 0" }}>No hay órdenes de este servicio en el rango seleccionado.</p>
                          ) : (
                            <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                              <thead>
                                <tr style={{ borderBottom:"1px solid var(--border)",color:"var(--text-muted)",textAlign:"left" }}>
                                  <th style={{ padding:"6px 10px" }}>Orden</th>
                                  <th style={{ padding:"6px 10px" }}>Cliente</th>
                                  <th style={{ padding:"6px 10px",textAlign:"right" }}>Prendas</th>
                                  <th style={{ padding:"6px 10px",textAlign:"right" }}>Total</th>
                                  <th style={{ padding:"6px 10px" }}>Fecha</th>
                                  <th style={{ padding:"6px 10px" }}>Estado</th>
                                </tr>
                              </thead>
                              <tbody>
                                {ords.map(o => (
                                  <tr key={o.id} style={{ borderBottom:"1px solid var(--bg-surface)" }}>
                                    <td style={{ padding:"6px 10px",fontWeight:700,color:sv.color }}>{shownOrderNum(o.order_number)}</td>
                                    <td style={{ padding:"6px 10px" }}>{o.client_name}</td>
                                    <td style={{ padding:"6px 10px",textAlign:"right" }}>{o.garments}</td>
                                    <td style={{ padding:"6px 10px",textAlign:"right",fontWeight:700 }}>${Math.round(Number(o.price)).toLocaleString()}</td>
                                    <td style={{ padding:"6px 10px",color:"var(--text-muted)" }}>{o.date}</td>
                                    <td style={{ padding:"6px 10px",color:"var(--text-muted)" }}>{STATUS_LABELS[o.status]?.label || o.status}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      )}
                    </div>;
                  });
                })()}
              </div>
              <div style={{ ...card, marginTop: 16 }}>
                <h3 style={{ margin: "0 0 16px", color: "var(--text-muted)" }}>📋 Estado de órdenes</h3>
                <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                  {Object.entries(STATUS_LABELS).map(([k,v]) => {
                    const cnt=todayOrders.filter(o=>o.status===k).length;
                    return <div key={k} style={{ background:v.color+"15",border:`1px solid ${v.color}40`,borderRadius:10,padding:"12px 20px",textAlign:"center",minWidth:100 }}>
                      <div style={{ fontWeight:800,fontSize:28,color:v.color }}>{cnt}</div>
                      <div style={{ fontSize:14,color:"var(--text-muted)",marginTop:2 }}>{v.label}</div>
                    </div>;
                  })}
                </div>
              </div>

              {/* INFORME POR RANGO */}
              <div style={{ ...card, marginTop: 20, marginBottom: 16 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 18, color: "#4FC3F7" }}>📊 Informe por Rango de Fechas</h3>
                <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16, flexWrap: "wrap" }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={reportFrom} onChange={e => setReportFrom(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={reportTo} onChange={e => setReportTo(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div style={{ display: "flex", gap: 8, alignSelf: "flex-end" }}>
                    <button onClick={() => setReportView("dia")} style={{ ...btn, background: reportView==="dia"?"linear-gradient(135deg,#4FC3F7,#0288D1)":"rgba(255,255,255,0.05)", color: reportView==="dia"?"#fff":"var(--text-muted)", padding: "8px 16px", fontSize: 14 }}>Por Día</button>
                    <button onClick={() => setReportView("mes")} style={{ ...btn, background: reportView==="mes"?"linear-gradient(135deg,#4FC3F7,#0288D1)":"rgba(255,255,255,0.05)", color: reportView==="mes"?"#fff":"var(--text-muted)", padding: "8px 16px", fontSize: 14 }}>Por Mes</button>
                  </div>
                </div>
                {(() => {
                  const inRange = orders.filter(o => o.date >= reportFrom && o.date <= reportTo);
                  const deliveredInRange = orders.filter(o => o.delivered_at >= reportFrom && o.delivered_at <= reportTo && o.status === "entregado");
                  if (reportView === "dia") {
                    const days = {};
                    inRange.forEach(o => { if (!days[o.date]) days[o.date] = { ingresos:0,ordenes:0,prendas:0 }; days[o.date].ingresos+=Number(o.price); days[o.date].ordenes+=1; days[o.date].prendas+=Number(o.garments); });
                    deliveredInRange.forEach(o => { const d=o.delivered_at; if (!days[d]) days[d]={ingresos:0,ordenes:0,prendas:0}; if(!days[d].entregas)days[d].entregas=0; if(!days[d].valorEntregado)days[d].valorEntregado=0; days[d].entregas+=1; days[d].valorEntregado+=Number(o.price); });
                    const sortedDays = Object.keys(days).sort();
                    const totalIng=sortedDays.reduce((s,d)=>s+(days[d].ingresos||0),0), totalEnt=sortedDays.reduce((s,d)=>s+(days[d].valorEntregado||0),0), totalOrd=sortedDays.reduce((s,d)=>s+(days[d].ordenes||0),0), totalPrend=sortedDays.reduce((s,d)=>s+(days[d].prendas||0),0);
                    const exportDia = () => {
                      const csv=[["Fecha","Ordenes Ingresadas","Prendas","Valor Ingresado","Entregas","Valor Entregado"],...sortedDays.map(d=>[d,days[d].ordenes||0,days[d].prendas||0,Math.round(days[d].ingresos||0),days[d].entregas||0,Math.round(days[d].valorEntregado||0)]),["TOTAL",totalOrd,totalPrend,Math.round(totalIng),sortedDays.reduce((s,d)=>s+(days[d].entregas||0),0),Math.round(totalEnt)]].map(r=>r.join(",")).join("\n");
                      const blob=new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8;"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`informe_diario_${reportFrom}_${reportTo}.csv`; a.click(); URL.revokeObjectURL(url);
                    };
                    return sortedDays.length===0 ? <p style={{ color:"var(--text-dim)",textAlign:"center",padding:32 }}>No hay datos en este rango de fechas</p> : (
                      <>
                        <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:12,marginBottom:16 }}>
                          {[{label:"Total Ingresado",value:`$${Math.round(totalIng).toLocaleString()}`,color:"#66BB6A"},{label:"Total Entregado",value:`$${Math.round(totalEnt).toLocaleString()}`,color:"#4FC3F7"},{label:"Órdenes",value:totalOrd,color:"var(--warning-text)"},{label:"Prendas",value:totalPrend,color:"#FF8A65"}].map((k,i)=>(
                            <div key={i} style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:`3px solid ${k.color}` }}><div style={{ fontWeight:800,fontSize:21,color:k.color }}>{k.value}</div><div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>{k.label}</div></div>
                          ))}
                        </div>
                        {isAdmin && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}><button onClick={exportDia} style={{ ...btn,background:"rgba(102,187,106,0.15)",color:"#66BB6A",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button></div>}
                        <div style={{ overflowX:"auto" }}>
                          <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                            <thead><tr style={{ background:"var(--bg-surface)" }}>{["Fecha","Órdenes","Prendas","Valor Ingresado","Entregas","Valor Entregado"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13 }}>{h}</th>)}</tr></thead>
                            <tbody>
                              {sortedDays.map(d=>(<tr key={d} style={{ borderBottom:"1px solid var(--bg-surface)" }}><td style={{ padding:"10px 12px",fontWeight:600 }}>{d}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{days[d].ordenes||0}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{days[d].prendas||0}</td><td style={{ padding:"10px 12px",fontWeight:700,color:"#66BB6A" }}>${Math.round(days[d].ingresos||0).toLocaleString()}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{days[d].entregas||0}</td><td style={{ padding:"10px 12px",fontWeight:700,color:"#4FC3F7" }}>${Math.round(days[d].valorEntregado||0).toLocaleString()}</td></tr>))}
                              <tr style={{ background:"var(--bg-surface)",fontWeight:800 }}><td style={{ padding:"10px 12px",color:"var(--warning-text)" }}>TOTAL</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{totalOrd}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{totalPrend}</td><td style={{ padding:"10px 12px",color:"#66BB6A" }}>${Math.round(totalIng).toLocaleString()}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{sortedDays.reduce((s,d)=>s+(days[d].entregas||0),0)}</td><td style={{ padding:"10px 12px",color:"#4FC3F7" }}>${Math.round(totalEnt).toLocaleString()}</td></tr>
                            </tbody>
                          </table>
                        </div>
                      </>
                    );
                  }
                  const months={};
                  inRange.forEach(o=>{ const m=o.date?.substring(0,7); if(!m)return; if(!months[m])months[m]={ingresos:0,ordenes:0,prendas:0,entregas:0,valorEntregado:0}; months[m].ingresos+=Number(o.price); months[m].ordenes+=1; months[m].prendas+=Number(o.garments); });
                  deliveredInRange.forEach(o=>{ const m=o.delivered_at?.substring(0,7); if(!m)return; if(!months[m])months[m]={ingresos:0,ordenes:0,prendas:0,entregas:0,valorEntregado:0}; months[m].entregas+=1; months[m].valorEntregado+=Number(o.price); });
                  const monthNames={"01":"Enero","02":"Febrero","03":"Marzo","04":"Abril","05":"Mayo","06":"Junio","07":"Julio","08":"Agosto","09":"Septiembre","10":"Octubre","11":"Noviembre","12":"Diciembre"};
                  const sortedMonths=Object.keys(months).sort();
                  const mTotalIng=sortedMonths.reduce((s,m)=>s+(months[m].ingresos||0),0), mTotalEnt=sortedMonths.reduce((s,m)=>s+(months[m].valorEntregado||0),0), mTotalOrd=sortedMonths.reduce((s,m)=>s+(months[m].ordenes||0),0), mTotalPrend=sortedMonths.reduce((s,m)=>s+(months[m].prendas||0),0);
                  const exportMes = () => {
                    const csv=[["Mes","Ordenes Ingresadas","Prendas","Valor Ingresado","Entregas","Valor Entregado"],...sortedMonths.map(m=>{const[y,mo]=m.split("-");return[`${monthNames[mo]} ${y}`,months[m].ordenes||0,months[m].prendas||0,Math.round(months[m].ingresos||0),months[m].entregas||0,Math.round(months[m].valorEntregado||0)];}),["TOTAL",mTotalOrd,mTotalPrend,Math.round(mTotalIng),sortedMonths.reduce((s,m)=>s+(months[m].entregas||0),0),Math.round(mTotalEnt)]].map(r=>r.join(",")).join("\n");
                    const blob=new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8;"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`informe_mensual_${reportFrom}_${reportTo}.csv`; a.click(); URL.revokeObjectURL(url);
                  };
                  return sortedMonths.length===0 ? <p style={{ color:"var(--text-dim)",textAlign:"center",padding:32 }}>No hay datos en este rango de fechas</p> : (
                    <>
                      <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:12,marginBottom:16 }}>
                        {[{label:"Total Ingresado",value:`$${Math.round(mTotalIng).toLocaleString()}`,color:"#66BB6A"},{label:"Total Entregado",value:`$${Math.round(mTotalEnt).toLocaleString()}`,color:"#4FC3F7"},{label:"Órdenes",value:mTotalOrd,color:"var(--warning-text)"},{label:"Prendas",value:mTotalPrend,color:"#FF8A65"}].map((k,i)=>(
                          <div key={i} style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:`3px solid ${k.color}` }}><div style={{ fontWeight:800,fontSize:21,color:k.color }}>{k.value}</div><div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>{k.label}</div></div>
                        ))}
                      </div>
                      {isAdmin && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}><button onClick={exportMes} style={{ ...btn,background:"rgba(102,187,106,0.15)",color:"#66BB6A",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button></div>}
                      <div style={{ overflowX:"auto" }}>
                        <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                          <thead><tr style={{ background:"var(--bg-surface)" }}>{["Mes","Órdenes","Prendas","Valor Ingresado","Entregas","Valor Entregado"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13 }}>{h}</th>)}</tr></thead>
                          <tbody>
                            {sortedMonths.map(m=>{const[y,mo]=m.split("-");return<tr key={m} style={{ borderBottom:"1px solid var(--bg-surface)" }}><td style={{ padding:"10px 12px",fontWeight:600 }}>{monthNames[mo]} {y}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{months[m].ordenes||0}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{months[m].prendas||0}</td><td style={{ padding:"10px 12px",fontWeight:700,color:"#66BB6A" }}>${Math.round(months[m].ingresos||0).toLocaleString()}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{months[m].entregas||0}</td><td style={{ padding:"10px 12px",fontWeight:700,color:"#4FC3F7" }}>${Math.round(months[m].valorEntregado||0).toLocaleString()}</td></tr>;})}
                            <tr style={{ background:"var(--bg-surface)",fontWeight:800 }}><td style={{ padding:"10px 12px",color:"var(--warning-text)" }}>TOTAL</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{mTotalOrd}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{mTotalPrend}</td><td style={{ padding:"10px 12px",color:"#66BB6A" }}>${Math.round(mTotalIng).toLocaleString()}</td><td style={{ padding:"10px 12px",textAlign:"center" }}>{sortedMonths.reduce((s,m)=>s+(months[m].entregas||0),0)}</td><td style={{ padding:"10px 12px",color:"#4FC3F7" }}>${Math.round(mTotalEnt).toLocaleString()}</td></tr>
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* GASTOS POR RANGO */}
              <div style={{ ...card, marginTop: 20, marginBottom: 16 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 18, color: "#EF5350" }}>💰 Gastos por Rango de Fechas</h3>
                <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16, flexWrap: "wrap" }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={reportFrom} onChange={e => setReportFrom(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={reportTo} onChange={e => setReportTo(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                </div>
                {(() => {
                  const gastosRango = expenses.filter(e => !e.eliminado && e.date >= reportFrom && e.date <= reportTo);
                  const totalGastosRango = gastosRango.reduce((s,e) => s + Number(e.amount), 0);

                  // Group by day
                  const byDay = {};
                  gastosRango.forEach(e => {
                    if (!byDay[e.date]) byDay[e.date] = { total: 0, items: [] };
                    byDay[e.date].total += Number(e.amount);
                    byDay[e.date].items.push(e);
                  });
                  const sortedDays = Object.keys(byDay).sort();

                  // Group by category
                  const byCat = {};
                  gastosRango.forEach(e => {
                    if (!byCat[e.category]) byCat[e.category] = 0;
                    byCat[e.category] += Number(e.amount);
                  });

                  const exportGastos = () => {
                    const csv = [
                      ["Fecha","Concepto","Categoría","Método de Pago","Monto"],
                      ...gastosRango.map(e => [e.date, e.concept||"", e.category||"", e.payment_method||"", Math.round(Number(e.amount))]),
                      ["","","","TOTAL", Math.round(totalGastosRango)]
                    ].map(r => r.join(",")).join("\n");
                    const blob = new Blob(["﻿"+csv], {type:"text/csv;charset=utf-8;"});
                    const url = URL.createObjectURL(blob); const a = document.createElement("a");
                    a.href=url; a.download=`gastos_${reportFrom}_${reportTo}.csv`; a.click(); URL.revokeObjectURL(url);
                  };

                  return gastosRango.length === 0
                    ? <p style={{ color:"var(--text-dim)",textAlign:"center",padding:32 }}>No hay gastos en este rango de fechas</p>
                    : <>
                        {/* KPIs */}
                        <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:12,marginBottom:16 }}>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #EF5350" }}>
                            <div style={{ fontWeight:800,fontSize:23,color:"#EF5350" }}>${Math.round(totalGastosRango).toLocaleString()}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Total gastos</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #FFD54F" }}>
                            <div style={{ fontWeight:800,fontSize:23,color:"var(--warning-text)" }}>{gastosRango.length}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Registros</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #4FC3F7" }}>
                            <div style={{ fontWeight:800,fontSize:23,color:"#4FC3F7" }}>{sortedDays.length}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Días con gastos</div>
                          </div>
                        </div>

                        {/* Por categoría */}
                        <div style={{ marginBottom:16 }}>
                          <div style={{ fontSize:14,color:"var(--text-muted)",fontWeight:600,marginBottom:8 }}>POR CATEGORÍA</div>
                          <div style={{ display:"flex",gap:8,flexWrap:"wrap" }}>
                            {Object.entries(byCat).sort((a,b)=>b[1]-a[1]).map(([cat,total]) => (
                              <div key={cat} style={{ background:"rgba(239,83,80,0.1)",border:"1px solid rgba(239,83,80,0.3)",borderRadius:10,padding:"8px 14px" }}>
                                <div style={{ fontSize:13,color:"var(--text-muted)",marginBottom:2 }}>{cat.charAt(0).toUpperCase()+cat.slice(1)}</div>
                                <div style={{ fontWeight:800,color:"#EF5350" }}>${Math.round(total).toLocaleString()}</div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {isAdmin && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}>
                          <button onClick={exportGastos} style={{ ...btn,background:"rgba(239,83,80,0.15)",color:"#EF5350",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button>
                        </div>}

                        {/* Tabla detalle */}
                        <div style={{ overflowX:"auto" }}>
                          <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                            <thead><tr style={{ background:"var(--bg-surface)" }}>
                              {["Fecha","Concepto","Categoría","Pago","Monto"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13 }}>{h}</th>)}
                            </tr></thead>
                            <tbody>
                              {gastosRango.map(e => (
                                <tr key={e.id} style={{ borderBottom:"1px solid var(--bg-surface)" }}>
                                  <td style={{ padding:"10px 12px",color:"var(--text-muted)",fontSize:14 }}>{e.date}</td>
                                  <td style={{ padding:"10px 12px",fontWeight:600 }}>{e.concept}</td>
                                  <td style={{ padding:"10px 12px" }}><span style={{ background:"rgba(255,213,79,0.1)",color:"var(--warning-text)",padding:"2px 8px",borderRadius:20,fontSize:13 }}>{e.category}</span></td>
                                  <td style={{ padding:"10px 12px" }}><PayMethod m={e.payment_method} /></td>
                                  <td style={{ padding:"10px 12px",fontWeight:700,color:"#EF5350" }}>${Math.round(Number(e.amount)).toLocaleString()}</td>
                                </tr>
                              ))}
                              <tr style={{ background:"var(--bg-surface)",fontWeight:800 }}>
                                <td colSpan={4} style={{ padding:"10px 12px",color:"var(--warning-text)" }}>TOTAL</td>
                                <td style={{ padding:"10px 12px",color:"#EF5350" }}>${Math.round(totalGastosRango).toLocaleString()}</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </>;
                })()}
              </div>

              {/* ABONOS POR RANGO */}
              <div style={{ ...card, marginTop: 20, marginBottom: 16 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 18, color: "var(--warning-text)" }}>💰 Abonos por Rango de Fechas</h3>
                <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16, flexWrap: "wrap" }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={reportFrom} onChange={e => setReportFrom(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={reportTo} onChange={e => setReportTo(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                </div>
                {(() => {
                  const abonosRango = abonos.filter(a => a.date >= reportFrom && a.date <= reportTo);
                  const totalAbonos = abonosRango.reduce((s,a) => s + Number(a.amount), 0);

                  // Group by day
                  const byDay = {};
                  abonosRango.forEach(a => {
                    if (!byDay[a.date]) byDay[a.date] = { total: 0, items: [] };
                    byDay[a.date].total += Number(a.amount);
                    byDay[a.date].items.push(a);
                  });
                  const sortedDays = Object.keys(byDay).sort();

                  // By payment method
                  const byMetodo = { efectivo:0, nequi:0, daviplata:0, breb:0, tarjeta:0 };
                  abonosRango.forEach(a => { byMetodo[a.payment_method||"efectivo"] = (byMetodo[a.payment_method||"efectivo"]||0) + Number(a.amount); });

                  const exportAbonos = () => {
                    const csv = [
                      ["Fecha","Orden","Cliente","Empleado","Metodo","Monto"],
                      ...abonosRango.map(a => {
                        const orden = orders.find(o => o.id === a.order_id);
                        return [a.date, orden?.order_number||"", orden?.client_name||"", a.employee||"", a.payment_method||"efectivo", Math.round(Number(a.amount))];
                      }),
                      ["","","","","TOTAL", Math.round(totalAbonos)]
                    ].map(r => r.join(",")).join("\n");
                    const blob = new Blob(["﻿"+csv], {type:"text/csv;charset=utf-8;"});
                    const url = URL.createObjectURL(blob); const a = document.createElement("a");
                    a.href=url; a.download=`abonos_${reportFrom}_${reportTo}.csv`; a.click(); URL.revokeObjectURL(url);
                  };

                  return abonosRango.length === 0
                    ? <p style={{ color:"var(--text-dim)",textAlign:"center",padding:32 }}>No hay abonos en este rango de fechas</p>
                    : <>
                        {/* KPIs */}
                        <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:12,marginBottom:16 }}>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #FFD54F" }}>
                            <div style={{ fontWeight:800,fontSize:23,color:"var(--warning-text)" }}>${Math.round(totalAbonos).toLocaleString()}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Total abonado</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #4FC3F7" }}>
                            <div style={{ fontWeight:800,fontSize:23,color:"#4FC3F7" }}>{abonosRango.length}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Total abonos</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #66BB6A" }}>
                            <div style={{ fontWeight:800,fontSize:23,color:"#66BB6A" }}>{new Set(abonosRango.map(a=>a.order_id)).size}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Órdenes con abono</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #FF8A65" }}>
                            <div style={{ fontWeight:800,fontSize:23,color:"#FF8A65" }}>{sortedDays.length}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Días con abonos</div>
                          </div>
                        </div>

                        {/* Por método */}
                        <div style={{ display:"flex",gap:8,flexWrap:"wrap",marginBottom:16 }}>
                          {[{k:"efectivo",l:"💵 Efectivo",c:"#66BB6A"},{k:"nequi",l:"📱 Nequi",c:"#C792EA"},{k:"daviplata",l:"💜 Daviplata",c:"#667EEA"},{k:"breb",l:"🔵 Bre-b",c:"#4FC3F7"},{k:"tarjeta",l:"💳 Tarjeta",c:"#FFA726"}].filter(m=>byMetodo[m.k]>0).map(m=>(
                            <div key={m.k} style={{ background:m.c+"15",border:`1px solid ${m.c}40`,borderRadius:10,padding:"8px 14px" }}>
                              <div style={{ fontSize:13,color:"var(--text-muted)" }}>{m.l}</div>
                              <div style={{ fontWeight:800,color:m.c }}>${Math.round(byMetodo[m.k]).toLocaleString()}</div>
                            </div>
                          ))}
                        </div>

                        {isAdmin && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}>
                          <button onClick={exportAbonos} style={{ ...btn,background:"rgba(255,213,79,0.15)",color:"var(--warning-text)",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button>
                        </div>}

                        {/* Tabla detalle */}
                        <div style={{ overflowX:"auto" }}>
                          <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                            <thead><tr style={{ background:"var(--bg-surface)" }}>
                              {["Fecha","# Orden","Cliente","Empleado","Método","Monto"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13 }}>{h}</th>)}
                            </tr></thead>
                            <tbody>
                              {abonosRango.map(a => {
                                const orden = orders.find(o => o.id === a.order_id);
                                return <tr key={a.id} style={{ borderBottom:"1px solid var(--bg-surface)" }}>
                                  <td style={{ padding:"10px 12px",color:"var(--text-muted)",fontSize:14 }}>{a.date}</td>
                                  <td style={{ padding:"10px 12px" }}><span style={{ background:"rgba(79,195,247,0.15)",color:"#4FC3F7",fontWeight:800,padding:"2px 8px",borderRadius:6,fontSize:14 }}>{shownOrderNum(orden.order_number)||"—"}</span></td>
                                  <td style={{ padding:"10px 12px",fontWeight:600 }}>{orden?.client_name||"—"}</td>
                                  <td style={{ padding:"10px 12px",color:"var(--text-muted)",fontSize:14 }}>{a.employee||"—"}</td>
                                  <td style={{ padding:"10px 12px" }}><PayMethod m={a.payment_method||"efectivo"} /></td>
                                  <td style={{ padding:"10px 12px",fontWeight:700,color:"var(--warning-text)" }}>${Math.round(Number(a.amount)).toLocaleString()}</td>
                                </tr>;
                              })}
                              <tr style={{ background:"var(--bg-surface)",fontWeight:800 }}>
                                <td colSpan={5} style={{ padding:"10px 12px",color:"var(--warning-text)" }}>TOTAL</td>
                                <td style={{ padding:"10px 12px",color:"var(--warning-text)" }}>${Math.round(totalAbonos).toLocaleString()}</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </>;
                })()}
              </div>

              {/* AGENCIAS POR RANGO */}
              <div style={{ ...card, marginTop: 20, marginBottom: 16 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 18, color: "#FF8A65" }}>🏢 Informe de Agencias</h3>
                <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16, flexWrap: "wrap" }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={agencyReportFrom} onChange={e => setAgencyReportFrom(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={agencyReportTo} onChange={e => setAgencyReportTo(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>AGENCIA</label>
                    <select value={agencyReportId} onChange={e => setAgencyReportId(e.target.value)} style={{ ...inp, width: 180, fontSize: 15 }}>
                      <option value="todas" style={{ background:"#1a1a2e",color:"#fff" }}>Todas las agencias</option>
                      {agencies.map(ag => <option key={ag.id} value={ag.id} style={{ background:"#1a1a2e",color:"#fff" }}>{ag.name}</option>)}
                    </select>
                  </div>
                </div>
                {(() => {
                  const rango = orders.filter(o => o.agencia_id && o.date >= agencyReportFrom && o.date <= agencyReportTo && (agencyReportId === "todas" || o.agencia_id === agencyReportId));
                  const totalValor = rango.reduce((s,o) => s+Number(o.price), 0);
                  const totalPrendas = rango.reduce((s,o) => s+Number(o.garments), 0);
                  const porAgencia = {};
                  rango.forEach(o => {
                    const key = o.agencia_id;
                    if (!porAgencia[key]) porAgencia[key] = { name: o.client_name, total: 0, garments: 0, count: 0 };
                    porAgencia[key].total += Number(o.price);
                    porAgencia[key].garments += Number(o.garments);
                    porAgencia[key].count += 1;
                  });
                  const agenciasList = Object.values(porAgencia).sort((a,b) => b.total - a.total);

                  const exportAgencias = () => {
                    const csv = [
                      ["# Orden","Agencia","Prendas","Servicio","Total","Fecha","Entrega","Estado"],
                      ...rango.map(o => [o.order_number||"", o.client_name, o.garments, getServiceLabel(o.service, services), Math.round(Number(o.price)), o.date, o.delivery_date||"", STATUS_LABELS[o.status]?.label||""]),
                      ["","","","","TOTAL", Math.round(totalValor), "", ""]
                    ].map(r => r.join(",")).join("\n");
                    const blob = new Blob(["\uFEFF"+csv], { type: "text/csv;charset=utf-8;" });
                    const url = URL.createObjectURL(blob); const a = document.createElement("a");
                    a.href = url; a.download = `agencias_${agencyReportFrom}_${agencyReportTo}.csv`; a.click(); URL.revokeObjectURL(url);
                  };

                  return rango.length === 0
                    ? <p style={{ color:"var(--text-dim)",textAlign:"center",padding:32 }}>No hay órdenes de agencias en este rango de fechas</p>
                    : <>
                        <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:12,marginBottom:16 }}>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #FF8A65" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"#FF8A65" }}>${Math.round(totalValor).toLocaleString()}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Total facturado</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #FFD54F" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"var(--warning-text)" }}>{rango.length}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Órdenes</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #4FC3F7" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"#4FC3F7" }}>{totalPrendas}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Prendas</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #66BB6A" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"#66BB6A" }}>{agenciasList.length}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Agencias activas</div>
                          </div>
                        </div>

                        {agencyReportId === "todas" && agenciasList.length > 0 && (
                          <div style={{ marginBottom: 16 }}>
                            <div style={{ fontSize:14,color:"var(--text-muted)",fontWeight:600,marginBottom:8 }}>TOTAL A FACTURAR POR AGENCIA</div>
                            <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))",gap:12 }}>
                              {agenciasList.map((ag,i) => (
                                <div key={i} style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 16px",borderLeft:"3px solid #FF8A65" }}>
                                  <div style={{ fontWeight:700,fontSize:16,marginBottom:4 }}>{ag.name}</div>
                                  <div style={{ display:"flex",justifyContent:"space-between",alignItems:"baseline" }}>
                                    <span style={{ fontSize:13,color:"var(--text-muted)" }}>{ag.count} orden{ag.count!==1?"es":""} · {ag.garments} prendas</span>
                                    <span style={{ fontWeight:800,fontSize:20,color:"#FF8A65" }}>${Math.round(ag.total).toLocaleString()}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {isAdmin && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}>
                          <button onClick={exportAgencias} style={{ ...btn,background:"rgba(255,138,101,0.15)",color:"#FF8A65",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button>
                        </div>}

                        <div style={{ overflowX:"auto" }}>
                          <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                            <thead><tr style={{ background:"var(--bg-surface)" }}>{["# Orden","Agencia","Prendas","Total","Fecha","Entrega","Estado"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13 }}>{h}</th>)}</tr></thead>
                            <tbody>
                              {rango.map(o => (
                                <tr key={o.id} style={{ borderBottom:"1px solid var(--bg-surface)" }}>
                                  <td style={{ padding:"10px 12px" }}><span style={{ background:"rgba(255,138,101,0.15)",color:"#FF8A65",fontWeight:800,padding:"2px 8px",borderRadius:6 }}>{shownOrderNum(o.order_number)||"—"}</span></td>
                                  <td style={{ padding:"10px 12px",fontWeight:600 }}>{o.client_name}</td>
                                  <td style={{ padding:"10px 12px" }}>{o.garments}</td>
                                  <td style={{ padding:"10px 12px",fontWeight:700,color:"#66BB6A" }}>${Math.round(Number(o.price)).toLocaleString()}</td>
                                  <td style={{ padding:"10px 12px",color:"var(--text-muted)" }}>{o.date}</td>
                                  <td style={{ padding:"10px 12px",color:"var(--text-muted)" }}>{o.delivery_date||"—"}</td>
                                  <td style={{ padding:"10px 12px" }}><span style={{ background:STATUS_LABELS[o.status]?.color+"22",color:STATUS_LABELS[o.status]?.color,padding:"2px 8px",borderRadius:20,fontSize:13,fontWeight:600 }}>{STATUS_LABELS[o.status]?.label}</span></td>
                                </tr>
                              ))}
                              <tr style={{ background:"var(--bg-surface)",fontWeight:800 }}>
                                <td colSpan={3} style={{ padding:"10px 12px",color:"var(--warning-text)" }}>TOTAL</td>
                                <td style={{ padding:"10px 12px",color:"#66BB6A" }}>${Math.round(totalValor).toLocaleString()}</td>
                                <td colSpan={3}></td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </>;
                })()}
              </div>

              {/* DOMICILIARIOS POR RANGO */}
              <div style={{ ...card, marginTop: 20, marginBottom: 16 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 18, color: "#66BB6A" }}>🛵 Informe de Domiciliarios</h3>
                <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16, flexWrap: "wrap" }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={domiciliarioReportFrom} onChange={e => setDomiciliarioReportFrom(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={domiciliarioReportTo} onChange={e => setDomiciliarioReportTo(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DOMICILIARIO</label>
                    <select value={domiciliarioReportId} onChange={e => setDomiciliarioReportId(e.target.value)} style={{ ...inp, width: 180, fontSize: 15 }}>
                      <option value="todas" style={{ background:"#1a1a2e",color:"#fff" }}>Todos los domiciliarios</option>
                      {domiciliarios.map(dm => <option key={dm.id} value={dm.id} style={{ background:"#1a1a2e",color:"#fff" }}>{dm.name}</option>)}
                    </select>
                  </div>
                </div>
                {(() => {
                  const rango = orders.filter(o => o.domiciliario_id && o.date >= domiciliarioReportFrom && o.date <= domiciliarioReportTo && (domiciliarioReportId === "todas" || o.domiciliario_id === domiciliarioReportId));
                  const totalValor = rango.reduce((s,o) => s+Number(o.price), 0);
                  const totalPrendas = rango.reduce((s,o) => s+Number(o.garments), 0);
                  const porDomiciliario = {};
                  rango.forEach(o => {
                    const key = o.domiciliario_id;
                    if (!porDomiciliario[key]) porDomiciliario[key] = { name: o.client_name, total: 0, garments: 0, count: 0 };
                    porDomiciliario[key].total += Number(o.price);
                    porDomiciliario[key].garments += Number(o.garments);
                    porDomiciliario[key].count += 1;
                  });
                  const domiciliariosList = Object.values(porDomiciliario).sort((a,b) => b.total - a.total);

                  const exportDomiciliarios = () => {
                    const csv = [
                      ["# Orden","Domiciliario","Prendas","Servicio","Total","Fecha","Entrega","Estado"],
                      ...rango.map(o => [o.order_number||"", o.client_name, o.garments, getServiceLabel(o.service, services), Math.round(Number(o.price)), o.date, o.delivery_date||"", STATUS_LABELS[o.status]?.label||""]),
                      ["","","","","TOTAL", Math.round(totalValor), "", ""]
                    ].map(r => r.join(",")).join("\n");
                    const blob = new Blob(["\uFEFF"+csv], { type: "text/csv;charset=utf-8;" });
                    const url = URL.createObjectURL(blob); const a = document.createElement("a");
                    a.href = url; a.download = `domiciliarios_${domiciliarioReportFrom}_${domiciliarioReportTo}.csv`; a.click(); URL.revokeObjectURL(url);
                  };

                  return rango.length === 0
                    ? <p style={{ color:"var(--text-dim)",textAlign:"center",padding:32 }}>No hay órdenes de domiciliarios en este rango de fechas</p>
                    : <>
                        <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:12,marginBottom:16 }}>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #66BB6A" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"#66BB6A" }}>${Math.round(totalValor).toLocaleString()}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Total facturado</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #FFD54F" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"var(--warning-text)" }}>{rango.length}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Órdenes</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #4FC3F7" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"#4FC3F7" }}>{totalPrendas}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Prendas</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #FF8A65" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"#FF8A65" }}>{domiciliariosList.length}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Domiciliarios activos</div>
                          </div>
                        </div>

                        {domiciliarioReportId === "todas" && domiciliariosList.length > 0 && (
                          <div style={{ marginBottom: 16 }}>
                            <div style={{ fontSize:14,color:"var(--text-muted)",fontWeight:600,marginBottom:8 }}>TOTAL A FACTURAR POR DOMICILIARIO</div>
                            <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))",gap:12 }}>
                              {domiciliariosList.map((dm,i) => (
                                <div key={i} style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 16px",borderLeft:"3px solid #66BB6A" }}>
                                  <div style={{ fontWeight:700,fontSize:16,marginBottom:4 }}>{dm.name}</div>
                                  <div style={{ display:"flex",justifyContent:"space-between",alignItems:"baseline" }}>
                                    <span style={{ fontSize:13,color:"var(--text-muted)" }}>{dm.count} orden{dm.count!==1?"es":""} · {dm.garments} prendas</span>
                                    <span style={{ fontWeight:800,fontSize:20,color:"#66BB6A" }}>${Math.round(dm.total).toLocaleString()}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {isAdmin && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}>
                          <button onClick={exportDomiciliarios} style={{ ...btn,background:"rgba(102,187,106,0.15)",color:"#66BB6A",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button>
                        </div>}

                        <div style={{ overflowX:"auto" }}>
                          <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                            <thead><tr style={{ background:"var(--bg-surface)" }}>{["# Orden","Domiciliario","Prendas","Total","Fecha","Entrega","Estado"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13 }}>{h}</th>)}</tr></thead>
                            <tbody>
                              {rango.map(o => (
                                <tr key={o.id} style={{ borderBottom:"1px solid var(--bg-surface)" }}>
                                  <td style={{ padding:"10px 12px" }}><span style={{ background:"rgba(102,187,106,0.15)",color:"#66BB6A",fontWeight:800,padding:"2px 8px",borderRadius:6 }}>{shownOrderNum(o.order_number)||"—"}</span></td>
                                  <td style={{ padding:"10px 12px",fontWeight:600 }}>{o.client_name}</td>
                                  <td style={{ padding:"10px 12px" }}>{o.garments}</td>
                                  <td style={{ padding:"10px 12px",fontWeight:700,color:"#66BB6A" }}>${Math.round(Number(o.price)).toLocaleString()}</td>
                                  <td style={{ padding:"10px 12px",color:"var(--text-muted)" }}>{o.date}</td>
                                  <td style={{ padding:"10px 12px",color:"var(--text-muted)" }}>{o.delivery_date||"—"}</td>
                                  <td style={{ padding:"10px 12px" }}><span style={{ background:STATUS_LABELS[o.status]?.color+"22",color:STATUS_LABELS[o.status]?.color,padding:"2px 8px",borderRadius:20,fontSize:13,fontWeight:600 }}>{STATUS_LABELS[o.status]?.label}</span></td>
                                </tr>
                              ))}
                              <tr style={{ background:"var(--bg-surface)",fontWeight:800 }}>
                                <td colSpan={3} style={{ padding:"10px 12px",color:"var(--warning-text)" }}>TOTAL</td>
                                <td style={{ padding:"10px 12px",color:"#66BB6A" }}>${Math.round(totalValor).toLocaleString()}</td>
                                <td colSpan={3}></td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </>;
                })()}
              </div>

              {/* DOMICILIOS PROPIOS POR RANGO */}
              <div style={{ ...card, marginTop: 20, marginBottom: 16 }}>
                <h3 style={{ margin: "0 0 4px", fontSize: 18, color: "#4FC3F7" }}>🛵 Domicilios Propios (recogidos en casa del cliente)</h3>
                <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>Órdenes marcadas como "Recibido a domicilio"</p>
                <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16, flexWrap: "wrap" }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={domicilioReportFrom} onChange={e => setDomicilioReportFrom(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={domicilioReportTo} onChange={e => setDomicilioReportTo(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                </div>
                {(() => {
                  const rango = orders.filter(o => o.a_domicilio && o.date >= domicilioReportFrom && o.date <= domicilioReportTo);
                  const totalValor = rango.reduce((s,o) => s+Number(o.price), 0);
                  const totalPrendas = rango.reduce((s,o) => s+Number(o.garments), 0);

                  const exportDomicilios = () => {
                    const csv = [
                      ["# Orden","Cliente","Dirección","Empleado","Prendas","Servicio","Total","Fecha","Entrega","Estado"],
                      ...rango.map(o => [o.order_number||"", o.client_name, `"${(o.address||"").replace(/"/g,'""')}"`, o.employee||"", o.garments, getServiceLabel(o.service, services), Math.round(Number(o.price)), o.date, o.delivery_date||"", STATUS_LABELS[o.status]?.label||""]),
                      ["","","","","","","TOTAL", Math.round(totalValor), "", ""]
                    ].map(r => r.join(",")).join("\n");
                    const blob = new Blob(["\uFEFF"+csv], { type: "text/csv;charset=utf-8;" });
                    const url = URL.createObjectURL(blob); const a = document.createElement("a");
                    a.href = url; a.download = `domicilios_propios_${domicilioReportFrom}_${domicilioReportTo}.csv`; a.click(); URL.revokeObjectURL(url);
                  };

                  return rango.length === 0
                    ? <p style={{ color:"var(--text-dim)",textAlign:"center",padding:32 }}>No hay órdenes a domicilio en este rango de fechas</p>
                    : <>
                        <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:12,marginBottom:16 }}>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #4FC3F7" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"#4FC3F7" }}>${Math.round(totalValor).toLocaleString()}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Total recaudado</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #FFD54F" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"var(--warning-text)" }}>{rango.length}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Órdenes a domicilio</div>
                          </div>
                          <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:"3px solid #66BB6A" }}>
                            <div style={{ fontWeight:800,fontSize:21,color:"#66BB6A" }}>{totalPrendas}</div>
                            <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>Prendas</div>
                          </div>
                        </div>

                        {isAdmin && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}>
                          <button onClick={exportDomicilios} style={{ ...btn,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button>
                        </div>}

                        <div style={{ overflowX:"auto" }}>
                          <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                            <thead><tr style={{ background:"var(--bg-surface)" }}>{["# Orden","Cliente","Dirección","Empleado","Prendas","Total","Fecha","Estado"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13 }}>{h}</th>)}</tr></thead>
                            <tbody>
                              {rango.map(o => (
                                <tr key={o.id} style={{ borderBottom:"1px solid var(--bg-surface)" }}>
                                  <td style={{ padding:"10px 12px" }}><span style={{ background:"rgba(79,195,247,0.15)",color:"#4FC3F7",fontWeight:800,padding:"2px 8px",borderRadius:6 }}>{shownOrderNum(o.order_number)||"—"}</span></td>
                                  <td style={{ padding:"10px 12px",fontWeight:600 }}>{o.client_name}</td>
                                  <td style={{ padding:"10px 12px",color:"var(--text-muted)",fontSize:14 }}>{o.address||"—"}</td>
                                  <td style={{ padding:"10px 12px",color:"#C792EA" }}>{o.employee||"—"}</td>
                                  <td style={{ padding:"10px 12px" }}>{o.garments}</td>
                                  <td style={{ padding:"10px 12px",fontWeight:700,color:"#66BB6A" }}>${Math.round(Number(o.price)).toLocaleString()}</td>
                                  <td style={{ padding:"10px 12px",color:"var(--text-muted)" }}>{o.date}</td>
                                  <td style={{ padding:"10px 12px" }}><span style={{ background:STATUS_LABELS[o.status]?.color+"22",color:STATUS_LABELS[o.status]?.color,padding:"2px 8px",borderRadius:20,fontSize:13,fontWeight:600 }}>{STATUS_LABELS[o.status]?.label}</span></td>
                                </tr>
                              ))}
                              <tr style={{ background:"var(--bg-surface)",fontWeight:800 }}>
                                <td colSpan={5} style={{ padding:"10px 12px",color:"var(--warning-text)" }}>TOTAL</td>
                                <td style={{ padding:"10px 12px",color:"#66BB6A" }}>${Math.round(totalValor).toLocaleString()}</td>
                                <td colSpan={2}></td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </>;
                })()}
              </div>

              {/* PAGOS POR MÉTODO */}
              <div style={{ ...card, marginTop: 20, marginBottom: 16 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 18, color: "#C792EA" }}>💳 Pagos por Método — Rango de Fechas</h3>
                <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16, flexWrap: "wrap" }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={reportFrom} onChange={e => setReportFrom(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={reportTo} onChange={e => setReportTo(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                </div>
                {(() => {
                  const entregadas = orders.filter(o =>
                    (o.status === "entregado" && o.delivered_at >= reportFrom && o.delivered_at <= reportTo && !o.paid_at_intake) ||
                    (o.paid_at_intake && o.date >= reportFrom && o.date <= reportTo)
                  );
                  const metodos = [
                    { key: "efectivo", label: "💵 Efectivo", color: "#66BB6A" },
                    { key: "nequi", label: "📱 Nequi", color: "#C792EA" },
                    { key: "daviplata", label: "💜 Daviplata", color: "#667EEA" },
                    { key: "breb", label: "🔵 Bre-b", color: "#4FC3F7" },
                    { key: "tarjeta", label: "💳 Tarjeta", color: "#FFA726" },
                  ];
                  const montoCobradoEnEntrega = (o) => o.paid_at_intake ? Number(o.price) : Math.max(0, Number(o.price) - getAbonado(o.id) - getParcialPagado(o.id));
                  const totalesPorMetodo = metodos.map(m => ({
                    ...m,
                    total: entregadas.filter(o => (o.payment_method||"efectivo") === m.key).reduce((s,o) => s+montoCobradoEnEntrega(o), 0),
                    count: entregadas.filter(o => (o.payment_method||"efectivo") === m.key).length,
                  }));
                  const totalGeneral = totalesPorMetodo.reduce((s,m) => s+m.total, 0);

                  // Group by day for detail table (fecha de cobro: dia de entrega, o dia de ingreso si se pago al recibir)
                  const byDay = {};
                  entregadas.forEach(o => {
                    const d = o.paid_at_intake ? o.date : o.delivered_at;
                    if (!byDay[d]) byDay[d] = { efectivo:0, nequi:0, daviplata:0, breb:0, tarjeta:0, total:0 };
                    const m = o.payment_method||"efectivo";
                    const monto = montoCobradoEnEntrega(o);
                    byDay[d][m] = (byDay[d][m]||0) + monto;
                    byDay[d].total += monto;
                  });
                  const sortedDays = Object.keys(byDay).sort();

                  const exportPagos = () => {
                    const csv = [
                      ["Fecha","Efectivo","Nequi","Daviplata","Bre-b","Tarjeta","Total"],
                      ...sortedDays.map(d => [d, Math.round(byDay[d].efectivo||0), Math.round(byDay[d].nequi||0), Math.round(byDay[d].daviplata||0), Math.round(byDay[d].breb||0), Math.round(byDay[d].tarjeta||0), Math.round(byDay[d].total||0)]),
                      ["TOTAL", Math.round(totalesPorMetodo.find(m=>m.key==="efectivo")?.total||0), Math.round(totalesPorMetodo.find(m=>m.key==="nequi")?.total||0), Math.round(totalesPorMetodo.find(m=>m.key==="daviplata")?.total||0), Math.round(totalesPorMetodo.find(m=>m.key==="breb")?.total||0), Math.round(totalesPorMetodo.find(m=>m.key==="tarjeta")?.total||0), Math.round(totalGeneral)]
                    ].map(r => r.join(",")).join("\n");
                    const blob = new Blob(["﻿"+csv], {type:"text/csv;charset=utf-8;"});
                    const url = URL.createObjectURL(blob); const a = document.createElement("a");
                    a.href=url; a.download=`pagos_${reportFrom}_${reportTo}.csv`; a.click(); URL.revokeObjectURL(url);
                  };

                  return entregadas.length === 0
                    ? <p style={{ color:"var(--text-dim)",textAlign:"center",padding:32 }}>No hay entregas en este rango de fechas</p>
                    : <>
                        {/* KPIs por método */}
                        <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:12,marginBottom:16 }}>
                          {totalesPorMetodo.map(m => (
                            <div key={m.key} style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:`3px solid ${m.color}` }}>
                              <div style={{ fontSize:15,color:"var(--text-muted)",marginBottom:4 }}>{m.label}</div>
                              <div style={{ fontWeight:800,fontSize:21,color:m.color }}>${Math.round(m.total).toLocaleString()}</div>
                              <div style={{ fontSize:13,color:"var(--text-dim)",marginTop:2 }}>{m.count} entrega{m.count!==1?"s":""}</div>
                            </div>
                          ))}
                        </div>

                        {/* Total general */}
                        <div style={{ background:"rgba(199,146,234,0.08)",border:"1px solid rgba(199,146,234,0.3)",borderRadius:10,padding:"12px 16px",marginBottom:16,display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                          <span style={{ fontWeight:600,color:"var(--text-muted)" }}>Total recaudado en el período</span>
                          <span style={{ fontWeight:800,fontSize:23,color:"#C792EA" }}>${Math.round(totalGeneral).toLocaleString()}</span>
                        </div>

                        {isAdmin && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}>
                          <button onClick={exportPagos} style={{ ...btn,background:"rgba(199,146,234,0.15)",color:"#C792EA",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button>
                        </div>}

                        {/* Tabla por día */}
                        {sortedDays.length > 0 && <div style={{ overflowX:"auto" }}>
                          <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                            <thead><tr style={{ background:"var(--bg-surface)" }}>
                              {["Fecha","💵 Efectivo","📱 Nequi","💜 Daviplata","🔵 Bre-b","💳 Tarjeta","Total"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13 }}>{h}</th>)}
                            </tr></thead>
                            <tbody>
                              {sortedDays.map(d => (
                                <tr key={d} style={{ borderBottom:"1px solid var(--bg-surface)" }}>
                                  <td style={{ padding:"10px 12px",fontWeight:600 }}>{d}</td>
                                  <td style={{ padding:"10px 12px",color:"#66BB6A",fontWeight:600 }}>{byDay[d].efectivo>0?`$${Math.round(byDay[d].efectivo).toLocaleString()}`:"—"}</td>
                                  <td style={{ padding:"10px 12px",color:"#C792EA",fontWeight:600 }}>{byDay[d].nequi>0?`$${Math.round(byDay[d].nequi).toLocaleString()}`:"—"}</td>
                                  <td style={{ padding:"10px 12px",color:"#667EEA",fontWeight:600 }}>{byDay[d].daviplata>0?`$${Math.round(byDay[d].daviplata).toLocaleString()}`:"—"}</td>
                                  <td style={{ padding:"10px 12px",color:"#4FC3F7",fontWeight:600 }}>{(byDay[d].breb||0)>0?`$${Math.round(byDay[d].breb).toLocaleString()}`:"—"}</td>
                                  <td style={{ padding:"10px 12px",color:"#FFA726",fontWeight:600 }}>{(byDay[d].tarjeta||0)>0?`$${Math.round(byDay[d].tarjeta).toLocaleString()}`:"—"}</td>
                                  <td style={{ padding:"10px 12px",fontWeight:800 }}>${Math.round(byDay[d].total).toLocaleString()}</td>
                                </tr>
                              ))}
                              <tr style={{ background:"var(--bg-surface)",fontWeight:800 }}>
                                <td style={{ padding:"10px 12px",color:"var(--warning-text)" }}>TOTAL</td>
                                <td style={{ padding:"10px 12px",color:"#66BB6A" }}>${Math.round(totalesPorMetodo.find(m=>m.key==="efectivo")?.total||0).toLocaleString()}</td>
                                <td style={{ padding:"10px 12px",color:"#C792EA" }}>${Math.round(totalesPorMetodo.find(m=>m.key==="nequi")?.total||0).toLocaleString()}</td>
                                <td style={{ padding:"10px 12px",color:"#667EEA" }}>${Math.round(totalesPorMetodo.find(m=>m.key==="daviplata")?.total||0).toLocaleString()}</td>
                                <td style={{ padding:"10px 12px",color:"#4FC3F7" }}>${Math.round(totalesPorMetodo.find(m=>m.key==="breb")?.total||0).toLocaleString()}</td>
                                <td style={{ padding:"10px 12px",color:"#FFA726" }}>${Math.round(totalesPorMetodo.find(m=>m.key==="tarjeta")?.total||0).toLocaleString()}</td>
                                <td style={{ padding:"10px 12px" }}>${Math.round(totalGeneral).toLocaleString()}</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>}
                      </>;
                })()}
              </div>

              {/* REVERSADAS */}
              <div style={{ ...card, marginTop: 20 }}>
                <h3 style={{ margin: "0 0 4px", fontSize: 18, color: "var(--warning-text)" }}>↩️ Órdenes Reversadas</h3>
                <p style={{ margin: "0 0 14px", fontSize: 15, color: "var(--text-muted)" }}>Órdenes que estuvieron entregadas y fueron reversadas</p>
                <div style={{ marginBottom: 14, display: "flex", gap: 10 }}>
                  <input style={{ ...inp, maxWidth: 300 }} placeholder="🔍 Buscar por nombre, teléfono o # orden..." value={reversadasSearch} onChange={e => setReversadasSearch(e.target.value)} />
                  {reversadasSearch && <button onClick={() => setReversadasSearch("")} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "8px 12px", fontSize: 14 }}>✕</button>}
                </div>
                {(() => {
                  const q=reversadasSearch.toLowerCase();
                  const reversadas=orders.filter(o=>{ if(!o.reversada)return false; if(!q)return true; return o.client_name?.toLowerCase().includes(q)||o.phone?.includes(q)||o.order_number?.toLowerCase().includes(q); });
                  return reversadas.length===0
                    ?<div style={{ textAlign:"center",padding:32,color:"var(--text-dim)" }}><div style={{ fontSize:37,marginBottom:8 }}>↩️</div><div>{reversadasSearch?"No se encontraron con ese criterio":"No hay órdenes reversadas aún"}</div></div>
                    :<div style={{ overflowX:"auto" }}>
                        <div style={{ fontSize:15,color:"var(--text-muted)",marginBottom:12 }}><strong style={{ color:"var(--warning-text)" }}>{reversadas.length}</strong> orden{reversadas.length!==1?"es":""} reversada{reversadas.length!==1?"s":""}</div>
                        <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                          <thead><tr style={{ background:"var(--bg-surface)" }}>{["# Orden","Cliente","Teléfono","Servicio","Total","Entregado por","Estado"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13 }}>{h}</th>)}</tr></thead>
                          <tbody>{reversadas.map(o=>(<tr key={o.id} style={{ borderBottom:"1px solid var(--bg-surface)" }}><td style={{ padding:"10px 12px" }}><span style={{ background:"rgba(255,213,79,0.15)",color:"var(--warning-text)",fontWeight:800,padding:"2px 8px",borderRadius:6 }}>{shownOrderNum(o.order_number)||"—"}</span></td><td style={{ padding:"10px 12px",fontWeight:600 }}>{o.client_name}</td><td style={{ padding:"10px 12px",color:"var(--text-muted)" }}>{o.phone}</td><td style={{ padding:"10px 12px" }}>{(o.service||"").split(",").map(sid=>{const sv=services.find(s=>s.id===sid.trim());return sv?<span key={sid} style={{ background:sv.color+"22",color:sv.color,padding:"1px 6px",borderRadius:10,fontSize:13,marginRight:3 }}>{sv.icon} {sv.label}</span>:null;})}</td><td style={{ padding:"10px 12px",fontWeight:700,color:"#66BB6A" }}>${Math.round(Number(o.price))}</td><td style={{ padding:"10px 12px" }}>{o.delivered_by?<span style={{ color:"#C792EA",fontSize:14 }}>👤 {o.delivered_by}</span>:<span style={{ color:"var(--text-dim)",fontSize:14 }}>—</span>}</td><td style={{ padding:"10px 12px" }}><span style={{ background:"#66BB6A22",color:"#66BB6A",padding:"2px 10px",borderRadius:20,fontSize:13,fontWeight:600 }}>↩️ Reversada</span></td></tr>))}</tbody>
                        </table>
                      </div>;
                })()}
              </div>

              {/* ÓRDENES ELIMINADAS (REGISTRO) */}
              <div style={{ ...card, marginTop: 20 }}>
                <h3 style={{ margin: "0 0 4px", fontSize: 18, color: "#EF5350" }}>🗑 Órdenes Eliminadas y Reversadas</h3>
                <p style={{ margin: "0 0 14px", fontSize: 15, color: "var(--text-muted)" }}>Registro de cada orden que se elimina o se reversa de Entregado a Listo: qué era, cuánto valía, y quién lo hizo. Solo cuenta desde que se activó este registro.</p>
                <input style={{ ...inp, marginBottom: 12, maxWidth: 320 }} placeholder="Buscar por número, cliente o teléfono..." value={deletedLogFilter} onChange={e => setDeletedLogFilter(e.target.value)} />
                {(() => {
                  const q = deletedLogFilter.trim().toLowerCase();
                  const rows = deletedOrdersLog.filter(l => !q || [l.order_number, l.client_name, l.phone].some(v => String(v || "").toLowerCase().includes(q))).slice(0, 200);
                  if (rows.length === 0) return <p style={{ color: "var(--text-dim)", fontSize: 15, textAlign: "center", padding: "16px 0" }}>{deletedOrdersLog.length === 0 ? "Todavía no hay órdenes eliminadas registradas." : "Ninguna coincide con esa búsqueda."}</p>;
                  return (
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                        <thead>
                          <tr style={{ borderBottom: "1px solid var(--border)", color: "var(--text-muted)", textAlign: "left" }}>
                            <th style={{ padding: "6px 10px" }}>Eliminada</th>
                            <th style={{ padding: "6px 10px" }}>Orden</th>
                            <th style={{ padding: "6px 10px" }}>Cliente</th>
                            <th style={{ padding: "6px 10px" }}>Estado</th>
                            <th style={{ padding: "6px 10px", textAlign: "right" }}>Total</th>
                            <th style={{ padding: "6px 10px" }}>Prendas</th>
                            <th style={{ padding: "6px 10px" }}>Por</th>
                            <th style={{ padding: "6px 10px" }}>Desde</th>
                            <th style={{ padding: "6px 10px" }}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map(l => (
                            <tr key={l.id} style={{ borderBottom: "1px solid var(--bg-surface)", verticalAlign: "top" }}>
                              <td style={{ padding: "6px 10px", color: "var(--text-muted)", whiteSpace: "nowrap" }}>{l.created_at ? new Date(l.created_at).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" }) : l.date}</td>
                              <td style={{ padding: "6px 10px", fontWeight: 700, color: "#EF5350" }}>{shownOrderNum(l.order_number)}</td>
                              <td style={{ padding: "6px 10px" }}>{l.client_name}<div style={{ fontSize: 12, color: "var(--text-dim)" }}>{l.phone}</div></td>
                              <td style={{ padding: "6px 10px", color: "var(--text-muted)" }}>{STATUS_LABELS[l.status]?.label || l.status}</td>
                              <td style={{ padding: "6px 10px", textAlign: "right", fontWeight: 700 }}>${Math.round(Number(l.price) || 0).toLocaleString("es-CO")}{Number(l.abonado) > 0 && <div style={{ fontSize: 12, color: "#66BB6A" }}>abonó ${Math.round(Number(l.abonado)).toLocaleString("es-CO")}</div>}</td>
                              <td style={{ padding: "6px 10px", fontSize: 13, color: "var(--text-muted)", maxWidth: 260 }}>{l.items || "—"}{l.notes ? <div style={{ fontSize: 12, color: "var(--text-dim)" }}>Obs: {l.notes}</div> : null}</td>
                              <td style={{ padding: "6px 10px" }}>{l.deleted_by || "—"}</td>
                              <td style={{ padding: "6px 10px", color: String(l.origen||"").startsWith("Reversada") ? "var(--warning-text)" : "var(--text-dim)", fontSize: 13 }}>{l.origen}</td>
                              <td style={{ padding: "6px 10px" }}><button onClick={() => deleteLogEntry(l)} title="Quitar del registro" style={{ background: "rgba(239,83,80,0.15)", color: "#EF5350", border: "none", borderRadius: 6, padding: "4px 8px", fontSize: 14, cursor: "pointer" }}>🗑</button></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>

              {/* GALERÍA DE EVIDENCIA (CÁMARA) */}
              <div ref={evidenciaSectionRef} style={{ ...card, marginTop: 20 }}>
                <h3 style={{ margin: "0 0 4px", fontSize: 18, color: "#FF8A65" }}>📷 Evidencia Guardada (Fotos y Videos)</h3>
                <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>Todo lo que se ha guardado desde el botón flotante de la cámara, en un rango de fechas.</p>
                {isAdmin && (
                  <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 10, padding: 12, marginBottom: 16 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)", marginBottom: 8 }}>⚙️ Almacenamiento de la evidencia</div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: "var(--text-muted)", cursor: "pointer" }}>
                        <input type="checkbox" checked={copiaLocalFotos} onChange={e => toggleCopiaLocal(e.target.checked)} style={{ accentColor: "#FF8A65" }} />
                        Guardar también una copia en este computador
                      </label>
                      <button onClick={elegirCarpetaLocal} style={{ ...btn, background: "rgba(255,138,101,0.15)", color: "#FF8A65", padding: "6px 12px", fontSize: 13 }}>📁 {carpetaLocalNombre ? "Cambiar carpeta" : "Elegir carpeta"}</button>
                      {carpetaLocalNombre && <span style={{ fontSize: 13, color: "var(--text-dim)" }}>Carpeta: <b>{carpetaLocalNombre}</b></span>}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 10 }}>Solo funciona en Chrome o Edge del computador. Conviene que la carpeta esté dentro de Google Drive u OneDrive para que se respalde sola. Si el navegador se reinicia, puede pedir un clic de "Permitir".</div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: "var(--text-muted)", cursor: "pointer" }}>
                        <input type="checkbox" checked={fotoAuto} onChange={e => { setFotoAuto(e.target.checked); try { localStorage.setItem("fotoAuto", String(e.target.checked)); } catch {} }} style={{ accentColor: "#FF8A65" }} />
                        📸 Foto automática de quien deja y de quien retira la ropa (en este computador)
                      </label>
                      <button onClick={probarFotoAuto} style={{ ...btn, background: "rgba(255,138,101,0.15)", color: "#FF8A65", padding: "6px 12px", fontSize: 13 }}>Probar cámara</button>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
                      <span style={{ fontSize: 14, color: "var(--text-muted)" }}>Fuente de la foto:</span>
                      {[{v:"webcam",t:"📷 Webcam del computador"},{v:"puente",t:"🎥 Cámara de seguridad (programa puente)"}].map(o => (
                        <label key={o.v} onClick={() => { setFotoFuente(o.v); try { localStorage.setItem("fotoFuente", o.v); } catch {} }} style={{ display:"flex",alignItems:"center",gap:6,cursor:"pointer",background:fotoFuente===o.v?"rgba(255,138,101,0.12)":"rgba(255,255,255,0.04)",border:`1px solid ${fotoFuente===o.v?"#FF8A65":"var(--border)"}`,borderRadius:8,padding:"6px 10px" }}>
                          <input type="radio" checked={fotoFuente===o.v} readOnly style={{ accentColor:"#FF8A65" }} />
                          <span style={{ fontSize:13,color:fotoFuente===o.v?"#FF8A65":"var(--text-muted)" }}>{o.t}</span>
                        </label>
                      ))}
                    </div>
                    {fotoFuente === "puente" && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
                        <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Dirección del puente:</span>
                        <input value={fotoPuenteUrl} onChange={e => { setFotoPuenteUrl(e.target.value); try { localStorage.setItem("fotoPuenteUrl", e.target.value); } catch {} }} style={{ ...inp, width: 280, padding: "6px 8px", fontSize: 13 }} />
                        <span style={{ fontSize: 12, color: "var(--text-dim)" }}>Si el puente falla, usa la webcam.</span>
                      </div>
                    )}
                    <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 10 }}>Al dar "Guardar e Imprimir" toma la foto de quien deja la ropa, y al confirmar una entrega toma la de quien la retira. Cada foto pesa unos 20 KB y queda ligada al número de orden. Se ven en el detalle de la orden en Entregas y en esta galería.</div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
                      <span style={{ fontSize: 14, color: "var(--text-muted)" }}>Fotos automáticas: borrar de la nube después de</span>
                      <input type="number" min="7" value={diasFotoAuto} onChange={e => { setDiasFotoAuto(e.target.value); try { localStorage.setItem("diasFotoAuto", String(e.target.value)); } catch {} }} style={{ ...inp, width: 70, padding: "6px 8px" }} />
                      <span style={{ fontSize: 14, color: "var(--text-muted)" }}>días</span>
                    </div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                      <span style={{ fontSize: 14, color: "var(--text-muted)" }}>Fotos y videos manuales: borrar lo que tenga más de</span>
                      <input type="number" min="7" value={diasEvidencia} onChange={e => { setDiasEvidencia(e.target.value); try { localStorage.setItem("diasEvidencia", String(e.target.value)); } catch {} }} style={{ ...inp, width: 70, padding: "6px 8px" }} />
                      <span style={{ fontSize: 14, color: "var(--text-muted)" }}>días</span>
                      <button onClick={limpiarEvidenciaVieja} disabled={limpiandoEvidencia} style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "6px 14px", fontSize: 13, fontWeight: 700 }}>{limpiandoEvidencia ? "Limpiando..." : "🧹 Limpiar evidencia antigua"}</button>
                    </div>
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                      <div style={{ fontSize: 14, color: "var(--text-muted)", marginBottom: 8 }}>🗓️ O borrar por rango de fechas (elige tú desde cuándo hasta cuándo):</div>
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                        <div>
                          <label style={{ fontSize: 12, color: "var(--text-muted)", display: "block", marginBottom: 3 }}>DESDE</label>
                          <input type="date" value={borrarDesde} onChange={e => setBorrarDesde(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, padding: "6px 8px" }} />
                        </div>
                        <div>
                          <label style={{ fontSize: 12, color: "var(--text-muted)", display: "block", marginBottom: 3 }}>HASTA</label>
                          <input type="date" value={borrarHasta} onChange={e => setBorrarHasta(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, padding: "6px 8px" }} />
                        </div>
                        <div>
                          <label style={{ fontSize: 12, color: "var(--text-muted)", display: "block", marginBottom: 3 }}>QUÉ BORRAR</label>
                          <select value={borrarTipo} onChange={e => setBorrarTipo(e.target.value)} style={{ ...inp, padding: "6px 8px", width: 230 }}>
                            <option value="todas">Todo (manual y automática)</option>
                            <option value="auto">Solo fotos automáticas (ingreso/entrega)</option>
                            <option value="manuales">Solo fotos y videos manuales</option>
                          </select>
                        </div>
                        <button onClick={borrarEvidenciaPorRango} disabled={limpiandoEvidencia} style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "7px 14px", fontSize: 13, fontWeight: 700 }}>{limpiandoEvidencia ? "Borrando..." : "🗑 Borrar este rango"}</button>
                      </div>
                    </div>
                  </div>
                )}
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 16 }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={galeriaDesde} onChange={e => setGaleriaDesde(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={galeriaHasta} onChange={e => setGaleriaHasta(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150 }} />
                  </div>
                  <button onClick={loadGaleriaMedia} disabled={galeriaLoading} style={{ ...btn, background: "linear-gradient(135deg,#FF8A65,#E64A19)", color: "#fff", padding: "10px 18px", fontSize: 14, fontWeight: 700 }}>{galeriaLoading ? "Buscando..." : "🔍 Buscar"}</button>
                  <button onClick={() => { setGaleriaDesde(today); setGaleriaHasta(today); }} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "10px 14px", fontSize: 14 }}>Hoy</button>
                </div>
                {galeriaMedia.length === 0 ? (
                  <p style={{ color: "var(--text-dim)", fontSize: 15, textAlign: "center", padding: "20px 0" }}>{galeriaLoading ? "Cargando..." : "No hay evidencia guardada en ese rango."}</p>
                ) : (
                  <>
                  {isAdmin && (
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
                      <button onClick={() => setGaleriaSel(galeriaSel.length === galeriaMedia.length ? [] : galeriaMedia.map(m => m.id))} style={{ ...btn, background: "rgba(255,255,255,0.06)", color: "var(--text-muted)", padding: "6px 12px", fontSize: 13 }}>{galeriaSel.length === galeriaMedia.length ? "Quitar selección" : "Seleccionar todo lo que se ve"}</button>
                      <span style={{ fontSize: 13, color: "var(--text-dim)" }}>{galeriaSel.length} seleccionada{galeriaSel.length === 1 ? "" : "s"} de {galeriaMedia.length}</span>
                      <button onClick={borrarSeleccionadas} disabled={limpiandoEvidencia || galeriaSel.length === 0} style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", padding: "6px 14px", fontSize: 13, fontWeight: 700, opacity: galeriaSel.length === 0 ? 0.5 : 1 }}>{limpiandoEvidencia ? "Borrando..." : `🗑 Borrar seleccionadas (${galeriaSel.length})`}</button>
                    </div>
                  )}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                    {galeriaMedia.map(m => (
                      <div key={m.id} style={{ position: "relative", outline: galeriaSel.includes(m.id) ? "3px solid #EF5350" : "none", borderRadius: 10 }}>
                        {isAdmin && <input type="checkbox" checked={galeriaSel.includes(m.id)} onChange={() => setGaleriaSel(prev => prev.includes(m.id) ? prev.filter(x => x !== m.id) : [...prev, m.id])} style={{ position: "absolute", top: 6, left: 6, width: 20, height: 20, zIndex: 2, cursor: "pointer", accentColor: "#EF5350" }} />}
                        <a href={RUNS_IN_TAURI ? undefined : m.url} target="_blank" rel="noreferrer" style={{ display: "block" }}>
                          {m.type === "photo" ? (
                            <img src={m.url} alt="" style={{ width: 110, height: 110, objectFit: "cover", borderRadius: 10, border: "1px solid var(--border)" }} />
                          ) : (
                            RUNS_IN_TAURI ? <video src={m.url} controls style={{ width: 110, height: 110, objectFit: "cover", borderRadius: 10, border: "1px solid var(--border)" }} /> : <div style={{ width: 110, height: 110, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-surface)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36 }}>🎬</div>
                          )}
                          <div style={{ position: "absolute", bottom: 4, left: 4, right: 4, background: "rgba(0,0,0,0.7)", borderRadius: 6, padding: "2px 6px", fontSize: 11, color: "#fff", textAlign: "center" }}>
                            {etiquetaFotoAuto(m) ? etiquetaFotoAuto(m) + " · " : ""}{shownOrderNum(m.order_number)||"sin orden"}
                          </div>
                        </a>
                        <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); deleteMediaItem(m); }} title="Eliminar" style={{ position: "absolute", top: 4, right: 4, width: 22, height: 22, borderRadius: "50%", border: "none", background: "rgba(239,83,80,0.9)", color: "#fff", fontSize: 13, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>🗑</button>
                      </div>
                    ))}
                  </div>
                  </>
                )}
              </div>

              {/* BUSCAR PRENDAS POR TIPO */}
              <div ref={buscarPrendaSectionRef} style={{ ...card, marginTop: 20 }}>
                <h3 style={{ margin: "0 0 4px", fontSize: 18, color: "#4FC3F7" }}>🔎 Buscar Prendas por Tipo</h3>
                <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>¿Cuántos pares de tenis, camisas, maletas, cubrelechos, etc. entraron en un rango de fechas?</p>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 16 }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>TIPO DE PRENDA</label>
                    <select value={buscarPrendaTipo} onChange={e => setBuscarPrendaTipo(e.target.value)} style={{ ...inp, width: 200 }}>
                      <option value="">Todas las prendas</option>
                      {garmentTypes.map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={buscarPrendaDesde} onChange={e => setBuscarPrendaDesde(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={buscarPrendaHasta} onChange={e => setBuscarPrendaHasta(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150 }} />
                  </div>
                  <button onClick={() => { setBuscarPrendaDesde(today); setBuscarPrendaHasta(today); }} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "10px 14px", fontSize: 14 }}>Hoy</button>
                </div>
                {(() => {
                  const ordenesEnRango = orders.filter(o => o.date >= buscarPrendaDesde && o.date <= buscarPrendaHasta);
                  const resultados = [];
                  let totalPiezas = 0;
                  ordenesEnRango.forEach(o => {
                    const its = orderItems[o.id] || [];
                    its.forEach(it => {
                      if (!buscarPrendaTipo || it.garment_type === buscarPrendaTipo) {
                        totalPiezas += Number(it.quantity) || 0;
                        resultados.push({ order: o, item: it });
                      }
                    });
                  });
                  return (
                    <>
                      <div style={{ background: "rgba(79,195,247,0.1)", border: "1px solid rgba(79,195,247,0.3)", borderRadius: 10, padding: "12px 16px", marginBottom: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: 15, color: "var(--text-muted)" }}>{buscarPrendaTipo || "Todas las prendas"} · {buscarPrendaDesde === buscarPrendaHasta ? buscarPrendaDesde : `${buscarPrendaDesde} a ${buscarPrendaHasta}`}</span>
                        <span style={{ fontWeight: 800, fontSize: 22, color: "#4FC3F7" }}>{totalPiezas} pieza{totalPiezas !== 1 ? "s" : ""}</span>
                      </div>
                      {resultados.length > 0 && (
                        <div style={{ maxHeight: 300, overflowY: "auto" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
                            <thead>
                              <tr style={{ borderBottom: "1px solid var(--border)", color: "var(--text-muted)", textAlign: "left" }}>
                                <th style={{ padding: "6px 10px" }}>Orden</th>
                                <th style={{ padding: "6px 10px" }}>Cliente</th>
                                <th style={{ padding: "6px 10px" }}>Prenda</th>
                                <th style={{ padding: "6px 10px" }}>Color</th>
                                <th style={{ padding: "6px 10px", textAlign: "right" }}>Cant.</th>
                                <th style={{ padding: "6px 10px" }}>Fecha</th>
                                <th style={{ padding: "6px 10px" }}></th>
                              </tr>
                            </thead>
                            <tbody>
                              {resultados.map((r, i) => (
                                <tr key={i} style={{ borderBottom: "1px solid var(--bg-surface)" }}>
                                  <td style={{ padding: "6px 10px", fontWeight: 700, color: "#4FC3F7" }}>{shownOrderNum(r.order.order_number)}</td>
                                  <td style={{ padding: "6px 10px" }}>{r.order.client_name}</td>
                                  <td style={{ padding: "6px 10px" }}>{r.item.garment_type}</td>
                                  <td style={{ padding: "6px 10px", color: "var(--text-muted)" }}>{r.item.color || "—"}</td>
                                  <td style={{ padding: "6px 10px", textAlign: "right", fontWeight: 700 }}>{r.item.quantity}</td>
                                  <td style={{ padding: "6px 10px", color: "var(--text-muted)" }}>{r.order.date}</td>
                                  <td style={{ padding: "6px 10px" }}>{r.order.phone && r.order.status === "listo" && (
                                    <a href={getWhatsAppUrl(negocioPais + r.order.phone.replace(/[^0-9]/g, ""), getRandomWaMensaje(r.order.client_name, shownOrderNum(r.order.order_number)))} target="lavagest_whatsapp" rel="noreferrer" onClick={(e) => { if (RUNS_IN_TAURI) { e.preventDefault(); openExternal(e.currentTarget.href); } }} title="Enviar recordatorio por WhatsApp" style={{ ...btn, background: "rgba(37,211,102,0.15)", color: "#25D366", padding: "4px 8px", fontSize: 13, textDecoration: "none", display: "inline-block", borderRadius: 8, border: "1px solid rgba(37,211,102,0.3)" }}>📱 WA</a>
                                  )}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {resultados.length === 0 && <p style={{ color: "var(--text-dim)", fontSize: 15, textAlign: "center", padding: "20px 0" }}>No se encontraron prendas con esos filtros.</p>}
                    </>
                  );
                })()}
              </div>

              {/* INVENTARIO */}
              <div ref={inventarioSectionRef} style={{ ...card, marginTop: 20 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
                  <div>
                    <h3 style={{ margin: "0 0 4px", fontSize: 18, color: "#FF8A65" }}>📦 Inventario — Prendas sin retirar</h3>
                    <p style={{ margin: 0, fontSize: 15, color: "var(--text-muted)" }}>Órdenes que aún no han sido entregadas al cliente</p>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
                    <input type="date" value={inventoryFilter} onChange={e => setInventoryFilter(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 160, fontSize: 15 }} />
                    {inventoryFilter && <button onClick={() => setInventoryFilter("")} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "6px 12px", fontSize: 14 }}>Ver todas</button>}
                    <select value={inventoryDaysFilter} onChange={e => setInventoryDaysFilter(e.target.value)} style={{ ...inp, width: 160, fontSize: 15 }}>
                      <option value="">Todos los días</option>
                      <option value="7">Más de 7 días</option>
                      <option value="30">Más de 30 días</option>
                      <option value="60">Más de 60 días</option>
                      <option value="90">Más de 90 días</option>
                    </select>
                    {isAdmin && <button onClick={() => {
                      const rows=orders.filter(o=>o.status!=="entregado"&&(!inventoryFilter||o.date===inventoryFilter));
                      const daysIn=r=>Math.floor((new Date()-new Date(r.date))/(1000*60*60*24));
                      const csv=[["# Orden","Cliente","Telefono","Servicio","Prendas","Valor","Estado","F. Ingreso","F. Entrega","Dias"],...rows.map(o=>[o.order_number||"",o.client_name,o.phone,getServiceLabel(o.service, services),o.garments,Math.round(Number(o.price)),STATUS_LABELS[o.status]?.label,o.date,o.delivery_date||"",daysIn(o)])].map(r=>r.join(",")).join("\n");
                      const blob=new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8;"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`inventario_${today}.csv`; a.click(); URL.revokeObjectURL(url);
                    }} style={{ ...btn, background: "rgba(102,187,106,0.15)", color: "#66BB6A", padding: "6px 14px", fontSize: 14 }}>📥 Exportar Excel</button>}
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 12, marginBottom: 20 }}>
                  {[{label:"Órdenes pendientes",value:orders.filter(o=>o.status!=="entregado"&&(!inventoryFilter||o.date===inventoryFilter)).length,color:"#4FC3F7"},{label:"Prendas en local",value:orders.filter(o=>o.status!=="entregado"&&(!inventoryFilter||o.date===inventoryFilter)).reduce((s,o)=>s+Number(o.garments),0),color:"var(--warning-text)"},{label:"Valor en inventario",value:`$${Math.round(orders.filter(o=>o.status!=="entregado"&&(!inventoryFilter||o.date===inventoryFilter)).reduce((s,o)=>s+Number(o.price),0))}`,color:"#66BB6A"},{label:"Listas para retiro",value:orders.filter(o=>o.status==="listo"&&(!inventoryFilter||o.date===inventoryFilter)).length,color:"#FF8A65"}].map((kpi,i)=>(
                    <div key={i} style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:`3px solid ${kpi.color}` }}><div style={{ fontWeight:800,fontSize:21,color:kpi.color }}>{kpi.value}</div><div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>{kpi.label}</div></div>
                  ))}
                </div>
                {(() => {
                  const pendingOrders=orders.filter(o=>{ if(o.status==="entregado")return false; if(inventoryFilter&&o.date!==inventoryFilter)return false; if(inventoryDaysFilter){const d=Math.floor((new Date()-new Date(o.date))/(1000*60*60*24));if(Number(inventoryDaysFilter)>0&&d<Number(inventoryDaysFilter))return false;} return true; }).sort((a,b)=>new Date(a.delivery_date||"9999")-new Date(b.delivery_date||"9999"));
                  return pendingOrders.length===0
                    ?<div style={{ textAlign:"center",padding:32,color:"var(--text-dim)" }}><div style={{ fontSize:46,marginBottom:8 }}>✅</div><div>No hay prendas pendientes de retiro</div></div>
                    :<div style={{ overflowX:"auto" }}>
                        {/* Botones selección masiva */}
                        <div style={{ display:"flex",gap:10,marginBottom:10,flexWrap:"wrap",alignItems:"center" }}>
                          <button onClick={() => setSelectedInventory(pendingOrders.filter(o=>o.phone).map(o=>o.id))} style={{ ...btn,background:"rgba(37,211,102,0.15)",color:"#25D366",padding:"6px 12px",fontSize:14 }}>✅ Seleccionar todos</button>
                          <button onClick={() => setSelectedInventory(pendingOrders.filter(o=>o.status==="listo"&&o.phone).map(o=>o.id))} style={{ ...btn,background:"rgba(102,187,106,0.15)",color:"#66BB6A",padding:"6px 12px",fontSize:14 }}>🟢 Solo "Listo"</button>
                          <button onClick={() => setSelectedInventory(pendingOrders.filter(o=>o.status==="listo"&&o.phone&&o.delivery_date&&o.delivery_date<=today).map(o=>o.id))} style={{ ...btn,background:"rgba(255,213,79,0.15)",color:"var(--warning-text)",padding:"6px 12px",fontSize:14,fontWeight:700 }}>📅 Ya cumplieron fecha</button>
                          {selectedInventory.length > 0 && <>
                            <button onClick={() => setSelectedInventory([])} disabled={waSending} style={{ ...btn,background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",padding:"6px 12px",fontSize:14,opacity:waSending?0.5:1 }}>✕ Limpiar</button>
                            <button onClick={() => {
                              const selected = pendingOrders.filter(o => selectedInventory.includes(o.id) && o.phone);
                              sendBulkWhatsApp(selected);
                            }} disabled={waSending} style={{ ...btn,background:"linear-gradient(135deg,#25D366,#128C7E)",color:"#fff",padding:"6px 14px",fontSize:14,fontWeight:700,opacity:waSending?0.6:1,cursor:waSending?"not-allowed":"pointer" }}>
                              {waSending ? `📨 Enviando ${waSendProgress.current}/${waSendProgress.total}...` : `📱 Enviar WA a ${selectedInventory.length} seleccionado${selectedInventory.length!==1?"s":""}`}
                            </button>
                            {waSending && <span style={{ fontSize:13,color:"var(--text-muted)" }}>⏳ Espaciando los envíos automáticamente para proteger tu cuenta de WhatsApp...</span>}
                          </>}
                        </div>
                        <table style={{ width:"100%",borderCollapse:"collapse",fontSize:15 }}>
                          <thead><tr style={{ background:"var(--bg-surface)" }}>{["","# Orden","Cliente","Teléfono","Servicio","Prendas","Valor","Estado","F. Ingreso","F. Entrega","Días","📱"].map(h=><th key={h} style={{ padding:"8px 12px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:13,whiteSpace:"nowrap" }}>{h}</th>)}</tr></thead>
                          <tbody>{pendingOrders.map(o=>{
                            const daysIn=Math.floor((new Date()-new Date(o.date))/(1000*60*60*24));
                            const isLate=o.delivery_date&&new Date(o.delivery_date)<new Date()&&o.status!=="entregado";
                            const isFuture=o.delivery_date&&o.delivery_date>today&&o.status!=="entregado";
                            const isSelected = selectedInventory.includes(o.id);
                            return<tr key={o.id} style={{ borderBottom:"1px solid var(--bg-surface)",background:isSelected?"rgba(37,211,102,0.05)":isLate?"rgba(239,83,80,0.05)":"transparent" }}>
                              <td style={{ padding:"10px 12px" }}>
                                {o.phone && <input type="checkbox" checked={isSelected} onChange={() => setSelectedInventory(prev => isSelected ? prev.filter(id=>id!==o.id) : [...prev,o.id])} style={{ width:16,height:16,accentColor:"#25D366",cursor:"pointer" }} />}
                              </td>
                              <td style={{ padding:"10px 12px" }}><span style={{ background:"rgba(79,195,247,0.15)",color:"#4FC3F7",fontWeight:800,padding:"2px 8px",borderRadius:6,fontSize:14 }}>{shownOrderNum(o.order_number)||"—"}</span></td>
                              <td style={{ padding:"10px 12px",fontWeight:600 }}>{o.client_name}</td>
                              <td style={{ padding:"10px 12px",color:"var(--text-muted)",fontSize:14 }}>{o.phone}</td>
                              <td style={{ padding:"10px 12px" }}><div style={{ display:"flex",flexWrap:"wrap",gap:3 }}>{(o.service||"").split(",").map(sid=>{const sv=services.find(s=>s.id===sid.trim());return sv?<span key={sid} style={{ background:sv.color+"22",color:sv.color,padding:"1px 6px",borderRadius:10,fontSize:13,whiteSpace:"nowrap" }}>{sv.icon} {sv.label}</span>:null;})}</div></td>
                              <td style={{ padding:"10px 12px",fontWeight:600,textAlign:"center" }}>{o.garments}</td>
                              <td style={{ padding:"10px 12px",fontWeight:700,color:"#66BB6A" }}>${Math.round(Number(o.price))}</td>
                              <td style={{ padding:"10px 12px" }}><span style={{ background:STATUS_LABELS[o.status]?.color+"22",color:STATUS_LABELS[o.status]?.color,padding:"2px 8px",borderRadius:20,fontSize:13,fontWeight:600,whiteSpace:"nowrap" }}>{STATUS_LABELS[o.status]?.label}</span></td>
                              <td style={{ padding:"10px 12px",color:"var(--text-muted)",fontSize:14 }}>{o.date}</td>
                              <td style={{ padding:"10px 12px",fontSize:14 }}><span style={{ color:isLate?"#EF5350":isFuture?"var(--text-dim)":"#66BB6A",fontWeight:isLate||!isFuture?700:400 }} title={isFuture?"Todavía no llega la fecha prometida de entrega":""}>{isLate?"⚠️ ":isFuture?"⏳ ":"✅ "}{o.delivery_date||"—"}</span></td>
                              <td style={{ padding:"10px 12px",textAlign:"center" }}><span style={{ fontWeight:700,color:daysIn>7?"#EF5350":daysIn>3?"var(--warning-text)":"var(--text-muted)",fontSize:15 }}>{daysIn}d</span></td>
                              <td style={{ padding:"8px 10px" }}>{o.phone&&o.status==="listo"&&(<a href={getWhatsAppUrl(negocioPais+o.phone.replace(/[^0-9]/g,""), getRandomWaMensaje(o.client_name, shownOrderNum(o.order_number)))} target="lavagest_whatsapp" rel="noreferrer" title="Enviar WhatsApp" onClick={(e)=>{ if(isFuture && !window.confirm(`La fecha de entrega prometida de ${o.client_name} (${o.delivery_date}) todavía no llega. ¿Seguro que quieres enviarle el recordatorio de todas formas?`)) { e.preventDefault(); return; } if (RUNS_IN_TAURI) { e.preventDefault(); openExternal(e.currentTarget.href); } }} style={{ ...btn,background:"rgba(37,211,102,0.15)",color:"#25D366",padding:"4px 8px",fontSize:13,textDecoration:"none",display:"inline-block",borderRadius:8,border:"1px solid rgba(37,211,102,0.3)" }}>📱 WA</a>)}</td>
                            </tr>;
                          })}</tbody>
                        </table>
                      </div>;
                })()}
              </div>
            </div>
          )}

          {/* REVERSAR */}
          {tab === "reversar" && (
            <div>
              <h2 style={{ margin: "0 0 8px", fontSize: 25, fontWeight: 800 }}>↩️ Reversar Entrega</h2>
              <p style={{ color: "var(--text-muted)", fontSize: 15, marginBottom: 24 }}>Busca una orden y devuélvela a estado "Listo" si hubo un error.</p>
              <div style={{ ...card, marginBottom: 20 }}>
                <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 8, fontWeight: 600 }}>BUSCAR POR TELÉFONO O NÚMERO DE ORDEN</label>
                <div style={{ display: "flex", gap: 10 }}>
                  <input style={{ ...inp, flex: 1, fontSize: 18 }} placeholder="Ej: 3105604421 o S0001" value={reversarSearch} onChange={e => { setReversarSearch(e.target.value); setReversarResults(null); setReversarDone(false); }} onKeyDown={e => e.key === "Enter" && searchReversar()} />
                  <button onClick={searchReversar} style={{ ...btn, background: "linear-gradient(135deg,#FFD54F,#F57F17)", color: "#000", padding: "10px 24px", fontWeight: 800 }}>🔍 Buscar</button>
                </div>
              </div>
              {reversarResults !== null && reversarResults.length === 0 && <div style={{ ...card, textAlign: "center", padding: 32 }}><div style={{ fontSize: 46, marginBottom: 8 }}>😕</div><div style={{ fontWeight: 600, color: "var(--text-muted)" }}>No se encontraron órdenes</div></div>}
              {reversarDone && <div style={{ ...card, textAlign: "center", padding: 24, border: "1px solid #66BB6A", marginBottom: 16 }}><div style={{ fontSize: 41, marginBottom: 6 }}>✅</div><div style={{ fontWeight: 800, fontSize: 18, color: "#66BB6A" }}>¡Acción realizada correctamente!</div></div>}
              {reversarResults !== null && reversarResults.length > 0 && (
                <div>{reversarResults.map(o => (
                  <div key={o.id} style={{ ...card, marginBottom: 12, borderLeft: `4px solid ${STATUS_LABELS[o.status]?.color||"var(--border)"}` }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                          <span style={{ background: "rgba(79,195,247,0.15)", color: "#4FC3F7", fontWeight: 800, padding: "3px 10px", borderRadius: 6, fontSize: 15 }}>{shownOrderNum(o.order_number)||"—"}</span>
                          <span style={{ background: STATUS_LABELS[o.status]?.color+"22", color: STATUS_LABELS[o.status]?.color, padding: "3px 10px", borderRadius: 20, fontSize: 14, fontWeight: 600 }}>{STATUS_LABELS[o.status]?.label}</span>
                        </div>
                        <div style={{ fontWeight: 700, fontSize: 18 }}>{o.client_name}</div>
                        <div style={{ fontSize: 15, color: "var(--text-muted)" }}>📞 {o.phone} · {getServiceLabel(o.service, services)} · {o.garments} prendas</div>
                        <div style={{ display: "flex", gap: 12, marginTop: 4, fontSize: 14, color: "var(--text-dim)" }}>
                          <span>📅 Ingreso: {o.date}</span>
                          {o.delivered_at && <span>✅ Entregado: {o.delivered_at}</span>}
                          {o.payment_method && <span>{o.payment_method==="nequi"?"📱 Nequi":o.payment_method==="daviplata"?"💜 Daviplata":"💵 Efectivo"}</span>}
                        </div>
                      </div>
                      <div style={{ textAlign: "right", flexShrink: 0, marginLeft: 16 }}>
                        <div style={{ fontWeight: 800, fontSize: 25, color: "#66BB6A", marginBottom: 8 }}>${Math.round(Number(o.price))}</div>
                        <button onClick={() => confirmarReversar(o)} style={{ ...btn, background: (o.status==="entregado"||o.status==="parcial")?"linear-gradient(135deg,#FFD54F,#F57F17)":"linear-gradient(135deg,#EF5350,#B71C1C)", color: (o.status==="entregado"||o.status==="parcial")?"#000":"#fff", padding: "10px 18px", fontWeight: 800, fontSize: 15 }}>
                          {(o.status==="entregado"||o.status==="parcial")?"↩️ Reversar":"🗑 Eliminar orden"}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}</div>
              )}
            </div>
          )}

          {/* DONACIONES Y PÉRDIDAS */}
          {tab === "donaciones" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>🎁 Donaciones y Pérdidas</h2>
                <button onClick={() => setModal("newDonationLoss")} style={{ ...btn, background: "linear-gradient(135deg,#C792EA,#9B59B6)", color: "#fff" }}>+ Registrar</button>
              </div>
              <p style={{ margin: "0 0 20px", fontSize: 15, color: "var(--text-muted)" }}>Este registro es solo informativo — no afecta tu inventario, órdenes ni el cuadre de caja.</p>

              <div style={{ ...card, marginBottom: 20 }}>
                <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DESDE</label>
                    <input type="date" value={dlFrom} onChange={e => setDlFrom(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>HASTA</label>
                    <input type="date" value={dlTo} onChange={e => setDlTo(e.target.value)} style={{ ...inp, colorScheme: "dark", width: 150, fontSize: 15 }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>TIPO</label>
                    <select value={dlTypeFilter} onChange={e => setDlTypeFilter(e.target.value)} style={{ ...inp, width: 160, fontSize: 15 }}>
                      <option value="" style={{ background:"#1a1a2e",color:"#fff" }}>Todos</option>
                      <option value="donacion" style={{ background:"#1a1a2e",color:"#fff" }}>🎁 Donación</option>
                      <option value="perdida" style={{ background:"#1a1a2e",color:"#fff" }}>⚠️ Pérdida</option>
                    </select>
                  </div>
                </div>
              </div>

              {(() => {
                const filtered = donationsLosses.filter(d => d.date >= dlFrom && d.date <= dlTo && (!dlTypeFilter || d.type === dlTypeFilter));
                const donaciones = filtered.filter(d => d.type === "donacion");
                const perdidas = filtered.filter(d => d.type === "perdida");
                const totalPerdidaValor = perdidas.reduce((s,d) => s+Number(d.estimated_value||0), 0);
                const totalDonacionValor = donaciones.reduce((s,d) => s+Number(d.estimated_value||0), 0);

                const exportDL = () => {
                  const csv = [
                    ["Tipo","Descripción","Cantidad","Valor estimado","# Orden","Cliente","Fundación","Fecha","Empleado","Notas"],
                    ...filtered.map(d => [d.type==="donacion"?"Donación":"Pérdida", d.description||"", d.quantity||0, Math.round(Number(d.estimated_value||0)), d.order_number||"", d.client_name||"", d.foundation_name||"", d.date, d.employee||"", `"${(d.notes||"").replace(/"/g,'""')}"`]),
                  ].map(r => r.join(",")).join("\n");
                  const blob = new Blob(["\uFEFF"+csv], { type: "text/csv;charset=utf-8;" });
                  const url = URL.createObjectURL(blob); const a = document.createElement("a");
                  a.href = url; a.download = `donaciones_perdidas_${dlFrom}_${dlTo}.csv`; a.click(); URL.revokeObjectURL(url);
                };

                return <>
                  <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:16,marginBottom:24 }}>
                    <div style={{ ...card, borderLeft:"4px solid #C792EA" }}>
                      <div style={{ fontSize:28,marginBottom:6 }}>🎁</div>
                      <div style={{ fontSize:25,fontWeight:800,color:"#C792EA" }}>{donaciones.length}</div>
                      <div style={{ fontSize:14,color:"var(--text-muted)",marginTop:2 }}>Donaciones registradas</div>
                    </div>
                    <div style={{ ...card, borderLeft:"4px solid #EF5350" }}>
                      <div style={{ fontSize:28,marginBottom:6 }}>⚠️</div>
                      <div style={{ fontSize:25,fontWeight:800,color:"#EF5350" }}>{perdidas.length}</div>
                      <div style={{ fontSize:14,color:"var(--text-muted)",marginTop:2 }}>Pérdidas registradas</div>
                    </div>
                    <div style={{ ...card, borderLeft:"4px solid #EF5350" }}>
                      <div style={{ fontSize:28,marginBottom:6 }}>💸</div>
                      <div style={{ fontSize:25,fontWeight:800,color:"#EF5350" }}>${Math.round(totalPerdidaValor).toLocaleString()}</div>
                      <div style={{ fontSize:14,color:"var(--text-muted)",marginTop:2 }}>Valor estimado perdido</div>
                    </div>
                    <div style={{ ...card, borderLeft:"4px solid #C792EA" }}>
                      <div style={{ fontSize:28,marginBottom:6 }}>💜</div>
                      <div style={{ fontSize:25,fontWeight:800,color:"#C792EA" }}>${Math.round(totalDonacionValor).toLocaleString()}</div>
                      <div style={{ fontSize:14,color:"var(--text-muted)",marginTop:2 }}>Valor estimado donado</div>
                    </div>
                  </div>

                  {isAdmin && filtered.length > 0 && <div style={{ display:"flex",justifyContent:"flex-end",marginBottom:10 }}>
                    <button onClick={exportDL} style={{ ...btn,background:"rgba(199,146,234,0.15)",color:"#C792EA",padding:"6px 14px",fontSize:14 }}>📥 Exportar Excel</button>
                  </div>}

                  {filtered.length === 0
                    ? <div style={{ ...card, textAlign:"center", padding:40, color:"var(--text-dim)" }}><div style={{ fontSize:46,marginBottom:8 }}>🎁</div><div>No hay registros en este rango de fechas</div></div>
                    : <div style={{ overflowX:"auto" }}>
                        <table style={{ width:"100%",borderCollapse:"collapse",fontSize:16 }}>
                          <thead><tr style={{ background:"var(--bg-surface)" }}>{["Tipo","Descripción","Cant.","Valor","# Orden","Cliente","Fundación","Fecha","Empleado",""].map(h=><th key={h} style={{ padding:"10px 14px",textAlign:"left",color:"var(--text-muted)",fontWeight:600,fontSize:14 }}>{h}</th>)}</tr></thead>
                          <tbody>
                            {filtered.map(d => (
                              <tr key={d.id} style={{ borderBottom:"1px solid var(--bg-surface)" }}>
                                <td style={{ padding:"12px 14px" }}>{d.type==="donacion"?<span style={{ background:"rgba(199,146,234,0.15)",color:"#C792EA",padding:"3px 10px",borderRadius:20,fontSize:14,fontWeight:600 }}>🎁 Donación</span>:<span style={{ background:"rgba(239,83,80,0.15)",color:"#EF5350",padding:"3px 10px",borderRadius:20,fontSize:14,fontWeight:600 }}>⚠️ Pérdida</span>}</td>
                                <td style={{ padding:"12px 14px",fontWeight:600 }}>{d.description}{d.notes && <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:2 }}>{d.notes}</div>}</td>
                                <td style={{ padding:"12px 14px" }}>{d.quantity||0}</td>
                                <td style={{ padding:"12px 14px",fontWeight:700,color:d.type==="donacion"?"#C792EA":"#EF5350" }}>${Math.round(Number(d.estimated_value||0)).toLocaleString()}</td>
                                <td style={{ padding:"12px 14px" }}>{d.order_number?<span style={{ background:"rgba(79,195,247,0.15)",color:"#4FC3F7",fontWeight:700,padding:"2px 8px",borderRadius:6,fontSize:14 }}>{shownOrderNum(d.order_number)}</span>:"—"}</td>
                                <td style={{ padding:"12px 14px",color:"var(--text-muted)" }}>{d.client_name||"—"}</td>
                                <td style={{ padding:"12px 14px",color:"var(--text-muted)" }}>{d.foundation_name||"—"}</td>
                                <td style={{ padding:"12px 14px",color:"var(--text-muted)",fontSize:14 }}>{d.date}</td>
                                <td style={{ padding:"12px 14px",color:"var(--text-muted)",fontSize:14 }}>{d.employee||"—"}</td>
                                <td style={{ padding:"12px 14px" }}><button onClick={()=>deleteDonationLoss(d.id)} title="Eliminar" style={{ ...btn,background:"rgba(239,83,80,0.15)",color:"#EF5350",padding:"5px 10px",fontSize:14 }}>🗑</button></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                  }
                </>;
              })()}
            </div>
          )}

          {/* INVENTARIO COMPARATIVO */}
          {tab === "inventario_comparativo" && (
            <div>
              <h2 style={{ margin: "0 0 6px", fontSize: 25, fontWeight: 800 }}>🔍 Inventario Comparativo</h2>
              <p style={{ margin: "0 0 20px", fontSize: 15, color: "var(--text-muted)" }}>Escanea con la pistola cada recibo de las prendas que tienes colgadas. Se van acumulando aquí solas — al terminar, dale "Comparar" y te muestra las inconsistencias contra lo que el sistema cree que está pendiente.</p>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 16, marginBottom: 20 }}>
                <div style={{ ...card, borderLeft: "4px solid #4FC3F7" }}>
                  <div style={{ fontSize: 28, marginBottom: 6 }}>📋</div>
                  <div style={{ fontSize: 25, fontWeight: 800, color: "#4FC3F7" }}>{orders.filter(o => o.status !== "entregado").length}</div>
                  <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 2 }}>Pendientes en el sistema</div>
                </div>
                <div style={{ ...card, borderLeft: "4px solid #66BB6A" }}>
                  <div style={{ fontSize: 28, marginBottom: 6 }}>📷</div>
                  <div style={{ fontSize: 25, fontWeight: 800, color: "#66BB6A" }}>{scannedCodes.length}</div>
                  <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 2 }}>Escaneadas ahora</div>
                </div>
              </div>

              <div style={{ ...card, marginBottom: 20, border: lastScanFlash ? "2px solid #66BB6A" : "1px solid var(--border)", background: lastScanFlash ? "rgba(102,187,106,0.08)" : "var(--bg-card)" }}>
                {lastScanFlash
                  ? <div style={{ textAlign: "center", padding: "8px 0" }}><div style={{ fontSize: 32 }}>✅</div><div style={{ fontWeight: 800, fontSize: 18, color: "#66BB6A" }}>Escaneada: {lastScanFlash}</div></div>
                  : <div style={{ textAlign: "center", padding: "8px 0", color: "var(--text-dim)" }}><div style={{ fontSize: 32 }}>📷</div><div style={{ fontSize: 15 }}>Esperando escaneo... (haz clic en cualquier parte vacía de esta pantalla y pasa la pistola)</div></div>
                }
              </div>

              <div style={{ display: "flex", gap: 10, marginBottom: 20, flexWrap: "wrap" }}>
                <button onClick={compararInventario} disabled={scannedCodes.length === 0} style={{ ...btn, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", padding: "10px 20px", fontWeight: 700, opacity: scannedCodes.length === 0 ? 0.5 : 1 }}>🔍 Comparar con el sistema</button>
                <button onClick={() => { setScannedCodes([]); setComparisonResult(null); }} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "10px 16px" }}>🗑 Limpiar todo</button>
              </div>

              {scannedCodes.length > 0 && (
                <div style={{ ...card, marginBottom: 20 }}>
                  <h3 style={{ margin: "0 0 12px", fontSize: 16, color: "var(--text-muted)" }}>Escaneadas ({scannedCodes.length})</h3>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {scannedCodes.map((c,i) => (
                      <span key={i} style={{ display: "flex", alignItems: "center", gap: 6, background: "rgba(102,187,106,0.15)", color: "#66BB6A", padding: "4px 10px", borderRadius: 20, fontSize: 14, fontWeight: 700 }}>
                        {c}
                        <span onClick={() => setScannedCodes(prev => prev.filter((_,idx) => idx !== i))} style={{ cursor: "pointer", color: "#EF5350", fontWeight: 800 }}>×</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {comparisonResult && (
                <div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 16, marginBottom: 20 }}>
                    <div style={{ ...card, borderLeft: "4px solid #66BB6A" }}>
                      <div style={{ fontWeight: 800, fontSize: 23, color: "#66BB6A" }}>{comparisonResult.coinciden}</div>
                      <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 2 }}>✅ Coinciden</div>
                    </div>
                    <div style={{ ...card, borderLeft: "4px solid #EF5350" }}>
                      <div style={{ fontWeight: 800, fontSize: 23, color: "#EF5350" }}>{comparisonResult.faltantes.length}</div>
                      <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 2 }}>⚠️ En sistema, no encontradas físicamente</div>
                    </div>
                    <div style={{ ...card, borderLeft: "4px solid #FFD54F" }}>
                      <div style={{ fontWeight: 800, fontSize: 23, color: "var(--warning-text)" }}>{comparisonResult.noEsperadas.length}</div>
                      <div style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 2 }}>⚠️ Escaneadas sin coincidir</div>
                    </div>
                  </div>

                  <div style={{ ...card, marginBottom: 20 }}>
                    <h3 style={{ margin: "0 0 4px", fontSize: 17, color: "#EF5350" }}>⚠️ Pendientes en el sistema pero no encontradas físicamente</h3>
                    <p style={{ margin: "0 0 14px", fontSize: 14, color: "var(--text-muted)" }}>El sistema dice que estas siguen esperando a ser recogidas, pero no las escaneaste — revisa si se perdieron, o si se entregaron sin marcarlas.</p>
                    {comparisonResult.faltantes.length === 0
                      ? <p style={{ color: "#66BB6A", fontSize: 15 }}>✅ Ninguna — todo lo pendiente en el sistema fue encontrado físicamente.</p>
                      : <div style={{ overflowX: "auto" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
                            <thead><tr style={{ background: "var(--bg-surface)" }}>{["# Orden","Cliente","Fecha","Estado","Valor"].map(h=><th key={h} style={{ padding: "8px 12px", textAlign: "left", color: "var(--text-muted)", fontWeight: 600, fontSize: 13 }}>{h}</th>)}</tr></thead>
                            <tbody>
                              {comparisonResult.faltantes.map(o => (
                                <tr key={o.id} style={{ borderBottom: "1px solid var(--bg-surface)" }}>
                                  <td style={{ padding: "10px 12px" }}><span style={{ background: "rgba(239,83,80,0.15)", color: "#EF5350", fontWeight: 800, padding: "2px 8px", borderRadius: 6 }}>{shownOrderNum(o.order_number)||"—"}</span></td>
                                  <td style={{ padding: "10px 12px", fontWeight: 600 }}>{o.client_name}</td>
                                  <td style={{ padding: "10px 12px", color: "var(--text-muted)" }}>{o.date}</td>
                                  <td style={{ padding: "10px 12px" }}><span style={{ background: STATUS_LABELS[o.status]?.color+"22", color: STATUS_LABELS[o.status]?.color, padding: "2px 8px", borderRadius: 20, fontSize: 13, fontWeight: 600 }}>{STATUS_LABELS[o.status]?.label}</span></td>
                                  <td style={{ padding: "10px 12px", fontWeight: 700, color: "#66BB6A" }}>${Math.round(Number(o.price)).toLocaleString()}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                    }
                  </div>

                  <div style={{ ...card }}>
                    <h3 style={{ margin: "0 0 4px", fontSize: 17, color: "var(--warning-text)" }}>⚠️ Escaneadas pero no coinciden con lo pendiente</h3>
                    <p style={{ margin: "0 0 14px", fontSize: 14, color: "var(--text-muted)" }}>Encontraste físicamente esta prenda, pero el sistema no la tiene como pendiente — revisa por qué.</p>
                    {comparisonResult.noEsperadas.length === 0
                      ? <p style={{ color: "#66BB6A", fontSize: 15 }}>✅ Ninguna — todo lo escaneado coincide con lo pendiente.</p>
                      : <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {comparisonResult.noEsperadas.map((x,i) => (
                            <div key={i} style={{ background: "var(--bg-app)", borderRadius: 8, padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <span style={{ background: "rgba(255,213,79,0.15)", color: "var(--warning-text)", fontWeight: 800, padding: "2px 8px", borderRadius: 6 }}>{x.code}</span>
                              <span style={{ fontSize: 14, color: "var(--text-muted)" }}>
                                {!x.order ? "No existe esa orden en el sistema (revisa el número)" : `Ya está marcada como Entregada el ${x.order.delivered_at||"—"} por ${x.order.delivered_by||"—"}`}
                              </span>
                            </div>
                          ))}
                        </div>
                    }
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CONFIG */}
          {tab === "config" && (
            <div>
              <h2 style={{ margin: "0 0 24px", fontSize: 25, fontWeight: 800 }}>⚙️ Configuración</h2>

              {/* WHATSAPP MODE */}
              <div style={{ ...card, marginBottom: 20, border: "1px solid rgba(37,211,102,0.3)" }}>
                <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#25D366" }}>📱 Envío de WhatsApp en este computador</h3>
                <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>Este ajuste se guarda solo en este equipo (cada computador puede tener el suyo, no se comparte con los demás).</p>
                <div style={{ display: "flex", gap: 10 }}>
                  <label onClick={() => setWhatsappWebMode(false)} style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4, cursor: "pointer", background: !whatsappWebMode ? "rgba(37,211,102,0.12)" : "rgba(255,255,255,0.04)", border: `2px solid ${!whatsappWebMode ? "#25D366" : "var(--border)"}`, borderRadius: 10, padding: "12px 14px" }}>
                    <span style={{ fontWeight: 700, color: !whatsappWebMode ? "#25D366" : "var(--text-muted)" }}>🖥️ App de Escritorio</span>
                    <span style={{ fontSize: 14, color: "var(--text-muted)" }}>Para computadores donde SÍ está instalada la app de WhatsApp.</span>
                  </label>
                  <label onClick={() => setWhatsappWebMode(true)} style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4, cursor: "pointer", background: whatsappWebMode ? "rgba(37,211,102,0.12)" : "rgba(255,255,255,0.04)", border: `2px solid ${whatsappWebMode ? "#25D366" : "var(--border)"}`, borderRadius: 10, padding: "12px 14px" }}>
                    <span style={{ fontWeight: 700, color: whatsappWebMode ? "#25D366" : "var(--text-muted)" }}>🌐 WhatsApp Web</span>
                    <span style={{ fontSize: 14, color: "var(--text-muted)" }}>Para computadores donde NO se puede instalar la app (como este de la lavandería).</span>
                  </label>
                </div>
              </div>

              {/* AUTO LOGOUT ADMIN */}
              {isAdmin && (
                <div style={{ ...card, marginBottom: 20, border: "1px solid rgba(239,83,80,0.3)" }}>
                  <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#EF5350" }}>🔒 Cierre automático de sesión (Admin)</h3>
                  <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>Si tu sesión de Administrador queda abierta después de esta hora, se cierra sola una vez al día. No afecta a los empleados.</p>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <input type="time" value={adminAutoLogoutTime} onChange={async e => { const newVal = e.target.value; const ok = await checkClave("cambiar la hora de cierre automático"); if (ok) setAdminAutoLogoutTime(newVal); }} style={{ ...inp, colorScheme: "dark", width: 140, fontSize: 17, fontWeight: 700 }} />
                    <span style={{ fontSize: 14, color: "var(--text-muted)" }}>Se revisa cada minuto mientras tengas la app abierta.</span>
                  </div>
                </div>
              )}

              {/* INFO DEL NEGOCIO */}
              <div style={{ ...card, marginBottom: 20, border: "1px solid rgba(79,195,247,0.3)" }}>
                <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#4FC3F7" }}>🏪 Información del Negocio</h3>
                <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>Estos datos aparecen en el recibo y en la app</p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 12 }}>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>NOMBRE DEL NEGOCIO</label>
                    <input style={{ ...inp, borderColor: "rgba(79,195,247,0.3)" }} value={negocioNombre} onChange={e => setNegocioNombre(e.target.value)} placeholder="Ej: Lavanderías Shaddai" />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>TELÉFONO</label>
                    <input style={{ ...inp }} value={negocioTelefono} onChange={e => setNegocioTelefono(e.target.value)} placeholder="Ej: 3105604421" />
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>CÓDIGO DE PAÍS (WhatsApp)</label>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <span style={{ color: "var(--text-muted)", fontSize: 15 }}>+</span>
                      <input style={{ ...inp }} value={negocioPais} onChange={e => setNegocioPais(e.target.value.replace(/[^0-9]/g,""))} placeholder="57" maxLength={4} />
                    </div>
                    <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 4 }}>Colombia = 57, México = 52, Venezuela = 58</div>
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>🖨️ NOMBRE DE LA IMPRESORA (QZ Tray)</label>
                    <input style={{ ...inp, borderColor: "rgba(79,195,247,0.3)" }} value={nombreImpresora} onChange={e => setNombreImpresora(e.target.value)} placeholder="Ej: BIXOLON SRP-330II" />
                    <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 4 }}>Debe coincidir exactamente con el nombre en Windows → Dispositivos e impresoras</div>
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>↔️ ANCHO DEL RECIBO (caracteres por línea)</label>
                    <input type="number" min={28} max={64} style={{ ...inp, borderColor: "rgba(79,195,247,0.3)" }} value={anchoRecibo} onChange={e => { const v = Number(e.target.value)||42; setAnchoRecibo(v); try { localStorage.setItem("anchoRecibo", String(v)); } catch {} }} />
                    <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 4 }}>Bixolon SRP-330II ≈ 42 · SAT Q22 y otras de 80mm estándar ≈ 48. Si el recibo sale corrido hacia la izquierda o se corta, ajusta este número e imprime una de prueba.</div>
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>🔢 TAMAÑO DEL NÚMERO DE ORDEN (1 a 8)</label>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                      <button onClick={() => { const v = Math.max(1, numeroOrdenTamano-1); setNumeroOrdenTamano(v); try { localStorage.setItem("numeroOrdenTamano", String(v)); } catch {} }} disabled={numeroOrdenTamano<=1} style={{ ...btn, width:36,height:36,padding:0,fontSize:18,fontWeight:800,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",opacity:numeroOrdenTamano<=1?0.4:1 }}>−</button>
                      <span style={{ fontSize:20,fontWeight:800,color:"#4FC3F7",minWidth:28,textAlign:"center" }}>{numeroOrdenTamano}</span>
                      <button onClick={() => { const v = Math.min(8, numeroOrdenTamano+1); setNumeroOrdenTamano(v); try { localStorage.setItem("numeroOrdenTamano", String(v)); } catch {} }} disabled={numeroOrdenTamano>=8} style={{ ...btn, width:36,height:36,padding:0,fontSize:18,fontWeight:800,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",opacity:numeroOrdenTamano>=8?0.4:1 }}>+</button>
                      <span style={{ fontSize:13,color:"var(--text-dim)" }}>imprime una prueba después de cada cambio</span>
                    </div>
                    <label onClick={() => { const v = !numeroOrdenCuadro; setNumeroOrdenCuadro(v); try { localStorage.setItem("numeroOrdenCuadro", String(v)); } catch {} }} style={{ display:"flex",alignItems:"center",gap:8,cursor:"pointer",background:numeroOrdenCuadro?"rgba(79,195,247,0.1)":"rgba(255,255,255,0.04)",border:`1px solid ${numeroOrdenCuadro?"#4FC3F7":"var(--border)"}`,borderRadius:8,padding:"8px 12px" }}>
                      <input type="checkbox" checked={numeroOrdenCuadro} readOnly style={{ width:16,height:16,accentColor:"#4FC3F7" }} />
                      <span style={{ fontSize:14,color:numeroOrdenCuadro?"#4FC3F7":"var(--text-muted)" }}>Encerrarlo en un cuadro de asteriscos</span>
                    </label>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginTop: 14, marginBottom: 4 }}>🧺 TAMAÑO DEL NÚMERO EN LA COPIA QUE SE QUEDA EN LA LAVANDERÍA (1 a 8, "=" igual que la del cliente)</label>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                      <button onClick={() => { const v = Math.max(0, numeroOrdenTamanoLab-1); setNumeroOrdenTamanoLab(v); try { localStorage.setItem("numeroOrdenTamanoLab", String(v)); } catch {} }} disabled={numeroOrdenTamanoLab<=0} style={{ ...btn, width:36,height:36,padding:0,fontSize:18,fontWeight:800,background:"rgba(255,138,101,0.15)",color:"#FF8A65",opacity:numeroOrdenTamanoLab<=0?0.4:1 }}>−</button>
                      <span style={{ fontSize:20,fontWeight:800,color:"#FF8A65",minWidth:28,textAlign:"center" }}>{numeroOrdenTamanoLab || "="}</span>
                      <button onClick={() => { const v = Math.min(8, numeroOrdenTamanoLab+1); setNumeroOrdenTamanoLab(v); try { localStorage.setItem("numeroOrdenTamanoLab", String(v)); } catch {} }} disabled={numeroOrdenTamanoLab>=8} style={{ ...btn, width:36,height:36,padding:0,fontSize:18,fontWeight:800,background:"rgba(255,138,101,0.15)",color:"#FF8A65",opacity:numeroOrdenTamanoLab>=8?0.4:1 }}>+</button>
                      <span style={{ fontSize:13,color:"var(--text-dim)" }}>aplica a la 2ª copia al crear la orden (la 1ª es la del cliente)</span>
                    </div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginTop: 14, marginBottom: 6 }}>⌨️ ORDEN DE LOS CAMPOS AL DIGITAR LAS PRENDAS (Nueva orden)</label>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
                      {[{v:false,t:"Prenda → Cant. → Precio → Colores"},{v:true,t:"Cant. → Prenda → Color → Valor"}].map(o => (
                        <label key={String(o.v)} onClick={() => { setOrdenCantPrimero(o.v); try { localStorage.setItem("ordenCantPrimero", String(o.v)); } catch {} }} style={{ display:"flex",alignItems:"center",gap:8,cursor:"pointer",background:ordenCantPrimero===o.v?"rgba(79,195,247,0.1)":"rgba(255,255,255,0.04)",border:`1px solid ${ordenCantPrimero===o.v?"#4FC3F7":"var(--border)"}`,borderRadius:8,padding:"8px 12px" }}>
                          <input type="radio" checked={ordenCantPrimero===o.v} readOnly style={{ accentColor:"#4FC3F7" }} />
                          <span style={{ fontSize:14,color:ordenCantPrimero===o.v?"#4FC3F7":"var(--text-muted)" }}>{o.t}</span>
                        </label>
                      ))}
                    </div>
                    <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 4 }}>Este ajuste es solo de este computador — puedes dejarlo distinto en cada impresora. Si el número no cabe en el ancho del papel, baja el tamaño.</div>
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>👤 TAMAÑO DE NOMBRE Y TELÉFONO (1 a 8)</label>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <button onClick={() => { const v = Math.max(1, nombreTelTamano-1); setNombreTelTamano(v); try { localStorage.setItem("nombreTelTamano", String(v)); } catch {} }} disabled={nombreTelTamano<=1} style={{ ...btn, width:36,height:36,padding:0,fontSize:18,fontWeight:800,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",opacity:nombreTelTamano<=1?0.4:1 }}>−</button>
                      <span style={{ fontSize:20,fontWeight:800,color:"#4FC3F7",minWidth:28,textAlign:"center" }}>{nombreTelTamano}</span>
                      <button onClick={() => { const v = Math.min(8, nombreTelTamano+1); setNombreTelTamano(v); try { localStorage.setItem("nombreTelTamano", String(v)); } catch {} }} disabled={nombreTelTamano>=8} style={{ ...btn, width:36,height:36,padding:0,fontSize:18,fontWeight:800,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",opacity:nombreTelTamano>=8?0.4:1 }}>+</button>
                    </div>
                    <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 4 }}>En 1 queda como siempre (en la misma línea de la etiqueta). De 2 en adelante, el nombre y el teléfono pasan a su propia línea debajo, para no desalinear el recibo. Ajuste solo de este computador.</div>
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>DIRECCIÓN</label>
                    <input style={{ ...inp }} value={negocioDireccion} onChange={e => setNegocioDireccion(e.target.value)} placeholder="Ej: Carrera 113 # 75-56" />
                  </div>
                </div>
                <div style={{ gridColumn: "span 2", marginTop: 4 }}>
                  <label style={{ fontSize: 13, color: "var(--text-muted)", display: "block", marginBottom: 8 }}>LOGO DEL NEGOCIO</label>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    {negocioLogo
                      ? <img src={negocioLogo} alt="logo" style={{ width: 64, height: 64, borderRadius: 10, objectFit: "cover", border: "1px solid var(--border)" }} />
                      : <div style={{ width: 64, height: 64, borderRadius: 10, background: "var(--bg-app)", border: "2px dashed var(--border)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28 }}>🫧</div>}
                    <div style={{ flex: 1 }}>
                      <input type="file" accept="image/*" onChange={e => {
                        const file = e.target.files[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = ev => {
                          setNegocioLogo(ev.target.result);
                          try { localStorage.setItem("negocioLogo", ev.target.result); } catch {}
                          saveConfig("negocioLogo", ev.target.result);
                        };
                        reader.readAsDataURL(file);
                      }} style={{ display: "none" }} id="logoInput" />
                      <label htmlFor="logoInput" style={{ ...btn, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", border: "1px solid rgba(79,195,247,0.3)", cursor: "pointer", display: "inline-block", fontSize: 14, padding: "8px 14px" }}>
                        📁 Subir logo
                      </label>
                      {negocioLogo && <button onClick={() => { setNegocioLogo(""); try { localStorage.removeItem("negocioLogo"); } catch {} saveConfig("negocioLogo", ""); }} style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", fontSize: 14, padding: "8px 14px", marginLeft: 8 }}>🗑 Quitar</button>}
                      <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 6 }}>PNG, JPG. Recomendado: cuadrado 200x200px</div>
                    </div>
                  </div>
                  <div style={{ marginTop: 12 }}>
                    <label onClick={() => { setLogoEnRecibo(!logoEnRecibo); try { localStorage.setItem("logoEnRecibo", String(!logoEnRecibo)); } catch {} }} style={{ display:"flex",alignItems:"center",gap:8,cursor:"pointer",background:logoEnRecibo?"rgba(79,195,247,0.08)":"rgba(255,255,255,0.03)",border:`1px solid ${logoEnRecibo?"rgba(79,195,247,0.3)":"var(--border)"}`,borderRadius:8,padding:"8px 12px" }}>
                      <input type="checkbox" checked={logoEnRecibo} onChange={() => {}} style={{ accentColor:"#4FC3F7" }} />
                      <span style={{ fontSize: 14, color: logoEnRecibo ? "#4FC3F7" : "var(--text-muted)" }}>Mostrar logo en el recibo impreso</span>
                    </label>
                  </div>
                </div>
                <button onClick={async () => {
                  const ok = await checkClave("guardar");
                  if (!ok) return;
                  try { localStorage.setItem("negocioNombre", negocioNombre); localStorage.setItem("negocioDireccion", negocioDireccion); localStorage.setItem("negocioTelefono", negocioTelefono); localStorage.setItem("negocioPais", negocioPais); localStorage.setItem("nombreImpresora", nombreImpresora); } catch {}
                  saveConfig("negocioNombre", negocioNombre);
                  saveConfig("negocioDireccion", negocioDireccion);
                  saveConfig("negocioTelefono", negocioTelefono);
                  saveConfig("negocioPais", negocioPais);
                  alert("✅ Información guardada");
                }} style={{ ...btn, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", marginTop: 14, width: "100%" }}>
                  💾 Guardar información
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 20 }}>
                <div style={card}>
                  <h3 style={{ margin: "0 0 16px", fontSize: 18, color: "#4FC3F7" }}>👕 Tipos de Prenda</h3>
                  <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                    <input style={{ ...inp, flex: 1 }} placeholder="Nueva prenda..." value={newGarment} onChange={e => setNewGarment(e.target.value)} onKeyDown={e => { if(e.key==="Enter"&&newGarment.trim()){saveGarmentTypes([...garmentTypes,newGarment.trim()]);setNewGarment("");} }} />
                    <button onClick={() => { if(newGarment.trim()){saveGarmentTypes([...garmentTypes,newGarment.trim()]);setNewGarment("");} }} style={{ ...btn, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", padding: "10px 16px" }}>+ Agregar</button>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 350, overflowY: "auto" }}>
                    {garmentTypes.map((g,i) => <div key={i} style={{ display:"flex",justifyContent:"space-between",alignItems:"center",background:"var(--bg-app)",borderRadius:8,padding:"8px 12px",gap:8 }}>
                      <span style={{ flex:1 }}>{GARMENT_ICONS[g]||"👕"} {g}</span>
                      <div style={{ display:"flex",alignItems:"center",gap:4 }}>
                        <span style={{ fontSize:12,color:"var(--text-muted)" }}>piezas:</span>
                        <input type="number" min={1} value={garmentPieces[g]||1} onChange={e => { const v = Math.max(1, Number(e.target.value)||1); saveGarmentPieces({ ...garmentPieces, [g]: v }); }} style={{ width:42,padding:"4px 6px",borderRadius:6,border:"1px solid var(--border)",background:"var(--bg-card)",color:"var(--warning-text)",fontSize:14,fontWeight:700,textAlign:"center" }} />
                      </div>
                      <div style={{ display:"flex",alignItems:"center",gap:4 }}>
                        <span style={{ fontSize:12,color:"var(--text-muted)" }}>días extra:</span>
                        <input type="number" min={0} value={garmentExtraDays[g]||0} onChange={e => { const v = Math.max(0, Number(e.target.value)||0); saveGarmentExtraDays({ ...garmentExtraDays, [g]: v }); }} style={{ width:42,padding:"4px 6px",borderRadius:6,border:"1px solid var(--border)",background:"var(--bg-card)",color:"#FF8A65",fontSize:14,fontWeight:700,textAlign:"center" }} />
                      </div>
                      <button onClick={() => { if(window.confirm(`¿Eliminar "${g}"?`))saveGarmentTypes(garmentTypes.filter((_,idx)=>idx!==i)); }} style={{ background:"rgba(239,83,80,0.15)",color:"#EF5350",border:"none",borderRadius:6,padding:"4px 8px",cursor:"pointer" }}>✕</button>
                    </div>)}
                  </div>
                  <div style={{ fontSize:13,color:"var(--text-dim)",marginTop:8 }}>"Piezas" = cuántas prendas físicas cuenta cada unidad (ej: Vestido de hombre = 2, uno normal = 1). Afecta el conteo del recibo, no el precio.<br/>"Días extra" = si esa prenda necesita más tiempo (ej: Tenis, Maletas, Cubrelechos), la fecha de entrega de la orden se ajusta sola al agregarla.</div>
                  <button onClick={() => { if(window.confirm("¿Restaurar lista por defecto?"))saveGarmentTypes(DEFAULT_GARMENT_TYPES); }} style={{ marginTop:12,width:"100%",padding:8,borderRadius:8,border:"1px solid var(--border)",background:"transparent",color:"var(--text-muted)",cursor:"pointer",fontSize:14 }}>🔄 Restaurar por defecto</button>
                </div>
                <div style={card}>
                  <h3 style={{ margin: "0 0 16px", fontSize: 18, color: "#C792EA" }}>🎨 Colores</h3>
                  <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                    <input style={{ ...inp, flex: 1 }} placeholder="Nuevo color..." value={newColor} onChange={e => setNewColor(e.target.value)} onKeyDown={e => { if(e.key==="Enter"&&newColor.trim()){saveColors([...colors,newColor.trim()]);setNewColor("");} }} />
                    <button onClick={() => { if(newColor.trim()){saveColors([...colors,newColor.trim()]);setNewColor("");} }} style={{ ...btn, background: "linear-gradient(135deg,#C792EA,#9B59B6)", color: "#fff", padding: "10px 16px" }}>+ Agregar</button>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 350, overflowY: "auto" }}>
                    {colors.map((c,i) => <div key={i} style={{ display:"flex",alignItems:"center",gap:4,background:"rgba(199,146,234,0.1)",border:"1px solid rgba(199,146,234,0.3)",borderRadius:20,padding:"4px 10px" }}>
                      <span style={{ fontSize:15,color:"#C792EA" }}>🎨 {c}</span>
                      <button onClick={() => { if(window.confirm(`¿Eliminar "${c}"?`))saveColors(colors.filter((_,idx)=>idx!==i)); }} style={{ background:"none",color:"#EF5350",border:"none",cursor:"pointer",fontSize:16,fontWeight:700,padding:"0 2px" }}>×</button>
                    </div>)}
                  </div>
                  <button onClick={() => { if(window.confirm("¿Restaurar colores por defecto?"))saveColors(DEFAULT_COLORS); }} style={{ marginTop:12,width:"100%",padding:8,borderRadius:8,border:"1px solid var(--border)",background:"transparent",color:"var(--text-muted)",cursor:"pointer",fontSize:14 }}>🔄 Restaurar por defecto</button>
                </div>
              </div>
              <div style={{ marginTop: 20, ...card }}>
                <h3 style={{ margin: "0 0 14px", fontSize: 18, color: "#FF8A65" }}>⚠️ Condiciones de prendas</h3>
                <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                  <input style={{ ...inp, flex: 1 }} placeholder="Nueva condición... ej: Quemado" value={newCondition} onChange={e => setNewCondition(e.target.value)} onKeyDown={e => { if(e.key==="Enter"&&newCondition.trim()){saveConditions([...conditions,newCondition.trim()]);setNewCondition("");} }} />
                  <button onClick={() => { if(newCondition.trim()){saveConditions([...conditions,newCondition.trim()]);setNewCondition("");} }} style={{ ...btn, background: "linear-gradient(135deg,#FF8A65,#E64A19)", color: "#fff", padding: "10px 16px" }}>+ Agregar</button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {conditions.map((c,i) => {
                    const colorsArr=["#FFD54F","#EF5350","#FF8A65","#C792EA","#4FC3F7","#66BB6A","#F06292","#FFB74D"];
                    const color=colorsArr[i%colorsArr.length];
                    const isDefault=["Decolorado","Percudido","Roto","Manchado"].includes(c);
                    return <div key={i} style={{ display:"flex",alignItems:"center",gap:6,background:color+"15",border:`1px solid ${color}40`,borderRadius:20,padding:"6px 12px" }}>
                      <span style={{ fontSize:15,color:color,fontWeight:600 }}>{c}</span>
                      {!isDefault&&<button onClick={()=>{if(window.confirm(`¿Eliminar "${c}"?`))saveConditions(conditions.filter((_,idx)=>idx!==i));}} style={{ background:"none",color:"#EF5350",border:"none",cursor:"pointer",fontSize:16,fontWeight:700,padding:"0 2px" }}>×</button>}
                      {isDefault&&<span style={{ fontSize:12,color:color,opacity:0.6 }}>●</span>}
                    </div>;
                  })}
                </div>
                <div style={{ fontSize:13,color:"var(--text-dim)",marginTop:10 }}>● Las condiciones base (Decolorado, Percudido, Roto, Manchado) no se pueden eliminar</div>
              </div>
              {/* MARCAS DE TENIS */}
              <div style={{ marginTop: 20, ...card }}>
                <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#4FC3F7" }}>👟 Marcas de Tenis</h3>
                <p style={{ margin: "0 0 14px", fontSize: 14, color: "var(--text-muted)" }}>Aparecen como botones para marcar de un clic cuando la prenda se llama "Tenis" (o cualquier tipo que incluya esa palabra), sin tener que escribir la marca.</p>
                <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                  <input style={{ ...inp, flex: 1 }} placeholder="Nueva marca... ej: Fila" value={newShoeBrand} onChange={e => setNewShoeBrand(e.target.value)} onKeyDown={e => { if(e.key==="Enter"&&newShoeBrand.trim()){saveShoeBrands([...shoeBrands,newShoeBrand.trim()]);setNewShoeBrand("");} }} />
                  <button onClick={() => { if(newShoeBrand.trim()){saveShoeBrands([...shoeBrands,newShoeBrand.trim()]);setNewShoeBrand("");} }} style={{ ...btn, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", padding: "10px 16px" }}>+ Agregar</button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {shoeBrands.map((b,i) => (
                    <div key={i} style={{ display:"flex",alignItems:"center",gap:6,background:"#4FC3F715",border:"1px solid #4FC3F740",borderRadius:20,padding:"6px 12px" }}>
                      <span style={{ fontSize:15,color:"#4FC3F7",fontWeight:600 }}>{b}</span>
                      <button onClick={()=>{if(window.confirm(`¿Eliminar "${b}"?`))saveShoeBrands(shoeBrands.filter((_,idx)=>idx!==i));}} style={{ background:"none",color:"#EF5350",border:"none",cursor:"pointer",fontSize:16,fontWeight:700,padding:"0 2px" }}>×</button>
                    </div>
                  ))}
                </div>
              </div>
              {/* SERVICIOS */}
              <div style={{ marginTop: 20, ...card }}>
                <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#C792EA" }}>🧺 Servicios</h3>
                <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>Personaliza los servicios que aparecen al crear una orden</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {services.map((sv, i) => (
                    <div key={sv.id} style={{ display:"flex",alignItems:"center",gap:10,background:"var(--bg-app)",borderRadius:10,padding:"10px 14px",border:`1px solid ${sv.color}33` }}>
                      <span style={{ fontSize:23 }}>{sv.icon}</span>
                      <div style={{ flex:1 }}>
                        <input value={sv.label} onChange={e => {
                          const updated = services.map((s,idx) => idx===i ? {...s, label: e.target.value} : s);
                          saveServices(updated);
                        }} style={{ ...inp, padding:"6px 10px", fontSize:15, width:"100%", borderColor: sv.color+"55" }} />
                      </div>
                      <div style={{ display:"flex",gap:6 }}>
                        {["💧","🔥","🎨","💨","✂️","👒","🧤","🌿"].map(ico => (
                          <button key={ico} onClick={() => { const updated=services.map((s,idx)=>idx===i?{...s,icon:ico}:s); saveServices(updated); }}
                            style={{ background:sv.icon===ico?"rgba(199,146,234,0.2)":"rgba(255,255,255,0.04)",border:`1px solid ${sv.icon===ico?"#C792EA":"var(--border)"}`,borderRadius:6,padding:"4px 6px",cursor:"pointer",fontSize:16 }}>{ico}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <button onClick={() => { if(window.confirm("¿Restaurar servicios por defecto?")) saveServices(DEFAULT_SERVICES); }} style={{ marginTop:12,width:"100%",padding:8,borderRadius:8,border:"1px solid var(--border)",background:"transparent",color:"var(--text-muted)",cursor:"pointer",fontSize:14 }}>🔄 Restaurar por defecto</button>
              </div>

              <div style={{ marginTop: 20, ...card }}>
                <h3 style={{ margin: "0 0 4px", fontSize: 18, color: "#66BB6A" }}>💰 Precios por defecto de prendas</h3>
                <p style={{ margin: "0 0 4px", fontSize: 15, color: "var(--text-muted)" }}>Selecciona un servicio y asigna el precio por prenda. Al crear una orden se llenará automáticamente.</p>
                <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--text-dim)" }}>El precio por servicio tiene prioridad sobre el precio general.</p>
                <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
                  {services.map(sv => (
                    <button key={sv.id} onClick={() => setConfigServiceTab(sv.id)} style={{ ...btn, background: configServiceTab===sv.id ? sv.color+"33" : "rgba(255,255,255,0.04)", color: configServiceTab===sv.id ? sv.color : "var(--text-muted)", border: `1.5px solid ${configServiceTab===sv.id ? sv.color : "var(--border)"}`, padding: "6px 14px", fontSize: 14 }}>
                      {sv.icon} {sv.label}
                    </button>
                  ))}
                  <button onClick={() => setConfigServiceTab("general")} style={{ ...btn, background: configServiceTab==="general" ? "rgba(102,187,106,0.2)" : "rgba(255,255,255,0.04)", color: configServiceTab==="general" ? "#66BB6A" : "var(--text-muted)", border: `1.5px solid ${configServiceTab==="general" ? "#66BB6A" : "var(--border)"}`, padding: "6px 14px", fontSize: 14 }}>
                    🏷️ General
                  </button>
                </div>
                {configServiceTab === "general" ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 10 }}>
                    {garmentTypes.map(g => <div key={g} style={{ display:"flex",alignItems:"center",gap:8,background:"var(--bg-app)",borderRadius:8,padding:"8px 12px" }}>
                      <span style={{ fontSize:15,flex:1 }}>{GARMENT_ICONS[g]||"👕"} {g}</span>
                      <input type="number" placeholder="Precio" value={precioDefaults[g]||""} onChange={e => { const val=e.target.value; const updated={...precioDefaults,[g]:val?Number(val):undefined}; if(!val)delete updated[g]; setPrecioDefaults(updated); try{localStorage.setItem("precioDefaults",JSON.stringify(updated));}catch{} saveConfigDebounced("precioDefaults", updated); }} style={{ width:90,padding:"4px 8px",borderRadius:6,border:"1px solid var(--border)",background:"var(--bg-card)",color:"#66BB6A",fontSize:15,fontWeight:700,textAlign:"right" }} />
                    </div>)}
                  </div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 10 }}>
                    {garmentTypes.map(g => {
                      const val = precioByService[configServiceTab]?.[g] || "";
                      return <div key={g} style={{ display:"flex",alignItems:"center",gap:8,background:"var(--bg-app)",borderRadius:8,padding:"8px 12px" }}>
                        <span style={{ fontSize:15,flex:1 }}>{GARMENT_ICONS[g]||"👕"} {g}</span>
                        <input type="number" placeholder={precioDefaults[g]||"Precio"} value={val} onChange={e => {
                          const newVal = e.target.value;
                          const updated = { ...precioByService, [configServiceTab]: { ...(precioByService[configServiceTab]||{}), [g]: newVal ? Number(newVal) : undefined } };
                          if (!newVal) delete updated[configServiceTab][g];
                          setPrecioByService(updated);
                          try { localStorage.setItem("precioByService", JSON.stringify(updated)); } catch {}
                          saveConfigDebounced("precioByService", updated);
                        }} style={{ width:90,padding:"4px 8px",borderRadius:6,border:"1px solid var(--border)",background:"var(--bg-card)",color:"#66BB6A",fontSize:15,fontWeight:700,textAlign:"right" }} />
                      </div>;
                    })}
                  </div>
                )}
              </div>
              <div style={{ marginTop: 20, ...card }}>
                <h3 style={{ margin: "0 0 20px", fontSize: 18, color: "var(--warning-text)" }}>👥 Usuarios y Turnos</h3>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 20 }}>
                  <div>
                    <h4 style={{ margin: "0 0 12px", fontSize: 15, color: "var(--text-muted)", fontWeight: 600 }}>USUARIOS REGISTRADOS</h4>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {employees.map(e => <div key={e.id} style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",border:`1px solid ${e.id===user.id?"#4FC3F7":"var(--bg-surface)"}` }}>
                        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                          <div>
                            <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:4 }}>
                              <span style={{ fontWeight:700,fontSize:17 }}>{e.name}</span>
                              {e.id===user.id&&<span style={{ fontSize:12,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",padding:"1px 7px",borderRadius:10 }}>Tú</span>}
                            </div>
                            <div style={{ display:"flex",gap:8 }}>
                              <span style={{ fontSize:13,background:e.role==="admin"?"rgba(255,213,79,0.15)":"rgba(255,255,255,0.05)",color:e.role==="admin"?"var(--warning-text)":"var(--text-muted)",padding:"2px 8px",borderRadius:10 }}>{e.role==="admin"?"👑 Admin":"👤 Empleado"}</span>
                              <span style={{ fontSize:13,background:"rgba(102,187,106,0.1)",color:"#66BB6A",padding:"2px 8px",borderRadius:10 }}>🕐 {e.turno||"mañana"}</span>
                            </div>
                          </div>
                          <div style={{ display:"flex",gap:6 }}>
                            <button onClick={()=>setEditingEmployee({...e})} title="Editar" style={{ ...btn,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",padding:"5px 10px",fontSize:14 }}>✏️</button>
                            {e.id!==user.id&&<button onClick={()=>deleteEmployee(e.id)} title="Eliminar" title="Eliminar" style={{ ...btn,background:"rgba(239,83,80,0.15)",color:"#EF5350",padding:"5px 10px",fontSize:14 }}>🗑</button>}
                          </div>
                        </div>
                      </div>)}
                    </div>
                  </div>
                  <div>
                    <h4 style={{ margin: "0 0 12px", fontSize: 15, color: "var(--text-muted)", fontWeight: 600 }}>NUEVO USUARIO</h4>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <div><label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOMBRE</label><input style={inp} placeholder="Nombre del empleado" value={newEmployee.name} onChange={e=>setNewEmployee(p=>({...p,name:e.target.value}))} /></div>
                      <div><label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>PIN (4-6 dígitos)</label><input style={inp} type="password" placeholder="••••" maxLength={6} value={newEmployee.pin} onChange={e=>setNewEmployee(p=>({...p,pin:e.target.value}))} /></div>
                      <div><label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>ROL</label><select style={inp} value={newEmployee.role} onChange={e=>setNewEmployee(p=>({...p,role:e.target.value}))}><option value="employee" style={{ background:"#1a1a2e",color:"#fff" }}>👤 Empleado</option><option value="admin" style={{ background:"#1a1a2e",color:"#fff" }}>👑 Administrador</option></select></div>
                      <div><label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TURNO</label><select style={inp} value={newEmployee.turno} onChange={e=>setNewEmployee(p=>({...p,turno:e.target.value}))}><option value="mañana" style={{ background:"#1a1a2e",color:"#fff" }}>🌅 Mañana</option><option value="tarde" style={{ background:"#1a1a2e",color:"#fff" }}>🌆 Tarde</option><option value="noche" style={{ background:"#1a1a2e",color:"#fff" }}>🌙 Noche</option><option value="completo" style={{ background:"#1a1a2e",color:"#fff" }}>⏰ Día completo</option></select></div>
                      <button onClick={addEmployee} disabled={!newEmployee.name||!newEmployee.pin} style={{ ...btn,background:"linear-gradient(135deg,#FFD54F,#F57F17)",color:"#000",padding:12,fontWeight:800,opacity:!newEmployee.name||!newEmployee.pin?0.5:1 }}>+ Crear Usuario</button>
                    </div>
                  </div>
                </div>
              </div>
              <div style={{ marginTop: 20, ...card }}>
                <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#4FC3F7" }}>🖨️ Texto del Recibo</h3>
                <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>Personaliza los textos que aparecen en el recibo impreso</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div>
                    <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 6, fontWeight: 600 }}>MENSAJES DE WHATSAPP 📱 (varios, para no repetir el mismo texto)</label>
                    <p style={{ fontSize: 13, color: "var(--text-dim)", marginBottom: 8 }}>Usa <strong style={{color:"#25D366"}}>{"{nombre}"}</strong> para el nombre del cliente, <strong style={{color:"#25D366"}}>{"{orden}"}</strong> para el número de orden, y <strong style={{color:"#25D366"}}>{"{negocio}"}</strong> para el nombre del negocio (el que pusiste en Información del Negocio). Cada vez que envíes, la app escoge uno al azar de esta lista — así WhatsApp no ve el mismo texto repetido y hay menos riesgo de que bloquee tu cuenta.</p>
                    <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                      {waMensajes.map((m, i) => (
                        <div key={i} style={{ display:"flex", gap:8, alignItems:"flex-start" }}>
                          <span style={{ fontSize:13, color:"var(--text-dim)", padding:"10px 0", minWidth:18 }}>{i+1}.</span>
                          <textarea value={m} onChange={e => setWaMensajes(prev => prev.map((x,idx)=>idx===i?e.target.value:x))} style={{ ...inp, height: 70, resize: "vertical", fontSize: 14, lineHeight: 1.5, borderColor: "rgba(37,211,102,0.3)", flex:1 }} />
                          {waMensajes.length > 1 && <button onClick={() => setWaMensajes(prev => prev.filter((_,idx)=>idx!==i))} title="Quitar esta variante" style={{ background:"rgba(239,83,80,0.15)", color:"#EF5350", border:"none", borderRadius:8, padding:"8px 10px", cursor:"pointer", fontSize:14 }}>🗑</button>}
                        </div>
                      ))}
                    </div>
                    <div style={{ display:"flex", gap:8, marginTop:10 }}>
                      <button onClick={() => setWaMensajes(prev => [...prev, "Hola {nombre}, su orden {orden} ya está lista para retirar. ¡Gracias por su preferencia!"])} style={{ ...btn, background: "rgba(255,255,255,0.05)", color: "var(--text-muted)", padding: "8px 16px", fontSize: 14 }}>+ Agregar variante</button>
                      <button onClick={async()=>{const ok=await checkClave("guardar");if(!ok)return;try{localStorage.setItem("waMensajes",JSON.stringify(waMensajes));}catch{}alert("✅ Mensajes guardados");}} style={{ ...btn, background: "rgba(37,211,102,0.15)", color: "#25D366", border: "1px solid rgba(37,211,102,0.3)", padding: "8px 16px", fontSize: 14 }}>💾 Guardar mensajes</button>
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 6, fontWeight: 600 }}>SUBTÍTULO (debajo de la dirección)</label>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input style={{ ...inp, flex: 1 }} value={reciboSubtitulo} onChange={e => setReciboSubtitulo(e.target.value)} placeholder="Ej: PRENDAS EL DIA INDICADO DESPUES DE LAS 5" />
                      <button onClick={async()=>{const ok=await checkClave("guardar");if(!ok)return;try{localStorage.setItem("reciboSubtitulo",reciboSubtitulo);}catch{}alert("✅ Guardado");}} style={{ ...btn, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", padding: "10px 16px", whiteSpace: "nowrap" }}>Guardar</button>
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 6, fontWeight: 600 }}>TEXTO LEGAL (al final del recibo)</label>
                    <textarea value={reciboLegal} onChange={e => setReciboLegal(e.target.value)} style={{ ...inp, height: 120, resize: "vertical", fontSize: 14, lineHeight: 1.5 }} />
                    <button onClick={async()=>{const ok=await checkClave("guardar");if(!ok)return;try{localStorage.setItem("reciboLegal",reciboLegal);}catch{}alert("✅ Guardado");}} style={{ ...btn, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", padding: "10px 16px", marginTop: 8, width: "100%" }}>💾 Guardar texto legal</button>
                  </div>
                  <div>
                    <label style={{ fontSize: 14, color: "var(--text-muted)", display: "block", marginBottom: 6, fontWeight: 600 }}>🎉 MENSAJE DE TEMPORADA (mitad del recibo)</label>
                    <p style={{ fontSize: 13, color: "var(--text-dim)", marginBottom: 8 }}>Para saludos de fechas especiales — Amor y Amistad, Navidad, Día de la Madre, etc. Aparece en los tres tipos de recibo (impreso, pantalla y WhatsApp).</p>
                    <input style={{ ...inp, borderColor: "rgba(255,138,101,0.3)" }} placeholder="Ej: ¡Feliz Día del Amor y la Amistad!" value={mensajeTemporada} onChange={e => setMensajeTemporada(e.target.value)} />
                    <div style={{ display:"flex", gap:8, marginTop:10, flexWrap:"wrap", alignItems:"center" }}>
                      <span style={{ fontSize:13, color:"var(--text-dim)" }}>TAMAÑO:</span>
                      {[{v:"normal",l:"Normal"},{v:"grande",l:"Grande"},{v:"muy_grande",l:"Muy grande"}].map(opt => (
                        <label key={opt.v} onClick={() => setMensajeTemporadaTamano(opt.v)} style={{ cursor:"pointer",fontSize:13,fontWeight:600,padding:"6px 12px",borderRadius:20,background:mensajeTemporadaTamano===opt.v?"rgba(255,138,101,0.2)":"rgba(255,255,255,0.04)",border:`1.5px solid ${mensajeTemporadaTamano===opt.v?"#FF8A65":"var(--border)"}`,color:mensajeTemporadaTamano===opt.v?"#FF8A65":"var(--text-muted)" }}>{opt.l}</label>
                      ))}
                      <label onClick={() => setMensajeTemporadaNegrita(!mensajeTemporadaNegrita)} style={{ cursor:"pointer",fontSize:13,fontWeight:mensajeTemporadaNegrita?800:400,padding:"6px 12px",borderRadius:20,background:mensajeTemporadaNegrita?"rgba(255,138,101,0.2)":"rgba(255,255,255,0.04)",border:`1.5px solid ${mensajeTemporadaNegrita?"#FF8A65":"var(--border)"}`,color:mensajeTemporadaNegrita?"#FF8A65":"var(--text-muted)",marginLeft:8 }}>N Negrita</label>
                    </div>
                    <div style={{ display:"flex", gap:8, marginTop:8, flexWrap:"wrap", alignItems:"center" }}>
                      <span style={{ fontSize:13, color:"var(--text-dim)" }}>DECORACIÓN:</span>
                      {Object.entries(MENSAJE_DECORACIONES).map(([key, deco]) => (
                        <label key={key} onClick={() => setMensajeTemporadaDecoracion(key)} style={{ cursor:"pointer",fontSize:13,fontWeight:600,padding:"6px 12px",borderRadius:20,background:mensajeTemporadaDecoracion===key?"rgba(255,138,101,0.2)":"rgba(255,255,255,0.04)",border:`1.5px solid ${mensajeTemporadaDecoracion===key?"#FF8A65":"var(--border)"}`,color:mensajeTemporadaDecoracion===key?"#FF8A65":"var(--text-muted)" }}>{deco.label}</label>
                      ))}
                    </div>
                    <p style={{ fontSize:12, color:"var(--text-dim)", marginTop:6 }}>En el recibo impreso, la decoración se dibuja con un marco de asteriscos (los emojis no siempre se ven bien en impresoras térmicas).</p>
                    <div style={{ marginTop:10, padding:"14px", background:"var(--bg-app)", borderRadius:8, textAlign:"center", fontSize: mensajeTemporadaTamano==="muy_grande"?22:mensajeTemporadaTamano==="grande"?17:13, fontWeight: mensajeTemporadaNegrita?700:400, border:"2px dashed var(--border)" }}>
                      {MENSAJE_DECORACIONES[mensajeTemporadaDecoracion]?.emoji} {mensajeTemporada || "Vista previa del mensaje..."} {MENSAJE_DECORACIONES[mensajeTemporadaDecoracion]?.emoji}
                    </div>
                    <label onClick={() => setMostrarMensajeTemporada(!mostrarMensajeTemporada)} style={{ display:"flex",alignItems:"center",gap:8,cursor:"pointer",marginTop:10,background:mostrarMensajeTemporada?"rgba(255,138,101,0.1)":"rgba(255,255,255,0.04)",border:`1px solid ${mostrarMensajeTemporada?"#FF8A65":"var(--border)"}`,borderRadius:8,padding:"10px 14px" }}>
                      <input type="checkbox" checked={mostrarMensajeTemporada} onChange={e=>setMostrarMensajeTemporada(e.target.checked)} style={{ width:16,height:16,accentColor:"#FF8A65" }} />
                      <span style={{ fontSize:15,color:mostrarMensajeTemporada?"#FF8A65":"var(--text-muted)" }}>Mostrar este mensaje en los recibos</span>
                    </label>
                    <button onClick={async()=>{const ok=await checkClave("guardar");if(!ok)return;try{localStorage.setItem("mensajeTemporada",mensajeTemporada);localStorage.setItem("mostrarMensajeTemporada",String(mostrarMensajeTemporada));localStorage.setItem("mensajeTemporadaTamano",mensajeTemporadaTamano);localStorage.setItem("mensajeTemporadaNegrita",String(mensajeTemporadaNegrita));localStorage.setItem("mensajeTemporadaDecoracion",mensajeTemporadaDecoracion);}catch{}alert("✅ Guardado");}} style={{ ...btn, background: "linear-gradient(135deg,#FF8A65,#E64A19)", color: "#fff", padding: "10px 16px", marginTop: 10, width: "100%" }}>💾 Guardar mensaje de temporada</button>
                  </div>
                </div>
              </div>
              <div style={{ marginTop: 20, ...card }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <h3 style={{ margin: "0 0 4px", fontSize: 18, color: "var(--warning-text)" }}>🔑 Clave de Administrador</h3>
                    <p style={{ margin: 0, fontSize: 15, color: "var(--text-muted)" }}>Cambia la clave que protege las acciones importantes</p>
                  </div>
                  <button onClick={() => setShowCambiarClave(!showCambiarClave)} style={{ ...btn, background: showCambiarClave?"rgba(255,213,79,0.2)":"rgba(255,255,255,0.05)", color: "var(--warning-text)", border: "1px solid rgba(255,213,79,0.3)", padding: "8px 16px", fontSize: 14 }}>
                    {showCambiarClave ? "✕ Cancelar" : "🔑 Cambiar clave"}
                  </button>
                </div>
                {showCambiarClave && (
                  <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
                    <div><label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>CLAVE ACTUAL</label><input type="password" style={{ ...inp, maxWidth: 300 }} placeholder="••••" value={claveActual} onChange={e=>setClaveActual(e.target.value)} /></div>
                    <div><label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NUEVA CLAVE</label><input type="password" style={{ ...inp, maxWidth: 300 }} placeholder="••••" value={claveNueva} onChange={e=>setClaveNueva(e.target.value)} /></div>
                    <div><label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>CONFIRMAR NUEVA CLAVE</label><input type="password" style={{ ...inp, maxWidth: 300 }} placeholder="••••" value={claveConfirm} onChange={e=>setClaveConfirm(e.target.value)} /></div>
                    <button onClick={async()=>{
                      if(claveNueva.length<4){alert("❌ La nueva clave debe tener al menos 4 caracteres");return;}
                      if(claveNueva!==claveConfirm){alert("❌ Las claves nuevas no coinciden");return;}
                      const claveDB=await getClave();
                      if(claveActual!==claveDB){alert("❌ La clave actual es incorrecta");return;}
                      await db.setConfig("admin_clave", claveNueva);
                      setClaveActual("");setClaveNueva("");setClaveConfirm("");setShowCambiarClave(false);
                      alert("✅ Clave cambiada correctamente");
                    }} style={{ ...btn, background: "linear-gradient(135deg,#FFD54F,#F57F17)", color: "#000", padding: 12, fontWeight: 800, maxWidth: 300 }}>💾 Guardar nueva clave</button>
                  </div>
                )}
              </div>
              {isAdmin && (
                <div style={{ marginTop: 20, ...card, border: "1px solid rgba(79,195,247,0.4)" }}>
                  <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#4FC3F7" }}>🗂 Orden Manual / Histórica</h3>
                  <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>Para casos especiales: un recibo viejo que se escapó de la migración, un cliente que llega con un ticket del sistema anterior, etc. Escribes tú el número de recibo y la fecha real — no se genera automático.</p>
                  <button onClick={() => { setShowManualOrder(true); setTimeout(() => { manualOrderNumberRef.current?.focus(); }, 50); }} style={{ ...btn, background: "rgba(79,195,247,0.15)", color: "#4FC3F7", border: "1px solid rgba(79,195,247,0.4)", padding: "10px 18px", fontWeight: 700 }}>+ Crear orden manual</button>
                </div>
              )}
              {RUNS_IN_TAURI && isAdmin && (
                <div style={{ marginTop: 20, ...card, border: "1px solid rgba(255,213,79,0.4)" }}>
                  <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#FFD54F" }}>🔐 Licencia</h3>
                  <p style={{ margin: "0 0 12px", fontSize: 15, color: "var(--text-muted)" }}>
                    {licenseInfo?.licensed
                      ? "✅ Licencia activa en este equipo."
                      : licenseInfo?.trial_expires_at
                        ? `⏰ Período de prueba hasta el ${licenseInfo.trial_expires_at}${licenseInfo.days_left != null ? ` (${licenseInfo.days_left} día${licenseInfo.days_left !== 1 ? "s" : ""} restante${licenseInfo.days_left !== 1 ? "s" : ""})` : ""}.`
                        : "Sin límite de prueba en este equipo."}
                  </p>
                  <details>
                    <summary style={{ cursor: "pointer", fontSize: 14, color: "var(--text-dim)" }}>Opciones del proveedor</summary>
                    <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10, maxWidth: 360 }}>
                      <input type="password" value={licCode} onChange={e => setLicCode(e.target.value)} placeholder="Código del proveedor" style={inp} />
                      <button onClick={() => licenseAction("activate")} disabled={licBusy} style={{ ...btn, background: "linear-gradient(135deg,#66BB6A,#2E7D32)", color: "#fff", fontWeight: 700 }}>{licBusy ? "Verificando..." : "🔑 Activar licencia (quitar prueba)"}</button>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input type="number" value={licDays} onChange={e => setLicDays(e.target.value)} style={{ ...inp, width: 80 }} />
                        <button onClick={() => licenseAction("trial")} disabled={licBusy} style={{ ...btn, flex: 1, background: "rgba(255,213,79,0.15)", color: "#FFD54F", border: "1px solid rgba(255,213,79,0.4)", fontWeight: 700 }}>Iniciar / extender prueba (días)</button>
                      </div>
                    </div>
                  </details>
                </div>
              )}
              {RUNS_IN_TAURI && isAdmin && (
                <div style={{ marginTop: 20, ...card, border: "1px solid rgba(102,187,106,0.4)" }}>
                  <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#66BB6A" }}>💾 Respaldo de datos</h3>
                  <p style={{ margin: "0 0 16px", fontSize: 15, color: "var(--text-muted)" }}>Como esta versión guarda todo en este PC, es buena idea hacer una copia de vez en cuando (a una USB, una carpeta de Google Drive, etc.) por si el equipo falla. Elige dónde guardarla — la app no borra ni mueve nada, solo copia.</p>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                    <button onClick={async () => {
                      try {
                        const destino = await invoke("backup_database");
                        alert("✅ Respaldo guardado en:\n" + destino);
                      } catch (e) {
                        if (e && String(e).toLowerCase().includes("cancel")) return;
                        alert("❌ No se pudo hacer el respaldo: " + e);
                      }
                    }} style={{ ...btn, background: "linear-gradient(135deg,#66BB6A,#2E7D32)", color: "#fff", padding: "10px 18px", fontWeight: 700 }}>💾 Hacer respaldo ahora</button>
                    <button onClick={async () => {
                      if (!window.confirm("⚠️ Esto va a REEMPLAZAR todos los datos actuales (órdenes, clientes, todo) por los del respaldo que elijas.\n\n¿Seguro que quieres continuar?")) return;
                      try {
                        await invoke("restore_database");
                        alert("✅ Datos restaurados correctamente.\n\nCierra y vuelve a abrir la app para ver los datos restaurados.");
                      } catch (e) {
                        if (e && String(e).toLowerCase().includes("cancel")) return;
                        alert("❌ No se pudo restaurar: " + e);
                      }
                    }} style={{ ...btn, background: "rgba(239,83,80,0.15)", color: "#EF5350", border: "1px solid rgba(239,83,80,0.4)", padding: "10px 18px", fontWeight: 700 }}>♻️ Restaurar desde un respaldo</button>
                  </div>
                </div>
              )}
              {isAdmin && !RUNS_IN_TAURI && (
                <div style={{ marginTop: 20, ...card }}>
                  <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#66BB6A" }}>📤 Exportar inventario completo (para migrar)</h3>
                  <p style={{ margin: "0 0 12px", fontSize: 14, color: "var(--text-muted)" }}>
                    Genera un archivo .json con todas las órdenes pendientes, con el detalle de prendas, abonos y entregas parciales, más clientes y agencias. Sirve para cargarlo en la versión de escritorio (Configuración → Importar). No hace consultas extra al servidor.
                  </p>
                  <button onClick={exportMigracion} style={{ ...btn, background: "linear-gradient(135deg,#66BB6A,#388E3C)", color: "#fff", padding: "10px 16px" }}>📤 Exportar inventario completo</button>
                </div>
              )}
              {isAdmin && (
                <div style={{ marginTop: 20, ...card }}>
                  <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#4FC3F7" }}>📥 Importar órdenes (CSV o migración)</h3>
                  <p style={{ margin: "0 0 12px", fontSize: 14, color: "var(--text-muted)" }}>
                    Para migrar desde un cuaderno, otro programa o desde otra instalación de LavaGest (archivo <strong>.json</strong> de "Exportar inventario completo", que trae el detalle de prendas, abonos y entregas parciales). Para CSV, columnas: <strong># Orden, Cliente, Telefono, Servicio, Prendas, Valor, Estado, F. Ingreso, F. Entrega</strong> (el mismo formato que exporta el Inventario). Se conserva el número de recibo y las repetidas se omiten. Haz un respaldo antes.
                  </p>
                  <input type="file" accept=".csv,.json,text/csv,application/json" disabled={importing} onChange={e => { readImportFile(e.target.files?.[0]); e.target.value = ""; }} style={{ ...inp, fontSize: 14 }} />
                  {importData && (
                    <div style={{ marginTop: 14 }}>
                      <div style={{ fontSize: 14, marginBottom: 8 }}><strong>{importData.fileName}</strong></div>
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                        {[
                          ["Filas", importData.stats.total, "var(--text)"],
                          ["A importar", importData.stats.ok, "#66BB6A"],
                          ["Ya existen", importData.stats.dup, "#FFB74D"],
                          ["Con error", importData.stats.err, "#EF5350"],
                          ["Clientes nuevos", importData.stats.newClients, "#4FC3F7"],
                          ["Prendas", importData.stats.garments, "var(--text)"],
                          ...(importData.stats.items !== undefined ? [["Líneas de detalle", importData.stats.items, "var(--text)"]] : []),
                          ["Valor", fmtCOP ? fmtCOP(importData.stats.value) : importData.stats.value, "var(--text)"],
                        ].map(([l, v, c]) => (
                          <div key={l} style={{ background: "var(--bg-surface)", borderRadius: 10, padding: "8px 12px", minWidth: 90 }}>
                            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{l}</div>
                            <div style={{ fontSize: 18, fontWeight: 800, color: c }}>{v}</div>
                          </div>
                        ))}
                      </div>
                      {importData.stats.warn > 0 && <div style={{ fontSize: 13, color: "#FFB74D", marginBottom: 8 }}>⚠️ {importData.stats.warn} órdenes con aviso (teléfono raro o sin valor). Se importan igual.</div>}
                      <div style={{ overflowX: "auto", maxHeight: 220, border: "1px solid var(--border)", borderRadius: 8 }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                          <thead><tr style={{ textAlign: "left", color: "var(--text-muted)" }}>{["Orden", "Cliente", "Teléfono", "Prendas", "Valor", "Ingreso", "Estado"].map(h => <th key={h} style={{ padding: "6px 8px" }}>{h}</th>)}</tr></thead>
                          <tbody>
                            {importData.rows.filter(r => r.state !== "ok" || r.warnings.length).concat(importData.rows.filter(r => r.state === "ok" && !r.warnings.length)).slice(0, 12).map(r => (
                              <tr key={r.line} style={{ borderTop: "1px solid var(--border)" }}>
                                <td style={{ padding: "5px 8px" }}>{r.num || "—"}</td>
                                <td style={{ padding: "5px 8px" }}>{r.client || "—"}</td>
                                <td style={{ padding: "5px 8px" }}>{r.phone || "—"}</td>
                                <td style={{ padding: "5px 8px" }}>{r.garments}</td>
                                <td style={{ padding: "5px 8px" }}>{r.price}</td>
                                <td style={{ padding: "5px 8px" }}>{r.date}</td>
                                <td style={{ padding: "5px 8px", color: r.state === "ok" ? (r.warnings.length ? "#FFB74D" : "#66BB6A") : "#EF5350" }}>{r.state === "ok" ? (r.warnings.join(", ") || "OK") : r.state}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-muted)", margin: "6px 0 12px" }}>Vista previa: primero las filas con aviso o error.</div>
                      <div style={{ display: "flex", gap: 10 }}>
                        <button onClick={runImport} disabled={importing || importData.stats.ok === 0} style={{ ...btn, background: "linear-gradient(135deg,#4FC3F7,#0288D1)", color: "#fff", padding: "10px 16px", opacity: importing || importData.stats.ok === 0 ? 0.5 : 1 }}>
                          {importing ? importProgress || "Importando…" : `📥 Importar ${importData.stats.ok} órdenes`}
                        </button>
                        <button onClick={() => setImportData(null)} disabled={importing} style={{ ...btn, background: "transparent", color: "var(--text-muted)", border: "1px solid var(--border)", padding: "10px 16px" }}>Cancelar</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <div style={{ marginTop: 20, ...card, border: "1px solid rgba(239,83,80,0.4)" }}>
                <h3 style={{ margin: "0 0 6px", fontSize: 18, color: "#EF5350" }}>⚠️ Zona de Peligro</h3>
                <p style={{ margin: "0 0 20px", fontSize: 15, color: "var(--text-muted)" }}>Acciones irreversibles. Se requiere clave para ejecutar.</p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 16 }}>
                  <div style={{ background:"var(--bg-app)",borderRadius:12,padding:20,border:"1px solid var(--bg-surface)" }}>
                    <div style={{ fontSize:37,marginBottom:8 }}>🔢</div>
                    <div style={{ fontWeight:700,fontSize:17,marginBottom:6 }}>Consecutivo de recibos</div>
                    <div style={{ fontSize:15,color:"var(--text-muted)",marginBottom:12 }}>Elige desde qué número quieres que empiece el consecutivo. Las órdenes existentes no se borran.</div>
                    <div style={{ marginBottom:10 }}>
                      <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NÚMERO DE INICIO (ej: 68957)</label>
                      <input type="number" min={1} placeholder="Ej: 68957" value={nuevoConsecutivo} onChange={e => setNuevoConsecutivo(e.target.value)} style={{ ...inp, fontSize:17, fontWeight:700, borderColor:"rgba(239,83,80,0.3)" }} />
                      {nuevoConsecutivo && <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:4 }}>La próxima orden será: <strong style={{ color:"#4FC3F7" }}>S{String(Number(nuevoConsecutivo)).padStart(6,"0")}</strong></div>}
                    </div>
                    <button onClick={async () => {
                      if (!nuevoConsecutivo || Number(nuevoConsecutivo) < 1) { alert("Ingresa un número válido"); return; }
                      const clave = await getClave();
                      const pwd = await askClave("Clave para cambiar consecutivo:");
                      if (pwd !== clave) { if (pwd !== null) alert("❌ Clave incorrecta"); return; }
                      if (!window.confirm(`¿Iniciar el consecutivo en S${String(Number(nuevoConsecutivo)).padStart(6,"0")}?`)) return;
                      await db.rpc("reset_order_seq");
                      // Advance sequence to desired number
                      const target = Number(nuevoConsecutivo) - 1;
                      if (target > 0) {
                        await db.rpc("set_order_seq", { val: target });
                      }
                      alert(`✅ Consecutivo actualizado. La próxima orden será S${String(Number(nuevoConsecutivo)).padStart(6,"0")}.`);
                      setNuevoConsecutivo("");
                    }} disabled={!nuevoConsecutivo} style={{ ...btn,background:"rgba(239,83,80,0.15)",color:"#EF5350",border:"1px solid rgba(239,83,80,0.3)",width:"100%",padding:10,fontSize:15,opacity:!nuevoConsecutivo?0.5:1 }}>
                      🔢 Aplicar consecutivo
                    </button>
                    <button onClick={resetOrderCounter} style={{ ...btn,background:"transparent",color:"var(--text-dim)",border:"1px solid var(--bg-surface)",width:"100%",padding:8,fontSize:14,marginTop:8 }}>
                      Reiniciar desde S0001
                    </button>
                  </div>
                  <div style={{ background:"var(--bg-app)",borderRadius:12,padding:20,border:"1px solid var(--bg-surface)" }}>
                    <div style={{ fontSize:37,marginBottom:8 }}>👤</div>
                    <div style={{ fontWeight:700,fontSize:17,marginBottom:6 }}>Eliminar todos los clientes</div>
                    <div style={{ fontSize:15,color:"var(--text-muted)",marginBottom:16 }}>Borra toda la base de datos de clientes. Las órdenes no se eliminan.</div>
                    <button onClick={deleteAllClients} style={{ ...btn,background:"rgba(239,83,80,0.15)",color:"#EF5350",border:"1px solid rgba(239,83,80,0.3)",width:"100%",padding:10,fontSize:15 }}>🗑 Eliminar todos los clientes</button>
                  </div>
                  <div style={{ background:"var(--bg-app)",borderRadius:12,padding:20,border:"2px solid #EF5350" }}>
                    <div style={{ fontSize:37,marginBottom:8 }}>💣</div>
                    <div style={{ fontWeight:700,fontSize:17,marginBottom:6,color:"#EF5350" }}>Reiniciar app a cero (Cero KM)</div>
                    <div style={{ fontSize:15,color:"var(--text-muted)",marginBottom:16 }}>Borra TODAS las órdenes, prendas, abonos, entregas parciales, gastos, adelantos, clientes, agencias, domiciliarios y base de caja. Mantiene empleados, servicios, tipos de prenda, colores e información del negocio. Ideal antes de empezar a operar en serio.</div>
                    <button onClick={resetAppToZero} style={{ ...btn,background:"linear-gradient(135deg,#EF5350,#B71C1C)",color:"#fff",width:"100%",padding:12,fontSize:15,fontWeight:800 }}>💣 Reiniciar TODA la app</button>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* MODALS */}
      {modal && (
        <div onClick={() => setModal(null)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:100 }}>
          <div onClick={e => e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:16,width: modal==="newOrder" ? 680 : 460,maxWidth:"92vw",border:"1px solid var(--border)",maxHeight:"90vh", ...(modal==="newOrder" ? { padding:0, overflowY:"hidden", display:"flex", flexDirection:"column" } : { padding:28, overflowY:"auto" }) }}>

            {modal === "newOrder" && (
              <>
                <div onKeyDown={handleEnterAdvance} style={{ padding:"28px 28px 16px", overflowY:"auto", flex:1, minHeight:0 }}>
                <h3 style={{ margin:"0 0 20px",fontSize:21 }}>➕ Nueva Orden</h3>
                {newOrder.agencia_id && (() => { const ag = agencies.find(a=>a.id===newOrder.agencia_id); const pct = Number(ag?.discount_percent)||0; return <div style={{ background:"rgba(255,138,101,0.1)",border:"1px solid rgba(255,138,101,0.3)",borderRadius:8,padding:"8px 12px",marginBottom:14,fontSize:15,color:"#FF8A65",display:"flex",alignItems:"center",gap:6 }}>🏢 Orden para agencia: <b>{newOrder.client_name}</b>{pct > 0 && <span style={{ marginLeft:"auto",color:"#66BB6A",fontWeight:700 }}>🏷️ {pct}% descuento aplicado</span>}</div>; })()}
                {newOrder.domiciliario_id && <div style={{ background:"rgba(102,187,106,0.1)",border:"1px solid rgba(102,187,106,0.3)",borderRadius:8,padding:"8px 12px",marginBottom:14,fontSize:15,color:"#66BB6A",display:"flex",alignItems:"center",gap:6 }}>🛵 Orden para domiciliario: <b>{newOrder.client_name}</b></div>}
                <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
                  <div style={{ position:"relative" }}>
                    <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TELÉFONO</label>
                    {(() => {
                      const phoneMatches = newOrder.phone.length>=3 ? clients.filter(c=>c.phone.includes(newOrder.phone)&&c.phone!==newOrder.phone).slice(0,4) : [];
                      return <>
                        <input ref={phoneInputRef} style={{ ...inp,borderColor:clients.find(c=>c.phone===newOrder.phone)?"#66BB6A":"var(--border)" }} placeholder="Escribe el teléfono..." value={newOrder.phone} onChange={e=>{setNewOrder(p=>({...p,phone:e.target.value,client_name:""}));setPhoneSuggestIdx(-1);}} onKeyDown={e=>{
                          if(e.key==="ArrowDown"&&phoneMatches.length>0){ e.preventDefault(); setPhoneSuggestIdx(i=>Math.min(i+1,phoneMatches.length-1)); }
                          else if(e.key==="ArrowUp"&&phoneMatches.length>0){ e.preventDefault(); setPhoneSuggestIdx(i=>Math.max(i-1,0)); }
                          else if(e.key==="Enter"){
                            e.preventDefault();
                            if(phoneSuggestIdx>=0&&phoneMatches[phoneSuggestIdx]){ const c=phoneMatches[phoneSuggestIdx]; setNewOrder(p=>({...p,phone:c.phone,client_name:c.name})); setPhoneSuggestIdx(-1); setTimeout(()=>{firstGarmentInputRef.current?.focus();firstGarmentInputRef.current?.select();},50); }
                            else { const f=clients.find(c=>c.phone===newOrder.phone); if(f){setNewOrder(p=>({...p,client_name:f.name}));setTimeout(()=>{firstGarmentInputRef.current?.focus();firstGarmentInputRef.current?.select();},50);} }
                          }
                          else if(e.key==="Escape"){ setPhoneSuggestIdx(-1); }
                        }} />
                        {phoneMatches.length>0&&<div style={{ position:"absolute",top:"100%",left:0,right:0,background:"var(--bg-card)",border:"1px solid var(--border)",borderRadius:8,zIndex:50,overflow:"hidden",marginTop:2 }}>{phoneMatches.map((c,i)=><div key={c.id} onClick={()=>{setNewOrder(p=>({...p,phone:c.phone,client_name:c.name}));setPhoneSuggestIdx(-1);setTimeout(()=>{firstGarmentInputRef.current?.focus();firstGarmentInputRef.current?.select();},50);}} style={{ padding:"10px 14px",cursor:"pointer",display:"flex",justifyContent:"space-between",borderBottom:"1px solid var(--bg-surface)",background:i===phoneSuggestIdx?"rgba(79,195,247,0.25)":"transparent",borderLeft:i===phoneSuggestIdx?"3px solid #4FC3F7":"3px solid transparent" }} onMouseEnter={()=>setPhoneSuggestIdx(i)}><span style={{ fontWeight:i===phoneSuggestIdx?800:600, color:i===phoneSuggestIdx?"#4FC3F7":"var(--text-primary)" }}>{c.name}</span><span style={{ color:i===phoneSuggestIdx?"#4FC3F7":"var(--text-muted)",fontSize:14,fontWeight:i===phoneSuggestIdx?700:400 }}>{c.phone}</span></div>)}</div>}
                      </>;
                    })()}
                    {clients.find(c=>c.phone===newOrder.phone)&&!newOrder.client_name&&<div style={{ marginTop:6,background:"rgba(102,187,106,0.1)",border:"1px solid rgba(102,187,106,0.3)",borderRadius:8,padding:"8px 12px",display:"flex",justifyContent:"space-between",alignItems:"center" }}><span style={{ fontSize:15 }}>👤 {clients.find(c=>c.phone===newOrder.phone)?.name}</span><button onClick={()=>setNewOrder(p=>({...p,client_name:clients.find(c=>c.phone===p.phone)?.name||""}))} style={{ ...btn,background:"#66BB6A",color:"#fff",padding:"4px 10px",fontSize:14 }}>↵ Seleccionar</button></div>}
                  </div>
                  <div>
                    <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOMBRE DEL CLIENTE</label>
                    <input style={{ ...inp,background:newOrder.client_name&&clients.find(c=>c.phone===newOrder.phone)?"rgba(102,187,106,0.08)":"var(--bg-app)",borderColor:newOrder.client_name&&clients.find(c=>c.phone===newOrder.phone)?"#66BB6A":"var(--border)" }} placeholder={newOrder.phone&&!clients.find(c=>c.phone===newOrder.phone)?"Cliente nuevo — escribe el nombre":"Nombre del cliente"} value={newOrder.client_name} onChange={e=>setNewOrder(p=>({...p,client_name:e.target.value}))} />
                    {newOrder.phone&&!clients.find(c=>c.phone===newOrder.phone)&&newOrder.client_name&&<div style={{ fontSize:13,color:"var(--warning-text)",marginTop:4 }}>⚡ Cliente nuevo — se creará automáticamente</div>}
                    {newOrder.client_name&&clients.find(c=>c.phone===newOrder.phone)&&<div style={{ fontSize:13,color:"#66BB6A",marginTop:4 }}>✅ Cliente existente</div>}
                  </div>
                  {(()=>{ const pendientes=orders.filter(o=>o.phone===newOrder.phone&&(o.status==="listo"||o.status==="en_proceso"||o.status==="recibido")); return pendientes.length>0?<div style={{ background:"rgba(255,213,79,0.08)",border:"1px solid rgba(255,213,79,0.4)",borderRadius:10,padding:"12px 14px" }}><div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:8 }}><span style={{ fontSize:18 }}>⚠️</span><span style={{ fontWeight:700,color:"var(--warning-text)",fontSize:15 }}>Tiene {pendientes.length} orden{pendientes.length>1?"es":""} pendiente{pendientes.length>1?"s":""} por recoger</span></div>{pendientes.map(p=><div key={p.id} style={{ display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 0",borderBottom:"1px solid rgba(255,213,79,0.15)" }}><div><span style={{ fontWeight:700,color:"#4FC3F7",fontSize:15 }}>{shownOrderNum(p.order_number)||"—"}</span><span style={{ color:"var(--text-muted)",fontSize:14 }}> · {getServiceLabel(p.service)} · {p.garments} prendas</span></div><div style={{ display:"flex",alignItems:"center",gap:8 }}><span style={{ fontWeight:700,color:"#66BB6A",fontSize:15 }}>${Math.round(Number(p.price))}</span><span style={{ fontSize:13,background:STATUS_LABELS[p.status]?.color+"22",color:STATUS_LABELS[p.status]?.color,padding:"2px 8px",borderRadius:20 }}>{STATUS_LABELS[p.status]?.label}</span></div></div>)}<div style={{ display:"flex",justifyContent:"space-between",marginTop:8 }}><span style={{ fontSize:14,color:"var(--text-muted)" }}>Total pendiente</span><span style={{ fontWeight:800,color:"var(--warning-text)",fontSize:17 }}>${Math.round(pendientes.reduce((s,p)=>s+Number(p.price),0))}</span></div></div>:null; })()}
                  <div>
                    <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8 }}>
                      <label style={{ fontSize:14,color:"var(--text-muted)",fontWeight:600 }}>PRENDAS</label>
                      <span style={{ fontSize:13,color:"var(--text-dim)" }}>El botón "+ Agregar" está debajo de la primera prenda</span>
                    </div>
                    <div className={"lv-item-grid lv-item-header" + (ordenCantPrimero ? " lv-item-luis" : "")} style={{ marginBottom:4 }}>{(ordenCantPrimero ? ["Cant.","Tipo de prenda","Colores","Precio c/u",""] : ["Tipo de prenda","Cant.","Precio c/u","Colores",""]).map((h,i)=><div key={i} style={{ fontSize:12,color:"var(--text-dim)",fontWeight:600 }}>{h}</div>)}</div>
                    {items.map((item,i) => (
                      <div key={i}>
                      <div style={{ marginBottom:10,background:"rgba(255,255,255,0.02)",borderRadius:10,padding:10,border:"1px solid var(--bg-surface)" }}>
                        <div style={{ display:"flex",gap:4,marginBottom:8 }}>{services.map(sv=>{ const sel=item.service===sv.id; return <label key={sv.id} onClick={()=>updateItem(i,"service",sv.id)} style={{ flex:1,display:"flex",alignItems:"center",justifyContent:"center",gap:3,cursor:"pointer",fontSize:12,fontWeight:600,background:sel?sv.color+"22":"rgba(255,255,255,0.03)",border:`1.5px solid ${sel?sv.color:"var(--border)"}`,borderRadius:6,padding:"4px 2px",color:sel?sv.color:"var(--text-dim)",userSelect:"none" }}>{sv.icon} {sv.label}</label>; })}</div>
                          <div className={"lv-item-grid" + (ordenCantPrimero ? " lv-item-luis" : "")} style={{ alignItems:"center",marginBottom:8 }}>
                          {(() => {
                          const cG = (
                          <div className="lv-c-g" style={{ position:"relative" }}>
                            <input type="text" ref={i===0 && !ordenCantPrimero ? firstGarmentInputRef : null} placeholder="Prenda..." value={item.garment_type} onChange={e=>{updateItem(i,"garment_type",e.target.value);setGarmentSuggestIdx(-1);}} onFocus={()=>{setGarmentFocusIdx(i);setGarmentSuggestIdx(-1);}} onBlur={()=>setTimeout(()=>setGarmentFocusIdx(null),150)} onKeyDown={e=>{
                              const matches = garmentTypes.filter(g=>g.toLowerCase().includes((item.garment_type||"").toLowerCase()));
                              if(e.key==="ArrowDown"&&matches.length>0){ e.preventDefault(); setGarmentSuggestIdx(idx=>Math.min(idx+1,matches.length-1)); }
                              else if(e.key==="ArrowUp"&&matches.length>0){ e.preventDefault(); setGarmentSuggestIdx(idx=>Math.max(idx-1,0)); }
                              else if(e.key==="Enter"){
                                e.preventDefault();
                                const chosen = garmentSuggestIdx>=0&&matches[garmentSuggestIdx] ? matches[garmentSuggestIdx] : (matches.length===1?matches[0]:null);
                                if(chosen){ updateItem(i,"garment_type",chosen); setGarmentFocusIdx(null); setGarmentSuggestIdx(-1); }
                              }
                              else if(e.key==="Escape"){ setGarmentSuggestIdx(-1); }
                            }} style={{ ...inp,padding:"8px 10px" }} autoComplete="off" />
                            {garmentFocusIdx===i && (() => {
                              const matches = garmentTypes.filter(g=>g.toLowerCase().includes((item.garment_type||"").toLowerCase()));
                              return matches.length>0 ? <div style={{ position:"absolute",top:"100%",left:0,right:0,background:"var(--bg-card)",border:"1px solid var(--border)",borderRadius:8,zIndex:60,overflow:"hidden",marginTop:2,maxHeight:180,overflowY:"auto" }}>
                                {matches.map((g,idx)=><div key={g} onMouseDown={()=>{ updateItem(i,"garment_type",g); setGarmentFocusIdx(null); setGarmentSuggestIdx(-1); }} onMouseEnter={()=>setGarmentSuggestIdx(idx)} style={{ padding:"7px 12px",cursor:"pointer",fontSize:14,borderBottom:"1px solid var(--bg-surface)",background:idx===garmentSuggestIdx?"rgba(79,195,247,0.25)":"transparent",borderLeft:idx===garmentSuggestIdx?"3px solid #4FC3F7":"3px solid transparent",fontWeight:idx===garmentSuggestIdx?800:400,color:idx===garmentSuggestIdx?"#4FC3F7":"var(--text-primary)" }}>{GARMENT_ICONS[g]||"👕"} {g}</div>)}
                              </div> : null;
                            })()}
                          </div>
                          );
                          const cQ = (
                          <input type="number" min={1} className="lv-c-q" ref={i===0 && ordenCantPrimero ? firstGarmentInputRef : null} placeholder="Cant." value={item.quantity} onChange={e=>updateItem(i,"quantity",e.target.value)} onWheel={e=>e.target.blur()} style={{ ...inp,padding:"8px 6px",textAlign:"center" }} />
                          );
                          const cP = (
                          <input type="number" min={0} className="lv-c-p" placeholder="0" value={item.price} onChange={e=>updateItem(i,"price",e.target.value)} onWheel={e=>e.target.blur()} style={{ ...inp,padding:"8px 6px" }} />
                          );
                          const cC = (
                          <div className="lv-c-c" style={{ position:"relative" }}>
                            {(item.colors||[]).length>0&&<div style={{ display:"flex",flexWrap:"wrap",gap:3,marginBottom:3 }}>{(item.colors||[]).map((c,ci)=><span key={ci} style={{ fontSize:12,background:"rgba(199,146,234,0.2)",color:"#C792EA",border:"1px solid rgba(199,146,234,0.4)",borderRadius:10,padding:"1px 6px",display:"flex",alignItems:"center",gap:2 }}>{c}<span onMouseDown={()=>updateItem(i,"colors",(item.colors||[]).filter((_,idx)=>idx!==ci))} style={{ cursor:"pointer",color:"#EF5350",fontWeight:700 }}>×</span></span>)}</div>}
                            {(item.colors||[]).length>0&&(item.colors||[]).length<Number(item.quantity)&&<div style={{ fontSize:12,color:"var(--warning-text)",marginBottom:2 }}>⚠️ Faltan {Number(item.quantity)-(item.colors||[]).length} color{Number(item.quantity)-(item.colors||[]).length>1?"es":""}</div>}
                            {(item.colors||[]).length>=Number(item.quantity)&&Number(item.quantity)>0
                              ?<div style={{ fontSize:12,color:"#66BB6A" }}>✅ {item.quantity} color{Number(item.quantity)>1?"es":""} asignado{Number(item.quantity)>1?"s":""}</div>
                              :(() => {
                                  const val = item.colorInput||"";
                                  const colorMatches = colorFocusIdx===i ? (val.length>=1?colors.filter(c=>c.toLowerCase().includes(val.toLowerCase())):colors) : [];
                                  return <>
                                    <input type="text" placeholder="Color..." value={val} onChange={e=>{updateItem(i,"colorInput",e.target.value);setColorSuggestIdx(-1);}} onFocus={()=>{setColorFocusIdx(i);setColorSuggestIdx(-1);}} onBlur={()=>setTimeout(()=>setColorFocusIdx(null),150)} onKeyDown={e=>{
                                      if(e.key==="ArrowDown"&&colorMatches.length>0){ e.preventDefault(); setColorSuggestIdx(idx=>Math.min(idx+1,colorMatches.length-1)); }
                                      else if(e.key==="ArrowUp"&&colorMatches.length>0){ e.preventDefault(); setColorSuggestIdx(idx=>Math.max(idx-1,0)); }
                                      else if(e.key==="Enter"){
                                        e.preventDefault();
                                        e.stopPropagation();
                                        const chosen = colorSuggestIdx>=0&&colorMatches[colorSuggestIdx] ? colorMatches[colorSuggestIdx] : (colorMatches.length===1?colorMatches[0]:null);
                                        if(chosen){ updateItem(i,"colors",[...(item.colors||[]),chosen]); updateItem(i,"colorInput",""); setColorSuggestIdx(-1); }
                                      }
                                      else if(e.key==="Escape"){ setColorSuggestIdx(-1); }
                                    }} style={{ ...inp,padding:"6px 8px",fontSize:14 }} autoComplete="off" />
                                    {colorMatches.length>0&&<div style={{ position:"absolute",top:"100%",left:0,right:0,background:"var(--bg-card)",border:"1px solid var(--border)",borderRadius:8,zIndex:99,overflow:"hidden",marginTop:2,maxHeight:160,overflowY:"auto" }}>{colorMatches.map((c,idx)=><div key={c} onMouseDown={()=>{ updateItem(i,"colors",[...(item.colors||[]),c]); updateItem(i,"colorInput",""); setColorSuggestIdx(-1); }} onMouseEnter={()=>setColorSuggestIdx(idx)} style={{ padding:"7px 12px",cursor:"pointer",fontSize:14,borderBottom:"1px solid var(--bg-surface)",background:idx===colorSuggestIdx?"rgba(79,195,247,0.25)":"transparent",borderLeft:idx===colorSuggestIdx?"3px solid #4FC3F7":"3px solid transparent",fontWeight:idx===colorSuggestIdx?800:400,color:idx===colorSuggestIdx?"#4FC3F7":"var(--text-primary)" }}>🎨 {c}</div>)}</div>}
                                  </>;
                                })()
                            }
                          </div>
                          );
                          return ordenCantPrimero ? <>{cQ}{cG}{cC}{cP}</> : <>{cG}{cQ}{cP}{cC}</>;
                          })()}
                          {items.length>1?<button onClick={()=>removeItem(i)} style={{ background:"rgba(239,83,80,0.2)",color:"#EF5350",border:"none",borderRadius:6,padding:"6px 8px",cursor:"pointer",fontSize:14 }}>✕</button>:<div/>}
                        </div>
                        <div style={{ display:"flex",gap:6,flexWrap:"wrap" }}>{conditions.map((condLabel,ci) => {
                          const condKey=condLabel.toLowerCase().replace(/\s+/g,"_");
                          const colorsArr=["#FFD54F","#EF5350","#FF8A65","#C792EA","#4FC3F7","#66BB6A","#F06292","#FFB74D"];
                          const color=colorsArr[ci%colorsArr.length];
                          return <label key={condKey} style={{ display:"flex",alignItems:"center",gap:5,cursor:"pointer",fontSize:13,background:item[condKey]?color+"22":"rgba(255,255,255,0.04)",border:`1px solid ${item[condKey]?color:"var(--border)"}`,borderRadius:20,padding:"3px 10px",userSelect:"none" }}><input type="checkbox" checked={!!item[condKey]} onChange={e=>updateItem(i,condKey,e.target.checked)} style={{ accentColor:color,cursor:"pointer" }} /><span style={{ color:item[condKey]?color:"var(--text-muted)" }}>{condLabel}</span></label>;
                        })}</div>
                        {String(item.garment_type||"").toLowerCase().includes("tenis") && (
                          <div style={{ marginTop:8 }}>
                            <div style={{ fontSize:12,color:"var(--text-dim)",marginBottom:4 }}>👟 MARCA</div>
                            <div style={{ display:"flex",gap:6,flexWrap:"wrap" }}>{shoeBrands.map((brand,bi) => {
                              const brandKey="marca_"+brand.toLowerCase().replace(/\s+/g,"_");
                              return <label key={brandKey} style={{ display:"flex",alignItems:"center",gap:5,cursor:"pointer",fontSize:13,background:item[brandKey]?"#4FC3F722":"rgba(255,255,255,0.04)",border:`1px solid ${item[brandKey]?"#4FC3F7":"var(--border)"}`,borderRadius:20,padding:"3px 10px",userSelect:"none" }}><input type="checkbox" checked={!!item[brandKey]} onChange={e=>updateItem(i,brandKey,e.target.checked)} style={{ accentColor:"#4FC3F7",cursor:"pointer" }} /><span style={{ color:item[brandKey]?"#4FC3F7":"var(--text-muted)" }}>{brand}</span></label>;
                            })}</div>
                          </div>
                        )}
                        <div style={{ marginTop:8 }}>
                          <input type="text" maxLength={120} placeholder="✍️ Otra observación de esta prenda (opcional)..." value={item.obs_extra||""} onChange={e=>updateItem(i,"obs_extra",e.target.value)} style={{ ...inp,padding:"8px 12px",fontSize:14,width:"100%",boxSizing:"border-box" }} />
                        </div>
                      </div>
                      {i===0 && <button onClick={addItem} style={{ ...btn,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",padding:"6px 12px",fontSize:14,marginTop:6,marginBottom:10 }}>+ Agregar</button>}
                      </div>
                    ))}
                    <div style={{ background:"rgba(102,187,106,0.1)",border:"1px solid rgba(102,187,106,0.3)",borderRadius:8,padding:"10px 14px",display:"flex",justifyContent:"space-between",marginTop:8 }}>
                      <span style={{ fontSize:15,color:"var(--text-muted)" }}>Total · {totalGarments(items)} prendas</span>
                      {(() => {
                        const pct = getAgencyDiscountPctFor(newOrder.agencia_id);
                        const raw = totalPrice(items);
                        const final = pct ? Math.round(raw*(1-pct/100)) : raw;
                        return pct > 0 ? (
                          <span style={{ textAlign:"right" }}>
                            <span style={{ fontSize:14,color:"var(--text-muted)",textDecoration:"line-through",marginRight:8 }}>${Math.round(raw)}</span>
                            <span style={{ fontWeight:800,color:"#66BB6A",fontSize:18 }}>${final}</span>
                            <div style={{ fontSize:11,color:"#66BB6A" }}>🏷️ {pct}% descuento agencia</div>
                          </span>
                        ) : <span style={{ fontWeight:800,color:"#66BB6A",fontSize:18 }}>${Math.round(raw)}</span>;
                      })()}
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOTAS <span style={{ color:"var(--text-dim)",fontWeight:400 }}>(se llena automáticamente)</span></label>
                    <textarea style={{ ...inp,height:60,resize:"none",borderColor:newOrder.notes?"rgba(255,213,79,0.4)":"var(--border)" }} placeholder="Marca condiciones arriba para llenar automáticamente..." value={newOrder.notes} onChange={e=>setNewOrder(p=>({...p,notes:e.target.value}))} />
                  </div>
                  <div>
                    <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>📅 FECHA DE ENTREGA</label>
                    <input type="date" style={{ ...inp,colorScheme:"dark",borderColor:"#FFD54F44" }} value={newOrder.delivery_date} onChange={e=>setNewOrder(p=>({...p,delivery_date:e.target.value}))} />
                    <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:4 }}>Por defecto: 2 días después de hoy. Puedes cambiarla.</div>
                  </div>
                  {!newOrder.agencia_id && !newOrder.domiciliario_id && (
                    <label onClick={()=>setNewOrder(p=>({...p,a_domicilio:!p.a_domicilio}))} style={{ display:"flex",alignItems:"center",gap:10,cursor:"pointer",background:newOrder.a_domicilio?"rgba(102,187,106,0.1)":"rgba(255,255,255,0.04)",border:`1px solid ${newOrder.a_domicilio?"#66BB6A":"var(--border)"}`,borderRadius:10,padding:"10px 14px" }}>
                      <input type="checkbox" checked={!!newOrder.a_domicilio} onChange={e=>setNewOrder(p=>({...p,a_domicilio:e.target.checked}))} style={{ width:18,height:18,accentColor:"#66BB6A" }} />
                      <div><div style={{ fontWeight:600,color:newOrder.a_domicilio?"#66BB6A":"var(--text-muted)" }}>🛵 Recibido a domicilio</div><div style={{ fontSize:13,color:"var(--text-dim)" }}>Marca esto si fuiste tú (o tu empleado) a recoger la ropa donde el cliente</div></div>
                    </label>
                  )}
                  {newOrder.a_domicilio && (
                    <div>
                      <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>📍 DIRECCIÓN DEL CLIENTE</label>
                      <input style={{ ...inp,borderColor:"rgba(102,187,106,0.4)" }} placeholder="Ej: Calle 45 # 20-10, apto 302" value={newOrder.address} onChange={e=>setNewOrder(p=>({...p,address:e.target.value}))} />
                    </div>
                  )}
                  <label onClick={()=>setNewOrder(p=>({...p,paid_at_intake:!p.paid_at_intake,payment_method:!p.paid_at_intake?(p.payment_method||"efectivo"):null}))} style={{ display:"flex",alignItems:"center",gap:10,cursor:"pointer",background:newOrder.paid_at_intake?"rgba(255,213,79,0.1)":"rgba(255,255,255,0.04)",border:`1px solid ${newOrder.paid_at_intake?"#FFD54F":"var(--border)"}`,borderRadius:10,padding:"10px 14px" }}>
                    <input type="checkbox" checked={!!newOrder.paid_at_intake} onChange={e=>setNewOrder(p=>({...p,paid_at_intake:e.target.checked,payment_method:e.target.checked?(p.payment_method||"efectivo"):null}))} style={{ width:18,height:18,accentColor:"#FFD54F" }} />
                    <div><div style={{ fontWeight:600,color:newOrder.paid_at_intake?"var(--warning-text)":"var(--text-muted)" }}>💰 Pagado al recibir la ropa</div><div style={{ fontSize:13,color:"var(--text-dim)" }}>Marca esto si el cliente ya pagó hoy, aunque venga a recogerla después</div></div>
                  </label>
                  {newOrder.paid_at_intake && (
                    <div>
                      <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:8 }}>MÉTODO DE PAGO</label>
                      <div style={{ display:"flex",gap:8,flexWrap:"wrap" }}>
                        {[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt => (
                          <label key={opt.value} onClick={()=>setNewOrder(p=>({...p,payment_method:opt.value}))} style={{ flex:"1 1 30%",display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:14,fontWeight:600,background:newOrder.payment_method===opt.value?"rgba(255,213,79,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${newOrder.payment_method===opt.value?"#FFD54F":"var(--border)"}`,borderRadius:10,padding:"8px 4px",color:newOrder.payment_method===opt.value?"var(--warning-text)":"var(--text-muted)" }}>{opt.label}</label>
                        ))}
                      </div>
                    </div>
                  )}
                  {!newOrder.paid_at_intake && (() => {
                    const pctD = getAgencyDiscountPctFor(newOrder.agencia_id);
                    const totalNow = totalPrice(pctD ? items.map(it => ({ ...it, price: Math.round(Number(it.price) * (1 - pctD/100)) })) : items);
                    const ab = Math.round(Number(newOrder.abono_amount) || 0);
                    const excede = ab > Math.round(totalNow);
                    return (
                      <div style={{ background:"rgba(255,213,79,0.06)",border:`1px solid ${excede?"#EF5350":"rgba(255,213,79,0.35)"}`,borderRadius:10,padding:"10px 14px" }}>
                        <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:6 }}>💵 ABONO AL RECIBIR (opcional)</label>
                        <input type="number" min={0} placeholder="0" value={newOrder.abono_amount} onChange={e=>setNewOrder(p=>({...p,abono_amount:e.target.value}))} onWheel={e=>e.target.blur()} style={{ ...inp,fontSize:17,fontWeight:700,borderColor:excede?"#EF5350":"var(--border)" }} />
                        {ab > 0 && (
                          <>
                            <div style={{ display:"flex",gap:6,flexWrap:"wrap",marginTop:8 }}>
                              {[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt => (
                                <label key={opt.value} onClick={()=>setNewOrder(p=>({...p,abono_method:opt.value}))} style={{ flex:"1 1 28%",textAlign:"center",cursor:"pointer",fontSize:13,fontWeight:600,background:newOrder.abono_method===opt.value?"rgba(255,213,79,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${newOrder.abono_method===opt.value?"#FFD54F":"var(--border)"}`,borderRadius:10,padding:"6px 4px",color:newOrder.abono_method===opt.value?"var(--warning-text)":"var(--text-muted)" }}>{opt.label}</label>
                              ))}
                            </div>
                            <div style={{ fontSize:14,marginTop:8,color:excede?"#EF5350":"var(--text-muted)" }}>
                              {excede ? `⚠️ El abono supera el total (${fmtCOP(totalNow)})` : <>Total {fmtCOP(totalNow)} · Saldo restante: <strong style={{ color:"var(--warning-text)" }}>{fmtCOP(totalNow-ab)}</strong></>}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>
                </div>
                <div style={{ padding:"14px 28px 28px", borderTop:"1px solid var(--bg-surface)", display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button onClick={addOrder} disabled={saving||!newOrder.client_name} style={{ ...btn,flex:1,minWidth:120,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",border:"1px solid rgba(79,195,247,0.4)",padding:12,fontSize:15,opacity:saving||!newOrder.client_name?0.6:1 }}>
                      {saving?"Guardando...":"💾 Solo Guardar"}
                    </button>
                    <button ref={guardarImprimirBtnRef} onClick={async () => {
                      if (!newOrder.client_name || items.length === 0) return;
                      if (items.some(it => !(Number(it.quantity) > 0))) { alert("⚠️ Falta la cantidad (Cant.) de prendas en uno de los ítems. Escríbela antes de guardar."); return; }
                      if (!newOrder.agencia_id && !newOrder.domiciliario_id && String(newOrder.phone||"").replace(/\D/g,"").length < 7) { alert("⚠️ Falta el número de teléfono del cliente. Escríbelo antes de guardar."); return; }
                      setSaving(true);
                      const fotoP = capturarFotoAuto(); // foto de quien deja la ropa (en paralelo al guardado)
                      const pctDesc = getAgencyDiscountPctFor(newOrder.agencia_id);
                      const itemsFinal = pctDesc ? items.map(it => ({ ...it, price: Math.round(Number(it.price) * (1 - pctDesc/100)) })) : items;
                      const garments=totalGarments(itemsFinal), price=totalPrice(itemsFinal);
                      const pay=buildPaymentInfo(price);
                      if(pay.error){alert(pay.error);setSaving(false);return;}
                      const uniqueServices=[...new Set(itemsFinal.map(it=>it.service))];
                      const o={client_name:newOrder.client_name,phone:newOrder.phone,status:newOrder.status,notes:[newOrder.notes,pay.note].filter(Boolean).join(" | "),delivery_date:newOrder.delivery_date,service:uniqueServices.join(","),employee:user.name,date:today,garments,price,agencia_id:newOrder.agencia_id||null,domiciliario_id:newOrder.domiciliario_id||null,a_domicilio:!!newOrder.a_domicilio,address:newOrder.address||"",paid_at_intake:!!newOrder.paid_at_intake,payment_method:newOrder.paid_at_intake?newOrder.payment_method:null};
                      const itemsSnapshot=[...itemsFinal];
                      const result=await trySaveOrderOrQueue(o, itemsSnapshot, pay.abono);
                      if(result.ok && !result.offline){
                        const orderId=result.order.id;
                        if(!newOrder.agencia_id&&!newOrder.domiciliario_id){
                          const existing=clients.find(c=>c.phone===newOrder.phone);
                          if(existing){await db.patch("clients",existing.id,{total_orders:(existing.total_orders||0)+1});setClients(prev=>prev.map(c=>c.id===existing.id?{...c,total_orders:(c.total_orders||0)+1}:c));}
                          else if(newOrder.client_name){const nc=await db.post("clients",{name:newOrder.client_name,phone:newOrder.phone,email:"",total_orders:1});if(Array.isArray(nc))setClients(prev=>[nc[0],...prev]);}
                        }
                        await loadData();
                        const freshOrders=await db.get("orders");
                        const freshOrder=Array.isArray(freshOrders)?freshOrders.find(ord=>ord.id===orderId):null;
                        const freshItems=await db.get("order_items",`&order_id=eq.${orderId}`);
                        const itemsMap={[orderId]:Array.isArray(freshItems)?freshItems:[]};
                        setOrderItems(prev=>({...prev,...itemsMap}));
                        if(freshOrder){ printOrderQZ({...freshOrder},itemsMap); db.patch("orders",freshOrder.id,{recibo_enviado:"impreso"}).catch(()=>{}); setOrders(prev=>prev.map(ord=>ord.id===freshOrder.id?{...ord,recibo_enviado:"impreso"}:ord)); fotoP.then(b=>subirFotoAuto(b,"ingreso",[freshOrder.order_number])); }
                      } else if (result.ok && result.offline) {
                        printOrderQZ(result.order, result.itemsMap);
                      }
                      setNewOrder({...emptyOrder,delivery_date:getDeliveryDefault()}); lastAutoNotesRef.current = "";
                      setItems([{...emptyItem,price:precioDefaults[emptyItem.garment_type]||""}]);
                      setSaving(false);
                      setTimeout(()=>{phoneInputRef.current?.focus();},50);
                    }} disabled={saving||!newOrder.client_name} style={{ ...btn,flex:1,minWidth:120,background:"linear-gradient(135deg,#66BB6A,#388E3C)",color:"#fff",padding:12,fontSize:15,fontWeight:800,opacity:saving||!newOrder.client_name?0.6:1 }}>
                      {saving?"Guardando...":"🖨️ Guardar e Imprimir"}
                    </button>
                  </div>
              </>
            )}

            {modal === "newExpense" && (
              <>
                <h3 style={{ margin:"0 0 20px",fontSize:21 }}>💰 Nuevo Gasto</h3>
                <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>CONCEPTO</label><input style={inp} placeholder="Ej: Detergente" value={newExpense.concept} onChange={e=>setNewExpense(p=>({...p,concept:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>CATEGORÍA</label><select style={inp} value={newExpense.category} onChange={e=>setNewExpense(p=>({...p,category:e.target.value}))}>{["insumos","servicios","mantenimiento","otros"].map(c=><option key={c} value={c} style={{ background:"#1a1a2e",color:"#fff" }}>{c.charAt(0).toUpperCase()+c.slice(1)}</option>)}</select></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:8 }}>MÉTODO DE PAGO</label><div style={{ display:"flex",gap:10 }}>{[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt=><label key={opt.value} onClick={()=>setNewExpense(p=>({...p,payment_method:opt.value}))} style={{ flex:1,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:14,fontWeight:600,background:newExpense.payment_method===opt.value?"rgba(79,195,247,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${newExpense.payment_method===opt.value?"#4FC3F7":"var(--border)"}`,borderRadius:10,padding:"10px 6px",color:newExpense.payment_method===opt.value?"#4FC3F7":"var(--text-muted)" }}>{opt.label}</label>)}</div></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>MONTO ($)</label><input style={inp} type="number" placeholder="0" value={newExpense.amount} onChange={e=>setNewExpense(p=>({...p,amount:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>FECHA</label><input style={{ ...inp,colorScheme:"dark" }} type="date" value={newExpense.date} onChange={e=>setNewExpense(p=>({...p,date:e.target.value}))} /></div>
                  <button onClick={addExpense} disabled={saving} style={{ ...btn,background:"linear-gradient(135deg,#EF5350,#B71C1C)",color:"#fff",padding:12,opacity:saving?0.7:1 }}>{saving?"Guardando...":"Guardar Gasto"}</button>
                </div>
              </>
            )}

            {modal === "newAdvance" && (
              <>
                <h3 style={{ margin:"0 0 20px",fontSize:21 }}>💸 Registrar Adelanto</h3>
                <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
                  <div>
                    <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>EMPLEADO</label>
                    <select style={inp} value={newAdvance.employee_id} onChange={e=>setNewAdvance(p=>({...p,employee_id:e.target.value}))}>
                      <option value="" style={{ background:"#1a1a2e",color:"#fff" }}>Selecciona un empleado...</option>
                      {employees.map(emp => <option key={emp.id} value={emp.id} style={{ background:"#1a1a2e",color:"#fff" }}>{emp.name}</option>)}
                    </select>
                  </div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>MONTO ($)</label><input style={inp} type="number" placeholder="0" value={newAdvance.amount} onChange={e=>setNewAdvance(p=>({...p,amount:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:8 }}>MÉTODO DE PAGO</label><div style={{ display:"flex",gap:10 }}>{[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt=><label key={opt.value} onClick={()=>setNewAdvance(p=>({...p,payment_method:opt.value}))} style={{ flex:1,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:14,fontWeight:600,background:newAdvance.payment_method===opt.value?"rgba(255,213,79,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${newAdvance.payment_method===opt.value?"#FFD54F":"var(--border)"}`,borderRadius:10,padding:"10px 6px",color:newAdvance.payment_method===opt.value?"var(--warning-text)":"var(--text-muted)" }}>{opt.label}</label>)}</div></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>FECHA</label><input style={{ ...inp,colorScheme:"dark" }} type="date" value={newAdvance.date} onChange={e=>setNewAdvance(p=>({...p,date:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOTA (opcional)</label><input style={inp} placeholder="Ej: Adelanto para transporte" value={newAdvance.note} onChange={e=>setNewAdvance(p=>({...p,note:e.target.value}))} /></div>
                  <button onClick={addAdvance} disabled={saving||!newAdvance.employee_id||!newAdvance.amount} style={{ ...btn,background:"linear-gradient(135deg,#FFD54F,#F57F17)",color:"#000",padding:12,opacity:(saving||!newAdvance.employee_id||!newAdvance.amount)?0.5:1 }}>{saving?"Guardando...":"Guardar Adelanto"}</button>
                </div>
              </>
            )}

            {modal === "newDonationLoss" && (
              <>
                <h3 style={{ margin:"0 0 20px",fontSize:21 }}>🎁 Registrar Donación o Pérdida</h3>
                <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
                  <div>
                    <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:8 }}>TIPO</label>
                    <div style={{ display:"flex",gap:10 }}>
                      <label onClick={()=>setNewDonationLoss(p=>({...p,type:"donacion"}))} style={{ flex:1,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:15,fontWeight:600,background:newDonationLoss.type==="donacion"?"rgba(199,146,234,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${newDonationLoss.type==="donacion"?"#C792EA":"var(--border)"}`,borderRadius:10,padding:"10px 6px",color:newDonationLoss.type==="donacion"?"#C792EA":"var(--text-muted)" }}>🎁 Donación</label>
                      <label onClick={()=>setNewDonationLoss(p=>({...p,type:"perdida"}))} style={{ flex:1,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:15,fontWeight:600,background:newDonationLoss.type==="perdida"?"rgba(239,83,80,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${newDonationLoss.type==="perdida"?"#EF5350":"var(--border)"}`,borderRadius:10,padding:"10px 6px",color:newDonationLoss.type==="perdida"?"#EF5350":"var(--text-muted)" }}>⚠️ Pérdida</label>
                    </div>
                  </div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>DESCRIPCIÓN</label><input style={inp} placeholder="Ej: Bolsa de ropa vieja sin reclamar" value={newDonationLoss.description} onChange={e=>setNewDonationLoss(p=>({...p,description:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>CANTIDAD DE PRENDAS</label><input style={inp} type="number" min={0} placeholder="0" value={newDonationLoss.quantity} onChange={e=>setNewDonationLoss(p=>({...p,quantity:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>VALOR ESTIMADO ($)</label><input style={inp} type="number" min={0} placeholder="0" value={newDonationLoss.estimated_value} onChange={e=>setNewDonationLoss(p=>({...p,estimated_value:e.target.value}))} /></div>
                  {newDonationLoss.type==="donacion" && <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>FUNDACIÓN (opcional)</label><input style={inp} placeholder="Nombre de la fundación" value={newDonationLoss.foundation_name} onChange={e=>setNewDonationLoss(p=>({...p,foundation_name:e.target.value}))} /></div>}
                  <div>
                    <label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}># DE ORDEN (opcional)</label>
                    <input style={inp} placeholder="Ej: S069018" value={shownOrderNum(newDonationLoss.order_number)} onChange={e=>setNewDonationLoss(p=>({...p,order_number:e.target.value}))} onBlur={e=>{
                      const found = findOrderByNum(orders, e.target.value);
                      if (found && !newDonationLoss.client_name) setNewDonationLoss(p=>({...p,client_name:found.client_name}));
                    }} />
                  </div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>CLIENTE (opcional)</label><input style={inp} placeholder="Nombre del cliente" value={newDonationLoss.client_name} onChange={e=>setNewDonationLoss(p=>({...p,client_name:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>FECHA</label><input style={{ ...inp,colorScheme:"dark" }} type="date" value={newDonationLoss.date} onChange={e=>setNewDonationLoss(p=>({...p,date:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOTAS (opcional)</label><input style={inp} placeholder="Detalles adicionales" value={newDonationLoss.notes} onChange={e=>setNewDonationLoss(p=>({...p,notes:e.target.value}))} /></div>
                  <button onClick={addDonationLoss} disabled={saving||!newDonationLoss.description} style={{ ...btn,background:"linear-gradient(135deg,#C792EA,#9B59B6)",color:"#fff",padding:12,opacity:(saving||!newDonationLoss.description)?0.5:1 }}>{saving?"Guardando...":"Guardar Registro"}</button>
                </div>
              </>
            )}

            {modal === "reciboOpciones" && savedOrder && (
              <>
                <div style={{ textAlign:"center",marginBottom:24 }}>
                  <div style={{ fontSize:55,marginBottom:8 }}>✅</div>
                  <h3 style={{ margin:"0 0 4px",fontSize:23,fontWeight:800,color:"#66BB6A" }}>¡Orden guardada!</h3>
                  <div style={{ fontSize:15,color:"var(--text-muted)",marginTop:4 }}>
                    <span style={{ background:"rgba(79,195,247,0.15)",color:"#4FC3F7",fontWeight:800,padding:"2px 10px",borderRadius:6 }}>{shownOrderNum(savedOrder.order.order_number)||"—"}</span>
                    {" · "}{savedOrder.order?.client_name}
                  </div>
                  <div style={{ fontSize:16,color:"#66BB6A",fontWeight:700,marginTop:6 }}>${Math.round(Number(savedOrder.order?.price||0))}</div>
                </div>
                <p style={{ fontSize:15,color:"var(--text-muted)",textAlign:"center",marginBottom:20 }}>¿Cómo quieres entregar el comprobante al cliente?</p>
                <div style={{ display:"flex",flexDirection:"column",gap:10 }}>
                  <button onClick={async () => {
                    printOrderQZ(savedOrder.order, savedOrder.itemsMap, 1);
                    await db.patch("orders", savedOrder.order.id, { recibo_enviado: "impreso" });
                    setOrders(prev => prev.map(o => o.id === savedOrder.order.id ? { ...o, recibo_enviado: "impreso" } : o));
                  }} style={{ ...btn,background:"linear-gradient(135deg,#4FC3F7,#0288D1)",color:"#fff",padding:14,fontSize:16,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",gap:8 }}>
                    🖨️ Imprimir recibo físico
                  </button>
                  <button onClick={async () => {
                    const o = savedOrder.order;
                    await generateReciboImage(o, savedOrder.itemsMap);
                    const phone = (o.phone||"").replace(/[^0-9]/g,"");
                    const partes = ["Hola " + o.client_name + ", adjunto su recibo de " + negocioNombre + ".","Orden: " + shownOrderNum(o.order_number),"Total: $" + Math.round(Number(o.price)),"Entrega: " + (o.delivery_date||""),"Gracias por preferirnos!"];
                    const msg = partes.join(String.fromCharCode(10));
                    openExternal(getWhatsAppUrl(negocioPais + phone, msg));
                    await db.patch("orders", o.id, { recibo_enviado: "whatsapp" });
                    setOrders(prev => prev.map(ord => ord.id === o.id ? { ...ord, recibo_enviado: "whatsapp" } : ord));
                  }} style={{ ...btn,background:"linear-gradient(135deg,#25D366,#128C7E)",color:"#fff",padding:14,fontSize:16,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",gap:8 }}>
                    📱 Generar imagen y abrir WhatsApp
                  </button>
                  <button onClick={() => { setModal(null); setSavedOrder(null); }} style={{ ...btn,background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",padding:12,fontSize:15 }}>
                    📋 Sin recibo por ahora
                  </button>
                </div>
              </>
            )}

            {modal === "newClient" && (
              <>
                <h3 style={{ margin:"0 0 20px",fontSize:21 }}>👤 Nuevo Cliente</h3>
                <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOMBRE</label><input style={inp} placeholder="Nombre completo" value={newClient.name} onChange={e=>setNewClient(p=>({...p,name:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TELÉFONO</label><input style={inp} placeholder="555-0000" value={newClient.phone} onChange={e=>setNewClient(p=>({...p,phone:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>EMAIL</label><input style={inp} type="email" placeholder="correo@email.com" value={newClient.email} onChange={e=>setNewClient(p=>({...p,email:e.target.value}))} /></div>
                  <button onClick={addClient} disabled={saving} style={{ ...btn,background:"linear-gradient(135deg,#66BB6A,#388E3C)",color:"#fff",padding:12,opacity:saving?0.7:1 }}>{saving?"Guardando...":"Guardar Cliente"}</button>
                </div>
              </>
            )}

            {modal === "newAgency" && (
              <>
                <h3 style={{ margin:"0 0 20px",fontSize:21 }}>🏢 Nueva Agencia</h3>
                <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOMBRE DE LA AGENCIA</label><input style={inp} placeholder="Ej: Lavandería El Rápido" value={newAgency.name} onChange={e=>setNewAgency(p=>({...p,name:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>PERSONA DE CONTACTO</label><input style={inp} placeholder="Nombre del contacto" value={newAgency.contact_name} onChange={e=>setNewAgency(p=>({...p,contact_name:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TELÉFONO</label><input style={inp} placeholder="555-0000" value={newAgency.phone} onChange={e=>setNewAgency(p=>({...p,phone:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>DIRECCIÓN</label><input style={inp} placeholder="Dirección de la agencia" value={newAgency.address} onChange={e=>setNewAgency(p=>({...p,address:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>% DE DESCUENTO (opcional)</label><input style={inp} type="number" min={0} max={100} placeholder="Ej: 15" value={newAgency.discount_percent} onChange={e=>setNewAgency(p=>({...p,discount_percent:e.target.value}))} /><span style={{ fontSize:13,color:"var(--text-dim)" }}>El precio de sus órdenes se calcula automático con este descuento aplicado.</span></div>
                  <button onClick={addAgency} disabled={saving||!newAgency.name} style={{ ...btn,background:"linear-gradient(135deg,#FF8A65,#E64A19)",color:"#fff",padding:12,opacity:(saving||!newAgency.name)?0.6:1 }}>{saving?"Guardando...":"Guardar Agencia"}</button>
                </div>
              </>
            )}

            {modal === "newDomiciliario" && (
              <>
                <h3 style={{ margin:"0 0 20px",fontSize:21 }}>🛵 Nuevo Domiciliario</h3>
                <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOMBRE</label><input style={inp} placeholder="Nombre del domiciliario" value={newDomiciliario.name} onChange={e=>setNewDomiciliario(p=>({...p,name:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>PERSONA DE CONTACTO</label><input style={inp} placeholder="Si aplica" value={newDomiciliario.contact_name} onChange={e=>setNewDomiciliario(p=>({...p,contact_name:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TELÉFONO</label><input style={inp} placeholder="555-0000" value={newDomiciliario.phone} onChange={e=>setNewDomiciliario(p=>({...p,phone:e.target.value}))} /></div>
                  <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>DIRECCIÓN</label><input style={inp} placeholder="Si aplica" value={newDomiciliario.address} onChange={e=>setNewDomiciliario(p=>({...p,address:e.target.value}))} /></div>
                  <button onClick={addDomiciliario} disabled={saving||!newDomiciliario.name} style={{ ...btn,background:"linear-gradient(135deg,#66BB6A,#388E3C)",color:"#fff",padding:12,opacity:(saving||!newDomiciliario.name)?0.6:1 }}>{saving?"Guardando...":"Guardar Domiciliario"}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ABONO MODAL */}
      {abonoModal && (
        <div onClick={() => setAbonoModal(null)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:16,padding:28,width:400,maxWidth:"92vw",border:"1px solid #FFD54F",fontFamily:"'Segoe UI',sans-serif" }}>
            <h3 style={{ margin:"0 0 4px",fontSize:21,color:"var(--text-primary)" }}>💰 Registrar Abono</h3>
            <div style={{ marginBottom:16 }}>
              <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:4 }}>
                <span style={{ background:"rgba(79,195,247,0.15)",color:"#4FC3F7",fontWeight:800,padding:"2px 10px",borderRadius:6 }}>{shownOrderNum(abonoModal.order_number)}</span>
                <span style={{ fontWeight:600 }}>{abonoModal.client_name}</span>
              </div>
              <div style={{ display:"flex",gap:16,background:"var(--bg-app)",borderRadius:8,padding:"10px 14px",fontSize:15 }}>
                <div><div style={{ color:"var(--text-muted)",fontSize:13 }}>TOTAL ORDEN</div><div style={{ fontWeight:800,color:"var(--text-primary)" }}>${Math.round(Number(abonoModal.price)).toLocaleString()}</div></div>
                <div><div style={{ color:"var(--text-muted)",fontSize:13 }}>ABONADO</div><div style={{ fontWeight:800,color:"#66BB6A" }}>${Math.round(getAbonado(abonoModal.id)).toLocaleString()}</div></div>
                <div><div style={{ color:"var(--text-muted)",fontSize:13 }}>SALDO</div><div style={{ fontWeight:800,color:"var(--warning-text)" }}>${Math.round(getSaldo(abonoModal)).toLocaleString()}</div></div>
              </div>
            </div>
            {abonos.filter(a=>a.order_id===abonoModal.id).length > 0 && (
              <div style={{ marginBottom:16 }}>
                <div style={{ fontSize:13,color:"var(--text-muted)",fontWeight:600,marginBottom:6 }}>ABONOS ANTERIORES</div>
                {abonos.filter(a=>a.order_id===abonoModal.id).map(a=>(
                  <div key={a.id} style={{ display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 10px",background:"var(--bg-app)",borderRadius:8,marginBottom:4,fontSize:14 }}>
                    <span style={{ color:"var(--text-muted)" }}>{a.date} · {a.employee}</span>
                    <div style={{ display:"flex",alignItems:"center",gap:8 }}>
                      <span style={{ fontWeight:700,color:"#66BB6A" }}>${Math.round(Number(a.amount)).toLocaleString()}</span>
                      <button onClick={()=>deleteAbono(a)} title="Eliminar abono" style={{ background:"rgba(239,83,80,0.15)",color:"#EF5350",border:"none",borderRadius:6,padding:"3px 7px",fontSize:13,cursor:"pointer" }}>🗑</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>MONTO DEL ABONO</label>
                <input type="number" style={{ padding:"10px 12px",borderRadius:8,border:"1px solid #FFD54F",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:18,fontWeight:700,width:"100%",boxSizing:"border-box" }} placeholder="0" value={newAbono.amount} onChange={e=>setNewAbono(p=>({...p,amount:e.target.value}))} autoFocus />
                {newAbono.amount && Number(newAbono.amount) > 0 && <div style={{ fontSize:13,color:"var(--text-muted)",marginTop:4 }}>Saldo restante: <strong style={{ color:"var(--warning-text)" }}>${Math.max(0,Math.round(getSaldo(abonoModal)-Number(newAbono.amount))).toLocaleString()}</strong></div>}
              </div>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:6 }}>FECHA DEL ABONO</label>
                <input type="date" value={newAbono.date||today} onChange={e=>setNewAbono(p=>({...p,date:e.target.value}))} style={{ ...inp,colorScheme:"dark",width:"100%" }} />
                <div style={{ fontSize:13,color:"var(--text-dim)",marginTop:4 }}>Si este pago ya se hizo antes de hoy (ej: recibo antiguo que ya traía un abono), pon la fecha real — así no infla el cuadre de caja de hoy.</div>
              </div>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:6 }}>MÉTODO DE PAGO</label>
                <div style={{ display:"flex",gap:8 }}>
                  {[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt=>(
                    <label key={opt.value} onClick={()=>setNewAbono(p=>({...p,payment_method:opt.value}))} style={{ flex:1,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:13,fontWeight:600,background:newAbono.payment_method===opt.value?"rgba(255,213,79,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${newAbono.payment_method===opt.value?"#FFD54F":"var(--border)"}`,borderRadius:8,padding:"8px 4px",color:newAbono.payment_method===opt.value?"var(--warning-text)":"var(--text-muted)" }}>{opt.label}</label>
                  ))}
                </div>
              </div>
              <div style={{ display:"flex",gap:10,marginTop:4 }}>
                <button onClick={()=>setAbonoModal(null)} style={{ flex:1,padding:12,borderRadius:8,border:"none",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",fontWeight:600,cursor:"pointer",fontSize:15 }}>Cancelar</button>
                <button onClick={async () => {
                  if (!newAbono.amount || Number(newAbono.amount) <= 0) { alert("Ingresa un monto válido"); return; }
                  const abono = { order_id: abonoModal.id, amount: Number(newAbono.amount), payment_method: newAbono.payment_method, date: newAbono.date||today, employee: user.name };
                  const res = await db.post("abonos", abono);
                  if (Array.isArray(res) && res[0]) {
                    setAbonos(prev => [...prev, res[0]]);
                    setNewAbono({ amount:"", payment_method:"efectivo", date: today });
                    alert("✅ Abono registrado correctamente");
                  }
                }} disabled={!newAbono.amount||Number(newAbono.amount)<=0} style={{ flex:2,padding:12,borderRadius:8,border:"none",background:"linear-gradient(135deg,#FFD54F,#F57F17)",color:"#000",fontWeight:800,cursor:"pointer",fontSize:15,opacity:!newAbono.amount||Number(newAbono.amount)<=0?0.5:1 }}>
                  💰 Guardar Abono
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PASSWORD PROMPT MODAL (masked) */}
      {passwordPrompt && (
        <div onClick={() => { passwordPrompt.resolve(null); setPasswordPrompt(null); }} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:400,padding:16 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:16,padding:28,width:340,maxWidth:"90vw",border:"1px solid #EF5350" }}>
            <h3 style={{ margin:"0 0 16px",fontSize:18,color:"var(--text-primary)" }}>🔒 {passwordPrompt.message}</h3>
            <input
              type="password"
              autoFocus
              value={passwordPromptValue}
              onChange={e=>setPasswordPromptValue(e.target.value)}
              onKeyDown={e=>{
                if(e.key==="Enter"){ passwordPrompt.resolve(passwordPromptValue); setPasswordPrompt(null); }
                if(e.key==="Escape"){ passwordPrompt.resolve(null); setPasswordPrompt(null); }
              }}
              style={{ width:"100%",padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:18,boxSizing:"border-box",marginBottom:16 }}
            />
            <div style={{ display:"flex",gap:10 }}>
              <button onClick={()=>{ passwordPrompt.resolve(null); setPasswordPrompt(null); }} style={{ flex:1,padding:10,borderRadius:8,border:"none",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",fontWeight:600,cursor:"pointer",fontSize:15 }}>Cancelar</button>
              <button onClick={()=>{ passwordPrompt.resolve(passwordPromptValue); setPasswordPrompt(null); }} style={{ flex:2,padding:10,borderRadius:8,border:"none",background:"linear-gradient(135deg,#EF5350,#B71C1C)",color:"#fff",fontWeight:800,cursor:"pointer",fontSize:15 }}>Confirmar</button>
            </div>
          </div>
        </div>
      )}

      {/* MARK PAID AT INTAKE MODAL */}
      {markPaidModal && (
        <div onClick={() => setMarkPaidModal(null)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:16,padding:28,width:400,maxWidth:"92vw",border:"1px solid #66BB6A",fontFamily:"'Segoe UI',sans-serif" }}>
            <h3 style={{ margin:"0 0 4px",fontSize:21,color:"var(--text-primary)" }}>{markPaidModal.paid_at_intake ? "✏️💰 Corregir Método de Pago" : "✅💰 Marcar como Pagada al Recibir"}</h3>
            <div style={{ marginBottom:16 }}>
              <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:8 }}>
                <span style={{ background:"rgba(79,195,247,0.15)",color:"#4FC3F7",fontWeight:800,padding:"2px 10px",borderRadius:6 }}>{shownOrderNum(markPaidModal.order_number)}</span>
                <span style={{ fontWeight:600 }}>{markPaidModal.client_name}</span>
              </div>
              <p style={{ fontSize:15,color:"var(--text-muted)",margin:0 }}>{markPaidModal.paid_at_intake ? `Esta orden ya está marcada como pagada (\$${Math.round(Number(markPaidModal.price)).toLocaleString()}). Elige el método correcto — el número de la orden no cambia.` : `El cliente pagó \$${Math.round(Number(markPaidModal.price)).toLocaleString()} al dejar la ropa (hoy). Esto va a contar la plata el día de hoy, aunque venga a recoger después.`}</p>
            </div>
            <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:6 }}>MÉTODO DE PAGO</label>
                <div style={{ display:"flex",gap:8,flexWrap:"wrap" }}>
                  {[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt=>(
                    <label key={opt.value} onClick={()=>setMarkPaidMethod(opt.value)} style={{ flex:"1 1 30%",display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:13,fontWeight:600,background:markPaidMethod===opt.value?"rgba(102,187,106,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${markPaidMethod===opt.value?"#66BB6A":"var(--border)"}`,borderRadius:8,padding:"8px 4px",color:markPaidMethod===opt.value?"#66BB6A":"var(--text-muted)" }}>{opt.label}</label>
                  ))}
                </div>
              </div>
              <div style={{ display:"flex",gap:10,marginTop:4 }}>
                <button onClick={()=>setMarkPaidModal(null)} style={{ flex:1,padding:12,borderRadius:8,border:"none",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",fontWeight:600,cursor:"pointer",fontSize:15 }}>Cancelar</button>
                <button onClick={confirmarMarcarPagada} style={{ flex:2,padding:12,borderRadius:8,border:"none",background:"linear-gradient(135deg,#66BB6A,#388E3C)",color:"#fff",fontWeight:800,cursor:"pointer",fontSize:15 }}>{markPaidModal.paid_at_intake ? "✏️ Guardar Corrección" : "✅ Confirmar Pago"}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL / HISTORIC ORDER MODAL */}
      {showManualOrder && (
        <div onClick={() => setShowManualOrder(false)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200,padding:16 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:16,padding:28,width:640,maxWidth:"92vw",maxHeight:"88vh",overflowY:"auto",border:"1px solid #4FC3F7",fontFamily:"'Segoe UI',sans-serif" }}>
            <h3 style={{ margin:"0 0 4px",fontSize:21,color:"var(--text-primary)" }}>🗂 Crear Orden Manual / Histórica</h3>
            <p style={{ fontSize:14,color:"var(--text-muted)",margin:"0 0 16px" }}>Para recibos viejos que no quedaron en la migración. Escribe el número y la fecha exacta del recibo físico.</p>
            <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}># DE RECIBO (ej: S054210)</label>
                <input ref={manualOrderNumberRef} style={inp} placeholder="S000000" value={shownOrderNum(newManualOrder.order_number)} onChange={e=>setNewManualOrder(p=>({...p,order_number:e.target.value}))} />
              </div>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>CLIENTE</label>
                <input style={inp} placeholder="Nombre del cliente" value={newManualOrder.client_name} onChange={e=>setNewManualOrder(p=>({...p,client_name:e.target.value}))} />
              </div>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TELÉFONO (opcional)</label>
                <input style={inp} placeholder="3001234567" value={newManualOrder.phone} onChange={e=>setNewManualOrder(p=>({...p,phone:e.target.value}))} />
              </div>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>DESCRIPCIÓN DE LA PRENDA (opcional)</label>
                <input style={inp} placeholder="Ej: 2 camisas, 1 pantalón" value={newManualOrder.garment_desc} onChange={e=>setNewManualOrder(p=>({...p,garment_desc:e.target.value}))} />
              </div>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>PRECIO TOTAL</label>
                <input style={inp} type="number" min={0} placeholder="0" value={newManualOrder.price} onChange={e=>setNewManualOrder(p=>({...p,price:e.target.value}))} />
              </div>
              <div>
                <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>FECHA DE INGRESO (la del recibo)</label>
                <input type="date" style={{ ...inp,colorScheme:"dark" }} value={newManualOrder.date} onChange={e=>setNewManualOrder(p=>({...p,date:e.target.value}))} />
              </div>
              <label onClick={()=>setNewManualOrder(p=>({...p,already_delivered:!p.already_delivered}))} style={{ display:"flex",alignItems:"center",gap:10,cursor:"pointer",background:newManualOrder.already_delivered?"rgba(102,187,106,0.1)":"rgba(255,255,255,0.04)",border:`1px solid ${newManualOrder.already_delivered?"#66BB6A":"var(--border)"}`,borderRadius:10,padding:"10px 14px" }}>
                <input type="checkbox" checked={newManualOrder.already_delivered} onChange={e=>setNewManualOrder(p=>({...p,already_delivered:e.target.checked}))} style={{ width:18,height:18,accentColor:"#66BB6A" }} />
                <div><div style={{ fontWeight:600,color:newManualOrder.already_delivered?"#66BB6A":"var(--text-muted)" }}>✅ Ya fue entregada / el cliente ya se la llevó</div><div style={{ fontSize:13,color:"var(--text-dim)" }}>Como tu caso: la ropa ya salió y ya te pagaron.</div></div>
              </label>
              {newManualOrder.already_delivered && <>
                <div>
                  <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:4 }}>FECHA DE ENTREGA</label>
                  <input type="date" style={{ ...inp,colorScheme:"dark" }} value={newManualOrder.delivered_at} onChange={e=>setNewManualOrder(p=>({...p,delivered_at:e.target.value}))} />
                </div>
                <div>
                  <label style={{ fontSize:13,color:"var(--text-muted)",display:"block",marginBottom:8 }}>MÉTODO DE PAGO</label>
                  <div style={{ display:"flex",gap:8,flexWrap:"wrap" }}>
                    {[{value:"efectivo",label:"💵 Efectivo"},{value:"nequi",label:"📱 Nequi"},{value:"daviplata",label:"💜 Daviplata"},{value:"breb",label:"🔵 Bre-b"},{value:"tarjeta",label:"💳 Tarjeta"}].map(opt=>(
                      <label key={opt.value} onClick={()=>setNewManualOrder(p=>({...p,payment_method:opt.value}))} style={{ flex:"1 1 30%",display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:13,fontWeight:600,background:newManualOrder.payment_method===opt.value?"rgba(102,187,106,0.15)":"rgba(255,255,255,0.04)",border:`2px solid ${newManualOrder.payment_method===opt.value?"#66BB6A":"var(--border)"}`,borderRadius:8,padding:"8px 4px",color:newManualOrder.payment_method===opt.value?"#66BB6A":"var(--text-muted)" }}>{opt.label}</label>
                    ))}
                  </div>
                </div>
              </>}
              <div style={{ display:"flex",gap:10,marginTop:4 }}>
                <button onClick={()=>setShowManualOrder(false)} style={{ flex:1,padding:12,borderRadius:8,border:"none",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",fontWeight:600,cursor:"pointer",fontSize:15 }}>Cancelar</button>
                <button onClick={addManualOrder} disabled={savingManualOrder} style={{ flex:2,padding:12,borderRadius:8,border:"none",background:"linear-gradient(135deg,#4FC3F7,#0288D1)",color:"#fff",fontWeight:800,cursor:"pointer",fontSize:15,opacity:savingManualOrder?0.7:1 }}>{savingManualOrder?"Creando...":"🗂 Crear Orden"}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EDIT EMPLOYEE MODAL */}
      {editingEmployee && (
        <div onClick={() => setEditingEmployee(null)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:16,padding:28,width:400,maxWidth:"92vw",border:"1px solid #FFD54F",fontFamily:"'Segoe UI',sans-serif" }}>
            <h3 style={{ margin:"0 0 20px",fontSize:21,color:"var(--text-primary)" }}>✏️ Editar Usuario</h3>
            <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOMBRE</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingEmployee.name} onChange={e=>setEditingEmployee(p=>({...p,name:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>PIN</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} type="password" maxLength={6} value={editingEmployee.pin} onChange={e=>setEditingEmployee(p=>({...p,pin:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>ROL</label><select style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingEmployee.role} onChange={e=>setEditingEmployee(p=>({...p,role:e.target.value}))}><option value="employee" style={{ background:"#1a1a2e",color:"#fff" }}>👤 Empleado</option><option value="admin" style={{ background:"#1a1a2e",color:"#fff" }}>👑 Administrador</option></select></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TURNO</label><select style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingEmployee.turno||"mañana"} onChange={e=>setEditingEmployee(p=>({...p,turno:e.target.value}))}><option value="mañana" style={{ background:"#1a1a2e",color:"#fff" }}>🌅 Mañana</option><option value="tarde" style={{ background:"#1a1a2e",color:"#fff" }}>🌆 Tarde</option><option value="noche" style={{ background:"#1a1a2e",color:"#fff" }}>🌙 Noche</option><option value="completo" style={{ background:"#1a1a2e",color:"#fff" }}>⏰ Día completo</option></select></div>
              <div style={{ display:"flex",gap:10,marginTop:8 }}>
                <button onClick={()=>setEditingEmployee(null)} style={{ flex:1,padding:12,borderRadius:8,border:"none",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",fontWeight:600,cursor:"pointer",fontSize:15 }}>Cancelar</button>
                <button onClick={updateEmployee} style={{ flex:2,padding:12,borderRadius:8,border:"none",background:"linear-gradient(135deg,#FFD54F,#F57F17)",color:"#000",fontWeight:800,cursor:"pointer",fontSize:15 }}>💾 Guardar cambios</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TOTAL PRENDAS MODAL */}
      {showTotalPrendas && (
        <div onClick={() => setShowTotalPrendas(false)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:250 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:20,padding:32,width:360,maxWidth:"92vw",border:"1px solid rgba(255,213,79,0.4)",boxShadow:"0 8px 40px rgba(0,0,0,0.6)",fontFamily:"'Segoe UI',sans-serif" }}>
            <div style={{ textAlign:"center",marginBottom:24 }}>
              <div style={{ fontSize:55,marginBottom:8 }}>👕</div>
              <h2 style={{ margin:0,fontSize:23,fontWeight:800,color:"var(--text-primary)" }}>Total de Prendas del Día</h2>
              <p style={{ margin:"6px 0 0",fontSize:15,color:"var(--text-muted)" }}>{filterDate}</p>
            </div>
            <div style={{ background:"var(--bg-app)",borderRadius:14,padding:20,marginBottom:20 }}>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12,paddingBottom:12,borderBottom:"1px solid var(--bg-surface)" }}><span style={{ color:"var(--text-muted)",fontSize:15 }}>Ingresos del día</span><span style={{ fontWeight:700,color:"#66BB6A",fontSize:18 }}>${Math.round(todayRevenue)}</span></div>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12,paddingBottom:12,borderBottom:"1px solid var(--bg-surface)" }}><span style={{ color:"var(--text-muted)",fontSize:15 }}>Precio por prenda</span><span style={{ fontWeight:700,color:"var(--warning-text)",fontSize:18 }}>${precioPrend.toLocaleString()}</span></div>
              <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center" }}><span style={{ color:"var(--text-muted)",fontSize:15 }}>Total prendas estimado</span><span style={{ fontWeight:800,color:"#4FC3F7",fontSize:32 }}>{precioPrend>0?Math.round(todayRevenue/precioPrend):0}</span></div>
            </div>
            <div style={{ background:"rgba(79,195,247,0.06)",border:"1px solid rgba(79,195,247,0.2)",borderRadius:10,padding:"10px 14px",marginBottom:20,textAlign:"center",fontSize:15,color:"var(--text-muted)" }}>
              ${Math.round(todayRevenue)} ÷ ${precioPrend.toLocaleString()} = <strong style={{ color:"#4FC3F7" }}>{precioPrend>0?Math.round(todayRevenue/precioPrend):0} prendas</strong>
            </div>
            {!editingPrecio
              ?<button onClick={()=>{setEditingPrecio(true);setTempPrecio(String(precioPrend));}} style={{ width:"100%",padding:"10px",borderRadius:10,border:"1px solid var(--border)",background:"transparent",color:"var(--text-muted)",cursor:"pointer",fontSize:15,marginBottom:12 }}>✏️ Cambiar precio por prenda (actual: ${precioPrend.toLocaleString()})</button>
              :<div style={{ marginBottom:12 }}><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:6 }}>NUEVO PRECIO POR PRENDA</label><div style={{ display:"flex",gap:8 }}><input type="number" value={tempPrecio} onChange={e=>setTempPrecio(e.target.value)} style={{ flex:1,padding:"10px 12px",borderRadius:8,border:"1px solid #FFD54F",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:18,fontWeight:700 }} autoFocus /><button onClick={()=>{const val=Number(tempPrecio);if(val>0){setPrecioPrend(val);try{localStorage.setItem("precioPrend",String(val));}catch{}}setEditingPrecio(false);}} style={{ padding:"10px 16px",borderRadius:8,border:"none",background:"#FFD54F",color:"#000",fontWeight:800,cursor:"pointer" }}>Guardar</button><button onClick={()=>setEditingPrecio(false)} style={{ padding:"10px 12px",borderRadius:8,border:"none",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",cursor:"pointer" }}>✕</button></div></div>
            }
            <button onClick={()=>setShowTotalPrendas(false)} style={{ width:"100%",padding:12,borderRadius:10,border:"none",background:"linear-gradient(135deg,#FFD54F,#F57F17)",color:"#000",fontWeight:800,cursor:"pointer",fontSize:16 }}>Cerrar</button>
          </div>
        </div>
      )}


      {/* INFORME DIARIO MODAL */}
      {showInformeDiario && (
        <div onClick={() => setShowInformeDiario(false)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.8)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:400,fontFamily:"'Segoe UI',sans-serif" }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:20,padding:"clamp(14px,4vw,28px)",width:420,maxWidth:"92vw",maxHeight:"88vh",overflowY:"auto",border:"1px solid rgba(199,146,234,0.4)",boxShadow:"0 8px 40px rgba(0,0,0,0.8)" }}>
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16 }}>
              <h2 style={{ margin:0,fontSize:23,fontWeight:800,color:"#C792EA" }}>💳 Informe Diario</h2>
              <button onClick={()=>setShowInformeDiario(false)} style={{ background:"none",border:"none",color:"var(--text-muted)",fontSize:28,cursor:"pointer" }}>✕</button>
            </div>
            <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:20 }}>
              <button onClick={()=>{ const d=new Date(filterDate+"T00:00:00"); d.setDate(d.getDate()-1); setFilterDate(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`); }} style={{ ...btn,background:"rgba(199,146,234,0.15)",color:"#C792EA",padding:"8px 12px",fontSize:16 }}>‹</button>
              <input type="date" value={filterDate} onChange={e=>setFilterDate(e.target.value)} style={{ ...inp,colorScheme:"dark",flex:1,fontSize:15,textAlign:"center" }} />
              <button onClick={()=>{ const d=new Date(filterDate+"T00:00:00"); d.setDate(d.getDate()+1); setFilterDate(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`); }} style={{ ...btn,background:"rgba(199,146,234,0.15)",color:"#C792EA",padding:"8px 12px",fontSize:16 }}>›</button>
              {filterDate !== today && <button onClick={()=>setFilterDate(today)} style={{ ...btn,background:"rgba(102,187,106,0.15)",color:"#66BB6A",padding:"8px 12px",fontSize:14 }}>Hoy</button>}
            </div>

            {(() => {
              const entregadasHoy = orders.filter(o =>
                (o.status === "entregado" && o.delivered_at === filterDate && !o.paid_at_intake) ||
                (o.paid_at_intake && o.date === filterDate)
              );
              const metodos = [
                { key:"efectivo", label:"💵 Efectivo", color:"#66BB6A" },
                { key:"nequi", label:"📱 Nequi", color:"#C792EA" },
                { key:"daviplata", label:"💜 Daviplata", color:"#667EEA" },
                { key:"breb", label:"🔵 Bre-b", color:"#4FC3F7" },
                { key:"tarjeta", label:"💳 Tarjeta", color:"#FFA726" },
              ];
              const montoCobradoEnEntrega = (o) => o.paid_at_intake ? Number(o.price) : Math.max(0, Number(o.price) - getAbonado(o.id) - getParcialPagado(o.id));
              const totalGeneral = entregadasHoy.reduce((s,o) => s+montoCobradoEnEntrega(o), 0);
              const totalAbonos = abonos.filter(a => a.date === filterDate).reduce((s,a) => s+Number(a.amount), 0);
              const advancesHoy = advances.filter(a => a.date === filterDate);
              const totalAdvancesHoy = advancesHoy.reduce((s,a) => s+Number(a.amount), 0);
              const totalParcialesHoy = partialDeliveries.filter(p => p.date === filterDate).reduce((s,p) => s+Number(p.amount), 0);
              const netoCaja = totalGeneral + totalAbonos + totalParcialesHoy - totalAdvancesHoy;

              const baseHoy = getCajaBase(filterDate)?.amount || 0;
              const efectivoEntregas = entregadasHoy.filter(o => (o.payment_method||"efectivo")==="efectivo").reduce((s,o)=>s+montoCobradoEnEntrega(o),0);
              const efectivoAbonos = abonos.filter(a => a.date===filterDate && (a.payment_method||"efectivo")==="efectivo").reduce((s,a)=>s+Number(a.amount),0);
              const parcialesHoy = partialDeliveries.filter(p => p.date === filterDate);
              const efectivoParciales = parcialesHoy.filter(p => (p.payment_method||"efectivo")==="efectivo").reduce((s,p)=>s+Number(p.amount),0);
              const efectivoGastos = expenses.filter(e => e.date===filterDate && !e.eliminado && (e.payment_method||"efectivo")==="efectivo").reduce((s,e)=>s+Number(e.amount),0);
              const efectivoAdelantos = advancesHoy.filter(a => (a.payment_method||"efectivo")==="efectivo").reduce((s,a)=>s+Number(a.amount),0);
              const totalEnCaja = baseHoy + efectivoEntregas + efectivoAbonos + efectivoParciales - efectivoGastos - efectivoAdelantos;

              return <>
                {/* Base de caja */}
                <div style={{ background:"rgba(102,187,106,0.06)",border:"1px solid rgba(102,187,106,0.3)",borderRadius:10,padding:"14px 16px",marginBottom:16 }}>
                  <div style={{ fontSize:14,color:"var(--text-muted)",fontWeight:600,marginBottom:8 }}>💵 BASE DE CAJA (lo que le dejaste al empleado)</div>
                  {isAdmin ? (
                    <div style={{ display:"flex",gap:8 }}>
                      <input type="number" placeholder="0" value={cajaBaseInput} onChange={e=>setCajaBaseInput(e.target.value)} style={{ flex:1,padding:"10px 12px",borderRadius:8,border:"1px solid #66BB6A",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:18,fontWeight:700 }} />
                      <button onClick={()=>saveCajaBase(filterDate, cajaBaseInput||0)} disabled={savingBase} style={{ ...btn,background:"linear-gradient(135deg,#66BB6A,#388E3C)",color:"#fff",padding:"10px 18px",opacity:savingBase?0.7:1 }}>{savingBase?"Guardando...":"💾 Guardar"}</button>
                    </div>
                  ) : (
                    <div style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"#66BB6A",fontSize:18,fontWeight:700 }}>${Math.round(Number(cajaBaseInput)||0).toLocaleString()}</div>
                  )}
                </div>

                {/* Cuadre de caja (solo efectivo) */}
                <div style={{ background:"rgba(255,213,79,0.06)",border:"1px solid rgba(255,213,79,0.3)",borderRadius:10,padding:"14px 16px",marginBottom:16 }}>
                  <div style={{ fontSize:14,color:"var(--text-muted)",fontWeight:600,marginBottom:10 }}>🧮 CUADRE DE CAJA (solo efectivo)</div>
                  <div style={{ display:"flex",flexDirection:"column",gap:4,fontSize:15 }}>
                    <div style={{ display:"flex",justifyContent:"space-between" }}><span style={{ color:"var(--text-muted)" }}>Base inicial</span><span>${Math.round(baseHoy).toLocaleString()}</span></div>
                    <div style={{ display:"flex",justifyContent:"space-between" }}><span style={{ color:"var(--text-muted)" }}>+ Entregas en efectivo</span><span style={{ color:"#66BB6A" }}>${Math.round(efectivoEntregas).toLocaleString()}</span></div>
                    <div style={{ display:"flex",justifyContent:"space-between" }}><span style={{ color:"var(--text-muted)" }}>+ Abonos en efectivo</span><span style={{ color:"#66BB6A" }}>${Math.round(efectivoAbonos).toLocaleString()}</span></div>
                    <div style={{ display:"flex",justifyContent:"space-between" }}><span style={{ color:"var(--text-muted)" }}>+ Entregas parciales en efectivo</span><span style={{ color:"#66BB6A" }}>${Math.round(efectivoParciales).toLocaleString()}</span></div>
                    <div style={{ display:"flex",justifyContent:"space-between" }}><span style={{ color:"var(--text-muted)" }}>− Gastos en efectivo</span><span style={{ color:"#EF5350" }}>${Math.round(efectivoGastos).toLocaleString()}</span></div>
                    <div style={{ display:"flex",justifyContent:"space-between" }}><span style={{ color:"var(--text-muted)" }}>− Adelantos en efectivo</span><span style={{ color:"#EF5350" }}>${Math.round(efectivoAdelantos).toLocaleString()}</span></div>
                  </div>
                  <div style={{ borderTop:"1px solid rgba(255,213,79,0.3)",marginTop:10,paddingTop:10,display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                    <span style={{ fontWeight:700,color:"var(--warning-text)" }}>Total que debe haber en caja</span>
                    <span style={{ fontWeight:800,fontSize:25,color:"var(--warning-text)" }}>${Math.round(totalEnCaja).toLocaleString()}</span>
                  </div>
                </div>

                {/* Cajón monedero */}
                {(() => {
                  const aperturasHoy = cashDrawerLog.filter(l => l.date === filterDate);
                  return aperturasHoy.length > 0 && (
                    <div style={{ background:"rgba(79,195,247,0.06)",border:"1px solid rgba(79,195,247,0.3)",borderRadius:10,padding:"12px 16px",marginBottom:16 }}>
                      <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:aperturasHoy.length?8:0 }}>
                        <span style={{ fontSize:14,color:"var(--text-muted)",fontWeight:600 }}>🗄️ CAJÓN MONEDERO</span>
                        <span style={{ fontWeight:800,fontSize:18,color:"#4FC3F7" }}>{aperturasHoy.length} apertura{aperturasHoy.length!==1?"s":""} hoy</span>
                      </div>
                      <div style={{ display:"flex",flexDirection:"column",gap:3,maxHeight:120,overflowY:"auto" }}>
                        {aperturasHoy.map((l,i) => (
                          <div key={l.id||i} style={{ fontSize:13,color:"var(--text-muted)",display:"flex",justifyContent:"space-between" }}>
                            <span>{l.time} · {l.reason==="entrega"?"Entrega":l.reason==="entrega_multiple"?"Entregas varias":l.reason==="entrega_parcial"?"Entrega parcial":l.reason==="gasto"?"Gasto":"Otro"} {l.detail?`(${l.detail})`:""}</span>
                            <span>{l.employee}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Totales por método */}
                <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10,marginBottom:16 }}>
                  {metodos.map(m => {
                    const ordenesMetodo = entregadasHoy.filter(o => (o.payment_method||"efectivo") === m.key);
                    const total = ordenesMetodo.reduce((s,o) => s+montoCobradoEnEntrega(o), 0);
                    const count = ordenesMetodo.length;
                    const abonosMetodo = abonos.filter(a => a.date === filterDate && (a.payment_method||"efectivo") === m.key).reduce((s,a) => s+Number(a.amount), 0);
                    const parcialesMetodo = parcialesHoy.filter(p => (p.payment_method||"efectivo") === m.key).reduce((s,p) => s+Number(p.amount), 0);
                    const advancesMetodo = advancesHoy.filter(a => (a.payment_method||"efectivo") === m.key).reduce((s,a) => s+Number(a.amount), 0);
                    return (
                      <div key={m.key} style={{ background:"var(--bg-app)",borderRadius:10,padding:"12px 14px",borderLeft:`3px solid ${m.color}` }}>
                        <div style={{ fontSize:15,color:"var(--text-muted)",marginBottom:4 }}>{m.label}</div>
                        <div style={{ fontWeight:800,fontSize:21,color:m.color }}>${Math.round(total+abonosMetodo+parcialesMetodo-advancesMetodo).toLocaleString()}</div>
                        <div style={{ fontSize:13,color:"var(--text-dim)",marginTop:2 }}>{count} entrega{count!==1?"s":""}{abonosMetodo>0?` + $${Math.round(abonosMetodo).toLocaleString()} abono`:""}{parcialesMetodo>0?` + $${Math.round(parcialesMetodo).toLocaleString()} parcial`:""}{advancesMetodo>0?` − $${Math.round(advancesMetodo).toLocaleString()} adelanto`:""}</div>
                        {ordenesMetodo.length > 0 && (
                          <div style={{ display:"flex",flexWrap:"wrap",gap:4,marginTop:8 }}>
                            {ordenesMetodo.map(o => (
                              <span key={o.id} title={o.client_name} style={{ fontSize:12,fontWeight:700,color:m.color,background:`${m.color}22`,border:`1px solid ${m.color}55`,borderRadius:6,padding:"2px 6px" }}>{shownOrderNum(o.order_number)}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Total general */}
                <div style={{ background:"rgba(199,146,234,0.08)",border:"1px solid rgba(199,146,234,0.3)",borderRadius:10,padding:"14px 16px",marginBottom:16 }}>
                  <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center" }}>
                    <div>
                      <div style={{ fontSize:15,color:"var(--text-muted)" }}>Neto en caja (después de adelantos)</div>
                      <div style={{ fontSize:13,color:"var(--text-dim)" }}>{entregadasHoy.length} entregas · {abonos.filter(a=>a.date===filterDate).length} abonos · {parcialesHoy.length} parcial{parcialesHoy.length!==1?"es":""} · {advancesHoy.length} adelanto{advancesHoy.length!==1?"s":""}</div>
                    </div>
                    <div style={{ fontWeight:800,fontSize:28,color:"#C792EA" }}>${Math.round(netoCaja).toLocaleString()}</div>
                  </div>
                </div>

                {/* Desglose entregas vs abonos vs parciales vs adelantos */}
                <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(120px,1fr))",gap:10,marginBottom:16 }}>
                  <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"10px 14px",borderLeft:"3px solid #66BB6A" }}>
                    <div style={{ fontSize:13,color:"var(--text-muted)" }}>Entregas</div>
                    <div style={{ fontWeight:800,color:"#66BB6A" }}>${Math.round(totalGeneral).toLocaleString()}</div>
                  </div>
                  <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"10px 14px",borderLeft:"3px solid #FFD54F" }}>
                    <div style={{ fontSize:13,color:"var(--text-muted)" }}>Abonos</div>
                    <div style={{ fontWeight:800,color:"var(--warning-text)" }}>${Math.round(totalAbonos).toLocaleString()}</div>
                  </div>
                  <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"10px 14px",borderLeft:"3px solid #FF8A65" }}>
                    <div style={{ fontSize:13,color:"var(--text-muted)" }}>Parciales</div>
                    <div style={{ fontWeight:800,color:"#FF8A65" }}>${Math.round(totalParcialesHoy).toLocaleString()}</div>
                  </div>
                  <div style={{ background:"var(--bg-app)",borderRadius:10,padding:"10px 14px",borderLeft:"3px solid #EF5350" }}>
                    <div style={{ fontSize:13,color:"var(--text-muted)" }}>Adelantos</div>
                    <div style={{ fontWeight:800,color:"#EF5350" }}>− ${Math.round(totalAdvancesHoy).toLocaleString()}</div>
                  </div>
                </div>

                {entregadasHoy.length === 0 && totalAbonos === 0 && totalParcialesHoy === 0 && totalAdvancesHoy === 0 && (
                  <p style={{ textAlign:"center",color:"var(--text-dim)",fontSize:15 }}>No hay entregas, abonos ni adelantos hoy</p>
                )}

                <button onClick={()=>setShowInformeDiario(false)} style={{ width:"100%",padding:12,borderRadius:10,border:"none",background:"linear-gradient(135deg,#C792EA,#9B59B6)",color:"#fff",fontWeight:800,cursor:"pointer",fontSize:16 }}>Cerrar</button>
              </>;
            })()}
          </div>
        </div>
      )}

      {/* AYUDA MODAL */}
      {showAyuda && (
        <div onClick={() => setShowAyuda(false)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.8)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:400,fontFamily:"'Segoe UI',sans-serif" }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:20,width:"90%",maxWidth:780,maxHeight:"88vh",border:"1px solid var(--border)",display:"flex",flexDirection:"column",overflow:"hidden" }}>
            {/* Header */}
            <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",padding:"20px 24px",borderBottom:"1px solid var(--border)",flexShrink:0 }}>
              <div><h2 style={{ margin:0,fontSize:23,fontWeight:800,color:"#4FC3F7" }}>❓ Manual de Usuario</h2><p style={{ margin:0,fontSize:14,color:"var(--text-muted)" }}>Guía de uso de Lavanderías App</p></div>
              <button onClick={()=>setShowAyuda(false)} style={{ background:"none",border:"none",color:"var(--text-muted)",fontSize:28,cursor:"pointer" }}>✕</button>
            </div>
            <div style={{ display:"flex",flex:1,overflow:"hidden" }}>
              {/* Sidebar nav */}
              <div style={{ width:180,borderRight:"1px solid var(--border)",padding:"16px 12px",flexShrink:0,overflowY:"auto" }}>
                {[
                  {id:"login",icon:"🔐",label:"Inicio de Sesión"},
                  {id:"dashboard",icon:"📊",label:"Dashboard"},
                  {id:"orders",icon:"👕",label:"Órdenes"},
                  {id:"entregas",icon:"📦",label:"Entregas"},
                  {id:"clients",icon:"👤",label:"Clientes"},
                  {id:"expenses",icon:"💰",label:"Gastos"},
                  {id:"report",icon:"📋",label:"Informes"},
                  {id:"reversar",icon:"↩️",label:"Reversar"},
                  {id:"config",icon:"⚙️",label:"Configuración"},
                  {id:"calc",icon:"🧮",label:"Calculadora"},
                  {id:"faq",icon:"❓",label:"Preguntas"},
                  {id:"qz",icon:"🖨️",label:"Impresora QZ Tray"},
                  {id:"informe",icon:"💳",label:"Informe Diario"},
                ].map(s => (
                  <button key={s.id} onClick={()=>setAyudaSeccion(s.id)} style={{ width:"100%",textAlign:"left",padding:"8px 10px",borderRadius:8,border:"none",background:ayudaSeccion===s.id?"rgba(79,195,247,0.15)":"transparent",color:ayudaSeccion===s.id?"#4FC3F7":"var(--text-muted)",cursor:"pointer",fontSize:14,display:"flex",alignItems:"center",gap:6,marginBottom:2 }}>{s.icon} {s.label}</button>
                ))}
              </div>
              {/* Content */}
              <div style={{ flex:1,padding:"20px 24px",overflowY:"auto",fontSize:15,lineHeight:1.7,color:"var(--text-primary)" }}>
                {ayudaSeccion==="login" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>🔐 Inicio de Sesión</h3>
                  <p>Al abrir la app aparece la pantalla de inicio de sesión.</p>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Selecciona tu nombre en la lista desplegable.</li>
                    <li>Escribe tu PIN (4 a 6 dígitos) y presiona Enter.</li>
                    <li>Si el PIN es incorrecto aparecerá un mensaje en rojo.</li>
                  </ul>
                  <div style={{ background:"rgba(102,187,106,0.1)",border:"1px solid rgba(102,187,106,0.3)",borderRadius:8,padding:"10px 14px",marginTop:12,fontSize:14,color:"#66BB6A" }}>✅ El administrador puede crear usuarios desde ⚙️ Configuración → Usuarios y Turnos.</div>
                </div>}
                {ayudaSeccion==="dashboard" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>📊 Dashboard</h3>
                  <p>Muestra un resumen del día seleccionado.</p>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li><strong>💵 Ingresos:</strong> suma de todas las órdenes del día.</li>
                    <li><strong>📤 Gastos:</strong> suma de todos los gastos del día.</li>
                    <li><strong>📈 Utilidad:</strong> ingresos menos gastos.</li>
                    <li><strong>👕 Prendas:</strong> total de prendas recibidas.</li>
                    <li><strong>Órdenes recientes:</strong> últimas 5 órdenes.</li>
                    <li><strong>Servicios:</strong> gráfico de distribución por servicio.</li>
                  </ul>
                  <div style={{ background:"rgba(102,187,106,0.1)",border:"1px solid rgba(102,187,106,0.3)",borderRadius:8,padding:"10px 14px",marginTop:12,fontSize:14,color:"#66BB6A" }}>✅ Puedes cambiar la fecha con el selector en la esquina superior derecha.</div>
                </div>}
                {ayudaSeccion==="orders" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>👕 Órdenes</h3>
                  <h4 style={{ color:"var(--text-muted)" }}>Crear nueva orden</h4>
                  <ol style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Clic en <strong>+ Nueva Orden</strong>.</li>
                    <li>Escribe el teléfono — si el cliente existe aparece autocompletado.</li>
                    <li>Agrega las prendas: servicio, tipo, cantidad, precio y colores.</li>
                    <li>Marca condiciones de las prendas si aplica.</li>
                    <li>Ajusta la fecha de entrega (por defecto 2 días).</li>
                    <li>Elige 💾 Solo Guardar o 🖨️ Guardar e Imprimir (imprime 2 copias).</li>
                  </ol>
                  <h4 style={{ color:"var(--text-muted)" }}>Comprobante</h4>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>🖨️ Imprimir recibo físico — al crear imprime 2 copias, al reimprimir 1 copia</li>
                    <li>📱 Generar imagen PNG y abrir WhatsApp</li>
                    <li>📋 Sin recibo por ahora</li>
                  </ul>
                  <h4 style={{ color:"var(--text-muted)" }}>Registrar abono 💰</h4>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Clic en 💰 en la fila de la orden.</li>
                    <li>Ingresa el monto y método de pago (Efectivo, Nequi, Daviplata, Bre-b, Tarjeta).</li>
                    <li>El saldo pendiente se actualiza automáticamente.</li>
                    <li>Al entregar, el sistema muestra cuánto abonó y cuánto falta.</li>
                  </ul>
                  <div style={{ background:"rgba(239,83,80,0.1)",border:"1px solid rgba(239,83,80,0.3)",borderRadius:8,padding:"10px 14px",marginTop:12,fontSize:14,color:"#EF5350" }}>⚠️ Eliminar una orden requiere clave de administrador.</div>
                </div>}
                {ayudaSeccion==="entregas" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>📦 Entregas</h3>
                  <ol style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Escribe el teléfono o número de orden y clic en 🔍 Buscar.</li>
                    <li>Si tienes pistola lectora, escanea el código de barras del recibo.</li>
                    <li>Selecciona las órdenes a entregar (una o varias).</li>
                    <li>Elige método de pago: Efectivo, Nequi, Daviplata, Bre-b o Tarjeta.</li>
                    <li>Marca "Sin recibo" si el cliente no presentó el recibo físico.</li>
                    <li>Clic en ✅ Confirmar Entrega.</li>
                  </ol>
                  <div style={{ background:"rgba(102,187,106,0.1)",border:"1px solid rgba(102,187,106,0.3)",borderRadius:8,padding:"10px 14px",marginTop:12,fontSize:14,color:"#66BB6A" }}>✅ Si el cliente tiene abonos, el sistema muestra automáticamente el saldo pendiente.</div>
                </div>}
                {ayudaSeccion==="clients" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>👤 Clientes</h3>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Busca por nombre o teléfono.</li>
                    <li>✏️ Editar datos del cliente.</li>
                    <li>🗑 Eliminar cliente (requiere clave admin).</li>
                    <li>📥 Exportar lista en Excel (solo administrador).</li>
                  </ul>
                  <div style={{ background:"rgba(102,187,106,0.1)",border:"1px solid rgba(102,187,106,0.3)",borderRadius:8,padding:"10px 14px",marginTop:12,fontSize:14,color:"#66BB6A" }}>✅ Los clientes se crean automáticamente al crear una orden nueva.</div>
                </div>}
                {ayudaSeccion==="expenses" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>💰 Gastos</h3>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Filtra por fecha con el selector.</li>
                    <li>+ Nuevo Gasto: concepto, categoría, método y monto.</li>
                    <li>🗑 Eliminar (no se borra, pasa a eliminados).</li>
                    <li>🗑 Ver eliminados → ↩️ Restaurar si fue por error.</li>
                  </ul>
                  <p style={{ color:"var(--text-muted)" }}>Categorías: Insumos, Servicios, Mantenimiento, Otros.</p>
                </div>}
                {ayudaSeccion==="report" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>📋 Informes</h3>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li><strong>Informe del Día:</strong> resumen financiero, prendas y estado de órdenes.</li>
                    <li><strong>Rango de Fechas:</strong> detalle por día o por mes con exportar Excel.</li>
                    <li><strong>Gastos por Rango:</strong> detalle de gastos por período.</li>
                    <li><strong>Abonos por Rango:</strong> lista de abonos recibidos.</li>
                    <li><strong>Pagos por Método:</strong> cuánto se cobró en Efectivo, Nequi, Daviplata, Bre-b y Tarjeta.</li>
                    <li><strong>Inventario:</strong> prendas sin retirar con envío de WhatsApp masivo.</li>
                    <li><strong>Órdenes Reversadas:</strong> historial de reversas.</li>
                  </ul>
                </div>}
                {ayudaSeccion==="reversar" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>↩️ Reversar</h3>
                  <p>Permite corregir errores en entregas.</p>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Busca por teléfono o número de orden.</li>
                    <li>Orden entregada → ↩️ Reversar la devuelve a estado "Listo".</li>
                    <li>Orden no entregada → 🗑 Eliminar orden.</li>
                  </ul>
                  <div style={{ background:"rgba(239,83,80,0.1)",border:"1px solid rgba(239,83,80,0.3)",borderRadius:8,padding:"10px 14px",marginTop:12,fontSize:14,color:"#EF5350" }}>⚠️ Requiere clave de administrador. Las reversas quedan registradas en Informes.</div>
                </div>}
                {ayudaSeccion==="config" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>⚙️ Configuración</h3>
                  <p style={{ color:"var(--text-muted)" }}>Solo para administradores.</p>
                  {[
                    ["🏪 Información del Negocio","Nombre, dirección, teléfono, código de país WA y logo."],
                    ["👕 Tipos de Prenda","Agregar, eliminar o restaurar tipos de prenda."],
                    ["🎨 Colores","Agregar o eliminar colores disponibles."],
                    ["⚠️ Condiciones","Agregar condiciones personalizadas de prendas."],
                    ["🧺 Servicios","Cambiar nombre e ícono de cada servicio."],
                    ["💰 Precios por defecto","Precios por servicio y prenda para auto-completar al crear órdenes."],
                    ["👥 Usuarios y Turnos","Crear, editar y eliminar usuarios del sistema."],
                    ["🖨️ Texto del Recibo","Personalizar mensaje WA, subtítulo y texto legal del recibo."],
                    ["🔑 Clave Administrador","Cambiar la clave de acceso administrativo."],
                    ["⚠️ Zona de Peligro","Cambiar el consecutivo de órdenes o reiniciarlo desde S000001."],
                  ].map(([t,d]) => <div key={t} style={{ marginBottom:10,background:"var(--bg-app)",borderRadius:8,padding:"10px 14px" }}><div style={{ fontWeight:700,color:"var(--text-primary)",marginBottom:3 }}>{t}</div><div style={{ fontSize:14,color:"var(--text-muted)" }}>{d}</div></div>)}
                </div>}
                {ayudaSeccion==="calc" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>🧮 Calculadora y Total Prendas</h3>
                  <h4 style={{ color:"var(--text-muted)" }}>Calculadora</h4>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Clic en el botón 🧮 flotante (esquina inferior derecha).</li>
                    <li>Puedes usar el teclado cuando está abierta.</li>
                    <li>Operaciones: + - × ÷ %</li>
                    <li>Escape para cerrar, C para borrar.</li>
                  </ul>
                  <h4 style={{ color:"var(--text-muted)" }}>👕 Total Prendas</h4>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Estima cuántas prendas entran según los ingresos del día.</li>
                    <li>Configura el precio promedio por prenda.</li>
                  </ul>
                </div>}
                {ayudaSeccion==="qz" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>🖨️ Impresión con QZ Tray</h3>
                  <p style={{ color:"var(--text-muted)",fontSize:14 }}>QZ Tray permite imprimir recibos nítidos directamente en la impresora térmica.</p>
                  <h4 style={{ color:"var(--text-muted)" }}>Instalación (una sola vez)</h4>
                  <ol style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Descarga QZ Tray en <strong>qz.io/download</strong> e instálalo.</li>
                    <li>Queda corriendo en la bandeja del sistema (ícono azul).</li>
                    <li>La primera vez que imprimas, QZ pide permiso — clic en <strong>Allow</strong>.</li>
                  </ol>
                  <h4 style={{ color:"var(--text-muted)" }}>Configurar nombre de impresora</h4>
                  <ol style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Panel de Control → Dispositivos e impresoras.</li>
                    <li>Copia el nombre exacto de tu impresora.</li>
                    <li>⚙️ Configuración → Información del Negocio → 🖨️ Nombre de la Impresora → pegar y guardar.</li>
                  </ol>
                  <h4 style={{ color:"var(--text-muted)" }}>Copias</h4>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>🖨️ <strong>Guardar e Imprimir</strong> → 2 copias (cliente + lavandería)</li>
                    <li>🖨️ <strong>Botón imprimir en Órdenes</strong> → 1 copia</li>
                    <li>🖨️ <strong>Imprimir en Entregas</strong> → 1 copia</li>
                  </ul>
                  <div style={{ background:"rgba(102,187,106,0.1)",border:"1px solid rgba(102,187,106,0.3)",borderRadius:8,padding:"10px 14px",marginTop:12,fontSize:14,color:"#66BB6A" }}>✅ Compatible con cualquier impresora térmica ESC/POS de 80mm. Usa Chrome o Edge.</div>
                </div>}
                {ayudaSeccion==="informe" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>💳 Informe Diario</h3>
                  <p style={{ color:"#C9D1D9" }}>Botón rápido en el sidebar que muestra el resumen de cobros del día.</p>
                  <ul style={{ paddingLeft:20,color:"#C9D1D9" }}>
                    <li>Lo recaudado por <strong>Efectivo, Nequi, Daviplata, Bre-b y Tarjeta</strong>.</li>
                    <li>Incluye tanto entregas como abonos del día.</li>
                    <li>Total general = entregas + abonos.</li>
                    <li>Usa la misma fecha del Dashboard.</li>
                  </ul>
                </div>}
                {ayudaSeccion==="faq" && <div>
                  <h3 style={{ color:"#4FC3F7",marginTop:0 }}>❓ Preguntas Frecuentes</h3>
                  {[
                    ["¿Cómo cambio mi PIN?","⚙️ Configuración → Usuarios y Turnos → ✏️ de tu usuario."],
                    ["¿Cómo imprimo un recibo antiguo?","Órdenes → busca la orden → 🖨️ (imprime 1 copia)."],
                    ["¿Qué pasa si elimino un gasto por error?","Gastos → 🗑 Ver eliminados → ↩️ Restaurar."],
                    ["¿Puedo cambiar el número de orden?","⚙️ Configuración → Zona de Peligro → ingresa el número deseado."],
                    ["¿Cómo envío WhatsApp a varios clientes?","Informes → Inventario → checkboxes → 📱 Enviar WA."],
                    ["¿Qué es un abono?","Pago parcial antes de retirar. El saldo se descuenta al entregar."],
                    ["¿Cómo cambio el logo?","⚙️ Configuración → Información del Negocio → 📁 Subir logo."],
                    ["¿Cómo configuro la impresora?","⚙️ Configuración → Información del Negocio → 🖨️ Nombre de la Impresora."],
                    ["¿Qué pasa si QZ Tray no está instalado?","La app usa la impresión del navegador automáticamente."],
                    ["¿Cómo veo cuánto se cobró por Nequi hoy?","Clic en 💳 Informe Diario en el sidebar."],
                  ].map(([q,a]) => <div key={q} style={{ marginBottom:14,borderBottom:"1px solid var(--bg-surface)",paddingBottom:12 }}>
                    <div style={{ fontWeight:700,color:"#4FC3F7",marginBottom:4 }}>▶ {q}</div>
                    <div style={{ fontSize:14,color:"#C9D1D9" }}>{a}</div>
                  </div>)}
                </div>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FLOATING CAMERA */}
      <button onClick={() => { setShowCamera(!showCamera); if (!showCamera) startCamera(); else closeCameraPanel(); }} title="Cámara" style={{ position:"fixed",bottom:28,right:96,zIndex:300,width:56,height:56,borderRadius:"50%",border:"none",background:"linear-gradient(135deg,#FF8A65,#E64A19)",color:"#fff",fontSize:25,cursor:"pointer",boxShadow:"0 4px 20px rgba(255,138,101,0.4)",display:"flex",alignItems:"center",justifyContent:"center" }}>📷</button>

      {showCamera && (
        <div id="camera-panel" style={{ position:"fixed", ...(cameraPanelPos ? { left: cameraPanelPos.x, top: cameraPanelPos.y } : { bottom:96, right:28 }), zIndex:300,background:"var(--bg-card)",borderRadius:20,padding:16,border:"1px solid var(--border)",boxShadow:"0 8px 40px rgba(0,0,0,0.6)",width:cameraPanelSize.width,height:cameraPanelSize.height||"auto",maxHeight:cameraPanelSize.height?undefined:"80vh",overflowY:"auto",fontFamily:"'Segoe UI',sans-serif" }}>
          <div onMouseDown={startDragCamera} onTouchStart={startDragCamera} style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12,cursor:"move",userSelect:"none" }}>
            <span style={{ color:"var(--text-muted)",fontSize:15,fontWeight:600 }}>✥ 📷 Cámara — Evidencia</span>
            <button onClick={closeCameraPanel} style={{ background:"none",border:"none",color:"var(--text-muted)",fontSize:21,cursor:"pointer" }}>✕</button>
          </div>
          <div
            onMouseDown={startResizeCamera}
            onTouchStart={startResizeCamera}
            title="Arrastra para cambiar el tamaño"
            style={{ position:"absolute",bottom:4,right:4,width:20,height:20,cursor:"nwse-resize",background:"linear-gradient(135deg,transparent 50%,var(--text-dim) 50%)",borderRadius:"0 0 8px 0",opacity:0.6 }}
          />
          {cameraError ? (
            <div style={{ background:"rgba(239,83,80,0.1)",border:"1px solid rgba(239,83,80,0.4)",borderRadius:10,padding:"12px 14px",fontSize:13,color:"#EF5350",marginBottom:10 }}>{cameraError}</div>
          ) : (
            <div style={{ position:"relative",background:"#000",borderRadius:12,overflow:"hidden",marginBottom:10 }}>
              <video ref={videoElRef} muted playsInline style={{ width:"100%",display:"block",maxHeight:cameraPanelSize.height?Math.max(160,cameraPanelSize.height-260):220,objectFit:"cover" }} />
              {isRecording && <div style={{ position:"absolute",top:8,left:8,background:"rgba(239,83,80,0.9)",color:"#fff",fontSize:12,fontWeight:700,padding:"3px 10px",borderRadius:20,display:"flex",alignItems:"center",gap:5 }}><span style={{ width:8,height:8,borderRadius:"50%",background:"#fff" }} />● REC {Math.floor(recordSeconds/60)}:{String(recordSeconds%60).padStart(2,"0")}</div>}
            </div>
          )}
          <canvas ref={canvasElRef} style={{ display:"none" }} />
          <div style={{ display:"flex",gap:8,marginBottom:14 }}>
            <button onClick={takePhoto} disabled={!!cameraError} style={{ ...btn,flex:1,background:"rgba(79,195,247,0.15)",color:"#4FC3F7",border:"1px solid rgba(79,195,247,0.4)",padding:"10px 0",fontSize:14,fontWeight:700,opacity:cameraError?0.5:1 }}>📸 Foto</button>
            {!isRecording ? (
              <button onClick={startRecording} disabled={!!cameraError} style={{ ...btn,flex:1,background:"rgba(239,83,80,0.15)",color:"#EF5350",border:"1px solid rgba(239,83,80,0.4)",padding:"10px 0",fontSize:14,fontWeight:700,opacity:cameraError?0.5:1 }}>⏺ Grabar</button>
            ) : (
              <button onClick={stopRecording} style={{ ...btn,flex:1,background:"#EF5350",color:"#fff",padding:"10px 0",fontSize:14,fontWeight:700 }}>⏹ Detener</button>
            )}
          </div>
          {capturedMedia.length > 0 && (
            <div style={{ display:"flex",flexDirection:"column",gap:10 }}>
              <div style={{ fontSize:13,color:"var(--text-dim)",fontWeight:600 }}>CAPTURADO — asigna la orden y guarda</div>
              {capturedMedia.map(m => (
                <div key={m.id} style={{ background:"var(--bg-app)",borderRadius:10,padding:10,display:"flex",gap:10,alignItems:"center" }}>
                  {m.type === "photo" ? (
                    <img src={m.previewUrl} alt="" style={{ width:56,height:56,objectFit:"cover",borderRadius:8 }} />
                  ) : (
                    <video src={m.previewUrl} style={{ width:56,height:56,objectFit:"cover",borderRadius:8 }} muted />
                  )}
                  <div style={{ flex:1,minWidth:0 }}>
                    <input placeholder="# de orden (opcional)" value={m.orderNumber} disabled={m.uploaded} onChange={e => setCapturedMedia(prev => prev.map(x => x.id===m.id?{...x,orderNumber:e.target.value}:x))} style={{ ...inp,padding:"5px 8px",fontSize:12,width:"100%",marginBottom:6 }} />
                    <div style={{ display:"flex",gap:6 }}>
                      {m.uploaded ? (
                        <span style={{ fontSize:12,color:"#66BB6A",fontWeight:700 }}>✅ Guardado</span>
                      ) : (
                        <>
                          <button onClick={() => saveCapturedMedia(m.id)} disabled={m.uploading} style={{ ...btn,background:"rgba(102,187,106,0.15)",color:"#66BB6A",padding:"4px 10px",fontSize:12 }}>{m.uploading?"Subiendo...":"💾 Guardar"}</button>
                          <button onClick={() => discardCapturedMedia(m.id)} disabled={m.uploading} style={{ ...btn,background:"rgba(239,83,80,0.1)",color:"#EF5350",padding:"4px 10px",fontSize:12 }}>🗑</button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FLOATING CALCULATOR */}
      <button onClick={() => setShowCalc(!showCalc)} title="Calculadora" style={{ position:"fixed",bottom:28,right:28,zIndex:300,width:56,height:56,borderRadius:"50%",border:"none",background:"linear-gradient(135deg,#4FC3F7,#0288D1)",color:"#fff",fontSize:25,cursor:"pointer",boxShadow:"0 4px 20px rgba(79,195,247,0.4)",display:"flex",alignItems:"center",justifyContent:"center" }}>🧮</button>

      {showCalc && (
        <div style={{ position:"fixed",bottom:96,right:28,zIndex:300,background:"var(--bg-card)",borderRadius:20,padding:16,border:"1px solid var(--border)",boxShadow:"0 8px 40px rgba(0,0,0,0.6)",width:260,fontFamily:"'Segoe UI',sans-serif" }}>
          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12 }}>
            <span style={{ color:"var(--text-muted)",fontSize:15,fontWeight:600 }}>Calculadora</span>
            <button onClick={() => setShowCalc(false)} style={{ background:"none",border:"none",color:"var(--text-muted)",fontSize:21,cursor:"pointer" }}>✕</button>
          </div>
          <div style={{ display:"flex",gap:6,marginBottom:10 }}>
            <button onClick={() => setCalcInputMode("manual")} style={{ flex:1,padding:"6px 0",borderRadius:8,border:"none",cursor:"pointer",fontSize:13,fontWeight:700,background:calcInputMode==="manual"?"#4FC3F7":"var(--bg-surface)",color:calcInputMode==="manual"?"#000":"var(--text-muted)" }}>⌨️ Manual</button>
            <button onClick={() => setCalcInputMode("scan")} style={{ flex:1,padding:"6px 0",borderRadius:8,border:"none",cursor:"pointer",fontSize:13,fontWeight:700,background:calcInputMode==="scan"?"#66BB6A":"var(--bg-surface)",color:calcInputMode==="scan"?"#000":"var(--text-muted)" }}>📷 Escaneo</button>
          </div>
          <div style={{ fontSize:13,color:calcInputMode==="scan"?"#66BB6A":"#4FC3F7",marginBottom:8,textAlign:"center" }}>{calcInputMode==="scan" ? "📷 Escanea un recibo para sumar su saldo" : "⌨️ Teclado y botones activados"}</div>
          {calcLastScan && (
            <div style={{ background:calcLastScan.amount!==null?"rgba(102,187,106,0.15)":"rgba(239,83,80,0.15)",border:`1px solid ${calcLastScan.amount!==null?"rgba(102,187,106,0.4)":"rgba(239,83,80,0.4)"}`,borderRadius:8,padding:"6px 10px",marginBottom:8,fontSize:13,textAlign:"center",color:calcLastScan.amount!==null?"#66BB6A":"#EF5350" }}>
              {calcLastScan.amount!==null ? `✅ +$${Math.round(calcLastScan.amount).toLocaleString()} — ${calcLastScan.code} (${calcLastScan.client})` : `❌ No existe la orden ${calcLastScan.code}`}
            </div>
          )}
          <div style={{ background:"var(--bg-app)",borderRadius:12,padding:"12px 16px",marginBottom:12,textAlign:"right" }}>
            {calcOp && <div style={{ fontSize:14,color:"var(--text-muted)",marginBottom:2 }}>{calcPrev} {calcOp}</div>}
            <div style={{ fontSize:37,fontWeight:700,color:"var(--text-primary)",overflowX:"auto",whiteSpace:"nowrap" }}>{calcDisplay}</div>
          </div>
          {[[{l:"AC",fn:calcClear,style:{background:"#EF5350",color:"#fff"}},{l:"+/-",fn:calcToggleSign,style:{background:"var(--border)",color:"var(--text-primary)"}},{l:"%",fn:calcPercent,style:{background:"var(--border)",color:"var(--text-primary)"}},{l:"÷",fn:()=>calcOperation("÷"),style:{background:"#4FC3F7",color:"#000"}}],[{l:"7",fn:()=>calcInput("7")},{l:"8",fn:()=>calcInput("8")},{l:"9",fn:()=>calcInput("9")},{l:"×",fn:()=>calcOperation("×"),style:{background:"#4FC3F7",color:"#000"}}],[{l:"4",fn:()=>calcInput("4")},{l:"5",fn:()=>calcInput("5")},{l:"6",fn:()=>calcInput("6")},{l:"-",fn:()=>calcOperation("-"),style:{background:"#4FC3F7",color:"#000"}}],[{l:"1",fn:()=>calcInput("1")},{l:"2",fn:()=>calcInput("2")},{l:"3",fn:()=>calcInput("3")},{l:"+",fn:()=>calcOperation("+"),style:{background:"#4FC3F7",color:"#000"}}],[{l:"⌫",fn:calcBackspace,style:{background:"var(--border)",color:"var(--warning-text)"}},{l:"0",fn:()=>calcInput("0")},{l:".",fn:calcDot},{l:"=",fn:calcEquals,style:{background:"#66BB6A",color:"#fff"}}]].map((row,ri) => (
            <div key={ri} style={{ display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:8,marginBottom:8 }}>
              {row.map((b,bi) => <button key={bi} onClick={b.fn} style={{ padding:"14px 0",borderRadius:10,border:"none",cursor:"pointer",fontWeight:700,fontSize:18,background:b.style?.background||"var(--bg-surface)",color:b.style?.color||"var(--text-primary)" }} onMouseEnter={e=>e.currentTarget.style.opacity="0.8"} onMouseLeave={e=>e.currentTarget.style.opacity="1"}>{b.l}</button>)}
            </div>
          ))}
        </div>
      )}

      {/* EDIT CLIENT MODAL */}
      {editingClient && (
        <div onClick={() => setEditingClient(null)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:16,padding:28,width:400,maxWidth:"92vw",border:"1px solid #4FC3F7",fontFamily:"'Segoe UI',sans-serif" }}>
            <h3 style={{ margin:"0 0 20px",fontSize:21,color:"var(--text-primary)" }}>✏️ Editar Cliente</h3>
            <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOMBRE</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingClient.name} onChange={e=>setEditingClient(p=>({...p,name:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TELÉFONO</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingClient.phone} onChange={e=>setEditingClient(p=>({...p,phone:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>EMAIL</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} type="email" value={editingClient.email||""} onChange={e=>setEditingClient(p=>({...p,email:e.target.value}))} /></div>
              <div style={{ display:"flex",gap:10,marginTop:8 }}>
                <button onClick={()=>setEditingClient(null)} style={{ flex:1,padding:12,borderRadius:8,border:"none",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",fontWeight:600,cursor:"pointer",fontSize:15 }}>Cancelar</button>
                <button onClick={updateClient} style={{ flex:2,padding:12,borderRadius:8,border:"none",background:"linear-gradient(135deg,#4FC3F7,#0288D1)",color:"#fff",fontWeight:700,cursor:"pointer",fontSize:15 }}>💾 Guardar cambios</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingAgency && (
        <div onClick={() => setEditingAgency(null)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:16,padding:28,width:400,maxWidth:"92vw",border:"1px solid #FF8A65",fontFamily:"'Segoe UI',sans-serif" }}>
            <h3 style={{ margin:"0 0 20px",fontSize:21,color:"var(--text-primary)" }}>✏️ Editar Agencia</h3>
            <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOMBRE</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingAgency.name} onChange={e=>setEditingAgency(p=>({...p,name:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>PERSONA DE CONTACTO</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingAgency.contact_name||""} onChange={e=>setEditingAgency(p=>({...p,contact_name:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TELÉFONO</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingAgency.phone||""} onChange={e=>setEditingAgency(p=>({...p,phone:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>DIRECCIÓN</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingAgency.address||""} onChange={e=>setEditingAgency(p=>({...p,address:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>% DE DESCUENTO</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} type="number" min={0} max={100} value={editingAgency.discount_percent||""} onChange={e=>setEditingAgency(p=>({...p,discount_percent:e.target.value}))} /></div>
              <div style={{ display:"flex",gap:10,marginTop:8 }}>
                <button onClick={()=>setEditingAgency(null)} style={{ flex:1,padding:12,borderRadius:8,border:"none",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",fontWeight:600,cursor:"pointer",fontSize:15 }}>Cancelar</button>
                <button onClick={updateAgency} style={{ flex:2,padding:12,borderRadius:8,border:"none",background:"linear-gradient(135deg,#FF8A65,#E64A19)",color:"#fff",fontWeight:700,cursor:"pointer",fontSize:15 }}>💾 Guardar cambios</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingDomiciliario && (
        <div onClick={() => setEditingDomiciliario(null)} style={{ position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:"var(--bg-card)",borderRadius:16,padding:28,width:400,maxWidth:"92vw",border:"1px solid #66BB6A",fontFamily:"'Segoe UI',sans-serif" }}>
            <h3 style={{ margin:"0 0 20px",fontSize:21,color:"var(--text-primary)" }}>✏️ Editar Domiciliario</h3>
            <div style={{ display:"flex",flexDirection:"column",gap:12 }}>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>NOMBRE</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingDomiciliario.name} onChange={e=>setEditingDomiciliario(p=>({...p,name:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>PERSONA DE CONTACTO</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingDomiciliario.contact_name||""} onChange={e=>setEditingDomiciliario(p=>({...p,contact_name:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>TELÉFONO</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingDomiciliario.phone||""} onChange={e=>setEditingDomiciliario(p=>({...p,phone:e.target.value}))} /></div>
              <div><label style={{ fontSize:14,color:"var(--text-muted)",display:"block",marginBottom:4 }}>DIRECCIÓN</label><input style={{ padding:"10px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--bg-app)",color:"var(--text-primary)",fontSize:16,width:"100%",boxSizing:"border-box" }} value={editingDomiciliario.address||""} onChange={e=>setEditingDomiciliario(p=>({...p,address:e.target.value}))} /></div>
              <div style={{ display:"flex",gap:10,marginTop:8 }}>
                <button onClick={()=>setEditingDomiciliario(null)} style={{ flex:1,padding:12,borderRadius:8,border:"none",background:"rgba(255,255,255,0.05)",color:"var(--text-muted)",fontWeight:600,cursor:"pointer",fontSize:15 }}>Cancelar</button>
                <button onClick={updateDomiciliario} style={{ flex:2,padding:12,borderRadius:8,border:"none",background:"linear-gradient(135deg,#66BB6A,#388E3C)",color:"#fff",fontWeight:700,cursor:"pointer",fontSize:15 }}>💾 Guardar cambios</button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
