import { initializeApp, getApps, getApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { firebaseConfig } from "./firebase-config";
import { getAI, GoogleAIBackend } from "firebase/ai";
import { getStorage } from "firebase/storage";

export const firebaseApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

declare global {
  interface Window {
    FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string;
  }
}

const recaptchaKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_KEY;
if (typeof window !== "undefined") {
  if (import.meta.env.DEV) {
    window.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }

  if (import.meta.env.DEV || recaptchaKey) {
    initializeAppCheck(firebaseApp, {
      provider: new ReCaptchaEnterpriseProvider(recaptchaKey || "debug"),
      isTokenAutoRefreshEnabled: true
    });
  }
}

// Initialize the Gemini Developer API backend service
const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });

export const storage = getStorage(firebaseApp);

export { ai };
