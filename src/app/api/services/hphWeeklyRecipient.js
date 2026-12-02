// The ONLY address the weekly HPH report may be sent to, as the SHA-256 of the lower-cased address (approved by Luke,
// 2 Dec 2026). The address itself is not in the code base: it is saved once by a super-admin in Admin › Invoicing ›
// Settings, and every save and every send (test sends included) is checked against this hash.
// To change who receives the report, change this constant in a reviewed pull request: nothing at runtime (no setting,
// environment variable or database value) can widen the audience.
export const APPROVED_RECIPIENT_SHA256 = '1e98485863c2e64a390b213555a1c8471d5dc00cccd23fca696f5a908c1fa0fe';
