import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/browse_provider.dart';
import '../../providers/library_provider.dart';
import '../../providers/player_provider.dart';
import '../../providers/service_providers.dart';
import '../widgets/media_card.dart';
import '../widgets/mini_player_bar.dart';
import '../widgets/track_tile.dart';
import '../widgets/velune_artwork.dart';

class AlbumDetailScreen extends ConsumerWidget {
  final String browseId;
  const AlbumDetailScreen({super.key, required this.browseId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncAlbum = ref.watch(albumDetailProvider(browseId));

    return Scaffold(
      appBar: AppBar(title: const Text('Album')),
      bottomNavigationBar: const SafeArea(child: MiniPlayerBar()),
      body: asyncAlbum.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Could not load album: $e')),
        data: (album) {
          return ListView(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 32),
            children: [
              _HeaderCard(
                thumbnail: album.thumbnail,
                title: album.title,
                subtitle: [
                  album.artistDisplay,
                  if (album.year != null) album.year!,
                  '${album.tracks.length} tracks',
                ].join(' · '),
                description: album.description,
                onPlayAll: album.tracks.isEmpty
                    ? null
                    : () => ref.read(playerProvider.notifier).playTrack(
                          album.tracks.first,
                          contextQueue: album.tracks,
                          startIndex: 0,
                        ),
                onShuffle: album.tracks.isEmpty
                    ? null
                    : () {
                        final shuffled = List<Track>.from(album.tracks)
                          ..shuffle();
                        ref.read(playerProvider.notifier).playTrack(
                              shuffled.first,
                              contextQueue: shuffled,
                              startIndex: 0,
                            );
                      },
              ),
              const SizedBox(height: 14),
              ...album.tracks.asMap().entries.map((e) {
                return TrackTile(
                  track: e.value,
                  indexNumber: e.key + 1,
                  onTap: () => ref.read(playerProvider.notifier).playTrack(
                        e.value,
                        contextQueue: album.tracks,
                        startIndex: e.key,
                      ),
                );
              }),
            ],
          );
        },
      ),
    );
  }
}

class PlaylistDetailScreen extends ConsumerStatefulWidget {
  final String browseId;
  const PlaylistDetailScreen({super.key, required this.browseId});

  @override
  ConsumerState<PlaylistDetailScreen> createState() =>
      _PlaylistDetailScreenState();
}

class _PlaylistDetailScreenState extends ConsumerState<PlaylistDetailScreen> {
  final List<Track> _extraTracks = [];
  String? _nextContinuation;
  bool _initializedCont = false;
  bool _loadingMore = false;

  Future<void> _loadMore() async {
    final token = _nextContinuation;
    if (token == null || _loadingMore) return;
    setState(() => _loadingMore = true);
    try {
      final page =
          await ref.read(innerTubeProvider).getPlaylistContinuation(token);
      if (mounted) {
        setState(() {
          _extraTracks.addAll(page.tracks);
          _nextContinuation = page.continuation;
          _loadingMore = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final asyncPl = ref.watch(playlistDetailProvider(widget.browseId));

    return Scaffold(
      appBar: AppBar(title: const Text('Playlist')),
      bottomNavigationBar: const SafeArea(child: MiniPlayerBar()),
      body: asyncPl.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Could not load playlist: $e')),
        data: (pl) {
          if (!_initializedCont) {
            _initializedCont = true;
            _nextContinuation = pl.continuation;
          }
          final allTracks = [...pl.tracks, ..._extraTracks];
          return ListView(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 32),
            children: [
              _HeaderCard(
                thumbnail: pl.thumbnail,
                title: pl.title,
                subtitle: [
                  pl.author,
                  if (pl.trackCountText != null) pl.trackCountText!,
                ].join(' · '),
                description: pl.description,
                onPlayAll: allTracks.isEmpty
                    ? null
                    : () => ref.read(playerProvider.notifier).playTrack(
                          allTracks.first,
                          contextQueue: allTracks,
                          startIndex: 0,
                        ),
                onShuffle: allTracks.isEmpty
                    ? null
                    : () {
                        final shuffled = List<Track>.from(allTracks)..shuffle();
                        ref.read(playerProvider.notifier).playTrack(
                              shuffled.first,
                              contextQueue: shuffled,
                              startIndex: 0,
                            );
                      },
              ),
              const SizedBox(height: 14),
              ...allTracks.asMap().entries.map((e) {
                return TrackTile(
                  track: e.value,
                  indexNumber: e.key + 1,
                  onTap: () => ref.read(playerProvider.notifier).playTrack(
                        e.value,
                        contextQueue: allTracks,
                        startIndex: e.key,
                      ),
                );
              }),
              if (_nextContinuation != null)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  child: Center(
                    child: OutlinedButton(
                      onPressed: _loadingMore ? null : _loadMore,
                      child: Text(
                        _loadingMore ? 'Loading more...' : 'Load more tracks',
                      ),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}

class LocalPlaylistDetailScreen extends ConsumerWidget {
  final String playlistId;
  const LocalPlaylistDetailScreen({super.key, required this.playlistId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncDetail = ref.watch(localPlaylistDetailProvider(playlistId));

    return Scaffold(
      appBar: AppBar(title: const Text('Local Playlist')),
      bottomNavigationBar: const SafeArea(child: MiniPlayerBar()),
      body: asyncDetail.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error: $e')),
        data: (detail) {
          if (detail == null) {
            return const Center(child: Text('Playlist not found'));
          }
          final tracks = detail.tracks;
          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 8, 14, 10),
                child: _HeaderCard(
                  thumbnail: detail.playlist.coverThumbnail ?? '',
                  title: detail.playlist.name,
                  subtitle: '${tracks.length} tracks · Stored locally',
                  onPlayAll: tracks.isEmpty
                      ? null
                      : () => ref.read(playerProvider.notifier).playTrack(
                            tracks.first,
                            contextQueue: tracks,
                            startIndex: 0,
                          ),
                  onShuffle: tracks.isEmpty
                      ? null
                      : () {
                          final shuffled = List<Track>.from(tracks)..shuffle();
                          ref.read(playerProvider.notifier).playTrack(
                                shuffled.first,
                                contextQueue: shuffled,
                                startIndex: 0,
                              );
                        },
                ),
              ),
              Expanded(
                child: tracks.isEmpty
                    ? const Center(
                        child: Text(
                          'This playlist has no tracks yet.',
                          style: TextStyle(color: VeluneColors.ink2),
                        ),
                      )
                    : ReorderableListView.builder(
                        padding: const EdgeInsets.fromLTRB(8, 4, 8, 32),
                        itemCount: tracks.length,
                        onReorder: (oldIndex, newIndex) async {
                          final target =
                              oldIndex < newIndex ? newIndex - 1 : newIndex;
                          await ref
                              .read(libraryProvider.notifier)
                              .reorderPlaylistTrack(
                                playlistId,
                                oldIndex,
                                target,
                              );
                          ref.invalidate(
                            localPlaylistDetailProvider(playlistId),
                          );
                        },
                        itemBuilder: (_, i) {
                          final t = tracks[i];
                          return Container(
                            key: ValueKey(t.videoId),
                            child: TrackTile(
                              track: t,
                              indexNumber: i + 1,
                              onTap: () =>
                                  ref.read(playerProvider.notifier).playTrack(
                                        t,
                                        contextQueue: tracks,
                                        startIndex: i,
                                      ),
                              onRemoveFromPlaylist: () async {
                                await ref
                                    .read(libraryProvider.notifier)
                                    .removeTrackFromPlaylist(
                                      playlistId,
                                      t.videoId,
                                    );
                                ref.invalidate(
                                  localPlaylistDetailProvider(playlistId),
                                );
                              },
                            ),
                          );
                        },
                      ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class ArtistDetailScreen extends ConsumerWidget {
  final String browseId;
  const ArtistDetailScreen({super.key, required this.browseId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncArtist = ref.watch(artistDetailProvider(browseId));

    return Scaffold(
      appBar: AppBar(title: const Text('Artist')),
      bottomNavigationBar: const SafeArea(child: MiniPlayerBar()),
      body: asyncArtist.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Could not load artist: $e')),
        data: (artist) {
          return ListView(
            padding: const EdgeInsets.only(bottom: 32),
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                child: Column(
                  children: [
                    VeluneArtwork(
                      url: artist.thumbnail,
                      size: 132,
                      circular: true,
                      fallbackIcon: Icons.person_rounded,
                    ),
                    const SizedBox(height: 12),
                    Text(
                      artist.name,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.displayMedium,
                    ),
                    if (artist.subscribers != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        artist.subscribers!,
                        style: const TextStyle(
                          color: VeluneColors.ink2,
                          fontSize: 13,
                        ),
                      ),
                    ],
                    if (artist.topSongs.isNotEmpty) ...[
                      const SizedBox(height: 14),
                      FilledButton.icon(
                        onPressed: () {
                          ref.read(playerProvider.notifier).playTrack(
                                artist.topSongs.first,
                                contextQueue: artist.topSongs,
                                startIndex: 0,
                              );
                        },
                        icon: const Icon(Icons.play_arrow_rounded),
                        label: const Text('Play Top Songs'),
                      ),
                    ],
                  ],
                ),
              ),
              if (artist.topSongs.isNotEmpty) ...[
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                  child: Text(
                    'Top Songs',
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  child: Column(
                    children: artist.topSongs.asMap().entries.map((e) {
                      return TrackTile(
                        track: e.value,
                        indexNumber: e.key + 1,
                        onTap: () => ref.read(playerProvider.notifier).playTrack(
                              e.value,
                              contextQueue: artist.topSongs,
                              startIndex: e.key,
                            ),
                      );
                    }).toList(),
                  ),
                ),
                const SizedBox(height: 16),
              ],
              ...artist.sections.map((s) => ShelfSectionView(section: s)),
            ],
          );
        },
      ),
    );
  }
}

class _HeaderCard extends StatelessWidget {
  final String thumbnail;
  final String title;
  final String subtitle;
  final String? description;
  final VoidCallback? onPlayAll;
  final VoidCallback? onShuffle;

  const _HeaderCard({
    required this.thumbnail,
    required this.title,
    required this.subtitle,
    this.description,
    this.onPlayAll,
    this.onShuffle,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: VeluneColors.bgSurface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: VeluneColors.hairline),
      ),
      child: Column(
        children: [
          Row(
            children: [
              VeluneArtwork(url: thumbnail, size: 96, radius: 14),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    const SizedBox(height: 5),
                    Text(
                      subtitle,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: VeluneColors.ink2,
                        fontSize: 12.5,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (description != null && description!.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(
              description!,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: VeluneColors.ink2, fontSize: 12.5),
            ),
          ],
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: onPlayAll,
                  icon: const Icon(Icons.play_arrow_rounded, size: 20),
                  label: const Text('Play All'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: onShuffle,
                  icon: const Icon(Icons.shuffle_rounded, size: 18),
                  label: const Text('Shuffle'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
