import type { IncomingMessage, ServerResponse } from "node:http";
import { env } from "node:process";
import { handleAiRequest } from "../app/server/ai-handler.js";

interface ApiRequest extends IncomingMessage {
    body?: unknown;
}

export const config = {
    api: {
        bodyParser: { sizeLimit: "4mb" },
    },
};

export default async function handler(req: ApiRequest, res: ServerResponse): Promise<void> {
    const headers = new Headers();
    if (typeof req.headers.authorization === "string") {
        headers.set("authorization", req.headers.authorization);
    }
    headers.set("content-type", "application/json");

    const body = typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {});
    const request = new Request(`https://${req.headers.host || "localhost"}${req.url || "/api/ai"}`, {
        method: req.method,
        headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });

    const response = await handleAiRequest(request, env.GEMINI_API_KEY);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(await response.text());
}
