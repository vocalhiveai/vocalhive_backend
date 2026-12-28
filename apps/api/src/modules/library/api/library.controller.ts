import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  libraryAlbumParamsSchema,
  libraryAlbumUpdateSchema,
  libraryAlbumsQuerySchema,
  libraryGenreCreateSchema,
  libraryGenreParamsSchema,
  libraryGenreUpdateSchema,
  libraryGenresQuerySchema,
  libraryPlaylistParamsSchema,
  libraryPlaylistUpdateSchema,
  libraryPlaylistsQuerySchema,
  libraryRightParamsSchema,
  libraryRightUpdateSchema,
  libraryRightsQuerySchema,
  libraryTrackParamsSchema,
  libraryTrackUpdateSchema,
  libraryTracksQuerySchema,
  type LibraryAlbumsQuery,
  type LibraryPlaylistsQuery,
  type LibraryRightsQuery,
  type LibraryTracksQuery,
} from '@vocalhive/contracts';
import { AuditAction, RequirePermission, requestContext, type RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { LibraryService } from '../application/library.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('Music Library')
@Controller('api/v1/admin/library')
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  @Get('stats')
  @RequirePermission('content.music_library.view')
  @ApiOperation({ summary: 'Music Library KPI counters' })
  async stats() {
    return { data: await this.library.stats() };
  }

  @Get('tracks')
  @RequirePermission('content.music_library.view')
  @ApiOperation({ summary: 'List tracks with filters and sort options' })
  async listTracks(@Query(new ZodValidationPipe(libraryTracksQuerySchema)) query: LibraryTracksQuery) {
    const result = await this.library.listTracks(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('tracks/:id')
  @RequirePermission('content.music_library.manage')
  @AuditAction({ action: 'content.library.track.update', module: 'content', targetType: 'track', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Edit track metadata, status or featured flag' })
  async updateTrack(
    @Param(new ZodValidationPipe(libraryTrackParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(libraryTrackUpdateSchema))
    body: { title?: string; artistName?: string; status?: string; featured?: boolean; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.library.updateTrack(params.id, body);
    requestContext(request).auditBefore = { ...result.before, actorId: actorOf(request).adminId };
    return { data: result.track };
  }

  @Post('tracks/:id/unpublish')
  @HttpCode(200)
  @RequirePermission('content.music_library.manage')
  @AuditAction({ action: 'content.library.track.unpublish', module: 'content', targetType: 'track', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Unpublish a track' })
  async unpublishTrack(
    @Param(new ZodValidationPipe(libraryTrackParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(libraryTrackUpdateSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.library.unpublishTrack(params.id, body.reason);
    requestContext(request).auditBefore = { ...result.before, actorId: actorOf(request).adminId };
    return { data: result.track };
  }

  @Post('tracks/:id/takedown')
  @HttpCode(200)
  @RequirePermission('content.music_library.manage')
  @AuditAction({ action: 'content.library.track.takedown', module: 'content', targetType: 'track', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Start a takedown request for a track' })
  async takedownTrack(
    @Param(new ZodValidationPipe(libraryTrackParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(libraryTrackUpdateSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.library.requestTrackTakedown(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.track };
  }

  @Get('albums')
  @RequirePermission('content.music_library.view')
  @ApiOperation({ summary: 'List albums with owner and track counts' })
  async listAlbums(@Query(new ZodValidationPipe(libraryAlbumsQuerySchema)) query: LibraryAlbumsQuery) {
    const result = await this.library.listAlbums(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('albums/:id')
  @RequirePermission('content.music_library.manage')
  @AuditAction({ action: 'content.library.album.update', module: 'content', targetType: 'album', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Edit album metadata or status' })
  async updateAlbum(
    @Param(new ZodValidationPipe(libraryAlbumParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(libraryAlbumUpdateSchema)) body: { title?: string; artistName?: string; status?: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.library.updateAlbum(params.id, body);
    requestContext(request).auditBefore = { ...result.before, actorId: actorOf(request).adminId };
    return { data: result.album };
  }

  @Get('genres')
  @RequirePermission('content.music_library.view')
  @ApiOperation({ summary: 'List genres with track counts' })
  async listGenres(@Query(new ZodValidationPipe(libraryGenresQuerySchema)) query: { search?: string }) {
    return { data: await this.library.listGenres(query.search) };
  }

  @Post('genres')
  @RequirePermission('content.music_library.manage')
  @AuditAction({ action: 'content.library.genre.create', module: 'content', targetType: 'genre' })
  @ApiOperation({ summary: 'Create a genre' })
  async createGenre(@Body(new ZodValidationPipe(libraryGenreCreateSchema)) body: { name: string; reason: string }) {
    return { data: await this.library.createGenre(body) };
  }

  @Patch('genres/:id')
  @RequirePermission('content.music_library.manage')
  @AuditAction({ action: 'content.library.genre.update', module: 'content', targetType: 'genre', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Rename, enable or disable a genre' })
  async updateGenre(
    @Param(new ZodValidationPipe(libraryGenreParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(libraryGenreUpdateSchema)) body: { name?: string; isActive?: boolean; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.library.updateGenre(params.id, body);
    requestContext(request).auditBefore = { ...result.before, actorId: actorOf(request).adminId };
    return { data: result.genre };
  }

  @Get('rights')
  @RequirePermission('content.music_library.view')
  @ApiOperation({ summary: 'List track rights with ownership and verification' })
  async listRights(@Query(new ZodValidationPipe(libraryRightsQuerySchema)) query: LibraryRightsQuery) {
    const result = await this.library.listRights(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('rights/:id')
  @RequirePermission('content.music_library.manage')
  @AuditAction({ action: 'content.library.right.update', module: 'content', targetType: 'track_right', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Verify rights or edit ownership percentage and rights type' })
  async updateRight(
    @Param(new ZodValidationPipe(libraryRightParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(libraryRightUpdateSchema))
    body: { verified?: boolean; ownershipPercent?: string; rightsType?: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.library.updateRight(params.id, body);
    requestContext(request).auditBefore = { ...result.before, actorId: actorOf(request).adminId };
    return { data: result.right };
  }

  @Get('playlists')
  @RequirePermission('content.music_library.view')
  @ApiOperation({ summary: 'List playlists with owner and track count' })
  async listPlaylists(@Query(new ZodValidationPipe(libraryPlaylistsQuerySchema)) query: LibraryPlaylistsQuery) {
    const result = await this.library.listPlaylists(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('playlists/:id')
  @RequirePermission('content.music_library.manage')
  @AuditAction({ action: 'content.library.playlist.update', module: 'content', targetType: 'playlist', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Rename or change visibility of a playlist' })
  async updatePlaylist(
    @Param(new ZodValidationPipe(libraryPlaylistParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(libraryPlaylistUpdateSchema)) body: { name?: string; isPublic?: boolean; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.library.updatePlaylist(params.id, body);
    requestContext(request).auditBefore = { ...result.before, actorId: actorOf(request).adminId };
    return { data: result.playlist };
  }
}
