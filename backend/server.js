const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");

const app = express();
const registerRoutes = require("./routes");

const isProd = process.env.NODE_ENV === "production";
const distDir = path.resolve(__dirname, "..", "dist");
const indexFile = path.join(distDir, "index.html");

if (isProd) {
    app.set("trust proxy", 1);
}

function safeEqual(a, b) {
    const ha = crypto.createHash("sha256").update(String(a)).digest();
    const hb = crypto.createHash("sha256").update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
}

// Protect both frontend and API routes in production only.
if (isProd) {
    app.use((req, res, next) => {
        const expected = process.env.APP_PASSWORD;

        if (!expected) {
            return res.status(503).json({
                message: "APP_PASSWORD is not configured in production."
            });
        }

        const header = req.headers.authorization || "";

        if (header.startsWith("Basic ")) {
            const decoded = Buffer.from(header.slice(6), "base64").toString(
                "utf8"
            );
            const sep = decoded.indexOf(":");
            const password = sep === -1 ? "" : decoded.slice(sep + 1);

            if (password && safeEqual(password, expected)) {
                return next();
            }
        }

        res.set("WWW-Authenticate", 'Basic realm="RoachGrid"');
        return res.status(401).send("Authentication required.");
    });
}

app.use(
    cors(isProd ? { origin: process.env.CORS_ORIGIN || false } : undefined)
);
app.use(express.json());

// MySQL database connection
const db = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10
});

// Test MySQL connection
app.get("/api/db-test", async (req, res) => {
    try {
        const [rows] = await db.query(
            "SELECT DATABASE() AS database_name"
        );

        res.json({
            message: "MySQL connected successfully!",
            database: rows[0].database_name
        });
    } catch (error) {
        console.error("Database error:", error);

        res.status(500).json({
            message: "Database connection failed."
        });
    }
});

registerRoutes(app, db);

app.use("/api", (req, res) => {
    res.status(404).json({ message: "API route not found." });
});

if (isProd && fs.existsSync(indexFile)) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
        if (req.method !== "GET") {
            return next();
        }
        return res.sendFile(indexFile);
    });
} else {
    // Localhost development health check
    app.get("/", (req, res) => {
        res.json({
            message: "RoachGrid API is running!"
        });
    });
}

// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`RoachGrid backend running on port ${PORT}`);
});
