require("dotenv").config();

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const swaggerUi = require("swagger-ui-express");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_ALLOWED_ORIGINS = [
  "https://sia101-cms-finance-frontend.vercel.app",
  "http://localhost:3000",
  "http://127.0.0.1:5500",
];
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "";
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/idsc_finance";
const DEFAULT_STUDENT_ID = process.env.DEFAULT_STUDENT_ID || "STU-001";
const AUTH_SECRET = process.env.AUTH_SECRET || process.env.JWT_SECRET || "change-this-dev-secret";
const DEFAULT_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "admin@idsc.edu.ph").toLowerCase().trim();
const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Admin123!";
const PUBLIC_DIR = path.join(__dirname, "public");
const UPLOAD_DIR = path.join(__dirname, "uploads");

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
];

const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: function (req, file, cb) {
    if (!ALLOWED_MIME.includes(file.mimetype)) {
      return cb(new Error("Only PNG, JPEG, WebP, or PDF files are allowed."));
    }
    cb(null, true);
  },
});

/* ---------- Money Helpers (Integer Centavos) ---------- */
function toCentavos(pesoValue) {
  return Math.round(Number(pesoValue) * 100);
}

function toPeso(centavos) {
  return Math.round(Number(centavos)) / 100;
}

function parsePesoInput(value) {
  const raw = String(value === undefined || value === null ? "" : value).replace(/,/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return toCentavos(num);
}

/* ---------- Auth Helpers (scrypt + HMAC-SHA256 Token) ---------- */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return salt + ":" + derived;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(String(password), salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(str) {
  const normalized = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64").toString("utf8");
}

function signToken(payloadObj) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const data = header + "." + payload;
  const sig = crypto
    .createHmac("sha256", AUTH_SECRET)
    .update(data)
    .digest();
  return data + "." + base64UrlEncode(sig);
}

function verifyToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const data = header + "." + payload;
  const expectedSig = base64UrlEncode(
    crypto.createHmac("sha256", AUTH_SECRET).update(data).digest()
  );
  const a = Buffer.from(signature);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(payload));
    if (!parsed.exp || Date.now() > Number(parsed.exp)) {
      return null;
    }
    return parsed;
  } catch (err) {
    return null;
  }
}

/* ---------- Mongoose Schemas & Models ---------- */
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["admin", "cashier", "student"],
      default: "admin",
    },
  },
  { timestamps: true }
);

const feeItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    amountCents: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const dueItemSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true },
    date: { type: String, required: true, trim: true },
    amountCents: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const financeAccountSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true, unique: true, index: true, trim: true },
    studentName: { type: String, required: true, trim: true },
    program: { type: String, default: "BSIT", trim: true },
    term: { type: String, required: true, trim: true },
    fees: { type: [feeItemSchema], default: [] },
    due: { type: [dueItemSchema], default: [] },
  },
  { timestamps: true }
);

const paymentSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true, index: true, trim: true },
    date: { type: String, required: true, trim: true },
    ref: { type: String, required: true, trim: true },
    desc: { type: String, required: true, trim: true },
    method: { type: String, required: true, trim: true },
    amountCents: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ["Paid", "Pending", "Rejected"],
      default: "Pending",
    },
    remarks: { type: String, default: "", trim: true },
    receiptFile: { type: String, default: "" },
    receiptOriginalName: { type: String, default: "" },
  },
  { timestamps: true }
);

const User = mongoose.model("User", userSchema);
const FinanceAccount = mongoose.model("FinanceAccount", financeAccountSchema);
const Payment = mongoose.model("Payment", paymentSchema);

/* ---------- Seed Initial Admin & Sample Student Data ---------- */
async function seedIfEmpty(studentId) {
  const existingStaff = await User.countDocuments({ role: { $in: ["admin", "cashier"] } });
  if (existingStaff === 0) {
    await User.create({
      name: "Finance Administrator",
      email: DEFAULT_ADMIN_EMAIL,
      passwordHash: hashPassword(DEFAULT_ADMIN_PASSWORD),
      role: "admin",
    });
  }

  const existingAccount = await FinanceAccount.findOne({ studentId });
  if (!existingAccount) {
    await FinanceAccount.create({
      studentId,
      studentName: "Juan Dela Cruz",
      program: "BSIT",
      term: "1st Semester · A.Y. 2026-2027",
      fees: [
        { name: "Tuition", amountCents: toCentavos(30000) },
        { name: "Laboratory", amountCents: toCentavos(6000) },
        { name: "Library", amountCents: toCentavos(1500) },
        { name: "Miscellaneous", amountCents: toCentavos(7500) },
      ],
      due: [
        { label: "3rd installment", date: "2026-12-15", amountCents: toCentavos(7500) },
        { label: "Final installment", date: "2027-01-15", amountCents: toCentavos(5000) },
      ],
    });
  }

  const existingPayments = await Payment.countDocuments({ studentId });
  if (existingPayments === 0) {
    await Payment.insertMany([
      {
        studentId,
        date: "2026-06-10",
        ref: "GC-100231",
        desc: "Down payment",
        method: "GCash",
        amountCents: toCentavos(15000),
        status: "Paid",
      },
      {
        studentId,
        date: "2026-08-05",
        ref: "BT-558120",
        desc: "1st installment",
        method: "Bank transfer",
        amountCents: toCentavos(10000),
        status: "Paid",
      },
      {
        studentId,
        date: "2026-09-12",
        ref: "OR-004417",
        desc: "2nd installment",
        method: "Over the counter",
        amountCents: toCentavos(7500),
        status: "Paid",
      },
    ]);
  }
}

function formatAccountSummary(account, payments = []) {
  const totalFeesCents = (account.fees || []).reduce(function (sum, f) {
    return sum + Number(f.amountCents || 0);
  }, 0);
  const paidCents = payments
    .filter(function (p) {
      return p.status === "Paid";
    })
    .reduce(function (sum, p) {
      return sum + Number(p.amountCents || 0);
    }, 0);
  const pendingCents = payments
    .filter(function (p) {
      return p.status === "Pending";
    })
    .reduce(function (sum, p) {
      return sum + Number(p.amountCents || 0);
    }, 0);

  return {
    studentId: account.studentId,
    studentName: account.studentName,
    program: account.program || "BSIT",
    term: account.term,
    fees: (account.fees || []).map(function (f) {
      return { name: f.name, amount: toPeso(f.amountCents) };
    }),
    due: (account.due || []).map(function (d) {
      return { label: d.label, date: d.date, amount: toPeso(d.amountCents) };
    }),
    summary: {
      totalFees: toPeso(totalFeesCents),
      totalPaid: toPeso(paidCents),
      pendingProofsTotal: toPeso(pendingCents),
      balance: toPeso(Math.max(0, totalFeesCents - paidCents)),
    },
  };
}

function formatPayment(doc, studentNameMap = {}) {
  return {
    id: String(doc._id),
    studentId: doc.studentId,
    studentName: studentNameMap[doc.studentId] || "",
    date: doc.date,
    ref: doc.ref,
    desc: doc.desc,
    method: doc.method,
    amount: toPeso(doc.amountCents),
    status: doc.status,
    remarks: doc.remarks || "",
    hasReceipt: Boolean(doc.receiptFile),
    receiptOriginalName: doc.receiptOriginalName || "",
  };
}

/* ---------- Auth Middleware ---------- */
function requireStaffAuth(req, res, next) {
  const authHeader = String(req.headers.authorization || "");
  const queryToken = String(req.query.token || "");
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : queryToken.trim();

  if (!bearerToken) {
    return res.status(401).json({ error: "Authentication required." });
  }

  const decoded = verifyToken(bearerToken);
  if (!decoded) {
    return res.status(401).json({ error: "Invalid or expired session token." });
  }

  if (!["admin", "cashier"].includes(decoded.role)) {
    return res.status(403).json({ error: "Staff or admin role required." });
  }

  req.user = decoded;
  next();
}

/* ---------- OpenAPI Spec & Swagger UI ---------- */
const openApiSpec = {
  openapi: "3.0.0",
  info: {
    title: "IDSC Finance & Admin API",
    version: "1.1.0",
    description: "Student finance endpoints and staff authentication / student management / payment verification endpoints.",
  },
  servers: [
    {
      url: "https://sia101-cms-finance.onrender.com",
      description: "Render production server",
    },
    {
      url: "http://localhost:" + PORT,
      description: "Local development server",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "Token",
      },
    },
  },
  paths: {
    "/api/auth/login": {
      post: {
        summary: "Authenticate staff/admin user",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", example: DEFAULT_ADMIN_EMAIL },
                  password: { type: "string", example: DEFAULT_ADMIN_PASSWORD },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Authenticated with bearer token" },
          401: { description: "Invalid credentials" },
        },
      },
    },
    "/api/finance": {
      get: {
        summary: "Get student finance account, fees, and due dates",
        parameters: [
          { in: "header", name: "x-student-id", schema: { type: "string", example: DEFAULT_STUDENT_ID } },
          { in: "query", name: "studentId", schema: { type: "string", example: DEFAULT_STUDENT_ID } },
        ],
        responses: {
          200: { description: "Finance account details" },
          404: { description: "Finance account not found" },
        },
      },
    },
    "/api/finance/payments": {
      get: {
        summary: "List student payments",
        parameters: [
          { in: "header", name: "x-student-id", schema: { type: "string", example: DEFAULT_STUDENT_ID } },
          { in: "query", name: "studentId", schema: { type: "string", example: DEFAULT_STUDENT_ID } },
          { in: "query", name: "status", schema: { type: "string", enum: ["all", "paid", "pending", "rejected"] } },
        ],
        responses: {
          200: { description: "Payment list" },
        },
      },
    },
    "/api/finance/proofs": {
      post: {
        summary: "Submit proof of payment with receipt file",
        parameters: [
          { in: "header", name: "x-student-id", schema: { type: "string", example: DEFAULT_STUDENT_ID } },
          { in: "query", name: "studentId", schema: { type: "string", example: DEFAULT_STUDENT_ID } },
        ],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["amount", "method", "ref", "date", "receipt"],
                properties: {
                  amount: { type: "string", example: "2500.00" },
                  method: { type: "string", example: "GCash" },
                  ref: { type: "string", example: "GC-998877" },
                  date: { type: "string", example: "2026-12-01" },
                  receipt: { type: "string", format: "binary" },
                },
              },
            },
          },
        },
        responses: {
          201: { description: "Proof submitted with Pending status" },
          400: { description: "Validation or file error" },
        },
      },
    },
    "/api/finance/admin/students": {
      get: {
        summary: "List all student finance accounts and balances (Staff)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "search", schema: { type: "string", example: "STU-001" } },
        ],
        responses: {
          200: { description: "Student accounts list" },
          401: { description: "Unauthorized" },
        },
      },
      post: {
        summary: "Create a new student finance account (Staff)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["studentId", "studentName", "term"],
                properties: {
                  studentId: { type: "string", example: "STU-002" },
                  studentName: { type: "string", example: "Maria Santos" },
                  program: { type: "string", example: "BSIT" },
                  term: { type: "string", example: "1st Semester · A.Y. 2026-2027" },
                  fees: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        name: { type: "string", example: "Tuition" },
                        amount: { type: "number", example: 30000 },
                      },
                    },
                  },
                  due: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        label: { type: "string", example: "Down payment" },
                        date: { type: "string", example: "2026-12-10" },
                        amount: { type: "number", example: 10000 },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          201: { description: "Student finance account created" },
          409: { description: "Student ID already exists" },
        },
      },
    },
    "/api/finance/admin/students/{studentId}": {
      patch: {
        summary: "Update student name, program, term, fees, or due schedule (Staff)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "path", name: "studentId", required: true, schema: { type: "string", example: "STU-001" } },
        ],
        responses: {
          200: { description: "Updated student account" },
          404: { description: "Student not found" },
        },
      },
    },
    "/api/finance/admin/payments": {
      get: {
        summary: "List payments and proofs across students (Staff)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "status", schema: { type: "string", enum: ["all", "pending", "paid", "rejected"] } },
          { in: "query", name: "studentId", schema: { type: "string" } },
        ],
        responses: {
          200: { description: "Payments list" },
          401: { description: "Unauthorized" },
        },
      },
    },
    "/api/finance/admin/payments/{id}/status": {
      patch: {
        summary: "Approve or reject a payment proof (Staff)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "path", name: "id", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["status"],
                properties: {
                  status: { type: "string", enum: ["Paid", "Rejected", "Pending"] },
                  remarks: { type: "string", example: "Verified GCash receipt" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Payment status updated" },
          404: { description: "Payment not found" },
        },
      },
    },
    "/api/finance/admin/receipts/{id}": {
      get: {
        summary: "View or download uploaded receipt file (Staff)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "path", name: "id", required: true, schema: { type: "string" } },
        ],
        responses: {
          200: { description: "Receipt file stream" },
          404: { description: "Receipt not found" },
        },
      },
    },
  },
};

/* ---------- Middleware ---------- */
app.use(express.json());
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

const allowedOrigins = Array.from(
  new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...ALLOWED_ORIGIN.split(","),
  ])
)
  .map(function (origin) {
    return String(origin || "").trim().replace(/\/+$/, "");
  })
  .filter(Boolean);

app.use(function (req, res, next) {
  const reqOrigin = String(req.headers.origin || "").replace(/\/+$/, "");
  if (reqOrigin && allowedOrigins.includes(reqOrigin)) {
    res.setHeader("Access-Control-Allow-Origin", reqOrigin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,x-student-id");
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

// Serve static admin files from backend/public
app.use(express.static(PUBLIC_DIR));

function resolveStudentId(req) {
  return String(req.headers["x-student-id"] || req.query.studentId || DEFAULT_STUDENT_ID).trim();
}

function normalizeFeesPayload(feesInput) {
  if (!Array.isArray(feesInput)) return [];
  const normalized = [];
  for (const item of feesInput) {
    const name = String(item && item.name ? item.name : "").trim();
    const amountCents =
      item && typeof item.amountCents === "number"
        ? Math.round(item.amountCents)
        : parsePesoInput(item && item.amount !== undefined ? item.amount : 0);
    if (!name || amountCents === null || amountCents < 0) {
      return null;
    }
    normalized.push({ name, amountCents });
  }
  return normalized;
}

function normalizeDuePayload(dueInput) {
  if (!Array.isArray(dueInput)) return [];
  const normalized = [];
  for (const item of dueInput) {
    const label = String(item && item.label ? item.label : "").trim();
    const date = String(item && item.date ? item.date : "").trim();
    const amountCents =
      item && typeof item.amountCents === "number"
        ? Math.round(item.amountCents)
        : parsePesoInput(item && item.amount !== undefined ? item.amount : 0);
    if (!label || !date || amountCents === null || amountCents < 0) {
      return null;
    }
    normalized.push({ label, date, amountCents });
  }
  return normalized;
}

app.get("/", function (req, res) {
  res.status(200).send('The system is working properly.')
})

/* ---------- Auth Endpoints ---------- */
app.post("/api/auth/login", async function (req, res, next) {
  try {
    const email = String(req.body.email || "").toLowerCase().trim();
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }

    const user = await User.findOne({ email }).lean();
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    if (!["admin", "cashier"].includes(user.role)) {
      return res.status(403).json({ error: "This account does not have admin/cashier access." });
    }

    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    const token = signToken({
      sub: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      exp: expiresAt,
    });

    res.json({
      token,
      expiresAt,
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get("/api/auth/me", requireStaffAuth, function (req, res) {
  res.json({
    user: {
      id: req.user.sub,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
    },
  });
});

/* ---------- Student Finance Endpoints ---------- */
app.get("/api/finance", async function (req, res, next) {
  try {
    const studentId = resolveStudentId(req);
    const account = await FinanceAccount.findOne({ studentId }).lean();
    if (!account) {
      return res.status(404).json({ error: "Finance account not found." });
    }

    res.json({
      student: {
        id: account.studentId,
        name: account.studentName,
      },
      finance: {
        term: account.term,
        fees: account.fees.map(function (f) {
          return { name: f.name, amount: toPeso(f.amountCents) };
        }),
        due: account.due.map(function (d) {
          return { label: d.label, date: d.date, amount: toPeso(d.amountCents) };
        }),
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get("/api/finance/payments", async function (req, res, next) {
  try {
    const studentId = resolveStudentId(req);
    const statusFilter = String(req.query.status || "all").toLowerCase();
    const query = { studentId };

    if (statusFilter !== "all") {
      query.status = new RegExp("^" + statusFilter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    }

    const docs = await Payment.find(query).sort({ date: -1, _id: -1 }).lean();
    res.json({
      payments: docs.map(function (doc) {
        return formatPayment(doc);
      }),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/finance/proofs", upload.single("receipt"), async function (req, res, next) {
  try {
    const studentId = resolveStudentId(req);
    const amountCents = parsePesoInput(req.body.amount);
    const method = String(req.body.method || "").trim();
    const ref = String(req.body.ref || "").trim();
    const date = String(req.body.date || "").trim();

    if (amountCents === null || amountCents <= 0) {
      if (req.file) fs.unlink(req.file.path, function () {});
      return res.status(400).json({ error: "Enter a valid payment amount." });
    }

    if (!method || !ref || !date) {
      if (req.file) fs.unlink(req.file.path, function () {});
      return res.status(400).json({ error: "Method, reference number, and date are required." });
    }

    if (!req.file) {
      return res.status(400).json({ error: "Receipt file is required." });
    }

    const account = await FinanceAccount.findOne({ studentId }).lean();
    if (!account) {
      fs.unlink(req.file.path, function () {});
      return res.status(404).json({ error: "Finance account not found." });
    }

    const created = await Payment.create({
      studentId,
      date,
      ref,
      desc: "Payment proof",
      method,
      amountCents,
      status: "Pending",
      receiptFile: req.file.filename,
      receiptOriginalName: req.file.originalname,
    });

    res.status(201).json(formatPayment(created, { [studentId]: account.studentName }));
  } catch (err) {
    if (req.file) {
      fs.unlink(req.file.path, function () {});
    }
    next(err);
  }
});

/* ---------- Admin / Cashier Endpoints ---------- */
app.get("/api/finance/admin/students", requireStaffAuth, async function (req, res, next) {
  try {
    const search = String(req.query.search || "").trim();
    const filter = {};
    if (search) {
      const safe = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(safe, "i");
      filter.$or = [{ studentId: rx }, { studentName: rx }, { program: rx }, { term: rx }];
    }

    const accounts = await FinanceAccount.find(filter).sort({ studentId: 1 }).lean();
    const studentIds = accounts.map(function (a) {
      return a.studentId;
    });

    const payments = await Payment.find({ studentId: { $in: studentIds } }).lean();
    const paymentsByStudent = {};
    for (const p of payments) {
      if (!paymentsByStudent[p.studentId]) {
        paymentsByStudent[p.studentId] = [];
      }
      paymentsByStudent[p.studentId].push(p);
    }

    res.json({
      students: accounts.map(function (acc) {
        return formatAccountSummary(acc, paymentsByStudent[acc.studentId] || []);
      }),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/finance/admin/students", requireStaffAuth, async function (req, res, next) {
  try {
    const studentId = String(req.body.studentId || "").trim();
    const studentName = String(req.body.studentName || "").trim();
    const program = String(req.body.program || "BSIT").trim();
    const term = String(req.body.term || "").trim();

    if (!studentId || !studentName || !term) {
      return res.status(400).json({ error: "Student ID, student name, and term are required." });
    }

    const existing = await FinanceAccount.findOne({ studentId }).lean();
    if (existing) {
      return res.status(409).json({ error: "A student finance account with that ID already exists." });
    }

    const fees = normalizeFeesPayload(req.body.fees);
    const due = normalizeDuePayload(req.body.due);
    if (fees === null || due === null) {
      return res.status(400).json({ error: "Invalid fee or due schedule item." });
    }

    const created = await FinanceAccount.create({
      studentId,
      studentName,
      program,
      term,
      fees,
      due,
    });

    res.status(201).json({
      student: formatAccountSummary(created.toObject(), []),
    });
  } catch (err) {
    next(err);
  }
});

app.patch("/api/finance/admin/students/:studentId", requireStaffAuth, async function (req, res, next) {
  try {
    const targetId = String(req.params.studentId || "").trim();
    const account = await FinanceAccount.findOne({ studentId: targetId });
    if (!account) {
      return res.status(404).json({ error: "Student finance account not found." });
    }

    if (req.body.studentName !== undefined) {
      const name = String(req.body.studentName).trim();
      if (!name) return res.status(400).json({ error: "Student name cannot be empty." });
      account.studentName = name;
    }

    if (req.body.program !== undefined) {
      account.program = String(req.body.program).trim();
    }

    if (req.body.term !== undefined) {
      const term = String(req.body.term).trim();
      if (!term) return res.status(400).json({ error: "Term cannot be empty." });
      account.term = term;
    }

    if (req.body.fees !== undefined) {
      const fees = normalizeFeesPayload(req.body.fees);
      if (fees === null) return res.status(400).json({ error: "Invalid fees list." });
      account.fees = fees;
    }

    if (req.body.due !== undefined) {
      const due = normalizeDuePayload(req.body.due);
      if (due === null) return res.status(400).json({ error: "Invalid due schedule list." });
      account.due = due;
    }

    await account.save();
    const payments = await Payment.find({ studentId: targetId }).lean();
    res.json({
      student: formatAccountSummary(account.toObject(), payments),
    });
  } catch (err) {
    next(err);
  }
});

app.get("/api/finance/admin/payments", requireStaffAuth, async function (req, res, next) {
  try {
    const statusFilter = String(req.query.status || "all").toLowerCase();
    const studentIdFilter = String(req.query.studentId || "").trim();
    const query = {};

    if (statusFilter !== "all") {
      query.status = new RegExp("^" + statusFilter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    }
    if (studentIdFilter) {
      query.studentId = new RegExp("^" + studentIdFilter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    }

    const docs = await Payment.find(query).sort({ createdAt: -1, _id: -1 }).lean();
    const uniqueIds = Array.from(new Set(docs.map(function (d) { return d.studentId; })));
    const accounts = await FinanceAccount.find({ studentId: { $in: uniqueIds } }).lean();
    const nameMap = {};
    for (const acc of accounts) {
      nameMap[acc.studentId] = acc.studentName;
    }

    res.json({
      payments: docs.map(function (doc) {
        return formatPayment(doc, nameMap);
      }),
    });
  } catch (err) {
    next(err);
  }
});

app.patch("/api/finance/admin/payments/:id/status", requireStaffAuth, async function (req, res, next) {
  try {
    const paymentId = String(req.params.id || "").trim();
    const nextStatus = String(req.body.status || "").trim();
    const remarks = req.body.remarks !== undefined ? String(req.body.remarks).trim() : undefined;

    if (!["Paid", "Pending", "Rejected"].includes(nextStatus)) {
      return res.status(400).json({ error: "Status must be Paid, Pending, or Rejected." });
    }

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return res.status(400).json({ error: "Invalid payment ID." });
    }

    const payment = await Payment.findById(paymentId);
    if (!payment) {
      return res.status(404).json({ error: "Payment record not found." });
    }

    payment.status = nextStatus;
    if (remarks !== undefined) {
      payment.remarks = remarks;
    }
    await payment.save();

    const account = await FinanceAccount.findOne({ studentId: payment.studentId }).lean();
    const nameMap = account ? { [payment.studentId]: account.studentName } : {};

    res.json({
      payment: formatPayment(payment.toObject(), nameMap),
    });
  } catch (err) {
    next(err);
  }
});

app.get("/api/finance/admin/receipts/:id", requireStaffAuth, async function (req, res, next) {
  try {
    const paymentId = String(req.params.id || "").trim();
    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return res.status(400).json({ error: "Invalid payment ID." });
    }

    const payment = await Payment.findById(paymentId).lean();
    if (!payment || !payment.receiptFile) {
      return res.status(404).json({ error: "Receipt not found." });
    }

    const safeName = path.basename(payment.receiptFile);
    const fullPath = path.join(UPLOAD_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: "Receipt file missing on server." });
    }

    res.sendFile(fullPath, {
      headers: {
        "Content-Disposition": `inline; filename="${path.basename(payment.receiptOriginalName || safeName).replace(/"/g, "")}"`,
      },
    });
  } catch (err) {
    next(err);
  }
});

/* ---------- Error Handling & Server Startup ---------- */
app.use(function (err, req, res, next) {
  console.error(err);
  if (err && err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ error: "Receipt file must be 5 MB or smaller." });
  }
  if (err && err.message && err.message.includes("Only PNG, JPEG, WebP, or PDF")) {
    return res.status(400).json({ error: err.message });
  }
  res.status(err.status || 500).json({ error: err.message || "Internal server error." });
});

async function startServer() {
  await mongoose.connect(MONGODB_URI);
  await seedIfEmpty(DEFAULT_STUDENT_ID);
  app.listen(PORT, function () {
    console.log("Server listening on port " + PORT);
  });
}

startServer().catch(function (err) {
  console.error("Failed to start server:", err);
  process.exit(1);
});