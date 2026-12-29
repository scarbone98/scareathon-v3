// The Tiki Bar has one owner. Everybody sees the drinks he keeps on it; only he can change them.
// He is named by his account's id in TIKI_BAR_OWNER_ID (Railway -> API service -> Variables, beside
// ADMIN_USER_IDS). Not by username, which can be changed and then taken by somebody else; and being
// an admin isn't enough, there are others. Until it's set the bar has no owner, and nobody can write.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function tikiBarOwnerId(env = process.env) {
    const id = String(env.TIKI_BAR_OWNER_ID ?? '').trim().toLowerCase();
    return UUID.test(id) ? id : null;
}

export function isTikiBarOwner(user, env = process.env) {
    // (an agent key never carries its player's rights here, as with admins)
    if (!user || user.agent || typeof user.sub !== 'string') return false;
    return user.sub.toLowerCase() === tikiBarOwnerId(env);
}
