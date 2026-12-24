import "server-only";

/** Parts that need an outside account. Until its keys are set, the site says "coming soon" instead of selling it. */
export const gmailReady = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const domainsReady = () => !!(process.env.CLOUDFLARE_ZONE_ID && process.env.CLOUDFLARE_API_TOKEN && process.env.CUSTOM_DOMAIN_TARGET);
