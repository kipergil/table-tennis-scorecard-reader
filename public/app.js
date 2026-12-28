import { normalize, recalc, emptyMatch, displayTitle, metaLine, sides, sideLabels, slug } from "./js/model.js";
import { exportAs, toPdf, toText, download, loadImage } from "./js/exporters.js";
import { renderSocial, ensureFonts, THEMES } from "./js/social.js";
import { SAMPLES, drawSamplePhoto } from "./js/sample.js";
import { SPORTS, sportOf, scorecardProblems } from "./js/sports.js";
import { listCards, getCard, saveCard, deleteCard, clearCards } from "./js/store.js";
import { initThemeToggle } from "./js/theme.js";
import { sportIconSvg } from "./js/icons.js";
import { isPdf, openPdf, MAX_PDF_PAGES, MAX_PAGES } from "./js/pdf.js";
import { account, applyAccount, authHeaders, confirmCheckout, money, onAccountChange, perScan, refreshAccount, signIn, signOut, startCheckout, count, track } from "./js/account.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  card: null, // { id, created, updated, image, thumb, data, social }
  photoImg: null,
  step: "check",
  lastAim: null, // the most recent of social / link / download, shown as step 3
  done: {}, // aims finished for the open card in this visit, e.g. { social: true }
};

const defaultSocial = (sport = "table_tennis") => ({ size: "post", theme: "midnight", title: "", message: "", footer: SPORTS[sport].hashtags, showPhoto: true, showGames: true });

/* ---------------- sport picker (upload screen) ---------------- */

const SPORT_PREF_KEY = "rallysheet.sport";
function getSportPref() {
  try {
    const v = localStorage.getItem(SPORT_PREF_KEY);
    return v === "auto" || SPORTS[v] ? v : "auto";
  } catch {
    return "auto";
  }
}
function setSportPref(v) {
  try { localStorage.setItem(SPORT_PREF_KEY, v); } catch { /* private mode */ }
  renderSportPicker();
}
function renderSportPicker() {
  const pref = getSportPref();
  $$("[data-sport-pick]").forEach((b) => {
    const on = b.dataset.sportPick === pref;
    b.classList.toggle("active", on);
    b.setAttribute("aria-checked", on);
  });
}

/* ---------------- views & routing ---------------- */

function show(view) {
  for (const v of ["Upload", "Processing", "Workspace", "History", "Links", "Help"]) $(`#view${v}`).hidden = v !== view;
  const navFor = { Upload: "home", History: "history", Links: "links", Help: "help" }[view];
  $$(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.action === navFor));
  window.scrollTo({ top: 0 });
}

/* ---------------- small-screen menu ---------------- */

function setMenu(open) {
  $("#mainNav").classList.toggle("open", open);
  $("#menuBtn").setAttribute("aria-expanded", String(open));
  $("#menuBtn").setAttribute("aria-label", open ? "Close menu" : "Open menu");
}
$("#menuBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  setMenu(!$("#mainNav").classList.contains("open"));
});
// Close on a choice, a tap outside the menu, or Escape.
document.addEventListener("click", (e) => {
  if (!$("#mainNav").classList.contains("open") || e.target.closest("#menuBtn")) return;
  if (e.target.closest("#mainNav .nav-btn") || !e.target.closest("#mainNav")) setMenu(false);
}, true);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#mainNav").classList.contains("open")) {
    setMenu(false);
    $("#menuBtn").focus();
  }
});

async function route() {
  setMenu(false);
  await flushSave();
  const hash = location.hash;
  const cardRoute = /^#\/card\/([^/]+)(?:\/([a-z]+))?$/.exec(hash);
  if (!cardRoute || cardRoute[1] !== state.freshId) state.freshId = null; // left the just-read card
  if (cardRoute) {
    const [, id, step] = cardRoute;
    if (state.card?.id === id) {
      setStep(step || "choose");
      return show("Workspace");
    }
    const card = await getCard(id);
    if (card) return openCard(card, step || "choose");
    location.hash = "";
    return;
  }
  if (hash === "#/history") return renderHistory();
  if (hash === "#/links") return renderLinks();
  if (hash === "#/help") return show("Help");
  show("Upload");
}
window.addEventListener("hashchange", route);

/* ---------------- toast ---------------- */

let toastTimer;
function toast(msg, isError = false) {
  const t = $("#toast");
  // An open modal dialog sits in the top layer, so the toast must live inside it to be visible.
  const host = $("dialog[open]") || document.body;
  if (t.parentElement !== host) host.appendChild(t);
  t.textContent = msg;
  t.classList.toggle("error", isError);
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), isError ? 5000 : 2600);
}

/* ---------------- image prep ---------------- */

async function fileToJpeg(file, maxSide) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    return imageToJpeg(img, maxSide);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function imageToJpeg(img, maxSide, quality = 0.88) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const w = Math.round((img.naturalWidth || img.width) * scale);
  const h = Math.round((img.naturalHeight || img.height) * scale);
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
  c.getContext("2d").drawImage(img, 0, 0, w, h);
  return c.toDataURL("image/jpeg", quality);
}

/* ---------------- upload flow ---------------- */

async function handleFile(file) {
  if (!file) return;
  if (isPdf(file)) return handlePdf(file);
  if (!file.type.startsWith("image/")) return toast("Please choose a photo or a PDF.", true);
  let image;
  try {
    image = await fileToJpeg(file, 2000);
  } catch {
    return toast("Couldn't open that image. Try a JPEG or PNG.", true);
  }
  return readImage(image);
}

/** Scans this browser can still use right now (Infinity when scans aren't limited). */
const scansLeft = () => (account.billing ? account.free_left + (account.signed_in ? account.credits : 0) : Infinity);

/** Shows the scanner over `image` with rotating status lines. Returns a function that stops it. */
function startProcessing(image, title) {
  $("#procImg").src = image;
  $("#procBg").src = image;
  show("Processing");
  const stopBeam = startBeam();
  const pref = getSportPref();
  $("#procTitle").textContent = title || (pref === "auto" ? "Reading your scorecard…" : `Reading your ${SPORTS[pref].label.toLowerCase()} scorecard…`);
  const statuses = [
    pref === "auto" ? "Working out the sport, players and scores." : "Finding players and scores.",
    "Reading handwriting…",
    "Checking the totals…",
    "Almost there…",
  ];
  let i = 0;
  const status = $("#procStatus");
  status.textContent = statuses[0];
  // Fade between status lines so the change is noticeable but calm.
  const ticker = setInterval(() => {
    if (i >= statuses.length - 1) return;
    status.classList.add("swap");
    setTimeout(() => { status.textContent = statuses[++i]; status.classList.remove("swap"); }, 220);
  }, 3500);
  return () => { clearInterval(ticker); stopBeam(); };
}

/** One AI read. `pages` is one photo, or the pages of one scorecard. Throws with .status/.code. */
async function callExtract(pages) {
  const res = await fetch("api/extract", {
    method: "POST",
    headers: { "content-type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify({
      ...(pages.length > 1 ? { images: pages } : { image: pages[0] }),
      media_type: "image/jpeg",
      sport: getSportPref(),
    }),
  });
  let body = {};
  try { body = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const msg = res.status === 404 ? "No AI backend found. Run the app with `npm start` or try the sample card."
      : res.status === 413 ? "That upload is too large. Pick fewer pages."
      : body.error || `Request failed (${res.status}).`;
    throw Object.assign(new Error(msg), { status: res.status, code: body.code });
  }
  if (body.account) applyAccount(body.account);
  count("scan_done", { sport: body.data?.sport });
  return normalize(body.data);
}

/** Out of scans (402) or signed out (401): keep the upload so it can be read straight after. */
function holdForPayment(err, input) {
  show("Upload");
  setPending(input);
  if (err.status === 401) { toast(err.message || "Please sign in again.", true); signIn("in"); }
  else { track("limit_hit", { detail: err.code }); openBuy(err.code || "no_credits"); }
  refreshAccount();
}

const friendly = (err) => (err.message === "Failed to fetch" ? "Network error. Check your connection and retry." : err.message);

/** Reads one scorecard: a photo (string) or the pages of one scorecard (array of images). */
async function readImage(input) {
  const pages = Array.isArray(input) ? input : [input];
  // Out of scans already: keep the upload and ask first, rather than showing the scanner and failing.
  if (scansLeft() < 1) {
    setPending(input);
    return openBuy(account.signed_in ? "no_credits" : "sign_in");
  }
  const stop = startProcessing(pages[0], pages.length > 1 ? `Reading your ${pages.length}-page scorecard…` : null);
  try {
    const data = await callExtract(pages);
    setPending(null);
    await createCard(pages[0], data, pages);
  } catch (err) {
    if (err.status === 402 || err.status === 401) return holdForPayment(err, input);
    show("Upload");
    toast(friendly(err), true);
  } finally {
    stop();
  }
}

/** Reads each page of a PDF as its own scorecard, one after another. */
async function readEachPage(doc, pageNumbers) {
  const cards = [], failed = [];
  let stopped = null;
  for (const [k, n] of pageNumbers.entries()) {
    let image;
    try { image = await doc.render(n); } catch { failed.push(n); continue; }
    const stop = startProcessing(image, `Reading scorecard ${k + 1} of ${pageNumbers.length}…`);
    try {
      cards.push(await saveNewCard(image, await callExtract([image])));
    } catch (err) {
      if (err.status === 402 || err.status === 401) { stopped = { err, image }; break; }
      failed.push(n);
      if (err.status === 404 || err.message === "Failed to fetch") { stopped = { err }; break; }
    } finally {
      stop();
    }
  }
  doc.close();
  if (!cards.length) {
    if (stopped?.image) return holdForPayment(stopped.err, stopped.image);
    show("Upload");
    return toast(stopped ? friendly(stopped.err) : "Couldn't read any of those pages. Try a clearer PDF or a photo.", true);
  }
  let rest = "";
  if (cards.length > 1) {
    // Several cards: show them all in History rather than opening just the first.
    location.hash = "#/history";
    rest = " They're all in History.";
  } else {
    state.freshId = cards[0].id;
    await openCard(cards[0], "check");
  }
  if (stopped?.image) toast(`Read ${plural(cards.length, "scorecard")}, then ran out of scans.${rest}`, true);
  else if (failed.length) toast(`Read ${plural(cards.length, "scorecard")}. Couldn't read page ${failed.join(", ")}.${rest}`, true);
  else if (rest) toast(`Read ${plural(cards.length, "scorecard")}.${rest} Tap one to check it.`);
}

/* ---------------- PDF upload ---------------- */

async function handlePdf(file) {
  toast("Opening PDF…");
  let doc;
  try {
    doc = await openPdf(file);
  } catch (err) {
    return toast(err.message, true);
  }
  if (doc.pages === 1) {
    let image;
    try { image = await doc.render(1); } catch { doc.close(); return toast("Couldn't open that PDF. Try a photo instead.", true); }
    doc.close();
    track("pdf_import", { detail: "single" });
    return readImage(image);
  }
  return openPdfPicker(doc);
}

const pdfPick = { doc: null, selected: new Set(), started: false };

async function openPdfPicker(doc) {
  closeDialogs();
  pdfPick.doc = doc;
  pdfPick.started = false;
  const shown = Math.min(doc.pages, MAX_PDF_PAGES);
  pdfPick.selected = new Set(Array.from({ length: shown }, (_, i) => i + 1));
  $("#pdfTitle").textContent = `This PDF has ${doc.pages} pages`;
  $("#pdfLede").textContent = doc.pages > shown ? `Showing the first ${shown} pages. Pick the ones to read.` : "Pick the pages to read.";
  // Default: the pages make up one scorecard (most multi-page PDFs are one long sheet).
  (doc.pages <= MAX_PAGES ? $("#pdfModeOne") : $("#pdfModeEach")).checked = true;
  const grid = $("#pdfPages");
  grid.innerHTML = Array.from({ length: shown }, (_, i) => `
    <label class="pdf-page">
      <input type="checkbox" value="${i + 1}" checked />
      <span class="pdf-thumb"><img alt="Page ${i + 1}" /></span>
      <span class="pdf-num">Page ${i + 1}</span>
    </label>`).join("");
  renderPdfPicker();
  $("#pdfDialog").showModal();
  // Thumbnails fill in one by one while the dialog is open.
  for (let n = 1; n <= shown && pdfPick.doc === doc; n++) {
    try { grid.querySelector(`input[value="${n}"] + .pdf-thumb img`).src = await doc.render(n, 360, 0.7); } catch { /* leave blank */ }
  }
}

function renderPdfPicker() {
  const mode = $("#pdfModeOne").checked ? "one" : "each";
  const count = pdfPick.selected.size;
  const cost = mode === "one" ? (count ? 1 : 0) : count;
  const left = scansLeft();
  const go = $("#pdfGo");
  let note = "";
  go.disabled = !count;
  if (mode === "one" && count > MAX_PAGES) {
    note = `Pick up to ${MAX_PAGES} pages for one scorecard.`;
    go.disabled = true;
  } else if (mode === "each" && left !== Infinity && cost > left && left > 0) {
    note = `You have ${plural(left, "scan")} left. Pick fewer pages, or buy more scans.`;
    go.disabled = true;
  } else if (account.billing && cost) {
    note = `Uses ${plural(cost, "scan")}${left !== Infinity ? ` of your ${left}` : ""}.`;
  }
  $("#pdfNote").textContent = note;
  go.textContent = !count ? "Pick a page" : mode === "one" ? `Read ${plural(count, "page")} as 1 scorecard` : `Read ${plural(count, "scorecard")}`;
  $("#pdfAll").textContent = count === $$("#pdfPages input").length ? "Select none" : "Select all";
}

$("#pdfPages").addEventListener("change", (e) => {
  const n = Number(e.target.value);
  if (e.target.checked) pdfPick.selected.add(n); else pdfPick.selected.delete(n);
  renderPdfPicker();
});
$$("#pdfDialog input[name=pdfMode]").forEach((r) => r.addEventListener("change", renderPdfPicker));
$("#pdfAll").addEventListener("click", () => {
  const all = pdfPick.selected.size !== $$("#pdfPages input").length;
  $$("#pdfPages input").forEach((c) => { c.checked = all; if (all) pdfPick.selected.add(Number(c.value)); else pdfPick.selected.delete(Number(c.value)); });
  renderPdfPicker();
});
$("#pdfDialog").addEventListener("close", () => {
  if (!pdfPick.started && pdfPick.doc) pdfPick.doc.close();
  pdfPick.doc = null;
});
$("#pdfGo").addEventListener("click", async () => {
  const doc = pdfPick.doc;
  if (!doc) return;
  const pages = [...pdfPick.selected].sort((a, b) => a - b);
  const mode = $("#pdfModeOne").checked ? "one" : "each";
  pdfPick.started = true;
  $("#pdfDialog").close();
  track("pdf_import", { detail: mode });
  if (mode === "each") return readEachPage(doc, pages);
  // One scorecard over several pages: smaller images keep the upload under the server's size limit.
  try {
    let images = [];
    for (const [side, q] of [[1600, 0.85], [1200, 0.75], [1000, 0.7]]) {
      images = [];
      for (const n of pages) images.push(await doc.render(n, side, q));
      if (images.reduce((t, s) => t + s.length, 0) < 4_000_000) break;
    }
    doc.close();
    if (images.reduce((t, s) => t + s.length, 0) >= 4_000_000) return toast("Those pages are too large to read together. Pick fewer pages.", true);
    return readImage(images);
  } catch {
    doc.close();
    toast("Couldn't open those pages. Try a photo instead.", true);
  }
});

/** Saves a freshly read scorecard without opening it. */
async function saveNewCard(image, data, pages) {
  const img = await loadImage(image);
  const card = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    created: Date.now(),
    updated: Date.now(),
    image,
    ...(pages?.length > 1 ? { pages } : {}), // every page of a multi-page scorecard
    thumb: imageToJpeg(img, 480, 0.75),
    data,
    social: defaultSocial(data.sport),
  };
  await saveCard(card);
  updateHistoryCount();
  return card;
}

// Sweeps the scan beam down and back up the photo. Driven by requestAnimationFrame rather than a
// CSS animation, so it keeps moving on phones that pause or reduce CSS animations.
function startBeam() {
  const beam = $(".scan-beam"), box = $(".scan-photo");
  const period = matchMedia("(prefers-reduced-motion: reduce)").matches ? 3600 : 2200; // ms per sweep
  const t0 = performance.now();
  let raf = 0, lastUp = null;
  const frame = (now) => {
    const h = box.clientHeight;
    const phase = ((now - t0) / period) % 2;            // 0..2: down then up
    const up = phase > 1;
    const x = up ? 2 - phase : phase;
    const eased = x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; // ease in-out
    beam.style.transform = `translate3d(0, ${(eased * h).toFixed(1)}px, 0)`;
    if (up !== lastUp) { beam.classList.toggle("up", up); lastUp = up; }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

async function createCard(image, data, pages) {
  const card = await saveNewCard(image, data, pages);
  state.freshId = card.id; // just read in this session: Cancel may offer to discard it
  await openCard(card, "check"); // a fresh read always starts by checking the scores
}

async function openCard(card, step = "choose") {
  if (state.card?.id !== card.id) {
    state.done = {};
    state.lastAim = null;
  }
  state.card = card;
  card.data = normalize(card.data); // fills in fields added later (e.g. sport) for older saved cards
  card.social = { ...defaultSocial(card.data.sport), ...card.social };
  state.photoImg = await loadImage(card.image);
  showPage(0);
  renderEditor();
  syncSocialControls();
  renderShareState();
  setDetails(false); // details start folded away; the pencil by the title opens them
  show("Workspace");
  setStep(step, { replace: true });
}

let saveTimer;
// Write any pending edit now (before switching views, so lists see the latest state).
function flushSave() {
  if (!saveTimer) return Promise.resolve();
  clearTimeout(saveTimer);
  saveTimer = null;
  return state.card ? saveCard(state.card) : Promise.resolve();
}
function persist() {
  if (!state.card) return;
  state.card.updated = Date.now();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; saveCard(state.card); }, 400);
  renderShareState();
}

/* ---------------- public share links ---------------- */

function shareIsStale(card) {
  return card.share && card.updated > card.share.syncedAt;
}

function renderShareState() {
  const card = state.card;
  if (!card) return;
  const stale = shareIsStale(card);
  const pill = $("#sharePill");
  pill.hidden = !card.share;
  pill.classList.toggle("stale", !!stale);
  $("span", pill).textContent = stale ? "Public link needs update" : "Public link live";
  $("#sdIntro").hidden = !!card.share;
  $("#sdLinked").hidden = !card.share;
  if (card.share) {
    const url = card.share.url;
    $("#sdUrl").value = url;
    $("#sdOpen").href = url;
    $("#sdWhatsApp").href = `https://wa.me/?text=${encodeURIComponent(`${displayTitle(card.data)} ${url}`)}`;
    $("#sdNative").hidden = !navigator.share;
    $("#sdStale").hidden = !stale;
    $("#sdStatusText").textContent = stale ? "Live · out of date" : "Live";
    $("#sdMeta").textContent = `· updated ${timeAgo(card.share.syncedAt)}`;
  }
  renderAimStatus();
}

// Square JPEG used as the link preview image (og:image).
async function renderOgImage() {
  await ensureFonts();
  const c = document.createElement("canvas");
  renderSocial(c, state.card.data, { ...state.card.social, size: "square", photo: state.photoImg });
  return c.toDataURL("image/jpeg", 0.9);
}

async function shareRequest(method, path, body, token) {
  const res = await fetch(path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let out = {};
  try { out = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const err = new Error(res.status === 404 && !out.error ? "Sharing needs the SnapScoreCard server (npm start)." : out.error || `Request failed (${res.status}).`);
    err.status = res.status;
    throw err;
  }
  return out;
}

async function withBusy(btn, fn) {
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = "Working…"; }
  try { return await fn(); } finally { if (btn) { btn.disabled = false; btn.textContent = label; } }
}

async function markShared(share) {
  state.card.share = share;
  await saveCard(state.card);
  renderShareState();
  syncSocialControls();
  drawSocial();
  updateHistoryCount();
}

function timeAgo(ts) {
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(ts).toLocaleDateString();
}

/* ---------------- editor ---------------- */

// Multi-page scorecards: page through the original pages in the photo panel and zoom view.
function cardPages(card = state.card) {
  return card?.pages?.length > 1 ? card.pages : [card.image];
}

function showPage(i) {
  const pages = cardPages();
  state.page = Math.max(0, Math.min(pages.length - 1, i));
  $("#wsImg").src = pages[state.page];
  $("#zoomImg").src = pages[state.page];
  $("#pageNav").hidden = pages.length < 2;
  $("#pageNum").textContent = `Page ${state.page + 1} of ${pages.length}`;
  $$("#pageNav [data-page]").forEach((b) => (b.disabled = state.page + +b.dataset.page < 0 || state.page + +b.dataset.page >= pages.length));
}

$("#pageNav").addEventListener("click", (e) => {
  const b = e.target.closest("[data-page]");
  if (b) showPage(state.page + +b.dataset.page);
});

function renderHeader() {
  const d = state.card.data;
  $("#wsTitle").textContent = displayTitle(d);
  $("#wsEyebrow").textContent = [sportOf(d).label, metaLine(d)].filter(Boolean).join(" · ");
}

function renderEditor() {
  const d = state.card.data;
  $$("[data-bind]").forEach((el) => {
    const v = d[el.dataset.bind];
    el.value = v === null || v === undefined ? "" : v;
  });
  $("#fPointsTo").hidden = d.sport !== "pickleball";
  // Home–away scoreline only for team matches; tournaments and single matches have no two teams.
  $("#scoreline").hidden = d.event_type !== "team";
  renderMatches();
  renderHeader();
  renderFlags();
}

// "Double-check these": hard-to-read values from the AI plus scores that break the sport's rules.
function renderFlags() {
  const d = state.card.data;
  const items = [...d.uncertain_fields, ...scorecardProblems(d).map((p) => p.text)];
  $("#flags").hidden = !items.length;
  $("#checkHint").textContent = items.length
    ? `${items.length} thing${items.length > 1 ? "s" : ""} to double-check`
    : "Scores look right?";
  $("#flagList").innerHTML = "";
  items.forEach((f) => $("#flagList").appendChild(Object.assign(document.createElement("li"), { textContent: f })));

  const check = $("#sportCheck");
  check.hidden = d.sport_confidence !== "low";
  if (!check.hidden) {
    $("#sportCheckText").textContent = `Is this ${sportOf(d).label.toLowerCase()}? The scorecard could fit more than one sport.`;
    $$("#sportCheck [data-sport-confirm]").forEach((b) => b.classList.toggle("active", b.dataset.sportConfirm === d.sport));
  }
}

function setSport(sport) {
  const d = state.card.data;
  const prev = d.sport;
  d.sport = sport;
  d.sport_confidence = "high"; // the user has confirmed it
  if (sport !== "pickleball") d.points_to = 0;
  if (sport !== "padel") d.matches.forEach((m) => m.games.forEach((g) => (g.tiebreak = null)));
  // Swap default hashtags, but keep anything the user typed themselves.
  if (state.card.social.footer === SPORTS[prev]?.hashtags) state.card.social.footer = SPORTS[sport].hashtags;
  recalc(d);
  renderEditor();
  syncSocialControls();
  persist();
  if (state.step === "social") drawSocial();
}

function renderMatches() {
  const d = state.card.data;
  const sport = sportOf(d);
  const padel = sport.id === "padel";
  const cols = Math.max(sport.defaultUnits, ...d.matches.map((m) => m.games.length));
  const problems = new Map(scorecardProblems(d).map((p) => [`${p.match}:${p.unit}`, p.text]));
  const table = $("#matchTable");
  table.classList.toggle("is-padel", padel);
  const [sideA, sideB] = sideLabels(d);
  const head = `<thead><tr><th>Match</th><th>${sideA}</th><th>${sideB}</th>${Array.from({ length: cols }, (_, i) => `<th class="pts">${sport.abbr}${i + 1}</th>`).join("")}<th>${sport.units}</th><th></th></tr></thead>`;
  const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const rows = d.matches
    .map((m, i) => {
      const games = Array.from({ length: cols }, (_, g) => {
        const gm = m.games[g] || {};
        const unit = `${sport.unit.toLowerCase()} ${g + 1}`;
        const problem = problems.get(`${i}:${g}`);
        // Padel: a small third box for the tiebreak loser's points, written 7-6(5).
        const tb = padel
          ? `<input class="tb" data-m="${i}" data-g="${g}" data-s="tiebreak" value="${gm.tiebreak ?? ""}" inputmode="numeric" placeholder="tb" title="Tiebreak points of the side that lost the tiebreak" aria-label="Match ${i + 1} ${unit} tiebreak">`
          : "";
        return `<td class="pts" data-label="${sport.abbr}${g + 1}"><div class="pair${problem ? " invalid" : ""}"${problem ? ` title="${esc(problem)}"` : ""}><input data-m="${i}" data-g="${g}" data-s="home" value="${gm.home ?? ""}" inputmode="numeric" aria-label="Match ${i + 1} ${unit} home"><input data-m="${i}" data-g="${g}" data-s="away" value="${gm.away ?? ""}" inputmode="numeric" aria-label="Match ${i + 1} ${unit} away">${tb}</div></td>`;
      }).join("");
      const res = m.home_games_won !== null || m.away_games_won !== null ? `${m.home_games_won ?? "?"}–${m.away_games_won ?? "?"}` : "–";
      return `<tr class="${m.winner ? `win-${m.winner}` : ""}">
        <td class="lbl"><input data-m="${i}" data-k="label" value="${esc(m.label)}" placeholder="${i + 1}" aria-label="Match label"></td>
        <td class="home-name"><input data-m="${i}" data-k="home_player" value="${esc(m.home_player)}" aria-label="${sideA} player"></td>
        <td class="away-name"><input data-m="${i}" data-k="away_player" value="${esc(m.away_player)}" aria-label="${sideB} player"></td>
        ${games}
        <td class="res" data-label="${sport.units}">${res}</td>
        <td><button class="icon-btn" data-del="${i}" title="Remove match" aria-label="Remove match">×</button></td>
      </tr>`;
    })
    .join("");
  table.innerHTML = head + `<tbody>${rows}</tbody>`;
}

function onEditorInput(e) {
  const el = e.target;
  const d = state.card.data;
  if (el.dataset.bind) {
    const k = el.dataset.bind;
    if (k === "sport") return setSport(el.value);
    if (k === "event_type") {
      d.event_type = el.value;
      if (el.value === "team") recalc(d); // fill the overall score from the matches
      renderEditor();
      persist();
      if (state.step === "social") drawSocial();
      return;
    }
    if (k === "points_to") {
      d.points_to = +el.value || 0;
      renderMatches();
      renderFlags();
    } else {
      d[k] = k.endsWith("_score") ? (el.value === "" || isNaN(+el.value) ? null : +el.value) : el.value;
    }
    renderHeader();
  } else if (el.dataset.m !== undefined) {
    const m = d.matches[+el.dataset.m];
    if (el.dataset.k) m[el.dataset.k] = el.value;
    else {
      const g = +el.dataset.g;
      while (m.games.length <= g) m.games.push({ home: null, away: null, tiebreak: null });
      m.games[g][el.dataset.s] = el.value === "" || isNaN(+el.value) ? null : +el.value;
      // Trim trailing empty games/sets so exports stay clean.
      const empty = (x) => x.home === null && x.away === null && (x.tiebreak ?? null) === null;
      while (m.games.length && empty(m.games.at(-1))) m.games.pop();
    }
  } else return;
  persist();
  if (state.step === "social") drawSocial();
}

/* ---------------- social ---------------- */

function syncSocialControls() {
  const s = state.card.social;
  $("#sTitle").value = s.title || "";
  $("#sTitle").placeholder = displayTitle(state.card.data);
  $("#sMessage").value = s.message;
  $("#sFooter").value = s.footer;
  $("#sPhoto").checked = s.showPhoto;
  $("#sGames").checked = s.showGames;
  $("#sLink").checked = s.showLink !== false;
  $("#sLinkWrap").hidden = !state.card.share;
  $$(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.size === s.size));
  $$(".swatch").forEach((b) => b.classList.toggle("active", b.dataset.theme === s.theme));
  // Labels that depend on the sport and the chosen image size.
  const sport = sportOf(state.card.data);
  $("#sGamesLabel").textContent = `Show ${sport.unit.toLowerCase()}-by-${sport.unit.toLowerCase()} scores`;
  $("#sFooter").placeholder = sport.hashtags;
  const dims = { post: "Post 4:5", square: "Square", story: "Story 9:16" };
  $("#dlImgSize").textContent = dims[s.size];
}

let drawQueued = false;
function drawSocial() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(async () => {
    drawQueued = false;
    if (!state.card) return;
    await ensureFonts();
    const s = state.card.social;
    renderSocial($("#socialCanvas"), state.card.data, { ...s, link: state.card.share?.url, photo: state.photoImg });
  });
}

function canvasBlob() {
  // JPEG at high quality: ~5-8x smaller than PNG and visually the same (Instagram re-encodes to JPEG anyway).
  return new Promise((resolve) => $("#socialCanvas").toBlob(resolve, "image/jpeg", 0.92));
}

async function freshCanvasBlob() {
  await ensureFonts();
  renderSocial($("#socialCanvas"), state.card.data, { ...state.card.social, link: state.card.share?.url, photo: state.photoImg });
  return canvasBlob();
}

/* ---------------- steps: check → choose → one focused flow ---------------- */

const STEPS = ["check", "choose", "social", "link", "download"];
const AIMS = ["social", "link", "download"];
const AIM_LABELS = { social: "Post to social", link: "Share a link", download: "Download files" };
const stepId = (step) => `#step${step[0].toUpperCase()}${step.slice(1)}`;

// Navigate (adds a browser history entry, so Back walks through the steps).
function goStep(step) {
  if (!state.card) return;
  if (state.step === "check" && step !== "check") track("check_done", { sport: state.card.data.sport });
  const hash = `#/card/${state.card.id}/${step}`;
  // Switch right away; pushState records the step without a hashchange round trip.
  // Back/Forward still fire hashchange, which route() turns back into setStep().
  if (location.hash !== hash) history.pushState(null, "", hash);
  setStep(step);
}

function setStep(step, { replace = false } = {}) {
  if (!STEPS.includes(step)) step = "choose";
  const scrolled = state.step !== step;
  state.step = step;
  if (AIMS.includes(step)) state.lastAim = step;
  if (replace) history.replaceState(null, "", `#/card/${state.card.id}/${step}`);

  for (const st of STEPS) $(stepId(st)).hidden = st !== step;
  // The photo sits beside the editor while checking; the later steps get the full width.
  $("#wsGrid").classList.toggle("no-photo", step !== "check");

  // Step bar: 1 Check · 2 Choose · 3 <aim>
  const aim = state.lastAim;
  const current = AIMS.includes(step) ? "aim" : step;
  $$(".step-btn").forEach((b) => {
    const key = b.dataset.step;
    b.classList.toggle("active", key === current);
    b.classList.toggle("done", (key === "check" && step !== "check") || (key === "choose" && current === "aim"));
    b.setAttribute("aria-current", key === current ? "step" : "false");
  });
  $("#stepAimLabel").textContent = aim ? AIM_LABELS[aim] : "Finish";
  $("#stepAimBtn").disabled = !aim;

  renderNextUp();
  renderAimStatus();
  if (step === "social") {
    $("#sTitle").placeholder = displayTitle(state.card.data);
    drawSocial();
  }
  if (scrolled) window.scrollTo({ top: 0 });
}

// "What next?" row under each flow: the other aims, edit scores, upload another.
function renderNextUp() {
  const step = state.step;
  const box = $("#nextUp");
  box.hidden = !AIMS.includes(step);
  if (box.hidden) return;
  $$("#nextUp [data-aim]").forEach((b) => (b.hidden = b.dataset.aim === step));
  const finished = !!state.done[step];
  box.classList.toggle("is-done", finished);
  $("#nextUpTitle").textContent = finished ? "✓ Done. What next?" : "Also want to…";
}

function renderAimStatus() {
  if (!state.card) return;
  const share = state.card.share;
  $("#aimStatusLink").textContent = share ? (shareIsStale(state.card) ? "Link live · needs update" : "● Link is live") : "";
  $("#aimStatusSocial").textContent = state.done.social ? "✓ Done" : "";
  $("#aimStatusDownload").textContent = state.done.download ? "✓ Done" : "";
}

// Called when an aim's main action succeeds: confirm it and surface the other options.
function markDone(aim, message) {
  state.done[aim] = true;
  if (message) toast(message);
  renderAimStatus();
  if (state.step !== aim) return;
  renderNextUp();
  const box = $("#nextUp");
  box.classList.remove("flash");
  void box.offsetWidth;
  box.classList.add("flash");
}

/* ---------------- history ---------------- */

async function updateHistoryCount() {
  const cards = await listCards();
  const set = (id, n) => { const el = $(id); el.hidden = !n; el.textContent = n; };
  set("#historyCount", cards.length);
  set("#linksCount", cards.filter((c) => c.share).length);
}

/* ---------------- public links (manage shares) ---------------- */

async function renderLinks() {
  const shared = (await listCards()).filter((c) => c.share);
  const list = $("#linkList");
  list.innerHTML = "";
  $("#linksEmpty").hidden = shared.length > 0;
  for (const c of shared) {
    const d = c.data;
    const stale = c.updated > c.share.syncedAt;
    const row = document.createElement("div");
    row.className = "link-row";
    row.innerHTML = `<img alt="" loading="lazy">
      <div class="lr-main">
        <div class="lr-title"></div>
        <a class="lr-url" target="_blank" rel="noopener"></a>
        <div class="lr-meta"><span class="lr-badge sport"></span><span class="lr-badge stale" hidden>Edited since sharing</span><span class="lr-when"></span></div>
      </div>
      <div class="row-gap">
        <button class="btn btn-small" data-l="copy">Copy</button>
        <a class="btn btn-ghost btn-small" data-l="open" target="_blank" rel="noopener">Open</a>
        <button class="btn btn-ghost btn-small" data-l="edit"></button>
        <button class="link danger" data-l="stop">Stop sharing</button>
      </div>`;
    $("img", row).src = c.thumb;
    $(".lr-title", row).textContent = displayTitle(d);
    $(".lr-url", row).textContent = c.share.url.replace(/^https?:\/\//, "");
    $(".lr-url", row).href = c.share.url;
    $('[data-l="open"]', row).href = c.share.url;
    $(".sport", row).textContent = sportOf(d).label;
    $(".stale", row).hidden = !stale;
    $(".lr-when", row).textContent = `Updated ${timeAgo(c.share.syncedAt)}`;
    $('[data-l="edit"]', row).textContent = stale ? "Open to update" : "Edit";
    row.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-l]");
      if (!btn) return;
      if (btn.dataset.l === "copy") {
        try { await navigator.clipboard.writeText(c.share.url); toast("Link copied"); } catch { toast("Copy not available here", true); }
      } else if (btn.dataset.l === "edit") {
        location.hash = `#/card/${c.id}/link`;
      } else if (btn.dataset.l === "stop") {
        if (!confirm("Stop sharing? The link will stop working for everyone.")) return;
        try {
          await shareRequest("DELETE", `api/share/${c.share.id}`, null, c.share.token);
        } catch (err) {
          if (err.status !== 404) return toast(err.message, true);
        }
        c.share = undefined;
        await saveCard(c);
        if (state.card?.id === c.id) { state.card.share = undefined; syncSocialControls(); drawSocial(); }
        toast("Link removed");
        updateHistoryCount();
        renderLinks();
      }
    });
    list.appendChild(row);
  }
  show("Links");
}

// Match details (sport, title, competition, date, venue, format, teams, overall score)
// stay folded away so the Check step starts with the scores; the pencil opens them.
function setDetails(open) {
  $("#detailsCard").hidden = !open;
  const btn = $("#editDetailsBtn");
  btn.setAttribute("aria-expanded", String(open));
  btn.classList.toggle("active", open);
  btn.title = open ? "Hide match details" : "Edit match details";
  btn.querySelector(".edit-label").textContent = open ? "Hide details" : "Edit details";
  const tg = $("#detailsToggle");
  tg.setAttribute("aria-expanded", String(open));
  tg.classList.toggle("open", open);
  tg.querySelector(".dt-label").textContent = open ? "Hide match details" : "Match details";
}

function toggleDetails(el) {
  const open = $("#detailsCard").hidden;
  if (open && state.step !== "check") goStep("check");
  setDetails(open);
  if (open) {
    const card = $("#detailsCard");
    requestAnimationFrame(() => {
      card.scrollIntoView({ behavior: "smooth", block: "start" });
      $('[data-bind="title"]').focus({ preventScroll: true });
    });
  } else if (el && (el.closest(".details-foot") || el.id === "detailsToggle")) {
    // Closed from the bottom Done or the Matches toggle: land on the Matches card.
    const m = $(".matches-head").closest(".card");
    requestAnimationFrame(() => {
      if (m.getBoundingClientRect().top < 70) m.scrollIntoView({ behavior: "smooth", block: "start" });
      $("#detailsToggle").focus({ preventScroll: true });
    });
  } else {
    $("#editDetailsBtn").focus({ preventScroll: true });
  }
}

function focusShareCard() {
  goStep("link");
}

async function renderHistory() {
  const cards = await listCards();
  const g = $("#gallery");
  g.innerHTML = "";
  $("#galleryEmpty").hidden = cards.length > 0;
  for (const c of cards) {
    const d = c.data;
    const s = sides(d);
    const tile = document.createElement("div");
    tile.className = "tile";
    tile.tabIndex = 0;
    tile.innerHTML = `<img alt="" loading="lazy"><span class="score"></span><span class="sport-badge"></span>${c.share ? '<span class="shared-badge">Public link</span>' : ""}<button class="icon-btn del" title="Delete" aria-label="Delete">×</button><div class="meta"><b></b><span></span></div>`;
    $("img", tile).src = c.thumb;
    $(".score", tile).textContent = s ? `${s.homeScore ?? "–"}–${s.awayScore ?? "–"}` : plural(d.matches.length, "match", "matches");
    $("b", tile).textContent = displayTitle(d);
    $(".sport-badge", tile).textContent = sportOf(d).label;
    $(".meta span", tile).textContent = metaLine(d) || new Date(c.created).toLocaleDateString();
    tile.addEventListener("click", (e) => {
      if (e.target.closest(".del")) return;
      location.hash = `#/card/${c.id}`;
    });
    tile.addEventListener("keydown", (e) => e.key === "Enter" && (location.hash = `#/card/${c.id}`));
    $(".del", tile).addEventListener("click", async () => {
      await deleteCard(c.id);
      if (state.card?.id === c.id) state.card = null;
      updateHistoryCount();
      renderHistory();
    });
    g.appendChild(tile);
  }
  show("History");
}

/* ---------------- leave / discard a just-read card ---------------- */

async function onLeaveChoice(choice) {
  $("#leaveDialog").close();
  if (choice === "stay") return;
  const c = state.card;
  if (choice === "discard" && c) {
    clearTimeout(saveTimer);
    saveTimer = null;
    await deleteCard(c.id);
    track("card_discard", { sport: c.data?.sport });
    state.card = null;
    state.freshId = null;
    updateHistoryCount();
    location.hash = "";
    show("Upload");
    toast("Scorecard discarded");
    return;
  }
  await actions.newCard();
}

/* ---------------- account, scans & checkout ---------------- */

const PENDING_KEY = "snapscorecard.pending";
// The photo (or the pages of one PDF scorecard) waiting for a scan to become available.
state.pending = (() => {
  try {
    const v = sessionStorage.getItem(PENDING_KEY);
    return v?.startsWith("[") ? JSON.parse(v) : v || null;
  } catch { return null; }
})();

function setPending(image) {
  state.pending = image || null;
  try {
    if (image) sessionStorage.setItem(PENDING_KEY, Array.isArray(image) ? JSON.stringify(image) : image);
    else sessionStorage.removeItem(PENDING_KEY);
  } catch { /* too big or private mode: it stays for this page only */ }
  renderAccount();
  if (image) $("#pendingCard").scrollIntoView({ block: "nearest" });
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function renderAccount() {
  const a = account;
  const btn = $("#acctBtn");
  btn.hidden = !a.billing;
  if (a.billing) {
    $("#acctLabel").textContent = a.signed_in ? String(a.credits + a.free_left) : "Sign in";
    btn.classList.toggle("signed-in", a.signed_in);
    btn.setAttribute("aria-label", a.signed_in ? `Account: ${plural(a.credits + a.free_left, "scan")} left` : "Sign in");
    btn.title = a.signed_in ? `${plural(a.credits + a.free_left, "scan")} left` : "Sign in or create an account";
  }

  const meter = $("#scanMeter");
  meter.hidden = !a.billing;
  if (a.billing) {
    let text, link;
    if (a.signed_in) {
      const total = a.credits + a.free_left;
      text = total ? `<b>${plural(total, "scan")}</b> left` : "You're out of scans.";
      link = `<button class="link" type="button" data-action="buy">${total ? "Buy more" : "Buy scans"}</button>`;
    } else if (a.free_left > 0) {
      text = `<b>${a.free_left} of ${a.free_total}</b> free scans left on this device.`;
      link = `<button class="link" type="button" data-action="signUp">Create a free account</button> for 1 more.`;
    } else {
      text = `You've used your ${a.free_total} free scans.`;
      link = `<button class="link" type="button" data-action="signUp">Create a free account</button> for 1 more, or <button class="link" type="button" data-action="signIn">sign in</button>.`;
    }
    meter.innerHTML = `${text} ${link}`;
  }

  const pend = $("#pendingCard");
  pend.hidden = !state.pending;
  if (state.pending) {
    $("#pendingImg").src = Array.isArray(state.pending) ? state.pending[0] : state.pending;
    const canRead = !a.billing || a.free_left > 0 || (a.signed_in && a.credits > 0);
    $("#pendingTitle").textContent = canRead ? "Your photo is ready to read" : "Your photo is waiting";
    $("#pendingSub").textContent = canRead
      ? `This uses 1 of your ${plural(a.credits + a.free_left, "scan")}.`
      : a.signed_in ? "Buy a scan pack to read it." : "Sign in to read it with your free account scan.";
    $("[data-action='readPending']").textContent = canRead ? "Read it now" : a.signed_in ? "Buy scans" : "Sign in";
    $("[data-action='readPending']").dataset.mode = canRead ? "read" : "pay";
  }

  if ($("#acctDialog").open) fillAccount();
}
onAccountChange(renderAccount);
window.addEventListener("scans-recovered", (e) => toast(`Payment confirmed. ${plural(e.detail, "scan")} added to your account.`));

function closeDialogs() { $$("dialog[open]").forEach((d) => d.close()); }

function fillAccount() {
  $("#acctTitle").textContent = account.email || "Signed in";
  $("#acctCredits").textContent = account.credits;
  $("#acctFree").textContent = account.free_left;
  $("#acctCreditsLbl").textContent = `${account.credits === 1 ? "scan" : "scans"} in your account`;
  $("#acctFreeLbl").textContent = `free ${account.free_left === 1 ? "scan" : "scans"} on this device`;
  $("#acctFreeBox").hidden = !account.free_left;
}
function openAccount() {
  fillAccount();
  $("#acctDialog").showModal();
}

// Who each pack suits, with the page that explains it.
const PACK_FIT = {
  starter: ["A captain's home season", "/for/captains.html"],
  club: ["One tournament day", "/for/tournaments.html"],
  season: ["A whole club, all season", "/for/clubs.html"],
};

/** Buy screen. `why`: buy (from a menu) · no_credits · sign_in (anonymous, out of free scans).
 *  `pick`: a pack code to highlight (from a "Buy" link on the /for/ pages). */
function openBuy(why = "buy", pick = null) {
  closeDialogs();
  const a = account;
  const signedOut = !a.signed_in;
  $("#buyTitle").textContent = why === "sign_in" ? `You've used your ${a.free_total} free scans` : why === "no_credits" ? "You're out of scans" : "Buy scans";
  $("#buyLede").textContent = signedOut
    ? "Create a free account to get 1 more free scan. After that, scan packs start at " + (a.packages[0] ? money(a.packages[0].price_minor, a.packages[0].currency) : "£2.99") + "."
    : "Each scan reads one scorecard photo. Scans never expire.";
  $("#buySignin").hidden = !signedOut;
  const off = a.payments === "off";
  const chosen = pick && a.packages.some((p) => p.code === pick) ? pick : null;
  const isBest = (p) => (chosen ? p.code === chosen : p.badge === "Best value");
  $("#packs").innerHTML = a.packages.map((p) => {
    const fit = PACK_FIT[p.code];
    const badge = chosen === p.code ? "Your pick" : p.badge;
    return `
    <div class="pack${isBest(p) ? " best" : ""}">
      ${badge ? `<span class="pack-badge">${escapeHtml(badge)}</span>` : ""}
      <b class="pack-name">${escapeHtml(p.name)}</b>
      <span class="pack-scans">${p.scans} scans</span>
      <span class="pack-price">${money(p.price_minor, p.currency)}</span>
      <span class="pack-per">${perScan(p.price_minor, p.scans, p.currency)}</span>
      ${fit ? `<a class="pack-fit" href="${fit[1]}" target="_blank" rel="noopener">${escapeHtml(fit[0])}</a>` : ""}
      <button class="btn btn-small${isBest(p) ? "" : " btn-ghost"}" type="button" data-action="${signedOut ? "signUp" : "checkout"}" data-pack="${p.code}" ${off && !signedOut ? "disabled" : ""}>
        ${signedOut ? "Sign up to buy" : off ? "Coming soon" : `Buy ${escapeHtml(p.name)}`}
      </button>
    </div>`;
  }).join("");
  $("#buyNote").textContent = (a.payments === "test" ? "Test mode: no real money is taken. Pay with card 4242 4242 4242 4242, any future date and any CVC. " : "")
    + "Secure payment by Stripe. Scans never expire. All sales are final, except where the law says otherwise.";
  buyChosen = false;
  $("#buyDialog").showModal();
  // Coming from a "Buy" link: bring the chosen pack into view (on phones the packs stack).
  if (chosen) $("#packs .pack.best")?.scrollIntoView({ block: "center" });
  track(why === "buy" ? "buy_view" : "paywall_view", { detail: why });
}
// Closed without picking a pack or signing up: count it as a dismissal.
let buyChosen = false;
$("#buyDialog").addEventListener("click", (e) => { if (e.target.closest('[data-action="checkout"],[data-action="signUp"],[data-action="signIn"]')) buyChosen = true; });
$("#buyDialog").addEventListener("close", () => { if (!buyChosen) track("paywall_dismiss"); });

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

async function initAccount() {
  renderAccount();
  const params = new URLSearchParams(location.search);
  const result = params.get("checkout");
  const buy = params.get("buy"); // "Buy" links on the /for/ pages: /?buy=<pack code>
  if (result || buy) history.replaceState(null, "", location.pathname + location.hash);
  await refreshAccount();
  if (buy && account.billing) openBuy("buy", buy);
  if (result === "cancel") { toast("Checkout cancelled. No payment was taken."); track("checkout_cancel"); }
  if (result === "success" && params.get("session_id")) {
    toast("Confirming your payment…");
    const out = await confirmCheckout(params.get("session_id"));
    if (out?.status === "paid") count("purchase", { detail: account.payments });
    if (out?.status === "paid") toast(`Payment received. ${plural(out.scans, "scan")} added to your account.`);
    else if (out?.status === "pending") toast("Payment is still processing. Your scans will appear shortly.");
    else toast("We couldn't confirm that payment. If you were charged, use Send feedback and we'll sort it out.", true);
  }
}

/* ---------------- actions ---------------- */

const actions = {
  home: () => { state.freshId = null; location.hash = ""; show("Upload"); },
  newCard: async () => {
    state.freshId = null; // once you leave a card it's kept, so Cancel won't offer to discard it later
    await flushSave();
    location.hash = "";
    show("Upload");
    toast("Saved in History. Upload the next scorecard.");
  },
  cancelCard: () => {
    const c = state.card;
    const untouched = c && state.freshId === c.id && !c.share && !Object.keys(state.done || {}).length;
    if (!untouched) return actions.newCard();
    $("#leaveDialog").showModal();
  },
  history: () => { location.hash = "#/history"; },
  links: () => { location.hash = "#/links"; },
  help: () => { location.hash = "#/help"; },
  browse: () => $("#fileInput").click(),
  camera: () => $("#cameraInput").click(),
  sample: async () => {
    const pref = getSportPref();
    const sample = SAMPLES[pref === "auto" ? "table_tennis" : pref];
    track("sample_open", { sport: sample.sport });
    return createCard(drawSamplePhoto(sample), normalize(structuredClone(sample)));
  },
  zoom: () => $("#zoomDialog").showModal(),
  account: () => (account.signed_in ? openAccount() : signIn("in")),
  signIn: () => { closeDialogs(); return signIn("in"); },
  signUp: () => { closeDialogs(); return signIn("up"); },
  signOut: async () => { closeDialogs(); await signOut(); toast("Signed out"); },
  buy: () => openBuy("buy"),
  checkout: (btn) => withBusy(btn, () => startCheckout(btn.dataset.pack)),
  closeDialog: (btn) => btn.closest("dialog")?.close(),
  readPending: () => { const img = state.pending; if (img) return readImage(img); },
  dropPending: () => setPending(null),
  recalc: () => { recalc(state.card.data); renderEditor(); persist(); toast(`Totals recalculated from the ${sportOf(state.card.data).unit.toLowerCase()} scores`); },
  addMatch: () => { state.card.data.matches.push(emptyMatch()); renderMatches(); persist(); },
  gotoShare: () => focusShareCard(),
  toggleDetails: (el) => toggleDetails(el),
  createShare: () =>
    withBusy($("#sdCreate"), async () => {
      const card = state.card;
      const out = await shareRequest("POST", "api/share", { data: card.data, social: card.social, photo: card.image, og: await renderOgImage() });
      await markShared({ id: out.id, token: out.token, url: out.url, syncedAt: Date.now() });
      markDone("link", "Public link created");
      track("link_create", { sport: card.data.sport });
    }),
  updateShare: (btn) =>
    withBusy(btn, async () => {
      const card = state.card;
      try {
        const out = await shareRequest("PUT", `api/share/${card.share.id}`, { data: card.data, social: card.social, og: await renderOgImage() }, card.share.token);
        await markShared({ ...card.share, url: out.url, syncedAt: Date.now() });
        markDone("link", "Link updated");
        track("link_update", { sport: card.data.sport });
      } catch (err) {
        if (err.status === 404) { await markShared(undefined); throw new Error("That link no longer exists. Create a new one."); }
        throw err;
      }
    }),
  copyShareLink: async () => {
    try {
      await navigator.clipboard.writeText(state.card.share.url);
      markDone("link", "Link copied");
    } catch {
      $("#sdUrl").select();
      toast("Press Ctrl+C to copy");
    }
  },
  nativeShareLink: async () => {
    try {
      await navigator.share({ title: displayTitle(state.card.data), url: state.card.share.url });
    } catch (e) {
      if (e.name !== "AbortError") toast("Sharing failed", true);
    }
  },
  deleteShare: async () => {
    if (!confirm("Stop sharing? The link will stop working for everyone.")) return;
    const card = state.card;
    try {
      await shareRequest("DELETE", `api/share/${card.share.id}`, null, card.share.token);
    } catch (err) {
      if (err.status !== 404) throw err;
    }
    await markShared(undefined);
    toast("Link removed");
    track("link_delete", { sport: card.data.sport });
  },
  copyText: async () => {
    try {
      await navigator.clipboard.writeText(toText(state.card.data));
      markDone("download", "Copied to clipboard");
    } catch {
      toast("Clipboard not available in this browser", true);
    }
  },
  downloadImage: async () => {
    const blob = await freshCanvasBlob();
    download(blob, `${slug(state.card.data)}-${state.card.social.size}.jpg`);
    markDone("social", "Image saved");
    track("social_download", { sport: state.card.data.sport, detail: state.card.social.size });
  },
  shareImage: async () => {
    const blob = await freshCanvasBlob();
    const file = new File([blob], `${slug(state.card.data)}.jpg`, { type: "image/jpeg" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: displayTitle(state.card.data), text: state.card.social.message || undefined });
        markDone("social");
        track("social_share", { sport: state.card.data.sport, detail: state.card.social.size });
      } catch (e) {
        if (e.name !== "AbortError") toast("Sharing failed. Use Download instead.", true);
      }
    } else {
      download(blob, file.name);
      markDone("social", "Sharing isn't supported here, so the image was downloaded");
    }
  },
  clearHistory: async () => {
    if (!confirm("Delete all saved scorecards from this device?")) return;
    await clearCards();
    state.card = null;
    updateHistoryCount();
    renderHistory();
  },
};

document.addEventListener("click", async (e) => {
  const a = e.target.closest("[data-action]");
  if (a) {
    e.preventDefault();
    try { await actions[a.dataset.action]?.(a); } catch (err) { console.error(err); toast(err.message || "Something went wrong", true); }
    return;
  }
  const exp = e.target.closest("[data-export]");
  if (exp && state.card) {
    try {
      if (exp.dataset.export === "pdf") await toPdf(state.card.data, $("#pdfPhoto").checked ? cardPages() : null);
      else exportAs(exp.dataset.export, state.card.data);
      markDone("download", `${exp.querySelector("b").textContent} downloaded`);
      track("export", { sport: state.card.data.sport, detail: exp.dataset.export });
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }
  const del = e.target.closest("[data-del]");
  if (del) {
    state.card.data.matches.splice(+del.dataset.del, 1);
    renderMatches();
    persist();
    return;
  }
  const pick = e.target.closest("[data-sport-pick]");
  if (pick) return setSportPref(pick.dataset.sportPick);
  const confirmBtn = e.target.closest("[data-sport-confirm]");
  if (confirmBtn) return setSport(confirmBtn.dataset.sportConfirm);
  const aimBtn = e.target.closest("[data-aim]");
  if (aimBtn) return goStep(aimBtn.dataset.aim);
  const stepBtn = e.target.closest("[data-step]");
  if (stepBtn && !stepBtn.disabled) return goStep(stepBtn.dataset.step === "aim" ? state.lastAim || "choose" : stepBtn.dataset.step);
  const seg = e.target.closest(".seg-btn");
  if (seg) {
    state.card.social.size = seg.dataset.size;
    syncSocialControls(); persist(); drawSocial();
    return;
  }
  const sw = e.target.closest(".swatch");
  if (sw) {
    state.card.social.theme = sw.dataset.theme;
    syncSocialControls(); persist(); drawSocial();
  }
});

$("#stepCheck").addEventListener("input", onEditorInput);
$("#stepCheck").addEventListener("change", (e) => {
  // Refresh the result column / winner highlight once a field is committed.
  if (e.target.dataset.g !== undefined) {
    const m = state.card.data.matches[+e.target.dataset.m];
    const single = { ...state.card.data, matches: [m] };
    recalc(single);
    renderMatches();
    renderFlags();
  }
});

const socialBind = { sTitle: "title", sMessage: "message", sFooter: "footer" };
for (const [id, key] of Object.entries(socialBind)) {
  $(`#${id}`).addEventListener("input", (e) => { state.card.social[key] = e.target.value; persist(); drawSocial(); });
}
$("#sPhoto").addEventListener("change", (e) => { state.card.social.showPhoto = e.target.checked; persist(); drawSocial(); });
$("#sGames").addEventListener("change", (e) => { state.card.social.showGames = e.target.checked; persist(); drawSocial(); });
$("#sLink").addEventListener("change", (e) => { state.card.social.showLink = e.target.checked; persist(); drawSocial(); });

// Theme swatches.
for (const [key, t] of Object.entries(THEMES)) {
  const b = document.createElement("button");
  b.className = "swatch";
  b.dataset.theme = key;
  b.title = t.name;
  b.setAttribute("aria-label", `${t.name} theme`);
  b.style.background = `linear-gradient(135deg, ${t.bg[0]} 0 55%, ${t.accent} 55% 100%)`;
  $("#themeSwatches").appendChild(b);
}

// Upload inputs: file picker, camera, drag & drop, paste.
$("#fileInput").addEventListener("change", (e) => { handleFile(e.target.files[0]); e.target.value = ""; });
$("#cameraInput").addEventListener("change", (e) => { handleFile(e.target.files[0]); e.target.value = ""; });
const dz = $("#dropzone");
["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("drag"); }));
["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, () => dz.classList.remove("drag")));
// stopPropagation: the window-level drop handler below would otherwise upload the same file again.
dz.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); handleFile(e.dataTransfer.files[0]); });
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  if (!$("#viewUpload").hidden && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
});
window.addEventListener("paste", (e) => {
  if (e.target.closest?.("input, textarea")) return;
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
  if (item) handleFile(item.getAsFile());
});

initThemeToggle($("#themeToggle"));
// Sport icons in pills, the guide and anywhere else marked with data-icon.
$$("[data-icon]").forEach((el) => { el.outerHTML = sportIconSvg(el.dataset.icon); });
// Guide contents: scroll within the page instead of changing the #/route.
$(".guide-toc").addEventListener("click", (e) => {
  const a = e.target.closest("a[href^='#g-']");
  if (!a) return;
  e.preventDefault();
  document.querySelector(a.getAttribute("href"))?.scrollIntoView({ behavior: "smooth", block: "start" });
});
renderSportPicker();
updateHistoryCount();
route();
initAccount();

$("#leaveDialog").addEventListener("click", (e) => {
  const b = e.target.closest("[data-leave]");
  if (b) onLeaveChoice(b.dataset.leave);
  else if (e.target === e.currentTarget) $("#leaveDialog").close(); // backdrop click = keep editing
});

// ---------- "Share with friends" invite card (home page) ----------
(function initInvite() {
  const url = "https://www.snapscorecard.xyz";
  const text = "Snap a photo of a table tennis, padel or pickleball scorecard and get the results as a shareable image, link or PDF:";
  const e = encodeURIComponent;
  const links = {
    whatsapp: `https://wa.me/?text=${e(text + " " + url)}`,
    telegram: `https://t.me/share/url?url=${e(url)}&text=${e(text)}`,
    x: `https://twitter.com/intent/tweet?text=${e(text)}&url=${e(url)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`,
    email: `mailto:?subject=${e("Try SnapScoreCard")}&body=${e(text + "\n\n" + url)}`,
  };
  const input = $("#inviteUrl");
  if (!input) return;
  input.value = url;
  for (const [k, href] of Object.entries(links)) {
    const a = $(`[data-invite="${k}"]`);
    if (!a) continue;
    a.href = href;
    a.addEventListener("click", () => track("invite_share", { detail: k }));
  }
  const native = $('[data-invite="native"]');
  if (navigator.share) native.hidden = false;
  native.addEventListener("click", async () => {
    try { await navigator.share({ title: "SnapScoreCard", text, url }); track("invite_share", { detail: "native" }); } catch {}
  });
  input.addEventListener("focus", () => input.select());
  $('[data-invite="copy"]').addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(url); toast("Link copied. Paste it to a friend!"); track("invite_share", { detail: "copy" }); }
    catch { input.select(); toast("Press Ctrl+C / ⌘C to copy", true); }
  });
})();

// ---------- feedback widget: keep its round button clear of the pinned step buttons ----------
// The widget (kipergil.github.io/feedback) sits in the bottom corner. On the Check and social steps the
// Continue / Download / Share bar is pinned to the bottom too, so lift the button above that bar while
// it is on screen and would sit under the button. Page styles override the widget's own --offset.
(function keepFeedbackClear() {
  const update = () => {
    const host = document.querySelector("[data-app-feedback]");
    if (!host) return;
    const bar = [...document.querySelectorAll("#viewWorkspace .step-actions")].find((e) => e.offsetParent && getComputedStyle(e).position === "sticky");
    let lift = 0;
    if (bar && !$("#viewWorkspace").hidden) {
      const r = bar.getBoundingClientRect();
      if (r.right > innerWidth - 72 && r.top < innerHeight) lift = Math.round(innerHeight - r.top + 12);
    }
    if (lift) host.style.setProperty("--offset", lift + "px");
    else host.style.removeProperty("--offset");
  };
  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); };
  new MutationObserver(schedule).observe(document.body, { attributes: true, attributeFilter: ["hidden"], subtree: true, childList: true });
  addEventListener("resize", schedule);
  addEventListener("scroll", schedule, { passive: true });
  schedule();
})();
