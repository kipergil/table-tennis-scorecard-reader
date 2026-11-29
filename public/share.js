// Client-side enhancements for the public share page (/s/<id>):
// live social image in any size, PNG download, document exports and link sharing.
import { renderSocial, ensureFonts } from "./js/social.js";
import { exportAs, toPdf, download } from "./js/exporters.js";
import { slug } from "./js/model.js";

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
  renderSocial(canvas, share.data, { ...social, photo });
  canvas.hidden = false;
  $("#ogFallback").hidden = true;
  $$(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.size === social.size));
}

document.addEventListener("click", async (e) => {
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
    $("#socialCanvas").toBlob((blob) => {
      if (blob) download(blob, `${slug(share.data)}-${social.size}.png`);
      else toast("Couldn't create the image", true);
    }, "image/png");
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

(async () => {
  if (social.showPhoto) photo = await loadPhoto(share.photoUrl);
  await draw();
})();
