-- The Tiki Bar's drinks: one bar, that everybody sees and the admins change (server/routes/tikiBar.js).
-- One row, made when the first drink is put on it. `bar` is { drinks, deleted }; `joined` is which
-- admins' own lists, from when everybody had one (pet_saves, game 'tikibar'), have gone into it.
CREATE TABLE IF NOT EXISTS public.tiki_bar (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    bar JSONB,
    joined JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Reached through the server only, never directly by clients.
ALTER TABLE public.tiki_bar ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tiki_bar FROM anon, authenticated;
