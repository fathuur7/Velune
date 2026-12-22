import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/player_provider.dart';
import '../screens/detail_screens.dart';
import 'track_tile.dart';
import 'velune_artwork.dart';

class BrowseItemCard extends ConsumerWidget {
  final BrowseItem item;
  final double width;

  const BrowseItemCard({
    super.key,
    required this.item,
    this.width = 148,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final (String title, String subtitle, String thumb, bool isArtist) =
        switch (item) {
      SongBrowseItem(:final track) => (
          track.title,
          track.artistDisplay,
          track.thumbnail,
          false,
        ),
      AlbumBrowseItem(:final title, :final subtitle, :final thumbnail) => (
          title,
          subtitle,
          thumbnail,
          false,
        ),
      ArtistBrowseItem(:final name, :final subtitle, :final thumbnail) => (
          name,
          subtitle.isEmpty ? 'Artist' : subtitle,
          thumbnail,
          true,
        ),
      PlaylistBrowseItem(:final title, :final author, :final thumbnail) => (
          title,
          author,
          thumbnail,
          false,
        ),
    };

    return SizedBox(
      width: width,
      child: InkWell(
        onTap: () => openBrowseItem(context, ref, item),
        borderRadius: BorderRadius.circular(14),
        child: Column(
          crossAxisAlignment:
              isArtist ? CrossAxisAlignment.center : CrossAxisAlignment.start,
          children: [
            VeluneArtwork(
              url: thumb,
              size: width,
              radius: 14,
              circular: isArtist,
              fallbackIcon: isArtist
                  ? Icons.person_rounded
                  : Icons.music_note_rounded,
            ),
            const SizedBox(height: 8),
            Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: isArtist ? TextAlign.center : TextAlign.start,
              style: const TextStyle(
                color: VeluneColors.ink1,
                fontSize: 13.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              subtitle,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: isArtist ? TextAlign.center : TextAlign.start,
              style: const TextStyle(
                color: VeluneColors.ink2,
                fontSize: 12,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

void openBrowseItem(BuildContext context, WidgetRef ref, BrowseItem item) {
  switch (item) {
    case SongBrowseItem(:final track):
      // Start single-track Auto-Radio just like YouTube Music
      ref.read(playerProvider.notifier).playTrack(track, autoRadio: true);
    case AlbumBrowseItem(:final browseId):
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => AlbumDetailScreen(browseId: browseId),
        ),
      );
    case ArtistBrowseItem(:final browseId):
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => ArtistDetailScreen(browseId: browseId),
        ),
      );
    case PlaylistBrowseItem(:final browseId):
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => PlaylistDetailScreen(browseId: browseId),
        ),
      );
  }
}

class ShelfSectionView extends ConsumerWidget {
  final ShelfSection section;

  const ShelfSectionView({super.key, required this.section});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final songTracks = section.items
        .whereType<SongBrowseItem>()
        .map((e) => e.track)
        .toList();

    return Padding(
      padding: const EdgeInsets.only(bottom: 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (section.subtitle != null &&
                          section.subtitle!.isNotEmpty)
                        Text(
                          section.subtitle!.toUpperCase(),
                          style: const TextStyle(
                            color: VeluneColors.ink3,
                            fontSize: 10.5,
                            fontWeight: FontWeight.w600,
                            letterSpacing: 1.0,
                          ),
                        ),
                      Text(
                        section.title,
                        style: Theme.of(context).textTheme.headlineSmall,
                      ),
                    ],
                  ),
                ),
                if (songTracks.length >= 2 && section.layout == 'quick_picks')
                  TextButton(
                    onPressed: () {
                      ref.read(playerProvider.notifier).playTrack(
                            songTracks.first,
                            contextQueue: songTracks,
                            startIndex: 0,
                          );
                    },
                    child: const Text('Play all'),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          if (section.layout == 'list')
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Column(
                children: section.items.map((item) {
                  if (item is SongBrowseItem) {
                    return TrackTile(
                      track: item.track,
                      onTap: () => ref
                          .read(playerProvider.notifier)
                          .playTrack(item.track, autoRadio: true),
                    );
                  }
                  return _CompactBrowseRow(item: item);
                }).toList(),
              ),
            )
          else if (section.layout == 'quick_picks')
            _QuickPicksHorizontalColumns(items: section.items)
          else
            SizedBox(
              height: 204,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                itemCount: section.items.length,
                separatorBuilder: (_, __) => const SizedBox(width: 14),
                itemBuilder: (_, i) => BrowseItemCard(item: section.items[i]),
              ),
            ),
        ],
      ),
    );
  }
}

class _QuickPicksHorizontalColumns extends ConsumerWidget {
  final List<BrowseItem> items;
  const _QuickPicksHorizontalColumns({required this.items});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Group into columns of 4 tracks horizontally (classic YouTube Music Quick Picks)
    const perCol = 4;
    final cols = <List<BrowseItem>>[];
    for (var i = 0; i < items.length; i += perCol) {
      cols.add(items.sublist(i, (i + perCol).clamp(0, items.length)));
    }
    final colWidth = (MediaQuery.of(context).size.width * 0.86).clamp(280.0, 380.0);

    return SizedBox(
      height: 280,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        itemCount: cols.length,
        separatorBuilder: (_, __) => const SizedBox(width: 8),
        itemBuilder: (_, colIdx) {
          final chunk = cols[colIdx];
          return SizedBox(
            width: colWidth,
            child: Column(
              children: chunk.map((item) {
                if (item is SongBrowseItem) {
                  return TrackTile(
                    track: item.track,
                    onTap: () => ref
                        .read(playerProvider.notifier)
                        .playTrack(item.track, autoRadio: true),
                  );
                }
                return _CompactBrowseRow(item: item);
              }).toList(),
            ),
          );
        },
      ),
    );
  }
}

class _CompactBrowseRow extends ConsumerWidget {
  final BrowseItem item;
  const _CompactBrowseRow({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final (String title, String sub, String thumb, bool isArtist, String badge) =
        switch (item) {
      SongBrowseItem(:final track) => (
          track.title,
          track.artistDisplay,
          track.thumbnail,
          false,
          'Song',
        ),
      AlbumBrowseItem(:final title, :final subtitle, :final thumbnail) => (
          title,
          subtitle,
          thumbnail,
          false,
          'Album',
        ),
      ArtistBrowseItem(:final name, :final subtitle, :final thumbnail) => (
          name,
          subtitle.isEmpty ? 'Artist' : subtitle,
          thumbnail,
          true,
          'Artist',
        ),
      PlaylistBrowseItem(:final title, :final author, :final thumbnail) => (
          title,
          author,
          thumbnail,
          false,
          'Playlist',
        ),
    };

    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
      leading: VeluneArtwork(
        url: thumb,
        size: 48,
        radius: 9,
        circular: isArtist,
      ),
      title: Text(
        title,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(
          color: VeluneColors.ink1,
          fontSize: 14.5,
          fontWeight: FontWeight.w600,
        ),
      ),
      subtitle: Text(
        '$badge  ·  $sub',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(color: VeluneColors.ink2, fontSize: 12.5),
      ),
      trailing: const Icon(
        Icons.chevron_right_rounded,
        color: VeluneColors.ink3,
        size: 20,
      ),
      onTap: () => openBrowseItem(context, ref, item),
    );
  }
}
