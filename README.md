# Pete's Migration Tool

Copyright (c) 2026 Harold Neel. All rights reserved.

Pete's Migration Tool is the MSP console for copying mail, contacts, calendar, and, for a Microsoft 365 source, each user’s OneDrive into Microsoft 365.

The operator guide is [docs/operator-guide.md](docs/operator-guide.md).

## What this version does

- Starts on the customer list. Create a customer or open one. Each customer’s connections and runs stay with that customer.
- A Microsoft 365 project includes OneDrive by default. OneDrive can be turned off for that project.
- Source and destination addresses can be edited, and they can differ.
- **Find source mailboxes** loads user mailboxes and shared mailboxes from a Microsoft 365 source. Exchange asks the server for a mailbox list when the account is allowed to list them. If listing is not available, addresses stay manual and the screen says why. IMAP cannot list mailboxes, so those addresses are entered by hand.
- Confirm marks each address green or red. A red mark shows the failure and the fix.
- Pre-stage copies items last changed more than 30 days ago. Full copies the current set and skips unchanged items.
- Exchange copies mail, contacts, and calendar. IMAP copies mail only. Contacts and calendar are not on an IMAP source. If those items are missing, that user says so and is not marked done.
- Microsoft 365 uses a separate app registration in each tenant, application permissions, and a client secret. The Source and Destination tabs link to the setup instructions.
- The Run tab has a transfer log and a separate error log. Both can be copied or downloaded as CSV or plain text. For Microsoft 365, and for Exchange when the server reports mailbox size, the transfer log shows the percentage of that size. IMAP does not report mailbox size, so the log shows bytes transferred and says the percentage is unavailable.
- **Show savings** reports mailboxes migrated, data migrated, the $17 license total, the $0.087 per GB egress cost, and the money saved.

This version copies Microsoft 365, on-premises Exchange, and IMAP sources into Microsoft 365.

## Run locally

```bash
npm install
env -u DATABASE_URL npm run dev
```

Local development uses a simulated signed-in viewer. Do not treat that viewer as a real person.
