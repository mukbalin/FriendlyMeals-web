import { env } from "node:process";
import { handleAiRequest } from "../app/server/ai-handler";

export default {
    fetch(request: Request): Promise<Response> {
        return handleAiRequest(request, env.GEMINI_API_KEY);
    },
};
