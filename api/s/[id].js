// Vercel function: the public share page, reached through the /s/:id rewrite in vercel.json.
import { vercelHandler } from "../../lib/router.js";

export default vercelHandler((req) => `/s/${req.query.id}`);
