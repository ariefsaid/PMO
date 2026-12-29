# Set up Microsoft 365 with your own app registration

**Audience:** the organisation's PMO Admin and its Microsoft administrator. One person may hold both
roles. **Decision:** Option B in [ADR-0064](../adr/0064-entra-app-registration-topology.md). The
organisation registers one single-tenant app in its own Microsoft tenant. Its own Admin activates the
integration ([ADR-0063](../adr/0063-microsoft-365-integration-architecture.md), amendment 2026-12-29).

The organisation completes every step here itself. This is a public runbook. Do not put identifiers,
secrets, personal data or screenshots of them in this repository, an issue or a ticket. Enter the
values only in PMO and in Microsoft.

| Role | What they do |
| --- | --- |
| Microsoft administrator | Registers the app, creates the secret, adds the redirect URIs and approves the app for the organisation. |
| PMO Admin | Enters the app in PMO and opens the approval. |
| Every member | Connects their own Microsoft account. |

Text in **bold** under a PMO step is the text on the screen. Microsoft can rename its own pages. When a
Microsoft label differs, follow the intent of the step.

## 1. Register the app in Microsoft Entra

1. Open **App registrations** and choose **New registration**.
2. Give the app a name that people will recognise, such as **PMO Portal**. They see it on the approval page.
3. Choose accounts in this organisational directory only (single tenant).
4. Leave the redirect URI empty. PMO shows the value in step 3.
5. Register the app. From its **Overview** page, copy the **Directory (tenant) ID** and the
   **Application (client) ID**.
6. Under **API permissions**, add these Microsoft Graph **delegated** permissions:

   | Permission | Why PMO asks for it |
   | --- | --- |
   | `Files.Read` | Reads files in the member's own OneDrive. |
   | `Files.Read.All` | Reads files the member can already open, including files in SharePoint. |
   | `Sites.Read.All` | Reads SharePoint sites and libraries the member can already open. |

   All three are read permissions. PMO also asks for `offline_access`, `openid` and `profile` when a
   member connects. They keep the connection alive and confirm who signed in. The list is in
   [`initiate.ts`](../../supabase/functions/m365-token-custody/initiate.ts) and
   [`graphPkce.ts`](../../pmo-portal/src/lib/m365/graphPkce.ts).
7. Under **Certificates & secrets**, create a client secret. Copy its **Value**, not its ID. Microsoft
   shows the value once. Record the expiry date in your own calendar.

## 2. Enter the app in PMO

1. Sign in as an Admin. Open **Administration → Organization integrations**.
2. On the **Microsoft 365 app** card, choose **Set up**.
3. Choose **Use our own app registration**.
4. Fill in **Directory (tenant) ID**, **Application (client) ID** and **Client secret**.
5. Choose **Save app**. The button reads **Checking with Microsoft…** while Microsoft checks the values.
   PMO stores nothing when Microsoft rejects them.
6. The card then reads **Connected, today**. This means Microsoft accepted the app. It does not mean
   that anyone's account is connected.

PMO never shows the secret again. The card only says **Saved**.

## 3. Add the redirect URI to the app

1. The card stays open after the save. If it is closed, choose **Manage**.
2. Next to **Connection redirect URI**, choose **Copy**.
3. In Microsoft Entra, open the app's **Authentication** page. Add a **Web** platform and paste the value
   exactly.
4. The card also shows **Sign-in redirect URI**. Add it only if your organisation uses Microsoft sign-in.
   See [what this setup does not cover](#what-this-setup-does-not-cover).

Complete this step before the approval. Microsoft refuses to return to an address it does not know.

## 4. Approve the app for the organisation

`Sites.Read.All` and `Files.Read.All` normally need a Microsoft administrator's approval.

1. On the **Microsoft 365** card below the app card, choose **Approve in Microsoft 365**. The button
   reads **Opening Microsoft 365…** and the page moves to Microsoft.
2. A Microsoft administrator signs in, checks the app name and the three read permissions, and accepts.
   Stop if the page names another app or asks for more.
3. Microsoft returns to **My integrations**. The page reads **Your organization has approved the PMO
   Portal app in Microsoft 365. Connect your own Microsoft 365 account to continue.**

PMO does not store the approval. Microsoft holds it, and a Microsoft administrator can withdraw it there.

## 5. Connect each person's account

1. Each member opens **My integrations** from the account menu.
2. Under **Microsoft 365**, choose **Connect Microsoft 365**.
3. Sign in with an account from the same Microsoft tenant and accept.
4. The card reads **Connected. You can disconnect any time.**

Test with a member who is not a Microsoft administrator. This shows that the approval works for everyone.

## 6. Choose the default document library (optional)

1. The Admin first connects their own account, as in step 5.
2. On **Administration → Organization integrations**, find **Default document library** and choose
   **Choose default library**.
3. Choose a **Site** and a **Library**, then **Save default**.

This sets where the document picker opens. It gives nobody access to a file.

## Replace the secret before it expires

PMO does not know the expiry date. The **Last checked** line shows when Microsoft last accepted the saved
values.

1. Create a second client secret in Microsoft Entra. Keep the old one for now.
2. In PMO, choose **Manage**, then **Edit app**.
3. Leave both IDs as they are. Enter the new value in **Client secret** and choose **Save app**.
4. Check that the card reads **Connected, today**. Microsoft has then accepted the new secret. Delete the
   old one in Microsoft Entra.

Everyone stays connected when only the secret changes.

## Change or remove the app

| Action | Buttons | Effect |
| --- | --- | --- |
| Use another app or tenant | **Manage → Edit app**, change the IDs, enter the new app's secret, **Save app**, then **Save and reconnect everyone** | Every member's connection is removed. Repeat steps 3 to 5 for the new app. |
| Remove the app | **Manage → Remove our app registration**, then **Remove registration** | Every member's connection is removed. PMO uses the platform-provided app when there is one. |

## When something goes wrong

| What the screen says | What to do |
| --- | --- |
| **Paste the ID from the app's Overview page in Microsoft Entra.** | The value is not an ID. Copy it again from **Overview**. |
| **Microsoft could not find the directory. Check the directory ID.** | Correct **Directory (tenant) ID**. |
| **Microsoft rejected the app credentials. Check them and try again.** | Check the client ID. Use the secret's **Value**, not its ID, and check that it has not expired. |
| **Microsoft is unavailable. Try again shortly.** | Nothing was saved. Try again later. |
| **Your organization needs to configure its Microsoft 365 app.** | Complete step 2. |
| **Your organization hasn't approved the PMO Portal app yet. Ask your administrator to approve it in Microsoft 365.** | Complete step 4. |
| **Not connected, secret missing** | Choose **Manage → Edit app**, enter the secret and save. |
| **Settings unavailable** | Choose **Try again**. If it stays, check that your plan includes Microsoft 365. |
| Microsoft reports that the redirect URI does not match | Copy **Connection redirect URI** again and compare it exactly, as in step 3. |

Stop and check with your Microsoft administrator if Microsoft names the wrong tenant or asks for a
permission that is not listed in step 1.

## What this setup does not cover

- **Microsoft sign-in.** **Continue with Microsoft** on the sign-in page uses a separate setting of the
  deployment. See [environments](../environments.md#microsoft-entra-id-oauth-provider--optional-per-client).
  Members can connect Microsoft 365 without it.
- **Creating folders in SharePoint.** This needs one more permission and a write grant on one site. See
  [ADR-0089](../adr/0089-m365-record-folder-write-capability.md). Reading and linking documents work
  without it.
