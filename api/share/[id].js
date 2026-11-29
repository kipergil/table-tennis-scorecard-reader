// Vercel function: GET / PUT / DELETE /api/share/:id
import { vercelHandler } from "../../lib/router.js";

export default vercelHandler((req) => `/api/share/${req.query.id}`);
