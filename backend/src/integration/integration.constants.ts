/** This module as the portal names it (the audience of the service tokens). */
export const INTEGRATION_MODULE = 'oblik';

/** The metadata key: the scope a route of the portal requires. */
export const SERVICE_SCOPE = 'serviceScope';

/** The companies of one request of the portal (its whole list fits; more — a sign of a mistake). */
export const MAX_OFFER_CODES = 1000;

/** ЄДРПОУ (8 digits) or РНОКПП of a sole proprietor (10). */
export const COMPANY_CODE = /^(\d{8}|\d{10})$/;

/** Requests of the portal per minute (one per opening of its page). */
export const PORTAL_REQUESTS_PER_MINUTE = 60;
