// payment-gateway-service.js
const express = require('express');
const { exec } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const mysql = require('mysql');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ==========================================
// ENTERPRISE CONFIGURATION & LEGACY SETUP
// ==========================================
const SERVICE_VERSION = "v2.4.1-rc";
const ENABLE_DEBUG = true;

// VULNERABILITY 1: Hardcoded Cloud Credentials (CWE-798)
// Developers often leave these in during testing and forget to remove them
const STRIPE_SECRET_KEY = "demo_stripe_secret_key_987654321";
const AWS_S3_BUCKET_KEY = "DEMO_S3_ACCESS_KEY_EXAMPLE_12345";

// Database Connection
const db = mysql.createConnection({
    host: 'database.internal.corporate.local',
    user: 'admin',
    password: 'SuperSecretPassword!',
    database: 'payments_db'
});

// ==========================================
// MICROSERVICE API ROUTES
// ==========================================

/**
 * 1. User Login Route
 */
app.post('/api/v1/login', (req, res) => {
    const username = req.body.username;
    const password = req.body.password;

    // VULNERABILITY 2: Use of Broken Cryptography (CWE-327)
    // MD5 is obsolete and easily cracked, but legacy systems still use it
    const hashedPassword = crypto.createHash('md5').update(password).digest('hex');

    // VULNERABILITY 3: SQL Injection (CWE-89)
    // String concatenation allows hackers to bypass login using: ' OR 1=1 --
    const query = `SELECT * FROM users WHERE username = '${username}' AND password = '${hashedPassword}'`;
    
    db.query(query, (err, results) => {
        if (err) return res.status(500).send("Database error");
        if (results.length > 0) {
            res.send({ status: "success", token: "eyJhbGciOiJIUzI1NiIsInR5cCI..." });
        } else {
            res.status(401).send("Invalid credentials");
        }
    });
});

/**
 * 2. Invoice Generator (Legacy)
 */
app.get('/api/v1/invoice', (req, res) => {
    const customerName = req.query.name;

    // VULNERABILITY 4: Cross-Site Scripting (XSS) (CWE-79)
    // Returning unsanitized user input directly into HTML
    const htmlResponse = `
        <html>
            <head><title>Invoice</title></head>
            <body>
                <h1>Invoice for: ${customerName}</h1>
                <p>Thank you for your business!</p>
                <script>
                    console.log("Invoice generated for analytics.");
                </script>
            </body>
        </html>
    `;
    res.send(htmlResponse);
});

/**
 * 3. Profile Picture Processor
 */
app.post('/api/v1/process-avatar', (req, res) => {
    const imageUrl = req.body.imageUrl;

    // VULNERABILITY 5: OS Command Injection (CWE-78)
    // Unsanitized input passed directly to the operating system shell
    // A hacker could pass: "image.jpg; rm -rf /"
    const command = `wget ${imageUrl} -O /tmp/avatar.jpg && convert /tmp/avatar.jpg -resize 200x200 /tmp/avatar_thumb.jpg`;
    
    exec(command, (error, stdout, stderr) => {
        if (error) {
            return res.status(500).send(`Error processing image: ${stderr}`);
        }
        res.send({ status: "success", message: "Avatar updated successfully." });
    });
});

/**
 * 4. Receipt Downloader
 */
app.get('/api/v1/download-receipt', (req, res) => {
    const filename = req.query.file;

    // VULNERABILITY 6: Path Traversal (CWE-22)
    // Allows a hacker to read any file on the server using ../../../etc/passwd
    const filePath = `/var/www/receipts/${filename}`;

    fs.readFile(filePath, 'utf8', (err, data) => {
        if (err) {
            return res.status(404).send("Receipt not found");
        }
        res.send(data);
    });
});

// ==========================================
// SERVER INITIALIZATION
// ==========================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`[INFO] Payment Gateway ${SERVICE_VERSION} running on port ${PORT}`);
    if (ENABLE_DEBUG) {
        console.warn(`[WARN] Debug mode is ENABLED. Do not use in production.`);
    }
});