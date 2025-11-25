import express from "express";
import cors from "cors";
import bcrypt from "bcrypt";
import session from "express-session";
//import MSSQLStore from "connect-mssql-v2";
import nodemailer from "nodemailer";
import dotenv from "dotenv";
import fs from "fs";
import crypto from "crypto";
import sql from "mssql"; // ✅ Use mssql with SQL login
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import os from 'os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();

const app = express();
const port = 8800; // ✅ Express server port

// Generate SESSION_SECRET if not present
if (!process.env.SESSION_SECRET) {
    const generatedSecret = crypto.randomBytes(32).toString("hex");
    fs.appendFileSync(".env", `\nSESSION_SECRET=${generatedSecret}\n`);
    process.env.SESSION_SECRET = generatedSecret;
    console.log("✅ Generated new SESSION_SECRET:", generatedSecret);
}
const SESSION_SECRET = process.env.SESSION_SECRET;

// ===== SQL CONFIG (SQL login authentication) =====



const sqlConfig = {
    user: "ved",              // your SQL login
    password: "Tech@16SeP",   // your SQL login password
    server: "INCHA1WINVWBD01",// ⚡ remove \\SQLEXPRESS
    port: 1433,                // ✅ SQL Server port
    database: "DANApalletDB", // your database
    options: {
        encrypt: false,
        trustServerCertificate: true
    }
};

// Global pool
let dbPool;

sql.connect(sqlConfig)
    .then(pool => {
        dbPool = pool;
        console.log("✅ Connected to SQL Server with SQL login");

        app.use(express.json());

        // Serve uploads
        app.use("/uploads", express.static(path.join(__dirname, "uploads")));
    })
    .catch(err => {
        console.error("❌ DB Connection Error:", err);

    });

// Utility to run SQL safely with the global pool
const runQuery = async (query, inputs = []) => {
    if (!dbPool) throw new Error("DB pool not ready yet");
    const request = dbPool.request();
    inputs.forEach(({ name, type, value }) => request.input(name, type, value));
    return request.query(query);
};

app.use(
    session({
        secret: SESSION_SECRET,
        resave: false,
        saveUninitialized: false,
        cookie: {
            secure: false,
            httpOnly: false,
            sameSite: "lax",
            maxAge: 86400000,
        },
    })
);



app.use(express.json());
//app.use(cors({
    //origin: "*",
    //methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    //allowedHeaders: ["Content-Type", "Authorization"],
    //credentials: true
//}));

//app.use(cors({
  //origin: "http://localhost:59780","http://10.200.32.43:3000", // your local Flutter web URL
  //methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  //allowedHeaders: ["Content-Type", "Authorization"],
  //credentials: true
//}));



const allowedOrigins = [
  "http://localhost:3000",   //59780
  "http://10.200.32.43:3000",
  "http://localhost:49413/"
];

app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true
  })
);







app.options("*", cors()); // Handle preflight

// Nodemailer setup
const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: process.env.SMTP_PORT || 587,
    secure: false,
    auth: {
        user: process.env.SMTP_USER || "your-email@gmail.com",
        pass: process.env.SMTP_PASS || "your-app-password",
    },
});

// Auth middleware
function sessionAuth(req, res, next) {
    if (req.session.user) return next();
    return res.status(401).json({ error: "Unauthorized" });
}

// 🚀 Test API
app.get("/api/test", (req, res) => {
    res.json({ status: "Success", message: "Hi! Connected to MS SQL DB using SQL login" });
});

app.listen(port, () => {
    console.log(`🚀 Express server running on http://localhost:${port}/api/test`, os.hostname());
});

// ... rest of your routes (Registration, Login, etc.) remain unchanged







app.post("/Registration", async (req, res) => {
    const { first_name, last_name, user_name, password, role, termsAccepted } = req.body;

    if (!first_name || !last_name || !user_name || !password || !termsAccepted) {
        return res.status(400).json({ error: "All fields and terms acceptance are required" });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const formattedRole = role === "security_guard" ? "security guard" : role;

        const sqlQuery = `
            INSERT INTO danadb.users (first_name, last_name, user_name, password, role, created_at)
            VALUES (@first_name, @last_name, @user_name, @password, @role, GETDATE())
        `;

        await runQuery(sqlQuery, [
            { name: "first_name", type: sql.VarChar, value: first_name },
            { name: "last_name", type: sql.VarChar, value: last_name },
            { name: "user_name", type: sql.VarChar, value: user_name },
            { name: "password", type: sql.VarChar, value: hashedPassword },
            { name: "role", type: sql.VarChar, value: formattedRole }
        ]);

        return res.status(201).json({ message: "User registered successfully!" });
    } catch (err) {
        console.error("Registration error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});


app.post("/Login", async (req, res) => {
    console.log("Inside login", req.body);
    const { user_name, password } = req.body;

    if (!user_name || !password) {
        return res.status(400).json({ error: "All fields are required" });
    }

    try {
        // ✅ Updated SQL query to select first_name AND last_name
        const sqlQuery = `
            SELECT user_id, emp_id, user_name, password, role, first_name, last_name
            FROM danadb.users
            WHERE user_name = @user_name
        `;

        const result = await runQuery(sqlQuery, [
            { name: "user_name", type: sql.VarChar, value: user_name },
        ]);

        const user = result?.recordset?.[0];

        if (!user) {
            console.warn(`Login attempt failed: user '${user_name}' not found.`);
            return res.status(401).json({ error: "Invalid credentials" });
        }

        const isMatch = await bcrypt.compare(password, user.password);

        if (!isMatch) {
            console.warn(`Login failed: password mismatch for '${user_name}'`);
            return res.status(401).json({ error: "Invalid credentials" });
        }

        // Set session with full name
        req.session.user = {
            user_id: user.user_id,
            emp_id: user.emp_id,       // <-- add emp_id here
            user_name: user.user_name,
            role: user.role,
            first_name: user.first_name,
            last_name: user.last_name, // Add last_name to session
        };

        // ✅ Updated JSON response to include first_name AND last_name
        return res.status(200).json({
            message: "Login successful",
            user: req.session.user,
            role: user.role,
            emp_id: user.emp_id,       // <-- now available
            first_name: user.first_name,
            last_name: user.last_name,
        });
    } catch (err) {
        console.error("Login error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

app.post("/Logout", (req, res) => {
    req.session.destroy(err => {
        if (err) return res.status(500).json({ error: "Failed to log out" });
        res.clearCookie("user_sid");
        res.json({ message: "Logged out successfully" });
    });
});

app.post("/ForgotPassword", async (req, res) => {
    const { user_name } = req.body;
    if (!user_name) return res.status(400).json({ error: "Email is required" });

    try {
        const result = await runQuery(
            "SELECT user_id FROM users WHERE user_name = @user_name",
            [{ name: "user_name", type: sql.VarChar, value: user_name }]
        );

        if (result.recordset.length === 0)
            return res.status(404).json({ error: "User not found" });

        const resetLink = `http://localhost:3002/ResetPassword/${result.recordset[0].user_id}`;

        await transporter.sendMail({
            from: `"Support Team" <${process.env.SMTP_USER}>`,
            to: user_name,
            subject: "Password Reset Request",
            text: `Click to reset your password:\n\n${resetLink}`,
        });

        res.status(200).json({ Status: "Success", message: "Reset link sent!" });
    } catch (error) {
        console.error("Email error:", error);
        res.status(500).json({ error: "Email failed" });
    }
});

app.get('/users', async (req, res) => {
    const sqlQuery = `
        SELECT user_id, first_name, last_name, user_name, role, created_at
        FROM danadb.users
        ORDER BY first_name ASC
    `;

    try {
        const result = await runQuery(sqlQuery);
        res.status(200).json(result.recordset);
    } catch (err) {
        console.error('Database error:', err);
        return res.status(500).json({ error: 'Database error' });
    }
});


app.get("/challans", sessionAuth, async (req, res) => {
    const sqlQuery = "SELECT * FROM danadb.challans";

    try {
        const result = await runQuery(sqlQuery);
        res.json(result.recordset);
    } catch (err) {
        console.error("Database Query Error:", err);
        return res.status(500).json({ error: "Database error", details: err });
    }
});
app.get('/api/customers', async (req, res) => {
    const sqlQuery = `
        SELECT 
            customer_id, 
            customer_exisitng_id, 
            customer_name, 
            previous_account_number,
            address_1, 
            address_2, 
            gstin, 
            market_code,
            city, 
            postal_code, 
            region_id,
            region_name, 
            country_id,
            country_name,
            cst_no,
            lst_no,
            pan_no, 
            contact_person, 
            contact_number, 
            email_id,
            cgst_percent,
            sgst_percent,
            igst_percent
        FROM danadb.client_master
        ORDER BY customer_name
    `;


    try {
        const result = await runQuery(sqlQuery);
        res.json(result.recordset);
    } catch (err) {
        console.error('Error fetching customers:', err);
        return res.status(500).json({ error: 'Failed to fetch customers' });
    }
});


// app.post('/api/clients', async (req, res) => {
//     const {
//         customer_id, customer_exisitng_id, customer_name, previous_account_number,
//         address_1, address_2, gstin, market_code, city, postal_code, region_id,
//         region_name, country_id, country_name, cst_no, lst_no, pan_no
//     } = req.body;

//     const sqlQuery = `
//         SET IDENTITY_INSERT danadb.client_master ON;

//         INSERT INTO danadb.client_master (
//             customer_id, customer_exisitng_id, customer_name, previous_account_number,
//             address_1, address_2, gstin, market_code, city, postal_code, region_id,
//             region_name, country_id, country_name, cst_no, lst_no, pan_no
//         )
//         VALUES (
//             @customer_id, @customer_exisitng_id, @customer_name, @previous_account_number,
//             @address_1, @address_2, @gstin, @market_code, @city, @postal_code, @region_id,
//             @region_name, @country_id, @country_name, @cst_no, @lst_no, @pan_no
//         )
//     `;

//     try {
//         await runQuery(sqlQuery, [
//             { name: "customer_id", type: sql.VarChar, value: customer_id },
//             { name: "customer_exisitng_id", type: sql.VarChar, value: customer_exisitng_id },
//             { name: "customer_name", type: sql.VarChar, value: customer_name },
//             { name: "previous_account_number", type: sql.VarChar, value: previous_account_number },
//             { name: "address_1", type: sql.VarChar, value: address_1 },
//             { name: "address_2", type: sql.VarChar, value: address_2 },
//             { name: "gstin", type: sql.VarChar, value: gstin },
//             { name: "market_code", type: sql.VarChar, value: market_code },
//             { name: "city", type: sql.VarChar, value: city },
//             { name: "postal_code", type: sql.VarChar, value: postal_code },
//             { name: "region_id", type: sql.VarChar, value: region_id },
//             { name: "region_name", type: sql.VarChar, value: region_name },
//             { name: "country_id", type: sql.VarChar, value: country_id },
//             { name: "country_name", type: sql.VarChar, value: country_name },
//             { name: "cst_no", type: sql.VarChar, value: cst_no },
//             { name: "lst_no", type: sql.VarChar, value: lst_no },
//             { name: "pan_no", type: sql.VarChar, value: pan_no }
//         ]);

//         res.send("Client inserted successfully");
//     } catch (err) {
//         console.error('Insert Error:', err);
//         return res.status(500).send('Database error');
//     }
// });

app.post('/api/clients', async (req, res) => {
    const {
        customer_id, customer_exisitng_id, customer_name, previous_account_number,
        address_1, address_2, gstin, market_code, city, postal_code, region_id,
        region_name, country_id, country_name, cst_no, lst_no, pan_no,
        cgst_percent, sgst_percent, igst_percent
    } = req.body;

    const sqlQuery = `
        SET IDENTITY_INSERT danadb.client_master ON;
        
        INSERT INTO danadb.client_master (
            customer_id, customer_exisitng_id, customer_name, previous_account_number,
            address_1, address_2, gstin, market_code, city, postal_code, region_id,
            region_name, country_id, country_name, cst_no, lst_no, pan_no,
            cgst_percent, sgst_percent, igst_percent
        )
        VALUES (
            @customer_id, @customer_exisitng_id, @customer_name, @previous_account_number,
            @address_1, @address_2, @gstin, @market_code, @city, @postal_code, @region_id,
            @region_name, @country_id, @country_name, @cst_no, @lst_no, @pan_no,
            @cgst_percent, @sgst_percent, @igst_percent
        )
    `;

    try {
        await runQuery(sqlQuery, [
            { name: "customer_id", type: sql.VarChar, value: customer_id },
            { name: "customer_exisitng_id", type: sql.VarChar, value: customer_exisitng_id },
            { name: "customer_name", type: sql.VarChar, value: customer_name },
            { name: "previous_account_number", type: sql.VarChar, value: previous_account_number },
            { name: "address_1", type: sql.VarChar, value: address_1 },
            { name: "address_2", type: sql.VarChar, value: address_2 },
            { name: "gstin", type: sql.VarChar, value: gstin },
            { name: "market_code", type: sql.VarChar, value: market_code },
            { name: "city", type: sql.VarChar, value: city },
            { name: "postal_code", type: sql.VarChar, value: postal_code },
            { name: "region_id", type: sql.VarChar, value: region_id },
            { name: "region_name", type: sql.VarChar, value: region_name },
            { name: "country_id", type: sql.VarChar, value: country_id },
            { name: "country_name", type: sql.VarChar, value: country_name },
            { name: "cst_no", type: sql.VarChar, value: cst_no },
            { name: "lst_no", type: sql.VarChar, value: lst_no },
            { name: "pan_no", type: sql.VarChar, value: pan_no },
            { name: "cgst_percent", type: sql.Decimal(5, 2), value: cgst_percent || null },
            { name: "sgst_percent", type: sql.Decimal(5, 2), value: sgst_percent || null },
            { name: "igst_percent", type: sql.Decimal(5, 2), value: igst_percent || null }
        ]);

        res.send("Client inserted successfully");
    } catch (err) {
        console.error('Insert Error:', err);
        return res.status(500).send('Database error');
    }
});

app.delete('/api/client/:id', async (req, res) => {
    const { id } = req.params;

    try {
        const checkQuery = `SELECT customer_id FROM danadb.client_master WHERE customer_id = @id`;
        const checkResult = await runQuery(checkQuery, [
            { name: 'id', type: sql.Int, value: parseInt(id) }
        ]);

        if (checkResult.recordset.length === 0) {
            return res.status(404).json({ error: 'Client not found' });
        }

        const deleteQuery = `DELETE FROM danadb.client_master WHERE customer_id = @id`;
        await runQuery(deleteQuery, [
            { name: 'id', type: sql.Int, value: parseInt(id) }
        ]);

        res.json({ message: 'Client deleted successfully', customer_id: id });
    } catch (error) {
        console.error('Error deleting client:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Fetch devices for Device Management page
app.get('/api/devices', async (req, res) => {
    const query = `
        SELECT 
            device_id, 
            device_name, 
            device_type, 
            ip_address, 
            status, 
            mac_address
        FROM danadb.device_management
        ORDER BY device_name ASC
    `;

    try {
        const result = await runQuery(query);
        res.json(result.recordset);
    } catch (err) {
        console.error('Error fetching devices:', err);
        return res.status(500).json({ error: 'Failed to fetch devices' });
    }
});

// delete device by ID
app.delete('/api/devices/:id', async (req, res) => {
    const { id } = req.params;
    const deviceId = parseInt(id);

    if (isNaN(deviceId)) {
        return res.status(400).json({ error: 'Invalid device ID' });
    }

    const query = `DELETE FROM danadb.device_management WHERE device_id = @id`;

    try {
        const pool = await sql.connect(sqlConfig);
        const result = await pool.request()
            .input('id', sql.Int, deviceId)
            .query(query);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: 'Device not found' });
        }

        res.json({ message: 'Device deleted successfully' });
    } catch (err) {
        console.error('Error deleting device:', err); // <-- Check this output
        res.status(500).json({ error: 'Failed to delete device', details: err.message });
    }
});

// Edit Device Details
app.put('/api/devices/:id', async (req, res) => {
    const { id } = req.params;
    const { device_name, device_type, ip_address, status, mac_address } = req.body;

    const query = `
      UPDATE danadb.device_management
      SET
        device_name = @device_name,
        device_type = @device_type,
        ip_address = @ip_address,
        status = @status,
        mac_address = @mac_address
      WHERE device_id = @id
    `;

    try {
        const pool = await sql.connect(sqlConfig);
        const result = await pool.request()
            .input('id', sql.Int, id)
            .input('device_name', sql.NVarChar, device_name)
            .input('device_type', sql.NVarChar, device_type)
            .input('ip_address', sql.NVarChar, ip_address)
            .input('status', sql.NVarChar, status)
            .input('mac_address', sql.NVarChar, mac_address)
            .query(query);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: "Device not found" });
        }

        res.json({ message: "Device updated successfully" });
    } catch (err) {
        console.error("Update error:", err);
        res.status(500).json({ error: "Failed to update device" });
    }
});

app.get('/api/devices/:id', async (req, res) => {
    const { id } = req.params;

    const query = `
      SELECT TOP 1 *
      FROM danadb.device_management
      WHERE device_id = @id
    `;

    try {
        const pool = await sql.connect(sqlConfig);
        const result = await pool.request()
            .input('id', sql.Int, id)
            .query(query);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'Device not found' });
        }

        res.json(result.recordset[0]);
    } catch (err) {
        console.error("Error fetching device:", err);
        res.status(500).json({ error: "Failed to fetch device" });
    }
});

// Add new device
app.post('/api/devices', async (req, res) => {
    const { device_name, device_type, ip_address, status, mac_address } = req.body;

    const query = `
      INSERT INTO danadb.device_management 
      (device_name, device_type, ip_address, status, mac_address)
      VALUES (@device_name, @device_type, @ip_address, @status, @mac_address)
    `;

    try {
        const pool = await sql.connect(sqlConfig);
        await pool.request()
            .input('device_name', sql.VarChar, device_name)
            .input('device_type', sql.VarChar, device_type)
            .input('ip_address', sql.VarChar, ip_address)
            .input('status', sql.VarChar, status)
            .input('mac_address', sql.VarChar, mac_address)
            .query(query);

        res.status(201).json({ message: 'Device added successfully' });
    } catch (err) {
        console.error('Error adding device:', err);
        res.status(500).json({ error: 'Failed to add device' });
    }
});


app.post("/api/clients/bulk", async (req, res) => {
    const clients = req.body.clients;

    if (!Array.isArray(clients) || clients.length === 0) {
        return res.status(400).json({ message: "Invalid or empty input" });
    }

    try {
        // Build dynamic VALUES part with parameters
        const valuesSql = clients.map((_, index) =>
            `(@customer_name${index}, @city${index}, @customer_exisitng_id${index})`
        ).join(", ");

        const sqlQuery = `
            INSERT INTO danadb.client_master (customer_name, city, customer_exisitng_id)
            VALUES ${valuesSql}
        `;

        // Build input parameter list
        const params = [];
        clients.forEach((client, index) => {
            params.push({ name: `customer_name${index}`, type: sql.VarChar, value: client.customer_name });
            params.push({ name: `city${index}`, type: sql.VarChar, value: client.city });
            params.push({ name: `customer_exisitng_id${index}`, type: sql.VarChar, value: client.customer_exisitng_id });
        });

        const result = await runQuery(sqlQuery, params);

        res.json({
            message: "Clients imported",
            inserted: result.rowsAffected?.[0] || clients.length
        });
    } catch (err) {
        console.error("Bulk insert error:", err);
        res.status(500).json({ message: "Database insert error" });
    }
});

app.post('/api/users/add', async (req, res) => {
    const { first_name, last_name, user_name, password, role, emp_id } = req.body;

    if (!first_name || !last_name || !user_name || !password || !role || !emp_id) {
        return res.status(400).json({ error: 'All fields are required' });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);

        const sqlQuery = `
            INSERT INTO danadb.users (first_name, last_name, user_name, password, role, emp_id)
            VALUES (@first_name, @last_name, @user_name, @password, @role, @emp_id);
            SELECT SCOPE_IDENTITY() AS inserted_id;
        `;

        const result = await runQuery(sqlQuery, [
            { name: "first_name", type: sql.VarChar, value: first_name },
            { name: "last_name", type: sql.VarChar, value: last_name },
            { name: "user_name", type: sql.VarChar, value: user_name },
            { name: "password", type: sql.VarChar, value: hashedPassword },
            { name: "role", type: sql.VarChar, value: role },
            { name: "emp_id", type: sql.VarChar, value: emp_id }
        ]);

        const insertedId = result.recordset[0]?.inserted_id;

        const newUser = {
            id: insertedId,
            first_name,
            last_name,
            user_name,
            role,
            emp_id
        };

        res.status(201).json(newUser);
    } catch (error) {
        console.error('Server error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});


app.put('/api/users/update/:id', async (req, res) => {
    const { id } = req.params;
    const { first_name, last_name, role } = req.body;

    if (!first_name || !last_name || !role) {
        return res.status(400).json({ error: 'first_name, last_name, and role are required' });
    }

    try {
        const sqlQuery = `
            UPDATE danadb.users
            SET first_name = @first_name,
                last_name = @last_name,
                role = @role
            WHERE user_id = @id;
            
            SELECT user_id, first_name, last_name, user_name, role
            FROM danadb.users
            WHERE user_id = @id;
        `;

        const result = await runQuery(sqlQuery, [
            { name: "id", type: sql.Int, value: id },
            { name: "first_name", type: sql.VarChar, value: first_name },
            { name: "last_name", type: sql.VarChar, value: last_name },
            { name: "role", type: sql.VarChar, value: role }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        const updatedUser = result.recordset[0];

        res.status(200).json(updatedUser);
    } catch (error) {
        console.error('Server error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE a user by ID
app.delete('/api/users/:id', async (req, res) => {
    const userId = req.params.id;

    try {
        const pool = await sql.connect(sqlConfig);
        await pool.request()
            .input('user_id', sql.Int, userId)
            .query(`DELETE FROM [danadb].[users] WHERE user_id = @user_id`);

        res.status(200).json({ message: 'User deleted successfully' });
    } catch (error) {
        console.error('Error deleting user:', error);
        res.status(500).json({ error: 'Failed to delete user' });
    }
});

app.get('/api/users/:id', async (req, res) => {
    const { id } = req.params;

    try {
        const sqlQuery = `
        SELECT id, RTRIM(emp_id) as emp_id, first_name, last_name, user_name, role
        FROM danadb.users
        WHERE id = @id
      `;

        const result = await runQuery(sqlQuery, [
            { name: "id", type: sql.Int, value: id }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        res.json(result.recordset[0]);
    } catch (error) {
        console.error('Error fetching user by ID:', error);
        res.status(500).json({ error: 'Server error' });
    }
});


app.get("/api/defects", sessionAuth, async (req, res) => {
    const { page = 1, limit = 10, search = '', client = 'All' } = req.query;
    const offset = (page - 1) * limit;

    let whereClause = `WHERE 1=1`;
    const params = [];

    // Add search filters
    if (search) {
        whereClause += ` AND (d.pallet_id LIKE @search OR d.description LIKE @search)`;
        params.push({ name: "search", type: sql.VarChar, value: `%${search}%` });
    }

    // Add client filter
    if (client && client !== 'All') {
        whereClause += ` AND c.customer_name = @client`;
        params.push({ name: "client", type: sql.VarChar, value: client });
    }

    // Total count query
    const countQuery = `
        SELECT COUNT(*) AS total
        FROM danadb.defects d
        LEFT JOIN danadb.customer_master c ON d.client_id = c.customer_id
        ${whereClause}
    `;

    // Paged data query
    const dataQuery = `
        SELECT d.defect_id, d.pallet_id, d.description, d.defect_date, 
               c.customer_name AS client, d.unit, d.challan_id
        FROM danadb.defects d
        LEFT JOIN danadb.customer_master c ON d.client_id = c.customer_id
        ${whereClause}
        ORDER BY d.defect_date DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `;

    try {
        const countResult = await runQuery(countQuery, params);
        const total = countResult.recordset[0].total;

        const pagedParams = [
            ...params,
            { name: "offset", type: sql.Int, value: parseInt(offset) },
            { name: "limit", type: sql.Int, value: parseInt(limit) }
        ];

        const dataResult = await runQuery(dataQuery, pagedParams);

        res.json({
            defects: dataResult.recordset,
            total,
            page: parseInt(page),
            limit: parseInt(limit)
        });
    } catch (err) {
        console.error("Defects query error:", err);
        res.status(500).json({ error: "Database error" });
    }
});

app.get("/api/defects/clients", sessionAuth, async (req, res) => {
    const sqlQuery = `
        SELECT DISTINCT c.customer_name AS client 
        FROM danadb.defects d
        JOIN danadb.customer_master c ON d.client_id = c.customer_id
        ORDER BY c.customer_name
    `;

    try {
        const result = await runQuery(sqlQuery);
        const clients = result.recordset.map(row => row.client);
        res.json(["All", ...clients]);
    } catch (err) {
        console.error("Clients query error:", err);
        res.status(500).json({ error: "Database error" });
    }
});

app.get("/api/defects/:id", sessionAuth, async (req, res) => {
    const { id } = req.params;

    const sqlQuery = `
        SELECT d.*, c.customer_name AS client 
        FROM danadb.defects d
        LEFT JOIN danadb.customer_master c ON d.client_id = c.customer_id
        WHERE d.defect_id = @defect_id
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'defect_id', type: sql.Int, value: parseInt(id) }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: "Defect not found" });
        }

        res.json(result.recordset[0]);
    } catch (err) {
        console.error("Defect query error:", err);
        res.status(500).json({ error: "Database error" });
    }
});

//Create new defect
app.post("/api/defects", sessionAuth, async (req, res) => {
    const { pallet_id, description, defect_date, client_id, unit, challan_id } = req.body;

    if (!pallet_id || !description || !defect_date || !client_id) {
        return res.status(400).json({ error: "Missing required fields" });
    }

    const sqlQuery = `
        INSERT INTO danadb.defects 
        (pallet_id, description, defect_date, client_id, unit, challan_id)
        VALUES (@pallet_id, @description, @defect_date, @client_id, @unit, @challan_id);

        SELECT SCOPE_IDENTITY() AS defect_id;
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'pallet_id', type: sql.VarChar, value: pallet_id },
            { name: 'description', type: sql.VarChar, value: description },
            { name: 'defect_date', type: sql.DateTime, value: defect_date },
            { name: 'client_id', type: sql.Int, value: client_id },
            { name: 'unit', type: sql.VarChar, value: unit || 'EA' },
            { name: 'challan_id', type: sql.Int, value: challan_id || null }
        ]);

        const defect_id = result.recordset[0]?.defect_id;

        res.status(201).json({
            message: "Defect created successfully",
            defect_id
        });
    } catch (err) {
        console.error("Defect creation error:", err);
        res.status(500).json({ error: "Database error" });
    }
});

// 🔁 Update defect by ID
// 👉 PUT /api/defects/:id
// ✅ Updates an existing defect record with new details based on defect_id
// 🔒 Requires authentication (sessionAuth)
app.put("/api/defects/:id", sessionAuth, async (req, res) => {
    const { id } = req.params;
    const { pallet_id, description, defect_date, client_id, unit, challan_id } = req.body;

    if (!pallet_id || !description || !defect_date || !client_id) {
        return res.status(400).json({ error: "Missing required fields" });
    }

    const sqlQuery = `
        UPDATE danadb.defects 
        SET pallet_id = @pallet_id,
            description = @description,
            defect_date = @defect_date,
            client_id = @client_id,
            unit = @unit,
            challan_id = @challan_id
        WHERE defect_id = @defect_id
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'pallet_id', type: sql.VarChar, value: pallet_id },
            { name: 'description', type: sql.VarChar, value: description },
            { name: 'defect_date', type: sql.DateTime, value: defect_date },
            { name: 'client_id', type: sql.Int, value: client_id },
            { name: 'unit', type: sql.VarChar, value: unit || 'EA' },
            { name: 'challan_id', type: sql.Int, value: challan_id || null },
            { name: 'defect_id', type: sql.Int, value: parseInt(id) }
        ]);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: "Defect not found" });
        }

        res.json({ message: "Defect updated successfully" });
    } catch (err) {
        console.error("Defect update error:", err);
        res.status(500).json({ error: "Database error" });
    }
});

// ❌ Delete defect by ID
// 👉 DELETE /api/defects/:id
// ✅ Removes a defect record based on its defect_id
// 🔒 Requires authentication (sessionAuth)
app.delete("/api/defects/:id", sessionAuth, async (req, res) => {
    const { id } = req.params;

    const sqlQuery = `
        DELETE FROM danadb.defects
        WHERE defect_id = @defect_id
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'defect_id', type: sql.Int, value: parseInt(id) }
        ]);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: "Defect not found" });
        }

        res.json({ message: "Defect deleted successfully" });
    } catch (err) {
        console.error("Defect deletion error:", err);
        res.status(500).json({ error: "Database error" });
    }
});

// 📄 Fetch selected fields for TransactionTracking page
// 👉 GET /transaction/challans
// ✅ Returns challan list with formatted issue date and status
app.get("/transaction/challans", async (req, res) => {
    // const sqlQuery = `
    //     SELECT 
    //         vendor_name AS client,
    //         CONVERT(VARCHAR, issue_date, 103) AS date, -- Format: DD/MM/YYYY
    //         material_code AS materialCode,
    //         challan_no AS challanId,
    //         status
    //     FROM danadb.challans ORDER BY issue_date DESC
    //     ORDER BY issue_date DESC
    // `;
    const sqlQuery = `
        SELECT 
            vendor_name AS client,
            CONVERT(VARCHAR, issue_date, 103) AS date, -- Format: DD/MM/YYYY
            material_code AS materialCode,
            challan_no AS challanId,
            status
        FROM danadb.challans 
        ORDER BY issue_date DESC
    `;


    try {
        const result = await runQuery(sqlQuery);
        res.json(result.recordset);
    } catch (err) {
        console.error("Error fetching challans:", err);
        res.status(500).json({ error: "Database error" });
    }
});

// 📦 Get all challans for defect association
// 👉 GET /defect/challans
// ✅ Used to fetch list of challans with client, return date, challan ID, and unit count
app.get('/defect/challans', async (req, res) => {
    // ✅ Updated query to include status and use consistent naming
    const sqlQuery = `
        SELECT 
            vendor_name AS client,
            CONVERT(VARCHAR, challan_date, 103) AS date, -- Format: DD/MM/YYYY
            material_code AS materialCode,
            challan_no AS challanId,
            status,
            pallet_count AS unit
        FROM danadb.challans
    `;

    try {
        const result = await runQuery(sqlQuery);
        res.json(result.recordset);
    } catch (err) {
        console.error("Challan fetch error for defects:", err);
        res.status(500).json({ error: "Database error" });
    }
});

// ➕ POST route to add a new inventory item
// 👉 POST /api/inventory/add
// ✅ Adds a new inventory entry with material details and unrestricted quantity
app.post('/api/inventory/add', async (req, res) => {
    const {
        plant,
        material_number,
        material_description,
        storage_location,
        unrestricted,
        base_unit_of_measure,
        value_unrestricted,
        hsn_code
    } = req.body;

    const sqlQuery = `
        INSERT INTO danadb.inventory 
        (plant, material_number, material_description, storage_location, unrestricted, base_unit_of_measure, value_unrestricted, hsn_code)
        VALUES (@plant, @material_number, @material_description, @storage_location, @unrestricted, @base_unit_of_measure, @value_unrestricted, @hsn_code);

        SELECT SCOPE_IDENTITY() AS inserted_id;
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'plant', type: sql.VarChar, value: plant },
            { name: 'material_number', type: sql.VarChar, value: material_number },
            { name: 'material_description', type: sql.VarChar, value: material_description },
            { name: 'storage_location', type: sql.VarChar, value: storage_location },
            { name: 'unrestricted', type: sql.Float, value: unrestricted },
            { name: 'base_unit_of_measure', type: sql.VarChar, value: base_unit_of_measure },
            { name: 'value_unrestricted', type: sql.Float, value: value_unrestricted },
            { name: 'hsn_code', type: sql.VarChar, value: hsn_code || null }
        ]);

        const insertedId = result.recordset[0]?.inserted_id;

        res.status(201).json({
            id: insertedId,
            ...req.body
        });
    } catch (err) {
        console.error('Error adding item:', err);
        res.status(500).json({ error: 'Database insertion error' });
    }
});

app.delete('/api/inventory/:id', async (req, res) => {
    const { id } = req.params;
    const inventoryId = parseInt(id);

    if (isNaN(inventoryId)) {
        return res.status(400).json({ error: 'Invalid inventory ID' });
    }

    const sqlQuery = `
        DELETE FROM danadb.inventory 
        WHERE inventory_id = @inventory_id
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'inventory_id', type: sql.Int, value: inventoryId }
        ]);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: 'Inventory item not found' });
        }

        res.json({ message: 'Inventory item deleted successfully' });
    } catch (err) {
        console.error('Error deleting inventory item:', err);
        res.status(500).json({ error: 'Error deleting inventory item', details: err.message });
    }
});


// Updated Code: Inventory GET Api written
app.get('/api/inventory', async (req, res) => {
    let sqlQuery = `
            SELECT 
                inventory_id,
                plant,
                material_number,
                material_description,
                storage_location,
                unrestricted,
                base_unit_of_measure,
                storage_loc_description,
                value_unrestricted,
                special_stock,
                special_stock_number,
                in_quality_insp,
                blocked,
                returns,
                restricted_use_stock,
                hsn_code
            FROM danadb.inventory
            WHERE 1=1
        `;
    try {
        const result = await runQuery(sqlQuery);
        console.log('Inventory API - Query result:', result.recordset);
        res.json(result.recordset || []);
    } catch (err) {
        console.error('Error fetching inventory:', err);
        // Return empty array instead of error object to prevent frontend crashes
        return res.status(200).json([]);
    }
});





// 👥 Client modal popup data fetching
// 👉 GET /api/customers
// ✅ Returns list of all customers with ID, name, and city for dropdowns/modals
app.get('/api/customers', async (req, res) => {

    const sqlQuery = `
        SELECT 
            customer_id, 
            customer_exisitng_id, 
            customer_name, 
            previous_account_number,
            address_1, 
            address_2, 
            gstin, 
            market_code,
            city, 
            postal_code, 
            region_id,
            region_name, 
            country_id,
            country_name,
            cst_no,
            lst_no,
            pan_no, 
            contact_person, 
            contact_number, 
            email_id,
            ISNULL(cgst_percent, 9.0) as cgst_percent,
            ISNULL(sgst_percent, 9.0) as sgst_percent,
            ISNULL(igst_percent, 0.0) as igst_percent
        FROM danadb.client_master
        ORDER BY customer_name
    `;


    try {
        const result = await runQuery(sqlQuery);
        console.log(result, ">>>>RESULT")
        res.json(result.recordset);
    } catch (err) {
        console.error('Error fetching customers:', err);
        return res.status(500).json({ error: 'Failed to fetch customers' });
    }
});

// 🔍 GET specific customer by ID or existing ID
// 👉 GET /api/customers/:id
// ✅ Used for viewing or editing customer details via customer_id or customer_exisitng_id
app.get('/api/customers/:id', async (req, res) => {
    const customerId = req.params.id;

    console.log(`Fetching customer details for ID: ${customerId}`); // Debug log

    const sqlQuery = `
        SELECT 
            customer_id,
            customer_exisitng_id AS customer_existing_id,
            customer_name,
            previous_account_number,
            address_1,
            address_2,
            gstin,
            market_code,
            city,
            postal_code,
            region_name,
            country_name,
            cst_no,
            lst_no,
            pan_no
        FROM danadb.client_master 
        WHERE customer_id = @customerId OR customer_exisitng_id = @customerId
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'customerId', type: sql.VarChar, value: customerId }
        ]);

        if (result.recordset.length === 0) {
            console.log('No customer found for ID:', customerId); // Debug log
            return res.status(404).json({ error: 'Customer not found' });
        }

        console.log('Found customer:', result.recordset[0]); // Debug log
        res.json(result.recordset[0]);
    } catch (err) {
        console.error('Database error:', err);
        return res.status(500).json({
            error: 'Database error',
            details: err.message
        });
    }
});

// 🔍 Fetch client details by customer_id or customer_exisitng_id
// 👉 GET /:id
// ⚠️ Should be mounted under a specific route like /api/clients/:id to avoid route conflict

app.get('/api/client/:id', async (req, res) => {
    const { id } = req.params;


    const sqlQuery = `
        SELECT 
            cm.customer_id,
            cm.customer_exisitng_id,
            cm.customer_name,
            cm.address_1,
            cm.address_2,
            cm.gstin,
            cm.region_name,
            cm.city,
            cm.postal_code,
            cm.contact_person,
            cm.contact_number,
            cm.email_id,
            cm.cgst_percent AS cgst,
            cm.sgst_percent AS sgst,
            cm.igst_percent AS igst
        FROM danadb.client_master cm
        WHERE cm.customer_id = @id OR cm.customer_exisitng_id = @id
    `;

    //new query

    // const sqlQuery = `
    //         SELECT 
    //         cm.customer_id,
    //         cm.customer_exisitng_id, 
    //         cm.customer_name,
    //         cm.previous_account_number,
    //         cm.address_1,
    //         cm.address_2,
    //         cm.gstin,
    //         cm.market_code,
    //         cm.city,
    //         cm.postal_code,
    //         cm.region_id,
    //         cm.region_name,
    //         cm.country_id,
    //         cm.country_name,
    //         cm.cst_no,
    //         cm.lst_no,                  -- Note: starts with lowercase 'L'
    //         cm.pan_no
    //     FROM danadb.client_master cm
    //     WHERE cm.customer_id = @id OR cm.customer_exisitng_id = @id
    // `;



    try {
        const result = await runQuery(sqlQuery, [
            { name: 'id', type: sql.VarChar, value: id }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'Client not found' });
        }

        res.json(result.recordset[0]);
    } catch (error) {
        console.error('Error fetching client:', error);
        res.status(500).json({ error: 'Internal server error' });

    }
});

app.put('/api/client/:id', async (req, res) => {
    const { id } = req.params;

    const {
        customer_name,
        customer_existing_id,
        contact_person,
        contact_number,
        email_id,
        address_1,
        address_2,
        city,
        region_name,
        postal_code,
        gstin,
        cgst: cgst_percent,
        sgst: sgst_percent,
        igst: igst_percent,
    } = req.body;
    console.log(req.body, ">>>>REQQQQ")

    const parseDecimal = (value) => {
        if (value === "" || value === null || value === undefined) {
            return null;
        }
        const parsed = parseFloat(value);
        return isNaN(parsed) ? null : parsed;
    };


    const sqlQuery = `
        UPDATE danadb.client_master
        SET 
            customer_name = @customer_name,
            customer_exisitng_id = @customer_existing_id,
            contact_person = @contact_person,
            contact_number = @contact_number,
            email_id = @email_id,
            address_1 = @address_1,
            address_2 = @address_2,
            city = @city,
            region_name = @region_name,
            postal_code = @postal_code,
            gstin = @gstin,
            cgst_percent = @cgst_percent,
            sgst_percent = @sgst_percent,
            igst_percent = @igst_percent
        WHERE customer_id = @id;

        SELECT * FROM danadb.client_master WHERE customer_id = @id;
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'id', type: sql.Int, value: id },
            { name: 'customer_name', type: sql.VarChar, value: customer_name },
            { name: 'customer_existing_id', type: sql.VarChar, value: customer_existing_id },
            { name: 'contact_person', type: sql.VarChar, value: contact_person },
            { name: 'contact_number', type: sql.VarChar, value: contact_number },
            { name: 'email_id', type: sql.VarChar, value: email_id },
            { name: 'address_1', type: sql.VarChar, value: address_1 },
            { name: 'address_2', type: sql.VarChar, value: address_2 },
            { name: 'city', type: sql.VarChar, value: city },
            { name: 'region_name', type: sql.VarChar, value: region_name },
            { name: 'postal_code', type: sql.Int, value: postal_code },
            { name: 'gstin', type: sql.VarChar, value: gstin },
            { name: 'cgst_percent', type: sql.Decimal(5, 2), value: parseDecimal(cgst_percent) },
            { name: 'sgst_percent', type: sql.Decimal(5, 2), value: parseDecimal(sgst_percent) },
            { name: 'igst_percent', type: sql.Decimal(5, 2), value: parseDecimal(igst_percent) }
        ]);
        console.log(result, ">>>RESULT")

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'Client not found' });
        }

        res.json(result.recordset[0]);
    } catch (error) {
        console.error('Error updating client:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
})


// 📦 Route to import multiple customers in bulk
// 👉 POST /api/customers/import
// ✅ Accepts an array of customer objects and inserts them into the database
app.post('/api/customers/import', async (req, res) => {
    try {
        const customers = req.body; // Expected to be an array

        if (!Array.isArray(customers)) {
            return res.status(400).json({ message: 'Invalid data format. Expected an array.' });
        }

        if (customers.length === 0) {
            return res.status(400).json({ message: 'No customers to import.' });
        }

        const fields = ['customer_name', 'city', 'customer_exisitng_id', 'gstin'];

        // Build the VALUES clause dynamically
        const valuePlaceholders = customers.map((_, index) => {
            return `(@customer_name${index}, @city${index}, @customer_exisitng_id${index}, @gstin${index})`;
        }).join(', ');

        const sqlQuery = `
            INSERT INTO danadb.customers (${fields.join(', ')})
            VALUES ${valuePlaceholders}
        `;

        const params = [];
        customers.forEach((customer, index) => {
            params.push({ name: `customer_name${index}`, type: sql.VarChar, value: customer.customer_name || null });
            params.push({ name: `city${index}`, type: sql.VarChar, value: customer.city || null });
            params.push({ name: `customer_exisitng_id${index}`, type: sql.VarChar, value: customer.customer_exisitng_id || null });
            params.push({ name: `gstin${index}`, type: sql.VarChar, value: customer.gstin || null });
        });

        await runQuery(sqlQuery, params);

        console.log('Inserted customers into database.');
        res.status(200).json({ message: 'Customers imported successfully!' });

    } catch (error) {
        console.error('Error inserting customers:', error);
        res.status(500).json({ message: 'Failed to import customers', error: error.message });
    }
});

// ✏️ Edit client details
// 👉 PUT /api/customers/edit/:id
// ✅ Updates an existing client by customer_id or customer_exisitng_id and returns the updated record
app.put('/api/customers/edit/:id', async (req, res) => {
    const { id } = req.params;
    const {
        customer_name,
        address_1,
        address_2,
        city,
        postal_code,
        region_name,
        country_name,
        gstin,
        market_code,
        cst_no,
        lst_no,
        pan_no,
    } = req.body;

    try {
        // Step 1: Check if client exists
        const checkQuery = `
            SELECT * FROM danadb.client_master
            WHERE customer_id = @id OR customer_exisitng_id = @id
        `;
        const checkResult = await runQuery(checkQuery, [
            { name: 'id', type: sql.VarChar, value: id }
        ]);

        if (checkResult.recordset.length === 0) {
            return res.status(404).json({ error: 'Client not found' });
        }

        // Step 2: Update the client
        const updateQuery = `
            UPDATE danadb.client_master
            SET 
                customer_name = @customer_name,
                address_1 = @address_1,
                address_2 = @address_2,
                city = @city,
                postal_code = @postal_code,
                region_name = @region_name,
                country_name = @country_name,
                gstin = @gstin,
                market_code = @market_code,
                cst_no = @cst_no,
                lst_no = @lst_no,
                pan_no = @pan_no
            WHERE customer_id = @id OR customer_exisitng_id = @id
        `;

        const updateResult = await runQuery(updateQuery, [
            { name: 'customer_name', type: sql.VarChar, value: customer_name || null },
            { name: 'address_1', type: sql.VarChar, value: address_1 || null },
            { name: 'address_2', type: sql.VarChar, value: address_2 || null },
            { name: 'city', type: sql.VarChar, value: city || null },
            { name: 'postal_code', type: sql.VarChar, value: postal_code || null },
            { name: 'region_name', type: sql.VarChar, value: region_name || null },
            { name: 'country_name', type: sql.VarChar, value: country_name || null },
            { name: 'gstin', type: sql.VarChar, value: gstin || null },
            { name: 'market_code', type: sql.VarChar, value: market_code || null },
            { name: 'cst_no', type: sql.VarChar, value: cst_no || null },
            { name: 'lst_no', type: sql.VarChar, value: lst_no || null },
            { name: 'pan_no', type: sql.VarChar, value: pan_no || null },
            { name: 'id', type: sql.VarChar, value: id },
        ]);

        if (updateResult.rowsAffected[0] === 0) {
            return res.status(400).json({ error: 'Failed to update client' });
        }

        // Step 3: Return the updated client
        const fetchUpdatedQuery = `
            SELECT * FROM danadb.client_master
            WHERE customer_id = @id OR customer_exisitng_id = @id
        `;

        const updated = await runQuery(fetchUpdatedQuery, [
            { name: 'id', type: sql.VarChar, value: id }
        ]);

        res.json(updated.recordset[0]);
    } catch (error) {
        console.error('Error updating client:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// 🗑️ Delete a client by ID or Existing ID
// 👉 DELETE /api/customers/delete/:id
// ✅ Deletes the client if it exists, using either customer_id or customer_exisitng_id
app.delete('/api/customers/delete/:id', async (req, res) => {
    const { id } = req.params;

    try {
        // Step 1: Check if client exists
        const checkQuery = `
            SELECT * FROM danadb.client_master
            WHERE customer_id = @id OR customer_exisitng_id = @id
        `;
        const checkResult = await runQuery(checkQuery, [
            { name: 'id', type: sql.VarChar, value: id }
        ]);

        if (checkResult.recordset.length === 0) {
            return res.status(404).json({ error: 'Client not found' });
        }

        // Step 2: Delete the client
        const deleteQuery = `
            DELETE FROM danadb.client_master
            WHERE customer_id = @id OR customer_exisitng_id = @id
        `;
        const deleteResult = await runQuery(deleteQuery, [
            { name: 'id', type: sql.VarChar, value: id }
        ]);

        if (deleteResult.rowsAffected[0] === 0) {
            return res.status(400).json({ error: 'Failed to delete client' });
        }

        res.json({ message: 'Client deleted successfully' });
    } catch (error) {
        console.error('Error deleting client:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// 📋 API endpoint to get all challans
// 👉 GET /api/challans
// ✅ Used in TransactionChallan.jsx to populate challan data
app.get('/api/challans', async (req, res) => {
    const sqlQuery = `
        SELECT 
            c.challan_no, 
            c.challan_date,
            c.vendor_name, 
            c.vendor_address, 
            c.vendor_code, 
            c.gstin_no, 
            c.pan_no,
            c.vehicle_no, 
            c.transporter,
            c.emp_code, 
            c.emp_name,
            c.material_code, 
            c.material_description, 
            c.hsn_code, 
            c.pallet_count,
            c.taxable_amount,
            c.basic_amount,
            c.cgst_rate,
            c.cgst_amount,
            c.sgst_rate,
            c.sgst_amount,
            c.igst_rate,
            c.igst_amount,
            c.total_amount,
            c.remarks,
            c.digitally_signed_by,
            c.signed_on,
            c.authorised_by
        FROM danadb.challans c
        ORDER BY c.challan_date DESC
    `;

    try {
        const result = await runQuery(sqlQuery);
        const formattedResults = result.recordset.map(challan => ({
            challan_no: challan.challan_no,
            challan_date: challan.challan_date,
            vendor_name: challan.vendor_name,
            vendor_address: challan.vendor_address,
            vendor_code: challan.vendor_code,
            gstin_no: challan.gstin_no,
            pan_no: challan.pan_no,
            vehicle_no: challan.vehicle_no,
            transporter: challan.transporter,
            emp_code: challan.emp_code,
            emp_name: challan.emp_name,
            material_code: challan.material_code,
            material_description: challan.material_description,
            hsn_code: challan.hsn_code,
            pallet_count: parseFloat(challan.pallet_count),
            taxable_amount: parseFloat(challan.taxable_amount || 0),
            basic_amount: parseFloat(challan.basic_amount || 0),
            cgst_rate: parseFloat(challan.cgst_rate || 0),
            cgst_amount: parseFloat(challan.cgst_amount || 0),
            sgst_rate: parseFloat(challan.sgst_rate || 0),
            sgst_amount: parseFloat(challan.sgst_amount || 0),
            igst_rate: parseFloat(challan.igst_rate || 0),
            igst_amount: parseFloat(challan.igst_amount || 0),
            total_amount: parseFloat(challan.total_amount || 0),
            remarks: challan.remarks || 'N/A',
            digitally_signed_by: challan.digitally_signed_by || '',
            signed_on: challan.signed_on || new Date(),
            authorised_by: challan.authorised_by || ''
        }));

        res.status(200).json(formattedResults);
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

app.get('/api/challans/next-number', async (req, res) => {
    try {
        const currentYear = new Date().getFullYear().toString().slice(-2); // e.g. "25"

        const query = `
            SELECT TOP 1 challan_no 
            FROM danadb.challans 
            WHERE challan_no LIKE '${currentYear}-%' 
            ORDER BY challan_no DESC
        `;

        const result = await dbPool.request().query(query);

        let nextChallanNo = '';

        if (result.recordset.length > 0) {
            const lastChallanNo = result.recordset[0].challan_no; // e.g., "25-0023"
            const [year, serial] = lastChallanNo.split('-');

            if (year === currentYear) {
                const nextSerial = String(parseInt(serial) + 1).padStart(4, '0');
                nextChallanNo = `${currentYear}-${nextSerial}`;
            } else {
                nextChallanNo = `${currentYear}-0001`;
            }
        } else {
            nextChallanNo = `${currentYear}-0001`;
        }

        res.status(200).json({ nextChallanNo });
    } catch (err) {
        console.error("❌ Error generating next challan number:", err);
        res.status(500).json({ error: "Failed to generate next challan number" });
    }
});


// // In index.js
// app.post('/api/challans', async (req, res) => {
//     try {
//         console.log('📥 Incoming challan data:', req.body);

//         const {
//             challan_no, challan_date, customer_id, vendor_name, vendor_address,
//             vendor_code, gstin_no, pan_no, vehicle_no, transporter, emp_code,
//             emp_name, material_code, material_description, hsn_code,
//             pallet_count, taxable_amount, basic_amount, cgst_rate,
//             cgst_amount, sgst_rate, sgst_amount, igst_rate, igst_amount,
//             total_amount, remarks, digitally_signed_by, signed_on,
//             authorised_by,
//             prepared_by = 'System',
//             signature_verified = 0,
//             // ✅ Changed default status to 'Open'
//             status = 'Open'
//         } = req.body;

//         // --- 1. Validation ---
//         if (!challan_no || !challan_date || !customer_id) {
//             return res.status(400).json({ message: "Challan number, date, and customer are required." });
//         }

//         // --- 2. Data Coercion (Convert strings to numbers/dates) ---
//         const issueDate = new Date(req.body.issue_date || challan_date);
//         const signedOnDate = new Date(signed_on);
//         const palletCountInt = parseInt(pallet_count, 10) || 0;
//         const taxableAmountFloat = parseFloat(taxable_amount) || 0;
//         const basicAmountFloat = parseFloat(basic_amount) || 0;
//         const cgstRateFloat = parseFloat(cgst_rate) || 0;
//         const cgstAmountFloat = parseFloat(cgst_amount) || 0;
//         const sgstRateFloat = parseFloat(sgst_rate) || 0;
//         const sgstAmountFloat = parseFloat(sgst_amount) || 0;
//         const igstRateFloat = parseFloat(igst_rate) || 0;
//         const igstAmountFloat = parseFloat(igst_amount) || 0;
//         const totalAmountFloat = parseFloat(total_amount) || 0;

//         // --- 3. SQL Query ---
//         const query = `
//         INSERT INTO danadb.challans (
//             challan_no, challan_date, issue_date, status, customer_id,
//             material_code, material_description, hsn_code, pallet_count,
//             taxable_amount, basic_amount, cgst_rate, cgst_amount,
//             sgst_rate, sgst_amount, igst_rate, igst_amount, total_amount,
//             remarks, vendor_name, vendor_address, vendor_code, gstin_no,
//             pan_no, vehicle_no, transporter, emp_code, emp_name,
//             digitally_signed_by, signature_verified, signed_on,
//             authorised_by, prepared_by
//         )
//         VALUES (
//             @challan_no, @challan_date, @issue_date, @status, @customer_id,
//             @material_code, @material_description, @hsn_code, @pallet_count,
//             @taxable_amount, @basic_amount, @cgst_rate, @cgst_amount,
//             @sgst_rate, @sgst_amount, @igst_rate, @igst_amount, @total_amount,
//             @remarks, @vendor_name, @vendor_address, @vendor_code, @gstin_no,
//             @pan_no, @vehicle_no, @transporter, @emp_code, @emp_name,
//             @digitally_signed_by, @signature_verified, @signed_on,
//             @authorised_by, @prepared_by
//         )
//       `;

//         const pool = await sql.connect(sqlConfig);
//         await pool.request()
//             .input('challan_no', sql.VarChar, challan_no)
//             .input('challan_date', sql.DateTime, new Date(challan_date))
//             .input('issue_date', sql.DateTime, issueDate)
//             .input('status', sql.VarChar, status) // This will now be 'Open'
//             .input('customer_id', sql.Int, customer_id)
//             .input('material_code', sql.VarChar, material_code)
//             // ... (rest of the inputs are the same)
//             .input('material_description', sql.NVarChar, material_description)
//             .input('hsn_code', sql.VarChar, hsn_code)
//             .input('pallet_count', sql.Int, palletCountInt)
//             .input('taxable_amount', sql.Float, taxableAmountFloat)
//             .input('basic_amount', sql.Float, basicAmountFloat)
//             .input('cgst_rate', sql.Float, cgstRateFloat)
//             .input('cgst_amount', sql.Float, cgstAmountFloat)
//             .input('sgst_rate', sql.Float, sgstRateFloat)
//             .input('sgst_amount', sql.Float, sgstAmountFloat)
//             .input('igst_rate', sql.Float, igstRateFloat)
//             .input('igst_amount', sql.Float, igstAmountFloat)
//             .input('total_amount', sql.Float, totalAmountFloat)
//             .input('remarks', sql.NVarChar, remarks)
//             .input('vendor_name', sql.NVarChar, vendor_name)
//             .input('vendor_address', sql.NVarChar, vendor_address)
//             .input('vendor_code', sql.VarChar, vendor_code)
//             .input('gstin_no', sql.VarChar, gstin_no)
//             .input('pan_no', sql.VarChar, pan_no)
//             .input('vehicle_no', sql.VarChar, vehicle_no)
//             .input('transporter', sql.NVarChar, transporter)
//             .input('emp_code', sql.VarChar, emp_code)
//             .input('emp_name', sql.NVarChar, emp_name)
//             .input('digitally_signed_by', sql.VarChar, digitally_signed_by)
//             .input('signature_verified', sql.Bit, signature_verified)
//             .input('signed_on', sql.DateTime, signedOnDate)
//             .input('authorised_by', sql.VarChar, authorised_by)
//             .input('prepared_by', sql.VarChar, prepared_by)
//             .query(query);

//         res.status(201).json({ message: 'Challan created successfully' });

//     } catch (err) {
//         console.error('❌ Error creating challan:', err);
//         res.status(500).json({ message: 'Failed to create challan', error: err.message });
//     }
// });

app.post('/api/challans', async (req, res) => {
    try {
        console.log('📥 Incoming challan data:', req.body);

        const {
            challan_no, challan_date, customer_id, vendor_name, vendor_address,
            vendor_code, gstin_no, pan_no, vehicle_no, transporter, emp_code,
            emp_name, material_code, material_description, hsn_code,
            pallet_count, taxable_amount, basic_amount, cgst_rate,
            cgst_amount, sgst_rate, sgst_amount, igst_rate, igst_amount,
            total_amount, remarks, digitally_signed_by, signed_on,
            authorised_by,
            prepared_by = 'System',
            signature_verified = 0,
            status = 'Open'
        } = req.body;

        // --- 1. Validation ---
        if (!challan_no || !challan_date || !customer_id) {
            return res.status(400).json({ 
                message: "Challan number, date, and entity (customer/supplier) are required." 
            });
        }

        // --- 2. Data Coercion (Convert strings to numbers/dates) ---
        const issueDate = new Date(req.body.issue_date || challan_date);
        const signedOnDate = new Date(signed_on);
        const palletCountInt = parseInt(pallet_count, 10) || 0;
        const taxableAmountFloat = parseFloat(taxable_amount) || 0;
        const basicAmountFloat = parseFloat(basic_amount) || 0;
        const cgstRateFloat = parseFloat(cgst_rate) || 0;
        const cgstAmountFloat = parseFloat(cgst_amount) || 0;
        const sgstRateFloat = parseFloat(sgst_rate) || 0;
        const sgstAmountFloat = parseFloat(sgst_amount) || 0;
        const igstRateFloat = parseFloat(igst_rate) || 0;
        const igstAmountFloat = parseFloat(igst_amount) || 0;
        const totalAmountFloat = parseFloat(total_amount) || 0;

        // --- 3. Entity Validation (Customer or Supplier) ---
        const validateEntityQuery = `
            SELECT 'customer' as entity_type, customer_id as entity_id, customer_name as entity_name 
            FROM danadb.client_master WHERE customer_id = @entity_id
            UNION
            SELECT 'supplier' as entity_type, supplier_id as entity_id, supplier_name as entity_name 
            FROM danadb.supplier_master WHERE supplier_id = @entity_id
        `;

        const pool = await sql.connect(sqlConfig);
        const entityResult = await pool.request()
            .input('entity_id', sql.Int, customer_id)
            .query(validateEntityQuery);

        if (entityResult.recordset.length === 0) {
            return res.status(400).json({ 
                message: `Entity with ID ${customer_id} does not exist in either customer or supplier tables.`,
                error_code: 'INVALID_ENTITY_ID'
            });
        }

        const entityInfo = entityResult.recordset[0];
        const isSupplier = entityInfo.entity_type === 'supplier';
        console.log(`✅ Entity validated: ${entityInfo.entity_name} (${entityInfo.entity_type})`);

        // Set appropriate IDs based on entity type
        const actualCustomerId = isSupplier ? null : customer_id;
        const actualSupplierId = isSupplier ? customer_id : null;

        // --- 4. SQL Query ---
        const query = `
            INSERT INTO danadb.challans (
                challan_no, challan_date, issue_date, status, customer_id, supplier_id,
                material_code, material_description, hsn_code, pallet_count,
                taxable_amount, basic_amount, cgst_rate, cgst_amount,
                sgst_rate, sgst_amount, igst_rate, igst_amount, total_amount,
                remarks, vendor_name, vendor_address, vendor_code, gstin_no,
                pan_no, vehicle_no, transporter, emp_code, emp_name,
                digitally_signed_by, signature_verified, signed_on,
                authorised_by, prepared_by
            )
            VALUES (
                @challan_no, @challan_date, @issue_date, @status, @customer_id, @supplier_id,
                @material_code, @material_description, @hsn_code, @pallet_count,
                @taxable_amount, @basic_amount, @cgst_rate, @cgst_amount,
                @sgst_rate, @sgst_amount, @igst_rate, @igst_amount, @total_amount,
                @remarks, @vendor_name, @vendor_address, @vendor_code, @gstin_no,
                @pan_no, @vehicle_no, @transporter, @emp_code, @emp_name,
                @digitally_signed_by, @signature_verified, @signed_on,
                @authorised_by, @prepared_by
            )
        `;

        await pool.request()
            .input('challan_no', sql.VarChar, challan_no)
            .input('challan_date', sql.DateTime, new Date(challan_date))
            .input('issue_date', sql.DateTime, issueDate)
            .input('status', sql.VarChar, status)
            .input('customer_id', sql.Int, actualCustomerId)
            .input('supplier_id', sql.Int, actualSupplierId)
            .input('material_code', sql.VarChar, material_code)
            .input('material_description', sql.NVarChar, material_description)
            .input('hsn_code', sql.VarChar, hsn_code)
            .input('pallet_count', sql.Int, palletCountInt)
            .input('taxable_amount', sql.Float, taxableAmountFloat)
            .input('basic_amount', sql.Float, basicAmountFloat)
            .input('cgst_rate', sql.Float, cgstRateFloat)
            .input('cgst_amount', sql.Float, cgstAmountFloat)
            .input('sgst_rate', sql.Float, sgstRateFloat)
            .input('sgst_amount', sql.Float, sgstAmountFloat)
            .input('igst_rate', sql.Float, igstRateFloat)
            .input('igst_amount', sql.Float, igstAmountFloat)
            .input('total_amount', sql.Float, totalAmountFloat)
            .input('remarks', sql.NVarChar, remarks)
            .input('vendor_name', sql.NVarChar, vendor_name)
            .input('vendor_address', sql.NVarChar, vendor_address)
            .input('vendor_code', sql.VarChar, vendor_code)
            .input('gstin_no', sql.VarChar, gstin_no)
            .input('pan_no', sql.VarChar, pan_no)
            .input('vehicle_no', sql.VarChar, vehicle_no)
            .input('transporter', sql.NVarChar, transporter)
            .input('emp_code', sql.VarChar, emp_code)
            .input('emp_name', sql.NVarChar, emp_name)
            .input('digitally_signed_by', sql.VarChar, digitally_signed_by)
            .input('signature_verified', sql.Bit, signature_verified)
            .input('signed_on', sql.DateTime, signedOnDate)
            .input('authorised_by', sql.VarChar, authorised_by)
            .input('prepared_by', sql.VarChar, prepared_by)
            .query(query);

        console.log(`✅ Challan created successfully for ${entityInfo.entity_type}: ${entityInfo.entity_name}`);
        res.status(201).json({ 
            message: 'Challan created successfully',
            entity_type: entityInfo.entity_type,
            entity_name: entityInfo.entity_name,
            challan_no: challan_no
        });

    } catch (err) {
        console.error('❌ Error creating challan:', err);
        
        // Handle foreign key constraint errors specifically
        if (err.number === 547) {
            if (err.message.includes('FK_Challans_Customers')) {
                return res.status(400).json({ 
                    message: `Invalid customer ID. Please check if the customer exists.`,
                    error_code: 'FOREIGN_KEY_VIOLATION_CUSTOMER'
                });
            }
            if (err.message.includes('FK_Challans_Suppliers')) {
                return res.status(400).json({ 
                    message: `Invalid supplier ID. Please check if the supplier exists.`,
                    error_code: 'FOREIGN_KEY_VIOLATION_SUPPLIER'
                });
            }
            return res.status(400).json({ 
                message: `Foreign key constraint violation. Please check your data.`,
                error_code: 'FOREIGN_KEY_VIOLATION'
            });
        }
        
        res.status(500).json({ 
            message: 'Failed to create challan', 
            error: err.message 
        });
    }
});

// Add this new route to your index.js file

// 📦 Get all pallets associated with a specific challan number
app.get('/api/pallets/:challan_no', async (req, res) => {
    const { challan_no } = req.params;

    if (!challan_no) {
        return res.status(400).json({ error: 'Challan number is required.' });
    }

    const sqlQuery = `
        SELECT 
            pallet_id,
            current_status,
            last_location,
            model,
            return_status
        FROM danadb.pallets
        WHERE challan_no = @challan_no
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'challan_no', type: sql.VarChar, value: challan_no }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ message: 'No pallets found for this challan number.' });
        }

        res.status(200).json(result.recordset);
    } catch (err) {
        console.error(`Error fetching pallets for challan ${challan_no}:`, err);
        res.status(500).json({ error: 'Database error while fetching pallets.' });
    }
});

// 📦 Get all pallets from the pallets master table
app.get('/api/pallets', async (req, res) => {
    const sqlQuery = `
        SELECT 
            p.pallet_id,
            p.current_status,
            p.last_location,
            p.customer_id,
            cm.customer_name,  -- ✅ Get customer name
            p.model,
            p.defect_remark,
            p.return_status,
            p.challan_no
        FROM danadb.pallets p
        LEFT JOIN danadb.client_master cm 
            ON p.customer_id = cm.customer_id
        ORDER BY p.pallet_id ASC;
    `;

    try {
        const result = await runQuery(sqlQuery);
        res.status(200).json(result.recordset);
    } catch (err) {
        console.error(`Error fetching pallets:`, err);
        res.status(500).json({ error: 'Database error while fetching pallets.' });
    }
});

// Add or replace this route in your index.js file

// ➕ Create a single new pallet, with duplicate checking
app.post('/api/pallets', async (req, res) => {
    const { pallet_id, model } = req.body; // Expecting a single pallet object

    if (!pallet_id || !model) {
        return res.status(400).json({ error: 'Pallet ID and model are both required.' });
    }

    try {
        // --- Step 1: Check if the pallet_id already exists ---
        const checkQuery = `SELECT pallet_id FROM danadb.pallets WHERE pallet_id = @pallet_id`;
        const checkResult = await runQuery(checkQuery, [
            { name: 'pallet_id', type: sql.VarChar, value: pallet_id }
        ]);

        if (checkResult.recordset.length > 0) {
            return res.status(409).json({ error: `Pallet with ID '${pallet_id}' already exists.` }); // 409 Conflict
        }

        // --- Step 2: If it doesn't exist, insert the new pallet ---
        const insertQuery = `
            INSERT INTO danadb.pallets (pallet_id, model, last_location, return_status)
            VALUES (@pallet_id, @model, 'DANA PLANT', 'NOT RETURNED')
        `;
        await runQuery(insertQuery, [
            { name: 'pallet_id', type: sql.VarChar, value: pallet_id },
            { name: 'model', type: sql.VarChar, value: model }
        ]);

        res.status(201).json({
            message: `Pallet '${pallet_id}' was successfully added.`
        });

    } catch (err) {
        console.error('Error adding pallet:', err);
        res.status(500).json({ error: 'Database error while adding the pallet.' });
    }
});

// 🔍 GET a single pallet by its ID
app.get('/api/pallets/:pallet_id', async (req, res) => {
    const { pallet_id } = req.params;

    const sqlQuery = `SELECT * FROM danadb.pallets WHERE pallet_id = @pallet_id`;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'pallet_id', type: sql.VarChar, value: pallet_id }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'Pallet not found.' });
        }

        res.status(200).json(result.recordset[0]);
    } catch (err) {
        console.error(`Error fetching pallet ${pallet_id}:`, err);
        res.status(500).json({ error: 'Database error while fetching pallet.' });
    }
});

// ✏️ UPDATE a pallet by its ID
app.put('/api/pallets/:pallet_id', async (req, res) => {
    const { pallet_id } = req.params;
    const { model, current_status, last_location, return_status, defect_remark } = req.body;

    if (!model) {
        return res.status(400).json({ error: 'Model is a required field.' });
    }

    const sqlQuery = `
        UPDATE danadb.pallets
        SET 
            model = @model,
            current_status = @current_status,
            last_location = @last_location,
            return_status = @return_status,
            defect_remark = @defect_remark
        WHERE pallet_id = @pallet_id
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'model', type: sql.VarChar, value: model },
            { name: 'current_status', type: sql.VarChar, value: current_status },
            { name: 'last_location', type: sql.VarChar, value: last_location },
            { name: 'return_status', type: sql.VarChar, value: return_status },
            { name: 'defect_remark', type: sql.NVarChar, value: defect_remark },
            { name: 'pallet_id', type: sql.VarChar, value: pallet_id }
        ]);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: `Pallet with ID '${pallet_id}' not found.` });
        }

        res.status(200).json({ message: `Pallet '${pallet_id}' updated successfully.` });
    } catch (err) {
        console.error(`Error updating pallet ${pallet_id}:`, err);
        res.status(500).json({ error: 'Database error while updating pallet.' });
    }
});

// ❌ DELETE a pallet by its ID
app.delete('/api/pallets/:pallet_id', async (req, res) => {
    const { pallet_id } = req.params;

    const sqlQuery = `DELETE FROM danadb.pallets WHERE pallet_id = @pallet_id`;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'pallet_id', type: sql.VarChar, value: pallet_id }
        ]);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: `Pallet with ID '${pallet_id}' not found.` });
        }

        res.status(200).json({ message: `Pallet '${pallet_id}' deleted successfully.` });
    } catch (err) {
        console.error(`Error deleting pallet ${pallet_id}:`, err);
        res.status(500).json({ error: 'Database error while deleting pallet.' });
    }
});

// 📄 Get specific open challan details by challan number
// 👉 GET /api/getopenChallanDetails/:challanNo
// ✅ Returns a challan record if it exists and has status 'Open'
app.get('/api/getopenChallanDetails/:challanNo', async (req, res) => {
    const challanNo = req.params.challanNo;

    const sqlQuery = `
        SELECT 
            challan_no,
            vendor_name, vendor_address, vendor_code, gstin_no, pan_no,
            challan_date, vehicle_no, transporter,
            emp_code, emp_name,
            material_code, material_description, hsn_code, pallet_count,
            taxable_amount, basic_amount,
            cgst_rate, cgst_amount, 
            sgst_rate, sgst_amount,
            igst_rate, igst_amount,
            total_amount, remarks,
            digitally_signed_by, signed_on, authorised_by
        FROM danadb.challans
        WHERE challan_no = @challan_no AND status = 'Open'
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'challan_no', type: sql.VarChar, value: challanNo }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'Challan not found or not open' });
        }

        const challan = result.recordset[0];
        console.log(challan,"CHALLAN>>")
        res.json({
            challan_no: challan.challan_no,
            challan_date: challan.challan_date,
            vendor_name: challan.vendor_name,
            vendor_address: challan.vendor_address,
            vendor_code: challan.vendor_code,
            gstin_no: challan.gstin_no,
            pan_no: challan.pan_no,
            vehicle_no: challan.vehicle_no,
            transporter: challan.transporter,
            emp_code: challan.emp_code,
            emp_name: challan.emp_name,
            material_code: challan.material_code,
            material_description: challan.material_description,
            hsn_code: challan.hsn_code,
            pallet_count: parseFloat(challan.pallet_count),
            taxable_amount: parseFloat(challan.taxable_amount || 0),
            basic_amount: parseFloat(challan.basic_amount || 0),
            cgst_rate: parseFloat(challan.cgst_rate || 0),
            cgst_amount: parseFloat(challan.cgst_amount || 0),
            sgst_rate: parseFloat(challan.sgst_rate || 0),
            sgst_amount: parseFloat(challan.sgst_amount || 0),
            igst_rate: parseFloat(challan.igst_rate || 0),
            igst_amount: parseFloat(challan.igst_amount || 0),
            total_amount: parseFloat(challan.total_amount || 0),
            remarks: challan.remarks || 'N/A',
            digitally_signed_by: challan.digitally_signed_by || '',
            signed_on: challan.signed_on || new Date(),
            authorised_by: challan.authorised_by || ''
        });
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 🚚 Get in-transit challans for return processing
// 👉 GET /api/challans/return
// ✅ Returns challans with status 'In-transit' sorted by challan_date DESC
app.get('/api/challans/return', async (req, res) => {
    const sqlQuery = `
        SELECT 
            challan_no,
            vendor_name,
            pallet_count,
            challan_date,
            material_code,
            material_description
        FROM danadb.challans
        WHERE status = 'In-transit'
        ORDER BY challan_date DESC
    `;

    try {
        const result = await runQuery(sqlQuery);

        const formattedResults = result.recordset.map(challan => ({
            challan_no: challan.challan_no,
            vendor_name: challan.vendor_name,
            pallet_count: parseFloat(challan.pallet_count),
            challan_date: challan.challan_date,
            material_code: challan.material_code,
            material_description: challan.material_description
        }));

        res.status(200).json(formattedResults);
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 🔄 Update challan status to 'Returned'
// 👉 PUT /api/challans/return/:challanNo
// ✅ Marks the challan as returned with return metadata
app.put('/api/challans/return/:challanNo', async (req, res) => {
    const challanNo = req.params.challanNo;
    const { actual_return_date, received_by, condition, remarks } = req.body;

    const sqlQuery = `
        UPDATE danadb.challans
        SET 
            status = 'RETURNED',
            actual_return_date = @actual_return_date,
            received_by = @received_by,
            condition_on_return = @condition,
            return_remarks = @remarks
        WHERE challan_no = @challan_no AND status = 'In-transit'
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'actual_return_date', type: sql.DateTime, value: actual_return_date },
            { name: 'received_by', type: sql.VarChar, value: received_by },
            { name: 'condition', type: sql.VarChar, value: condition },
            { name: 'remarks', type: sql.VarChar, value: remarks },
            { name: 'challan_no', type: sql.VarChar, value: challanNo }
        ]);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: 'Challan not found or not in-transit' });
        }

        res.status(200).json({ message: 'Challan status updated to Returned' });
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 📄 Get a specific challan by challan number
// 👉 GET /api/challans/:challan_no
// ✅ Returns all details for the given challan number
app.get('/api/challans/:challan_no', async (req, res) => {
    const { challan_no } = req.params;

    const sqlQuery = `
        SELECT 
            c.challan_no, 
            c.challan_date,
            c.vendor_name, 
            c.vendor_address, 
            c.vendor_code, 
            c.gstin_no, 
            c.pan_no,
            c.vehicle_no, 
            c.transporter,
            c.emp_code, 
            c.emp_name,
            c.material_code, 
            c.material_description, 
            c.hsn_code, 
            c.pallet_count,
            c.taxable_amount,
            c.basic_amount,
            c.cgst_rate,
            c.cgst_amount,
            c.sgst_rate,
            c.sgst_amount,
            c.igst_rate,
            c.igst_amount,
            c.total_amount,
            c.remarks,
            c.digitally_signed_by,
            c.signed_on,
            c.authorised_by,
            c.status
        FROM danadb.challans c
        WHERE c.challan_no = @challan_no
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'challan_no', type: sql.VarChar, value: challan_no }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'Challan not found' });
        }

        const challan = result.recordset[0];
        res.json({
            challan_no: challan.challan_no,
            challan_date: challan.challan_date,
            vendor_name: challan.vendor_name,
            vendor_address: challan.vendor_address,
            vendor_code: challan.vendor_code,
            gstin_no: challan.gstin_no,
            pan_no: challan.pan_no,
            vehicle_no: challan.vehicle_no,
            transporter: challan.transporter,
            emp_code: challan.emp_code,
            emp_name: challan.emp_name,
            material_code: challan.material_code,
            material_description: challan.material_description,
            hsn_code: challan.hsn_code,
            pallet_count: parseFloat(challan.pallet_count),
            taxable_amount: parseFloat(challan.taxable_amount || 0),
            basic_amount: parseFloat(challan.basic_amount || 0),
            cgst_rate: parseFloat(challan.cgst_rate || 0),
            cgst_amount: parseFloat(challan.cgst_amount || 0),
            sgst_rate: parseFloat(challan.sgst_rate || 0),
            sgst_amount: parseFloat(challan.sgst_amount || 0),
            igst_rate: parseFloat(challan.igst_rate || 0),
            igst_amount: parseFloat(challan.igst_amount || 0),
            total_amount: parseFloat(challan.total_amount || 0),
            remarks: challan.remarks || 'N/A',
            digitally_signed_by: challan.digitally_signed_by || '',
            signed_on: challan.signed_on || new Date(),
            authorised_by: challan.authorised_by || '',
            status: challan.status || 'Unknown'
        });
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 🔁 Update challan status
// 👉 PUT /api/challans/:challan_no/status
// ✅ Updates the status field of a challan to one of: 'Open', 'In Transit', or 'Closed'
app.put('/api/challans/:challan_no/status', async (req, res) => {
    const { challan_no } = req.params;
    const { status } = req.body;

    if (!['Open', 'In Transit', 'Closed'].includes(status)) {
        return res.status(400).json({ error: 'Invalid status value' });
    }

    const sqlQuery = `
        UPDATE danadb.challans
        SET status = @status
        WHERE challan_no = @challan_no
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'status', type: sql.VarChar, value: status },
            { name: 'challan_no', type: sql.VarChar, value: challan_no }
        ]);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: 'Challan not found' });
        }

        res.json({ message: 'Challan status updated successfully' });
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 📋 Get all possible challan status options
// 👉 GET /api/challans/status-options
// ✅ Returns static list of filter options for challan status
app.get('/api/challans/status-options', (req, res) => {
    res.json(['All', 'Open', 'In Transit', 'Closed']);
});

// 👤 Get unique vendor names (clients) for filtering challans
// 👉 GET /api/challans/clients
// ✅ Returns distinct vendor_name values used as client filter options
app.get('/api/challans/clients', async (req, res) => {
    const sqlQuery = `
        SELECT DISTINCT vendor_name AS client 
        FROM danadb.challans
        ORDER BY vendor_name
    `;

    try {
        const result = await runQuery(sqlQuery);
        const clients = result.recordset.map(row => row.client);
        res.json(['All', ...clients]);
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 🔍 Search challans with filters
// 👉 GET /api/challans/search?searchTerm=&client=All&status=All
// ✅ Allows filtering by vendor name, challan number, material code, client, and status
app.get('/api/challans/search', async (req, res) => {
    const { searchTerm = '', client = 'All', status = 'All' } = req.query;

    let sqlQuery = `
        SELECT 
            vendor_name AS client, 
            CONVERT(VARCHAR, challan_date, 103) AS date, 
            material_code AS materialCode, 
            challan_no AS challanId, 
            status 
        FROM danadb.challans
        WHERE 1=1
    `;

    const params = [];

    if (searchTerm) {
        sqlQuery += ` AND (vendor_name LIKE @searchTerm OR material_code LIKE @searchTerm OR challan_no LIKE @searchTerm)`;
        params.push({ name: 'searchTerm', type: sql.VarChar, value: `%${searchTerm}%` });
    }

    if (client !== 'All') {
        sqlQuery += ` AND vendor_name = @client`;
        params.push({ name: 'client', type: sql.VarChar, value: client });
    }

    if (status !== 'All') {
        sqlQuery += ` AND status = @status`;
        params.push({ name: 'status', type: sql.VarChar, value: status });
    }

    try {
        const result = await runQuery(sqlQuery, params);
        res.json(result.recordset);
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 🏢 Get all suppliers
// 👉 GET /api/suppliers
// ✅ Fetches supplier_id, name, contact, email, and address from supplier_master
app.get('/api/suppliers', async (req, res) => {
    const sqlQuery = `
        SELECT 
            supplier_id, 
            supplier_name, 
            contact_number, 
            email, 
            address,
            cgst_percent,
            igst_percent,
            sgst_percent
        FROM danadb.supplier_master
        ORDER BY supplier_name ASC
    `;

    try {
        const result = await runQuery(sqlQuery);
        console.log('Fetched suppliers:', result.recordset); // Debug log
        res.json(result.recordset);
    } catch (err) {
        console.error('Error fetching suppliers:', err);
        res.status(500).json({ error: 'Error fetching suppliers' });
    }
});

// 🔍 Get single supplier by ID
// 👉 GET /api/suppliers/:id
// ✅ Fetches a supplier's basic details from supplier_master by supplier_id
app.get('/api/suppliers/:id', async (req, res) => {
    const { id } = req.params;

    const sqlQuery = `
        SELECT 
            supplier_id, 
            supplier_name, 
            contact_number, 
            email, 
            address,
            cgst_percent,
            igst_percent,
            sgst_percent

        FROM danadb.supplier_master 
        WHERE supplier_id = @id
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'id', type: sql.Int, value: parseInt(id) }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'Supplier not found' });
        }

        res.json(result.recordset[0]);
    } catch (err) {
        console.error('Error fetching supplier:', err);
        res.status(500).json({ error: 'Error fetching supplier' });
    }
});

// ➕ Create new supplier
// 👉 POST /api/add/suppliers
// ✅ Adds a new supplier to danadb.supplier_master after validating input
app.post('/api/add/suppliers', async (req, res) => {
    const { supplier_name, contact_number, email, address, cgst_percent,  igst_percent, sgst_percent } = req.body;

    // Basic validation
    if (!supplier_name || !contact_number || !email || !address) {
        return res.status(400).json({ error: 'All fields are required' });
    }
    if (typeof supplier_name !== 'string' || supplier_name.length > 255) {
        return res.status(400).json({ error: 'Invalid supplier name' });
    }
    if (typeof contact_number !== 'string' || contact_number.length > 20) {
        return res.status(400).json({ error: 'Invalid contact number' });
    }
    if (typeof email !== 'string' || email.length > 255 || !email.includes('@')) {
        return res.status(400).json({ error: 'Invalid email' });
    }
    if (typeof address !== 'string') {
        return res.status(400).json({ error: 'Invalid address' });
    }

      const validateGstPercent = (value, fieldName) => {
        if (value !== null && value !== undefined) {
            const numValue = parseFloat(value);
            if (isNaN(numValue) || numValue < 0 || numValue > 100) {
                throw new Error(`${fieldName} must be a number between 0 and 100`);
            }
            return numValue;
        }
        return 0; // Default value
    };
     const validCgst = validateGstPercent(cgst_percent, 'CGST percentage');
        const validIgst = validateGstPercent(igst_percent, 'IGST percentage');
        const validSgst = validateGstPercent(sgst_percent, 'SGST percentage');



 const sqlQuery = `
            INSERT INTO danadb.supplier_master (
                supplier_name, 
                contact_number, 
                email, 
                address,
                cgst_percent,
                igst_percent,
                sgst_percent
            )
            VALUES (
                @supplier_name, 
                @contact_number, 
                @email, 
                @address,
                @cgst_percent,
                @igst_percent,
                @sgst_percent
            );
            SELECT SCOPE_IDENTITY() AS supplier_id;
        `;

    try {
          const result = await runQuery(sqlQuery, [
            { name: 'supplier_name', type: sql.VarChar, value: supplier_name },
            { name: 'contact_number', type: sql.VarChar, value: contact_number },
            { name: 'email', type: sql.VarChar, value: email },
            { name: 'address', type: sql.VarChar, value: address },
            { name: 'cgst_percent', type: sql.Decimal(5, 2), value: validCgst },
            { name: 'igst_percent', type: sql.Decimal(5, 2), value: validIgst },
            { name: 'sgst_percent', type: sql.Decimal(5, 2), value: validSgst }
        ]);

        const supplier_id = result.recordset[0].supplier_id;

        res.status(201).json({
            supplier_id,
            supplier_name,
            contact_number,
            email,
            address,
            cgst_percent: validCgst,
            igst_percent: validIgst,
            sgst_percent: validSgst
        });
    } catch (err) {
       console.error('Error creating supplier:', {
            message: err.message,
            code: err.code,
            number: err.number
        });

        if (err.message.includes('percentage')) {
            return res.status(400).json({ error: err.message });
        }

        if (
            err.originalError &&
            err.originalError.info &&
            err.originalError.info.message &&
            err.originalError.info.message.includes('duplicate')
        ) {
            return res.status(400).json({ error: 'Email already exists' });
        }

        return res.status(500).json({ error: 'Error creating supplier', details: err.message });

    }
});

// ✏️ Update supplier
// 👉 PUT /api/suppliers/:id
// ✅ Updates the specified supplier with new data
app.put('/api/suppliers/:id', async (req, res) => {
    const { id } = req.params;
    const { 
        supplier_name, 
        contact_number, 
        email, 
        address,
        cgst_percent,
        igst_percent,
        sgst_percent
    } = req.body;

    // Input validation
    if (!supplier_name || !contact_number || !email || !address) {
        return res.status(400).json({ error: 'supplier_name, contact_number, email, and address are required' });
    }

    // GST percentage validation
    const validateGstPercent = (value, fieldName) => {
        if (value !== null && value !== undefined) {
            const numValue = parseFloat(value);
            if (isNaN(numValue) || numValue < 0 || numValue > 100) {
                throw new Error(`${fieldName} must be a number between 0 and 100`);
            }
            return numValue;
        }
        return 0; // Default value
    };

    try {
        const validCgst = validateGstPercent(cgst_percent, 'CGST percentage');
        const validIgst = validateGstPercent(igst_percent, 'IGST percentage');
        const validSgst = validateGstPercent(sgst_percent, 'SGST percentage');

        const sqlQuery = `
            UPDATE danadb.supplier_master
            SET 
                supplier_name = @supplier_name,
                contact_number = @contact_number,
                email = @email,
                address = @address,
                cgst_percent = @cgst_percent,
                igst_percent = @igst_percent,
                sgst_percent = @sgst_percent
            WHERE supplier_id = @supplier_id
        `;

        const result = await runQuery(sqlQuery, [
            { name: 'supplier_name', type: sql.VarChar, value: supplier_name },
            { name: 'contact_number', type: sql.VarChar, value: contact_number },
            { name: 'email', type: sql.VarChar, value: email },
            { name: 'address', type: sql.VarChar, value: address },
            { name: 'cgst_percent', type: sql.Decimal(5, 2), value: validCgst },
            { name: 'igst_percent', type: sql.Decimal(5, 2), value: validIgst },
            { name: 'sgst_percent', type: sql.Decimal(5, 2), value: validSgst },
            { name: 'supplier_id', type: sql.Int, value: parseInt(id) }
        ]);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: 'Supplier not found' });
        }

        res.json({
            supplier_id: id,
            supplier_name,
            contact_number,
            email,
            address,
            cgst_percent: validCgst,
            igst_percent: validIgst,
            sgst_percent: validSgst
        });
    } catch (err) {
        console.error('Error updating supplier:', err);
        
        if (err.message.includes('percentage')) {
            return res.status(400).json({ error: err.message });
        }
        
        res.status(500).json({ error: 'Error updating supplier', details: err.message });
    }
});

// 🗑️ Delete supplier by ID
// 👉 DELETE /api/suppliers/:id
// ✅ Removes supplier from danadb.supplier_master if it exists
app.delete('/api/suppliers/:id', async (req, res) => {
    const { id } = req.params;

    const sqlQuery = `
        DELETE FROM danadb.supplier_master 
        WHERE supplier_id = @supplier_id
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'supplier_id', type: sql.Int, value: parseInt(id) }
        ]);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ error: 'Supplier not found' });
        }

        res.status(204).send(); // No Content
    } catch (err) {
        console.error('Error deleting supplier:', err);
        res.status(500).json({ error: 'Error deleting supplier', details: err.message });
    }
});

// App Specific Challans

// 🔐 Login with user credentials and device MAC address validation
app.post("/auth/Login", async (req, res) => {
    const { user_name, password, mac_address } = req.body;
    console.log("Inside Login", req.body)

    if (!user_name || !password || !mac_address) {
        return res.status(400).json({ error: "Username, password, and MAC address are required" });
    }

    try {
        // Step 1: Validate user credentials
        const userQuery = `
            SELECT user_id, RTRIM(emp_id) as emp_id, user_name, password, role, first_name, last_name
            FROM danadb.users
            WHERE user_name = @user_name
        `;
        const userResult = await runQuery(userQuery, [
            { name: "user_name", type: sql.VarChar, value: user_name },
        ]);

        const user = userResult?.recordset?.[0];

        if (!user) {
            console.warn(`Login attempt failed: user '${user_name}' not found.`);
            return res.status(401).json({ error: "Invalid credentials" });
        }

        const isPasswordMatch = await bcrypt.compare(password, user.password);
        if (!isPasswordMatch) {
            console.warn(`Login failed: password mismatch for '${user_name}'`);
            return res.status(401).json({ error: "Invalid credentials" });
        }
        // ... after the password check is successful

        // Step 2: If credentials are correct, validate the device's MAC address
        const deviceQuery = `
    SELECT status FROM danadb.device_management
    WHERE mac_address = @mac_address
`;
        const deviceResult = await runQuery(deviceQuery, [
            { name: "mac_address", type: sql.NVarChar, value: mac_address }
        ]);

        // ADD THESE TWO LINES TO DEBUG
        console.log('--- Device Query Result ---:', JSON.stringify(deviceResult, null, 2));
        const device = deviceResult?.recordset?.[0];
        console.log('--- Parsed Device Variable ---:', device);


        // This is the original check that is likely failing
        if (!device || device.status !== 'Active') {
            console.warn(`Login blocked for user '${user_name}': Device with MAC ${mac_address} is not authorized or not active.`);
            return res.status(403).json({ error: "This device is not authorized to access the system." });
        }

        // ... rest of the function
        // If both checks pass, set the session and complete the login
        req.session.user = {
            user_id: user.user_id,
            user_name: user.user_name,
            role: user.role,
            first_name: user.first_name,
        };

        return res.status(200).json({
            message: "Login successful",
            user: req.session.user
        });

    } catch (err) {
        console.error("Login error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// 🙋‍♂️ Get all first names from users
// 👉 GET /api/firstNames
// ✅ Returns array of all first_name values from danadb.users
app.get('/api/firstNames', async (req, res) => {
    const sqlQuery = `SELECT first_name FROM danadb.users`;

    try {
        const result = await runQuery(sqlQuery);
        const firstNames = result.recordset.map(row => row.first_name);
        res.status(200).json({ firstNames });
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 📦 Get basic challan details with Open status (for Dispatch page)
// 👉 GET /api/challans-dispatch
// ✅ Returns vendor name, challan number, and pallet count where status is 'Open'

app.get('/api/challans-dispatch', async (req, res) => {
    const sqlQuery = `
        SELECT 
            vendor_name,
            challan_no,
            pallet_count,
            customer_id
        FROM danadb.challans
        WHERE status = 'Open'
        ORDER BY challan_id
    `;

    try {
        const result = await runQuery(sqlQuery);

        if (!result.recordset || result.recordset.length === 0) {
            return res.status(404).json({ error: 'Challan not found' });
        }

        res.status(200).json(result.recordset);
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});


// 📄 Get open challan details by challan number
// 👉 GET /api/getopenChallanDetails/:challanNo
// ✅ Returns structured challan details if status is 'Open'
app.get('/api/getopenChallanDetails/:challanNo', async (req, res) => {
    const challanNo = req.params.challanNo;

    const sqlQuery = `
        SELECT 
            challan_no,
            vendor_name, vendor_address, vendor_code, gstin_no, pan_no,
            challan_date, issue_date, vehicle_no, transporter,
            emp_code, emp_name,
            material_code, material_description, hsn_code, pallet_count,
            expected_return_date
        FROM danadb.challans
        WHERE challan_no = @challan_no AND status = 'Open'
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'challan_no', type: sql.VarChar, value: challanNo }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'Challan not found or not open' });
        }

        const challan = result.recordset[0];

        res.json({
            challan_no: challan.challan_no,
            vendor: {
                name: challan.vendor_name,
                address: challan.vendor_address,
                code: challan.vendor_code,
                gstin: challan.gstin_no,
                pan: challan.pan_no
            },
            challan_info: {
                date: challan.challan_date,
                issue_date: challan.issue_date,
                vehicle_no: challan.vehicle_no,
                transporter: challan.transporter
            },
            employee: {
                code: challan.emp_code,
                name: challan.emp_name
            },
            material: {
                code: challan.material_code,
                description: challan.material_description,
                hsn_code: challan.hsn_code?.toString() || '',
                pallet_count: challan.pallet_count?.toString() || '0'
            },
            expected_return_date: challan.expected_return_date || 'N/A'
        });
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 🚚 Get basic challan details with In-transit status
// 👉 GET /api/challans/return
// ✅ Returns challan_no, vendor_name, pallet_count
app.get('/api/challans/return', async (req, res) => {
    const sqlQuery = `
        SELECT 
            vendor_name,
            challan_no,
            pallet_count
        FROM danadb.challans
        WHERE status = 'In-transit'
        ORDER BY challan_id
    `;

    try {
        const result = await runQuery(sqlQuery);
        res.status(200).json(result.recordset);
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// 📦 Get in-transit challan details by challan number
// 👉 GET /api/getin-transitChallanDetails/:challanNo
// ✅ Returns structured challan details if status is 'In-transit'
app.get('/api/getin-transitChallanDetails/:challanNo', async (req, res) => {
    const challanNo = req.params.challanNo;

    const sqlQuery = `
        SELECT 
            challan_no,
            vendor_name, vendor_address, vendor_code, gstin_no, pan_no,
            challan_date, issue_date, vehicle_no, transporter,
            emp_code, emp_name,
            material_code, material_description, hsn_code, pallet_count,
            expected_return_date
        FROM danadb.challans
        WHERE challan_no = @challan_no AND status = 'In-transit'
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'challan_no', type: sql.VarChar, value: challanNo }
        ]);

        if (result.recordset.length === 0) {
            return res.status(404).json({ error: 'Challan not found or not in-transit' });
        }

        const challan = result.recordset[0];
        res.json({
            challan_no: challan.challan_no,
            vendor: {
                name: challan.vendor_name,
                address: challan.vendor_address,
                code: challan.vendor_code,
                gstin: challan.gstin_no,
                pan: challan.pan_no
            },
            challan_info: {
                date: challan.challan_date,
                issue_date: challan.issue_date,
                vehicle_no: challan.vehicle_no,
                transporter: challan.transporter
            },
            employee: {
                code: challan.emp_code,
                name: challan.emp_name
            },
            material: {
                code: challan.material_code,
                description: challan.material_description,
                hsn_code: challan.hsn_code?.toString() || '',
                pallet_count: challan.pallet_count?.toString() || '0'
            },
            expected_return_date: challan.expected_return_date || 'N/A'
        });
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// ✅ Assigns existing pallets to a challan, with validation
app.post('/api/challans/:challanNo/assign-pallets', async (req, res) => {
    const { challanNo } = req.params;
    const { pallets } = req.body;

    if (!pallets || !Array.isArray(pallets) || pallets.length === 0) {
        return res.status(400).json({ message: "Pallet data is required." });
    }

    const transaction = new sql.Transaction(dbPool);
    try {
        await transaction.begin();

        for (const pallet of pallets) {
            const { pallet_id, customer_id, last_location } = pallet;

            // 🔧 FIX: Validate pallet_id exists before processing
            if (!pallet_id) {
                throw new Error('Pallet ID is required for each pallet.');
            }

            // 🔧 FIX: Remove spaces to match return endpoint behavior
            const cleaned_pallet_id = pallet_id.toString().replace(/\s/g, '');

            // Step 1: Check if pallet exists and if it's already assigned
            const checkQuery = `SELECT challan_no FROM danadb.pallets WHERE pallet_id = @pallet_id`;
            const checkRequest = new sql.Request(transaction);
            checkRequest.input('pallet_id', sql.NVarChar, cleaned_pallet_id);
            const result = await checkRequest.query(checkQuery);

            // Step 2: Validate the pallet's status
            if (result.recordset.length === 0) {
                // Error if pallet does not exist
                throw new Error(`Pallet with ID '${cleaned_pallet_id}' does not exist in the database.`);
            }

            if (result.recordset[0].challan_no !== null) {
                // Error if pallet is already assigned to a challan
                throw new Error(`Pallet with ID '${cleaned_pallet_id}' is already assigned to challan '${result.recordset[0].challan_no}'.`);
            }

            // Step 3: If validation passes, update the pallet.
            // Note: current_status and return_status are now set to NULL.
            const updateQuery = `
                UPDATE danadb.pallets 
                SET 
                    challan_no = @challanNo, 
                    customer_id = @customer_id, 
                    last_location = @last_location, 
                    current_status = NULL,
                    return_status = NULL
                WHERE pallet_id = @pallet_id
            `;
            const updateRequest = new sql.Request(transaction);
            updateRequest.input('pallet_id', sql.NVarChar, cleaned_pallet_id);
            updateRequest.input('challanNo', sql.NVarChar, challanNo);
            updateRequest.input('customer_id', sql.Int, customer_id);
            updateRequest.input('last_location', sql.NVarChar, last_location);
            await updateRequest.query(updateQuery);
        }

        // If all pallets are validated and updated, commit the transaction
        await transaction.commit();
        res.status(200).json({ message: 'Pallets assigned successfully' });

    } catch (err) {
        // If any error occurs, roll back the entire transaction
        await transaction.rollback();
        console.error('Error assigning pallets:', err);
        res.status(500).json({
            message: 'Error assigning pallets',
            error: err.message || err.toString()
        });
    }
});

// 🚚 Dispatch a challan: Get customer name, update pallets location/status, and set challan status
app.post('/api/challans/:challanNo/dispatch', async (req, res) => {
    const { challanNo } = req.params;

    const transaction = new sql.Transaction(dbPool);
    try {
        await transaction.begin();

        // 1. Get customer_id from the challan
        const getChallanQuery = `SELECT customer_id FROM danadb.challans WHERE challan_no = @challanNo`;
        const challanRequest = new sql.Request(transaction);
        challanRequest.input('challanNo', sql.NVarChar, challanNo);
        const challanResult = await challanRequest.query(getChallanQuery);

        if (challanResult.recordset.length === 0) {
            await transaction.rollback();
            return res.status(404).json({ message: 'Challan not found.' });
        }
        const customerId = challanResult.recordset[0].customer_id;

        // 2. Get customer_name from client_master using the customer_id
        const getClientQuery = `SELECT customer_name FROM danadb.client_master WHERE customer_id = @customerId`;
        const clientRequest = new sql.Request(transaction);
        clientRequest.input('customerId', sql.VarChar, customerId);
        const clientResult = await clientRequest.query(getClientQuery);

        if (clientResult.recordset.length === 0) {
            await transaction.rollback();
            return res.status(404).json({ message: `Customer with ID ${customerId} not found in client_master.` });
        }
        const customerName = clientResult.recordset[0].customer_name;

        // 3. Update last_location and return_status for all pallets linked to this challan
        const updatePalletsQuery = `
            UPDATE danadb.pallets
            SET 
                last_location = @last_location,
                return_status = 'NOT RETURNED'
            WHERE challan_no = @challanNo;
        `;
        const palletsRequest = new sql.Request(transaction);
        palletsRequest.input('last_location', sql.NVarChar, customerName);
        palletsRequest.input('challanNo', sql.NVarChar, challanNo);
        await palletsRequest.query(updatePalletsQuery);

        // 4. Update only the challan status to 'In-transit'
        const updateChallanQuery = `
            UPDATE danadb.challans
            SET status = 'In-transit'
            WHERE challan_no = @challanNo AND status = 'Open';
        `;
        const updateChallanRequest = new sql.Request(transaction);
        updateChallanRequest.input('challanNo', sql.NVarChar, challanNo);
        const updateResult = await updateChallanRequest.query(updateChallanQuery);

        if (updateResult.rowsAffected[0] === 0) {
            await transaction.rollback();
            return res.status(404).json({ message: 'Challan not found or its status was not "Open".' });
        }

        // If all queries were successful, commit the transaction
        await transaction.commit();
        res.status(200).json({ message: `Challan ${challanNo} has been dispatched successfully.` });

    } catch (err) {
        // If any error occurs, automatically roll back all changes
        await transaction.rollback();
        console.error('Error dispatching challan:', err);
        res.status(500).json({
            message: 'Error dispatching challan',
            error: err.message || err.toString()
        });
    }
});


// 🧾 Get all OPEN receipts data
app.get('/api/receipts', async (req, res) => {
    const sqlQuery = `
        SELECT 
            vehicle_no,
            returned_pallets,
            not_returned_pallets,
            total_pallets,
            date,
            timestamp,
            status
        FROM danadb.receipts
        WHERE status = 'Open'
        ORDER BY date DESC, timestamp DESC;
    `;

    try {
        const result = await runQuery(sqlQuery);
        res.status(200).json(result.recordset);
    } catch (err) {
        console.error('Error fetching open receipts:', err);
        res.status(500).json({
            message: 'Error fetching open receipts data',
            error: err.message || err.toString()
        });
    }
});

// 🔍 Search OPEN receipts by vehicle number
app.get('/api/receipts/search/:vehicleNo', async (req, res) => {
    const { vehicleNo } = req.params;

    const sqlQuery = `
        SELECT 
            vehicle_no,
            returned_pallets,
            not_returned_pallets,
            total_pallets,
            date,
            timestamp,
            status
        FROM danadb.receipts
        WHERE vehicle_no LIKE @searchTerm AND status = 'Open'
        ORDER BY date DESC, timestamp DESC;
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'searchTerm', type: sql.NVarChar, value: `%${vehicleNo}%` }
        ]);

        res.status(200).json(result.recordset);
    } catch (err) {
        console.error('Error searching open receipts:', err);
        res.status(500).json({
            message: 'Error searching open receipts data',
            error: err.message || err.toString()
        });
    }
});

// 📪 Close all receipts for a specific vehicle number
app.put('/api/receipts/close/:vehicleNo', async (req, res) => {
    const { vehicleNo } = req.params;

    const sqlQuery = `
        UPDATE danadb.receipts
        SET status = 'Closed'
        WHERE vehicle_no = @vehicleNo AND status = 'Open';
    `;

    try {
        const result = await runQuery(sqlQuery, [
            { name: 'vehicleNo', type: sql.NVarChar, value: vehicleNo }
        ]);

        // Check if any rows were actually updated
        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ message: `No open receipts found for vehicle number '${vehicleNo}'.` });
        }

        res.status(200).json({
            message: `Successfully closed ${result.rowsAffected[0]} receipt(s) for vehicle number '${vehicleNo}'.`
        });

    } catch (err) {
        console.error('Error closing receipts:', err);
        res.status(500).json({
            message: 'Error closing receipts',
            error: err.message || err.toString()
        });
    }
});

// ➡️ Process pallet returns (FIXED: Added challan status validation)
app.post('/api/pallets/process-return', async (req, res) => {
    const {
        vehicle_no,
        pallets,
        returned_pallets,
        not_returned_pallets,
        total_pallets
    } = req.body;

    // --- Basic Input Validation ---
    if (!vehicle_no || !pallets || !Array.isArray(pallets) || pallets.length === 0) {
        return res.status(400).json({ message: "Vehicle number and a non-empty pallets array are required." });
    }

    const transaction = new sql.Transaction(dbPool);
    try {
        await transaction.begin();

        // --- Step 1: Establish the expected challan_no from the first pallet ---
        const firstPalletId = pallets[0].pallet_id.replace(/\s/g, '');
        const getChallanNoQuery = `SELECT challan_no FROM danadb.pallets WHERE pallet_id = @pallet_id`;
        let challanNoRequest = new sql.Request(transaction);
        challanNoRequest.input('pallet_id', sql.NVarChar, firstPalletId);
        let challanNoResult = await challanNoRequest.query(getChallanNoQuery);

        if (challanNoResult.recordset.length === 0 || !challanNoResult.recordset[0].challan_no) {
            throw new Error(`Pallet with ID '${firstPalletId}' does not exist or is not assigned to a challan.`);
        }
        const expected_challan_no = challanNoResult.recordset[0].challan_no;

        // --- Step 2: CRITICAL VALIDATION - Check the challan's current status ---
        const getChallanStatusQuery = `SELECT status FROM danadb.challans WHERE challan_no = @challan_no`;
        const statusRequest = new sql.Request(transaction);
        statusRequest.input('challan_no', sql.NVarChar, expected_challan_no);
        const statusResult = await statusRequest.query(getChallanStatusQuery);
        const challanStatus = statusResult.recordset[0]?.status;

        if (challanStatus !== 'In-transit' && challanStatus !== 'Partially-closed') {
            throw new Error(`Return failed. Challan '${expected_challan_no}' is already '${challanStatus}' and cannot be processed for returns.`);
        }

        // --- Step 3: Verify all pallets in the request belong to the same challan ---
        for (const pallet of pallets) {
            // (This validation remains from the previous version)
            const palId = pallet.pallet_id.replace(/\s/g, '');
            const checkQuery = `SELECT challan_no FROM danadb.pallets WHERE pallet_id = @pallet_id`;
            const checkRequest = new sql.Request(transaction);
            checkRequest.input('pallet_id', sql.NVarChar, palId);
            const checkResult = await checkRequest.query(checkQuery);
            const current_challan_no = checkResult.recordset[0]?.challan_no;

            if (current_challan_no !== expected_challan_no) {
                throw new Error(`Error: Pallet '${palId}' belongs to challan '${current_challan_no}', but you are processing a return for challan '${expected_challan_no}'.`);
            }
        }

        // --- The rest of the logic remains the same ---

        // Update the status of pallets provided in the request
        const providedPalletIds = [];
        for (const pallet of pallets) {
            const { pallet_id, current_status, return_status } = pallet;
            const cleaned_pallet_id = pallet_id.replace(/\s/g, '');
            providedPalletIds.push(cleaned_pallet_id);

            const updatePalletQuery = `
                UPDATE danadb.pallets 
                SET 
                    current_status = @current_status, 
                    return_status = @return_status,
                    last_location = 'DANA PLANT'
                WHERE pallet_id = @pallet_id;
            `;
            const updateRequest = new sql.Request(transaction);
            updateRequest.input('current_status', sql.NVarChar, current_status);
            updateRequest.input('return_status', sql.NVarChar, return_status);
            updateRequest.input('pallet_id', sql.NVarChar, cleaned_pallet_id);
            await updateRequest.query(updatePalletQuery);
        }

        // Count how many pallets are STILL on the challan
        const notInParams = providedPalletIds.map((id, i) => `@pallet_id_${i}`).join(',');
        const countRemainingQuery = `
            SELECT COUNT(*) as remainingCount 
            FROM danadb.pallets 
            WHERE challan_no = @challan_no AND pallet_id NOT IN (${notInParams});
        `;
        const countRequest = new sql.Request(transaction);
        countRequest.input('challan_no', sql.NVarChar, expected_challan_no);
        providedPalletIds.forEach((id, i) => {
            countRequest.input(`pallet_id_${i}`, sql.NVarChar, id);
        });
        const countResult = await countRequest.query(countRemainingQuery);

        res.status(200).json({
            remainingPallets: countResult.recordset[0].remainingCount,
            providedPallets: providedPalletIds
        });

    } catch (err) {
        // If any error occurs, roll back the entire transaction
        await transaction.rollback();
        console.error('Error processing pallet returns:', err);
        res.status(500).json({
            message: 'Error processing pallet returns',
            error: err.message || err.toString()
        });
    }
});
