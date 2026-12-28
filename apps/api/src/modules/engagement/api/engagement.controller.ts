import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  blockParamsSchema,
  blockRemoveSchema,
  blocksQuerySchema,
  commentModerateSchema,
  commentParamsSchema,
  commentsQuerySchema,
  contestActionSchema,
  contestCreateSchema,
  contestLeaderboardPublishSchema,
  contestLeaderboardQuerySchema,
  contestParamsSchema,
  contestPrizeParamsSchema,
  contestPrizePayoutSchema,
  contestPrizesQuerySchema,
  contestRegistrationActionSchema,
  contestRegistrationParamsSchema,
  contestRegistrationsQuerySchema,
  contestReportsQuerySchema,
  contestRoundParamsSchema,
  contestRoundsQuerySchema,
  contestRoundUpdateSchema,
  contestSubmissionActionSchema,
  contestSubmissionParamsSchema,
  contestSubmissionsQuerySchema,
  contestUpdateSchema,
  contestVoteEligibilitySchema,
  contestVotesQuerySchema,
  contestsQuerySchema,
  conversationActionSchema,
  conversationParamsSchema,
  conversationsQuerySchema,
  engagementReasonSchema,
  giftCategoryParamsSchema,
  giftCategoryUpdateSchema,
  giftCreateSchema,
  giftParamsSchema,
  giftTransactionParamsSchema,
  giftTransactionsQuerySchema,
  giftUpdateSchema,
  giftsQuerySchema,
  groupParamsSchema,
  groupsQuerySchema,
  groupUpdateSchema,
  judgeAssignmentCreateSchema,
  judgeAssignmentParamsSchema,
  judgeAssignmentsQuerySchema,
  judgeConflictCreateSchema,
  judgeConflictParamsSchema,
  judgeConflictResolveSchema,
  judgeConflictsQuerySchema,
  judgeCreateSchema,
  judgeParamsSchema,
  judgeScoreAuditSchema,
  judgeScoreParamsSchema,
  judgeScoresQuerySchema,
  judgesQuerySchema,
  judgeUpdateSchema,
  livestreamParamsSchema,
  livestreamReportActionSchema,
  livestreamReportParamsSchema,
  livestreamReportsQuerySchema,
  livestreamsQuerySchema,
  socialReportActionSchema,
  socialReportParamsSchema,
  socialReportsQuerySchema,
  type CommentsQuery,
  type ContestCreate,
  type ContestRegistrationsQuery,
  type ContestRoundsQuery,
  type ContestRoundUpdate,
  type ContestSubmissionsQuery,
  type ContestUpdate,
  type ContestVoteEligibility,
  type ContestVotesQuery,
  type ContestsQuery,
  type ConversationsQuery,
  type GiftCreate,
  type GiftTransactionsQuery,
  type GiftUpdate,
  type GiftsQuery,
  type GroupsQuery,
  type JudgeAssignmentCreate,
  type JudgeAssignmentsQuery,
  type JudgeConflictCreate,
  type JudgeConflictsQuery,
  type JudgeCreate,
  type JudgeScoresQuery,
  type JudgesQuery,
  type JudgeUpdate,
  type LivestreamReportsQuery,
  type LivestreamsQuery,
  type SocialReportsQuery,
  type BlocksQuery,
} from '@vocalhive/contracts';
import { AuditAction, RequirePermission, RequireStepUp, requestContext, type RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { EngagementContestsService } from '../application/engagement-contests.service.js';
import { EngagementGiftsService } from '../application/engagement-gifts.service.js';
import { EngagementJudgesService } from '../application/engagement-judges.service.js';
import { EngagementLivestreamsService } from '../application/engagement-livestreams.service.js';
import { EngagementMessagingService } from '../application/engagement-messaging.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('Engagement')
@Controller('api/v1/admin/engagement')
export class EngagementController {
  constructor(
    private readonly gifts: EngagementGiftsService,
    private readonly livestreams: EngagementLivestreamsService,
    private readonly messaging: EngagementMessagingService,
    private readonly contests: EngagementContestsService,
    private readonly judges: EngagementJudgesService,
  ) {}

  // Gifts

  @Get('gifts/overview')
  @RequirePermission('engagement.gifts.view')
  async giftsOverview() {
    return { data: await this.gifts.overview() };
  }

  @Get('gifts/categories')
  @RequirePermission('engagement.gifts.view')
  async giftCategories() {
    return { data: await this.gifts.listCategories() };
  }

  @Patch('gifts/categories/:id')
  @RequirePermission('engagement.gifts.manage')
  @AuditAction({ action: 'engagement.gift_category.update', module: 'engagement', targetType: 'gift_category', targetIdParam: 'id' })
  async updateGiftCategory(
    @Param(new ZodValidationPipe(giftCategoryParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(giftCategoryUpdateSchema)) body: Parameters<EngagementGiftsService['updateCategory']>[1],
    @Req() request: FastifyRequest,
  ) {
    const result = await this.gifts.updateCategory(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.category };
  }

  @Get('gifts')
  @RequirePermission('engagement.gifts.view')
  async listGifts(@Query(new ZodValidationPipe(giftsQuerySchema)) query: GiftsQuery) {
    const result = await this.gifts.listGifts(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('gifts')
  @RequirePermission('engagement.gifts.manage')
  @AuditAction({ action: 'engagement.gift.create', module: 'engagement', targetType: 'gift' })
  async createGift(@Body(new ZodValidationPipe(giftCreateSchema)) body: GiftCreate, @Req() request: FastifyRequest) {
    const result = await this.gifts.createGift(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.gift };
  }

  @Patch('gifts/:id')
  @RequirePermission('engagement.gifts.manage')
  @AuditAction({ action: 'engagement.gift.update', module: 'engagement', targetType: 'gift', targetIdParam: 'id' })
  async updateGift(
    @Param(new ZodValidationPipe(giftParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(giftUpdateSchema)) body: GiftUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.gifts.updateGift(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.gift };
  }

  @Post('gifts/:id/clone')
  @HttpCode(200)
  @RequirePermission('engagement.gifts.manage')
  @AuditAction({ action: 'engagement.gift.clone', module: 'engagement', targetType: 'gift', targetIdParam: 'id' })
  async cloneGift(
    @Param(new ZodValidationPipe(giftParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(engagementReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.gifts.cloneGift(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.gift };
  }

  @Get('gifts/transactions')
  @RequirePermission('engagement.gifts.view')
  async listGiftTransactions(@Query(new ZodValidationPipe(giftTransactionsQuerySchema)) query: GiftTransactionsQuery) {
    const result = await this.gifts.listTransactions(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('gifts/transactions/:id/flag')
  @HttpCode(200)
  @RequirePermission('engagement.gifts.manage')
  @AuditAction({ action: 'engagement.gift_transaction.flag', module: 'engagement', targetType: 'gift_transaction', targetIdParam: 'id' })
  async flagGiftTransaction(
    @Param(new ZodValidationPipe(giftTransactionParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(engagementReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.gifts.flagTransaction(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.transaction };
  }

  @Post('gifts/transactions/:id/refund')
  @HttpCode(200)
  @RequirePermission('engagement.gifts.manage')
  @RequireStepUp()
  @AuditAction({ action: 'engagement.gift_transaction.refund', module: 'engagement', targetType: 'gift_transaction', targetIdParam: 'id' })
  async refundGiftTransaction(
    @Param(new ZodValidationPipe(giftTransactionParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(engagementReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.gifts.refundTransaction(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: { transaction: result.transaction, refund: result.refund } };
  }

  // Livestreams

  @Get('livestreams/overview')
  @RequirePermission('engagement.livestreams.view')
  async livestreamsOverview() {
    return { data: await this.livestreams.overview() };
  }

  @Get('livestreams')
  @RequirePermission('engagement.livestreams.view')
  async listLivestreams(@Query(new ZodValidationPipe(livestreamsQuerySchema)) query: LivestreamsQuery) {
    const result = await this.livestreams.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('livestreams/reports')
  @RequirePermission('engagement.livestreams.view')
  async listLivestreamReports(@Query(new ZodValidationPipe(livestreamReportsQuerySchema)) query: LivestreamReportsQuery) {
    const result = await this.livestreams.listReports(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('livestreams/reports/:id/action')
  @HttpCode(200)
  @RequirePermission('engagement.livestreams.manage')
  @AuditAction({ action: 'engagement.livestream_report.action', module: 'engagement', targetType: 'livestream_report', targetIdParam: 'id' })
  async livestreamReportAction(
    @Param(new ZodValidationPipe(livestreamReportParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(livestreamReportActionSchema)) body: { action: 'resolve' | 'dismiss'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.livestreams.reportAction(actorOf(request), params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.report };
  }

  @Post('livestreams/:id/end')
  @HttpCode(200)
  @RequirePermission('engagement.livestreams.manage')
  @AuditAction({ action: 'engagement.livestream.end', module: 'engagement', targetType: 'livestream', targetIdParam: 'id' })
  async endLivestream(
    @Param(new ZodValidationPipe(livestreamParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(engagementReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.livestreams.endStream(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.stream };
  }

  @Post('livestreams/:id/feature')
  @HttpCode(200)
  @RequirePermission('engagement.livestreams.manage')
  @AuditAction({ action: 'engagement.livestream.feature', module: 'engagement', targetType: 'livestream', targetIdParam: 'id' })
  async featureLivestream(
    @Param(new ZodValidationPipe(livestreamParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(engagementReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.livestreams.featureStream(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.stream };
  }

  @Post('livestreams/:id/suspend-host')
  @HttpCode(200)
  @RequirePermission('engagement.livestreams.manage')
  @AuditAction({ action: 'engagement.livestream.suspend_host', module: 'engagement', targetType: 'livestream', targetIdParam: 'id' })
  async suspendLivestreamHost(
    @Param(new ZodValidationPipe(livestreamParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(engagementReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.livestreams.suspendHost(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: { host: result.host, endedStreamIds: result.endedStreamIds } };
  }

  // Messaging and social

  @Get('messaging/overview')
  @RequirePermission('engagement.messaging.view')
  async messagingOverview() {
    return { data: await this.messaging.overview() };
  }

  @Get('messaging/conversations')
  @RequirePermission('engagement.messaging.view')
  async listConversations(@Query(new ZodValidationPipe(conversationsQuerySchema)) query: ConversationsQuery) {
    const result = await this.messaging.listConversations(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('messaging/conversations/:id')
  @RequirePermission('engagement.messaging.view')
  async conversationDetail(@Param(new ZodValidationPipe(conversationParamsSchema)) params: { id: string }) {
    return { data: await this.messaging.conversationDetail(params.id) };
  }

  @Post('messaging/conversations/:id/action')
  @HttpCode(200)
  @RequirePermission('engagement.messaging.manage')
  @AuditAction({ action: 'engagement.conversation.action', module: 'engagement', targetType: 'conversation', targetIdParam: 'id' })
  async conversationAction(
    @Param(new ZodValidationPipe(conversationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(conversationActionSchema)) body: { action: 'restrict' | 'close' | 'reopen'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.messaging.conversationAction(params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.conversation };
  }

  @Get('messaging/groups')
  @RequirePermission('engagement.messaging.view')
  async listGroups(@Query(new ZodValidationPipe(groupsQuerySchema)) query: GroupsQuery) {
    const result = await this.messaging.listGroups(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('messaging/groups/:id')
  @RequirePermission('engagement.messaging.manage')
  @AuditAction({ action: 'engagement.group.update', module: 'engagement', targetType: 'group', targetIdParam: 'id' })
  async updateGroup(
    @Param(new ZodValidationPipe(groupParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(groupUpdateSchema)) body: { status: 'active' | 'suspended' | 'archived'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.messaging.updateGroup(params.id, body.status, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.group };
  }

  @Get('messaging/comments')
  @RequirePermission('engagement.messaging.view')
  async listComments(@Query(new ZodValidationPipe(commentsQuerySchema)) query: CommentsQuery) {
    const result = await this.messaging.listComments(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('messaging/comments/:id/moderate')
  @HttpCode(200)
  @RequirePermission('engagement.messaging.manage')
  @AuditAction({ action: 'engagement.comment.moderate', module: 'engagement', targetType: 'comment', targetIdParam: 'id' })
  async moderateComment(
    @Param(new ZodValidationPipe(commentParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(commentModerateSchema)) body: { action: 'flag' | 'hide' | 'remove' | 'restore' | 'dismiss'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.messaging.moderateComment(actorOf(request), params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.comment };
  }

  @Get('messaging/reports')
  @RequirePermission('engagement.messaging.view')
  async listSocialReports(@Query(new ZodValidationPipe(socialReportsQuerySchema)) query: SocialReportsQuery) {
    const result = await this.messaging.listReports(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('messaging/reports/:id/action')
  @HttpCode(200)
  @RequirePermission('engagement.messaging.manage')
  @AuditAction({ action: 'engagement.social_report.action', module: 'engagement', targetType: 'social_report', targetIdParam: 'id' })
  async socialReportAction(
    @Param(new ZodValidationPipe(socialReportParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(socialReportActionSchema)) body: { action: 'warn' | 'hide' | 'remove' | 'suspend' | 'dismiss'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.messaging.reportAction(actorOf(request), params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.report };
  }

  @Get('messaging/blocks')
  @RequirePermission('engagement.messaging.view')
  async listBlocks(@Query(new ZodValidationPipe(blocksQuerySchema)) query: BlocksQuery) {
    const result = await this.messaging.listBlocks(query);
    return { data: result.items, meta: result.meta };
  }

  @Delete('messaging/blocks/:id')
  @HttpCode(200)
  @RequirePermission('engagement.messaging.manage')
  @AuditAction({ action: 'engagement.block.remove', module: 'engagement', targetType: 'block', targetIdParam: 'id' })
  async removeBlock(
    @Param(new ZodValidationPipe(blockParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(blockRemoveSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.messaging.removeBlock(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: { removed: result.removed } };
  }

  // VR contests

  @Get('vr-contests/overview')
  @RequirePermission('engagement.contests.view')
  async contestsOverview() {
    return { data: await this.contests.overview() };
  }

  @Get('vr-contests')
  @RequirePermission('engagement.contests.view')
  async listContests(@Query(new ZodValidationPipe(contestsQuerySchema)) query: ContestsQuery) {
    const result = await this.contests.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('vr-contests')
  @RequirePermission('engagement.contests.manage')
  @AuditAction({ action: 'engagement.contest.create', module: 'engagement', targetType: 'contest' })
  async createContest(@Body(new ZodValidationPipe(contestCreateSchema)) body: ContestCreate, @Req() request: FastifyRequest) {
    const result = await this.contests.create(actorOf(request), body);
    requestContext(request).auditBefore = result.before;
    return { data: result.contest };
  }

  @Get('vr-contests/registrations')
  @RequirePermission('engagement.contests.view')
  async listRegistrations(@Query(new ZodValidationPipe(contestRegistrationsQuerySchema)) query: ContestRegistrationsQuery) {
    const result = await this.contests.listRegistrations(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('vr-contests/registrations/:id/action')
  @HttpCode(200)
  @RequirePermission('engagement.contests.manage')
  @AuditAction({ action: 'engagement.contest_registration.action', module: 'engagement', targetType: 'contest_registration', targetIdParam: 'id' })
  async registrationAction(
    @Param(new ZodValidationPipe(contestRegistrationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(contestRegistrationActionSchema)) body: { action: 'approve' | 'reject' | 'qualify' | 'disqualify'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.contests.registrationAction(actorOf(request), params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.registration };
  }

  @Get('vr-contests/rounds')
  @RequirePermission('engagement.contests.view')
  async listRounds(@Query(new ZodValidationPipe(contestRoundsQuerySchema)) query: ContestRoundsQuery) {
    const result = await this.contests.listRounds(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('vr-contests/rounds/:id')
  @RequirePermission('engagement.contests.manage')
  @AuditAction({ action: 'engagement.contest_round.update', module: 'engagement', targetType: 'contest_round', targetIdParam: 'id' })
  async updateRound(
    @Param(new ZodValidationPipe(contestRoundParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(contestRoundUpdateSchema)) body: ContestRoundUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.contests.updateRound(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.round };
  }

  @Get('vr-contests/submissions')
  @RequirePermission('engagement.contests.view')
  async listSubmissions(@Query(new ZodValidationPipe(contestSubmissionsQuerySchema)) query: ContestSubmissionsQuery) {
    const result = await this.contests.listSubmissions(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('vr-contests/submissions/:id/action')
  @HttpCode(200)
  @RequirePermission('engagement.contests.manage')
  @AuditAction({ action: 'engagement.contest_submission.action', module: 'engagement', targetType: 'contest_submission', targetIdParam: 'id' })
  async submissionAction(
    @Param(new ZodValidationPipe(contestSubmissionParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(contestSubmissionActionSchema)) body: { action: 'play' | 'score' | 'qualify' | 'disqualify'; score?: number; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.contests.submissionAction(actorOf(request), params.id, body.action, body.score, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result };
  }

  @Get('vr-contests/votes')
  @RequirePermission('engagement.contests.view')
  async listVotes(@Query(new ZodValidationPipe(contestVotesQuerySchema)) query: ContestVotesQuery) {
    const result = await this.contests.listVotes(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('vr-contests/:id/voting/check')
  @HttpCode(200)
  @RequirePermission('engagement.contests.view')
  async checkVotingAnomalies(@Param(new ZodValidationPipe(contestParamsSchema)) params: { id: string }) {
    return { data: await this.contests.checkVotingAnomalies(params.id) };
  }

  @Post('vr-contests/:id/votes/eligibility')
  @HttpCode(200)
  @RequirePermission('engagement.contests.view')
  async checkVoteEligibility(
    @Param(new ZodValidationPipe(contestParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(contestVoteEligibilitySchema)) body: ContestVoteEligibility,
  ) {
    return { data: await this.contests.checkVoteEligibility(params.id, body) };
  }

  @Get('vr-contests/leaderboard')
  @RequirePermission('engagement.contests.view')
  async leaderboard(@Query(new ZodValidationPipe(contestLeaderboardQuerySchema)) query: { contestId?: string; stage?: number }) {
    return { data: await this.contests.leaderboard(query) };
  }

  @Post('vr-contests/:id/leaderboard/publish')
  @HttpCode(200)
  @RequirePermission('engagement.contests.manage')
  @AuditAction({ action: 'engagement.contest_leaderboard.publish', module: 'engagement', targetType: 'contest', targetIdParam: 'id' })
  async publishLeaderboard(
    @Param(new ZodValidationPipe(contestParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(contestLeaderboardPublishSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.contests.publishLeaderboard(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: { contest: result.contest, leaderboard: result.leaderboard } };
  }

  @Get('vr-contests/prizes')
  @RequirePermission('engagement.contests.view')
  async listPrizes(@Query(new ZodValidationPipe(contestPrizesQuerySchema)) query: Parameters<EngagementContestsService['listPrizes']>[0]) {
    const result = await this.contests.listPrizes(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('vr-contests/prizes/:id/payout')
  @HttpCode(200)
  @RequirePermission('engagement.contests.manage')
  @RequireStepUp()
  @AuditAction({ action: 'engagement.contest_prize.payout', module: 'engagement', targetType: 'contest_prize', targetIdParam: 'id' })
  async prizePayout(
    @Param(new ZodValidationPipe(contestPrizeParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(contestPrizePayoutSchema)) body: { registrationId?: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.contests.createPrizePayout(actorOf(request), params.id, body.registrationId, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: { prize: result.prize, payout: result.payout } };
  }

  @Get('vr-contests/reports')
  @RequirePermission('engagement.contests.view')
  async contestReports(@Query(new ZodValidationPipe(contestReportsQuerySchema)) query: { contestId?: string }) {
    return { data: await this.contests.reports(query.contestId) };
  }

  @Get('vr-contests/:id')
  @RequirePermission('engagement.contests.view')
  async contestDetail(@Param(new ZodValidationPipe(contestParamsSchema)) params: { id: string }) {
    return { data: await this.contests.detail(params.id) };
  }

  @Patch('vr-contests/:id')
  @RequirePermission('engagement.contests.manage')
  @AuditAction({ action: 'engagement.contest.update', module: 'engagement', targetType: 'contest', targetIdParam: 'id' })
  async updateContest(
    @Param(new ZodValidationPipe(contestParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(contestUpdateSchema)) body: ContestUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.contests.update(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.contest };
  }

  @Post('vr-contests/:id/action')
  @HttpCode(200)
  @RequirePermission('engagement.contests.manage')
  @AuditAction({ action: 'engagement.contest.action', module: 'engagement', targetType: 'contest', targetIdParam: 'id' })
  async contestAction(
    @Param(new ZodValidationPipe(contestParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(contestActionSchema)) body: { action: 'open' | 'close_registration' | 'cancel'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.contests.contestAction(params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.contest };
  }

  // Judges, assignments, scores and conflicts

  @Get('judges/overview')
  @RequirePermission('engagement.judges.view')
  async judgesOverview() {
    return { data: await this.judges.overview() };
  }

  @Get('judges')
  @RequirePermission('engagement.judges.view')
  async listJudges(@Query(new ZodValidationPipe(judgesQuerySchema)) query: JudgesQuery) {
    const result = await this.judges.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('judges')
  @RequirePermission('engagement.judges.manage')
  @AuditAction({ action: 'engagement.judge.invite', module: 'engagement', targetType: 'judge' })
  async inviteJudge(@Body(new ZodValidationPipe(judgeCreateSchema)) body: JudgeCreate, @Req() request: FastifyRequest) {
    const result = await this.judges.invite(actorOf(request), body);
    requestContext(request).auditBefore = result.before;
    return { data: result.judge };
  }

  @Get('judges/export')
  @RequirePermission('engagement.judges.view')
  async exportJudges(@Query(new ZodValidationPipe(judgesQuerySchema)) query: JudgesQuery) {
    return { data: await this.judges.exportCsv(query) };
  }

  @Get('judges/assignments')
  @RequirePermission('engagement.judges.view')
  async listAssignments(@Query(new ZodValidationPipe(judgeAssignmentsQuerySchema)) query: JudgeAssignmentsQuery) {
    const result = await this.judges.listAssignments(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('judges/assignments')
  @RequirePermission('engagement.judges.manage')
  @AuditAction({ action: 'engagement.judge_assignment.create', module: 'engagement', targetType: 'judge_assignment' })
  async createAssignment(
    @Body(new ZodValidationPipe(judgeAssignmentCreateSchema)) body: JudgeAssignmentCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.judges.createAssignment(actorOf(request), body);
    requestContext(request).auditBefore = result.before;
    return { data: result.assignment };
  }

  @Post('judges/assignments/:id/remove')
  @HttpCode(200)
  @RequirePermission('engagement.judges.manage')
  @AuditAction({ action: 'engagement.judge_assignment.remove', module: 'engagement', targetType: 'judge_assignment', targetIdParam: 'id' })
  async removeAssignment(
    @Param(new ZodValidationPipe(judgeAssignmentParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(engagementReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.judges.removeAssignment(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.assignment };
  }

  @Get('judges/scores')
  @RequirePermission('engagement.judges.view')
  async listScores(@Query(new ZodValidationPipe(judgeScoresQuerySchema)) query: JudgeScoresQuery) {
    const result = await this.judges.listScores(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('judges/scores/:id/audit')
  @HttpCode(200)
  @RequirePermission('engagement.judges.manage')
  @AuditAction({ action: 'engagement.judge_score.audit', module: 'engagement', targetType: 'contest_score', targetIdParam: 'id' })
  async auditScore(
    @Param(new ZodValidationPipe(judgeScoreParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(judgeScoreAuditSchema)) body: { action: 'lock' | 'unlock'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.judges.auditScore(actorOf(request), params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.score };
  }

  @Get('judges/conflicts')
  @RequirePermission('engagement.judges.view')
  async listConflicts(@Query(new ZodValidationPipe(judgeConflictsQuerySchema)) query: JudgeConflictsQuery) {
    const result = await this.judges.listConflicts(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('judges/conflicts')
  @RequirePermission('engagement.judges.manage')
  @AuditAction({ action: 'engagement.judge_conflict.create', module: 'engagement', targetType: 'judge_conflict' })
  async createConflict(
    @Body(new ZodValidationPipe(judgeConflictCreateSchema)) body: JudgeConflictCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.judges.createConflict(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.conflict };
  }

  @Post('judges/conflicts/:id/resolve')
  @HttpCode(200)
  @RequirePermission('engagement.judges.manage')
  @AuditAction({ action: 'engagement.judge_conflict.resolve', module: 'engagement', targetType: 'judge_conflict', targetIdParam: 'id' })
  async resolveConflict(
    @Param(new ZodValidationPipe(judgeConflictParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(judgeConflictResolveSchema)) body: { action: 'resolve' | 'dismiss'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.judges.resolveConflict(actorOf(request), params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.conflict };
  }

  @Patch('judges/:id')
  @RequirePermission('engagement.judges.manage')
  @AuditAction({ action: 'engagement.judge.update', module: 'engagement', targetType: 'judge', targetIdParam: 'id' })
  async updateJudge(
    @Param(new ZodValidationPipe(judgeParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(judgeUpdateSchema)) body: JudgeUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.judges.update(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.judge };
  }
}
