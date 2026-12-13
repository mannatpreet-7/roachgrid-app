
module.exports = function registerRoutes(app, db) {

    function parseId(value) {
        const id = Number(value);
        return Number.isInteger(id) && id > 0 ? id : null;
    }

    function parseFavorite(body) {
        const userId = parseId(body?.user_id);
        const contentType = body?.content_type;
        const contentKey =
            typeof body?.content_key === "string"
                ? body.content_key.trim()
                : "";

        if (
            !userId ||
            !["phrase", "festival"].includes(contentType) ||
            !contentKey
        ) {
            return null;
        }

        return { userId, contentType, contentKey };
    }

    const GEOAPIFY_WINDOW_MS = 60000;
    const GEOAPIFY_MAX_REQUESTS = 30;
    const geoapifyLimits = new Map();

    function isRateLimited(ip) {
        const now = Date.now();

        if (geoapifyLimits.size > 500) {
            for (const [key, entry] of geoapifyLimits) {
                if (entry.resetAt <= now) {
                    geoapifyLimits.delete(key);
                }
            }
        }

        const current = geoapifyLimits.get(ip);

        if (!current || current.resetAt <= now) {
            geoapifyLimits.set(ip, {
                count: 1,
                resetAt: now + GEOAPIFY_WINDOW_MS
            });
            return false;
        }

        if (current.count >= GEOAPIFY_MAX_REQUESTS) {
            return true;
        }

        current.count += 1;
        return false;
    }

    const GEOAPIFY_CATEGORIES = {
        restaurants: "catering.restaurant",
        cafes: "catering.cafe",
        street_food: "catering.fast_food",
        attractions: "tourism.attraction,entertainment.museum,tourism.sights",
        hotels: "accommodation.hotel,accommodation.guest_house,accommodation.hostel",
        hospitals: "healthcare.hospital,healthcare.clinic_or_praxis,healthcare.pharmacy",
        police: "service.police",
        fire_station: "service.fire_station",
        ngo: "office.non_profit,office.charity,office.association,service.social_facility",
        banks_atms: "service.financial.bank,service.financial.atm",
        parks: "leisure.park",
        worship: "religion.place_of_worship",
        schools: "education.school,education.university,education.college",
        transport: "public_transport"
    };

    // ==========================================
    // NEARBY PLACES (GEOAPIFY)
    // ==========================================

    app.get("/api/nearby-places", async (req, res) => {
        if (isRateLimited(req.ip || "local")) {
            res.set?.("Retry-After", "60");
            return res.status(429).json({
                message:
                    "Too many nearby-place requests. Please wait a minute and retry."
            });
        }

        const lat = Number(req.query.lat);
        const lon = Number(req.query.lon);
        const radius = Number(req.query.radius);
        const category =
            typeof req.query.category === "string"
                ? req.query.category.trim()
                : "";

        if (
            !Number.isFinite(lat) ||
            Math.abs(lat) > 90 ||
            !Number.isFinite(lon) ||
            Math.abs(lon) > 180
        ) {
            return res.status(400).json({
                message: "Valid latitude and longitude are required."
            });
        }

        if (!Number.isFinite(radius) || radius < 100 || radius > 50000) {
            return res.status(400).json({
                message: "Valid radius between 100 and 50000 meters is required."
            });
        }

        const geoCategories = GEOAPIFY_CATEGORIES[category];

        if (!geoCategories) {
            return res.status(400).json({
                message: "Choose a valid place category."
            });
        }

        const apiKey = process.env.GEOAPIFY_API_KEY;

        if (!apiKey) {
            return res.status(500).json({
                message: "Nearby-place service is not configured."
            });
        }

        const params = new URLSearchParams({
            categories: geoCategories,
            conditions: "named",
            filter: `circle:${lon},${lat},${Math.round(radius)}`,
            bias: `proximity:${lon},${lat}`,
            limit: "100",
            apiKey
        });

        try {
            const response = await fetch(
                `https://api.geoapify.com/v2/places?${params.toString()}`,
                { signal: AbortSignal.timeout(15000) }
            );

            if (!response.ok) {
                console.error(
                    `Geoapify Places API failed with HTTP ${response.status}`
                );

                if (response.status === 429) {
                    return res.status(429).json({
                        message:
                            "Nearby-place provider rate limit reached. Please retry shortly."
                    });
                }

                return res.status(502).json({
                    message:
                        "Nearby-place provider returned an error. Please try again later."
                });
            }

            const data = await response.json();

            if (!Array.isArray(data?.features)) {
                return res.status(502).json({
                    message: "Invalid response from nearby-place provider."
                });
            }

            const places = data.features
                .map((feature) => {
                    const props = feature?.properties || {};
                    const coords = feature?.geometry?.coordinates || [];
                    const placeLat = Number.isFinite(props.lat)
                        ? props.lat
                        : Number(coords[1]);
                    const placeLon = Number.isFinite(props.lon)
                        ? props.lon
                        : Number(coords[0]);
                    const raw = props.datasource?.raw;
                    const osmType = {
                        n: "node",
                        w: "way",
                        r: "relation"
                    }[raw?.osm_type];
                    const id =
                        osmType && raw?.osm_id
                            ? `${osmType}/${raw.osm_id}`
                            : String(
                                  props.place_id ||
                                      `${placeLat}:${placeLon}:${props.name || ""}`
                              ).slice(0, 100);

                    return {
                        id,
                        name: props.name || "",
                        lat: placeLat,
                        lon: placeLon,
                        category,
                        address:
                            [props.street, props.city]
                                .filter(Boolean)
                                .join(", ") ||
                            props.address_line2 ||
                            "",
                        source: "geoapify",
                        fetchedAt: Date.now()
                    };
                })
                .filter(
                    (place) =>
                        place.name &&
                        Number.isFinite(place.lat) &&
                        Number.isFinite(place.lon)
                );

            res.json(places);
        } catch (error) {
            const timedOut = error?.name === "TimeoutError";
            console.error(
                timedOut
                    ? "Geoapify Places API request timed out"
                    : "Geoapify Places API request failed"
            );

            res.status(timedOut ? 504 : 502).json({
                message: timedOut
                    ? "Nearby-place provider took too long. Please retry."
                    : "Could not reach nearby-place provider. Please try again later."
            });
        }
    });

    // ==========================================
    // PLACES
    // ==========================================

    app.post("/api/places/upsert", async (req, res) => {
        try {
            const {
                external_id,
                name,
                category,
                address,
                latitude,
                longitude
            } = req.body;

            if (
                !external_id ||
                !name ||
                !category ||
                !Number.isFinite(Number(latitude)) ||
                !Number.isFinite(Number(longitude))
            ) {
                return res.status(400).json({
                    message: "Valid place details are required"
                });
            }

            const categoryMap = {
                restaurants: 1,
                cafes: 1,
                street_food: 1,
                parks: 2,
                hospitals: 3,
                attractions: 4,
                banks_atms: 5,
                hotels: 6
            };

            const category_id = categoryMap[category] || null;
            // Match existing places.source DB values ('OpenStreetMap', 'RoachGridDemo').
            const source =
                req.body?.source === "RoachGridDemo"
                    ? "RoachGridDemo"
                    : "OpenStreetMap";

            const [existing] = await db.query(
                `SELECT place_id FROM places
                 WHERE external_id = ? AND source = ?
                 LIMIT 1`,
                [external_id, source]
            );

            if (existing.length) {
                return res.json({
                    place_id: existing[0].place_id,
                    message: "Place already exists"
                });
            }

            const [result] = await db.query(
                `INSERT INTO places
                 (external_id, source, category_id, name,
                  address, latitude, longitude)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    external_id,
                    source,
                    category_id,
                    name,
                    address || null,
                    Number(latitude),
                    Number(longitude)
                ]
            );

            res.status(201).json({
                place_id: result.insertId,
                message: "Place added successfully"
            });

        } catch (error) {
            console.error("Place upsert error:", error);
            res.status(500).json({
                message: "Could not save place"
            });
        }
    });

    app.get("/api/places", async (req, res) => {
        try {
            const [rows] = await db.query(`
                SELECT p.*, c.category_name
                FROM places p
                LEFT JOIN categories c
                ON p.category_id = c.category_id
            `);

            res.json(rows);
        } catch (error) {
            console.error("Get places error:", error);
            res.status(500).json({ message: "Could not load places" });
        }
    });

    app.get("/api/categories", async (req, res) => {
        try {
            const [rows] = await db.query(
                "SELECT * FROM categories"
            );

            res.json(rows);
        } catch (error) {
            console.error("Get categories error:", error);
            res.status(500).json({ message: "Could not load categories" });
        }
    });


    // ==========================================
    // SAVED PLACES
    // ==========================================

    app.get("/api/users/:userId/saved-places", async (req, res) => {
        try {
            const userId = parseId(req.params.userId);

            if (!userId) {
                return res.status(400).json({
                    message: "Valid user ID is required"
                });
            }

            const [rows] = await db.query(`
                SELECT p.*, c.category_name
                FROM saved_places sp
                JOIN places p ON sp.place_id = p.place_id
                LEFT JOIN categories c ON p.category_id = c.category_id
                WHERE sp.user_id = ?
            `, [userId]);

            res.json(rows);
        } catch (error) {
            console.error("Get saved places error:", error);
            res.status(500).json({ message: "Could not load saved places" });
        }
    });

    app.post("/api/saved-places", async (req, res) => {
        try {
            const userId = parseId(req.body?.user_id);
            const placeId = parseId(req.body?.place_id);

            if (!userId || !placeId) {
                return res.status(400).json({
                    message: "Valid user_id and place_id are required"
                });
            }

            const [existing] = await db.query(
                `SELECT 1 FROM saved_places
                 WHERE user_id = ? AND place_id = ?
                 LIMIT 1`,
                [userId, placeId]
            );

            if (existing.length) {
                return res.json({ message: "Place already saved" });
            }

            await db.query(
                `INSERT INTO saved_places (user_id, place_id)
                 VALUES (?, ?)`,
                [userId, placeId]
            );

            res.status(201).json({
                message: "Place saved"
            });
        } catch (error) {
            console.error("Save place error:", error);
            res.status(500).json({ message: "Could not save place" });
        }
    });

    app.delete("/api/saved-places", async (req, res) => {
        try {
            const userId = parseId(req.body?.user_id);
            const placeId = parseId(req.body?.place_id);

            if (!userId || !placeId) {
                return res.status(400).json({
                    message: "Valid user_id and place_id are required"
                });
            }

            await db.query(
                `DELETE FROM saved_places
                 WHERE user_id = ? AND place_id = ?`,
                [userId, placeId]
            );

            res.json({ message: "Place removed" });
        } catch (error) {
            console.error("Remove saved place error:", error);
            res.status(500).json({ message: "Could not remove saved place" });
        }
    });


    // ==========================================
    // CULTURAL FAVORITES
    // ==========================================

    app.get("/api/users/:userId/cultural-favorites", async (req, res) => {
        try {
            const userId = parseId(req.params.userId);

            if (!userId) {
                return res.status(400).json({
                    message: "Valid user ID is required"
                });
            }

            const [rows] = await db.query(
                `SELECT * FROM cultural_favorites
                 WHERE user_id = ?`,
                [userId]
            );

            res.json(rows);
        } catch (error) {
            console.error("Get cultural favorites error:", error);
            res.status(500).json({
                message: "Could not load cultural favorites"
            });
        }
    });

    app.post("/api/cultural-favorites", async (req, res) => {
        try {
            const favorite = parseFavorite(req.body);

            if (!favorite) {
                return res.status(400).json({
                    message: "Valid favorite details are required"
                });
            }

            const { userId, contentType, contentKey } = favorite;

            const [existing] = await db.query(
                `SELECT favorite_id FROM cultural_favorites
                 WHERE user_id = ?
                 AND content_type = ?
                 AND content_key = ?`,
                [userId, contentType, contentKey]
            );

            if (existing.length) {
                return res.json({ message: "Already saved" });
            }

            await db.query(
                `INSERT INTO cultural_favorites
                 (user_id, content_type, content_key)
                 VALUES (?, ?, ?)`,
                [userId, contentType, contentKey]
            );

            res.status(201).json({
                message: "Favorite saved"
            });

        } catch (error) {
            console.error("Favorite save error:", error);
            res.status(500).json({
                message: "Could not save favorite"
            });
        }
    });

    app.delete("/api/cultural-favorites", async (req, res) => {
        try {
            const favorite = parseFavorite(req.body);

            if (!favorite) {
                return res.status(400).json({
                    message: "Valid favorite details are required"
                });
            }

            const { userId, contentType, contentKey } = favorite;

            await db.query(
                `DELETE FROM cultural_favorites
                 WHERE user_id = ?
                 AND content_type = ?
                 AND content_key = ?`,
                [userId, contentType, contentKey]
            );

            res.json({
                message: "Favorite removed"
            });

        } catch (error) {
            console.error("Favorite removal error:", error);
            res.status(500).json({
                message: "Could not remove favorite"
            });
        }
    });


    // ==========================================
    // COMMUNITY UPDATES
    // ==========================================

    app.get("/api/updates", async (req, res) => {
        try {
            const [rows] = await db.query(`
                SELECT up.*, u.display_name, ut.type_name
                FROM updates up
                JOIN users u ON up.user_id = u.user_id
                JOIN update_types ut ON up.type_id = ut.type_id
                ORDER BY up.created_at DESC
            `);

            res.json(rows);

        } catch (error) {
            console.error("Get updates error:", error);
            res.status(500).json({ message: "Could not load updates" });
        }
    });


    // Add a community update
    app.post("/api/updates", async (req, res) => {
        try {
            const userId = parseId(req.body?.user_id);
            const typeId = parseId(req.body?.type_id);
            const {
                title,
                description,
                location,
                severity,
                event_date,
                latitude,
                longitude
            } = req.body;

            if (!userId || !typeId || !title || !description) {
                return res.status(400).json({
                    message: "Required fields are missing"
                });
            }

            // Convert ISO date into MySQL DATETIME format
            let formattedEventDate = null;

            if (event_date) {
                const parsedDate = new Date(event_date);

                if (Number.isNaN(parsedDate.getTime())) {
                    return res.status(400).json({
                        message: "Invalid event date"
                    });
                }

                formattedEventDate = parsedDate
                    .toISOString()
                    .slice(0, 19)
                    .replace("T", " ");
            }

            const [result] = await db.query(`
                INSERT INTO updates
                (user_id, type_id, title, description, location,
                 severity, event_date, latitude, longitude)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                userId,
                typeId,
                title,
                description,
                location || null,
                severity || null,
                formattedEventDate,
                latitude ?? null,
                longitude ?? null
            ]);

            res.status(201).json({
                message: "Update added",
                update_id: result.insertId
            });

        } catch (error) {
            console.error("Update creation error:", error);
            res.status(500).json({ message: "Could not save update" });
        }
    });


    // Change community update status
    app.patch("/api/updates/:updateId/status", async (req, res) => {
        try {
            const updateId = parseId(req.params.updateId);

            if (!updateId) {
                return res.status(400).json({
                    message: "Valid update ID is required"
                });
            }

            const { status } = req.body;

            if (!["open", "resolved"].includes(status)) {
                return res.status(400).json({
                    message: "Invalid status"
                });
            }

            const [result] = await db.query(
                `UPDATE updates
                 SET status = ?
                 WHERE update_id = ?`,
                [status, updateId]
            );

            if (!result.affectedRows) {
                return res.status(404).json({
                    message: "Update not found"
                });
            }

            res.json({
                message: "Status updated"
            });

        } catch (error) {
            console.error("Update status error:", error);
            res.status(500).json({ message: "Could not update status" });
        }
    });


    // Delete a community update
    app.delete("/api/updates/:updateId", async (req, res) => {
        try {
            const updateId = parseId(req.params.updateId);

            if (!updateId) {
                return res.status(400).json({
                    message: "Valid update ID is required"
                });
            }

            const [result] = await db.query(
                `DELETE FROM updates
                 WHERE update_id = ?`,
                [updateId]
            );

            if (!result.affectedRows) {
                return res.status(404).json({
                    message: "Update not found"
                });
            }

            res.json({
                message: "Update deleted"
            });

        } catch (error) {
            console.error("Update deletion error:", error);
            res.status(500).json({ message: "Could not delete update" });
        }
    });


    // ==========================================
    // USER PROFILE
    // ==========================================

    app.get("/api/users/:userId", async (req, res) => {
        try {
            const userId = parseId(req.params.userId);

            if (!userId) {
                return res.status(400).json({
                    message: "Valid user ID is required"
                });
            }

            const [rows] = await db.query(`
                SELECT user_id, email, display_name, bio,
                       contact_number, created_at
                FROM users
                WHERE user_id = ?
            `, [userId]);

            if (!rows.length) {
                return res.status(404).json({
                    message: "User not found"
                });
            }

            res.json(rows[0]);

        } catch (error) {
            console.error("Get profile error:", error);
            res.status(500).json({ message: "Could not load profile" });
        }
    });


    app.put("/api/users/:userId", async (req, res) => {
        try {
            const userId = parseId(req.params.userId);

            if (!userId) {
                return res.status(400).json({
                    message: "Valid user ID is required"
                });
            }

            const {
                display_name,
                bio,
                contact_number
            } = req.body;

            // Check that the user exists first
            const [users] = await db.query(
                `SELECT user_id FROM users WHERE user_id = ?`,
                [userId]
            );

            if (!users.length) {
                return res.status(404).json({
                    message: "User not found"
                });
            }

            await db.query(`
                UPDATE users
                SET display_name = ?,
                    bio = ?,
                    contact_number = ?
                WHERE user_id = ?
            `, [
                display_name || null,
                bio || null,
                contact_number || null,
                userId
            ]);

            res.json({
                message: "Profile updated"
            });

        } catch (error) {
            console.error("Profile update error:", error);
            res.status(500).json({ message: "Could not update profile" });
        }
    });

};
