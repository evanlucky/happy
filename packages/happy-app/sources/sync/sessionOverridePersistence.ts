type SessionModeField = 'permissionMode' | 'modelMode' | 'effortLevel';

type SessionModeSource = Partial<Record<SessionModeField, string | null | undefined>>;

export function mergeSessionModeOverride(
    persisted: Record<string, string>,
    sessions: Record<string, SessionModeSource>,
    sessionId: string,
    value: string | null,
    field: SessionModeField,
): Record<string, string> {
    const next = { ...persisted };

    if (value) {
        next[sessionId] = value;
    } else {
        delete next[sessionId];
    }

    for (const [id, session] of Object.entries(sessions)) {
        const sessionValue = id === sessionId ? value : session[field];
        if (sessionValue) {
            next[id] = sessionValue;
        } else {
            delete next[id];
        }
    }

    return next;
}
