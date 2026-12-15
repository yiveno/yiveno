-- 云同步 asset 通道（ADR-033）：亲写偏好单例 + 书签附注层
-- Worker 经 service role 读写；RLS 是直连兜底不是主防线。
-- replace / restore-latest-backup / memory_sync_backups 永不触碰本批两表。
-- 生产部署时序：须先执行本 migration，再部署含 asset 端点的 Worker（缺表 → delete-all/delete-account 500）。

-- ---------------------------------------------------------------------------
-- user_preferences：每 owner 一行（PRIMARY KEY = owner_id）；墓碑用 deleted_at
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
  owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  text TEXT, -- 墓碑行可空；存活行须非空（CHECK + Worker schema refine）
  source TEXT NOT NULL,
  source_label TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ
);

COMMENT ON TABLE public.user_preferences IS
  'Yiveno 云同步亲写偏好：每 owner 单例；deleted_at 非空为墓碑（text 可空）';
COMMENT ON COLUMN public.user_preferences.owner_id IS
  '账号 ID（auth.users.id）；单例主键';
COMMENT ON COLUMN public.user_preferences.text IS
  '偏好原文；墓碑行可空';
COMMENT ON COLUMN public.user_preferences.deleted_at IS
  '软删墓碑时间；非空表示已删，pull 仍返回以便 LWW';

-- 存活行 text 非空（与 Worker refine 同义）；墓碑可空
ALTER TABLE public.user_preferences
  DROP CONSTRAINT IF EXISTS user_preferences_alive_text_nonempty;
ALTER TABLE public.user_preferences
  ADD CONSTRAINT user_preferences_alive_text_nonempty
  CHECK (deleted_at IS NOT NULL OR (text IS NOT NULL AND length(btrim(text)) > 0));

CREATE INDEX IF NOT EXISTS idx_user_preferences_owner_updated
  ON public.user_preferences (owner_id, updated_at DESC);

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own user preferences" ON public.user_preferences;
CREATE POLICY "Users can select own user preferences"
  ON public.user_preferences FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can insert own user preferences" ON public.user_preferences;
CREATE POLICY "Users can insert own user preferences"
  ON public.user_preferences FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can update own user preferences" ON public.user_preferences;
CREATE POLICY "Users can update own user preferences"
  ON public.user_preferences FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can delete own user preferences" ON public.user_preferences;
CREATE POLICY "Users can delete own user preferences"
  ON public.user_preferences FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = owner_id);

-- ---------------------------------------------------------------------------
-- bookmark_notes：按 (owner_id, url_key) 附着；书签删附注存活
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bookmark_notes (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  url_key TEXT NOT NULL,
  url TEXT NOT NULL,
  note TEXT, -- 墓碑行可空；存活行须非空（CHECK + Worker schema refine）
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (owner_id, url_key)
);

COMMENT ON TABLE public.bookmark_notes IS
  'Yiveno 云同步书签附注层：按规范化 url_key 附着；deleted_at 非空为墓碑';
COMMENT ON COLUMN public.bookmark_notes.url_key IS
  '规范化 URL 键（批 C 客户端归一）；同 key 共享附注';
COMMENT ON COLUMN public.bookmark_notes.note IS
  '附注正文；墓碑行可空';
COMMENT ON COLUMN public.bookmark_notes.deleted_at IS
  '软删墓碑时间；仅显式清附注产生';

ALTER TABLE public.bookmark_notes
  DROP CONSTRAINT IF EXISTS bookmark_notes_alive_note_nonempty;
ALTER TABLE public.bookmark_notes
  ADD CONSTRAINT bookmark_notes_alive_note_nonempty
  CHECK (deleted_at IS NOT NULL OR (note IS NOT NULL AND length(btrim(note)) > 0));

CREATE INDEX IF NOT EXISTS idx_bookmark_notes_owner_updated
  ON public.bookmark_notes (owner_id, updated_at DESC);

ALTER TABLE public.bookmark_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own bookmark notes" ON public.bookmark_notes;
CREATE POLICY "Users can select own bookmark notes"
  ON public.bookmark_notes FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can insert own bookmark notes" ON public.bookmark_notes;
CREATE POLICY "Users can insert own bookmark notes"
  ON public.bookmark_notes FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can update own bookmark notes" ON public.bookmark_notes;
CREATE POLICY "Users can update own bookmark notes"
  ON public.bookmark_notes FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can delete own bookmark notes" ON public.bookmark_notes;
CREATE POLICY "Users can delete own bookmark notes"
  ON public.bookmark_notes FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = owner_id);
