/**
 * Trustroots circle slugs (tribes) for Nostr tags and nr-web UI — lowercase,
 * no ASCII hyphens (matches trustrootsimporttool `d` / `l` values).
 *
 * Keep aligned with Trustroots + kind 30410 circle directory imports.
 */
export const TRUSTROOTS_CIRCLE_SLUG_LIST = Object.freeze([
    'hosts',
    'hitch',
    'dumpsterdivers',
    'families',
    'musicians',
    'buskers',
    'veg',
    'hackers',
    'lgbtq',
    'ecoliving',
    'lindyhoppers',
    'nomads',
    'punks',
    'cyclists',
    'foodsharing',
    'yoga',
    'climbers',
    'hikers',
    'sailors',
    'artists',
    'rainbowgathering',
    'slackline',
    'spirituals',
    'dancers',
    'acroyoga',
    'jugglers',
    'vanlife',
    'volunteers',
    'winemakers',
    'squatters',
    'surfers',
    'skateboarders',
    'pilgrims',
    'photographers',
    'naturists',
    'motorcyclists',
    'feminists',
    'circus',
    'cooking',
    'burners',
    'beerbrewers',
    'anarchists',
    'gardeners',
    'scubadivers',
    'ravers',
    'zerowasters',
    'activists',
    'runners',
    'filmmakers',
    'books',
    'cypherpunks',
    'lightfoot'
]);

/**
 * Canonical Nostr circle key aliases (legacy/user-entered -> canonical key).
 * Used before matching circle metadata and known circle sets.
 */
export const TRUSTROOTS_CIRCLE_KEY_ALIASES = Object.freeze({
    hitchhikers: 'hitch',
    trustrootsvolunteers: 'volunteers',
    gardenersfarmers: 'gardeners'
});

/** Lowercase slug for map keys / matching; strips ASCII hyphens (matches import tool + nr-web list). */
export function normalizeTrustrootsCircleSlugKey(slug) {
    return String(slug || '')
        .trim()
        .toLowerCase()
        .replace(/-/g, '');
}

/** Resolve canonical Nostr key alias (if any) for a slug. */
export function trustrootsCircleKeyAlias(slug) {
    const key = normalizeTrustrootsCircleSlugKey(slug);
    if (!key) return '';
    return String(TRUSTROOTS_CIRCLE_KEY_ALIASES[key] || '').trim().toLowerCase();
}

/** Canonical Nostr circle key after hyphen stripping and known alias resolution. */
export function canonicalTrustrootsCircleSlugKey(slug) {
    const key = normalizeTrustrootsCircleSlugKey(slug);
    if (!key) return '';
    return trustrootsCircleKeyAlias(key) || key;
}
