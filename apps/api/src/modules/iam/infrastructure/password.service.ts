import { Injectable } from '@nestjs/common';
import argon2, { type HashOptions } from 'argon2';

/** Argon2id password hashing (OWASP baseline parameters). */
@Injectable()
export class PasswordService {
  private readonly options: HashOptions = {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  };

  async hash(password: string): Promise<string> {
    return argon2.hash(password, { ...this.options, raw: false });
  }

  async verify(hash: string | null | undefined, password: string): Promise<boolean> {
    if (!hash) return false;
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }
}
