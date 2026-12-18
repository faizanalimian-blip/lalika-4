// WHO MAY CALL THE DASHBOARD METHODS (backend/admin.web.js). This is the only place to change.
//
// TEST MODE: open to anyone, so the dashboard can be tried on the test site while the site cannot
// be published yet. The test site works on sandbox data, not on the real customers.
//
// BEFORE PUBLISHING THE SITE: replace Permissions.Anyone by Permissions.SiteOwner (one word).
// Left open on a published site, anybody could read the bookings and record payments.
import { Permissions } from 'wix-web-module';

export const ADMIN_ACCESS = Permissions.Anyone;
