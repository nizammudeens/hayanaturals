const loginPanel = document.querySelector("#login-panel");
const dashboard = document.querySelector("#dashboard");
const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
const dashboardError = document.querySelector("#dashboard-error");
const orderList = document.querySelector("#order-list");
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

function showDashboard() {
  loginPanel.hidden = true;
  dashboard.hidden = false;
  loadOrders();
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

document.querySelector("#refresh-orders").addEventListener("click", loadOrders);
document.querySelector("#sign-out").addEventListener("click", async () => {
  try {
    await request("/api/admin/logout", { method: "POST", body: "{}" });
    dashboard.hidden = true;
    loginPanel.hidden = false;
  } catch (error) {
    showToast(error.message);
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
