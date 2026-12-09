
import { cached, read, distance } from "../utils/storage";

export const CATEGORIES = {
  restaurants: "Restaurants",
  cafes: "Cafés",
  street_food: "Street food",
  attractions: "Attractions",
  hotels: "Stays",
  hospitals: "Health",
  police: "Police",
  fire_station: "Fire stations",
  ngo: "Community services",
  banks_atms: "Banks & ATMs",
  parks: "Parks",
  worship: "Worship",
  schools: "Education",
  transport: "Transport",
};

const tags = {
  restaurants: ["amenity=restaurant"],
  cafes: ["amenity=cafe"],
  street_food: ["amenity=fast_food"],
  attractions: ["tourism=attraction", "tourism=museum", "tourism=viewpoint"],
  hotels: ["tourism=hotel", "tourism=guest_house", "tourism=hostel"],
  hospitals: ["amenity=hospital", "amenity=clinic", "amenity=pharmacy"],
  police: ["amenity=police"],
  fire_station: ["amenity=fire_station"],
  ngo: ["office=ngo", "social_facility=*"],
  banks_atms: ["amenity=bank", "amenity=atm"],
  parks: ["leisure=park", "leisure=garden"],
  worship: ["amenity=place_of_worship"],
  schools: ["amenity=school", "amenity=university", "amenity=college"],
  transport: ["amenity=bus_station", "railway=station"],
};

// ==========================================
// COMMON API HELPER
// ==========================================

export async function json(url, options = {}) {
  try {
    const res = await fetch(url, {
      ...options,
      signal: options.signal || AbortSignal.timeout(30000),
    });

    if (!res.ok) {
      throw new Error(
        `Service returned HTTP ${res.status}. Please try again later.`,
      );
    }

    return await res.json();
  } catch (e) {
    if (e.name === "TimeoutError") {
      throw new Error("The service took too long. Please retry.");
    }

    throw e;
  }
}

// ==========================================
// LOCATION SEARCH
// ==========================================

let searchQueue = Promise.resolve();
let lastSearch = 0;

// Explicit submissions only; never autocomplete.
// Queue all geocoders at <= 1 request/sec.
export function searchLocation(query) {
  const q = query.trim();

  if (q.length < 3) {
    return Promise.reject(
      new Error("Enter at least 3 characters."),
    );
  }

  return cached("geocode:" + q.toLowerCase(), 86400000, () => {
    const job = searchQueue.then(async () => {
      await new Promise((r) =>
        setTimeout(
          r,
          Math.max(0, 1100 - (Date.now() - lastSearch)),
        ),
      );

      lastSearch = Date.now();

      const data = await json(
        `${import.meta.env.VITE_GEOCODER_URL || "https://nominatim.openstreetmap.org/search"}?format=json&limit=5&q=${encodeURIComponent(q)}`,
      );

      if (!Array.isArray(data)) {
        throw new Error("Invalid geocoding response.");
      }

      return data
        .map((p) => ({
          label: p.display_name,
          lat: Number(p.lat),
          lon: Number(p.lon),
        }))
        .filter(
          (p) =>
            Number.isFinite(p.lat) &&
            Number.isFinite(p.lon),
        );
    });

    searchQueue = job.catch(() => {});

    return job;
  });
}

// ==========================================
// CURRENT LOCATION
// ==========================================

export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      return reject(
        new Error(
          "Geolocation is unavailable. Search manually instead.",
        ),
      );
    }

    navigator.geolocation.getCurrentPosition(
      (p) => {
        const {
          latitude: lat,
          longitude: lon,
          accuracy,
        } = p.coords;

        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lon) ||
          Math.abs(lat) > 90 ||
          Math.abs(lon) > 180
        ) {
          return reject(
            new Error(
              "Your device returned invalid coordinates. Search manually instead.",
            ),
          );
        }

        resolve({
          lat,
          lon,
          accuracy: Number.isFinite(accuracy) ? accuracy : null,
          locatedAt: Date.now(),
          source: "device",
          label: "Your current location",
        });
      },
      (e) =>
        reject(
          new Error(
            e.code === 1
              ? "Location permission denied. Enable location access for this site in your browser settings, or search manually."
              : e.code === 3
                ? "Your device could not obtain a position in time. Enable device location, move near a window, or search manually."
                : "Location unavailable. Check your device location services or search manually.",
          ),
        ),
      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 0,
      },
    );
  });
}

// ==========================================
// WEATHER
// ==========================================

export function getWeather(p) {
  return cached(
    `weather:${p.lat.toFixed(2)},${p.lon.toFixed(2)}`,
    600000,
    async () => {
      const d = await json(
        `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m&timezone=auto`,
      );

      if (!Number.isFinite(d.current?.temperature_2m)) {
        throw new Error("Weather data is incomplete.");
      }

      return {
        ...d.current,
        timezone: d.timezone,
      };
    },
  );
}

// ==========================================
// NEARBY PLACES
// ==========================================

const pendingPlaces = new Map();

export function getPlaces(p, radius, category) {
  if (!tags[category]) {
    return Promise.reject(
      new Error("Choose a valid place category."),
    );
  }

  const key = `places-v2:${p.lat.toFixed(5)},${p.lon.toFixed(5)}:${radius}:${category}`;

  if (pendingPlaces.has(key)) {
    return pendingPlaces.get(key);
  }

  const job = cached(key, 1800000, async () => {
    const clauses = tags[category]
      .map((tag) => {
        const [k, v] = tag.split("=");

        return `nwr["name"]${v === "*" ? `["${k}"]` : `["${k}"="${v}"]`}(around:${radius},${p.lat},${p.lon});`;
      })
      .join("");

    const query = `[out:json][timeout:8];(${clauses});out center tags 150;`;

    const endpoints = [
      ...new Set([
        import.meta.env.VITE_OVERPASS_URL ||
          "https://overpass-api.de/api/interpreter",
        import.meta.env.VITE_OVERPASS_FALLBACK_URL ||
          "https://overpass.private.coffee/api/interpreter",
      ]),
    ];

    for (const endpoint of endpoints) {
      try {
        const d = await json(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: "data=" + encodeURIComponent(query),
          signal: AbortSignal.timeout(9000),
        });

        if (!Array.isArray(d.elements)) {
          throw new Error("Invalid places response.");
        }

        if (
          d.remark &&
          /timed out|runtime error|out of memory/i.test(d.remark)
        ) {
          throw new Error("Incomplete provider response.");
        }

        const seen = new Set();

        return d.elements
          .map((e) => ({
            id: e.type + "/" + e.id,
            name: e.tags?.name,
            lat: (e.center || e).lat,
            lon: (e.center || e).lon,
            category,
            address: [
              e.tags?.["addr:street"],
              e.tags?.["addr:city"],
            ]
              .filter(Boolean)
              .join(", "),
            source: new URL(endpoint).hostname,
            fetchedAt: Date.now(),
          }))
          .filter(
            (e) =>
              e.name &&
              Number.isFinite(e.lat) &&
              Number.isFinite(e.lon) &&
              distance(p, e) <= radius / 1000,
          )
          .filter((e) => {
            const id =
              e.name.toLowerCase() +
              ":" +
              e.lat.toFixed(4) +
              ":" +
              e.lon.toFixed(4);

            if (seen.has(id)) {
              return false;
            }

            seen.add(id);
            return true;
          })
          .sort((a, b) => distance(p, a) - distance(p, b));
      } catch (e) {
        if (endpoint === endpoints.at(-1)) {
          throw new Error(
            "Nearby-place providers are temporarily busy or unreachable. Both public providers were tried. Wait a moment and retry, or use the external map search below. No location results have been invented.",
          );
        }
      }
    }
  })
    .catch((error) => {
      const old = read("cache:" + key, null);

      if (
        old?.value?.length &&
        Date.now() - old.expires < 7 * 86400000
      ) {
        return old.value.map((p) => ({
          ...p,
          stale: true,
        }));
      }

      throw error;
    })
    .finally(() => pendingPlaces.delete(key));

  pendingPlaces.set(key, job);

  return job;
}

// ==========================================
// ROUTES
// ==========================================

let routeQueue = Promise.resolve();
let lastRoute = 0;

export function getRoute(a, b) {
  return getMultiRoute([a, b]).then((routes) => routes[0]);
}

export function getMultiRoute(stops, alternatives = false) {
  if (
    stops.length < 2 ||
    stops.length > 6 ||
    stops.some(
      (p) =>
        !p ||
        !Number.isFinite(p.lat) ||
        !Number.isFinite(p.lon),
    )
  ) {
    return Promise.reject(
      new Error("Choose 2–6 valid locations first."),
    );
  }

  const coordinates = stops
    .map((p) => `${p.lon},${p.lat}`)
    .join(";");

  return cached(
    `route-v2:${coordinates}:${alternatives}`,
    600000,
    async () => {
      const job = routeQueue.then(async () => {
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.max(0, 1100 - (Date.now() - lastRoute)),
          ),
        );

        lastRoute = Date.now();

        return json(
          `${import.meta.env.VITE_ROUTER_URL || "https://routing.openstreetmap.de/routed-car/route/v1/driving"}/${coordinates}?overview=full&geometries=geojson&steps=false&alternatives=${alternatives && stops.length === 2 ? "true" : "false"}`,
          {
            signal: AbortSignal.timeout(18000),
          },
        );
      });

      routeQueue = job.catch(() => {});

      const d = await job;

      const valid = (d.routes || []).filter(
        (r) =>
          r.geometry?.coordinates?.length &&
          Number.isFinite(r.distance) &&
          Number.isFinite(r.duration),
      );

      if (d.code !== "Ok" || !valid.length) {
        throw new Error(
          "No driving route available. Endpoints remain visible; no route estimate has been invented.",
        );
      }

      return valid.map((r) => ({
        points: r.geometry.coordinates.map(
          ([lon, lat]) => [lat, lon],
        ),
        distance: r.distance,
        duration: r.duration,
        legs: r.legs || [],
      }));
    },
  );
}

// ==========================================
// DEMO USER
// ==========================================

// Temporary demo user. Replace with authenticated user ID when login is implemented.
export const DEMO_USER_ID = 1;

// ==========================================
// SAVED PLACES - MYSQL
// ==========================================

// Get saved places from MySQL
export async function getSavedPlaces(userId = DEMO_USER_ID) {
  const rows = await json(
    `/api/users/${userId}/saved-places`,
  );

  return rows.map((p) => ({
    id: p.external_id,
    placeId: p.place_id,
    name: p.name,
    address: p.address || "",
    category: p.category_name || "",
    lat: Number(p.latitude),
    lon: Number(p.longitude),
    source: p.source,
  }));
}

// Save a discovered place to MySQL
export async function savePlace(
  place,
  userId = DEMO_USER_ID,
) {
  const result = await json("/api/places/upsert", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      external_id: place.id,
      name: place.name,
      category: place.category,
      address: place.address,
      latitude: place.lat,
      longitude: place.lon,
    }),
  });

  await json("/api/saved-places", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      place_id: result.place_id,
    }),
  });

  return {
    ...place,
    placeId: result.place_id,
  };
}

// Remove a saved place from MySQL
export async function removeSavedPlace(
  placeId,
  userId = DEMO_USER_ID,
) {
  return json("/api/saved-places", {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      place_id: placeId,
    }),
  });
}

// ==========================================
// CULTURAL FAVORITES - MYSQL
// ==========================================

// Get cultural favorites from MySQL
export async function getCulturalFavorites(
  userId = DEMO_USER_ID,
) {
  const rows = await json(
    `/api/users/${userId}/cultural-favorites`,
  );

  return rows.map(
    (item) => `${item.content_type}:${item.content_key}`,
  );
}

// Save a cultural favorite to MySQL
export async function saveCulturalFavorite(
  id,
  userId = DEMO_USER_ID,
) {
  const separator = id.indexOf(":");
  const content_type = id.slice(0, separator);
  const content_key = id.slice(separator + 1);

  return json("/api/cultural-favorites", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      content_type,
      content_key,
    }),
  });
}

// Remove a cultural favorite from MySQL
export async function removeCulturalFavorite(
  id,
  userId = DEMO_USER_ID,
) {
  const separator = id.indexOf(":");
  const content_type = id.slice(0, separator);
  const content_key = id.slice(separator + 1);

  return json("/api/cultural-favorites", {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      content_type,
      content_key,
    }),
  });
}

// ==========================================
// COMMUNITY UPDATES - MYSQL
// ==========================================

const UPDATE_TYPE_IDS = {
  event: 2,
  recommendation: 3,
  culture: 5,
  gathering: 5,
  fire: 1,
  road: 1,
  environment: 1,
  safety: 1,
};

const UPDATE_TYPES_BY_ID = {
  1: "safety",
  2: "event",
  3: "recommendation",
  4: "culture",
  5: "culture",
};

// Get community updates from MySQL
export async function getUpdates() {
  const rows = await json("/api/updates");

  return rows.map((item) => {
    const latitude =
      item.latitude == null
        ? null
        : Number(item.latitude);

    const longitude =
      item.longitude == null
        ? null
        : Number(item.longitude);

    return {
      id: String(item.update_id),
      createdAt: new Date(item.created_at).getTime(),
      type: UPDATE_TYPES_BY_ID[item.type_id] || "culture",
      title: item.title,
      description: item.description,
      location: item.location || "",
      severity: item.severity || null,
      status: item.status || "open",
      verified: Boolean(item.verified),
      eventDate: item.event_date
        ? new Date(item.event_date).toISOString()
        : null,
      coordinates:
        latitude != null && longitude != null
          ? {
              lat: latitude,
              lon: longitude,
            }
          : null,
    };
  });
}

// Publish a community update to MySQL
export async function createUpdate(
  item,
  userId = DEMO_USER_ID,
) {
  return json("/api/updates", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      type_id: UPDATE_TYPE_IDS[item.type] || 5,
      title: item.title,
      description: item.description,
      location: item.location || null,
      severity: item.severity || null,
      event_date: item.eventDate || null,
      latitude: item.coordinates?.lat ?? null,
      longitude: item.coordinates?.lon ?? null,
    }),
  });
}

// Change community update status in MySQL
export async function changeUpdateStatus(id, status) {
  return json(`/api/updates/${id}/status`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      status,
    }),
  });
}

// Delete a community update from MySQL
export async function deleteUpdate(id) {
  return json(`/api/updates/${id}`, {
    method: "DELETE",
  });
}
