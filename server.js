require("dotenv").config();
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const courses = require("./course-data");

const app = express();
const PORT = Number(process.env.PORT || 3000);
// Use a persistent mounted directory in production (for example /var/data on Render).
const dataDir = process.env.DATA_DIR || path.join(__dirname, "data");
const uploadDir = process.env.UPLOAD_DIR || path.join(dataDir, "uploads");
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 24) {
  console.error(
    "Set SESSION_SECRET in .env to a random string of at least 24 characters.",
  );
  process.exit(1);
}
if (
  !process.env.ADMIN_EMAIL ||
  !process.env.ADMIN_PASSWORD ||
  process.env.ADMIN_PASSWORD === "ChangeThisAdminPassword123!"
) {
  console.error(
    "Set a unique ADMIN_EMAIL and strong ADMIN_PASSWORD in .env before starting.",
  );
  process.exit(1);
}

const db = new Database(path.join(dataDir, "neuroverse.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 full_name TEXT NOT NULL,
 display_name TEXT NOT NULL,
 email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL,
 age INTEGER NOT NULL,
 education TEXT NOT NULL,
 hobby TEXT DEFAULT '',
 avatar TEXT DEFAULT '',
 role TEXT NOT NULL DEFAULT 'user',
 points INTEGER NOT NULL DEFAULT 0,
 iq_practice_score INTEGER,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS attempts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 category TEXT NOT NULL,
 score INTEGER NOT NULL,
 total INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS announcements (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL,
 body TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS banners (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL,
 image_path TEXT NOT NULL,
 link_url TEXT DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS password_resets (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE,
 expires_at INTEGER NOT NULL,
 used INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS lesson_progress (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 course_slug TEXT NOT NULL,
 lesson_index INTEGER NOT NULL,
 completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(user_id,course_slug,lesson_index)
);
CREATE TABLE IF NOT EXISTS course_enrollments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 course_slug TEXT NOT NULL,
 enrolled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(user_id,course_slug)
);
`);

const adminEmail = process.env.ADMIN_EMAIL.trim().toLowerCase();
const existingAdmin = db
  .prepare("SELECT id FROM users WHERE email=?")
  .get(adminEmail);
if (!existingAdmin) {
  const hash = bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12);
  db.prepare(
    `INSERT INTO users
    (full_name, display_name, email, password_hash, age, education, hobby, role)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'admin')`,
  ).run(
    process.env.ADMIN_NAME || "NEUROVERSE Admin",
    "Administrator",
    adminEmail,
    hash,
    18,
    "Admin",
    "",
  );
}

if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "same-site" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", "data:"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  }),
);
app.use(express.json({ limit: "200kb" }));
app.use(express.urlencoded({ extended: false, limit: "50kb" }));
app.use(
  session({
    store: new SQLiteStore({ db: "sessions.sqlite", dir: dataDir }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 1000 * 60 * 60 * 8,
    },
  }),
);
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 250 }));
app.get("/healthz", (_, res) =>
  res.status(200).json({ ok: true, service: "NEUROVERSE" }),
);
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(uploadDir));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, uploadDir),
    filename: (_, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    },
  }),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    if (
      !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
        file.mimetype,
      )
    )
      return cb(new Error("Only JPG, PNG, WEBP and GIF images are allowed."));
    cb(null, true);
  },
});

const questions = [
  {
    q: "Which number comes next: 2, 4, 8, 16, ...?",
    a: ["18", "24", "32", "36"],
    correct: 2,
  },
  {
    q: "Which item does not belong?",
    a: ["Triangle", "Square", "Circle", "Apple"],
    correct: 3,
  },
  {
    q: "If all Bloops are Razzies and all Razzies are Lazzies, are all Bloops Lazzies?",
    a: ["Yes", "No", "Cannot tell", "Only some"],
    correct: 0,
  },
  {
    q: "Find the missing number: 3, 6, 11, 18, 27, ...",
    a: ["36", "38", "40", "42"],
    correct: 1,
  },
  {
    q: "A book is to reading as a fork is to ...",
    a: ["Drawing", "Eating", "Writing", "Sleeping"],
    correct: 1,
  },
  {
    q: "Which is the mirror image conceptually opposite of left?",
    a: ["Up", "Down", "Right", "Forward"],
    correct: 2,
  },
  {
    q: "If 5 machines make 5 items in 5 minutes, how long for 100 machines to make 100 items?",
    a: ["5 minutes", "20 minutes", "100 minutes", "500 minutes"],
    correct: 0,
  },
  {
    q: "Which number is different: 9, 16, 25, 36, 48?",
    a: ["9", "16", "36", "48"],
    correct: 3,
  },
  {
    q: "Complete the pattern: AZ, BY, CX, ...",
    a: ["DW", "EV", "DU", "EX"],
    correct: 0,
  },
  {
    q: "A clock shows 3:00. What is the angle between its hands?",
    a: ["45°", "60°", "90°", "180°"],
    correct: 2,
  },
];

function safeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    displayName: user.display_name,
    avatar: user.avatar,
    role: user.role,
    points: user.points,
    iqPracticeScore: user.iq_practice_score,
  };
}
function requireAuth(req, res, next) {
  if (!req.session.userId)
    return res.status(401).json({ error: "Please log in first." });
  const user = db
    .prepare("SELECT * FROM users WHERE id=?")
    .get(req.session.userId);
  if (!user) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: "Session expired." });
  }
  req.user = user;
  next();
}
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin")
    return res.status(403).json({ error: "Admin access only." });
  next();
}

app.post(
  "/api/register",
  rateLimit({ windowMs: 60 * 60 * 1000, limit: 8 }),
  async (req, res) => {
    try {
      const { fullName, displayName, email, password, age, education, hobby } =
        req.body;
      if (
        !fullName ||
        !displayName ||
        !email ||
        !password ||
        !age ||
        !education
      )
        return res
          .status(400)
          .json({ error: "Please complete all required fields." });
      if (
        String(fullName).length > 80 ||
        String(displayName).length > 30 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email)) ||
        String(password).length < 10 ||
        String(password).length > 100
      )
        return res.status(400).json({
          error: "Check your name, email and password (10+ characters).",
        });
      const ageNum = Number(age);
      if (!Number.isInteger(ageNum) || ageNum < 13 || ageNum > 100)
        return res
          .status(400)
          .json({ error: "This demo service supports ages 13 and above." });
      const hash = await bcrypt.hash(password, 12);
      const result = db
        .prepare(
          `INSERT INTO users
      (full_name, display_name, email, password_hash, age, education, hobby)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          String(fullName).trim(),
          String(displayName).trim(),
          String(email).trim().toLowerCase(),
          hash,
          ageNum,
          String(education).slice(0, 80),
          String(hobby || "").slice(0, 120),
        );
      req.session.userId = result.lastInsertRowid;
      res.json({
        user: safeUser(
          db
            .prepare("SELECT * FROM users WHERE id=?")
            .get(result.lastInsertRowid),
        ),
      });
    } catch (e) {
      if (String(e.message).includes("UNIQUE"))
        return res
          .status(409)
          .json({ error: "This email is already registered." });
      console.error(e);
      res.status(500).json({ error: "Could not create account." });
    }
  },
);

app.post(
  "/api/login",
  rateLimit({ windowMs: 15 * 60 * 1000, limit: 10 }),
  async (req, res) => {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();
    const password = String(req.body.password || "");
    const user = db.prepare("SELECT * FROM users WHERE email=?").get(email);
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: "Email or password is incorrect." });
    req.session.userId = user.id;
    res.json({ user: safeUser(user) });
  },
);
app.post("/api/logout", (req, res) =>
  req.session.destroy(() => res.json({ ok: true })),
);
app.get("/api/me", requireAuth, (req, res) =>
  res.json({ user: safeUser(req.user) }),
);

// Course library: 30 structured learning paths with four guided lessons each.
app.get("/api/courses", (req, res) => {
  const progress = req.session.userId
    ? db
        .prepare(
          `SELECT course_slug,COUNT(*) AS done FROM lesson_progress WHERE user_id=? GROUP BY course_slug`,
        )
        .all(req.session.userId)
    : [];
  const progressMap = Object.fromEntries(
    progress.map((x) => [x.course_slug, x.done]),
  );
  res.json({
    courses: courses.map((c) => ({
      slug: c.slug,
      title: c.title,
      category: c.category,
      description: c.description,
      level: c.level,
      lessonCount: c.lessons.length,
      completedLessons: progressMap[c.slug] || 0,
    })),
  });
});
app.get("/api/courses/:slug", requireAuth, (req, res) => {
  const course = courses.find((c) => c.slug === req.params.slug);
  if (!course) return res.status(404).json({ error: "Course not found." });
  db.prepare(
    "INSERT OR IGNORE INTO course_enrollments(user_id,course_slug) VALUES(?,?)",
  ).run(req.user.id, course.slug);
  const done = db
    .prepare(
      "SELECT lesson_index FROM lesson_progress WHERE user_id=? AND course_slug=?",
    )
    .all(req.user.id, course.slug)
    .map((x) => x.lesson_index);
  res.json({ course, completed: done });
});
app.post(
  "/api/courses/:slug/lessons/:index/complete",
  requireAuth,
  (req, res) => {
    const course = courses.find((c) => c.slug === req.params.slug),
      index = Number(req.params.index);
    if (
      !course ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= course.lessons.length
    )
      return res.status(404).json({ error: "Lesson not found." });
    const result = db
      .prepare(
        "INSERT OR IGNORE INTO lesson_progress(user_id,course_slug,lesson_index) VALUES(?,?,?)",
      )
      .run(req.user.id, course.slug, index);
    const awarded = result.changes ? 15 : 0;
    if (awarded)
      db.prepare("UPDATE users SET points=points+? WHERE id=?").run(
        awarded,
        req.user.id,
      );
    const completed = db
      .prepare(
        "SELECT COUNT(*) AS n FROM lesson_progress WHERE user_id=? AND course_slug=?",
      )
      .get(req.user.id, course.slug).n;
    res.json({
      ok: true,
      pointsEarned: awarded,
      completed,
      total: course.lessons.length,
    });
  },
);
app.get("/api/my-learning", requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT e.course_slug AS slug,c.title,COUNT(p.id) AS completedLessons
 FROM course_enrollments e LEFT JOIN lesson_progress p ON p.user_id=e.user_id AND p.course_slug=e.course_slug
 LEFT JOIN users u ON u.id=e.user_id LEFT JOIN (SELECT 1) x ON 1=1
 WHERE e.user_id=? GROUP BY e.course_slug ORDER BY e.enrolled_at DESC`,
    )
    .all(req.user.id);
  res.json({
    learning: rows.map((r) => {
      const c = courses.find((x) => x.slug === r.slug);
      return { ...r, totalLessons: c?.lessons.length || 0 };
    }),
  });
});
app.post("/api/english/evaluate", requireAuth, (req, res) => {
  const kind = String(req.body.kind || ""),
    text = String(req.body.text || "").trim();
  if (
    !["speaking", "writing"].includes(kind) ||
    text.length < 20 ||
    text.length > 8000
  )
    return res.status(400).json({
      error: "Please provide at least 20 characters of practice text.",
    });
  const words = text.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || [];
  const sentences = text.split(/[.!?]+/).filter((x) => x.trim().length);
  const unique = new Set(words.map((w) => w.toLowerCase())).size;
  const avg = words.length / Math.max(sentences.length, 1);
  const score = Math.max(
    20,
    Math.min(
      95,
      Math.round(
        35 +
          Math.min(words.length, 120) * 0.25 +
          Math.min(unique / Math.max(words.length, 1), 1) * 20 +
          (sentences.length >= 3 ? 8 : 0),
      ),
    ),
  );
  const feedback = [];
  if (words.length < 35)
    feedback.push("Try giving a longer response with more supporting details.");
  if (sentences.length < 3)
    feedback.push(
      "Use several complete sentences and connect your ideas logically.",
    );
  if (avg > 25)
    feedback.push(
      "Some sentences may be long. Break complex ideas into shorter sentences.",
    );
  if (unique / Math.max(words.length, 1) < 0.4)
    feedback.push(
      "Try using a wider range of vocabulary and avoid repeating the same words.",
    );
  if (!feedback.length)
    feedback.push(
      "Good practice structure. Keep improving clarity, grammar and vocabulary with regular exercises.",
    );
  db.prepare(
    "INSERT INTO attempts(user_id,category,score,total) VALUES(?,?,?,100)",
  ).run(
    req.user.id,
    kind === "speaking"
      ? "English Speaking Practice"
      : "English Writing Practice",
    score,
  );
  db.prepare("UPDATE users SET points=points+5 WHERE id=?").run(req.user.id);
  res.json({
    practiceScore: score,
    wordCount: words.length,
    sentenceCount: sentences.length,
    feedback,
    disclaimer:
      "This automated practice score checks basic text features only. It is not an IELTS/CEFR score, a pronunciation assessment, or a certified language evaluation.",
  });
});

const mailer =
  process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: String(process.env.SMTP_SECURE) === "true",
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      })
    : null;
app.post(
  "/api/password/forgot",
  rateLimit({ windowMs: 60 * 60 * 1000, limit: 5 }),
  async (req, res) => {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();
    const generic = {
      message:
        "If an account exists for that email and email recovery is configured, a reset link will be sent.",
    };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.json(generic);
    const user = db
      .prepare("SELECT id,email FROM users WHERE email=?")
      .get(email);
    if (user && mailer) {
      const raw = crypto.randomBytes(32).toString("hex"),
        hash = crypto.createHash("sha256").update(raw).digest("hex"),
        expires = Date.now() + 30 * 60 * 1000;
      db.prepare(
        "UPDATE password_resets SET used=1 WHERE user_id=? AND used=0",
      ).run(user.id);
      db.prepare(
        "INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES(?,?,?)",
      ).run(user.id, hash, expires);
      const base = (
        process.env.APP_URL || `${req.protocol}://${req.get("host")}`
      ).replace(/\/$/, "");
      const link = `${base}/reset-password.html?token=${raw}`;
      try {
        await mailer.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          to: user.email,
          subject: "Reset your NEUROVERSE password",
          text: `Use this link within 30 minutes to reset your password: ${link}\nIf you did not request this, ignore this email.`,
        });
      } catch (e) {
        console.error("Password reset email failed:", e.message);
      }
    }
    res.json(generic);
  },
);
app.post(
  "/api/password/reset",
  rateLimit({ windowMs: 15 * 60 * 1000, limit: 8 }),
  async (req, res) => {
    const token = String(req.body.token || ""),
      password = String(req.body.password || "");
    if (
      !/^[a-f0-9]{64}$/.test(token) ||
      password.length < 10 ||
      password.length > 100
    )
      return res.status(400).json({
        error:
          "Invalid or expired reset request. Password must be at least 10 characters.",
      });
    const hash = crypto.createHash("sha256").update(token).digest("hex");
    const record = db
      .prepare(
        "SELECT * FROM password_resets WHERE token_hash=? AND used=0 AND expires_at>?",
      )
      .get(hash, Date.now());
    if (!record)
      return res.status(400).json({
        error: "This reset link is invalid or has expired. Request a new one.",
      });
    const passwordHash = await bcrypt.hash(password, 12);
    const update = db.transaction(() => {
      db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(
        passwordHash,
        record.user_id,
      );
      db.prepare("UPDATE password_resets SET used=1 WHERE id=?").run(record.id);
    });
    update();
    res.json({ ok: true, message: "Password updated. You can now log in." });
  },
);

app.get("/api/leaderboard", (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, display_name AS displayName, avatar, points,
    iq_practice_score AS iqPracticeScore FROM users WHERE role='user'
    ORDER BY points DESC, id ASC LIMIT 100`,
    )
    .all();
  res.json({ leaderboard: rows.map((u, i) => ({ rank: i + 1, ...u })) });
});
app.get("/api/announcements", (_, res) => {
  res.json({
    announcements: db
      .prepare(
        "SELECT id,title,body,created_at AS createdAt FROM announcements ORDER BY id DESC LIMIT 10",
      )
      .all(),
  });
});
app.get("/api/quiz", requireAuth, (_, res) => {
  res.json({
    questions: questions.map((q, i) => ({
      id: i,
      question: q.q,
      options: q.a,
    })),
  });
});
app.post("/api/quiz/submit", requireAuth, (req, res) => {
  const answers = req.body.answers;
  if (!Array.isArray(answers) || answers.length !== questions.length)
    return res.status(400).json({ error: "Invalid answer sheet." });
  let score = 0;
  answers.forEach((answer, i) => {
    if (Number(answer) === questions[i].correct) score++;
  });
  const points = score * 10;
  db.prepare(
    "INSERT INTO attempts (user_id,category,score,total) VALUES (?,?,?,?)",
  ).run(req.user.id, "Reasoning Practice", score, questions.length);
  db.prepare(
    "UPDATE users SET points=points+?, iq_practice_score=? WHERE id=?",
  ).run(points, score, req.user.id);
  res.json({
    score,
    total: questions.length,
    pointsEarned: points,
    note: "Practice result only. This is not a clinically validated IQ score.",
  });
});

app.get("/api/admin/summary", requireAuth, requireAdmin, (_, res) => {
  const users = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE role='user'")
    .get().n;
  const attempts = db.prepare("SELECT COUNT(*) AS n FROM attempts").get().n;
  const banners = db.prepare("SELECT COUNT(*) AS n FROM banners").get().n;
  res.json({ users, attempts, banners });
});
app.get("/api/admin/users", requireAuth, requireAdmin, (_, res) => {
  const users = db
    .prepare(
      `SELECT id,full_name AS fullName,display_name AS displayName,
    email,age,education,hobby,avatar,points,created_at AS createdAt
    FROM users WHERE role='user' ORDER BY id DESC LIMIT 500`,
    )
    .all();
  res.json({ users });
});
app.get("/api/admin/attempts", requireAuth, requireAdmin, (_, res) => {
  const attempts = db
    .prepare(
      `SELECT a.id,u.display_name AS displayName,a.category,a.score,
    a.total,a.created_at AS createdAt FROM attempts a JOIN users u ON u.id=a.user_id
    ORDER BY a.id DESC LIMIT 200`,
    )
    .all();
  res.json({ attempts });
});
app.post("/api/admin/announcements", requireAuth, requireAdmin, (req, res) => {
  const title = String(req.body.title || "").trim(),
    body = String(req.body.body || "").trim();
  if (!title || !body || title.length > 100 || body.length > 1000)
    return res
      .status(400)
      .json({ error: "Enter a title and message (within limits)." });
  const result = db
    .prepare("INSERT INTO announcements (title,body) VALUES (?,?)")
    .run(title, body);
  res.json({ id: result.lastInsertRowid });
});
app.delete(
  "/api/admin/announcements/:id",
  requireAuth,
  requireAdmin,
  (req, res) => {
    db.prepare("DELETE FROM announcements WHERE id=?").run(
      Number(req.params.id),
    );
    res.json({ ok: true });
  },
);
app.post(
  "/api/admin/banners",
  requireAuth,
  requireAdmin,
  upload.single("image"),
  (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Choose an image." });
    const title = String(req.body.title || "Featured").slice(0, 100);
    const link = String(req.body.linkUrl || "").slice(0, 500);
    const imagePath = "/uploads/" + req.file.filename;
    const result = db
      .prepare("INSERT INTO banners (title,image_path,link_url) VALUES (?,?,?)")
      .run(title, imagePath, link);
    res.json({ id: result.lastInsertRowid, imagePath });
  },
);
app.get("/api/admin/banners", requireAuth, requireAdmin, (_, res) => {
  res.json({
    banners: db
      .prepare(
        "SELECT id,title,image_path AS imagePath,link_url AS linkUrl FROM banners ORDER BY id DESC",
      )
      .all(),
  });
});
app.delete("/api/admin/banners/:id", requireAuth, requireAdmin, (req, res) => {
  const banner = db
    .prepare("SELECT image_path FROM banners WHERE id=?")
    .get(Number(req.params.id));
  if (banner) {
    const file = path.join(
      __dirname,
      banner.image_path.replace(/^\/uploads\//, "uploads/"),
    );
    if (file.startsWith(uploadDir) && fs.existsSync(file)) fs.unlinkSync(file);
    db.prepare("DELETE FROM banners WHERE id=?").run(Number(req.params.id));
  }
  res.json({ ok: true });
});
app.get("/api/banners", (_, res) => {
  res.json({
    banners: db
      .prepare(
        "SELECT id,title,image_path AS imagePath,link_url AS linkUrl FROM banners ORDER BY id DESC LIMIT 8",
      )
      .all(),
  });
});

app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(400).json({ error: err.message || "Request failed." });
});
app.listen(PORT, () =>
  console.log(`NEUROVERSE running at http://localhost:${PORT}`),
);
