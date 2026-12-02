import { Buffer } from "node:buffer";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { handleAiRequest } from "../app/server/ai-handler";

const maxRequestBytes = 4 * 1024 * 1024;

function readBody(req: IncomingMessage): Promise<{ body: string; tooLarge: boolean }> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let tooLarge = false;

        req.on("data", (chunk: Buffer | string) => {
            const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            size += data.length;
            if (size > maxRequestBytes) {
                tooLarge = true;
                chunks.length = 0;
                return;
            }
            if (!tooLarge) {
                chunks.push(data);
            }
        });
        req.on("error", reject);
        req.on("end", () => {
            resolve({ body: tooLarge ? "" : Buffer.concat(chunks).toString("utf8"), tooLarge });
        });
    });
}

function sendResult(res: ServerResponse, response: Response): Promise<void> {
    return response.text().then((text) => {
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(text);
    });
}

export function aiApiPlugin(apiKey?: string): Plugin {
    return {
        name: "friendly-meals-ai-api",
        configureServer(server) {
            server.middlewares.use("/api/ai", (req, res, next) => {
                if (req.method !== "POST") {
                    void sendResult(res, new Response(
                        JSON.stringify({ error: "Method not allowed." }),
                        { status: 405, headers: { "content-type": "application/json; charset=utf-8" } },
                    ));
                    return;
                }

                void readBody(req).then(async ({ body, tooLarge }) => {
                    if (tooLarge) {
                        await sendResult(res, new Response(
                            JSON.stringify({ error: "Request is too large." }),
                            { status: 413, headers: { "content-type": "application/json; charset=utf-8" } },
                        ));
                        return;
                    }

                    const headers = new Headers();
                    if (typeof req.headers.authorization === "string") {
                        headers.set("authorization", req.headers.authorization);
                    }
                    headers.set("content-type", req.headers["content-type"] || "application/json");

                    const request = new Request("http://localhost/api/ai", {
                        method: "POST",
                        headers,
                        body,
                    });
                    await sendResult(res, await handleAiRequest(request, apiKey));
                }).catch(next);
            });
        },
    };
}
