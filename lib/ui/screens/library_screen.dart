import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../core/utils/formatters.dart';
import '../../providers/library_provider.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/media_card.dart';
import '../widgets/onda_icons.dart';
import '../widgets/track_tile.dart';
import '../widgets/velune_artwork.dart';
import '../widgets/ytm_login_sheet.dart';
import 'detail_screens.dart';

class LibraryScreen extends ConsumerStatefulWidget {
  const LibraryScreen({super.key});

  @override
  ConsumerState<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends ConsumerState<LibraryScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabCtrl;

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 5, vsync: this);
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final palette = ref.watch(activePaletteProvider);

    return Scaffold(
      backgroundColor: Colors.transparent,
      appBar: AppBar(
        toolbarHeight: 68,
        titleSpacing: 18,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'YOUR ARCHIVE',
              style: ondaMastheadStyle(
                fontSize: 9.5,
                color: palette.accent,
                letterSpacing: 2.2,
              ),
            ),
            Text(
              'Library',
              style: ondaEditorialStyle(fontSize: 27, letterSpacing: -0.6),
            ),
          ],
        ),
        actions: [
          Tooltip(
            message: 'YouTube Music Sync',
            child: GestureDetector(
              onTap: () => showYtmAccountSheet(context),
              child: Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: VeluneColors.bgSurface.withValues(alpha: 0.78),
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: const OndaIcon(
                  OndaGlyph.refresh,
                  size: 18,
                  color: VeluneColors.ink1,
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          Tooltip(
            message: 'New Playlist',
            child: GestureDetector(
              onTap: () async {
                final name = await showCreatePlaylistPrompt(context);
                if (name != null && name.trim().isNotEmpty) {
                  await ref.read(libraryProvider.notifier).createPlaylist(name);
                }
              },
              child: Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: VeluneColors.bgSurface.withValues(alpha: 0.78),
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: const OndaIcon(
                  OndaGlyph.plus,
                  size: 18,
                  color: VeluneColors.ink1,
                ),
              ),
            ),
          ),
          const SizedBox(width: 16),
        ],
        bottom: TabBar(
          controller: _tabCtrl,
          isScrollable: true,
          tabAlignment: TabAlignment.start,
          indicatorColor: palette.accent,
          indicatorWeight: 2.5,
          labelColor: palette.accent,
          unselectedLabelColor: VeluneColors.ink2,
          dividerColor: Colors.transparent,
          tabs: const [
            Tab(text: 'Liked'),
            Tab(text: 'Playlists'),
            Tab(text: 'Offline'),
            Tab(text: 'History'),
            Tab(text: 'Stats'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tabCtrl,
        children: const [
          _LikedTab(),
          _PlaylistsTab(),
          _OfflineTab(),
          _HistoryTab(),
          _StatsTab(),
        ],
      ),
    );
  }
}

class _LikedTab extends ConsumerWidget {
  const _LikedTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final liked = ref.watch(libraryProvider.select((l) => l.likedTracks));
    if (liked.isEmpty) {
      return const Center(
        child: Text(
          'No liked songs yet. Tap the heart on any track.',
          style: TextStyle(color: VeluneColors.ink2),
        ),
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(10, 10, 10, 175),
      itemCount: liked.length + 1,
      itemBuilder: (_, i) {
        if (i == 0) {
          return Padding(
            padding: const EdgeInsets.fromLTRB(8, 4, 8, 12),
            child: Row(
              children: [
                Text(
                  '${liked.length} liked tracks',
                  style: const TextStyle(color: VeluneColors.ink2, fontSize: 13),
                ),
                const Spacer(),
                FilledButton.icon(
                  onPressed: () {
                    ref.read(playerProvider.notifier).playTrack(
                          liked.first,
                          contextQueue: liked,
                          startIndex: 0,
                        );
                  },
                  icon: const Icon(Icons.play_arrow_rounded, size: 18),
                  label: const Text('Play all'),
                ),
              ],
            ),
          );
        }
        final track = liked[i - 1];
        return TrackTile(
          track: track,
          onTap: () => ref.read(playerProvider.notifier).playTrack(
                track,
                contextQueue: liked,
                startIndex: i - 1,
              ),
        );
      },
    );
  }
}

class _PlaylistsTab extends ConsumerWidget {
  const _PlaylistsTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lib = ref.watch(libraryProvider);
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 175),
      children: [
        Row(
          children: [
            const Expanded(
              child: Text(
                'Local Playlists',
                style: TextStyle(
                  color: VeluneColors.ink1,
                  fontSize: 16,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            TextButton.icon(
              onPressed: () async {
                final name = await showCreatePlaylistPrompt(context);
                if (name != null && name.trim().isNotEmpty) {
                  await ref.read(libraryProvider.notifier).createPlaylist(name);
                }
              },
              icon: const Icon(Icons.add_rounded, size: 18),
              label: const Text('Create'),
            ),
          ],
        ),
        if (lib.playlists.isEmpty)
          Container(
            padding: const EdgeInsets.all(20),
            margin: const EdgeInsets.only(top: 6, bottom: 18),
            decoration: BoxDecoration(
              color: VeluneColors.bgSurface,
              borderRadius: BorderRadius.circular(20),
            ),
            child: const Text(
              'Create a local playlist to organize tracks offline without needing an account.',
              style: TextStyle(color: VeluneColors.ink2, fontSize: 13),
            ),
          )
        else
          ...lib.playlists.map((pl) {
            return ListTile(
              contentPadding: const EdgeInsets.symmetric(vertical: 4),
              leading: VeluneArtwork(
                url: pl.coverThumbnail,
                size: 52,
                radius: 10,
                fallbackIcon: Icons.queue_music_rounded,
              ),
              title: Text(
                pl.name,
                style: const TextStyle(
                  color: VeluneColors.ink1,
                  fontWeight: FontWeight.w600,
                ),
              ),
              subtitle: Text(
                '${pl.trackCount} tracks',
                style: const TextStyle(color: VeluneColors.ink2, fontSize: 12),
              ),
              trailing: PopupMenuButton<String>(
                color: VeluneColors.bgElevated,
                onSelected: (action) async {
                  if (action == 'rename') {
                    final next = await showCreatePlaylistPrompt(
                      context,
                      initialName: pl.name,
                      title: 'Rename Playlist',
                    );
                    if (next != null && next.trim().isNotEmpty) {
                      await ref
                          .read(libraryProvider.notifier)
                          .renamePlaylist(pl.id, next);
                    }
                  } else if (action == 'delete') {
                    await ref
                        .read(libraryProvider.notifier)
                        .deletePlaylist(pl.id);
                  }
                },
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 'rename', child: Text('Rename')),
                  PopupMenuItem(value: 'delete', child: Text('Delete')),
                ],
              ),
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) =>
                        LocalPlaylistDetailScreen(playlistId: pl.id),
                  ),
                );
              },
            );
          }),
        if (lib.ytmPlaylists.isNotEmpty) ...[
          const SizedBox(height: 18),
          ShelfSectionView(
            section: ShelfSection(
              title: 'YouTube Music Playlists',
              layout: 'carousel',
              items: lib.ytmPlaylists,
            ),
          ),
        ],
        if (lib.ytmAlbums.isNotEmpty)
          ShelfSectionView(
            section: ShelfSection(
              title: 'Saved Albums',
              layout: 'carousel',
              items: lib.ytmAlbums,
            ),
          ),
      ],
    );
  }
}

class _OfflineTab extends ConsumerWidget {
  const _OfflineTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final cache = ref.watch(libraryProvider.select((l) => l.cacheSummary));
    final palette = ref.watch(activePaletteProvider);
    final maxBytes = cache.maxCacheMb * 1024 * 1024;
    final ratio = maxBytes > 0 ? (cache.totalBytes / maxBytes).clamp(0.0, 1.0) : 0.0;

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 175),
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: VeluneColors.bgSurface,
            borderRadius: BorderRadius.circular(20),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      '${formatBytes(cache.totalBytes)} / ${cache.maxCacheMb} MB',
                      style: veluneMonoStyle(
                        fontSize: 13.5,
                        color: VeluneColors.ink1,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: cache.cachedCount > cache.pinnedCount
                        ? () => ref
                            .read(libraryProvider.notifier)
                            .clearUnpinnedCache()
                        : null,
                    child: const Text('Clear auto-cache'),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(
                  value: ratio,
                  minHeight: 5,
                  backgroundColor: VeluneColors.bgElevated,
                  valueColor: AlwaysStoppedAnimation(palette.accent),
                ),
              ),
              const SizedBox(height: 8),
              Text(
                '${cache.pinnedCount} downloaded offline · ${cache.cachedCount - cache.pinnedCount} auto-cached',
                style: const TextStyle(color: VeluneColors.ink2, fontSize: 12),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        if (cache.tracks.isEmpty)
          const Padding(
            padding: EdgeInsets.all(28),
            child: Center(
              child: Text(
                'No downloaded or cached tracks yet.',
                style: TextStyle(color: VeluneColors.ink2),
              ),
            ),
          )
        else
          ...cache.tracks.asMap().entries.map((entry) {
            final idx = entry.key;
            final item = entry.value;
            final allTracks = cache.tracks.map((e) => e.track).toList();
            return TrackTile(
              track: item.track,
              onTap: () => ref.read(playerProvider.notifier).playTrack(
                    item.track,
                    contextQueue: allTracks,
                    startIndex: idx,
                  ),
              trailingExtra: Text(
                formatBytes(item.sizeBytes),
                style: veluneMonoStyle(fontSize: 10.5, color: VeluneColors.ink3),
              ),
            );
          }),
      ],
    );
  }
}

class _HistoryTab extends ConsumerWidget {
  const _HistoryTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final history = ref.watch(libraryProvider.select((l) => l.history));
    if (history.isEmpty) {
      return const Center(
        child: Text(
          'Your listening history will appear here.',
          style: TextStyle(color: VeluneColors.ink2),
        ),
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 175),
      itemCount: history.length + 1,
      itemBuilder: (_, i) {
        if (i == 0) {
          return Padding(
            padding: const EdgeInsets.fromLTRB(10, 2, 8, 8),
            child: Row(
              children: [
                Text(
                  'Recently played (${history.length})',
                  style: const TextStyle(color: VeluneColors.ink2, fontSize: 13),
                ),
                const Spacer(),
                TextButton(
                  onPressed: () =>
                      ref.read(libraryProvider.notifier).clearHistory(),
                  child: const Text('Clear'),
                ),
              ],
            ),
          );
        }
        final entry = history[i - 1];
        return TrackTile(
          track: entry.track,
          onTap: () => ref
              .read(playerProvider.notifier)
              .playTrack(entry.track, autoRadio: true),
          trailingExtra: Text(
            formatRelativeTime(entry.playedAt),
            style: const TextStyle(color: VeluneColors.ink3, fontSize: 11),
          ),
        );
      },
    );
  }
}

class _StatsTab extends ConsumerWidget {
  const _StatsTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final stats = ref.watch(libraryProvider.select((l) => l.stats));
    final palette = ref.watch(activePaletteProvider);

    if (stats.totalPlays == 0) {
      return const Center(
        child: Text(
          'Play a few songs to build your Onda listening stats.',
          style: TextStyle(color: VeluneColors.ink2),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 175),
      children: [
        Row(
          children: [
            _StatCard(
              label: 'Total Plays',
              value: '${stats.totalPlays}',
              accent: palette.accent,
            ),
            const SizedBox(width: 10),
            _StatCard(
              label: 'Unique Songs',
              value: '${stats.uniqueTracks}',
              accent: palette.accent,
            ),
            const SizedBox(width: 10),
            _StatCard(
              label: 'Minutes',
              value: '${stats.estimatedMinutes}',
              accent: palette.accent,
            ),
          ],
        ),
        if (stats.topArtists.isNotEmpty) ...[
          const SizedBox(height: 20),
          const Text(
            'Top Artists',
            style: TextStyle(
              color: VeluneColors.ink1,
              fontSize: 16,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 10),
          SizedBox(
            height: 126,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: stats.topArtists.length,
              separatorBuilder: (_, __) => const SizedBox(width: 14),
              itemBuilder: (_, i) {
                final a = stats.topArtists[i];
                return SizedBox(
                  width: 84,
                  child: InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: a.browseId != null
                        ? () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) =>
                                    ArtistDetailScreen(browseId: a.browseId!),
                              ),
                            );
                          }
                        : null,
                    child: Column(
                      children: [
                        VeluneArtwork(
                          url: a.thumbnail,
                          size: 72,
                          circular: true,
                          fallbackIcon: Icons.person_rounded,
                        ),
                        const SizedBox(height: 6),
                        Text(
                          a.artistName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: VeluneColors.ink1,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Text(
                          '${a.playCount} plays',
                          style: const TextStyle(
                            color: VeluneColors.ink3,
                            fontSize: 10.5,
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
        ],
        if (stats.topTracks.isNotEmpty) ...[
          const SizedBox(height: 18),
          const Text(
            'Most Played Songs',
            style: TextStyle(
              color: VeluneColors.ink1,
              fontSize: 16,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 8),
          ...stats.topTracks.asMap().entries.map((entry) {
            final idx = entry.key;
            final st = entry.value;
            final tracks = stats.topTracks.map((e) => e.track).toList();
            return TrackTile(
              track: st.track,
              indexNumber: idx + 1,
              trailingExtra: Text(
                '${st.playCount}x',
                style: veluneMonoStyle(fontSize: 11, color: palette.accent),
              ),
              onTap: () => ref.read(playerProvider.notifier).playTrack(
                    st.track,
                    contextQueue: tracks,
                    startIndex: idx,
                  ),
            );
          }),
        ],
      ],
    );
  }
}

class _StatCard extends StatelessWidget {
  final String label;
  final String value;
  final Color accent;
  const _StatCard({
    required this.label,
    required this.value,
    required this.accent,
  });

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 10),
        decoration: BoxDecoration(
          color: VeluneColors.bgSurface,
          borderRadius: BorderRadius.circular(20),
        ),
        child: Column(
          children: [
            Text(
              value,
              style: veluneMonoStyle(
                fontSize: 20,
                color: accent,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              label,
              style: const TextStyle(color: VeluneColors.ink2, fontSize: 11.5),
            ),
          ],
        ),
      ),
    );
  }
}
