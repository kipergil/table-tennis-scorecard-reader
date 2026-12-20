// Opens a PDF in the browser with pdf.js and turns its pages into JPEG images, so a PDF scorecard
// goes through the same AI read as a photo. Nothing is uploaded until a page is read.

const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38";
export const MAX_PDF_PAGES = 20; // pages offered in the page picker
export const MAX_PAGES = 8; // pages read together as one scorecard (matches the server)

let libPromise;
function pdfjs() {
  libPromise ??= import(`${PDFJS}/pdf.min.mjs`).then((lib) => {
    // Browsers won't start a worker straight from another origin, so start it from a small
    // same-origin module that imports the CDN copy.
    const src = URL.createObjectURL(new Blob([`import "${PDFJS}/pdf.worker.min.mjs";`], { type: "text/javascript" }));
    lib.GlobalWorkerOptions.workerPort = new Worker(src, { type: "module" });
    return lib;
  });
  libPromise.catch(() => { libPromise = undefined; }); // allow a retry after a network error
  return libPromise;
}

export const isPdf = (file) => file?.type === "application/pdf" || /\.pdf$/i.test(file?.name || "");

export class PdfError extends Error {}

/** Loads a PDF file. Returns { pages, render(pageNumber, maxSide, quality), close() }. */
export async function openPdf(file) {
  let lib;
  try {
    lib = await pdfjs();
  } catch {
    throw new PdfError("Couldn't load the PDF reader. Check your connection and try again.");
  }
  let doc;
  try {
    doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  } catch (err) {
    throw new PdfError(err?.name === "PasswordException"
      ? "That PDF is password-protected. Save a copy without a password and try again."
      : "Couldn't open that PDF. Try exporting it again, or upload a photo instead.");
  }
  return {
    pages: doc.numPages,
    /** Renders one page (1-based) on a white background and returns a JPEG data URL. */
    async render(n, maxSide = 2000, quality = 0.88) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(4, maxSide / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = Object.assign(document.createElement("canvas"), {
        width: Math.round(viewport.width),
        height: Math.round(viewport.height),
      });
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      page.cleanup();
      return canvas.toDataURL("image/jpeg", quality);
    },
    close: () => doc.destroy(),
  };
}
