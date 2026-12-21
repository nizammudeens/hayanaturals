# Haya Naturals store

The storefront submits orders to a small Node.js server. Orders are saved in `data/orders.json`, and product details are saved in `data/products.json` with uploaded product pictures in `data/product-images/`. Both appear in the admin dashboard at `/admin`; orders trigger an email alert when Resend is configured.

## Run locally

1. Install Node.js 18.17 or newer.
2. Copy `.env.example` to `.env`.
3. Set a unique `ADMIN_PASSWORD` of at least 12 characters.
4. Create a Resend account, verify a sender domain, and add its API key plus verified sender address to `.env`.
5. Run `npm start` and open `http://localhost:3000`.
6. Open `http://localhost:3000/admin` to sign in and manage orders.

After signing in, use the Products section to change a product's name or whole-number price, or upload a replacement PNG, JPEG, or WebP picture (up to 4 MB). Save changes to publish them to the storefront. Keep the `DATA_DIR` storage persistent in production so product edits and uploaded pictures survive redeployments.

The admin email defaults to `hasanhafsah4@gmail.com`. Set `ADMIN_EMAIL` in `.env` to change it. Orders can be submitted without Resend configured, but email alerts will be marked as failed in the dashboard. Configure Resend and use **Retry email** on an order to resend its alert.

## Deploy on Render

1. Push this project to a GitHub repository. Do not commit `.env`; it is ignored.
2. In Render, choose **New → Blueprint**, connect the repository, and apply the included `render.yaml`.
3. Use the paid `0.5c-512mb` web-service plan configured there. The free web plan sleeps after inactivity and does not support persistent disks, so it cannot provide an always-on service or preserve these file-based orders.
4. When Render prompts for Blueprint secrets, set a unique `ADMIN_PASSWORD`, your `RESEND_API_KEY`, and a `RESEND_FROM_EMAIL` on a domain verified with Resend. The admin recipient is `hasanhafsah4@gmail.com`.
5. Wait for the health check at `/api/health` to pass. Your public store URL is the Render service's `onrender.com` address; the admin dashboard is at `/admin`.

The Blueprint mounts a persistent disk at `/var/data`, where the server saves orders. A single service instance is intentional because this file-based order store and disk are not shared across instances. Keep the disk attached when deploying, and do not change `DATA_DIR` unless you also update the disk mount path.

An always-on paid instance stays available while the Render service and account are in good standing; no hosting plan can guarantee zero downtime. Review Render's current compute and disk pricing before deploying.

The admin password and email API key must stay in server environment variables; never put them in browser JavaScript. Order totals and product prices are recalculated by the server.
