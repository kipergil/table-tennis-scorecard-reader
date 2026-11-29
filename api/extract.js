// Vercel function: POST /api/extract
import { vercelHandler } from "../lib/router.js";

export const config = { maxDuration: 60 };
export default vercelHandler(() => "/api/extract");
