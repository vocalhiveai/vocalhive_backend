import { Injectable } from '@nestjs/common';
import {
  albums,
  and,
  count,
  desc,
  eq,
  genres,
  ilike,
  isNull,
  or,
  playlists,
  sql,
  takedownRequests,
  trackRights,
  tracks,
  users,
  type SQL,
} from '@vocalhive/db';
import type {
  LibraryAlbumItem,
  LibraryAlbumsQuery,
  LibraryGenreItem,
  LibraryPlaylistItem,
  LibraryPlaylistsQuery,
  LibraryRightItem,
  LibraryRightsQuery,
  LibraryStats,
  LibraryTrackItem,
  LibraryTracksQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { escapeLike, slugify, toNumber } from './library-query.js';

type TrackRow = typeof tracks.$inferSelect;
type AlbumRow = typeof albums.$inferSelect;
type GenreRow = typeof genres.$inferSelect;
type RightRow = typeof trackRights.$inferSelect;
type PlaylistRow = typeof playlists.$inferSelect;

const albumTrackCount = sql<number>`(SELECT count(*)::int FROM tracks WHERE tracks.album_id = ${albums.id} AND tracks.deleted_at IS NULL)`;
const genreTrackCount = sql<number>`(SELECT count(*)::int FROM tracks WHERE tracks.genre_id = "genres"."id" AND tracks.deleted_at IS NULL)`;

/** Music Library: tracks, albums, genres, rights and playlists. */
@Injectable()
export class LibraryService {
  constructor(private readonly database: DatabaseService) {}

  async stats(): Promise<LibraryStats> {
    const rows = await this.database.db.execute<{
      tracks: number;
      albums: number;
      streams: string;
      pending_takedowns: number;
    }>(sql`
      SELECT (SELECT count(*)::int FROM tracks WHERE deleted_at IS NULL) AS tracks,
             (SELECT count(*)::int FROM albums WHERE deleted_at IS NULL) AS albums,
             (SELECT COALESCE(SUM(stream_count), 0)::text FROM tracks WHERE deleted_at IS NULL) AS streams,
             (SELECT count(*)::int FROM takedown_requests WHERE status = 'pending') AS pending_takedowns
    `);
    const row = rows[0];
    return {
      tracks: toNumber(row?.tracks),
      albums: toNumber(row?.albums),
      streams30d: row?.streams ?? '0',
      pendingTakedowns: toNumber(row?.pending_takedowns),
    };
  }

  private mapTrack(row: {
    track: TrackRow;
    user: { fullName: string; handle: string };
    albumTitle: string | null;
    genreName: string | null;
  }): LibraryTrackItem {
    return {
      id: row.track.id,
      ownerUserId: row.track.ownerUserId,
      ownerName: row.user.fullName,
      ownerHandle: row.user.handle,
      albumId: row.track.albumId,
      albumTitle: row.albumTitle,
      genreId: row.track.genreId,
      genreName: row.genreName,
      title: row.track.title,
      artistName: row.track.artistName,
      durationSeconds: row.track.durationSeconds,
      audioUrl: row.track.audioUrl,
      coverUrl: row.track.coverUrl,
      isrc: row.track.isrc,
      status: row.track.status,
      streamCount: row.track.streamCount.toString(),
      featured: row.track.metadata?.featured === true,
      createdAt: row.track.createdAt.toISOString(),
    };
  }

  private async loadTrackItem(id: string): Promise<LibraryTrackItem> {
    const rows = await this.database.db
      .select({ track: tracks, user: users, albumTitle: albums.title, genreName: genres.name })
      .from(tracks)
      .innerJoin(users, eq(tracks.ownerUserId, users.id))
      .leftJoin(albums, eq(tracks.albumId, albums.id))
      .leftJoin(genres, eq(tracks.genreId, genres.id))
      .where(eq(tracks.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('TRACK_NOT_FOUND', 'Track not found', 404);
    return this.mapTrack(row);
  }

  async listTracks(query: LibraryTracksQuery) {
    const conditions: SQL[] = [isNull(tracks.deletedAt)];
    if (query.status) conditions.push(eq(tracks.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(tracks.title, pattern),
        ilike(tracks.artistName, pattern),
        ilike(tracks.isrc, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = and(...conditions);
    const order =
      query.sort === 'title'
        ? tracks.title
        : query.sort === 'streams'
          ? desc(tracks.streamCount)
          : desc(tracks.createdAt);
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(tracks)
        .innerJoin(users, eq(tracks.ownerUserId, users.id))
        .where(where),
      this.database.db
        .select({ track: tracks, user: users, albumTitle: albums.title, genreName: genres.name })
        .from(tracks)
        .innerJoin(users, eq(tracks.ownerUserId, users.id))
        .leftJoin(albums, eq(tracks.albumId, albums.id))
        .leftJoin(genres, eq(tracks.genreId, genres.id))
        .where(where)
        .orderBy(order)
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => this.mapTrack(row)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  async updateTrack(id: string, input: { title?: string; artistName?: string; status?: string; featured?: boolean; reason: string }) {
    const rows = await this.database.db
      .select()
      .from(tracks)
      .where(and(eq(tracks.id, id), isNull(tracks.deletedAt)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('TRACK_NOT_FOUND', 'Track not found', 404);
    const before = {
      title: existing.title,
      artistName: existing.artistName,
      status: existing.status,
      featured: existing.metadata?.featured === true,
    };
    const metadata = {
      ...(existing.metadata ?? {}),
      ...(input.featured !== undefined ? { featured: input.featured } : {}),
      lastAdminReason: input.reason,
      lastAdminActionAt: new Date().toISOString(),
    };
    await this.database.db
      .update(tracks)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.artistName !== undefined ? { artistName: input.artistName } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        metadata,
        updatedAt: new Date(),
      })
      .where(eq(tracks.id, id));
    return { before, track: await this.loadTrackItem(id) };
  }

  async unpublishTrack(id: string, reason: string) {
    const rows = await this.database.db
      .select()
      .from(tracks)
      .where(and(eq(tracks.id, id), isNull(tracks.deletedAt)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('TRACK_NOT_FOUND', 'Track not found', 404);
    if (existing.status === 'unpublished') {
      throw new KernelError('TRACK_INVALID_TRANSITION', 'This track is already unpublished', 409);
    }
    await this.database.db
      .update(tracks)
      .set({
        status: 'unpublished',
        metadata: { ...(existing.metadata ?? {}), lastAdminReason: reason, lastAdminActionAt: new Date().toISOString() },
        updatedAt: new Date(),
      })
      .where(eq(tracks.id, id));
    return { before: { status: existing.status }, track: await this.loadTrackItem(id) };
  }

  async requestTrackTakedown(actor: RequestActor, id: string, reason: string) {
    const rows = await this.database.db
      .select()
      .from(tracks)
      .where(and(eq(tracks.id, id), isNull(tracks.deletedAt)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('TRACK_NOT_FOUND', 'Track not found', 404);
    if (existing.status === 'taken_down' || existing.status === 'takedown_pending') {
      throw new KernelError('TAKEDOWN_ALREADY_PENDING', 'A takedown for this track is already pending or complete', 409);
    }
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(tracks)
        .set({ status: 'takedown_pending', updatedAt: new Date() })
        .where(eq(tracks.id, id));
      await tx.insert(takedownRequests).values({
        trackId: id,
        releaseId: null,
        requestedBy: actor.adminId,
        reason,
        status: 'pending',
      });
    });
    return { before: { status: existing.status }, track: await this.loadTrackItem(id) };
  }

  private mapAlbum(row: {
    album: AlbumRow;
    ownerName: string;
    trackCount: number | string;
  }): LibraryAlbumItem {
    return {
      id: row.album.id,
      ownerUserId: row.album.ownerUserId,
      ownerName: row.ownerName,
      title: row.album.title,
      artistName: row.album.artistName,
      releaseType: row.album.releaseType,
      status: row.album.status,
      releasedAt: row.album.releasedAt?.toISOString() ?? null,
      trackCount: toNumber(row.trackCount),
      createdAt: row.album.createdAt.toISOString(),
    };
  }

  private async loadAlbumItem(id: string): Promise<LibraryAlbumItem> {
    const rows = await this.database.db
      .select({
        album: albums,
        ownerName: users.fullName,
        trackCount: albumTrackCount,
      })
      .from(albums)
      .innerJoin(users, eq(albums.ownerUserId, users.id))
      .where(eq(albums.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('ALBUM_NOT_FOUND', 'Album not found', 404);
    return this.mapAlbum(row);
  }

  async listAlbums(query: LibraryAlbumsQuery) {
    const conditions: SQL[] = [isNull(albums.deletedAt)];
    if (query.status) conditions.push(eq(albums.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(albums.title, pattern), ilike(albums.artistName, pattern), ilike(users.fullName, pattern));
      if (match) conditions.push(match);
    }
    const where = and(...conditions);
    const [totalRows, rows] = await Promise.all([
      this.database.db.select({ value: count() }).from(albums).innerJoin(users, eq(albums.ownerUserId, users.id)).where(where),
      this.database.db
        .select({
          album: albums,
          ownerName: users.fullName,
          trackCount: albumTrackCount,
        })
        .from(albums)
        .innerJoin(users, eq(albums.ownerUserId, users.id))
        .where(where)
        .orderBy(desc(albums.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => this.mapAlbum(row)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  async updateAlbum(id: string, input: { title?: string; artistName?: string; status?: string; reason: string }) {
    const rows = await this.database.db
      .select()
      .from(albums)
      .where(and(eq(albums.id, id), isNull(albums.deletedAt)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('ALBUM_NOT_FOUND', 'Album not found', 404);
    await this.database.db
      .update(albums)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.artistName !== undefined ? { artistName: input.artistName } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        updatedAt: new Date(),
      })
      .where(eq(albums.id, id));
    return {
      before: { title: existing.title, artistName: existing.artistName, status: existing.status },
      album: await this.loadAlbumItem(id),
    };
  }

  private mapGenre(row: { genre: GenreRow; trackCount: number | string }): LibraryGenreItem {
    return {
      id: row.genre.id,
      name: row.genre.name,
      slug: row.genre.slug,
      isActive: row.genre.isActive,
      sortOrder: row.genre.sortOrder,
      trackCount: toNumber(row.trackCount),
    };
  }

  private async loadGenreItem(id: string): Promise<LibraryGenreItem> {
    const rows = await this.database.db
      .select({
        genre: genres,
        trackCount: genreTrackCount,
      })
      .from(genres)
      .where(eq(genres.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('GENRE_NOT_FOUND', 'Genre not found', 404);
    return this.mapGenre(row);
  }

  async listGenres(search?: string): Promise<LibraryGenreItem[]> {
    const where = search ? ilike(genres.name, `%${escapeLike(search)}%`) : undefined;
    const rows = await this.database.db
      .select({
        genre: genres,
        trackCount: genreTrackCount,
      })
      .from(genres)
      .where(where)
      .orderBy(genres.sortOrder, genres.name);
    return rows.map((row) => this.mapGenre(row));
  }

  async createGenre(input: { name: string; reason: string }) {
    const slug = slugify(input.name);
    const existing = await this.database.db
      .select({ id: genres.id })
      .from(genres)
      .where(or(eq(genres.name, input.name), eq(genres.slug, slug)))
      .limit(1);
    if (existing[0]) throw new KernelError('GENRE_EXISTS', 'A genre with this name already exists', 409);
    const maxRows = await this.database.db.execute<{ max: number }>(sql`SELECT COALESCE(MAX(sort_order), -1) + 1 AS max FROM genres`);
    const inserted = await this.database.db
      .insert(genres)
      .values({ name: input.name, slug, sortOrder: toNumber(maxRows[0]?.max), isActive: true })
      .returning();
    const row = inserted[0];
    if (!row) throw new KernelError('GENRE_CREATE_FAILED', 'Could not create the genre', 500);
    return this.loadGenreItem(row.id);
  }

  async updateGenre(id: string, input: { name?: string; isActive?: boolean; reason: string }) {
    const rows = await this.database.db.select().from(genres).where(eq(genres.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('GENRE_NOT_FOUND', 'Genre not found', 404);
    const nextName = input.name ?? existing.name;
    const nextSlug = slugify(nextName);
    if (nextName !== existing.name || nextSlug !== existing.slug) {
      const duplicate = await this.database.db
        .select({ id: genres.id })
        .from(genres)
        .where(and(or(eq(genres.name, nextName), eq(genres.slug, nextSlug)), sql`${genres.id} <> ${id}`))
        .limit(1);
      if (duplicate[0]) throw new KernelError('GENRE_EXISTS', 'A genre with this name already exists', 409);
    }
    await this.database.db
      .update(genres)
      .set({ ...(input.name !== undefined ? { name: nextName, slug: nextSlug } : {}), ...(input.isActive !== undefined ? { isActive: input.isActive } : {}), updatedAt: new Date() })
      .where(eq(genres.id, id));
    return {
      before: { name: existing.name, isActive: existing.isActive },
      genre: await this.loadGenreItem(id),
    };
  }

  private mapRight(row: { right: RightRow; trackTitle: string; ownerName: string }): LibraryRightItem {
    return {
      id: row.right.id,
      trackId: row.right.trackId,
      trackTitle: row.trackTitle,
      ownerUserId: row.right.ownerUserId,
      ownerName: row.ownerName,
      ownershipPercent: row.right.ownershipPercent,
      rightsType: row.right.rightsType,
      territories: row.right.territories,
      agreementRef: row.right.agreementRef,
      verified: row.right.verified,
      updatedAt: row.right.updatedAt.toISOString(),
    };
  }

  private async loadRightItem(id: string): Promise<LibraryRightItem> {
    const rows = await this.database.db
      .select({ right: trackRights, trackTitle: tracks.title, ownerName: users.fullName })
      .from(trackRights)
      .innerJoin(tracks, eq(trackRights.trackId, tracks.id))
      .innerJoin(users, eq(trackRights.ownerUserId, users.id))
      .where(eq(trackRights.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('RIGHT_NOT_FOUND', 'Track right not found', 404);
    return this.mapRight(row);
  }

  async listRights(query: LibraryRightsQuery) {
    const conditions: SQL[] = [];
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(tracks.title, pattern), ilike(users.fullName, pattern), ilike(trackRights.agreementRef, pattern));
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(trackRights)
        .innerJoin(tracks, eq(trackRights.trackId, tracks.id))
        .innerJoin(users, eq(trackRights.ownerUserId, users.id))
        .where(where),
      this.database.db
        .select({ right: trackRights, trackTitle: tracks.title, ownerName: users.fullName })
        .from(trackRights)
        .innerJoin(tracks, eq(trackRights.trackId, tracks.id))
        .innerJoin(users, eq(trackRights.ownerUserId, users.id))
        .where(where)
        .orderBy(desc(trackRights.updatedAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => this.mapRight(row)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  async updateRight(id: string, input: { verified?: boolean; ownershipPercent?: string; rightsType?: string; reason: string }) {
    const rows = await this.database.db.select().from(trackRights).where(eq(trackRights.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('RIGHT_NOT_FOUND', 'Track right not found', 404);
    if (input.ownershipPercent !== undefined) {
      const percent = Number(input.ownershipPercent);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        throw new KernelError('VALIDATION_ERROR', 'Ownership percent must be between 0 and 100', 400);
      }
    }
    await this.database.db
      .update(trackRights)
      .set({
        ...(input.verified !== undefined ? { verified: input.verified } : {}),
        ...(input.ownershipPercent !== undefined ? { ownershipPercent: input.ownershipPercent } : {}),
        ...(input.rightsType !== undefined ? { rightsType: input.rightsType } : {}),
        updatedAt: new Date(),
      })
      .where(eq(trackRights.id, id));
    return {
      before: { verified: existing.verified, ownershipPercent: existing.ownershipPercent, rightsType: existing.rightsType },
      right: await this.loadRightItem(id),
    };
  }

  private mapPlaylist(row: { playlist: PlaylistRow; ownerName: string }): LibraryPlaylistItem {
    return {
      id: row.playlist.id,
      ownerUserId: row.playlist.ownerUserId,
      ownerName: row.ownerName,
      name: row.playlist.name,
      description: row.playlist.description,
      isPublic: row.playlist.isPublic,
      trackCount: row.playlist.trackCount,
      createdAt: row.playlist.createdAt.toISOString(),
    };
  }

  private async loadPlaylistItem(id: string): Promise<LibraryPlaylistItem> {
    const rows = await this.database.db
      .select({ playlist: playlists, ownerName: users.fullName })
      .from(playlists)
      .innerJoin(users, eq(playlists.ownerUserId, users.id))
      .where(eq(playlists.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('PLAYLIST_NOT_FOUND', 'Playlist not found', 404);
    return this.mapPlaylist(row);
  }

  async listPlaylists(query: LibraryPlaylistsQuery) {
    const conditions: SQL[] = [isNull(playlists.deletedAt)];
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(playlists.name, pattern), ilike(users.fullName, pattern));
      if (match) conditions.push(match);
    }
    const where = and(...conditions);
    const [totalRows, rows] = await Promise.all([
      this.database.db.select({ value: count() }).from(playlists).innerJoin(users, eq(playlists.ownerUserId, users.id)).where(where),
      this.database.db
        .select({ playlist: playlists, ownerName: users.fullName })
        .from(playlists)
        .innerJoin(users, eq(playlists.ownerUserId, users.id))
        .where(where)
        .orderBy(desc(playlists.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => this.mapPlaylist(row)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  async updatePlaylist(id: string, input: { name?: string; isPublic?: boolean; reason: string }) {
    const rows = await this.database.db
      .select()
      .from(playlists)
      .where(and(eq(playlists.id, id), isNull(playlists.deletedAt)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('PLAYLIST_NOT_FOUND', 'Playlist not found', 404);
    await this.database.db
      .update(playlists)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.isPublic !== undefined ? { isPublic: input.isPublic } : {}),
        updatedAt: new Date(),
      })
      .where(eq(playlists.id, id));
    return {
      before: { name: existing.name, isPublic: existing.isPublic },
      playlist: await this.loadPlaylistItem(id),
    };
  }

}
