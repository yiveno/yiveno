-- 附注时间轴节点（ADR-034）：asset 通道 noteEntries
-- Worker 经 service role 读写；RLS 是直连兜底不是主防线。
-- replace / restore-latest-backup / memory_sync_backups 永不触碰本表。
-- 生产部署时序：须先执行本 migration，再部署含 noteEntries 的 Worker（缺表 → delete-all/delete-account 500）。
-- 本文件仅入库；禁止 Agent 对生产执行 migration / 部署。

-- ---------------------------------------------------------------------------
-- user_note_entries：按节点 id；owner 隔离；墓碑 body null + deleted_at
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_note_entries (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  anchor_kind TEXT NOT NULL CHECK (anchor_kind IN ('memory_item', 'bookmark_url')),
  memory_item_id UUID,
  url_key TEXT,
  url TEXT,
  body TEXT, -- 墓碑行可空；存活行须非空（CHECK + Worker schema refine）
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ,
  origin TEXT NOT NULL
);

COMMENT ON TABLE public.user_note_entries IS
  'Yiveno 云同步附注时间轴节点：按节点 id；deleted_at 非空为墓碑（body 可空）';
COMMENT ON COLUMN public.user_note_entries.anchor_kind IS
  'memory_item=摘录条目锚点；bookmark_url=规范化 URL 锚点';
COMMENT ON COLUMN public.user_note_entries.body IS
  '附注正文；墓碑行可空';
COMMENT ON COLUMN public.user_note_entries.deleted_at IS
  '软删墓碑时间；pull 仍返回以便 LWW';
COMMENT ON COLUMN public.user_note_entries.origin IS
  '节点来源（user_capture / user_detail / legacy_* / sync）';

-- 锚点形状
ALTER TABLE public.user_note_entries
  DROP CONSTRAINT IF EXISTS user_note_entries_anchor_shape;
ALTER TABLE public.user_note_entries
  ADD CONSTRAINT user_note_entries_anchor_shape
  CHECK (
    (
      anchor_kind = 'memory_item'
      AND memory_item_id IS NOT NULL
      AND url_key IS NULL
      AND url IS NULL
    )
    OR (
      anchor_kind = 'bookmark_url'
      AND memory_item_id IS NULL
      AND url_key IS NOT NULL
      AND url IS NOT NULL
    )
  );

-- 存活行 body 非空；墓碑可空
ALTER TABLE public.user_note_entries
  DROP CONSTRAINT IF EXISTS user_note_entries_alive_body_nonempty;
ALTER TABLE public.user_note_entries
  ADD CONSTRAINT user_note_entries_alive_body_nonempty
  CHECK (deleted_at IS NOT NULL OR (body IS NOT NULL AND length(btrim(body)) > 0));

CREATE INDEX IF NOT EXISTS idx_user_note_entries_owner_updated
  ON public.user_note_entries (owner_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_note_entries_owner_memory_item
  ON public.user_note_entries (owner_id, memory_item_id);

CREATE INDEX IF NOT EXISTS idx_user_note_entries_owner_url_key
  ON public.user_note_entries (owner_id, url_key);

ALTER TABLE public.user_note_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own note entries" ON public.user_note_entries;
CREATE POLICY "Users can select own note entries"
  ON public.user_note_entries FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can insert own note entries" ON public.user_note_entries;
CREATE POLICY "Users can insert own note entries"
  ON public.user_note_entries FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can update own note entries" ON public.user_note_entries;
CREATE POLICY "Users can update own note entries"
  ON public.user_note_entries FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can delete own note entries" ON public.user_note_entries;
CREATE POLICY "Users can delete own note entries"
  ON public.user_note_entries FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = owner_id);
