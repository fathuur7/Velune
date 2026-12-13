use crate::models::{
    AlbumRef, AppSettings, ArtistRef, CacheSummary, CachedTrackInfo, HistoryEntry, ListeningStats,
    LocalPlaylist, LocalPlaylistDetail, LyricsData, PersistedQueue, SponsorSegment, TopArtistStat,
    TopTrackStat, Track,
};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
use std::sync::{Arc, Mutex};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("database lock poisoned")]
    Poisoned,
}

#[derive(Debug, Clone)]
pub struct CachedAudioRow {
    pub video_id: String,
    pub file_path: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub bitrate_kbps: Option<u32>,
    pub loudness_db: Option<f64>,
    pub is_pinned: bool,
    pub last_accessed: i64,
}

#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, DbError> {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = ON;
             PRAGMA synchronous = NORMAL;",
        )?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.migrate()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, DbError> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.migrate()?;
        Ok(db)
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Connection>, DbError> {
        self.conn.lock().map_err(|_| DbError::Poisoned)
    }

    fn migrate(&self) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS tracks (
                video_id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                artists_json TEXT NOT NULL,
                album_json TEXT,
                duration_seconds INTEGER,
                thumbnail TEXT NOT NULL,
                is_explicit INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS liked_songs (
                video_id TEXT PRIMARY KEY,
                liked_at INTEGER NOT NULL,
                FOREIGN KEY (video_id) REFERENCES tracks(video_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS playlists (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playlist_tracks (
                playlist_id TEXT NOT NULL,
                video_id TEXT NOT NULL,
                position INTEGER NOT NULL,
                added_at INTEGER NOT NULL,
                PRIMARY KEY (playlist_id, video_id),
                FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
                FOREIGN KEY (video_id) REFERENCES tracks(video_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS play_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                video_id TEXT NOT NULL,
                played_at INTEGER NOT NULL,
                FOREIGN KEY (video_id) REFERENCES tracks(video_id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_history_played_at ON play_history(played_at DESC);
            CREATE INDEX IF NOT EXISTS idx_history_video_id ON play_history(video_id);

            CREATE TABLE IF NOT EXISTS cached_audio (
                video_id TEXT PRIMARY KEY,
                file_path TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                bitrate_kbps INTEGER,
                loudness_db REAL,
                is_pinned INTEGER NOT NULL DEFAULT 0,
                last_accessed INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS lyrics_cache (
                video_id TEXT NOT NULL,
                provider TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                fetched_at INTEGER NOT NULL,
                PRIMARY KEY (video_id, provider)
            );

            CREATE TABLE IF NOT EXISTS sponsorblock_cache (
                video_id TEXT PRIMARY KEY,
                segments_json TEXT NOT NULL,
                fetched_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );",
        )?;
        Ok(())
    }

    pub fn upsert_track(&self, track: &Track) -> Result<(), DbError> {
        let conn = self.lock()?;
        Self::upsert_track_conn(&conn, track)
    }

    fn upsert_track_conn(conn: &Connection, track: &Track) -> Result<(), DbError> {
        let artists_json = serde_json::to_string(&track.artists)?;
        let album_json = track
            .album
            .as_ref()
            .map(serde_json::to_string)
            .transpose()?;
        let now = Utc::now().timestamp();
        conn.execute(
            "INSERT INTO tracks (video_id, title, artists_json, album_json, duration_seconds, thumbnail, is_explicit, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(video_id) DO UPDATE SET
                title = excluded.title,
                artists_json = excluded.artists_json,
                album_json = COALESCE(excluded.album_json, tracks.album_json),
                duration_seconds = COALESCE(excluded.duration_seconds, tracks.duration_seconds),
                thumbnail = CASE WHEN excluded.thumbnail != '' THEN excluded.thumbnail ELSE tracks.thumbnail END,
                is_explicit = excluded.is_explicit,
                updated_at = excluded.updated_at",
            params![
                track.video_id,
                track.title,
                artists_json,
                album_json,
                track.duration_seconds,
                track.thumbnail,
                if track.is_explicit { 1 } else { 0 },
                now
            ],
        )?;
        Ok(())
    }

    fn row_to_track(
        video_id: String,
        title: String,
        artists_json: String,
        album_json: Option<String>,
        duration_seconds: Option<u32>,
        thumbnail: String,
        is_explicit: i64,
    ) -> Track {
        let artists: Vec<ArtistRef> = serde_json::from_str(&artists_json).unwrap_or_default();
        let album: Option<AlbumRef> = album_json
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok());
        Track {
            video_id,
            title,
            artists,
            album,
            duration_seconds,
            thumbnail,
            is_explicit: is_explicit != 0,
        }
    }

    // --- Likes ---

    pub fn toggle_like(&self, track: &Track) -> Result<bool, DbError> {
        let conn = self.lock()?;
        Self::upsert_track_conn(&conn, track)?;
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM liked_songs WHERE video_id = ?1",
                params![track.video_id],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_some() {
            conn.execute(
                "DELETE FROM liked_songs WHERE video_id = ?1",
                params![track.video_id],
            )?;
            Ok(false)
        } else {
            let now = Utc::now().timestamp();
            conn.execute(
                "INSERT INTO liked_songs (video_id, liked_at) VALUES (?1, ?2)",
                params![track.video_id, now],
            )?;
            Ok(true)
        }
    }

    pub fn upsert_liked_tracks_bulk(&self, tracks: &[Track]) -> Result<usize, DbError> {
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        let base_ts = Utc::now().timestamp();
        let mut inserted = 0usize;
        for (idx, track) in tracks.iter().enumerate() {
            if track.video_id.is_empty() {
                continue;
            }
            Self::upsert_track_conn(&tx, track)?;
            // Preserve descending order matching YouTube Music's Liked Songs order
            let liked_at = base_ts.saturating_sub(idx as i64);
            let rows = tx.execute(
                "INSERT OR IGNORE INTO liked_songs (video_id, liked_at) VALUES (?1, ?2)",
                params![track.video_id, liked_at],
            )?;
            inserted += rows;
        }
        tx.commit()?;
        Ok(inserted)
    }

    pub fn get_liked_ids(&self) -> Result<Vec<String>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare("SELECT video_id FROM liked_songs ORDER BY liked_at DESC")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn get_liked_tracks(&self) -> Result<Vec<Track>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT t.video_id, t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit
             FROM liked_songs l
             JOIN tracks t ON t.video_id = l.video_id
             ORDER BY l.liked_at DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Self::row_to_track(
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
            ))
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    // --- Local Playlists ---

    pub fn list_playlists(&self) -> Result<Vec<LocalPlaylist>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT p.id, p.name, p.created_at, p.updated_at,
                    (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count,
                    (SELECT t.thumbnail FROM playlist_tracks pt JOIN tracks t ON t.video_id = pt.video_id
                     WHERE pt.playlist_id = p.id ORDER BY pt.position ASC LIMIT 1) AS cover
             FROM playlists p
             ORDER BY p.updated_at DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(LocalPlaylist {
                id: r.get(0)?,
                name: r.get(1)?,
                created_at: r.get(2)?,
                updated_at: r.get(3)?,
                track_count: r.get::<_, u32>(4)?,
                cover_thumbnail: r.get(5)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn create_playlist(&self, name: &str) -> Result<LocalPlaylist, DbError> {
        let conn = self.lock()?;
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().timestamp();
        let clean = name.trim();
        let final_name = if clean.is_empty() {
            "Untitled Playlist"
        } else {
            clean
        };
        conn.execute(
            "INSERT INTO playlists (id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![id, final_name, now, now],
        )?;
        Ok(LocalPlaylist {
            id,
            name: final_name.to_string(),
            created_at: now,
            updated_at: now,
            track_count: 0,
            cover_thumbnail: None,
        })
    }

    pub fn rename_playlist(&self, playlist_id: &str, name: &str) -> Result<(), DbError> {
        let conn = self.lock()?;
        let now = Utc::now().timestamp();
        conn.execute(
            "UPDATE playlists SET name = ?1, updated_at = ?2 WHERE id = ?3",
            params![name.trim(), now, playlist_id],
        )?;
        Ok(())
    }

    pub fn delete_playlist(&self, playlist_id: &str) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM playlists WHERE id = ?1", params![playlist_id])?;
        Ok(())
    }

    pub fn get_playlist_detail(
        &self,
        playlist_id: &str,
    ) -> Result<Option<LocalPlaylistDetail>, DbError> {
        let conn = self.lock()?;
        let pl: Option<(String, String, i64, i64)> = conn
            .query_row(
                "SELECT id, name, created_at, updated_at FROM playlists WHERE id = ?1",
                params![playlist_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let Some((id, name, created_at, updated_at)) = pl else {
            return Ok(None);
        };

        let mut stmt = conn.prepare(
            "SELECT t.video_id, t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit
             FROM playlist_tracks pt
             JOIN tracks t ON t.video_id = pt.video_id
             WHERE pt.playlist_id = ?1
             ORDER BY pt.position ASC, pt.added_at ASC",
        )?;
        let rows = stmt.query_map(params![playlist_id], |r| {
            Ok(Self::row_to_track(
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
            ))
        })?;
        let mut tracks = Vec::new();
        for r in rows {
            tracks.push(r?);
        }
        let cover_thumbnail = tracks.first().map(|t| t.thumbnail.clone());
        Ok(Some(LocalPlaylistDetail {
            playlist: LocalPlaylist {
                id,
                name,
                created_at,
                updated_at,
                track_count: tracks.len() as u32,
                cover_thumbnail,
            },
            tracks,
        }))
    }

    pub fn add_track_to_playlist(&self, playlist_id: &str, track: &Track) -> Result<(), DbError> {
        let conn = self.lock()?;
        Self::upsert_track_conn(&conn, track)?;
        let next_pos: i64 = conn.query_row(
            "SELECT COALESCE(MAX(position), -1) + 1 FROM playlist_tracks WHERE playlist_id = ?1",
            params![playlist_id],
            |r| r.get(0),
        )?;
        let now = Utc::now().timestamp();
        conn.execute(
            "INSERT OR IGNORE INTO playlist_tracks (playlist_id, video_id, position, added_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![playlist_id, track.video_id, next_pos, now],
        )?;
        conn.execute(
            "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
            params![now, playlist_id],
        )?;
        Ok(())
    }

    pub fn remove_track_from_playlist(
        &self,
        playlist_id: &str,
        video_id: &str,
    ) -> Result<(), DbError> {
        let conn = self.lock()?;
        let now = Utc::now().timestamp();
        conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1 AND video_id = ?2",
            params![playlist_id, video_id],
        )?;
        conn.execute(
            "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
            params![now, playlist_id],
        )?;
        Ok(())
    }

    pub fn reorder_playlist_track(
        &self,
        playlist_id: &str,
        from_index: usize,
        to_index: usize,
    ) -> Result<(), DbError> {
        let mut conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT video_id FROM playlist_tracks
             WHERE playlist_id = ?1
             ORDER BY position ASC, added_at ASC",
        )?;
        let mut ids: Vec<String> = stmt
            .query_map(params![playlist_id], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        if from_index >= ids.len() || to_index >= ids.len() || from_index == to_index {
            return Ok(());
        }

        let moved = ids.remove(from_index);
        ids.insert(to_index, moved);

        let now = Utc::now().timestamp();
        let tx = conn.transaction()?;
        for (idx, vid) in ids.iter().enumerate() {
            tx.execute(
                "UPDATE playlist_tracks SET position = ?1 WHERE playlist_id = ?2 AND video_id = ?3",
                params![idx as i64, playlist_id, vid],
            )?;
        }
        tx.execute(
            "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
            params![now, playlist_id],
        )?;
        tx.commit()?;
        Ok(())
    }

    // --- Play History & Stats ---

    pub fn record_play(&self, track: &Track) -> Result<(), DbError> {
        let conn = self.lock()?;
        Self::upsert_track_conn(&conn, track)?;
        let now = Utc::now().timestamp();
        conn.execute(
            "INSERT INTO play_history (video_id, played_at) VALUES (?1, ?2)",
            params![track.video_id, now],
        )?;
        Ok(())
    }

    pub fn get_history(&self, limit: u32) -> Result<Vec<HistoryEntry>, DbError> {
        let conn = self.lock()?;
        let capped = limit.clamp(1, 500);
        let mut stmt = conn.prepare(
            "SELECT h.id, h.played_at,
                    t.video_id, t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit
             FROM play_history h
             JOIN tracks t ON t.video_id = h.video_id
             ORDER BY h.played_at DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![capped], |r| {
            let track = Self::row_to_track(
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
                r.get(8)?,
            );
            Ok(HistoryEntry {
                id: r.get(0)?,
                played_at: r.get(1)?,
                track,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn clear_history(&self) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM play_history", [])?;
        Ok(())
    }

    pub fn get_listening_stats(&self) -> Result<ListeningStats, DbError> {
        self.get_listening_stats_range(None)
    }

    pub fn get_listening_stats_range(&self, days: Option<u32>) -> Result<ListeningStats, DbError> {
        let conn = self.lock()?;
        let cutoff: i64 = match days {
            Some(d) if d > 0 => Utc::now().timestamp() - (d as i64).saturating_mul(86_400),
            _ => 0,
        };

        let total_plays: u64 = conn.query_row(
            "SELECT COUNT(*) FROM play_history WHERE played_at >= ?1",
            params![cutoff],
            |r| r.get(0),
        )?;
        let unique_tracks: u64 = conn.query_row(
            "SELECT COUNT(DISTINCT video_id) FROM play_history WHERE played_at >= ?1",
            params![cutoff],
            |r| r.get(0),
        )?;
        let total_seconds: u64 = conn.query_row(
            "SELECT COALESCE(SUM(COALESCE(t.duration_seconds, 210)), 0)
             FROM play_history h
             JOIN tracks t ON t.video_id = h.video_id
             WHERE h.played_at >= ?1",
            params![cutoff],
            |r| r.get(0),
        )?;

        let mut stmt = conn.prepare(
            "SELECT COUNT(h.id) AS plays,
                    t.video_id, t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit
             FROM play_history h
             JOIN tracks t ON t.video_id = h.video_id
             WHERE h.played_at >= ?1
             GROUP BY h.video_id
             ORDER BY plays DESC, MAX(h.played_at) DESC
             LIMIT 12",
        )?;
        let rows = stmt.query_map(params![cutoff], |r| {
            let play_count: u32 = r.get(0)?;
            let track = Self::row_to_track(
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
            );
            Ok(TopTrackStat { track, play_count })
        })?;
        let mut top_tracks = Vec::new();
        for r in rows {
            top_tracks.push(r?);
        }

        // Aggregate top artists across all plays in the selected range
        let mut artist_stmt = conn.prepare(
            "SELECT COUNT(h.id) AS plays, t.artists_json, t.thumbnail
             FROM play_history h
             JOIN tracks t ON t.video_id = h.video_id
             WHERE h.played_at >= ?1
             GROUP BY h.video_id
             ORDER BY plays DESC, MAX(h.played_at) DESC",
        )?;
        let artist_rows = artist_stmt.query_map(params![cutoff], |r| {
            Ok((
                r.get::<_, u32>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        let mut artist_map: std::collections::HashMap<String, TopArtistStat> =
            std::collections::HashMap::new();
        for row in artist_rows {
            let (plays, artists_json, thumb) = row?;
            let artists: Vec<ArtistRef> =
                serde_json::from_str(&artists_json).unwrap_or_default();
            let Some(primary) = artists.first() else {
                continue;
            };
            let clean_name = primary.name.trim();
            if clean_name.is_empty() {
                continue;
            }
            let key = clean_name.to_lowercase();
            let entry = artist_map.entry(key).or_insert_with(|| TopArtistStat {
                artist_name: clean_name.to_string(),
                browse_id: primary.browse_id.clone(),
                play_count: 0,
                thumbnail: thumb.clone(),
            });
            entry.play_count = entry.play_count.saturating_add(plays);
            if entry.browse_id.is_none() && primary.browse_id.is_some() {
                entry.browse_id = primary.browse_id.clone();
            }
            if entry.thumbnail.is_empty() && !thumb.is_empty() {
                entry.thumbnail = thumb;
            }
        }
        let mut top_artists: Vec<TopArtistStat> = artist_map.into_values().collect();
        top_artists.sort_by(|a, b| {
            b.play_count
                .cmp(&a.play_count)
                .then_with(|| a.artist_name.cmp(&b.artist_name))
        });
        top_artists.truncate(8);

        Ok(ListeningStats {
            total_plays,
            unique_tracks,
            estimated_minutes: total_seconds / 60,
            top_tracks,
            top_artists,
        })
    }

    // --- Offline Cache & Downloads ---

    pub fn upsert_cached_audio(&self, row: &CachedAudioRow) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO cached_audio (video_id, file_path, mime_type, size_bytes, bitrate_kbps, loudness_db, is_pinned, last_accessed)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(video_id) DO UPDATE SET
                file_path = excluded.file_path,
                mime_type = excluded.mime_type,
                size_bytes = excluded.size_bytes,
                bitrate_kbps = COALESCE(excluded.bitrate_kbps, cached_audio.bitrate_kbps),
                loudness_db = COALESCE(excluded.loudness_db, cached_audio.loudness_db),
                is_pinned = MAX(cached_audio.is_pinned, excluded.is_pinned),
                last_accessed = excluded.last_accessed",
            params![
                row.video_id,
                row.file_path,
                row.mime_type,
                row.size_bytes as i64,
                row.bitrate_kbps,
                row.loudness_db,
                if row.is_pinned { 1 } else { 0 },
                row.last_accessed
            ],
        )?;
        Ok(())
    }

    pub fn get_cached_audio(&self, video_id: &str) -> Result<Option<CachedAudioRow>, DbError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT video_id, file_path, mime_type, size_bytes, bitrate_kbps, loudness_db, is_pinned, last_accessed
             FROM cached_audio WHERE video_id = ?1",
            params![video_id],
            |r| {
                Ok(CachedAudioRow {
                    video_id: r.get(0)?,
                    file_path: r.get(1)?,
                    mime_type: r.get(2)?,
                    size_bytes: r.get::<_, i64>(3)?.max(0) as u64,
                    bitrate_kbps: r.get(4)?,
                    loudness_db: r.get(5)?,
                    is_pinned: r.get::<_, i64>(6)? != 0,
                    last_accessed: r.get(7)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn touch_cached_audio(&self, video_id: &str) -> Result<(), DbError> {
        let conn = self.lock()?;
        let now = Utc::now().timestamp();
        conn.execute(
            "UPDATE cached_audio SET last_accessed = ?1 WHERE video_id = ?2",
            params![now, video_id],
        )?;
        Ok(())
    }

    pub fn set_cached_pinned(&self, video_id: &str, pinned: bool) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE cached_audio SET is_pinned = ?1 WHERE video_id = ?2",
            params![if pinned { 1 } else { 0 }, video_id],
        )?;
        Ok(())
    }

    pub fn remove_cached_audio(&self, video_id: &str) -> Result<Option<String>, DbError> {
        let conn = self.lock()?;
        let path: Option<String> = conn
            .query_row(
                "SELECT file_path FROM cached_audio WHERE video_id = ?1",
                params![video_id],
                |r| r.get(0),
            )
            .optional()?;
        conn.execute(
            "DELETE FROM cached_audio WHERE video_id = ?1",
            params![video_id],
        )?;
        Ok(path)
    }

    pub fn get_cached_ids(&self) -> Result<(Vec<String>, Vec<String>), DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare("SELECT video_id, is_pinned FROM cached_audio")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
        let mut cached = Vec::new();
        let mut pinned = Vec::new();
        for r in rows {
            let (id, p) = r?;
            cached.push(id.clone());
            if p != 0 {
                pinned.push(id);
            }
        }
        Ok((cached, pinned))
    }

    pub fn get_cache_summary(&self, max_cache_mb: u64) -> Result<CacheSummary, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT c.video_id, c.size_bytes, c.mime_type, c.bitrate_kbps, c.loudness_db, c.is_pinned, c.last_accessed,
                    t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit
             FROM cached_audio c
             LEFT JOIN tracks t ON t.video_id = c.video_id
             ORDER BY c.is_pinned DESC, c.last_accessed DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            let video_id: String = r.get(0)?;
            let size_bytes = r.get::<_, i64>(1)?.max(0) as u64;
            let mime_type: String = r.get(2)?;
            let bitrate_kbps: Option<u32> = r.get(3)?;
            let loudness_db: Option<f64> = r.get(4)?;
            let is_pinned = r.get::<_, i64>(5)? != 0;
            let last_accessed: i64 = r.get(6)?;
            let title: Option<String> = r.get(7)?;
            let track = if let Some(title) = title {
                Self::row_to_track(
                    video_id,
                    title,
                    r.get::<_, Option<String>>(8)?.unwrap_or_else(|| "[]".into()),
                    r.get(9)?,
                    r.get(10)?,
                    r.get::<_, Option<String>>(11)?.unwrap_or_default(),
                    r.get::<_, Option<i64>>(12)?.unwrap_or(0),
                )
            } else {
                Track {
                    video_id: video_id.clone(),
                    title: video_id.clone(),
                    artists: vec![],
                    album: None,
                    duration_seconds: None,
                    thumbnail: format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"),
                    is_explicit: false,
                }
            };
            Ok(CachedTrackInfo {
                track,
                size_bytes,
                mime_type,
                bitrate_kbps,
                loudness_db,
                is_pinned,
                last_accessed,
            })
        })?;

        let mut tracks = Vec::new();
        let mut total_bytes = 0u64;
        let mut pinned_count = 0u64;
        for r in rows {
            let item = r?;
            total_bytes = total_bytes.saturating_add(item.size_bytes);
            if item.is_pinned {
                pinned_count += 1;
            }
            tracks.push(item);
        }

        Ok(CacheSummary {
            total_bytes,
            cached_count: tracks.len() as u64,
            pinned_count,
            max_cache_mb,
            tracks,
        })
    }

    pub fn evict_lru_unpinned(&self, max_bytes: u64) -> Result<Vec<String>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT video_id, file_path, size_bytes, is_pinned
             FROM cached_audio
             ORDER BY last_accessed ASC",
        )?;
        let rows: Vec<(String, String, u64, bool)> = stmt
            .query_map([], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get::<_, i64>(2)?.max(0) as u64,
                    r.get::<_, i64>(3)? != 0,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        let mut total: u64 = rows.iter().map(|r| r.2).sum();
        let mut evicted_paths = Vec::new();

        for (vid, path, size, pinned) in rows {
            if total <= max_bytes {
                break;
            }
            if pinned {
                continue;
            }
            conn.execute("DELETE FROM cached_audio WHERE video_id = ?1", params![vid])?;
            total = total.saturating_sub(size);
            evicted_paths.push(path);
        }

        Ok(evicted_paths)
    }

    pub fn clear_unpinned_cache(&self) -> Result<Vec<String>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare("SELECT file_path FROM cached_audio WHERE is_pinned = 0")?;
        let paths: Vec<String> = stmt
            .query_map([], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);
        conn.execute("DELETE FROM cached_audio WHERE is_pinned = 0", [])?;
        Ok(paths)
    }

    // --- Lyrics Cache ---

    pub fn get_cached_lyrics(
        &self,
        video_id: &str,
        provider: &str,
    ) -> Result<Option<LyricsData>, DbError> {
        let conn = self.lock()?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT payload_json FROM lyrics_cache WHERE video_id = ?1 AND provider = ?2",
                params![video_id, provider],
                |r| r.get(0),
            )
            .optional()?;
        match raw {
            Some(json_str) => Ok(serde_json::from_str(&json_str).ok()),
            None => Ok(None),
        }
    }

    pub fn save_cached_lyrics(
        &self,
        video_id: &str,
        provider: &str,
        lyrics: &LyricsData,
    ) -> Result<(), DbError> {
        let conn = self.lock()?;
        let payload = serde_json::to_string(lyrics)?;
        let now = Utc::now().timestamp();
        conn.execute(
            "INSERT INTO lyrics_cache (video_id, provider, payload_json, fetched_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(video_id, provider) DO UPDATE SET
                payload_json = excluded.payload_json,
                fetched_at = excluded.fetched_at",
            params![video_id, provider, payload, now],
        )?;
        Ok(())
    }

    // --- SponsorBlock Cache ---

    pub fn get_cached_sponsor_segments(
        &self,
        video_id: &str,
        ttl_secs: i64,
    ) -> Result<Option<Vec<SponsorSegment>>, DbError> {
        let conn = self.lock()?;
        let row: Option<(String, i64)> = conn
            .query_row(
                "SELECT segments_json, fetched_at FROM sponsorblock_cache WHERE video_id = ?1",
                params![video_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((json_str, fetched_at)) = row {
            if Utc::now().timestamp().saturating_sub(fetched_at) <= ttl_secs {
                if let Ok(parsed) = serde_json::from_str::<Vec<SponsorSegment>>(&json_str) {
                    return Ok(Some(parsed));
                }
            }
        }
        Ok(None)
    }

    pub fn put_cached_sponsor_segments(
        &self,
        video_id: &str,
        segments: &[SponsorSegment],
    ) -> Result<(), DbError> {
        let conn = self.lock()?;
        let payload = serde_json::to_string(segments)?;
        let now = Utc::now().timestamp();
        conn.execute(
            "INSERT INTO sponsorblock_cache (video_id, segments_json, fetched_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(video_id) DO UPDATE SET
                segments_json = excluded.segments_json,
                fetched_at = excluded.fetched_at",
            params![video_id, payload, now],
        )?;
        Ok(())
    }

    // --- Settings ---

    pub fn load_settings(&self) -> Result<AppSettings, DbError> {
        let conn = self.lock()?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings WHERE key = 'app_settings'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        match raw {
            Some(s) => Ok(serde_json::from_str(&s).unwrap_or_default()),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), DbError> {
        let conn = self.lock()?;
        let payload = serde_json::to_string(settings)?;
        conn.execute(
            "INSERT INTO settings (key, value_json) VALUES ('app_settings', ?1)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![payload],
        )?;
        Ok(())
    }

    // --- Persisted Queue State ---

    pub fn load_queue_state(&self) -> Result<Option<PersistedQueue>, DbError> {
        let conn = self.lock()?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings WHERE key = 'playback_queue'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        match raw {
            Some(s) => Ok(serde_json::from_str(&s).ok()),
            None => Ok(None),
        }
    }

    pub fn save_queue_state(&self, queue: &PersistedQueue) -> Result<(), DbError> {
        let conn = self.lock()?;
        let mut bounded = queue.clone();
        if bounded.tracks.len() > 500 {
            bounded.tracks.truncate(500);
            if bounded.current_index >= bounded.tracks.len() as i32 {
                bounded.current_index = bounded.tracks.len() as i32 - 1;
            }
        }
        let payload = serde_json::to_string(&bounded)?;
        conn.execute(
            "INSERT INTO settings (key, value_json) VALUES ('playback_queue', ?1)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![payload],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_track(id: &str, title: &str) -> Track {
        Track {
            video_id: id.to_string(),
            title: title.to_string(),
            artists: vec![ArtistRef {
                name: "Nujabes".to_string(),
                browse_id: Some("UCtest".to_string()),
            }],
            album: Some(AlbumRef {
                name: "Modal Soul".to_string(),
                browse_id: Some("MPREtest".to_string()),
            }),
            duration_seconds: Some(245),
            thumbnail: "https://i.ytimg.com/vi/test/hqdefault.jpg".to_string(),
            is_explicit: false,
        }
    }

    #[test]
    fn sqlite_likes_playlists_history_and_settings_roundtrip() {
        let db = Database::open_in_memory().unwrap();
        let t1 = sample_track("vid1", "Feather");
        let t2 = sample_track("vid2", "Luv(sic)");

        // Likes
        assert!(db.toggle_like(&t1).unwrap());
        assert_eq!(db.get_liked_ids().unwrap(), vec!["vid1"]);
        assert_eq!(db.get_liked_tracks().unwrap().len(), 1);
        assert!(!db.toggle_like(&t1).unwrap());
        assert!(db.get_liked_ids().unwrap().is_empty());

        // Playlists
        let pl = db.create_playlist("Late Night").unwrap();
        db.add_track_to_playlist(&pl.id, &t1).unwrap();
        db.add_track_to_playlist(&pl.id, &t2).unwrap();
        let detail = db.get_playlist_detail(&pl.id).unwrap().unwrap();
        assert_eq!(detail.tracks.len(), 2);
        assert_eq!(detail.tracks[0].video_id, "vid1");
        db.reorder_playlist_track(&pl.id, 0, 1).unwrap();
        let reordered = db.get_playlist_detail(&pl.id).unwrap().unwrap();
        assert_eq!(reordered.tracks[0].video_id, "vid2");
        assert_eq!(reordered.tracks[1].video_id, "vid1");
        db.remove_track_from_playlist(&pl.id, "vid1").unwrap();
        assert_eq!(db.get_playlist_detail(&pl.id).unwrap().unwrap().tracks.len(), 1);

        // SponsorBlock cache
        let segs = vec![SponsorSegment {
            start_sec: 0.0,
            end_sec: 12.5,
            category: "music_offtopic".to_string(),
            uuid: "seg-1".to_string(),
        }];
        db.put_cached_sponsor_segments("vid1", &segs).unwrap();
        let cached_segs = db.get_cached_sponsor_segments("vid1", 3600).unwrap().unwrap();
        assert_eq!(cached_segs.len(), 1);
        assert!((cached_segs[0].end_sec - 12.5).abs() < 1e-6);

        // History & stats
        db.record_play(&t1).unwrap();
        db.record_play(&t1).unwrap();
        db.record_play(&t2).unwrap();
        let stats = db.get_listening_stats().unwrap();
        assert_eq!(stats.total_plays, 3);
        assert_eq!(stats.unique_tracks, 2);
        assert_eq!(stats.top_tracks[0].track.video_id, "vid1");
        assert_eq!(stats.top_tracks[0].play_count, 2);
        assert_eq!(stats.top_artists.len(), 1);
        assert_eq!(stats.top_artists[0].artist_name, "Nujabes");
        assert_eq!(stats.top_artists[0].play_count, 3);

        let weekly = db.get_listening_stats_range(Some(7)).unwrap();
        assert_eq!(weekly.total_plays, 3);

        // Settings
        let mut s = AppSettings::default();
        s.crossfade_seconds = 5.5;
        s.eq_enabled = true;
        db.save_settings(&s).unwrap();
        let loaded = db.load_settings().unwrap();
        assert!((loaded.crossfade_seconds - 5.5).abs() < 1e-6);
        assert!(loaded.eq_enabled);

        // Queue persistence
        let q = PersistedQueue {
            tracks: vec![t1.clone(), t2.clone()],
            current_index: 1,
            position_seconds: 42.5,
            shuffle: true,
            repeat: "all".to_string(),
        };
        db.save_queue_state(&q).unwrap();
        let restored = db.load_queue_state().unwrap().unwrap();
        assert_eq!(restored.tracks.len(), 2);
        assert_eq!(restored.current_index, 1);
        assert!((restored.position_seconds - 42.5).abs() < 1e-6);
        assert!(restored.shuffle);
        assert_eq!(restored.repeat, "all");
    }
}
