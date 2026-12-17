import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json } from '../../../../services/events/eventRoute';
import { listEventOffices } from '../../../../services/events/eventAdmin';
import { getCachedEventCampaigns } from '../../../../services/events/eventSnapshot';

export const dynamic = 'force-dynamic';

/** GET — the event as one "office": every participating office with its agents, submissions and campaigns (superAdmin). */
export const GET = eventHandler(async ({ eventId }) => json(await listEventOffices(adminDb, eventId, { loadCampaigns: getCachedEventCampaigns })), { auth: 'admin' });
