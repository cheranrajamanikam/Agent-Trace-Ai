# Testing, Deployment & Troubleshooting

## Testing
```powershell
npm test   # Backend pytest + SDK pytest + Frontend Vitest
npm run lint   # Ruff + tsc --noEmit + ESLint
npm run build  # Vite production build with code-split chunks
```

## Deployment (Docker Compose + PostgreSQL 16)
```powershell
docker compose up --build
```
Set a strong `JWT_SECRET_KEY` in `.env` before exposing AgentTrace on any shared network.

## Troubleshooting
- **Port 8000 or 5173 already in use**: Run `npm run stop`.
- **Missing dependencies / venv**: Run `npm run setup`.
- **Environment check**: Run `npm run check`.
- **Gemini returns 404 model unavailable**: Set `GEMINI_MODEL=gemini-3.1-flash-lite` in `.env`.
