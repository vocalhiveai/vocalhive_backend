import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { ServerOptions } from 'socket.io';

/** Socket.IO adapter that allows only the web origin (cookies included). */
export class AppIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly webUrl: string,
  ) {
    super(app);
  }

  override createIOServer(port: number | undefined, options?: ServerOptions) {
    // Socket.IO fills omitted ServerOptions fields with defaults at runtime, but its type marks them required.
    const merged = {
      path: '/socket.io',
      ...options,
      cors: { origin: this.webUrl, credentials: true },
    } as unknown as ServerOptions;
    return super.createIOServer(port, merged);
  }
}
