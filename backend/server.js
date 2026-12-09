
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");

const app = express();
const registerRoutes = require("./routes");

app.use(cors());
app.use(express.json());

// MySQL database connection
const db = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10
});

// Backend health check
app.get("/", (req, res) => {
    res.json({
        message: "RoachGrid API is running!"
    });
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
// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`RoachGrid backend running on port ${PORT}`);
});
