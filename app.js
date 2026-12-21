const STORE_EMAIL = "hasanhafsah4@gmail.com";
const INSTAGRAM_USERNAME = "haya.naturals";

let products = [
  { id: "bloom-oil", name: "Bloom", type: "Hair oil", category: "hair-oil", price: 199, size: "100 ml", image: "assets/bloom-oil.png", note: "Nourish · Soften · Shine" },
  { id: "herbal-harmony", name: "Herbal Harmony", type: "Hair oil", category: "hair-oil", price: 199, size: "100 ml", image: "assets/herbal-harmony-oil.png", note: "Balance · Nourish · Protect" },
  { id: "root-revival", name: "Root Revival", type: "Hair oil", category: "hair-oil", price: 199, size: "100 ml", image: "assets/root-revival-oil.png", note: "Strengthen · Nourish · Revive" },
  { id: "pure-glow", name: "Pure Glow", type: "Herbal face pack", category: "face-pack", price: 185, size: "100 g", image: "assets/pure-glow-face-pack.png", note: "Purify · Brighten · Revitalize" },
  { id: "fresh-bloom", name: "Fresh Bloom", type: "Herbal face pack", category: "face-pack", price: 185, size: "100 g", image: "assets/fresh-bloom-face-pack.png", note: "Nourish · Hydrate · Rejuvenate" },
  { id: "herbal-restore", name: "Herbal Restore Pack", type: "Hair pack", category: "hair-pack", price: 185, size: "100 g", image: "assets/herbal-restore-hair-pack.png", note: "Repair · Rejuvenate · Strengthen" },
  { id: "crown-care", name: "Crown Care", type: "Hair pack", category: "hair-pack", price: 185, size: "100 g", image: "assets/crown-care-hair-pack.png", note: "Nourish · Strengthen · Revitalize" },
];

const formatPrice = (amount) => `₹${amount.toLocaleString("en-IN")}`;
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
})[character]);
const grid = document.querySelector("#product-grid");
const cartDrawer = document.querySelector("#cart-drawer");
const cartBackdrop = document.querySelector("#cart-backdrop");
const cartItems = document.querySelector("#cart-items");
const cartEmpty = document.querySelector("#cart-empty");
const cartFooter = document.querySelector("#cart-footer");
const orderDialog = document.querySelector("#order-dialog");
const toast = document.querySelector("#toast");
let cart = loadCart();
let activeFilter = "all";
let toastTimeout;

function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem("haya-cart") || "{}");
    return Object.fromEntries(
      Object.entries(saved).filter(([id, quantity]) =>
        products.some((product) => product.id === id) &&
        Number.isInteger(quantity) &&
        quantity > 0
      ),
    );
  } catch (error) {
    console.error("Could not read the saved shopping bag.", error);
    return {};
  }
}

function saveCart() {
  try {
    localStorage.setItem("haya-cart", JSON.stringify(cart));
  } catch (error) {
    console.error("Could not save the shopping bag.", error);
    showToast("Your bag could not be saved in this browser.");
  }
}

function renderProducts() {
  const visibleProducts = activeFilter === "all"
    ? products
    : products.filter((product) => product.category === activeFilter);

  grid.innerHTML = visibleProducts.map((product) => `
    <article class="product-card">
      <div class="product-card__image">
        <img src="${escapeHtml(product.image)}" alt="Haya Naturals ${escapeHtml(product.name)} ${escapeHtml(product.type)}" loading="lazy" />
        <span class="product-card__tag">${escapeHtml(product.type)} · ${escapeHtml(product.size)}</span>
        <button class="quick-add" type="button" data-add="${escapeHtml(product.id)}" aria-label="Add ${escapeHtml(product.name)} to bag">+</button>
      </div>
      <div class="product-card__info">
        <div>
          <h3 class="product-card__name">${escapeHtml(product.name)}</h3>
          <span class="product-card__type">${escapeHtml(product.note)}</span>
        </div>
        <span class="product-card__price">${formatPrice(product.price)}</span>
      </div>
    </article>
  `).join("");
}

function getCartLines() {
  return Object.entries(cart)
    .map(([id, quantity]) => ({ product: products.find((item) => item.id === id), quantity }))
    .filter((line) => line.product);
}

function getSubtotal() {
  return getCartLines().reduce((sum, line) => sum + line.product.price * line.quantity, 0);
}

function renderCart() {
  const lines = getCartLines();
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  document.querySelector("#cart-count").textContent = count;
  cartItems.innerHTML = lines.map(({ product, quantity }) => `
    <div class="cart-item">
      <img src="${escapeHtml(product.image)}" alt="" />
      <div>
        <h3>${escapeHtml(product.name)}</h3>
        <span class="cart-item__price">${formatPrice(product.price)} · ${escapeHtml(product.size)}</span>
        <div class="quantity-control" aria-label="Quantity for ${escapeHtml(product.name)}">
          <button type="button" data-change="${escapeHtml(product.id)}" data-delta="-1" aria-label="Remove one ${escapeHtml(product.name)}">−</button>
          <span>${quantity}</span>
          <button type="button" data-change="${escapeHtml(product.id)}" data-delta="1" aria-label="Add one ${escapeHtml(product.name)}">+</button>
        </div>
      </div>
      <span class="cart-item__subtotal">${formatPrice(product.price * quantity)}</span>
    </div>
  `).join("");
  cartEmpty.classList.toggle("is-visible", lines.length === 0);
  cartFooter.hidden = lines.length === 0;
  document.querySelector("#cart-total").textContent = formatPrice(getSubtotal());
  document.querySelector("#order-total").textContent = formatPrice(getSubtotal());
}

function addToCart(id) {
  cart[id] = (cart[id] || 0) + 1;
  saveCart();
  renderCart();
  showToast(`${products.find((product) => product.id === id).name} added to your bag.`);
}

function changeQuantity(id, delta) {
  const nextQuantity = (cart[id] || 0) + delta;
  if (nextQuantity <= 0) delete cart[id];
  else cart[id] = nextQuantity;
  saveCart();
  renderCart();
}

function setCartOpen(open) {
  cartDrawer.classList.toggle("is-open", open);
  cartDrawer.setAttribute("aria-hidden", String(!open));
  cartBackdrop.hidden = !open;
  document.body.classList.toggle("has-overlay", open);
  if (open) document.querySelector("#close-cart").focus();
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove("is-visible"), 2400);
}

document.querySelector("#year").textContent = new Date().getFullYear();
document.querySelector("#footer-email").href = `mailto:${STORE_EMAIL}`;
document.querySelector("#footer-instagram").href = `https://instagram.com/${INSTAGRAM_USERNAME}`;
renderProducts();
renderCart();

async function loadProducts() {
  try {
    const response = await fetch("/api/products");
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Product updates could not be loaded.");
    if (!Array.isArray(result.products)) throw new Error("The product list from the server is invalid.");
    products = result.products;
    renderProducts();
    renderCart();
  } catch (error) {
    console.error("Could not load products from the store.", error);
    showToast(error.message || "Product updates could not be loaded.");
  }
}

loadProducts();

document.querySelectorAll(".filter-chip").forEach((button) => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter;
    document.querySelectorAll(".filter-chip").forEach((chip) => chip.classList.toggle("is-active", chip === button));
    renderProducts();
  });
});

grid.addEventListener("click", (event) => {
  const addButton = event.target.closest("[data-add]");
  if (addButton) addToCart(addButton.dataset.add);
});

cartItems.addEventListener("click", (event) => {
  const quantityButton = event.target.closest("[data-change]");
  if (quantityButton) changeQuantity(quantityButton.dataset.change, Number(quantityButton.dataset.delta));
});

document.querySelector("#open-cart").addEventListener("click", () => setCartOpen(true));
document.querySelector("#close-cart").addEventListener("click", () => setCartOpen(false));
cartBackdrop.addEventListener("click", () => setCartOpen(false));
document.querySelector("#continue-shopping").addEventListener("click", () => {
  setCartOpen(false);
  document.querySelector("#shop").scrollIntoView({ behavior: "smooth" });
});
document.querySelector("#checkout-button").addEventListener("click", () => {
  setCartOpen(false);
  document.querySelector("#order-error").hidden = true;
  orderDialog.showModal();
});
document.querySelector("#close-order").addEventListener("click", () => orderDialog.close());
document.querySelector("#close-success").addEventListener("click", () => orderDialog.close());
orderDialog.addEventListener("click", (event) => {
  if (event.target === orderDialog) orderDialog.close();
});

const orderForm = document.querySelector("#order-form");
const orderSuccess = document.querySelector("#order-success");

orderDialog.addEventListener("close", () => {
  orderForm.reset();
  orderForm.hidden = false;
  orderSuccess.hidden = true;
  document.querySelector("#order-error").hidden = true;
  document.querySelector("#place-order").disabled = false;
  document.querySelector("#place-order").innerHTML = 'Place order <span aria-hidden="true">↗</span>';
});

orderForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (getCartLines().length === 0) {
    orderDialog.close();
    showToast("Add a product to your bag before placing an order.");
    return;
  }
  const errorMessage = document.querySelector("#order-error");
  const submitButton = document.querySelector("#place-order");
  errorMessage.hidden = true;
  submitButton.disabled = true;
  submitButton.textContent = "Sending order…";
  try {
    const formData = new FormData(orderForm);
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formData.get("name"),
        phone: formData.get("phone"),
        address: formData.get("address"),
        items: getCartLines().map(({ product, quantity }) => ({ id: product.id, quantity })),
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Order service unavailable. Please try again.");

    cart = {};
    saveCart();
    renderCart();
    orderForm.hidden = true;
    orderSuccess.hidden = false;
    const message = result.notificationStatus === "sent"
      ? `Order #${result.orderId.slice(0, 8).toUpperCase()} is with our team. We’ll contact you shortly to confirm delivery.`
      : `Order #${result.orderId.slice(0, 8).toUpperCase()} is saved, but the admin email alert did not send. Your order is in the dashboard.`;
    document.querySelector("#order-success-message").textContent = message;
  } catch (error) {
    console.error("Could not submit the order.", error);
    errorMessage.textContent = location.protocol === "file:"
      ? "Start the store with npm start, then open http://localhost:3000 to place an order."
      : error.message || "We couldn't place your order. Please try again.";
    errorMessage.hidden = false;
    submitButton.disabled = false;
    submitButton.innerHTML = 'Place order <span aria-hidden="true">↗</span>';
  }
});
