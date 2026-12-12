# Gmail email import: what you need and how to set it up

PaperPilot can check Gmail inboxes and turn every PDF invoice that arrives as an attachment
into an invoice, read the same way as an upload. One organization can connect several Gmail
accounts. Until the steps below are done, the organization's Mailboxes tab says
"Email import is not configured." That is expected.

## What you need

| What | Where it comes from |
|---|---|
| A Google account that can use Google Cloud | console.cloud.google.com |
| A Google Cloud project with the Gmail API turned on | step 1 and 2 |
| A Google sign-in client: **Client ID** and **Client secret** | step 5 |
| An encryption key for the stored Google tokens (`MAILBOX_KEY`) | step 6 |
| The address Google sends people back to (`GOOGLE_REDIRECT_URI`) | step 5 and 7 |
| Gemini billing turned on, for more than 20 reads a day | Google AI Studio |
| The Gmail accounts you want to connect, and their passwords (each owner signs in once) | you |

## Steps 0 to 10

### Step 0: Choose the kind of Google app

- **Internal:** every Gmail account you will connect belongs to your own Google Workspace
  (for example `name@yourcompany.com`). No review by Google, and connections do not expire.
  Choose this if you can.
- **External:** you will connect ordinary `@gmail.com` accounts or accounts of other
  companies. While the app is in "Testing", only the test users you add can connect (up to 100),
  and Google ends each connection after 7 days. The mailbox then shows "needs sign-in again".
  To remove those limits, Google must verify the app and a yearly security assessment is needed,
  because PaperPilot reads mail.

### Step 1: Create or pick a Google Cloud project

Open console.cloud.google.com, sign in, and use the project picker at the top to create a project
(for example "PaperPilot") or pick an existing one.

### Step 2: Turn on the Gmail API

Menu → **APIs & Services → Library** → search **Gmail API** → **Enable**.

### Step 3: Set up the sign-in screen

Menu → **Google Auth Platform** → **Get started**:

1. App name: PaperPilot. User support email: your email.
2. Audience: **Internal** or **External**, as chosen in step 0.
3. Contact email, accept the policy, **Create**.
4. If you chose External: open **Audience** → **Test users** → **Add users** and add every
   Gmail address you will connect.

### Step 4: Allow read-only Gmail access

**Google Auth Platform → Data access → Add or remove scopes**, then add these three and save:

- `openid`
- `email` (`.../auth/userinfo.email`)
- `https://www.googleapis.com/auth/gmail.readonly`

PaperPilot only reads mail. It never sends, deletes or changes anything in Gmail.

### Step 5: Create the sign-in client

**Google Auth Platform → Clients → Create client**:

1. Application type: **Web application**. Name: PaperPilot.
2. **Authorized redirect URIs** → **Add URI**, exactly:
   - on this computer: `http://localhost:3100/admin/mailboxes/return`
   - once deployed: `https://<your PaperPilot address>/admin/mailboxes/return`
3. **Create**. Copy the **Client ID** and the **Client secret** and keep them private.

### Step 6: Make the encryption key

In a terminal (or type `! ` followed by the command in Claude Code):

```
python3 -c "import base64,os;print(base64.b64encode(os.urandom(32)).decode())"
```

Keep the result somewhere safe, such as a password manager. Without it, every connected mailbox
has to sign in to Google again. Never share it or put it in git.

### Step 7: Put the values in `.env`

Open the file `.env` in the project folder (not `.env.example`) and add or fill in:

```
GOOGLE_CLIENT_ID=<Client ID from step 5>
GOOGLE_CLIENT_SECRET=<Client secret from step 5>
GOOGLE_REDIRECT_URI=http://localhost:3100/admin/mailboxes/return
MAILBOX_KEY=<key from step 6>
```

The redirect URI must match step 5 exactly, character for character. `.env` is never committed.
Do not paste these values into a chat.

Optional limits (the defaults are shown):

```
MAILBOX_CHECK_SECONDS=120    # how often each mailbox is checked
MAILBOX_DAILY_LIMIT=500      # PDFs imported per organization per day
MAILBOX_SINCE_DAYS=30        # how far back a mailbox's start date may be set
```

`MAILBOX_SINCE_DAYS` also sets how far each check looks back from the newest email already imported. An older email that only starts matching later (a label added afterwards, or moved out of spam) is therefore not imported.

### Step 8: Restart PaperPilot

```
docker compose up -d backend worker-mail mail-scheduler
```

Check that it is healthy: http://localhost:8100/api/v1/health/ready should answer
`{"status":"ok", ...}`.

### Step 9: Connect a Gmail account

1. Open the admin portal: http://localhost:3100/admin and sign in.
2. **Organizations** → open the organization → **Mailboxes** tab.
3. **Connect Gmail** → sign in with the Gmail account → allow "Read your email".
4. You come back to the Mailboxes tab with "connected". Repeat for every Gmail account of this
   organization.
5. Optional, with **Options** on each mailbox: the first day to import (at most 30 days back) and a
   Gmail search filter, for example `from:billing@supplier.com`. Use **Pause** to stop a mailbox
   for a while. **Disconnect** removes PaperPilot's access at Google.

### Step 10: Test it

1. From any email account, send a sample invoice PDF as an attachment to the connected Gmail
   address.
2. Wait up to 2 minutes, the time between checks.
3. The invoice appears in the organization's invoice list with the **Email** mark. Its page shows
   the sender and subject, and it is read like an upload.
4. On the Mailboxes tab, "last checked" and the imported count go up.

## Example: organization "Test A" with three inboxes

Say Test A receives invoices at `billing@testa.com`, `accounts@testa.com` and
`purchase@testa.com`.

1. **Once for all of PaperPilot:** steps 0 to 8 above. Nothing in `.env` changes per inbox
   or per organization.
2. **External app only:** in Google Auth Platform → Audience → Test users, add all three
   addresses. Internal app: all three must be in your Workspace, and nothing needs adding.
3. Admin portal → **Organizations** → **Test A** → **Mailboxes**.
4. **Connect Gmail** → in Google's window choose **Use another account** → sign in as
   `billing@testa.com` → allow "Read your email". You are back on the tab with one row.
5. **Connect Gmail** again → `accounts@testa.com`. Now there are two rows.
6. **Connect Gmail** again → `purchase@testa.com`. Now there are three rows.
7. Set each row on its own with **Options**. For example:

   | Inbox | Import mail from | Filter |
   |---|---|---|
   | billing@testa.com | 1 Dec | none |
   | accounts@testa.com | today | `from:supplier.com` |
   | purchase@testa.com | 1 Dec | `subject:invoice` |

8. Send a test PDF to each address. Within about 2 minutes each row's "last checked" and
   "imported" change, and the invoices appear in Test A's invoice list with the **Email** mark.

Each row is separate:

- **Pause** stops one inbox only.
- **Disconnect** removes one inbox only.
- An inbox that needs Google sign-in again stops alone, while the others keep importing.

Shared by the three inboxes:

- Test A's invoice list.
- The daily limit of 500 PDFs a day for the whole organization.
- Duplicates: the same PDF sent to two of the inboxes is imported once.

Another organization connects its own inboxes on its own Mailboxes tab. One Gmail address can
belong to only one organization at a time.

## If something goes wrong

| What you see | What to do |
|---|---|
| "Email import is not configured." | One of the four values in step 7 is missing or empty. Fill it in, then repeat step 8. |
| PaperPilot does not start after step 8 | `MAILBOX_KEY` is not a valid key. Make a new one with step 6. |
| Google says "redirect_uri_mismatch" | The URI in step 5 and `GOOGLE_REDIRECT_URI` differ. Make them identical. |
| Google says "access blocked" or the app is not verified | External app: add the address as a test user (step 3, point 4). |
| "Gmail access was not granted" | Connect again and tick "Read your email" on Google's screen. |
| "This Gmail address already feeds another organization" | Disconnect it in the other organization first. |
| A mailbox shows "needs sign-in again" | Access was revoked, the password changed, or a Testing app's 7 days are over. Click **Connect again**. |
| "Daily import limit reached." | The organization reached `MAILBOX_DAILY_LIMIT`. It continues the next day (UTC), or raise the limit. |
| Imported invoices fail to read | The Gemini key's free quota (20 a day) is used up. Turn on Gemini billing. |

## Changing the encryption key later

1. Move the current value to `MAILBOX_KEY_PREVIOUS=` in `.env`.
2. Make a new key (step 6) and put it in `MAILBOX_KEY=`.
3. Run `docker compose up -d backend worker-mail`.
4. Once every mailbox has been checked once, delete the `MAILBOX_KEY_PREVIOUS` value.

## More detail

- How it works and why: `loop/decisions/0021-gmail-connectors-oauth-lease-encrypted-tokens.md`
- Commands and services: `STACK.md`, section "Gmail connectors"
