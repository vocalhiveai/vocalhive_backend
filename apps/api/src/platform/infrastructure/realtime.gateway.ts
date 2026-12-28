import { Inject, type OnApplicationShutdown } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
} from '@nestjs/websockets';
import {
  REALTIME_NAMESPACE,
  REALTIME_REDIS_CHANNEL,
  realtimeMessageSchema,
  selectPermittedRooms,
} from '@vocalhive/contracts';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Logger } from 'pino';
import { createClient } from 'redis';
import type { Namespace, Socket } from 'socket.io';
import { z } from 'zod';
import { KernelError, errorMessage } from '../domain/errors.js';
import { extractAccessToken, verifyAccessToken, type RealtimeClaims } from '../domain/realtime-auth.js';
import { ConfigService } from './config.service.js';
import { APP_LOGGER } from './logger.js';

const roomsRequestSchema = z.object({ rooms: z.array(z.string().min(1).max(64)).max(20) }).strict();

type RealtimeSocketData = { claims?: RealtimeClaims };

/**
 * Socket.IO gateway for the /admin namespace (build.md section 9.5).
 * - Redis adapter fans events out across API instances.
 * - A client joins rooms only when its JWT permission list allows them.
 * - The worker publishes events to REALTIME_REDIS_CHANNEL; this gateway forwards them to rooms.
 * Never put PII in event payloads.
 */
@WebSocketGateway({ namespace: REALTIME_NAMESPACE })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnApplicationShutdown {
  private server?: Namespace;
  private pubClient?: ReturnType<typeof createClient>;
  private subClient?: ReturnType<typeof createClient>;
  private eventsSubscriber?: ReturnType<typeof createClient>;
  private readonly expiryTimers = new Map<string, NodeJS.Timeout>();
  private readonly redisUrl: string;
  private readonly accessSecret: string;

  constructor(
    config: ConfigService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {
    this.redisUrl = config.get('REDIS_URL');
    this.accessSecret = config.get('JWT_ACCESS_SECRET');
  }

  /** True when the gateway is attached to the server and its Redis subscriber is ready. */
  isReady(): boolean {
    return Boolean(this.server && this.eventsSubscriber?.isReady);
  }

  async afterInit(server: Namespace): Promise<void> {
    this.server = server;
    this.pubClient = this.createRedisClient();
    this.subClient = this.createRedisClient();
    this.eventsSubscriber = this.createRedisClient();

    const logError = (error: unknown) => this.logger.warn({ err: errorMessage(error) }, 'Realtime Redis error');
    this.pubClient.on('error', logError);
    this.subClient.on('error', logError);
    this.eventsSubscriber.on('error', logError);

    await Promise.all([this.pubClient.connect(), this.subClient.connect(), this.eventsSubscriber.connect()]);
    server.server.adapter(createAdapter(this.pubClient, this.subClient));
    await this.eventsSubscriber.subscribe(REALTIME_REDIS_CHANNEL, (message) => this.forwardRealtimeMessage(message));
    this.logger.info({ namespace: REALTIME_NAMESPACE }, 'Realtime gateway ready');
  }

  private createRedisClient(): ReturnType<typeof createClient> {
    return createClient({
      url: this.redisUrl,
      // Stop retrying at start-up so a Redis outage fails fast and Docker can restart the API.
      socket: {
        reconnectStrategy: (retries) =>
          retries > 10 ? new Error('Redis is not reachable for the realtime gateway') : Math.min(retries * 200, 2000),
      },
    });
  }

  async handleConnection(client: Socket): Promise<void> {
    const token = extractAccessToken(client.handshake);
    if (!token) {
      this.reject(client, 'Authentication required');
      return;
    }
    let claims: RealtimeClaims;
    try {
      claims = verifyAccessToken(token, this.accessSecret);
    } catch (error) {
      this.reject(client, error instanceof KernelError ? error.message : 'Invalid token');
      return;
    }

    const data = client.data as RealtimeSocketData;
    data.claims = claims;
    const expiresInMs = Math.max(0, claims.exp * 1000 - Date.now());
    const timer = setTimeout(() => this.reject(client, 'Token expired'), expiresInMs);
    this.expiryTimers.set(client.id, timer);

    const auth = client.handshake.auth as { rooms?: unknown } | undefined;
    const requested = Array.isArray(auth?.rooms)
      ? auth.rooms.filter((room): room is string => typeof room === 'string')
      : [];
    const { joined, denied } = selectPermittedRooms(claims.permissions, requested);
    if (joined.length > 0) await client.join(joined);
    client.emit('rooms:joined', { rooms: joined, denied });
  }

  handleDisconnect(client: Socket): void {
    const timer = this.expiryTimers.get(client.id);
    if (timer) clearTimeout(timer);
    this.expiryTimers.delete(client.id);
    const data = client.data as RealtimeSocketData;
    this.logger.debug({ socketId: client.id, adminId: data.claims?.sub }, 'Realtime client disconnected');
  }

  @SubscribeMessage('rooms:subscribe')
  async handleSubscribe(@ConnectedSocket() client: Socket, @MessageBody() body: unknown) {
    const claims = (client.data as RealtimeSocketData).claims;
    if (!claims || claims.exp <= Math.floor(Date.now() / 1000)) {
      this.reject(client, claims ? 'Token expired' : 'Authentication required');
      return { joined: [], denied: [] };
    }
    const parsed = roomsRequestSchema.safeParse(body);
    if (!parsed.success) {
      client.emit('rooms:error', { code: 'VALIDATION_ERROR', message: 'Expected { rooms: string[] }' });
      return { joined: [], denied: [] };
    }
    const { joined, denied } = selectPermittedRooms(claims.permissions, parsed.data.rooms);
    if (joined.length > 0) await client.join(joined);
    client.emit('rooms:joined', { rooms: joined, denied });
    return { joined, denied };
  }

  async onApplicationShutdown(): Promise<void> {
    // Detach first so late subscriber messages do not publish through a closed client.
    this.server = undefined;
    for (const timer of this.expiryTimers.values()) clearTimeout(timer);
    this.expiryTimers.clear();
    await Promise.allSettled(
      [this.pubClient, this.subClient, this.eventsSubscriber].map((client) => (client?.isOpen ? client.quit() : Promise.resolve())),
    );
  }

  private reject(client: Socket, message: string): void {
    const timer = this.expiryTimers.get(client.id);
    if (timer) clearTimeout(timer);
    this.expiryTimers.delete(client.id);
    this.logger.warn({ socketId: client.id }, 'Rejected realtime connection');
    client.emit('auth:error', { code: 'UNAUTHORIZED', message });
    client.disconnect(true);
  }

  private forwardRealtimeMessage(raw: string): void {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      this.logger.warn('Dropped realtime message with invalid JSON');
      return;
    }
    const parsed = realtimeMessageSchema.safeParse(parsedJson);
    if (!parsed.success) {
      this.logger.warn('Dropped realtime message that does not match the contract');
      return;
    }
    if (!this.server) return;
    for (const room of parsed.data.rooms) {
      this.server.to(room).emit(parsed.data.event, parsed.data.data);
    }
  }
}
