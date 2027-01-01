# Prospects website alert sender and replies

The Front Office owner alert for a new contact, tryout, or team inquiry is one
email per request, to each currently verified owner. Reply goes to the single
valid address entered on that request. Different requests use distinct subjects
so email clients do not thread families together. No customer address is put
on internal digests, cage alerts, or mixed activity notices. A missing or
malformed address does not stop the alert; it directs staff to Front Office.

## Release checklist

1. Verify a transactional sending identity on the current domain in the Resend
   account used by this site. A dedicated subdomain such as
   `notify.prospectssports.club` keeps website sending distinct from Google
   Workspace. Use only the exact provider-generated DNS records. Do not change
   the apex MX, Google DKIM, SPF, nameservers, or the site's existing records.
2. Confirm the site's server credential can send from that verified domain.
   Set `SITE_ALERT_FROM_EMAIL` for site Functions in production only to the
   verified address with the Prospects display name. Do not replace the shared
   `RESEND_FROM_EMAIL`/`EMAIL_FROM`: authentication, invitations, and receipts
   keep their existing setup. Without the override, site alerts retain the
   previous sender. Do not expose credentials or point preview at live mail.
3. Check for pending or review deliveries before switching an active sender.
   Do not replay sent alerts or retry an old provider idempotency key with an
   altered payload. Confirm the exact reviewed commit and database migration
   are deployed before validating the new reply route.
4. Use only owner-approved synthetic data and a controlled recipient: send a
   synthetic intake through the website entry point and confirm only authorized
   owners receive a single alert with a new-domain From and the test customer's
   Reply-To (and passing SPF/DKIM/DMARC). In the owner's mail client choose
   Reply, verify the recipient, and confirm the reply arrives in the controlled
   mailbox. Never test by replying to a real registration or copying a family's
   details. A provider acceptance alone does not verify inbox delivery. Old mail
   headers cannot be repaired retroactively.
5. In the isolated test setup, verify a synthetic staff cage confirmation also
   reaches the controlled staff inbox from the new sender, with no customer
   Reply-To. Do not create a real facility reservation to test delivery.
