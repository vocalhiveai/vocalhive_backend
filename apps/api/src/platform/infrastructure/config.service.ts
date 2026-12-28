import { Injectable } from '@nestjs/common';
import { parseEnv, type AppEnv } from '@vocalhive/contracts';

/** Typed environment configuration, validated once at startup. */
@Injectable()
export class ConfigService {
  readonly env: AppEnv;

  constructor() {
    this.env = parseEnv(process.env);
  }

  get<K extends keyof AppEnv>(key: K): AppEnv[K] {
    return this.env[key];
  }
}
