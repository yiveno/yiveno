-- 称呼（preferred_name）：账号资料字段；陪伴问候取名；用户亲填；空=无称呼。
-- 与 profiles.name（OAuth 展示名/用户名）解耦；禁止用 name 兜底称呼。

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS preferred_name TEXT;

COMMENT ON COLUMN public.profiles.preferred_name IS
  '称呼：陪伴问候取名；用户亲填；NULL/空=无称呼；不进画像推断';
