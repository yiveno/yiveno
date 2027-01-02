-- 墓碑回收基础设施（0101-26）：设备确认水位表 + 防复活账本表 + 回收索引
-- Worker 经 service role 读写；RLS 为直连兜底。

-- ---------------------------------------------------------------------------
-- sync_devices：设备拉取水位确认表（云端墓碑回收前提：全部活跃设备已拉过 deleted_at）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sync_devices (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  last_pull_watermark TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, device_id),
  CONSTRAINT sync_devices_device_id_nonempty CHECK (length(trim(device_id)) > 0)
);

COMMENT ON TABLE public.sync_devices IS
  '每账号各同步设备的最近 pull 水位与活跃时间；云端墓碑物理回收前校验全部活跃设备已确认';
COMMENT ON COLUMN public.sync_devices.last_pull_watermark IS
  '该设备最近一次成功 pull 并落盘后的水位（单调不回退）';
COMMENT ON COLUMN public.sync_devices.last_seen_at IS
  '该设备最近一次上报水位时刻；超过墓碑留存期未见视为已确认不阻挡回收';

CREATE INDEX IF NOT EXISTS idx_sync_devices_owner_seen
  ON public.sync_devices (owner_id, last_seen_at DESC);

ALTER TABLE public.sync_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own sync devices" ON public.sync_devices;
CREATE POLICY "Users can select own sync devices"
  ON public.sync_devices FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can insert own sync devices" ON public.sync_devices;
CREATE POLICY "Users can insert own sync devices"
  ON public.sync_devices FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can update own sync devices" ON public.sync_devices;
CREATE POLICY "Users can update own sync devices"
  ON public.sync_devices FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can delete own sync devices" ON public.sync_devices;
CREATE POLICY "Users can delete own sync devices"
  ON public.sync_devices FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = owner_id);

-- ---------------------------------------------------------------------------
-- purged_tombstones：防复活账本（物理回收后长期保留；拒绝旧数据重传复活）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purged_tombstones (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL,
  purged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, item_id),
  CONSTRAINT purged_tombstones_item_id_nonempty CHECK (length(trim(item_id)) > 0)
);

COMMENT ON TABLE public.purged_tombstones IS
  '墓碑物理回收后的防复活账本：push/replace/merge 命中且 updatedAt <= deleted_at 拒绝；updatedAt > deleted_at 合法重建放行并删本行';
COMMENT ON COLUMN public.purged_tombstones.item_id IS
  '已回收条目标识（memory_items 直接为 id；asset/media 带资源前缀避免跨表碰撞）';

CREATE INDEX IF NOT EXISTS idx_purged_tombstones_owner_deleted
  ON public.purged_tombstones (owner_id, deleted_at DESC);

ALTER TABLE public.purged_tombstones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own purged tombstones" ON public.purged_tombstones;
CREATE POLICY "Users can select own purged tombstones"
  ON public.purged_tombstones FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can insert own purged tombstones" ON public.purged_tombstones;
CREATE POLICY "Users can insert own purged tombstones"
  ON public.purged_tombstones FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can update own purged tombstones" ON public.purged_tombstones;
CREATE POLICY "Users can update own purged tombstones"
  ON public.purged_tombstones FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can delete own purged tombstones" ON public.purged_tombstones;
CREATE POLICY "Users can delete own purged tombstones"
  ON public.purged_tombstones FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = owner_id);

-- ---------------------------------------------------------------------------
-- 墓碑扫描局部索引（加速 scheduled cleanup 按 deleted_at 检索超期软删行）
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_memory_items_deleted_at
  ON public.memory_items (deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_preferences_deleted_at
  ON public.user_preferences (deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bookmark_notes_deleted_at
  ON public.bookmark_notes (deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_note_entries_deleted_at
  ON public.user_note_entries (deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_media_refs_deleted_at
  ON public.user_media_refs (deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_media_blobs_tombstoned_at
  ON public.user_media_blobs (tombstoned_at)
  WHERE state = 'tombstoned' AND tombstoned_at IS NOT NULL;
