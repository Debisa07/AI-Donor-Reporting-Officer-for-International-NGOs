# Render deployment

This repository contains separate frontend and API projects. The Render Blueprint in `render.yaml` deploys only the API server; it does not deploy the frontend.

The Blueprint configures:

- Root directory: `server`
- Build command: `npm ci`
- Start command: `npm start`
- Health check path: `/api/health`

Set these API values when prompted by Render:

- API `MONGODB_URI`: a reachable MongoDB connection string.
- API `DEMO_ACCESS_PASSWORD`: a strong password for the demo access gate.
- API `FRONTEND_ORIGIN`: the complete origin of the frontend that will call this API. For local frontend development, use `http://localhost:3000`; if no browser frontend will call the API, use an appropriate allowed origin.

## Deploy the frontend to Vercel

The frontend is a standard Next.js app and can be deployed as a separate Vercel project:

1. Import the GitHub repository into Vercel.
2. Set **Root Directory** to `frontend`.
3. Keep the detected Next.js framework and build settings. The frontend build command is `npm run build`.
4. Add `NEXT_PUBLIC_API_URL` in the Vercel project environment variables, for example `https://ai-donor-reporting-officer-for.onrender.com/api`.
5. Enable the variable for the deployment environments you use, then redeploy. Next.js embeds `NEXT_PUBLIC_` variables into the browser bundle at build time.
6. In the Render API service, set `FRONTEND_ORIGIN` to the exact Vercel production origin, such as `https://your-project.vercel.app` (no path or trailing slash). If using a custom domain, use that origin instead.

The API currently allows one exact frontend origin. Vercel preview deployment URLs will not be allowed unless `FRONTEND_ORIGIN` is updated to that preview origin. The production frontend build now fails with a clear message if `NEXT_PUBLIC_API_URL` is missing, rather than silently making requests to localhost.

Do not use `npm run dev` as a production start command.
