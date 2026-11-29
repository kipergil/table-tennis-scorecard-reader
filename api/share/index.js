// Vercel function: POST /api/share (create a public link)
import { vercelHandler } from "../../lib/router.js";

export default vercelHandler(() => "/api/share");
