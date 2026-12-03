import { firebaseConfig } from "../firebase/firebase-config.js";

const textModels = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"] as const;
const maxRequestBytes = 4 * 1024 * 1024;
const maxImageBase64Length = 3_500_000;
const maxRequestsPerMinute = 10;

const recipeSchema = {
    type: "OBJECT",
    properties: {
        title: { type: "STRING" },
        ingredients: { type: "ARRAY", items: { type: "STRING" } },
        instructions: { type: "STRING" },
        tags: { type: "ARRAY", items: { type: "STRING" } },
        prepTime: { type: "STRING" },
        cookTime: { type: "STRING" },
        servings: { type: "STRING" },
    },
    required: ["title", "ingredients", "instructions", "tags", "prepTime", "cookTime", "servings"],
};

const requestCounts = new Map<string, { count: number; resetAt: number }>();

type ChatMessage = {
    role: "user" | "model";
    message: string;
};

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json; charset=utf-8" },
    });
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function consumeRateLimit(userId: string): boolean {
    const now = Date.now();
    const current = requestCounts.get(userId);

    if (!current || current.resetAt <= now) {
        if (requestCounts.size >= 5000 && !current) {
            for (const [id, entry] of requestCounts) {
                if (entry.resetAt <= now) {
                    requestCounts.delete(id);
                }
            }
            if (requestCounts.size >= 5000) {
                return false;
            }
        }
        requestCounts.set(userId, { count: 1, resetAt: now + 60_000 });
        return true;
    }

    if (current.count >= maxRequestsPerMinute) {
        return false;
    }

    current.count += 1;
    return true;
}

async function verifyUser(authorization: string | null): Promise<string | null> {
    const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) {
        return null;
    }

    const response = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseConfig.apiKey}`,
        {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ idToken: token }),
        },
    );

    if (!response.ok) {
        if (response.status !== 400) {
            throw new Error(`Firebase token verification returned ${response.status}.`);
        }
        return null;
    }

    const result: unknown = await response.json();
    if (!isRecord(result) || !Array.isArray(result.users)) {
        return null;
    }

    const user = result.users[0];
    return isRecord(user) && typeof user.localId === "string" ? user.localId : null;
}

async function callGemini(
    apiKey: string,
    contents: unknown[],
    options: {
        systemInstruction?: string;
        structuredOutput?: boolean;
    } = {},
): Promise<string> {
    for (let index = 0; index < textModels.length; index += 1) {
        const model = textModels[index];
        let response: Response;
        let result: unknown;
        try {
            response = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
                {
                    method: "POST",
                    headers: {
                        "content-type": "application/json",
                        "x-goog-api-key": apiKey,
                    },
                    body: JSON.stringify({
                        contents,
                        ...(options.systemInstruction
                            ? { systemInstruction: { parts: [{ text: options.systemInstruction }] } }
                            : {}),
                        generationConfig: options.structuredOutput
                            ? { responseMimeType: "application/json", responseSchema: recipeSchema, maxOutputTokens: 2500 }
                            : { maxOutputTokens: 1000 },
                    }),
                    signal: AbortSignal.timeout(15_000),
                },
            );
            result = await response.json();
        } catch (error) {
            const reason = error instanceof Error ? error.message : "The request timed out.";
            console.error(`Gemini request to ${model} failed:`, reason);
            if (index < textModels.length - 1) {
                console.warn(`Trying the next Gemini model after ${model} failed.`);
                continue;
            }
            throw new Error("Gemini is temporarily unavailable across the available models. Please try again shortly.");
        }

        if (!response.ok) {
            const apiError = isRecord(result) && isRecord(result.error) ? result.error.message : null;
            console.error(`Gemini API request to ${model} failed:`, response.status, apiError);
            if ((response.status === 503 || response.status === 429) && index < textModels.length - 1) {
                console.warn(`Gemini ${model} is unavailable; trying ${textModels[index + 1]}.`);
                continue;
            }
            throw new Error(typeof apiError === "string" ? apiError : "The AI provider rejected the request.");
        }

        if (!isRecord(result) || !Array.isArray(result.candidates)) {
            throw new Error("The AI provider returned an invalid response.");
        }

        const candidate = result.candidates[0];
        const content = isRecord(candidate) && isRecord(candidate.content) ? candidate.content : null;
        const parts = content && Array.isArray(content.parts) ? content.parts : [];
        const text = parts
            .filter((part): part is Record<string, unknown> => isRecord(part))
            .map((part) => part.text)
            .filter((part): part is string => typeof part === "string")
            .join("");

        if (!text) {
            throw new Error("The AI provider returned no text.");
        }

        return text;
    }

    throw new Error("All available Gemini models are currently overloaded. Please try again shortly.");
}

function parseRecipe(text: string): unknown {
    try {
        const recipe: unknown = JSON.parse(text);
        if (
            !isRecord(recipe) ||
            typeof recipe.title !== "string" ||
            typeof recipe.instructions !== "string" ||
            !Array.isArray(recipe.ingredients) ||
            !recipe.ingredients.every((item) => typeof item === "string") ||
            !Array.isArray(recipe.tags) ||
            !recipe.tags.every((item) => typeof item === "string") ||
            typeof recipe.prepTime !== "string" ||
            typeof recipe.cookTime !== "string" ||
            typeof recipe.servings !== "string"
        ) {
            throw new Error("The AI provider returned a recipe in an unexpected format.");
        }

        return recipe;
    } catch (error) {
        if (error instanceof SyntaxError) {
            throw new Error("The AI provider returned invalid recipe data.");
        }
        throw error;
    }
}

function validateChatHistory(value: unknown): ChatMessage[] | null {
    if (!Array.isArray(value) || value.length === 0 || value.length > 20) {
        return null;
    }

    const messages: ChatMessage[] = [];
    let totalLength = 0;

    for (const item of value) {
        if (
            !isRecord(item) ||
            (item.role !== "user" && item.role !== "model") ||
            typeof item.message !== "string" ||
            item.message.trim().length === 0 ||
            item.message.length > 4000
        ) {
            return null;
        }

        totalLength += item.message.length;
        messages.push({ role: item.role, message: item.message });
    }

    return totalLength <= 12_000 ? messages : null;
}

export async function handleAiRequest(request: Request, apiKey?: string): Promise<Response> {
    if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed." }, 405);
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > maxRequestBytes) {
        return jsonResponse({ error: "Request is too large." }, 413);
    }

    let userId: string | null;
    try {
        userId = await verifyUser(request.headers.get("authorization"));
    } catch (error) {
        console.error("Firebase token verification failed:", error);
        return jsonResponse({ error: "Could not verify the Firebase sign-in. Please try again." }, 503);
    }
    if (!userId) {
        return jsonResponse({ error: "Sign in is required to use AI features." }, 401);
    }
    if (!consumeRateLimit(userId)) {
        return jsonResponse({ error: "Too many AI requests. Please wait a minute and try again." }, 429);
    }
    if (!apiKey) {
        return jsonResponse({ error: "The server is missing its GEMINI_API_KEY configuration." }, 503);
    }

    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return jsonResponse({ error: "Request body must be valid JSON." }, 400);
    }

    if (!isRecord(body) || typeof body.action !== "string") {
        return jsonResponse({ error: "A valid AI action is required." }, 400);
    }

    try {
        if (body.action === "generate-recipe") {
            if (
                typeof body.ingredients !== "string" ||
                body.ingredients.trim().length === 0 ||
                body.ingredients.length > 2000 ||
                typeof body.cuisineType !== "string" ||
                body.cuisineType.trim().length === 0 ||
                body.cuisineType.length > 80
            ) {
                return jsonResponse({ error: "Enter ingredients and a valid cuisine type." }, 400);
            }

            const text = await callGemini(
                apiKey,
                [{
                    role: "user",
                    parts: [{
                        text: `Create a practical ${body.cuisineType} recipe using these ingredients: ${body.ingredients}. Return reasonable prep time, cook time, servings, and concise tags.`,
                    }],
                }],
                { structuredOutput: true },
            );
            return jsonResponse({ recipe: parseRecipe(text) });
        }

        if (body.action === "recipe-from-image") {
            if (
                typeof body.imageData !== "string" ||
                body.imageData.length === 0 ||
                body.imageData.length > maxImageBase64Length ||
                !/^[A-Za-z0-9+/]+={0,2}$/.test(body.imageData) ||
                typeof body.mimeType !== "string" ||
                !["image/jpeg", "image/png", "image/webp"].includes(body.mimeType) ||
                typeof body.cuisineType !== "string" ||
                body.cuisineType.trim().length === 0 ||
                body.cuisineType.length > 80
            ) {
                return jsonResponse({ error: "Choose a JPEG, PNG, or WebP image under 2.5 MB and a cuisine type." }, 400);
            }

            const text = await callGemini(
                apiKey,
                [{
                    role: "user",
                    parts: [
                        {
                            text: `Analyze this food or recipe image and create a practical recipe in the ${body.cuisineType} cuisine. If the image is not food or a recipe, explain that in the recipe title and instructions.`,
                        },
                        { inlineData: { mimeType: body.mimeType, data: body.imageData } },
                    ],
                }],
                { structuredOutput: true },
            );
            return jsonResponse({ recipe: parseRecipe(text) });
        }

        if (body.action === "chat") {
            const history = validateChatHistory(body.history);
            if (!history) {
                return jsonResponse({ error: "Chat history is invalid or too long." }, 400);
            }

            const text = await callGemini(
                apiKey,
                history.map(({ role, message }) => ({
                    role,
                    parts: [{ text: message }],
                })),
                { systemInstruction: "You are a friendly cooking and recipe assistant. Keep answers brief and practical." },
            );
            return jsonResponse({ text });
        }

        return jsonResponse({ error: "Unsupported AI action." }, 400);
    } catch (error) {
        const message = error instanceof Error ? error.message : "The AI request failed.";
        console.error("AI request failed:", message);
        return jsonResponse({ error: message }, 502);
    }
}
