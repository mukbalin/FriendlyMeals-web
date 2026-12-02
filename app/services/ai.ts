import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import type { Recipe } from "../firebase/data";
import { getUser } from "../firebase/auth";
import { storage } from "../firebase/firebase";

export interface ChatTurn {
    role: "user" | "model";
    message: string;
}

async function callAi<T>(payload: Record<string, unknown>, idToken?: string): Promise<T> {
    const user = await getUser();
    const token = idToken || await user.getIdToken();
    const response = await fetch("/api/ai", {
        method: "POST",
        headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
        },
        body: JSON.stringify(payload),
    });

    const result: unknown = await response.json();
    if (!response.ok) {
        const message =
            typeof result === "object" &&
            result !== null &&
            "error" in result &&
            typeof result.error === "string"
                ? result.error
                : "The AI request failed.";
        throw new Error(message);
    }

    return result as T;
}

export async function generateStructuredJsonRecipe(
    ingredients: string,
    cuisineType: string,
): Promise<Recipe> {
    const result = await callAi<{ recipe: Recipe }>({
        action: "generate-recipe",
        ingredients,
        cuisineType,
    });
    return result.recipe;
}

export async function generateRecipeFromImage(
    image: File | null,
    cuisineType: string,
): Promise<Recipe> {
    if (!image || image.size === 0) {
        throw new Error("Choose a recipe image first.");
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(image.type)) {
        throw new Error("Choose a JPEG, PNG, or WebP image.");
    }
    if (image.size > 2.5 * 1024 * 1024) {
        throw new Error("Choose an image smaller than 2.5 MB.");
    }

    const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === "string") {
                resolve(reader.result);
            } else {
                reject(new Error("Could not read the selected image."));
            }
        };
        reader.onerror = () => reject(new Error("Could not read the selected image."));
        reader.readAsDataURL(image);
    });
    const imageData = dataUrl.split(",")[1];
    if (!imageData) {
        throw new Error("Could not encode the selected image.");
    }

    const user = await getUser();
    const result = await callAi<{ recipe: Recipe }>(
        {
            action: "recipe-from-image",
            imageData,
            mimeType: image.type,
            cuisineType,
        },
        await user.getIdToken(),
    );

    const extension = image.type.split("/")[1];
    const imageRef = ref(storage, `recipe_images/${user.uid}/${Date.now()}.${extension}`);
    await uploadBytes(imageRef, image, { contentType: image.type });
    return { ...result.recipe, imageUri: await getDownloadURL(imageRef) };
}

export async function getChefChatResponse(history: ChatTurn[]): Promise<string> {
    const result = await callAi<{ text: string }>({ action: "chat", history });
    return result.text;
}
