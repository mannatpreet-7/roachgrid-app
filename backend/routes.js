
module.exports = function registerRoutes(app, db) {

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
            const source = "OpenStreetMap";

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
            res.status(500).json({ error: error.message });
        }
    });

    app.get("/api/categories", async (req, res) => {
        try {
            const [rows] = await db.query(
                "SELECT * FROM categories"
            );

            res.json(rows);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });


    // ==========================================
    // SAVED PLACES
    // ==========================================

    app.get("/api/users/:userId/saved-places", async (req, res) => {
        try {
            const [rows] = await db.query(`
                SELECT p.*, c.category_name
                FROM saved_places sp
                JOIN places p ON sp.place_id = p.place_id
                LEFT JOIN categories c ON p.category_id = c.category_id
                WHERE sp.user_id = ?
            `, [req.params.userId]);

            res.json(rows);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post("/api/saved-places", async (req, res) => {
        try {
            const { user_id, place_id } = req.body;

            if (!user_id || !place_id) {
                return res.status(400).json({
                    message: "user_id and place_id are required"
                });
            }

            await db.query(
                `INSERT INTO saved_places (user_id, place_id)
                 VALUES (?, ?)`,
                [user_id, place_id]
            );

            res.status(201).json({
                message: "Place saved"
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.delete("/api/saved-places", async (req, res) => {
        try {
            const { user_id, place_id } = req.body;

            await db.query(
                `DELETE FROM saved_places
                 WHERE user_id = ? AND place_id = ?`,
                [user_id, place_id]
            );

            res.json({ message: "Place removed" });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });


    // ==========================================
    // CULTURAL FAVORITES
    // ==========================================

    app.get("/api/users/:userId/cultural-favorites", async (req, res) => {
        try {
            const [rows] = await db.query(
                `SELECT * FROM cultural_favorites
                 WHERE user_id = ?`,
                [req.params.userId]
            );

            res.json(rows);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post("/api/cultural-favorites", async (req, res) => {
        try {
            const { user_id, content_type, content_key } = req.body;

            if (
                !user_id ||
                !["phrase", "festival"].includes(content_type) ||
                !content_key
            ) {
                return res.status(400).json({
                    message: "Valid favorite details are required"
                });
            }

            const [existing] = await db.query(
                `SELECT favorite_id FROM cultural_favorites
                 WHERE user_id = ?
                 AND content_type = ?
                 AND content_key = ?`,
                [user_id, content_type, content_key]
            );

            if (existing.length) {
                return res.json({ message: "Already saved" });
            }

            await db.query(
                `INSERT INTO cultural_favorites
                 (user_id, content_type, content_key)
                 VALUES (?, ?, ?)`,
                [user_id, content_type, content_key]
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
            const { user_id, content_type, content_key } = req.body;

            if (
                !user_id ||
                !["phrase", "festival"].includes(content_type) ||
                !content_key
            ) {
                return res.status(400).json({
                    message: "Valid favorite details are required"
                });
            }

            await db.query(
                `DELETE FROM cultural_favorites
                 WHERE user_id = ?
                 AND content_type = ?
                 AND content_key = ?`,
                [user_id, content_type, content_key]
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
            res.status(500).json({ error: error.message });
        }
    });


    // Add a community update
    app.post("/api/updates", async (req, res) => {
        try {
            const {
                user_id,
                type_id,
                title,
                description,
                location,
                severity,
                event_date,
                latitude,
                longitude
            } = req.body;

            if (!user_id || !type_id || !title || !description) {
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
                user_id,
                type_id,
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
            res.status(500).json({ error: error.message });
        }
    });


    // Change community update status
    app.patch("/api/updates/:updateId/status", async (req, res) => {
        try {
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
                [status, req.params.updateId]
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
            res.status(500).json({ error: error.message });
        }
    });


    // Delete a community update
    app.delete("/api/updates/:updateId", async (req, res) => {
        try {
            const [result] = await db.query(
                `DELETE FROM updates
                 WHERE update_id = ?`,
                [req.params.updateId]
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
            res.status(500).json({ error: error.message });
        }
    });


    // ==========================================
    // USER PROFILE
    // ==========================================

    app.get("/api/users/:userId", async (req, res) => {
        try {
            const [rows] = await db.query(`
                SELECT user_id, email, display_name, bio,
                       contact_number, created_at
                FROM users
                WHERE user_id = ?
            `, [req.params.userId]);

            if (!rows.length) {
                return res.status(404).json({
                    message: "User not found"
                });
            }

            res.json(rows[0]);

        } catch (error) {
            console.error("Get profile error:", error);
            res.status(500).json({ error: error.message });
        }
    });


    app.put("/api/users/:userId", async (req, res) => {
        try {
            const {
                display_name,
                bio,
                contact_number
            } = req.body;

            // Check that the user exists first
            const [users] = await db.query(
                `SELECT user_id FROM users WHERE user_id = ?`,
                [req.params.userId]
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
                req.params.userId
            ]);

            res.json({
                message: "Profile updated"
            });

        } catch (error) {
            console.error("Profile update error:", error);
            res.status(500).json({ error: error.message });
        }
    });

};
