# interview-question-04

Implementation for the IT 04-1 user profile intake exercise.

## Stack

- Frontend: Angular 22.3.2 standalone application
- Backend: Go 1.27 API using the standard library
- Persistence: file-backed JSON repository at `backend/data/users.json` (the repository is isolated behind a small interface and can be swapped for SQL later)

## Run locally

Start the API:

```bash
cd backend
go run .
```

Start the Angular application in another terminal:

```bash
cd frontend
npm install
npm start
```

Open `http://localhost:4200`. The Angular dev proxy forwards `/api` requests to `http://localhost:8080`.

## API

- `GET /api/health` — service health check
- `GET /api/occupations` — mock occupation options
- `GET /api/users` — saved records for local inspection
- `POST /api/users` — validates all fields, accepts a Base64 data URL profile, persists the record, and returns the generated ID

The UI validates required fields before submission. The API repeats validation server-side, including first name, last name, email, phone, `DD/MM/YYYY` birth date, occupation allow-list, Male/Female sex selection, and Base64 profile checks.
