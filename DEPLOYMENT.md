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

If you also want to use the included frontend, deploy it separately with root directory `frontend`, build command `npm ci && npm run build`, and start command `npm start`. Set its `NEXT_PUBLIC_API_URL` to this API's Render URL followed by `/api`. Do not use `npm run dev` as a production start command.
