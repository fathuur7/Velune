import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../core/utils/formatters.dart';
import '../../providers/library_provider.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import '../screens/detail_screens.dart';
import 'share_card_sheet.dart';
import 'velune_artwork.dart';

class TrackTile extends ConsumerWidget {
  final Track track;
  final VoidCallback onTap;
  final int? indexNumber;
  final Widget? trailingExtra;
  final VoidCallback? onRemoveFromPlaylist;

  const TrackTile({
    super.key,
    required this.track,
    required this.onTap,
    this.indexNumber,
    this.trailingExtra,
    this.onRemoveFromPlaylist,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final palette = ref.watch(activePaletteProvider);
    final currentVideoId =
        ref.watch(playerProvider.select((s) => s.currentTrack?.videoId));
    final isPlaying = ref.watch(playerProvider.select((s) => s.isPlaying));
    final isLiked =
        ref.watch(libraryProvider.select((l) => l.likedIds.contains(track.videoId)));
    final isPinned =
        ref.watch(libraryProvider.select((l) => l.pinnedIds.contains(track.videoId)));
    final dlProg = ref.watch(
      libraryProvider.select((l) => l.downloadProgress[track.videoId]),
    );
    final isActive = currentVideoId == track.videoId;

    return InkWell(
      onTap: onTap,
      onLongPress: () => showTrackActionsSheet(
        context,
        ref,
        track,
        onRemoveFromPlaylist: onRemoveFromPlaylist,
      ),
      borderRadius: BorderRadius.circular(12),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        decoration: BoxDecoration(
          color: isActive ? palette.pillBg : Colors.transparent,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: isActive ? palette.pillBorder : Colors.transparent,
          ),
        ),
        child: Row(
          children: [
            if (indexNumber != null)
              SizedBox(
                width: 26,
                child: isActive
                    ? Center(
                        child: PlayingBarsIndicator(
                          color: palette.accent,
                          animate: isPlaying,
                          size: 14,
                        ),
                      )
                    : Text(
                        '$indexNumber',
                        textAlign: TextAlign.center,
                        style: veluneMonoStyle(
                          fontSize: 12,
                          color: VeluneColors.ink3,
                        ),
                      ),
              ),
            Stack(
              alignment: Alignment.center,
              children: [
                VeluneArtwork(url: track.thumbnail, size: 48, radius: 9),
                if (isActive && indexNumber == null)
                  Container(
                    width: 48,
                    height: 48,
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.55),
                      borderRadius: BorderRadius.circular(9),
                    ),
                    alignment: Alignment.center,
                    child: PlayingBarsIndicator(
                      color: palette.accent,
                      animate: isPlaying,
                      size: 16,
                    ),
                  ),
              ],
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          track.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: isActive ? palette.accent : VeluneColors.ink1,
                            fontSize: 14.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      if (track.isExplicit) ...[
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 4,
                            vertical: 1,
                          ),
                          decoration: BoxDecoration(
                            color: VeluneColors.bgElevated,
                            borderRadius: BorderRadius.circular(4),
                            border: Border.all(color: VeluneColors.hairline),
                          ),
                          child: const Text(
                            'E',
                            style: TextStyle(
                              fontSize: 9,
                              fontWeight: FontWeight.w700,
                              color: VeluneColors.ink2,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      if (isPinned) ...[
                        Icon(
                          Icons.offline_pin_rounded,
                          size: 13,
                          color: palette.accent,
                        ),
                        const SizedBox(width: 4),
                      ] else if (dlProg != null) ...[
                        SizedBox(
                          width: 12,
                          height: 12,
                          child: CircularProgressIndicator(
                            value: dlProg > 0.03 ? dlProg : null,
                            strokeWidth: 1.8,
                            color: palette.accent,
                          ),
                        ),
                        const SizedBox(width: 5),
                      ],
                      Expanded(
                        child: Text(
                          track.artistDisplay,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: VeluneColors.ink2,
                            fontSize: 12.5,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            if (track.durationSeconds != null) ...[
              const SizedBox(width: 6),
              Text(
                formatDurationSeconds(track.durationSeconds),
                style: veluneMonoStyle(fontSize: 11.5, color: VeluneColors.ink3),
              ),
            ],
            if (trailingExtra != null) ...[
              const SizedBox(width: 4),
              trailingExtra!,
            ],
            IconButton(
              icon: Icon(
                isLiked ? Icons.favorite_rounded : Icons.favorite_border_rounded,
                size: 19,
                color: isLiked ? VeluneColors.likePink : VeluneColors.ink3,
              ),
              visualDensity: VisualDensity.compact,
              onPressed: () => ref.read(libraryProvider.notifier).toggleLike(track),
            ),
            IconButton(
              icon: const Icon(
                Icons.more_vert_rounded,
                size: 19,
                color: VeluneColors.ink2,
              ),
              visualDensity: VisualDensity.compact,
              onPressed: () => showTrackActionsSheet(
                context,
                ref,
                track,
                onRemoveFromPlaylist: onRemoveFromPlaylist,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Future<void> showTrackActionsSheet(
  BuildContext context,
  WidgetRef ref,
  Track track, {
  VoidCallback? onRemoveFromPlaylist,
}) async {
  final lib = ref.read(libraryProvider);
  final isLiked = lib.likedIds.contains(track.videoId);
  final isPinned = lib.pinnedIds.contains(track.videoId);
  final artistRef = track.artists.where((a) => a.browseId != null).firstOrNull;
  final albumRef = track.album?.browseId != null ? track.album : null;

  await showModalBottomSheet<void>(
    context: context,
    backgroundColor: VeluneColors.bgSurface,
    isScrollControlled: true,
    builder: (ctx) {
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 36,
                height: 4,
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: VeluneColors.ink3.withValues(alpha: 0.4),
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              Row(
                children: [
                  VeluneArtwork(url: track.thumbnail, size: 52, radius: 10),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          track.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 15.5,
                            fontWeight: FontWeight.w600,
                            color: VeluneColors.ink1,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          track.artistDisplay,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 13,
                            color: VeluneColors.ink2,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              const Divider(height: 1, color: VeluneColors.hairline),
              const SizedBox(height: 6),
              _ActionRow(
                icon: Icons.radio_rounded,
                label: 'Start Radio (Auto-Radio)',
                onTap: () {
                  Navigator.pop(ctx);
                  ref.read(playerProvider.notifier).startRadioFromTrack(track);
                },
              ),
              _ActionRow(
                icon: Icons.playlist_play_rounded,
                label: 'Play Next',
                onTap: () {
                  Navigator.pop(ctx);
                  ref.read(playerProvider.notifier).playNextInQueue(track);
                },
              ),
              _ActionRow(
                icon: Icons.queue_music_rounded,
                label: 'Add to Queue',
                onTap: () {
                  Navigator.pop(ctx);
                  ref.read(playerProvider.notifier).addToQueue(track);
                },
              ),
              _ActionRow(
                icon: Icons.playlist_add_rounded,
                label: 'Add to Local Playlist',
                onTap: () {
                  Navigator.pop(ctx);
                  showAddToPlaylistDialog(context, ref, track);
                },
              ),
              _ActionRow(
                icon: isLiked
                    ? Icons.favorite_rounded
                    : Icons.favorite_border_rounded,
                iconColor: isLiked ? VeluneColors.likePink : null,
                label: isLiked ? 'Remove from Liked Songs' : 'Like Song',
                onTap: () {
                  Navigator.pop(ctx);
                  ref.read(libraryProvider.notifier).toggleLike(track);
                },
              ),
              _ActionRow(
                icon: isPinned
                    ? Icons.delete_outline_rounded
                    : Icons.download_rounded,
                label: isPinned ? 'Remove Offline Download' : 'Download Offline',
                onTap: () {
                  Navigator.pop(ctx);
                  if (isPinned) {
                    ref
                        .read(libraryProvider.notifier)
                        .deleteCachedTrack(track.videoId);
                  } else {
                    ref.read(libraryProvider.notifier).downloadTrack(track);
                  }
                },
              ),
              if (artistRef != null)
                _ActionRow(
                  icon: Icons.person_outline_rounded,
                  label: 'Go to Artist (${artistRef.name})',
                  onTap: () {
                    Navigator.pop(ctx);
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) =>
                            ArtistDetailScreen(browseId: artistRef.browseId!),
                      ),
                    );
                  },
                ),
              if (albumRef != null)
                _ActionRow(
                  icon: Icons.album_outlined,
                  label: 'Go to Album (${albumRef.name})',
                  onTap: () {
                    Navigator.pop(ctx);
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) =>
                            AlbumDetailScreen(browseId: albumRef.browseId!),
                      ),
                    );
                  },
                ),
              _ActionRow(
                icon: Icons.ios_share_rounded,
                label: 'Create Velune Share Card',
                onTap: () {
                  Navigator.pop(ctx);
                  showShareCardSheet(context, track: track);
                },
              ),
              if (onRemoveFromPlaylist != null)
                _ActionRow(
                  icon: Icons.remove_circle_outline_rounded,
                  iconColor: VeluneColors.danger,
                  label: 'Remove from this Playlist',
                  onTap: () {
                    Navigator.pop(ctx);
                    onRemoveFromPlaylist();
                  },
                ),
            ],
          ),
        ),
      );
    },
  );
}

class _ActionRow extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color? iconColor;
  final VoidCallback onTap;

  const _ActionRow({
    required this.icon,
    required this.label,
    this.iconColor,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return ListTile(
      dense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 6),
      leading: Icon(icon, size: 21, color: iconColor ?? VeluneColors.ink1),
      title: Text(
        label,
        style: const TextStyle(fontSize: 14, color: VeluneColors.ink1),
      ),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      onTap: onTap,
    );
  }
}

Future<void> showAddToPlaylistDialog(
  BuildContext context,
  WidgetRef ref,
  Track track,
) async {
  final playlists = ref.read(libraryProvider).playlists;
  await showModalBottomSheet<void>(
    context: context,
    backgroundColor: VeluneColors.bgSurface,
    builder: (ctx) {
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Expanded(
                    child: Text(
                      'Add to Playlist',
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w600,
                        color: VeluneColors.ink1,
                      ),
                    ),
                  ),
                  TextButton.icon(
                    onPressed: () async {
                      Navigator.pop(ctx);
                      final name = await showCreatePlaylistPrompt(context);
                      if (name != null && name.trim().isNotEmpty) {
                        final pl = await ref
                            .read(libraryProvider.notifier)
                            .createPlaylist(name);
                        await ref
                            .read(libraryProvider.notifier)
                            .addTrackToPlaylist(pl.id, track);
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('Added to ${pl.name}')),
                          );
                        }
                      }
                    },
                    icon: const Icon(Icons.add_rounded, size: 18),
                    label: const Text('New'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              if (playlists.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 20),
                  child: Center(
                    child: Text(
                      'No local playlists yet. Tap New to create one.',
                      style: TextStyle(color: VeluneColors.ink2, fontSize: 13),
                    ),
                  ),
                )
              else
                ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 280),
                  child: ListView.builder(
                    shrinkWrap: true,
                    itemCount: playlists.length,
                    itemBuilder: (_, i) {
                      final pl = playlists[i];
                      return ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: VeluneArtwork(
                          url: pl.coverThumbnail,
                          size: 44,
                          radius: 8,
                          fallbackIcon: Icons.queue_music_rounded,
                        ),
                        title: Text(pl.name),
                        subtitle: Text(
                          '${pl.trackCount} tracks',
                          style: const TextStyle(
                            color: VeluneColors.ink2,
                            fontSize: 12,
                          ),
                        ),
                        onTap: () async {
                          Navigator.pop(ctx);
                          await ref
                              .read(libraryProvider.notifier)
                              .addTrackToPlaylist(pl.id, track);
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(content: Text('Added to ${pl.name}')),
                            );
                          }
                        },
                      );
                    },
                  ),
                ),
            ],
          ),
        ),
      );
    },
  );
}

Future<String?> showCreatePlaylistPrompt(
  BuildContext context, {
  String initialName = '',
  String title = 'New Playlist',
}) async {
  final ctrl = TextEditingController(text: initialName);
  final result = await showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      backgroundColor: VeluneColors.bgSurface,
      title: Text(title),
      content: TextField(
        controller: ctrl,
        autofocus: true,
        decoration: const InputDecoration(
          hintText: 'Playlist name',
          border: OutlineInputBorder(),
        ),
        onSubmitted: (v) => Navigator.pop(ctx, v),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(ctx, ctrl.text),
          child: const Text('Save'),
        ),
      ],
    ),
  );
  ctrl.dispose();
  return result;
}
