const loginPanel = document.querySelector("#login-panel");
const dashboard = document.querySelector("#dashboard");
const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
const dashboardError = document.querySelector("#dashboard-error");
const orderList = document.querySelector("#order-list");
const productList = document.querySelector("#product-list");
const productsError = document.querySelector("#products-error");
const addProductForm = document.querySelector("#add-product-form");
const showAddProduct = document.querySelector("#show-add-product");
const cancelAddProduct = document.querySelector("#cancel-add-product");
const emptyOrders = document.querySelector("#empty-orders");
const toast = document.querySelector("#admin-toast");
const price = (amount) => `₹${Number(amount).toLocaleString("en-IN")}`;
let toastTimeout;
let knownOrderIds;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove("is-visible"), 2600);
}

function renderOrders(orders) {
  if (knownOrderIds && orders.some((order) => !knownOrderIds.has(order.id))) {
    showToast("A new customer order has arrived.");
  }
  knownOrderIds = new Set(orders.map((order) => order.id));
  document.querySelector("#order-count").textContent = orders.length;
  document.querySelector("#pending-count").textContent =
    `${orders.filter((order) => order.status === "pending").length} need attention`;
  emptyOrders.hidden = orders.length > 0;
  orderList.innerHTML = orders.map((order) => {
    const createdAt = new Date(order.createdAt).toLocaleString();
    const notificationStatus = order.notification.status;
    const notificationLabel = notificationStatus === "sent"
      ? "Admin email sent"
      : notificationStatus === "pending"
        ? "Admin email pending"
        : "Admin email failed";
    const options = ["pending", "processing", "shipped", "delivered", "cancelled"]
      .map((status) => `<option value="${status}" ${status === order.status ? "selected" : ""}>${status[0].toUpperCase()}${status.slice(1)}</option>`)
      .join("");
    const items = order.items.map((item) =>
      `<li>${escapeHtml(item.name)} × ${item.quantity} — ${price(item.unitPrice * item.quantity)}</li>`,
    ).join("");
    const retry = notificationStatus === "sent"
      ? ""
      : `<button class="retry-email" type="button" data-notify="${escapeHtml(order.id)}">Retry email</button>`;
    const notificationError = notificationStatus === "failed"
      ? `<small class="notification-error">${escapeHtml(order.notification.error || "Check the email provider configuration.")}</small>`
      : "";

    return `
      <article class="order-card">
        <div class="order-card__head">
          <div>
            <h2>Order #${escapeHtml(order.id.slice(0, 8).toUpperCase())}</h2>
            <span class="order-card__date">${escapeHtml(createdAt)}</span>
          </div>
          <span class="order-total">${price(order.total)}</span>
        </div>
        <div class="order-card__body">
          <section>
            <h3>Customer & delivery</h3>
            <p><strong>${escapeHtml(order.customer.name)}</strong></p>
            <p>${escapeHtml(order.customer.phone)}</p>
            <p>${escapeHtml(order.customer.address)}</p>
          </section>
          <section>
            <h3>Items</h3>
            <ul class="order-card__items">${items}</ul>
          </section>
        </div>
        <div class="order-card__foot">
          <div class="status-group">
            <label for="status-${escapeHtml(order.id)}">Order status</label>
            <select class="status-select" id="status-${escapeHtml(order.id)}" data-status="${escapeHtml(order.id)}">${options}</select>
          </div>
          <div class="status-group">
            <span class="notification-state ${notificationStatus === "sent" ? "" : "is-failed"}">${notificationLabel}</span>
            ${notificationError}
            ${retry}
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function renderProducts(products) {
  productList.innerHTML = products.map((product) => `
    <form class="product-editor" data-product="${escapeHtml(product.id)}">
      <img class="product-editor__image" src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" />
      <div class="product-editor__fields">
        <label>Product name
          <input name="name" value="${escapeHtml(product.name)}" maxlength="80" required />
        </label>
        <label>Price (₹)
          <input name="price" type="number" min="1" max="1000000" step="1" value="${product.price}" required />
        </label>
        <label>Product picture
          <input name="image" type="file" accept="image/png,image/jpeg,image/webp" />
          <small>PNG, JPEG, or WebP; up to 4 MB</small>
        </label>
      </div>
      <button class="button button--dark product-editor__save" type="submit">Save changes</button>
    </form>
  `).join("");
}

async function loadOrders() {
  dashboardError.hidden = true;
  try {
    const result = await request("/api/admin/orders");
    renderOrders(result.orders);
  } catch (error) {
    dashboardError.textContent = error.message;
    dashboardError.hidden = false;
  }
}

async function loadProducts() {
  productsError.hidden = true;
  try {
    const result = await request("/api/admin/products");
    renderProducts(result.products);
  } catch (error) {
    productsError.textContent = error.message;
    productsError.hidden = false;
  }
}

function showDashboard() {
  loginPanel.hidden = true;
  dashboard.hidden = false;
  loadOrders();
  loadProducts();
}

async function checkSession() {
  try {
    const result = await request("/api/admin/session");
    if (result.authenticated) showDashboard();
  } catch (error) {
    loginError.textContent = location.protocol === "file:"
      ? "Run npm start, then open http://localhost:3000/admin to manage orders."
      : error.message;
    loginError.hidden = false;
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.hidden = true;
  const button = loginForm.querySelector("button");
  button.disabled = true;
  try {
    const password = new FormData(loginForm).get("password");
    await request("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    });
    loginForm.reset();
    showDashboard();
  } catch (error) {
    loginError.textContent = error.message;
    loginError.hidden = false;
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#refresh-orders").addEventListener("click", () => {
  loadOrders();
  loadProducts();
});
document.querySelector("#sign-out").addEventListener("click", async () => {
  try {
    await request("/api/admin/logout", { method: "POST", body: "{}" });
    dashboard.hidden = true;
    loginPanel.hidden = false;
  } catch (error) {
    showToast(error.message);
  }
});

showAddProduct.addEventListener("click", () => {
  addProductForm.hidden = false;
  showAddProduct.hidden = true;
  addProductForm.elements.name.focus();
});

cancelAddProduct.addEventListener("click", () => {
  addProductForm.reset();
  addProductForm.hidden = true;
  showAddProduct.hidden = false;
});

addProductForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  productsError.hidden = true;
  const button = addProductForm.querySelector('button[type="submit"]');
  const imageFile = addProductForm.elements.image.files[0];
  button.disabled = true;
  button.textContent = "Adding…";
  try {
    const reader = new FileReader();
    const imageData = await new Promise((resolve, reject) => {
      reader.addEventListener("load", () => resolve(reader.result));
      reader.addEventListener("error", () => reject(new Error("The selected picture could not be read.")));
      reader.readAsDataURL(imageFile);
    });
    await request("/api/admin/products", {
      method: "POST",
      body: JSON.stringify({
        name: addProductForm.elements.name.value,
        type: addProductForm.elements.type.value,
        category: addProductForm.elements.category.value,
        price: Number(addProductForm.elements.price.value),
        size: addProductForm.elements.size.value,
        note: addProductForm.elements.note.value,
        imageData,
      }),
    });
    addProductForm.reset();
    addProductForm.hidden = true;
    showAddProduct.hidden = false;
    showToast("Product added.");
    await loadProducts();
  } catch (error) {
    productsError.textContent = error.message;
    productsError.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = "Add product";
  }
});

orderList.addEventListener("change", async (event) => {
  const select = event.target.closest("[data-status]");
  if (!select) return;
  try {
    await request(`/api/admin/orders/${encodeURIComponent(select.dataset.status)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: select.value }),
    });
    showToast("Order status updated.");
  } catch (error) {
    showToast(error.message);
    loadOrders();
  }
});

productList.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-product]");
  if (!form) return;
  event.preventDefault();
  productsError.hidden = true;
  const button = form.querySelector(".product-editor__save");
  const imageFile = form.elements.image.files[0];
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    const imageData = imageFile
      ? await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("load", () => resolve(reader.result));
        reader.addEventListener("error", () => reject(new Error("The selected picture could not be read.")));
        reader.readAsDataURL(imageFile);
      })
      : "";
    await request(`/api/admin/products/${encodeURIComponent(form.dataset.product)}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: form.elements.name.value,
        price: Number(form.elements.price.value),
        imageData,
      }),
    });
    showToast("Product updated.");
    await loadProducts();
  } catch (error) {
    productsError.textContent = error.message;
    productsError.hidden = false;
    button.disabled = false;
    button.textContent = "Save changes";
  }
});

orderList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-notify]");
  if (!button) return;
  button.disabled = true;
  try {
    const result = await request(`/api/admin/orders/${encodeURIComponent(button.dataset.notify)}/notify`, {
      method: "POST",
      body: "{}",
    });
    showToast(result.notification.status === "sent" ? "Admin email sent." : result.notification.error);
    await loadOrders();
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
  }
});

checkSession();
setInterval(() => {
  if (!dashboard.hidden) loadOrders();
}, 30000);
