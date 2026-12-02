# Friendly Meals

## Local development

1. If `.env.local` does not exist, copy `.env.example` to `.env.local`.
2. Create a Gemini Developer API key in [Google AI Studio](https://aistudio.google.com/apikey) and put it in `.env.local` as `GEMINI_API_KEY`.
3. Install dependencies and start the app:

```bash
npm install
npm run dev
```

The local Vite server and the Vercel deployment both serve the authenticated `/api/ai` endpoint. Firebase Anonymous Authentication must be enabled for the Firebase project.

## Deployment

Deploy this directory to Vercel and set `GEMINI_API_KEY` in the project's environment variables. Do not use a `VITE_` prefix or put this key in client code. Firebase remains responsible for Authentication, Firestore, and Storage.

The app uses the Gemini Developer API free tier for text and image understanding, which has changing quotas and terms; free-tier prompts may be used to improve Google's products. Check [current pricing and free-tier terms](https://ai.google.dev/gemini-api/docs/pricing) before deployment. AI-generated recipe cover images are intentionally omitted because Gemini image generation is not included in the free tier. Scanned recipes use the uploaded source image instead.

The server verifies Firebase ID tokens and applies a basic per-instance request limit. For a public production deployment, add shared/global rate limiting and review the current Gemini free-tier limits before sharing the app widely.

The Firebase Hosting config serves the static React app but does not deploy the `/api/ai` function. Use the included Vercel deployment configuration for AI features.