# Career Coach Frontend

React 19 + TypeScript + Vite + Tailwind CSS v4 workspace wired to the FastAPI backend (`src/service/career_routes.py`).

## Prerequisites
- Node.js 22+ or [bun](https://bun.sh/)
- FastAPI backend running on `http://localhost:8080` (`uv run python src/run_service.py` from repo root)

## Environment Variables
Create `frontend/.env.local` if the API runs on a non-default URL or uses Bearer auth:
```env
VITE_API_URL=http://localhost:8080
# VITE_AUTH_TOKEN=your-auth-secret
```

## Commands
```bash
bun install      # or npm install
bun run dev      # starts Vite dev server on http://localhost:3000
bun run lint     # runs TypeScript check (tsc --noEmit)
bun run build    # outputs production bundle to frontend/dist/
```
