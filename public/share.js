// Client-side enhancements for the public share page (/s/<id>):
// live social image in any size, PNG download, document exports and link sharing.
import { renderSocial, ensureFonts } from "./js/social.js";
import { exportAs, toPdf, download } from "./js/exporters.js";
import { slug, displayTitle } from "./js/model.js";
import { initThemeToggle } from "./js/theme.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const share = JSON.parse($("#share-data").textContent);
const social = { ...share.social };
let photo = null;

let toastTimer;
function toast(msg, isError = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("error", isError);
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

// Photos may live on another origin (Vercel Blob); CORS keeps the canvas exportable.
function loadPhoto(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function photoDataUrl() {
  if (!photo) return null;
  try {
    const c = Object.assign(document.createElement("canvas"), { width: photo.naturalWidth, height: photo.naturalHeight });
    c.getContext("2d").drawImage(photo, 0, 0);
    return c.toDataURL("image/jpeg", 0.88);
  } catch {
    return null;
  }
}

async function draw() {
  await ensureFonts();
  const canvas = $("#socialCanvas");
  renderSocial(canvas, share.data, { ...social, link: location.origin + location.pathname, photo });
  canvas.hidden = false;
  $("#ogFallback").hidden = true;
  $$(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.size === social.size));
  const dims = { post: "Post 4:5 · 1080 × 1350", square: "Square · 1080 × 1080", story: "Story 9:16 · 1080 × 1920" };
  $("#dlImgSize").textContent = dims[social.size];
}

// JPEG at high quality: ~5-8x smaller than PNG and visually the same (Instagram re-encodes to JPEG anyway).
function imageBlob() {
  return new Promise((resolve) => $("#socialCanvas").toBlob(resolve, "image/jpeg", 0.92));
}

// Results / Game scores tabs on the match table.
function selectTab(name, focus = false) {
  $$(".share-tab").forEach((t) => {
    const on = t.dataset.tab === name;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  });
  const r = $("#panelResults"), sc = $("#panelScores");
  if (r && sc) { r.hidden = name !== "results"; sc.hidden = name !== "scores"; }
}
document.querySelector(".share-tabs")?.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const cur = $(".share-tab.active")?.dataset.tab;
  selectTab(cur === "results" ? "scores" : "results", true);
});

document.addEventListener("click", async (e) => {
  const tab = e.target.closest(".share-tab");
  if (tab) return selectTab(tab.dataset.tab);
  const seg = e.target.closest(".seg-btn");
  if (seg) {
    social.size = seg.dataset.size;
    return draw();
  }
  const exp = e.target.closest("[data-export]");
  if (exp) {
    try {
      if (exp.dataset.export === "pdf") await toPdf(share.data, photoDataUrl());
      else exportAs(exp.dataset.export, share.data);
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (action === "downloadImage") {
    await draw();
    const blob = await imageBlob();
    if (blob) download(blob, `${slug(share.data)}-${social.size}.jpg`);
    else toast("Couldn't create the image", true);
  } else if (action === "shareImage") {
    await draw();
    const blob = await imageBlob();
    if (!blob) return toast("Couldn't create the image", true);
    const file = new File([blob], `${slug(share.data)}.jpg`, { type: "image/jpeg" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: displayTitle(share.data) }); } catch { /* cancelled */ }
    } else {
      download(blob, file.name);
      toast("Sharing isn't supported here, so the image was downloaded");
    }
  } else if (action === "copyLink") {
    try {
      await navigator.clipboard.writeText(share.url);
      toast("Link copied");
    } catch {
      toast("Copy the address from your browser bar", true);
    }
  } else if (action === "nativeShare") {
    try {
      await navigator.share({ title: document.title, url: share.url });
    } catch { /* cancelled */ }
  }
});

if (navigator.share) $('[data-action="nativeShare"]').hidden = false;
initThemeToggle($("#themeToggle"));

(async () => {
  if (social.showPhoto) photo = await loadPhoto(share.photoUrl);
  await draw();
})();
