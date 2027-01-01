// Vercel function: /guides/, /guides/<slug>, /guides/sitemap.xml (see lib/guides.js)
import { vercelHandler } from "../lib/router.js";

export default vercelHandler((req) => `/guides/${req.query.path || ""}`.replace(/\/+$/, "/"));
