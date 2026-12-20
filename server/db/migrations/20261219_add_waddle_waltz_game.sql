-- Waddle Waltz: penguins skating on little planets; the leaderboard is the best single combo.
-- Score submissions look the game up by name, so it needs a games row first. Same shape as
-- Close Encounters': the live games table has no unique constraint on name, so this checks first.

UPDATE public.games
SET is_active = TRUE,
    updated_at = NOW()
WHERE name = 'Waddle Waltz';

INSERT INTO public.games (name, description, is_active, url, created_at, updated_at, published_at)
SELECT
    'Waddle Waltz',
    'Skate a penguin round little frozen planets: axels, spins, belly slides and sleds. String tricks into combos.',
    TRUE,
    'https://sclondon.github.io/IcePond/build/index.html',
    NOW(),
    NOW(),
    NOW()
WHERE NOT EXISTS (SELECT 1 FROM public.games WHERE name = 'Waddle Waltz');
