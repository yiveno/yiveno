-- 摘录图片字节云同步（ADR-035 · E1）：refs 元数据 + blob 账本（字节在 R2）
-- Worker 经 service role 读写；RLS 为直连兜底。
-- 生产须先执行本 migration，再部署含 /api/media/* 的 Worker。

-- ---------------------------------------------------------------------------
-- user_media_storage_meta：降级只读时间基准（G 批 UI 用；E1 只落表不自动删 R2）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_media_storage_meta (
  owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  downgrade_started_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.user_media_storage_meta IS
  'Pro 失效后媒体只读窗口起点；90 天 UI 延后；禁止 E1 自动删对象';
COMMENT ON COLUMN public.user_media_storage_meta.downgrade_started_at IS
  '首次记录 Pro 不可用且曾有云端媒体时的 UTC 时刻';

ALTER TABLE public.user_media_storage_meta ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own media storage meta" ON public.user_media_storage_meta;
CREATE POLICY "Users can select own media storage meta"
  ON public.user_media_storage_meta FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can insert own media storage meta" ON public.user_media_storage_meta;
CREATE POLICY "Users can insert own media storage meta"
  ON public.user_media_storage_meta FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can update own media storage meta" ON public.user_media_storage_meta;
CREATE POLICY "Users can update own media storage meta"
  ON public.user_media_storage_meta FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can delete own media storage meta" ON public.user_media_storage_meta;
CREATE POLICY "Users can delete own media storage meta"
  ON public.user_media_storage_meta FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = owner_id);

-- ---------------------------------------------------------------------------
-- user_media_refs：条目 ↔ 内容哈希引用（墓碑 deleted_at）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_media_refs (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  memory_item_id UUID NOT NULL,
  sha256 TEXT NOT NULL,
  source_url TEXT,
  alt TEXT,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  encoded_kind TEXT NOT NULL,
  is_animated BOOLEAN NOT NULL DEFAULT false,
  has_alpha BOOLEAN NOT NULL DEFAULT false,
  original_byte_size INTEGER NOT NULL,
  original_mime_type TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (owner_id, memory_item_id, sha256),
  CONSTRAINT user_media_refs_sha256_hex CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  CONSTRAINT user_media_refs_byte_size_nonneg CHECK (byte_size >= 0),
  CONSTRAINT user_media_refs_original_byte_size_nonneg CHECK (original_byte_size >= 0)
);

COMMENT ON TABLE public.user_media_refs IS
  '云同步媒体 ref 元数据；字节在 R2；软删用 deleted_at';
COMMENT ON COLUMN public.user_media_refs.byte_size IS
  '压缩版（web）字节大小；与 R2 web 对象一致';

CREATE INDEX IF NOT EXISTS idx_user_media_refs_owner_updated
  ON public.user_media_refs (owner_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_media_refs_owner_item
  ON public.user_media_refs (owner_id, memory_item_id);

ALTER TABLE public.user_media_refs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own media refs" ON public.user_media_refs;
CREATE POLICY "Users can select own media refs"
  ON public.user_media_refs FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can insert own media refs" ON public.user_media_refs;
CREATE POLICY "Users can insert own media refs"
  ON public.user_media_refs FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can update own media refs" ON public.user_media_refs;
CREATE POLICY "Users can update own media refs"
  ON public.user_media_refs FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can delete own media refs" ON public.user_media_refs;
CREATE POLICY "Users can delete own media refs"
  ON public.user_media_refs FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = owner_id);

-- ---------------------------------------------------------------------------
-- user_media_blobs：每 owner+sha256+variant 对象账本（R2 键 owner/sha256/variant）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_media_blobs (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL,
  variant TEXT NOT NULL,
  state TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  tombstoned_at TIMESTAMPTZ,
  pending_expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (owner_id, sha256, variant),
  CONSTRAINT user_media_blobs_sha256_hex CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  CONSTRAINT user_media_blobs_variant_chk CHECK (variant IN ('orig', 'web')),
  CONSTRAINT user_media_blobs_state_chk CHECK (
    state IN ('pending_upload', 'committed', 'tombstoned')
  ),
  CONSTRAINT user_media_blobs_byte_size_nonneg CHECK (byte_size >= 0)
);

COMMENT ON TABLE public.user_media_blobs IS
  'R2 对象账本：pending 预占配额；committed 已验盘；tombstoned 待 GC';
COMMENT ON COLUMN public.user_media_blobs.pending_expires_at IS
  'pending_upload 预占 TTL（签发后 15min）；过期释放配额';

CREATE INDEX IF NOT EXISTS idx_user_media_blobs_owner_state
  ON public.user_media_blobs (owner_id, state);

CREATE INDEX IF NOT EXISTS idx_user_media_blobs_owner_updated
  ON public.user_media_blobs (owner_id, updated_at DESC);

ALTER TABLE public.user_media_blobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own media blobs" ON public.user_media_blobs;
CREATE POLICY "Users can select own media blobs"
  ON public.user_media_blobs FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can insert own media blobs" ON public.user_media_blobs;
CREATE POLICY "Users can insert own media blobs"
  ON public.user_media_blobs FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can update own media blobs" ON public.user_media_blobs;
CREATE POLICY "Users can update own media blobs"
  ON public.user_media_blobs FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Users can delete own media blobs" ON public.user_media_blobs;
CREATE POLICY "Users can delete own media blobs"
  ON public.user_media_blobs FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = owner_id);