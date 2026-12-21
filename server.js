const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");

const ROOT = __dirname;

function loadEnvironment() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1] in process.env) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

loadEnvironment();

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "hasanhafsah4@gmail.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "";
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");
const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");
const PRODUCT_IMAGES_DIR = path.join(DATA_DIR, "product-images");
const SESSION_COOKIE = "haya_admin_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_PRODUCT_IMAGE_BYTES = 4 * 1024 * 1024;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const ORDER_STATUSES = new Set(["pending", "processing", "shipped", "delivered", "cancelled"]);
const defaultProducts = [
  { id: "bloom-oil", name: "Bloom", type: "Hair oil", category: "hair-oil", price: 199, size: "100 ml", image: "assets/bloom-oil.png", note: "Nourish · Soften · Shine" },
  { id: "herbal-harmony", name: "Herbal Harmony", type: "Hair oil", category: "hair-oil", price: 199, size: "100 ml", image: "assets/herbal-harmony-oil.png", note: "Balance · Nourish · Protect" },
  { id: "root-revival", name: "Root Revival", type: "Hair oil", category: "hair-oil", price: 199, size: "100 ml", image: "assets/root-revival-oil.png", note: "Strengthen · Nourish · Revive" },
  { id: "pure-glow", name: "Pure Glow", type: "Herbal face pack", category: "face-pack", price: 185, size: "100 g", image: "assets/pure-glow-face-pack.png", note: "Purify · Brighten · Revitalize" },
  { id: "fresh-bloom", name: "Fresh Bloom", type: "Herbal face pack", category: "face-pack", price: 185, size: "100 g", image: "assets/fresh-bloom-face-pack.png", note: "Nourish · Hydrate · Rejuvenate" },
  { id: "herbal-restore", name: "Herbal Restore Pack", type: "Hair pack", category: "hair-pack", price: 185, size: "100 g", image: "assets/herbal-restore-hair-pack.png", note: "Repair · Rejuvenate · Strengthen" },
  { id: "crown-care", name: "Crown Care", type: "Hair pack", category: "hair-pack", price: 185, size: "100 g", image: "assets/crown-care-hair-pack.png", note: "Nourish · Strengthen · Revitalize" },
];

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PRODUCT_IMAGES_DIR, { recursive: true });

function loadOrders() {
  if (!fs.existsSync(ORDERS_FILE)) return [];
  const saved = JSON.parse(fs.readFileSync(ORDERS_FILE, "utf8"));
  if (!Array.isArray(saved)) throw new Error("Order storage must contain a JSON array.");
  return saved;
}

function loadProducts() {
  if (!fs.existsSync(PRODUCTS_FILE)) return defaultProducts.map((product) => ({ ...product }));
  const saved = JSON.parse(fs.readFileSync(PRODUCTS_FILE, "utf8"));
  if (!Array.isArray(saved)) {
    throw new Error("Product storage must contain an array.");
  }

  const configuredProducts = defaultProducts.map((defaultProduct) => {
    const savedProduct = saved.find((product) => product.id === defaultProduct.id);
    if (
      !savedProduct ||
      typeof savedProduct.name !== "string" ||
      savedProduct.name.trim().length < 1 ||
      savedProduct.name.trim().length > 80 ||
      !Number.isSafeInteger(savedProduct.price) ||
      savedProduct.price < 1 ||
      savedProduct.price > 1000000 ||
      typeof savedProduct.image !== "string" ||
      (!savedProduct.image.startsWith("assets/") && !/^\/product-images\/[0-9a-f-]+\.(png|jpe?g|webp)$/.test(savedProduct.image))
    ) {
      throw new Error(`Product storage contains invalid data for ${defaultProduct.id}.`);
    }
    return { ...defaultProduct, name: savedProduct.name, price: savedProduct.price, image: savedProduct.image };
  });

  const customProducts = saved.filter((product) => !defaultProducts.some((defaultProduct) => defaultProduct.id === product.id));
  for (const product of customProducts) {
    if (
      typeof product.id !== "string" ||
      !/^[-a-z0-9]+$/.test(product.id) ||
      typeof product.name !== "string" ||
      product.name.trim().length < 1 ||
      product.name.trim().length > 80 ||
      typeof product.type !== "string" ||
      typeof product.category !== "string" ||
      typeof product.size !== "string" ||
      typeof product.note !== "string" ||
      !Number.isSafeInteger(product.price) ||
      product.price < 1 ||
      product.price > 1000000 ||
      typeof product.image !== "string" ||
      (!product.image.startsWith("assets/") && !/^\/product-images\/[0-9a-f-]+\.(png|jpe?g|webp)$/.test(product.image))
    ) {
      throw new Error(`Product storage contains invalid data for ${String(product.id)}.`);
    }
  }
  return [...configuredProducts, ...customProducts];
}

let orders = loadOrders();
let products = loadProducts();
let writeQueue = Promise.resolve();
let productWriteQueue = Promise.resolve();
const sessions = new Map();
const loginAttempts = new Map();
const orderAttempts = new Map();

function persistOrders() {
  const snapshot = JSON.stringify(orders, null, 2);
  const temporaryFile = `${ORDERS_FILE}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const nextWrite = writeQueue.then(async () => {
    await fs.promises.writeFile(temporaryFile, snapshot, { encoding: "utf8", mode: 0o600 });
    await fs.promises.rename(temporaryFile, ORDERS_FILE);
  });
  writeQueue = nextWrite.catch(() => {});
  return nextWrite;
}

function persistProducts(nextProducts) {
  const snapshot = JSON.stringify(nextProducts, null, 2);
  const temporaryFile = `${PRODUCTS_FILE}.${process.pid}.${crypto.randomUUID()}.tmp`;
  return (async () => {
    await fs.promises.writeFile(temporaryFile, snapshot, { encoding: "utf8", mode: 0o600 });
    try {
      await fs.promises.rename(temporaryFile, PRODUCTS_FILE);
    } catch (error) {
      await fs.promises.unlink(temporaryFile).catch(() => {});
      throw error;
    }
  })();
}

function validateProductImage(dataUrl) {
  const match = typeof dataUrl === "string"
    ? dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/)
    : null;
  if (!match) throw new HttpError(400, "Choose a PNG, JPEG, or WebP product image.");
  const image = Buffer.from(match[2], "base64");
  if (!image.length || image.length > MAX_PRODUCT_IMAGE_BYTES || image.toString("base64") !== match[2]) {
    throw new HttpError(400, "The product image must be smaller than 4 MB.");
  }
  const isPng = match[1] === "png" && image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = match[1] === "jpeg" && image[0] === 255 && image[1] === 216 && image[2] === 255;
  const isWebp = match[1] === "webp" &&
    image.toString("ascii", 0, 4) === "RIFF" &&
    image.toString("ascii", 8, 12) === "WEBP";
  if (!isPng && !isJpeg && !isWebp) throw new HttpError(400, "The selected file is not a valid image.");
  return { image, extension: match[1] === "jpeg" ? "jpg" : match[1] };
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(value));
}

function readJson(request, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    request.on("data", (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        reject(new HttpError(413, "Request is too large."));
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (tooLarge) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "Request must contain valid JSON."));
      }
    });
    request.on("error", reject);
  });
}

function checkSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return;
  let originHost;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Request origin is not allowed.");
  }
  if (originHost !== request.headers.host) throw new HttpError(403, "Request origin is not allowed.");
}

function getCookie(request, name) {
  const cookieHeader = request.headers.cookie || "";
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return cookie ? decodeURIComponent(cookie.slice(name.length + 1)) : "";
}

function getAdminSession(request) {
  const token = getCookie(request, SESSION_COOKIE);
  const expiresAt = sessions.get(token);
  if (!expiresAt || expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function passwordMatches(input) {
  const hash = (value) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(hash(input), hash(ADMIN_PASSWORD));
}

function requireAdmin(request) {
  if (!getAdminSession(request)) throw new HttpError(401, "Please sign in to manage orders.");
}

function validateOrder(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Order details must be sent as a JSON object.");
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (name.length < 2 || name.length > 100) throw new HttpError(400, "Enter a name between 2 and 100 characters.");
  if (!/^[+0-9().\-\s]{7,24}$/.test(phone)) throw new HttpError(400, "Enter a valid phone number.");
  if (address.length < 8 || address.length > 1000) throw new HttpError(400, "Enter a delivery address between 8 and 1000 characters.");
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > products.length) {
    throw new HttpError(400, "Your bag is empty or contains too many products.");
  }

  const quantities = new Map();
  for (const item of body.items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new HttpError(400, "One or more products in your bag are invalid.");
    }
    const product = products.find((entry) => entry.id === item.id);
    if (!product || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) {
      throw new HttpError(400, "One or more products in your bag are invalid.");
    }
    const nextQuantity = (quantities.get(product.id) || 0) + item.quantity;
    if (nextQuantity > 20) throw new HttpError(400, "A product quantity cannot exceed 20.");
    quantities.set(product.id, nextQuantity);
  }

  const items = [...quantities.entries()].map(([id, quantity]) => {
    const product = products.find((entry) => entry.id === id);
    return { id, name: product.name, type: product.type, unitPrice: product.price, quantity };
  });
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  if (itemCount > 50) throw new HttpError(400, "Your order exceeds the maximum item count.");
  const total = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  return { name, phone, address, items, total };
}

function buildOrderEmail(order) {
  const itemLines = order.items.map((item) =>
    `- ${item.name} (${item.type}) x ${item.quantity}: ₹${item.unitPrice * item.quantity}`,
  );
  return [
    "A new Haya Naturals order has been placed.",
    "",
    `Order: ${order.id}`,
    `Placed: ${order.createdAt}`,
    `Customer: ${order.customer.name}`,
    `Phone: ${order.customer.phone}`,
    `Delivery address: ${order.customer.address}`,
    "",
    "Items:",
    ...itemLines,
    "",
    `Subtotal: ₹${order.total}`,
    "",
    "Open the admin dashboard to manage this order.",
  ].join("\n");
}

async function attemptEmailNotification(order) {
  try {
    if (!RESEND_API_KEY || !RESEND_FROM_EMAIL) {
      throw new Error("Set RESEND_API_KEY and RESEND_FROM_EMAIL to enable email alerts.");
    }
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: RESEND_FROM_EMAIL,
        to: [ADMIN_EMAIL],
        subject: `New Haya Naturals order ${order.id.slice(0, 8).toUpperCase()}`,
        text: buildOrderEmail(order),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const details = (await response.text()).slice(0, 300);
      throw new Error(`Email provider returned HTTP ${response.status}: ${details}`);
    }
    order.notification = { status: "sent", sentAt: new Date().toISOString(), error: "" };
  } catch (error) {
    order.notification = {
      status: "failed",
      sentAt: "",
      error: String(error.message || error).slice(0, 500),
    };
    console.error(`Admin email notification failed for order ${order.id}: ${order.notification.error}`);
  }
  await persistOrders();
}

function getLoginAttempt(ip) {
  const attempt = loginAttempts.get(ip);
  if (!attempt || attempt.resetAt <= Date.now()) {
    loginAttempts.delete(ip);
    return { count: 0, resetAt: 0 };
  }
  return attempt;
}

function checkOrderRateLimit(ip) {
  const attempt = orderAttempts.get(ip);
  if (!attempt || attempt.resetAt <= Date.now()) {
    orderAttempts.set(ip, { count: 1, resetAt: Date.now() + RATE_LIMIT_WINDOW_MS });
    return;
  }
  if (attempt.count >= 5) throw new HttpError(429, "Too many orders were submitted. Please try again later.");
  attempt.count += 1;
}

function mimeType(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
  }[extension] || "";
}

async function serveStatic(pathname, response) {
  if (pathname === "/") pathname = "/index.html";
  if (pathname === "/admin" || pathname === "/admin/") pathname = "/admin.html";
  const filePath = path.resolve(ROOT, `.${pathname}`);
  const rootPrefix = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
  if (!filePath.startsWith(rootPrefix) || !mimeType(filePath) || pathname.split("/").some((part) => part.startsWith("."))) {
    throw new HttpError(404, "Page not found.");
  }
  let contents;
  try {
    contents = await fs.promises.readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT") throw new HttpError(404, "Page not found.");
    throw error;
  }
  response.writeHead(200, {
    "Content-Type": mimeType(filePath),
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  });
  response.end(contents);
}

async function serveProductImage(pathname, response) {
  const match = pathname.match(/^\/product-images\/([0-9a-f-]+\.(?:png|jpe?g|webp))$/);
  if (!match) throw new HttpError(404, "Image not found.");
  let contents;
  try {
    contents = await fs.promises.readFile(path.join(PRODUCT_IMAGES_DIR, match[1]));
  } catch (error) {
    if (error.code === "ENOENT") throw new HttpError(404, "Image not found.");
    throw error;
  }
  const extension = path.extname(match[1]).toLowerCase();
  const contentType = extension === ".jpg" || extension === ".jpeg"
    ? "image/jpeg"
    : extension === ".webp"
      ? "image/webp"
      : "image/png";
  response.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  response.end(contents);
}

async function handleRequest(request, response) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    throw new HttpError(400, "Invalid request URL.");
  }

  if (pathname === "/api/health" && request.method === "GET") {
    return sendJson(response, 200, { ok: true });
  }

  if (pathname === "/api/products" && request.method === "GET") {
    return sendJson(response, 200, { products });
  }

  if (pathname.startsWith("/product-images/") && request.method === "GET") {
    return serveProductImage(pathname, response);
  }

  if (pathname === "/api/orders" && request.method === "POST") {
    checkSameOrigin(request);
    checkOrderRateLimit(request.socket.remoteAddress || "unknown");
    const details = validateOrder(await readJson(request));
    const order = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: "pending",
      customer: { name: details.name, phone: details.phone, address: details.address },
      items: details.items,
      total: details.total,
      notification: { status: "pending", sentAt: "", error: "" },
    };
    orders.unshift(order);
    await persistOrders();
    await attemptEmailNotification(order);
    return sendJson(response, 201, {
      orderId: order.id,
      status: order.status,
      notificationStatus: order.notification.status,
    });
  }

  if (pathname === "/api/admin/session" && request.method === "GET") {
    return sendJson(response, 200, { authenticated: getAdminSession(request) });
  }

  if (pathname === "/api/admin/login" && request.method === "POST") {
    checkSameOrigin(request);
    const ip = request.socket.remoteAddress || "unknown";
    const attempt = getLoginAttempt(ip);
    if (attempt.count >= 5) throw new HttpError(429, "Too many sign-in attempts. Try again in 15 minutes.");
    if (ADMIN_PASSWORD.length < 12) {
      throw new HttpError(503, "Admin access is not configured. Set ADMIN_PASSWORD in the server environment.");
    }
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(400, "Sign-in details must be sent as a JSON object.");
    }
    const password = typeof body.password === "string" ? body.password : "";
    if (!passwordMatches(password)) {
      loginAttempts.set(ip, {
        count: attempt.count + 1,
        resetAt: attempt.resetAt || Date.now() + 15 * 60 * 1000,
      });
      throw new HttpError(401, "The password was not correct.");
    }
    loginAttempts.delete(ip);
    const token = crypto.randomBytes(32).toString("base64url");
    sessions.set(token, Date.now() + SESSION_TTL_MS);
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    return sendJson(response, 200, { authenticated: true }, {
      "Set-Cookie": `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}`,
    });
  }

  if (pathname === "/api/admin/logout" && request.method === "POST") {
    checkSameOrigin(request);
    sessions.delete(getCookie(request, SESSION_COOKIE));
    return sendJson(response, 200, { authenticated: false }, {
      "Set-Cookie": `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
    });
  }

  if (pathname === "/api/admin/orders" && request.method === "GET") {
    requireAdmin(request);
    return sendJson(response, 200, { orders });
  }

  if (pathname === "/api/admin/products" && request.method === "GET") {
    requireAdmin(request);
    return sendJson(response, 200, { products });
  }

  if (pathname === "/api/admin/products" && request.method === "POST") {
    checkSameOrigin(request);
    requireAdmin(request);
    const body = await readJson(request, MAX_PRODUCT_IMAGE_BYTES * 2);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(400, "Product details must be sent as a JSON object.");
    }
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const type = typeof body.type === "string" ? body.type.trim() : "";
    const category = typeof body.category === "string" ? body.category.trim() : "";
    const size = typeof body.size === "string" ? body.size.trim() : "";
    const note = typeof body.note === "string" ? body.note.trim() : "";
    if (name.length < 1 || name.length > 80) {
      throw new HttpError(400, "Enter a product name between 1 and 80 characters.");
    }
    if (type.length < 1 || type.length > 80) {
      throw new HttpError(400, "Enter a product type between 1 and 80 characters.");
    }
    if (!category || category.length > 40) {
      throw new HttpError(400, "Enter a valid product category.");
    }
    if (size.length < 1 || size.length > 40) {
      throw new HttpError(400, "Enter a size between 1 and 40 characters.");
    }
    if (note.length < 1 || note.length > 120) {
      throw new HttpError(400, "Enter a product note between 1 and 120 characters.");
    }
    if (!Number.isSafeInteger(body.price) || body.price < 1 || body.price > 1000000) {
      throw new HttpError(400, "Enter a whole-number price between ₹1 and ₹1,000,000.");
    }
    if (!body.imageData) throw new HttpError(400, "Choose a product picture.");

    const validatedImage = validateProductImage(body.imageData);
    const filename = `${crypto.randomUUID()}.${validatedImage.extension}`;
    await fs.promises.writeFile(path.join(PRODUCT_IMAGES_DIR, filename), validatedImage.image, { flag: "wx", mode: 0o600 });

    const baseId = name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || "product";
    let id = baseId;
    let suffix = 2;
    while (products.some((product) => product.id === id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }

    const product = {
      id,
      name,
      type,
      category,
      price: body.price,
      size,
      image: `/product-images/${filename}`,
      note,
    };
    const create = productWriteQueue.then(async () => {
      const updatedProducts = [...products, product];
      await persistProducts(updatedProducts);
      products = updatedProducts;
      return product;
    });
    productWriteQueue = create.catch(() => {});
    try {
      const createdProduct = await create;
      return sendJson(response, 201, { product: createdProduct });
    } catch (error) {
      await fs.promises.unlink(path.join(PRODUCT_IMAGES_DIR, filename)).catch(() => {});
      throw error;
    }
  }

  const productMatch = pathname.match(/^\/api\/admin\/products\/([a-z0-9-]+)$/);
  if (productMatch && request.method === "PATCH") {
    checkSameOrigin(request);
    requireAdmin(request);
    const body = await readJson(request, MAX_PRODUCT_IMAGE_BYTES * 2);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(400, "Product details must be sent as a JSON object.");
    }
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 1 || name.length > 80) {
      throw new HttpError(400, "Enter a product name between 1 and 80 characters.");
    }
    if (!Number.isSafeInteger(body.price) || body.price < 1 || body.price > 1000000) {
      throw new HttpError(400, "Enter a whole-number price between ₹1 and ₹1,000,000.");
    }
    const currentProduct = products.find((entry) => entry.id === productMatch[1]);
    if (!currentProduct) throw new HttpError(404, "Product not found.");

    let image = currentProduct.image;
    let imageFile;
    if (body.imageData) {
      const validatedImage = validateProductImage(body.imageData);
      const filename = `${crypto.randomUUID()}.${validatedImage.extension}`;
      await fs.promises.writeFile(path.join(PRODUCT_IMAGES_DIR, filename), validatedImage.image, { flag: "wx", mode: 0o600 });
      image = `/product-images/${filename}`;
      imageFile = filename;
    }

    const update = productWriteQueue.then(async () => {
      const productIndex = products.findIndex((entry) => entry.id === productMatch[1]);
      if (productIndex === -1) throw new HttpError(404, "Product not found.");
      const updatedProduct = {
        ...products[productIndex],
        name,
        price: body.price,
        image: imageFile ? image : products[productIndex].image,
      };
      const updatedProducts = products.map((product, index) => index === productIndex ? updatedProduct : product);
      await persistProducts(updatedProducts);
      products = updatedProducts;
      return updatedProduct;
    });
    productWriteQueue = update.catch(() => {});
    try {
      const product = await update;
      return sendJson(response, 200, { product });
    } catch (error) {
      if (imageFile) await fs.promises.unlink(path.join(PRODUCT_IMAGES_DIR, imageFile)).catch(() => {});
      throw error;
    }
  }

  const statusMatch = pathname.match(/^\/api\/admin\/orders\/([0-9a-f-]+)$/i);
  if (statusMatch && request.method === "PATCH") {
    checkSameOrigin(request);
    requireAdmin(request);
    const order = orders.find((entry) => entry.id === statusMatch[1]);
    if (!order) throw new HttpError(404, "Order not found.");
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(400, "Order status must be sent as a JSON object.");
    }
    if (!ORDER_STATUSES.has(body.status)) throw new HttpError(400, "Choose a valid order status.");
    order.status = body.status;
    order.updatedAt = new Date().toISOString();
    await persistOrders();
    return sendJson(response, 200, { order });
  }

  const notifyMatch = pathname.match(/^\/api\/admin\/orders\/([0-9a-f-]+)\/notify$/i);
  if (notifyMatch && request.method === "POST") {
    checkSameOrigin(request);
    requireAdmin(request);
    const order = orders.find((entry) => entry.id === notifyMatch[1]);
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.notification.status === "sent") throw new HttpError(409, "The admin email for this order was already sent.");
    await attemptEmailNotification(order);
    return sendJson(response, 200, { notification: order.notification });
  }

  if (pathname.startsWith("/api/")) throw new HttpError(404, "API endpoint not found.");
  return serveStatic(pathname, response);
}

const server = http.createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) console.error("Request failed:", error);
    if (!response.headersSent) sendJson(response, status, {
      error: status >= 500 ? "The server could not complete this request." : error.message,
    });
    else response.destroy();
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Haya Naturals is running at http://localhost:${PORT}`);
  if (!ADMIN_PASSWORD) console.warn("Admin dashboard sign-in is disabled until ADMIN_PASSWORD is configured.");
  if (!RESEND_API_KEY || !RESEND_FROM_EMAIL) console.warn("Admin email alerts are disabled until Resend is configured.");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    console.log(`Received ${signal}; closing the server.`);
    server.close((error) => {
      if (error) {
        console.error("Could not close the server cleanly.", error);
        process.exitCode = 1;
      }
    });
  });
}
