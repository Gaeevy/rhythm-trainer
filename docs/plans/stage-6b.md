# Stage 6B — Owner history migration

1. Export full history from Pages in every Chrome profile with practice
   records. Keep the original JSON files privately and check them with the
   history parity script before import.
2. Create the permanent owner account via Railway SSH and sign in. Confirm
   history is empty before importing.
3. Import each reviewed Pages export via Practice History. Repeat each
   import and confirm zero inserted sessions.
4. Export full history from Railway. Compare it with the union of the
   original exports using the [parity procedure](../railway.md#check-export-parity).
   Resolve any differences before proceeding.
5. Create, download and verify a portable SQLite snapshot of the migrated
   database. Retain the original exports and the verified snapshot privately.
6. Proceed to Stage 6C after confirming migration parity. Reconcile any
   additional practice on Pages before declaring cutover.

Use the [account commands](../development.md#account-commands) and the
[backup procedure](../railway.md#back-up-the-volume-and-history).

## Migration progress

- The permanent account is active and the owner imported the full Pages
  export. A repeat import added zero sessions. The parity script confirmed
  that the fresh Railway export matches every source record, practice total
  and Mastered BPM.
- The first production snapshot was transferred to the owner's Documents
  backup directory, verified locally, and matched the server checksum.
  Both migration JSON files were retained separately. The temporary server
  snapshot was removed after verification. Stage 6B is complete.
