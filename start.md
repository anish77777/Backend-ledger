# Backend Ledger Startup Guide

Use this file when starting the project again or when the Gmail refresh token
expires.

## 1. Open the Project

In PowerShell:

```powershell
cd "C:\Users\Ashek\Desktop\Backend Ledger"
```

## 2. Install Dependencies

Run this after cloning the project or when `node_modules` is missing:

```powershell
npm install
```

## 3. Check `.env`

The local `.env` file should contain these variable names:

```env
PORT=3000
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_private_jwt_secret

GMAIL_USER=the_gmail_account_used_during_oauth_consent
GMAIL_FROM="Backend Ledger <the_same_gmail_address>"
GOOGLE_CLIENT_ID=your_google_cloud_oauth_client_id
GOOGLE_CLIENT_SECRET=your_google_cloud_oauth_client_secret
GOOGLE_REFRESH_TOKEN=your_current_private_refresh_token
```

Never put real secrets in this file, the README, screenshots, chat, or Git.
Store them only in `.env`. The repository's `.gitignore` already excludes
`.env` and `.env.*`.

## 4. Start the Server

Development mode with automatic restart:

```powershell
npm run dev
```

Normal mode:

```powershell
npm start
```

A successful startup should show:

```text
Server running on port 3000
MongoDB Connected
Gmail transporter verified
```

The local API base URL is:

```text
http://localhost:3000
```

While nodemon is running, enter `rs` to restart it after changing `.env`:

```text
rs
```

## 5. Renew an Expired Gmail Refresh Token

Renew the token when startup shows one of these messages:

```text
invalid_grant: Token has been expired or revoked
unauthorized_client: Unauthorized
```

### A. Check the Google Cloud OAuth Client

1. Open Google Cloud Console.
2. Select the project used by Backend Ledger.
3. Open **APIs & Services > Credentials**.
4. Open the OAuth 2.0 Client ID used in `.env`.
5. Add this **Authorized redirect URI** if it is missing:

```text
https://developers.google.com/oauthplayground
```

6. Under the OAuth consent screen/audience settings, add `GMAIL_USER` as a
   **Test user** when the application is in Testing mode.

### B. Configure OAuth Playground

1. Open <https://developers.google.com/oauthplayground/>.
2. Click the gear icon in the top-right.
3. Enable **Use your own OAuth credentials**.
4. Enter the exact `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from `.env`.
5. Set **Access type** to **Offline**.
6. Set **Force prompt** to **Consent Screen**.
7. Close the settings panel.

The OAuth client used in Playground must be the same client used by Nodemailer.
A refresh token generated for a different client produces
`unauthorized_client`.

### C. Authorize Gmail SMTP

In OAuth Playground Step 1, enter this scope:

```text
https://mail.google.com/
```

Then:

1. Click **Authorize APIs**.
2. Sign in with the exact Gmail address stored in `GMAIL_USER`.
3. If Google shows an unverified-app warning, continue only when the displayed
   application is the Google Cloud project you created.
4. Approve access.

### D. Exchange the Code

1. In OAuth Playground Step 2, click
   **Exchange authorization code for tokens**.
2. Copy only the newly generated **Refresh token**.
3. Do not copy the authorization code or temporary access token into `.env`.
4. Replace the old local value:

```env
GOOGLE_REFRESH_TOKEN=your_new_private_refresh_token
```

5. Save `.env`.
6. Restart nodemon with `rs`, or stop and run `npm run dev` again.

Expected result:

```text
Gmail transporter verified
```

## 6. OAuth Safety and Expiration Notes

- A refresh token is a secret credential. Never paste it into chat or commit it
  to Git.
- If a refresh token is exposed, revoke the application's access from
  <https://myaccount.google.com/permissions> and generate a new token.
- OAuth authorizations created while the consent screen is in Testing mode can
  expire after seven days.
- OAuth Playground's default credentials can produce short-lived refresh
  tokens. Always enable **Use your own OAuth credentials**.
- `GMAIL_USER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and
  `GOOGLE_REFRESH_TOKEN` must all belong to the same authorized setup.

## 7. Common Startup Errors

### `ERR_MODULE_NOT_FOUND`

Local ES-module imports must include `.js`, and the path must match the real
filename exactly:

```js
import ledgerModel from "../models/ledger.model.js";
```

### `invalid_grant`

The refresh token expired, was revoked, or no longer matches the authorization.
Repeat the token-renewal steps above.

### `unauthorized_client`

The refresh token was generated using a different OAuth Client ID. Enable
**Use your own OAuth credentials** in Playground and regenerate the token using
the exact credentials from `.env`.

### MongoDB transaction errors

Multi-document MongoDB transactions require a replica set. MongoDB Atlas
provides this; a standalone local MongoDB server does not support the complete
atomic debit/credit flow.
