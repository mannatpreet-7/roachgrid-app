# RoachGrid — Local Discovery & Community Awareness Grid

RoachGrid is a full-stack location-aware local discovery web application that brings nearby places, multi-stop driving routes, weather and air quality, regional culture, and community safety updates into one interface backed by MySQL and Geoapify.

## Live Demo

- **Production URL**: [https://roachgrid-production.up.railway.app](https://roachgrid-production.up.railway.app)
- **Demo Access Note**: Production deployments are protected with **HTTP Basic Authentication** (`APP_PASSWORD`) covering both the React frontend and `/api/*` endpoints. Enter any username and the configured demo password when prompted by the browser.

> RoachGrid is an academic DBMS/full-stack project using a shared demo user (`user_id = 1`) rather than multi-user login accounts, and community safety updates are unverified user-submitted reports rather than an emergency dispatch service.

---

## Key Features

- **Five-Page React App**: Overview (`/`), Explore (`/explore`), Culture (`/culture`), Updates (`/updates`), and Profile (`/profile`) with light/dark theme persistence and responsive navigation.
- **Nearby-Place Discovery (Geoapify)**: Searches across 14 categories (`restaurants`, `cafes`, `street_food`, `attractions`, `hotels`, `hospitals`, `police`, `fire_station`, `ngo`, `banks_atms`, `parks`, `worship`, `schools`, `transport`) and 6 radii (`500 m` to `20 km`), with distance sorting, name filtering, numbered Leaflet markers, and `Powered by Geoapify` attribution.
- **Multi-Stop Trip Planner & Geocoding**: Explicit location search via Nominatim, browser geolocation with accuracy warnings, and 2–6-stop driving routes via OSRM/FOSSGIS.
- **Weather & Air Quality**: Current conditions, 5-day weather outlook, and US AQI / PM2.5 / PM10 forecasts via Open-Meteo.
- **Culture & Phrasebook**: Searchable phrasebook across 7 regional languages, festival listings, clipboard copy, and MySQL-persisted cultural favorites.
- **Community Updates & Safety**: Create, filter, resolve/reopen, and delete community updates and safety reports in MySQL, alongside curated area events, Geoapify-backed recommendations, and browser-local emergency contacts.
- **MySQL Persistence + Offline Fallback**: Saved places, cultural favorites, community updates, and user profile persist in MySQL, while `localStorage` retains theme/location preferences, expiring API caches, and a read fallback when the backend is unavailable.

---

## Tech Stack

- **Frontend**: React 19, Vite 6, React Router 7, Leaflet 1.9, Lucide React
- **Backend**: Node.js (20.19+), Express 5, `mysql2`, `dotenv`, `cors`
- **Database**: MySQL 8+
- **External APIs**: Geoapify Places API v2 (server-side proxy), OpenStreetMap Tiles, Nominatim (geocoding), OSRM / FOSSGIS (routing), Open-Meteo (weather & AQI)
- **Testing & Tooling**: Vitest, Playwright, `@axe-core/playwright`, Prettier

---

## Full-Stack Architecture

```text
Browser (React SPA + Leaflet)
   ├── /api/* (same-origin in production; Vite proxy -> :5000 in dev)
   │      └── Express 5 (backend/server.js + backend/routes.js)
   │             ├── Production Basic Auth guard (frontend + /api/*)
   │             ├── Per-IP rate limiter (30 req/min on /api/nearby-places)
   │             ├── Geoapify Places API v2 (server-side GEOAPIFY_API_KEY)
   │             ├── MySQL connection pool (mysql2/promise)
   │             └── Static SPA serving (dist/ in production)
   └── Direct public client calls (Open-Meteo, Nominatim, OSRM, OSM tiles)
```

### Project Structure

```text
roachgrid-recovery/
├── backend/
│   ├── server.js          # Express app, Basic Auth, MySQL pool, static dist/ SPA
│   ├── routes.js          # Geoapify /api/nearby-places + MySQL CRUD endpoints
│   ├── package.json
│   └── .env               # Local secrets (gitignored)
├── public/data/           # Static culture, language, events & recommendation JSON
├── src/
│   ├── api/               # services.js (API & MySQL helpers), environment.js
│   ├── components/        # Layout, MapView, LocationSearch, MultiStopPlanner, panels
│   ├── context/           # AppContext.jsx (MySQL hydration + localStorage fallback)
│   ├── hooks/             # useAsync, useCulture, useDebounced
│   ├── pages/             # Home, Explore, Culture, Updates, Profile
│   ├── utils/storage.js   # Expiring cache, distance(), localStorage helpers
│   ├── App.jsx
│   └── main.jsx
├── tests/
│   ├── unit.test.js       # 27 Vitest unit tests (services, storage, backend routes)
│   └── browser/app.spec.js# Playwright browser tests
└── package.json           # Root scripts & runtime dependencies for Railway
```

---

## Database Schema (8 Tables / Objects)

The MySQL database (`roachgrid`) contains 8 tables/views:

1. **`users`**: `user_id` (PK), `email`, `password_hash`, `display_name`, `bio`, `contact_number`, `created_at`
2. **`categories`**: `category_id` (PK), `category_name` (`1`–`7`)
3. **`places`**: `place_id` (PK), `external_id`, `source`, `category_id` (FK), `name`, `address`, `latitude`, `longitude`
4. **`saved_places`**: `user_id` (PK), `place_id` (PK), `saved_at`
5. **`cultural_favorites`**: `favorite_id` (PK), `user_id` (FK), `content_type` (`'phrase' | 'festival'`), `content_key`, `saved_at`
6. **`update_types`**: `type_id` (PK), `type_name`
7. **`updates`**: `update_id` (PK), `user_id` (FK), `type_id` (FK), `title`, `description`, `location`, `severity`, `status`, `verified`, `event_date`, `latitude`, `longitude`, `created_at`
8. **`update_details`** (view): `update_id`, `title`, `display_name`, `type_name`, `status`, `severity`

---

## API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/db-test` | Verify MySQL pool connectivity and active database name |
| `GET` | `/api/nearby-places` | Query Geoapify Places API (`lat`, `lon`, `radius`, `category`), rate-limited (`30`/min/IP) |
| `POST` | `/api/places/upsert` | Insert or retrieve a place in `places` |
| `GET` | `/api/places` | List stored places joined with category names |
| `GET` | `/api/categories` | List categories from `categories` |
| `GET` | `/api/users/:userId/saved-places` | List saved places for a user |
| `POST` | `/api/saved-places` | Save a place (prevents duplicate `(user_id, place_id)`) |
| `DELETE` | `/api/saved-places` | Remove a saved place |
| `GET` | `/api/users/:userId/cultural-favorites` | List saved phrase/festival keys for a user |
| `POST` | `/api/cultural-favorites` | Save a cultural favorite |
| `DELETE` | `/api/cultural-favorites` | Remove a cultural favorite |
| `GET` | `/api/updates` | List community updates ordered newest first |
| `POST` | `/api/updates` | Create a new community update |
| `PATCH` | `/api/updates/:updateId/status` | Update status (`open` or `resolved`) |
| `DELETE` | `/api/updates/:updateId` | Delete a community update |
| `GET` | `/api/users/:userId` | Fetch user profile |
| `PUT` | `/api/users/:userId` | Update or clear user profile |

---

## Local Installation & Setup

### Prerequisites
- Node.js **20.19+** and npm
- A running MySQL instance loaded with the RoachGrid schema
- A [Geoapify](https://www.geoapify.com/) API key

### 1. Install Dependencies

```bash
npm ci
npm --prefix backend ci
```

### 2. Configure Environment Variables

Create `backend/.env` (never commit this file):

```env
PORT=5000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=your_mysql_user
DB_PASSWORD=your_mysql_password
DB_NAME=roachgrid
GEOAPIFY_API_KEY=your_geoapify_api_key
```

### 3. Run Locally

Start the backend server and Vite dev server in two terminals:

```bash
# Terminal 1 — Express backend (http://localhost:5000)
npm start

# Terminal 2 — Vite frontend with /api proxy (http://localhost:5173)
npm run dev
```

Open `http://localhost:5173`. In development (`NODE_ENV !== "production"`), password protection is disabled and `GET /` on port `5000` returns a JSON health status.

---

## Railway Deployment

Express serves the built React `dist/` bundle directly with SPA routing fallback alongside `/api/*`.

- **Build Command**: `npm run build:deploy` (installs backend dependencies and runs `vite build`)
- **Start Command**: `npm start` (runs `node backend/server.js`)

### Required Railway Environment Variables

| Variable | Description |
| --- | --- |
| `NODE_ENV` | Set to `production` to enable `dist/` serving, SPA routing, and Basic Auth |
| `APP_PASSWORD` | Password required for HTTP Basic Auth across frontend and `/api/*` |
| `GEOAPIFY_API_KEY` | Geoapify Places API key (kept strictly server-side) |
| `DB_HOST` | MySQL hostname |
| `DB_PORT` | MySQL port (defaults to `3306`) |
| `DB_USER` | MySQL username |
| `DB_PASSWORD` | MySQL password |
| `DB_NAME` | MySQL database name |
| `PORT` | Injected automatically by Railway (defaults to `5000`) |
| `CORS_ORIGIN` | Optional; only needed if serving the frontend from a separate origin |

---

## Testing & Verification

```bash
# Unit tests (27 passing tests covering storage, frontend services, and /api/nearby-places)
npm test

# Production bundle build
npm run build

# Code formatting check
npm run format:check

# Playwright browser suite (requires running Vite dev server on :5173 and Playwright browsers)
npm run test:e2e
```
