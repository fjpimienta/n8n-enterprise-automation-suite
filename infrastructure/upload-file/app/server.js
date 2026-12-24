const express = require('express');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const app = express();

// Behind exactly one reverse proxy (Plesk nginx → 127.0.0.1:3005), which appends
// the client IP via $proxy_add_x_forwarded_for. Trust only that hop so req.ip is
// the real client IP and spoofed X-Forwarded-For values are ignored.
app.set('trust proxy', 1);

// Configuración del limitador de tasa para prevenir ataques de fuerza bruta y denegación de servicio
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutos
    max: 100, // Límite de 100 solicitudes por IP
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiadas solicitudes desde esta IP, intente más tarde.' }
});

const JWT_SECRET = process.env.JWT_SECRET;
const INTERNAL_SECRET = process.env.INTERNAL_SECRET;

if (!JWT_SECRET || !INTERNAL_SECRET) {
    console.error('FATAL: JWT_SECRET and/or INTERNAL_SECRET environment variables are not set. Refusing to start.');
    process.exit(1);
}

// Constant-time comparison: hashing both sides gives equal-length buffers, so neither the
// secret's content nor its length leaks through response timing.
function safeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const digestA = crypto.createHash('sha256').update(a).digest();
    const digestB = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(digestA, digestB);
}

function requireAuth(req, res, next) {
    const internalSecret = req.headers['x-internal-secret'];
    if (internalSecret && safeEqual(internalSecret, INTERNAL_SECRET)) {
        req.auth = { type: 'internal' };
        return next();
    }

    const authHeader = req.headers.authorization;
    if (authHeader) {
        const token = authHeader.split(' ')[1];
        try {
            const decoded = jwt.verify(token, JWT_SECRET);
            req.auth = { type: 'user', user: decoded.user, id_company: decoded.id_company, role: decoded.role };
            return next();
        } catch (err) {
            return res.status(401).json({ error: 'Invalid or expired token' });
        }
    }

    return res.status(401).json({ error: 'Unauthorized: provide a valid JWT or the internal service secret' });
}

// Files are served as inert data: no MIME sniffing, and a sandboxing CSP so an uploaded
// HTML or SVG file can never run script in this origin even when opened directly.
function setInertHeaders(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
}

// Aplicación de rate limiting y autenticación en la ruta estática protegida
app.use('/uploads', apiLimiter, requireAuth, express.static('uploads', { setHeaders: setInertHeaders }));

const storage = multer.diskStorage({
    destination: './uploads',
    filename: (req, file, cb) => {
        const randomName = crypto.randomBytes(32).toString('hex');
        // Sanitización estricta de la extensión para evitar entradas maliciosas
        const safeExt = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
        cb(null, randomName + safeExt);
    }
});

// Extensions that a browser or a server could execute. Everything else (images, PDF, audio,
// video, office documents, XML, ZIP...) is accepted, so existing callers keep working.
const BLOCKED_EXTENSIONS = new Set([
    '.html', '.htm', '.xhtml', '.shtml', '.svg', '.svgz', '.js', '.mjs', '.cjs',
    '.php', '.phtml', '.phar', '.jsp', '.asp', '.aspx', '.cgi', '.pl', '.py',
    '.sh', '.bash', '.exe', '.dll', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.jar', '.hta'
]);

function fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) {
        const err = new Error(`File type not allowed: ${ext}`);
        err.code = 'BLOCKED_FILE_TYPE';
        return cb(err);
    }
    cb(null, true);
}

const upload = multer({
    storage,
    fileFilter,
    limits: { fileSize: 25 * 1024 * 1024 }
});

app.get('/', apiLimiter, (req, res) => {
    res.send('Servicio de carga activo.');
});

// Aplicación de rate limiting en la ruta protegida de subida de archivos
app.post('/upload', apiLimiter, requireAuth, upload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    // 1. Definir la ruta raíz autorizada de manera absoluta
    const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');

    // 2. Construir y normalizar la ruta del archivo solicitado
    const filePath = path.resolve(UPLOAD_DIR, req.file.filename);

    // 3. Boundary Check: Validación estricta requerida por CodeQL
    if (!filePath.startsWith(UPLOAD_DIR)) {
        return res.status(403).json({ error: 'Forbidden: Path Traversal detected' });
    }

    // 4. Ejecución segura de lectura en disco
    const fileBuffer = fs.readFileSync(filePath);
    const sha256Hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    res.json({
        status: 'SUCCESS',
        filename: req.file.filename,
        original_name: req.file.originalname,
        mime_type: req.file.mimetype,
        size_bytes: req.file.size,
        sha256_hash: sha256Hash,
        uploaded_by: req.auth.type === 'user' ? req.auth.user : 'internal-service',
        url: `https://upload.hosting3m.com/uploads/${req.file.filename}`
    });
});

// Upload errors return clean JSON instead of the default HTML error page
app.use((err, req, res, next) => {
    if (err && err.code === 'BLOCKED_FILE_TYPE') {
        return res.status(415).json({ error: err.message });
    }
    if (err instanceof multer.MulterError) {
        const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        return res.status(status).json({ error: err.message });
    }
    console.error('Unhandled error:', err);
    return res.status(500).json({ error: 'Internal server error' });
});

app.listen(3000, '0.0.0.0', () => console.log('Server running on port 3000'));
