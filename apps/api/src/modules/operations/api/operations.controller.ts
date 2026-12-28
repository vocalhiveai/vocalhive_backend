import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  billingEventsQuerySchema,
  cannedRepliesQuerySchema,
  cannedReplyCreateSchema,
  cannedReplyParamsSchema,
  cannedReplyUpdateSchema,
  couponCreateSchema,
  couponParamsSchema,
  couponUpdateSchema,
  couponsQuerySchema,
  disputeActionSchema,
  disputeDecisionSchema,
  disputeMessageSchema,
  disputeParamsSchema,
  disputesQuerySchema,
  helpArticleCreateSchema,
  helpArticleParamsSchema,
  helpArticleUpdateSchema,
  helpArticlesQuerySchema,
  notificationCampaignActionSchema,
  notificationCampaignCreateSchema,
  notificationCampaignParamsSchema,
  notificationCampaignsQuerySchema,
  notificationDeliveriesQuerySchema,
  notificationDeliveryParamsSchema,
  notificationTemplateCreateSchema,
  notificationTemplateParamsSchema,
  notificationTemplateUpdateSchema,
  notificationTemplatesQuerySchema,
  notificationTestSchema,
  subscriberActionSchema,
  subscriberParamsSchema,
  subscriberRefundSchema,
  subscribersQuerySchema,
  subscriptionAnalyticsQuerySchema,
  subscriptionPlanActionSchema,
  subscriptionPlanCreateSchema,
  subscriptionPlanParamsSchema,
  subscriptionPlanUpdateSchema,
  subscriptionPlansQuerySchema,
  supportTicketParamsSchema,
  supportTicketReplySchema,
  supportTicketUpdateSchema,
  supportTicketsQuerySchema,
  type BillingEventsQuery,
  type CannedRepliesQuery,
  type CannedReplyCreate,
  type CannedReplyUpdate,
  type CouponCreate,
  type CouponUpdate,
  type CouponsQuery,
  type DisputeAction,
  type DisputeDecision,
  type DisputeMessageInput,
  type DisputesQuery,
  type HelpArticleCreate,
  type HelpArticlesQuery,
  type HelpArticleUpdate,
  type NotificationCampaignCreate,
  type NotificationCampaignsQuery,
  type NotificationDeliveriesQuery,
  type NotificationTemplateCreate,
  type NotificationTemplatesQuery,
  type NotificationTemplateUpdate,
  type SubscriberAction,
  type SubscriberRefund,
  type SubscribersQuery,
  type SubscriptionPlanCreate,
  type SubscriptionPlansQuery,
  type SubscriptionPlanUpdate,
  type SupportTicketReply,
  type SupportTicketsQuery,
  type SupportTicketUpdate,
} from '@vocalhive/contracts';
import { AuditAction, RequirePermission, RequireStepUp, requestContext, type RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { OperationsDisputesService } from '../application/operations-disputes.service.js';
import { OperationsNotificationsService } from '../application/operations-notifications.service.js';
import { OperationsSubscriptionsService } from '../application/operations-subscriptions.service.js';
import { OperationsSupportService } from '../application/operations-support.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('Operations')
@Controller('api/v1/admin/operations')
export class OperationsController {
  constructor(
    private readonly subscriptions: OperationsSubscriptionsService,
    private readonly notifications: OperationsNotificationsService,
    private readonly support: OperationsSupportService,
    private readonly disputes: OperationsDisputesService,
  ) {}

  // Subscriptions

  @Get('subscriptions/overview')
  @RequirePermission('operations.subscriptions.view')
  async subscriptionsOverview() {
    return { data: await this.subscriptions.overview() };
  }

  @Get('subscriptions/plans')
  @RequirePermission('operations.subscriptions.view')
  async listPlans(@Query(new ZodValidationPipe(subscriptionPlansQuerySchema)) query: SubscriptionPlansQuery) {
    const result = await this.subscriptions.listPlans(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('subscriptions/plans')
  @RequirePermission('operations.subscriptions.manage')
  @AuditAction({ action: 'operations.subscription_plan.create', module: 'operations', targetType: 'subscription_plan' })
  async createPlan(@Body(new ZodValidationPipe(subscriptionPlanCreateSchema)) body: SubscriptionPlanCreate, @Req() request: FastifyRequest) {
    const result = await this.subscriptions.createPlan(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.plan };
  }

  @Patch('subscriptions/plans/:id')
  @RequirePermission('operations.subscriptions.manage')
  @AuditAction({ action: 'operations.subscription_plan.update', module: 'operations', targetType: 'subscription_plan', targetIdParam: 'id' })
  async updatePlan(
    @Param(new ZodValidationPipe(subscriptionPlanParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(subscriptionPlanUpdateSchema)) body: SubscriptionPlanUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.subscriptions.updatePlan(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.plan };
  }

  @Post('subscriptions/plans/:id/action')
  @HttpCode(200)
  @RequirePermission('operations.subscriptions.manage')
  @AuditAction({ action: 'operations.subscription_plan.action', module: 'operations', targetType: 'subscription_plan', targetIdParam: 'id' })
  async planAction(
    @Param(new ZodValidationPipe(subscriptionPlanParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(subscriptionPlanActionSchema)) body: { action: 'publish' | 'archive'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.subscriptions.planAction(params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.plan };
  }

  @Get('subscriptions/subscribers')
  @RequirePermission('operations.subscriptions.view')
  async listSubscribers(@Query(new ZodValidationPipe(subscribersQuerySchema)) query: SubscribersQuery) {
    const result = await this.subscriptions.listSubscribers(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('subscriptions/subscribers/:id/action')
  @HttpCode(200)
  @RequirePermission('operations.subscriptions.manage')
  @AuditAction({ action: 'operations.subscriber.action', module: 'operations', targetType: 'subscription', targetIdParam: 'id' })
  async subscriberAction(
    @Param(new ZodValidationPipe(subscriberParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(subscriberActionSchema)) body: SubscriberAction,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.subscriptions.subscriberAction(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.subscription };
  }

  @Post('subscriptions/subscribers/:id/refund')
  @HttpCode(200)
  @RequirePermission('operations.subscriptions.manage')
  @RequireStepUp()
  @AuditAction({ action: 'operations.subscriber.refund', module: 'operations', targetType: 'subscription', targetIdParam: 'id' })
  async refundSubscriber(
    @Param(new ZodValidationPipe(subscriberParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(subscriberRefundSchema)) body: SubscriberRefund,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.subscriptions.refundSubscriber(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.refund };
  }

  @Get('subscriptions/coupons')
  @RequirePermission('operations.subscriptions.view')
  async listCoupons(@Query(new ZodValidationPipe(couponsQuerySchema)) query: CouponsQuery) {
    const result = await this.subscriptions.listCoupons(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('subscriptions/coupons')
  @RequirePermission('operations.subscriptions.manage')
  @AuditAction({ action: 'operations.coupon.create', module: 'operations', targetType: 'coupon' })
  async createCoupon(@Body(new ZodValidationPipe(couponCreateSchema)) body: CouponCreate, @Req() request: FastifyRequest) {
    const result = await this.subscriptions.createCoupon(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.coupon };
  }

  @Patch('subscriptions/coupons/:id')
  @RequirePermission('operations.subscriptions.manage')
  @AuditAction({ action: 'operations.coupon.update', module: 'operations', targetType: 'coupon', targetIdParam: 'id' })
  async updateCoupon(
    @Param(new ZodValidationPipe(couponParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(couponUpdateSchema)) body: CouponUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.subscriptions.updateCoupon(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.coupon };
  }

  @Get('subscriptions/billing-events')
  @RequirePermission('operations.subscriptions.view')
  async listBillingEvents(@Query(new ZodValidationPipe(billingEventsQuerySchema)) query: BillingEventsQuery) {
    const result = await this.subscriptions.listBillingEvents(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('subscriptions/analytics')
  @RequirePermission('operations.subscriptions.view')
  async subscriptionAnalytics(@Query(new ZodValidationPipe(subscriptionAnalyticsQuerySchema)) query: { days: number }) {
    return { data: await this.subscriptions.analytics(query.days) };
  }

  // Notifications

  @Get('notifications/overview')
  @RequirePermission('operations.notifications.view')
  async notificationsOverview() {
    return { data: await this.notifications.overview() };
  }

  @Get('notifications/campaigns')
  @RequirePermission('operations.notifications.view')
  async listCampaigns(@Query(new ZodValidationPipe(notificationCampaignsQuerySchema)) query: NotificationCampaignsQuery) {
    const result = await this.notifications.listCampaigns(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('notifications/campaigns')
  @RequirePermission('operations.notifications.manage')
  @AuditAction({ action: 'operations.notification_campaign.create', module: 'operations', targetType: 'notification_campaign' })
  async createCampaign(
    @Body(new ZodValidationPipe(notificationCampaignCreateSchema)) body: NotificationCampaignCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.notifications.createCampaign(actorOf(request), body);
    requestContext(request).auditBefore = result.before;
    return { data: result.campaign };
  }

  @Post('notifications/campaigns/:id/action')
  @HttpCode(200)
  @RequirePermission('operations.notifications.manage')
  @AuditAction({ action: 'operations.notification_campaign.action', module: 'operations', targetType: 'notification_campaign', targetIdParam: 'id' })
  async campaignAction(
    @Param(new ZodValidationPipe(notificationCampaignParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(notificationCampaignActionSchema)) body: { action: 'send' | 'cancel'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.notifications.campaignAction(actorOf(request), params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.campaign };
  }

  @Post('notifications/test')
  @HttpCode(200)
  @RequirePermission('operations.notifications.manage')
  @AuditAction({ action: 'operations.notification.test', module: 'operations', targetType: 'notification' })
  async testNotification(@Body(new ZodValidationPipe(notificationTestSchema)) body: { email: string; title: string; body: string; templateKey?: string; reason: string }, @Req() request: FastifyRequest) {
    const result = await this.notifications.testSend(actorOf(request), body);
    requestContext(request).auditBefore = { note: body.reason, email: body.email };
    return { data: result };
  }

  @Get('notifications/templates')
  @RequirePermission('operations.notifications.view')
  async listTemplates(@Query(new ZodValidationPipe(notificationTemplatesQuerySchema)) query: NotificationTemplatesQuery) {
    const result = await this.notifications.listTemplates(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('notifications/templates')
  @RequirePermission('operations.notifications.manage')
  @AuditAction({ action: 'operations.notification_template.create', module: 'operations', targetType: 'notification_template' })
  async createTemplate(
    @Body(new ZodValidationPipe(notificationTemplateCreateSchema)) body: NotificationTemplateCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.notifications.createTemplate(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.template };
  }

  @Patch('notifications/templates/:id')
  @RequirePermission('operations.notifications.manage')
  @AuditAction({ action: 'operations.notification_template.update', module: 'operations', targetType: 'notification_template', targetIdParam: 'id' })
  async updateTemplate(
    @Param(new ZodValidationPipe(notificationTemplateParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(notificationTemplateUpdateSchema)) body: NotificationTemplateUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.notifications.updateTemplate(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.template };
  }

  @Get('notifications/deliveries')
  @RequirePermission('operations.notifications.view')
  async listDeliveries(@Query(new ZodValidationPipe(notificationDeliveriesQuerySchema)) query: NotificationDeliveriesQuery) {
    const result = await this.notifications.listDeliveries(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('notifications/deliveries/:id/retry')
  @HttpCode(200)
  @RequirePermission('operations.notifications.manage')
  @AuditAction({ action: 'operations.notification_delivery.retry', module: 'operations', targetType: 'notification_delivery', targetIdParam: 'id' })
  async retryDelivery(
    @Param(new ZodValidationPipe(notificationDeliveryParamsSchema)) params: { id: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.notifications.retryDelivery(params.id);
    requestContext(request).auditBefore = result.before;
    return { data: result.delivery };
  }

  // Support

  @Get('support/overview')
  @RequirePermission('operations.support.view')
  async supportOverview() {
    return { data: await this.support.overview() };
  }

  @Get('support/canned-replies')
  @RequirePermission('operations.support.view')
  async listCannedReplies(@Query(new ZodValidationPipe(cannedRepliesQuerySchema)) query: CannedRepliesQuery) {
    const result = await this.support.listCannedReplies(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('support/canned-replies')
  @RequirePermission('operations.support.manage')
  @AuditAction({ action: 'operations.canned_reply.create', module: 'operations', targetType: 'canned_reply' })
  async createCannedReply(@Body(new ZodValidationPipe(cannedReplyCreateSchema)) body: CannedReplyCreate, @Req() request: FastifyRequest) {
    const result = await this.support.createCannedReply(actorOf(request), body);
    requestContext(request).auditBefore = result.before;
    return { data: result.reply };
  }

  @Patch('support/canned-replies/:id')
  @RequirePermission('operations.support.manage')
  @AuditAction({ action: 'operations.canned_reply.update', module: 'operations', targetType: 'canned_reply', targetIdParam: 'id' })
  async updateCannedReply(
    @Param(new ZodValidationPipe(cannedReplyParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(cannedReplyUpdateSchema)) body: CannedReplyUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.support.updateCannedReply(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.reply };
  }

  @Get('support/help-articles')
  @RequirePermission('operations.support.view')
  async listHelpArticles(@Query(new ZodValidationPipe(helpArticlesQuerySchema)) query: HelpArticlesQuery) {
    const result = await this.support.listHelpArticles(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('support/help-articles')
  @RequirePermission('operations.support.manage')
  @AuditAction({ action: 'operations.help_article.create', module: 'operations', targetType: 'help_article' })
  async createHelpArticle(@Body(new ZodValidationPipe(helpArticleCreateSchema)) body: HelpArticleCreate, @Req() request: FastifyRequest) {
    const result = await this.support.createHelpArticle(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.article };
  }

  @Patch('support/help-articles/:id')
  @RequirePermission('operations.support.manage')
  @AuditAction({ action: 'operations.help_article.update', module: 'operations', targetType: 'help_article', targetIdParam: 'id' })
  async updateHelpArticle(
    @Param(new ZodValidationPipe(helpArticleParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(helpArticleUpdateSchema)) body: HelpArticleUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.support.updateHelpArticle(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.article };
  }

  @Get('support/tickets')
  @RequirePermission('operations.support.view')
  async listTickets(@Query(new ZodValidationPipe(supportTicketsQuerySchema)) query: SupportTicketsQuery) {
    const result = await this.support.listTickets(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('support/tickets/:id')
  @RequirePermission('operations.support.view')
  async ticketDetail(@Param(new ZodValidationPipe(supportTicketParamsSchema)) params: { id: string }) {
    return { data: await this.support.ticketDetail(params.id) };
  }

  @Post('support/tickets/:id/reply')
  @HttpCode(200)
  @RequirePermission('operations.support.manage')
  @AuditAction({ action: 'operations.support_ticket.reply', module: 'operations', targetType: 'support_ticket', targetIdParam: 'id' })
  async replyTicket(
    @Param(new ZodValidationPipe(supportTicketParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(supportTicketReplySchema)) body: SupportTicketReply,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.support.replyTicket(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: { ticket: result.ticket, messages: result.messages } };
  }

  @Patch('support/tickets/:id')
  @RequirePermission('operations.support.manage')
  @AuditAction({ action: 'operations.support_ticket.update', module: 'operations', targetType: 'support_ticket', targetIdParam: 'id' })
  async updateTicket(
    @Param(new ZodValidationPipe(supportTicketParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(supportTicketUpdateSchema)) body: SupportTicketUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.support.updateTicket(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.ticket };
  }

  // Disputes

  @Get('disputes/overview')
  @RequirePermission('operations.disputes.view')
  async disputesOverview() {
    return { data: await this.disputes.overview() };
  }

  @Get('disputes')
  @RequirePermission('operations.disputes.view')
  async listDisputes(@Query(new ZodValidationPipe(disputesQuerySchema)) query: DisputesQuery) {
    const result = await this.disputes.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('disputes/:id')
  @RequirePermission('operations.disputes.view')
  async disputeDetail(@Param(new ZodValidationPipe(disputeParamsSchema)) params: { id: string }) {
    return { data: await this.disputes.detail(params.id) };
  }

  @Post('disputes/:id/messages')
  @RequirePermission('operations.disputes.manage')
  @AuditAction({ action: 'operations.dispute.message', module: 'operations', targetType: 'dispute', targetIdParam: 'id' })
  async disputeMessage(
    @Param(new ZodValidationPipe(disputeParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(disputeMessageSchema)) body: DisputeMessageInput,
    @Req() request: FastifyRequest,
  ) {
    return { data: await this.disputes.addMessage(actorOf(request), params.id, body) };
  }

  @Post('disputes/:id/action')
  @HttpCode(200)
  @RequirePermission('operations.disputes.manage')
  @AuditAction({ action: 'operations.dispute.action', module: 'operations', targetType: 'dispute', targetIdParam: 'id' })
  async disputeAction(
    @Param(new ZodValidationPipe(disputeParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(disputeActionSchema)) body: DisputeAction,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.disputes.action(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: { dispute: result.dispute, messages: result.messages } };
  }

  @Post('disputes/:id/decision')
  @HttpCode(200)
  @RequirePermission('operations.disputes.manage')
  @RequireStepUp()
  @AuditAction({ action: 'operations.dispute.decision', module: 'operations', targetType: 'dispute', targetIdParam: 'id' })
  async disputeDecision(
    @Param(new ZodValidationPipe(disputeParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(disputeDecisionSchema)) body: DisputeDecision,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.disputes.decide(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: { dispute: result.dispute, refund: result.refund } };
  }
}
