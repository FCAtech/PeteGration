# PeteGration

Copyright (c) 2026 Harold Neel. All rights reserved.

MSP console for Microsoft 365 mailbox and OneDrive migrations.

The first screen lists customers. Open a customer, create a project, save the source and destination app registrations, and confirm each address. A green mark means the mailbox, contacts, calendar, and OneDrive check passed. A red mark shows what failed and what to do.

For a Microsoft 365 source, Find source mailboxes loads user mailboxes and shared mailboxes from the source tenant. Source and destination addresses can be edited, and a destination address can differ from the source address. IMAP cannot list mailboxes, so those addresses are entered by hand.

Pre-stage copies items last changed more than 30 days ago. Full copies the current set and skips items that have not changed.

This version copies Microsoft 365 to Microsoft 365. On-premises Exchange and IMAP can be selected, and confirm explains that those sources are not connected yet.

## Run locally

```bash
npm install
env -u DATABASE_URL npm run dev
```

Local development uses a simulated signed-in viewer. Do not treat that viewer as a real person.

App registration permissions for each Microsoft 365 tenant:

- `User.Read.All`
- `MailboxSettings.Read`
- `MailboxFolder.Read.All`
- `MailboxFolder.ReadWrite.All` on the destination
- `MailboxItem.Read.All`
- `MailboxItem.Export.All` on the source
- `MailboxItem.ImportExport.All` on the destination
- `Files.Read.All` on the source when OneDrive is included
- `Files.ReadWrite.All` on the destination when OneDrive is included
